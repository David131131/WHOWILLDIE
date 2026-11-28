#!/usr/bin/env node
// LAN play: serves the built game and relays room messages over WebSocket, so friends on the
// same Wi-Fi can play through this computer without any outside server or WebRTC.
//
//   npm run lan            (builds the game, then starts this server on port 8080)
//   PORT=9090 npm run lan  (another port)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PORT = Number(process.env.PORT || 8080);
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  // home Wi-Fi ranges first
  return out.sort((a, b) => Number(!/^192\.168\./.test(a)) - Number(!/^192\.168\./.test(b)));
}
const urls = () => lanAddresses().map((ip) => `http://${ip}:${PORT}/`);

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    let file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) throw new Error('outside');
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
    let body = await readFile(file);
    if (file.endsWith('index.html')) {
      // tell the page it is on the LAN server, and which address friends should open
      const tag = `<script>window.WWD_LAN=${JSON.stringify({ urls: urls() })}</script>`;
      body = Buffer.from(body.toString().replace('</head>', `${tag}</head>`));
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('没有这个文件。');
  }
});

/** code → { host: ws, name, guests: Map<id, ws> } */
const rooms = new Map();
let nextId = 1;
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

const wss = new WebSocketServer({ server, path: '/lan' });
wss.on('connection', (ws) => {
  ws.role = null;
  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (m.t === 'host' && !ws.role) {
      let code;
      do code = Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
      while (rooms.has(code));
      rooms.set(code, { host: ws, name: String(m.name ?? '').slice(0, 16), guests: new Map() });
      ws.role = 'host';
      ws.code = code;
      send(ws, { t: 'room', code });
      console.log(`开了房间 ${code}`);
    } else if (m.t === 'list') {
      send(ws, { t: 'rooms', rooms: [...rooms].map(([code, r]) => ({ code, name: r.name, players: r.guests.size + 1 })) });
    } else if (m.t === 'join' && !ws.role) {
      const room = rooms.get(String(m.code ?? '').toUpperCase());
      if (!room) return send(ws, { t: 'nope' });
      const id = nextId++;
      room.guests.set(id, ws);
      ws.role = 'guest';
      ws.code = String(m.code).toUpperCase();
      ws.id = id;
      send(room.host, { t: 'open', id });
      send(ws, { t: 'joined' });
    } else if (m.t === 'to' && ws.role === 'host') {
      const g = rooms.get(ws.code)?.guests.get(m.id);
      if (g) send(g, { t: 'd', d: m.d });
    } else if (m.t === 'kick' && ws.role === 'host') {
      rooms.get(ws.code)?.guests.get(m.id)?.close();
    } else if (m.t === 'd' && ws.role === 'guest') {
      const room = rooms.get(ws.code);
      if (room) send(room.host, { t: 'from', id: ws.id, d: m.d });
    }
  });
  ws.on('close', () => {
    const room = rooms.get(ws.code);
    if (!room) return;
    if (ws.role === 'host' && room.host === ws) {
      rooms.delete(ws.code);
      for (const g of room.guests.values()) g.close();
      console.log(`房间 ${ws.code} 关了`);
    } else if (ws.role === 'guest') {
      room.guests.delete(ws.id);
      send(room.host, { t: 'gone', id: ws.id });
    }
  });
});

// keep idle sockets from being dropped by routers
setInterval(() => wss.clients.forEach((c) => c.readyState === 1 && c.ping()), 20000);

server.listen(PORT, '0.0.0.0', () => {
  const list = urls();
  console.log('\n  WHOWILLDIE? 局域网服务器已启动\n');
  console.log(`  你自己打开:   http://localhost:${PORT}/`);
  if (list.length) {
    console.log('  朋友打开(要连同一个 Wi-Fi):');
    for (const u of list) console.log(`               ${u}`);
  } else console.log('  没找到局域网地址：先连上 Wi-Fi 再启动。');
  console.log('\n  关掉这个窗口或按 Ctrl+C 就停止。\n');
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`端口 ${PORT} 被占用了，换一个：PORT=9090 npm run lan`);
  else console.error(e);
  process.exit(1);
});

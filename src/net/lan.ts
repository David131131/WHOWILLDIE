import type { Conn, Guest, Room } from './peer';
import type { ToClient, ToHost } from './protocol';

/**
 * LAN play: when the page is served by `npm run lan` (scripts/lan-server.mjs), rooms go through
 * that computer over a WebSocket instead of the PeerJS cloud and WebRTC.
 */

interface LanInfo {
  urls: string[];
}
export const LAN: LanInfo | null = typeof window !== 'undefined' ? ((window as unknown as { WWD_LAN?: LanInfo }).WWD_LAN ?? null) : null;

export interface LanRoomInfo {
  code: string;
  name: string;
  players: number;
}

type ServerMsg =
  | { t: 'room'; code: string }
  | { t: 'rooms'; rooms: LanRoomInfo[] }
  | { t: 'joined' }
  | { t: 'nope' }
  | { t: 'open'; id: number }
  | { t: 'from'; id: number; d: ToHost }
  | { t: 'gone'; id: number }
  | { t: 'd'; d: ToClient };

function connect(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/lan`);
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error('连不上局域网服务器：开服务器的那台电脑还开着吗？'));
    }, 6000);
    ws.onopen = () => {
      clearTimeout(timeout);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(timeout);
      reject(new Error('连不上局域网服务器：开服务器的那台电脑还开着吗？'));
    };
  });
}

const out = (ws: WebSocket, m: object) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));

/** First reply of a given kind. */
function reply<T extends ServerMsg['t']>(ws: WebSocket, ...kinds: T[]): Promise<Extract<ServerMsg, { t: T }>> {
  return new Promise((resolve, reject) => {
    const on = (e: MessageEvent) => {
      const m = JSON.parse(String(e.data)) as ServerMsg;
      if ((kinds as string[]).includes(m.t)) {
        ws.removeEventListener('message', on);
        resolve(m as Extract<ServerMsg, { t: T }>);
      }
    };
    ws.addEventListener('message', on);
    ws.addEventListener('close', () => reject(new Error('和局域网服务器的连接断开了。')), { once: true });
  });
}

export async function listLanRooms(): Promise<LanRoomInfo[]> {
  const ws = await connect();
  out(ws, { t: 'list' });
  const m = await reply(ws, 'rooms');
  ws.close();
  return m.rooms;
}

export async function openLanRoom(onGuest: (conn: Conn) => void, name = ''): Promise<Room> {
  const ws = await connect();
  out(ws, { t: 'host', name });
  const { code } = await reply(ws, 'room');
  const guests = new Map<number, { data?: (m: ToHost) => void; close?: () => void; open: boolean }>();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data)) as ServerMsg;
    if (m.t === 'open') {
      const g: { data?: (m: ToHost) => void; close?: () => void; open: boolean } = { open: true };
      guests.set(m.id, g);
      onGuest({
        get open() {
          return g.open && ws.readyState === WebSocket.OPEN;
        },
        send: (d) => out(ws, { t: 'to', id: m.id, d }),
        close: () => out(ws, { t: 'kick', id: m.id }),
        onData: (cb) => (g.data = cb),
        onClose: (cb) => (g.close = cb),
      });
    } else if (m.t === 'from') guests.get(m.id)?.data?.(m.d);
    else if (m.t === 'gone') {
      const g = guests.get(m.id);
      guests.delete(m.id);
      if (g) {
        g.open = false;
        g.close?.();
      }
    }
  });
  ws.addEventListener('close', () => {
    for (const g of guests.values()) {
      g.open = false;
      g.close?.();
    }
    guests.clear();
  });
  return { code, close: () => ws.close() };
}

export async function joinLanRoom(code: string, onMessage: (msg: ToClient) => void, onClose: () => void): Promise<Guest> {
  const ws = await connect();
  out(ws, { t: 'join', code });
  const m = await reply(ws, 'joined', 'nope');
  if (m.t === 'nope') {
    ws.close();
    throw new Error('找不到这个房间：房间码不对，或者房主已经离开了房间。');
  }
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(String(e.data)) as ServerMsg;
    if (msg.t === 'd') onMessage(msg.d);
  });
  let closing = false;
  ws.addEventListener('close', () => !closing && onClose());
  return {
    send: (d) => out(ws, { t: 'd', d }),
    close: () => {
      closing = true;
      ws.close();
    },
  };
}

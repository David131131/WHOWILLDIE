import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { ToClient, ToHost } from './protocol';

const PREFIX = 'whowilldie-v1-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** `?peer=host:port` points at a self-hosted PeerServer (used in tests); default is the free PeerJS cloud. */
function peerOptions(): PeerOptions {
  const custom = new URLSearchParams(location.search).get('peer');
  if (!custom) return { debug: 0 };
  const [host, port] = custom.split(':');
  return { host, port: Number(port ?? 9000), path: '/', secure: false, debug: 0 };
}

function randomCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

function openPeer(id?: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
    const timeout = setTimeout(() => {
      peer.destroy();
      reject(new Error('连不上联机服务器，请检查网络。'));
    }, 10000);
    const onError = (e: unknown) => {
      clearTimeout(timeout);
      peer.destroy();
      reject(e);
    };
    // Only while opening: later errors (a dropped server socket) must not tear the peer down.
    peer.once('error', onError);
    peer.once('open', () => {
      clearTimeout(timeout);
      peer.off('error', onError);
      resolve(peer);
    });
  });
}

/** One guest as the host sees it, whatever carries the messages. */
export interface Conn {
  readonly open: boolean;
  send(msg: ToClient): void;
  close(): void;
  onData(cb: (msg: ToHost) => void): void;
  onClose(cb: () => void): void;
}

export interface Room {
  code: string;
  close(): void;
}

function wrap(conn: DataConnection): Conn {
  return {
    get open() {
      return conn.open;
    },
    send: (m) => conn.send(m),
    close: () => conn.close(),
    onData: (cb) => conn.on('data', (d) => cb(d as ToHost)),
    onClose: (cb) => conn.on('close', cb),
  };
}

/** Register a room code with the signaling server and accept guests. */
export async function openRoom(onGuest: (conn: Conn) => void): Promise<Room> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    try {
      const peer = await openPeer(PREFIX + code);
      peer.on('connection', (conn) => conn.on('open', () => onGuest(wrap(conn))));
      // The signaling server drops idle or flaky sockets; while we are cut off, guests are told the
      // room doesn't exist. Reconnect (keeping the same id) so the room code keeps working.
      const keepAlive = () => {
        if (peer.destroyed || !peer.disconnected) return;
        // PeerJS forgets the id after a failed reconnect (and then gives up for good), so remind it each time.
        (peer as unknown as { _lastServerId: string })._lastServerId = PREFIX + code;
        try {
          peer.reconnect();
        } catch {
          /* try again on the next tick */
        }
      };
      peer.on('disconnected', () => setTimeout(keepAlive, 1000));
      const tick = setInterval(() => (peer.destroyed ? clearInterval(tick) : keepAlive()), 5000);
      document.addEventListener('visibilitychange', keepAlive);
      peer.on('close', () => {
        clearInterval(tick);
        document.removeEventListener('visibilitychange', keepAlive);
      });
      return { code, close: () => peer.destroy() };
    } catch (e) {
      if ((e as { type?: string }).type !== 'unavailable-id') throw e;
    }
  }
  throw new Error('房间码冲突，请再试一次。');
}

export interface Guest {
  send(msg: ToHost): void;
  close(): void;
}

/** What someone typed, as a room code: no spaces, upper case. */
export function normaliseCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase();
}

function tryConnect(peer: Peer, code: string): Promise<DataConnection> {
  const conn = peer.connect(PREFIX + normaliseCode(code), { reliable: true, serialization: 'json' });
  return new Promise<DataConnection>((resolve, reject) => {
    const done = (f: () => void) => {
      clearTimeout(timeout);
      peer.off('error', onErr);
      f();
    };
    const timeout = setTimeout(() => done(() => reject(Object.assign(new Error('timeout'), { type: 'timeout' }))), 15000);
    const onErr = (e: unknown) => done(() => reject(e));
    peer.on('error', onErr);
    conn.once('open', () => done(() => resolve(conn)));
  });
}

async function connectOnce(code: string): Promise<{ peer: Peer; conn: DataConnection }> {
  const peer = await openPeer();
  try {
    return { peer, conn: await tryConnect(peer, code) };
  } catch (e) {
    peer.destroy();
    throw e;
  }
}

export async function joinRoom(code: string, onMessage: (msg: ToClient) => void, onClose: () => void): Promise<Guest> {
  let link: { peer: Peer; conn: DataConnection };
  try {
    try {
      link = await connectOnce(code);
    } catch (e) {
      // the host may be reconnecting to the server for a moment; ask once more with a fresh peer
      if ((e as { type?: string }).type !== 'peer-unavailable') throw e;
      await new Promise((r) => setTimeout(r, 2500));
      link = await connectOnce(code);
    }
  } catch (e) {
    const type = (e as { type?: string }).type;
    if (type === 'peer-unavailable') throw new Error('找不到这个房间：房间码不对，或者房主已经离开了房间。');
    if (type === 'timeout') throw new Error('找到了房间，但你们之间的网络连不通。换个网络（比如手机热点）再试试。');
    throw new Error(`进不去这个房间（${type ?? (e as Error).message}）。`);
  }
  const { peer, conn } = link;
  conn.on('data', (d) => onMessage(d as ToClient));
  conn.on('close', onClose);
  return { send: (msg) => conn.send(msg), close: () => peer.destroy() };
}

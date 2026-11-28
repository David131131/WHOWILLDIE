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
    peer.once('open', () => {
      clearTimeout(timeout);
      resolve(peer);
    });
    peer.once('error', (e) => {
      clearTimeout(timeout);
      peer.destroy();
      reject(e);
    });
  });
}

export interface Room {
  code: string;
  peer: Peer;
}

/** Register a room code with the signaling server and accept guests. */
export async function openRoom(onGuest: (conn: DataConnection) => void): Promise<Room> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    try {
      const peer = await openPeer(PREFIX + code);
      peer.on('connection', (conn) => conn.on('open', () => onGuest(conn)));
      return { code, peer };
    } catch (e) {
      if ((e as { type?: string }).type !== 'unavailable-id') throw e;
    }
  }
  throw new Error('房间码冲突，请再试一次。');
}

export interface Guest {
  peer: Peer;
  conn: DataConnection;
  send(msg: ToHost): void;
}

export async function joinRoom(code: string, onMessage: (msg: ToClient) => void, onClose: () => void): Promise<Guest> {
  const peer = await openPeer();
  const conn = peer.connect(PREFIX + code.trim().toUpperCase(), { reliable: true, serialization: 'json' });
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('找不到这个房间。')), 10000);
    peer.once('error', (e) => {
      clearTimeout(timeout);
      reject((e as { type?: string }).type === 'peer-unavailable' ? new Error('找不到这个房间。') : e);
    });
    conn.once('open', () => {
      clearTimeout(timeout);
      resolve();
    });
  }).catch((e) => {
    peer.destroy();
    throw e;
  });
  conn.on('data', (d) => onMessage(d as ToClient));
  conn.on('close', onClose);
  return { peer, conn, send: (msg) => conn.send(msg) };
}

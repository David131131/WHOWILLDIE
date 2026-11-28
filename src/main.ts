import type { DataConnection } from 'peerjs';
import { character, CHARACTERS, type CharacterId } from './characters';
import { GameHost } from './net/host';
import { joinRoom, openRoom, type Guest, type Room } from './net/peer';
import type { ClientLink, LobbyInfo, ToClient, ToHost } from './net/protocol';
import { el, overlay, SPEED, toast } from './ui/dom';
import { unlockAudio } from './ui/sound';
import { noiseTile, portrait } from './ui/sprites';
import { TableClient } from './ui/table';
import './ui/style.css';

const app = document.getElementById('app')!;
app.style.setProperty('--noise', `url(${noiseTile(7)})`);

/** Everything about the current connection; reset by leave(). */
interface Session {
  mode: 'solo' | 'host' | 'guest';
  seat: number;
  send(msg: ToHost): void;
  host?: GameHost;
  room?: Room;
  guest?: Guest;
  table?: TableClient;
  lobby?: LobbyInfo;
}
let session: Session | null = null;

function onMessage(msg: ToClient): void {
  const s = session;
  if (!s) return;
  switch (msg.type) {
    case 'welcome':
      s.seat = msg.seat;
      return;
    case 'lobby':
      s.lobby = msg.lobby;
      if (!s.table) renderLobby();
      return;
    case 'update':
      if (!s.table) {
        document.querySelectorAll('.overlay').forEach((o) => o.remove());
        s.table = new TableClient(app, {
          send: s.send,
          isHost: s.mode !== 'guest',
          solo: s.mode === 'solo',
          leave,
        });
      }
      s.table.push(msg);
      return;
    case 'error':
      toast(msg.message);
      return;
    case 'closed':
      leave();
      toast(msg.reason);
      return;
  }
}

function leave(): void {
  const s = session;
  session = null;
  s?.table?.destroy();
  s?.host?.close();
  s?.room?.peer.destroy();
  s?.guest?.peer.destroy();
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  menu();
}

/** A link to this same browser: deliver asynchronously, like the network would. */
function localLink(): ClientLink {
  return { send: (msg) => queueMicrotask(() => onMessage(structuredClone(msg))) };
}

function startSolo(): void {
  const host = new GameHost({ code: null, speed: SPEED });
  session = { mode: 'solo', seat: 0, host, send: (m) => host.handle(0, m) };
  host.addClient(localLink());
}

async function startHosting(): Promise<void> {
  const host = new GameHost({ code: null, speed: SPEED });
  const waiting = overlay([el('h2', '', '正在开房间……')]);
  try {
    const room = await openRoom((conn: DataConnection) => {
      if (session?.host !== host) return conn.close();
      const id = host.addClient({ send: (m) => conn.open && conn.send(m) });
      if (id === null) {
        setTimeout(() => conn.close(), 500);
        return;
      }
      conn.on('data', (d) => host.handle(id, d as ToHost));
      conn.on('close', () => host.removeClient(id));
    });
    host.code = room.code;
    session = { mode: 'host', seat: 0, host, room, send: (m) => host.handle(0, m) };
    waiting.remove();
    host.addClient(localLink());
  } catch (e) {
    waiting.remove();
    toast((e as Error).message || '开房间失败。');
  }
}

async function startJoining(code: string): Promise<void> {
  if (!/^[A-Za-z0-9]{5}$/.test(code.trim())) {
    toast('房间码是 5 位字母或数字。');
    return;
  }
  const waiting = overlay([el('h2', '', '正在进入房间……')]);
  try {
    session = { mode: 'guest', seat: -1, send: () => {} };
    const guest = await joinRoom(code, onMessage, () => {
      if (session?.guest === guest) {
        leave();
        toast('和房主的连接断开了。');
      }
    });
    if (!session) return guest.peer.destroy();
    session.guest = guest;
    session.send = guest.send;
  } catch (e) {
    session = null;
    toast((e as Error).message || '进不去这个房间。');
  } finally {
    waiting.remove();
  }
}

// ---------- screens ----------

function screen(...children: HTMLElement[]): HTMLElement {
  const box = el('div', 'screen');
  box.append(...children);
  app.replaceChildren(box);
  return box;
}

function menu(): void {
  const pics = el('div', 'title-portraits');
  for (const c of CHARACTERS) pics.append(portrait(c.id));

  const solo = el('button', 'btn danger', '单人游戏（对战 AI）');
  solo.onclick = () => {
    unlockAudio();
    startSolo();
  };
  const create = el('button', 'btn', '创建房间');
  create.onclick = () => {
    unlockAudio();
    void startHosting();
  };
  const code = el('input', 'code-input');
  code.placeholder = '房间码';
  code.maxLength = 5;
  code.autocapitalize = 'characters';
  const join = el('button', 'btn', '加入');
  const doJoin = () => {
    unlockAudio();
    void startJoining(code.value);
  };
  join.onclick = doJoin;
  code.onkeydown = (e) => e.key === 'Enter' && doJoin();
  const joinRow = el('div', 'join-row');
  joinRow.append(code, join);

  const rules = el(
    'p',
    'rules',
    '每轮指定一张桌面牌。轮到你时扣下 1 到 3 张，声称都是桌面牌；小丑可以当任何牌。下家可以喊「骗子」开牌：撒谎的人、或者冤枉别人的人，要对自己扣一次左轮。最后活着的人赢。',
  );
  const buttons = el('div', 'menu-buttons');
  buttons.append(solo, create, joinRow);
  screen(el('h1', 'logo', 'WHOWILLDIE?'), pics, rules, buttons);
}

function renderLobby(): void {
  const s = session!;
  const lobby = s.lobby!;
  const mine = lobby.seats[s.seat]?.character ?? null;
  const takenBy = new Map<CharacterId, number>();
  lobby.seats.forEach((seat) => seat?.character && takenBy.set(seat.character, seat.id));

  const head: HTMLElement[] = [];
  if (lobby.code) {
    const code = el('div', 'room-code');
    code.append(el('span', '', '房间码'), el('b', '', lobby.code));
    head.push(code, el('p', 'hint', '把房间码发给朋友，他们在首页输入就能加入。最多 4 人，空位由 AI 补上。'));
  } else {
    head.push(el('h2', '', '选择你的角色'));
  }

  const grid = el('div', 'roster');
  for (const c of CHARACTERS) {
    const owner = takenBy.get(c.id);
    const b = el('button', 'pick');
    if (c.id === mine) b.classList.add('mine');
    if (owner !== undefined && owner !== s.seat) {
      b.classList.add('taken');
      b.disabled = true;
    }
    b.append(portrait(c.id), el('b', '', c.name), el('span', '', c.blurb));
    if (owner !== undefined && owner !== s.seat) b.append(el('em', '', `玩家 ${owner + 1} 已选`));
    b.onclick = () => s.send({ type: 'pick', character: c.id });
    grid.append(b);
  }

  const seats = el('div', 'seat-list');
  lobby.seats.forEach((seat, i) => {
    const row = el('div', seat ? 'filled' : '');
    const who = seat ? `${seat.character ? character(seat.character).name : '还没选'}${i === s.seat ? '（你）' : ''}${i === lobby.hostSeat ? ' · 房主' : ''}` : '空位 · 开局后由 AI 补上';
    row.textContent = `${i + 1}. ${who}`;
    seats.append(row);
  });

  const actions = el('div', 'menu-buttons');
  if (s.mode !== 'guest') {
    const start = el('button', 'btn danger', '开始游戏');
    start.disabled = !mine;
    start.onclick = () => s.send({ type: 'start' });
    actions.append(start);
  } else {
    actions.append(el('p', 'hint', mine ? '等待房主开始……' : '先选一个角色。'));
  }
  const back = el('button', 'btn', '离开');
  back.onclick = leave;
  actions.append(back);

  screen(...head, grid, lobby.code ? seats : el('span'), actions);
}

menu();

// Debug hook for automated checks.
(window as unknown as { __wwd: () => Session | null }).__wwd = () => session;

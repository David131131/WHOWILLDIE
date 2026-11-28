import type { DataConnection } from 'peerjs';
import { character, CHARACTERS, type CharacterId } from './characters';
import { GameHost } from './net/host';
import { joinRoom, openRoom, type Guest, type Room } from './net/peer';
import type { ClientLink, LobbyInfo, ToClient, ToHost } from './net/protocol';
import { el, overlay, SPEED, toast } from './ui/dom';
import { clearFx } from './ui/fx';
import { logo } from './ui/logo';
import { calm, startScene } from './ui/scene';
import { sfx, unlockAudio } from './ui/sound';
import { feltTile, livePortrait, noiseTile, woodRim } from './ui/sprites';
import { TableClient } from './ui/table';
import './ui/style.css';

const app = document.getElementById('app')!;
const rootStyle = document.documentElement.style;
rootStyle.setProperty('--noise', `url(${noiseTile(7)})`);
rootStyle.setProperty('--felt-tile', `url(${feltTile()})`);
rootStyle.setProperty('--wood-rim', `url(${woodRim()})`);
startScene(() => sfx.thunder());
// Any first tap unlocks audio (browsers need a gesture), and buttons click.
document.addEventListener('pointerdown', () => unlockAudio(), { capture: true });
document.addEventListener('keydown', () => unlockAudio(), { capture: true });
document.addEventListener(
  'click',
  (e) => {
    const b = (e.target as HTMLElement).closest?.('button');
    if (b && !b.closest('.hand') && !b.closest('.me')) sfx.ui();
  },
  { capture: true },
);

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
      if (s.lobby && msg.lobby.seats.filter(Boolean).length > s.lobby.seats.filter(Boolean).length) sfx.join();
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
  clearFx();
  calm();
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
  const waiting = overlay([el('div', 'spinner'), el('h2', '', '正在开房间……')], 'waiting');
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
  const waiting = overlay([el('div', 'spinner'), el('h2', '', '正在进入房间……')], 'waiting');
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

function screen(cls: string, ...children: HTMLElement[]): HTMLElement {
  const box = el('div', `screen ${cls}`);
  box.append(...children);
  app.replaceChildren(box);
  return box;
}

function menu(): void {
  const lineup = el('div', 'lineup');
  CHARACTERS.forEach((c, i) => {
    const seat = el('div', 'lineup-seat');
    seat.style.setProperty('--d', `${i * -0.37}s`);
    seat.append(livePortrait(c.id));
    seat.title = c.name;
    lineup.append(seat);
  });

  const solo = el('button', 'btn danger big', '单人游戏');
  solo.append(el('small', '', '对战 AI'));
  solo.onclick = () => startSolo();
  const create = el('button', 'btn', '创建房间');
  create.onclick = () => void startHosting();
  const code = el('input', 'code-input');
  code.placeholder = '房间码';
  code.maxLength = 5;
  code.autocapitalize = 'characters';
  code.spellcheck = false;
  const join = el('button', 'btn', '加入');
  const doJoin = () => void startJoining(code.value);
  join.onclick = doJoin;
  code.onkeydown = (e) => e.key === 'Enter' && doJoin();
  const joinRow = el('div', 'join-row');
  joinRow.append(code, join);

  const rules = el('details', 'rules');
  const sum = el('summary', '', '怎么玩');
  const list = el('ol');
  for (const line of [
    '每轮指定一张桌面牌（Q、K 或 A），每人 5 张手牌。',
    '轮到你时暗扣 1 到 3 张，声称它们都是桌面牌。小丑可以当任何牌。',
    '下家可以跟牌，也可以喊「骗子」翻开上一手。',
    '撒谎被抓的人，或者冤枉别人的人，对自己扣一次左轮。',
    '六个弹槽，一发子弹，扳机次数不会重置。最后活着的人赢。',
  ])
    list.append(el('li', '', line));
  rules.append(sum, list);

  const buttons = el('div', 'menu-buttons');
  buttons.append(solo, create, joinRow);
  const title = el('div', 'title');
  title.append(logo(), el('p', 'tagline', '一张牌，一把枪，一个骗子。'));
  const foot = el('a', 'foot', '开源 · GitHub');
  foot.href = 'https://github.com/David131131/WHOWILLDIE';
  foot.target = '_blank';
  foot.rel = 'noopener';
  screen('menu', title, lineup, buttons, rules, foot);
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
    const b = el('b', '', lobby.code);
    const copy = el('button', 'btn small', '复制');
    copy.onclick = () => {
      void navigator.clipboard?.writeText(lobby.code!).then(
        () => toast('房间码已复制。'),
        () => toast('复制失败，手动选中房间码吧。'),
      );
    };
    const line = el('div', 'code-line');
    line.append(b, copy);
    code.append(el('span', '', '房间码'), line);
    head.push(code, el('p', 'hint', '把房间码发给朋友，他们在首页输入就能加入。最多 4 人；空位可以加 AI，不加就只有真人对战。'));
  } else {
    head.push(el('h2', 'screen-title', '选择你的角色'));
  }

  const grid = el('div', 'roster');
  CHARACTERS.forEach((c, i) => {
    const owner = takenBy.get(c.id);
    const b = el('button', 'pick');
    b.style.setProperty('--d', `${i * -0.41}s`);
    if (c.id === mine) b.classList.add('mine');
    if (owner !== undefined && owner !== s.seat) {
      b.classList.add('taken');
      b.disabled = true;
    }
    const pic = el('div', 'pick-pic');
    pic.append(livePortrait(c.id));
    b.append(pic, el('b', '', c.name), el('span', 'blurb', c.blurb), el('span', 'style', c.trait));
    if (owner !== undefined && owner !== s.seat) b.append(el('em', '', `玩家 ${owner + 1} 已选`));
    else if (c.id === mine) b.append(el('em', 'you', '你'));
    b.onclick = () => {
      if (c.id !== mine) sfx.select();
      s.send({ type: 'pick', character: c.id });
    };
    grid.append(b);
  });

  const seats = el('div', 'seat-list');
  const bots = lobby.bots ?? [];
  lobby.seats.forEach((seat, i) => {
    const bot = !seat && !!bots[i];
    const row = el('div', seat ? 'filled' : bot ? 'filled bot' : 'empty');
    const icon = el('div', 'seat-icon');
    if (seat?.character) icon.append(livePortrait(seat.character));
    else icon.textContent = seat ? '?' : bot ? 'AI' : '—';
    const who = seat
      ? `${seat.character ? character(seat.character).name : '还没选'}${i === s.seat ? '（你）' : ''}${i === lobby.hostSeat ? ' · 房主' : ''}`
      : bot
        ? 'AI 对手'
        : '空位 · 不加 AI 就不坐人';
    row.append(icon, el('span', 'seat-who', `${i + 1}. ${who}`));
    if (!seat && s.mode === 'host') {
      const t = el('button', 'btn small', bot ? '移除 AI' : '加 AI');
      t.onclick = () => s.send({ type: 'setBot', seat: i, on: !bot });
      row.append(t);
    }
    seats.append(row);
  });
  const players = lobby.seats.filter((x, i) => x || bots[i]).length;

  const actions = el('div', 'menu-buttons');
  if (s.mode !== 'guest') {
    const start = el('button', 'btn danger big', '开始游戏');
    start.disabled = !mine || (!!lobby.code && players < 2);
    if (lobby.code) start.append(el('small', '', players < 2 ? '至少 2 人：等朋友，或加一个 AI' : `${players} 人开局`));
    start.onclick = () => s.send({ type: 'start' });
    actions.append(start);
  } else {
    actions.append(el('p', 'hint waiting-dots', mine ? '等待房主开始' : '先选一个角色。'));
  }
  const back = el('button', 'btn', '离开');
  back.onclick = leave;
  actions.append(back);

  screen('lobby', ...head, grid, lobby.code ? seats : el('span'), actions);
}

menu();

// Debug hook for automated checks.
(window as unknown as { __wwd: () => Session | null }).__wwd = () => session;

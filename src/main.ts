import { chooseAction, type Personality } from './ai';
import {
  applyAction,
  canCallLiar,
  canPlay,
  createGame,
  createRng,
  isHonest,
  mustCallLiar,
  type Action,
  type GameEvent,
  type GameState,
  type Rank,
  viewFor,
} from './engine';
import { cylinder } from './ui/cylinder';
import { sfx, toggleMute, unlockAudio } from './ui/sound';
import { card, noiseTile, portrait, type PortraitKind } from './ui/sprites';
import './ui/style.css';

const HUMAN = 0;
const CAST: { name: string; kind: PortraitKind; personality?: Personality; trait: string }[] = [
  { name: '你', kind: 'you', trait: '' },
  { name: '老鼠', kind: 'rat', personality: 'reckless', trait: '激进 · 爱吹牛' },
  { name: '乌鸦', kind: 'crow', personality: 'cautious', trait: '谨慎 · 怕死' },
  { name: '飞蛾', kind: 'moth', personality: 'wild', trait: '疯子 · 随心所欲' },
];
const SEATS = ['', 'seat-left', 'seat-top', 'seat-right'];
const AI_DELAY = 900;

const app = document.getElementById('app')!;
app.style.setProperty('--noise', `url(${noiseTile(7)})`);

let state: GameState;
let selected = new Set<number>();
let busy = false;
let status = '';
let log: string[] = [];
let botRng = createRng(Date.now());
/** Bumped on every new game so an old game's bot loop stops. */
let gameId = 0;
/** Random tilt for each face-down card on the table, so the pile looks tossed. */
const tilt = new Map<number, number>();

/** `?fast` in the URL speeds up every animation (handy for testing). */
const SPEED = new URLSearchParams(location.search).has('fast') ? 0.05 : 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms * SPEED));
const nameOf = (id: number) => CAST[id]!.name;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function chambers(pulls: number, big = false): HTMLElement {
  const box = el('div', big ? 'chambers big' : 'chambers');
  box.title = `已扣扳机 ${pulls} 次`;
  for (let i = 0; i < 6; i++) box.append(el('i', i < pulls ? 'fired' : ''));
  return box;
}

function pushLog(msg: string): void {
  log = [msg, ...log].slice(0, 8);
}

// ---------- rendering ----------

function render(): void {
  const table = el('div', 'table');
  const log$ = el('div', 'log');
  log.forEach((l) => log$.append(el('div', '', l)));
  table.append(log$);

  const mute = el('button', 'btn mute', '♪');
  mute.onclick = () => (mute.textContent = toggleMute() ? '×' : '♪');
  table.append(mute);

  for (let id = 1; id < state.players.length; id++) {
    const p = state.players[id]!;
    const seat = el('div', `seat ${SEATS[id]}`);
    if (!p.alive) seat.classList.add('dead');
    if (state.current === id && state.phase === 'turn') seat.classList.add('active');
    const pic = el('div', 'portrait');
    pic.append(portrait(CAST[id]!.kind));
    const backs = el('div', 'backs');
    p.hand.forEach(() => backs.append(card('back')));
    seat.append(pic, el('div', 'name', p.name), el('div', 'trait', CAST[id]!.trait), backs, chambers(p.revolver.pulls));
    table.append(seat);
  }

  const felt = el('div', 'felt');
  const sign = el('div', 'rank-sign', `第 ${state.round} 轮 · 桌面牌`);
  sign.append(el('b', '', state.tableRank));
  const pile = el('div', 'pile');
  for (const play of state.plays)
    for (const c of play.cards) {
      if (!tilt.has(c.id)) tilt.set(c.id, Math.round((Math.random() - 0.5) * 30));
      const cv = card('back');
      cv.style.setProperty('--rot', `${tilt.get(c.id)}deg`);
      pile.append(cv);
    }
  felt.append(sign, pile, el('div', 'status', status));
  table.append(felt);

  table.append(renderMe());
  app.replaceChildren(table);
}

function renderMe(): HTMLElement {
  const me = state.players[HUMAN]!;
  const myTurn = state.phase === 'turn' && state.current === HUMAN && !busy;
  const box = el('div', 'me');
  if (myTurn) box.classList.add('active');

  const who = el('div', 'who');
  who.append(portrait('you'), el('div', 'name', me.alive ? '你' : '你（已死）'), chambers(me.revolver.pulls));

  const hand = el('div', 'hand');
  for (const c of me.hand) {
    const b = el('button');
    b.append(card(c.face));
    b.disabled = !myTurn || !canPlay(state);
    b.setAttribute('aria-label', c.face === 'JOKER' ? '小丑' : c.face);
    if (selected.has(c.id)) b.classList.add('sel');
    b.onclick = () => {
      if (selected.has(c.id)) selected.delete(c.id);
      else if (selected.size < 3) selected.add(c.id);
      sfx.select();
      render();
    };
    hand.append(b);
  }

  const actions = el('div', 'actions');
  const play = el('button', 'btn', selected.size ? `出 ${selected.size} 张 ${state.tableRank}` : '选 1-3 张牌');
  play.disabled = !myTurn || !canPlay(state) || selected.size === 0;
  play.onclick = () => humanAct({ type: 'play', playerId: HUMAN, cardIds: [...selected] });
  const liar = el('button', 'btn danger', '骗子！');
  liar.disabled = !myTurn || !canCallLiar(state);
  liar.onclick = () => humanAct({ type: 'callLiar', playerId: HUMAN });
  actions.append(play, liar);

  box.append(who, hand, actions);
  return box;
}

// ---------- overlays ----------

function overlay(content: HTMLElement[], cls = ''): HTMLElement {
  const o = el('div', `overlay ${cls}`);
  const box = el('div', 'box');
  box.append(...content);
  o.append(box);
  document.body.append(o);
  return o;
}

async function showReveal(e: Extract<GameEvent, { type: 'liarCalled' }>, rank: Rank): Promise<void> {
  sfx.liar();
  const title = el('h2', '', `${nameOf(e.callerId)}：「${nameOf(e.accusedId)}，你是骗子！」`);
  const row = el('div', 'reveal');
  const verdict = el('h2', e.wasLie ? 'verdict-lie' : 'verdict-true', '');
  const o = overlay([title, row, verdict]);
  await sleep(500);
  for (const c of e.revealed) {
    const cv = card(c.face);
    if (!isHonest(c, rank)) cv.classList.add('bad');
    row.append(cv);
    sfx.card();
    await sleep(300);
  }
  await sleep(300);
  verdict.textContent = e.wasLie ? `真的在撒谎！${nameOf(e.loserId)}要扣扳机。` : `全是 ${rank}！${nameOf(e.loserId)}冤枉了人，自己扣扳机。`;
  await sleep(1500);
  o.remove();
}

async function showTrigger(e: Extract<GameEvent, { type: 'triggerPulled' }>): Promise<void> {
  const who = nameOf(e.playerId);
  const cyl = cylinder(e.pulls - 1);
  cyl.className = 'cylinder';
  const title = el('h2', '', `${who}举起左轮……`);
  const odds = el('p', '', `第 ${e.pulls} 次扣扳机，中弹几率 1/${7 - e.pulls}`);
  const o = overlay([title, cyl, odds]);
  await sleep(500);
  cyl.classList.add('spin');
  sfx.spin();
  await sleep(1100);
  if (e.died) {
    sfx.bang();
    o.classList.add('flash');
    app.classList.add('shake');
    title.textContent = '砰！';
    title.className = 'verdict-lie';
    odds.textContent = `${who}倒下了。`;
  } else {
    sfx.click();
    title.textContent = '咔哒。';
    odds.textContent = `${who}活了下来。`;
  }
  await sleep(1600);
  app.classList.remove('shake');
  o.remove();
}

/** The human died but bots are still playing: start over, or watch the rest. */
function showDeath(): Promise<void> {
  const again = el('button', 'btn danger', '再来一局');
  const watch = el('button', 'btn', '继续观战');
  const o = overlay([el('h1', '', 'YOU DIED'), el('p', '', '子弹找到了你。剩下的人还在赌命。'), again, watch]);
  return new Promise((resolve) => {
    watch.onclick = () => {
      o.remove();
      resolve();
    };
    again.onclick = () => {
      o.remove();
      newGame();
      resolve();
    };
  });
}

function showGameOver(winner: number): void {
  const won = winner === HUMAN;
  if (won) sfx.win();
  const pic = portrait(CAST[winner]!.kind);
  pic.style.width = pic.style.height = '96px';
  const again = el('button', 'btn', '再来一局');
  const o = overlay([
    el('h1', '', won ? '你活下来了' : 'YOU DIED'),
    pic,
    el('p', '', won ? '酒馆里只剩你一个人。' : `最后活下来的是${nameOf(winner)}。`),
    again,
  ]);
  again.onclick = () => {
    o.remove();
    newGame();
  };
}

// ---------- game flow ----------

async function handleEvents(events: GameEvent[], before: GameState, after: GameState): Promise<void> {
  for (const e of events) {
    switch (e.type) {
      case 'played':
        sfx.card();
        status = `${nameOf(e.playerId)}扣下 ${e.count} 张，声称都是 ${before.tableRank}。`;
        pushLog(status);
        break;
      case 'liarCalled':
        pushLog(`${nameOf(e.callerId)}喊${nameOf(e.accusedId)}骗子：${e.wasLie ? '抓到了' : '冤枉'}`);
        await showReveal(e, before.tableRank);
        break;
      case 'triggerPulled':
        await showTrigger(e);
        pushLog(`${nameOf(e.playerId)}扣扳机：${e.died ? '死了' : '活着'}`);
        if (e.died && e.playerId === HUMAN && after.phase !== 'gameOver') {
          const id = gameId;
          await showDeath();
          if (id !== gameId) return; // a new game was started
        }
        break;
      case 'roundStarted':
        status = `新一轮，桌面牌是 ${e.tableRank}。${nameOf(e.starter)}先出。`;
        pushLog(`第 ${e.round} 轮：桌面牌 ${e.tableRank}`);
        break;
      case 'gameOver':
        state = after;
        render();
        showGameOver(e.winner);
        return;
    }
  }
  state = after;
}

async function act(action: Action): Promise<void> {
  const id = gameId;
  const before = state;
  const { state: after, events } = applyAction(state, action);
  // Show the pile/hand changes before any overlay.
  if (action.type === 'play') {
    state = after;
    selected.clear();
  }
  await handleEvents(events, before, after);
  if (id !== gameId) return;
  render();
}

async function runBots(): Promise<void> {
  const game = gameId;
  while (state.phase === 'turn' && state.current !== HUMAN) {
    busy = true;
    render();
    await sleep(state.players[HUMAN]!.alive ? AI_DELAY : AI_DELAY / 2);
    if (game !== gameId) return;
    const id = state.current;
    const action = chooseAction(viewForBot(id), CAST[id]!.personality!, botRng);
    await act(action);
    if (game !== gameId) return;
  }
  busy = false;
  if (state.phase === 'turn' && state.current === HUMAN) {
    status = mustCallLiar(state)
      ? '你没牌了，只能开牌！'
      : state.lastPlay
        ? `${status} 轮到你：跟牌，还是喊骗子？`
        : `${status} 轮到你出牌。`;
  }
  render();
}

const viewForBot = (id: number) => viewFor(state, id);

async function humanAct(action: Action): Promise<void> {
  if (busy) return;
  const game = gameId;
  busy = true;
  try {
    await act(action);
  } finally {
    if (game === gameId) busy = false;
  }
  if (game === gameId) await runBots();
}

function newGame(): void {
  gameId++;
  busy = false;
  const seed = (Math.random() * 2 ** 32) >>> 0;
  botRng = createRng(seed ^ 0x5bd1e995);
  const created = createGame(
    CAST.map((c) => c.name),
    seed,
  );
  state = created.state;
  log = [];
  tilt.clear();
  selected = new Set();
  const start = created.events[0] as Extract<GameEvent, { type: 'roundStarted' }>;
  status = `桌面牌是 ${start.tableRank}。${nameOf(start.starter)}先出。`;
  pushLog(`第 1 轮：桌面牌 ${start.tableRank}`);
  render();
  void runBots();
}

function titleScreen(): void {
  const pics = el('div', 'title-portraits');
  for (const c of CAST.slice(1)) pics.append(portrait(c.kind));
  const start = el('button', 'btn danger', '入座');
  const o = overlay([
    el('h1', '', 'WHOWILLDIE?'),
    pics,
    el(
      'p',
      '',
      '每轮指定一张桌面牌。轮到你时扣下 1 到 3 张，声称都是桌面牌；小丑可以当任何牌。下家可以喊「骗子」开牌：撒谎的人、或者冤枉别人的人，要对自己扣一次左轮。最后活着的人赢。',
    ),
    start,
  ]);
  start.onclick = () => {
    unlockAudio();
    o.remove();
    newGame();
  };
}

// Render an empty table behind the title so the scene is visible.
state = createGame(CAST.map((c) => c.name), 1).state;
render();
titleScreen();

// Debug hook for automated checks.
(window as unknown as { __wwd: () => GameState }).__wwd = () => state;

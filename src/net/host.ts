import { chooseAction } from '../ai';
import { character, CHARACTERS, type CharacterId } from '../characters';
import { applyAction, createGame, createRng, IllegalAction, viewFor, type GameEvent, type GameState, type Rng } from '../engine';
import { cleanName, SEAT_COUNT, type ClientLink, type LobbyInfo, type SeatInfo, type TableView, type ToHost } from './protocol';

interface Seat {
  /** The player's chosen name; null for AI and for single player. */
  name: string | null;
  character: CharacterId | null;
  /** null = AI-controlled. */
  link: ClientLink | null;
  wasHuman: boolean;
}

export interface HostOptions {
  code: string | null;
  /** Multiplies every wait; 0 makes bots act immediately (tests). */
  speed?: number;
  seed?: number;
}

/** Thinking time before a bot acts. */
const BOT_DELAY = 900;
/** Roughly how long clients spend on the reveal, revolver and re-deal animations. */
const CHALLENGE_DELAY = 9500;
/** Time for the opening shuffle and deal before the first bot moves. */
const DEAL_DELAY = 1800;

/**
 * Authoritative game host. Runs in the room creator's browser (or alone for single player):
 * owns the full GameState, runs bots, validates every action and sends each seat only its own view.
 */
export class GameHost {
  code: string | null;
  /** Lobby seats, indexed by connection id. Before the game starts. */
  private seats: (Seat | null)[] = Array.from({ length: SEAT_COUNT }, () => null);
  /** Empty lobby seats that should get an AI at start (online rooms). */
  private bots: boolean[] = Array.from({ length: SEAT_COUNT }, () => false);
  /** Players at the table, in turn order, once started (empty seats left out). */
  private table: Seat[] = [];
  /** Connection id → player index at the table. */
  private playerOf = new Map<number, number>();
  private state: GameState | null = null;
  private speed: number;
  private rng: Rng;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(opts: HostOptions) {
    this.code = opts.code;
    this.speed = opts.speed ?? 1;
    this.rng = createRng(opts.seed ?? (Math.random() * 2 ** 32) >>> 0);
  }

  get started(): boolean {
    return this.state !== null;
  }

  /** Seat a new human. Returns the seat id, or null if the room is full or already playing. */
  addClient(link: ClientLink): number | null {
    if (this.started) {
      link.send({ type: 'closed', reason: '这一局已经开始了。' });
      return null;
    }
    const id = this.seats.findIndex((s) => s === null);
    if (id < 0) {
      link.send({ type: 'closed', reason: '房间已满。' });
      return null;
    }
    const free = CHARACTERS.find((c) => !this.seats.some((s) => s?.character === c.id));
    this.seats[id] = { name: null, character: free?.id ?? null, link, wasHuman: true };
    this.bots[id] = false;
    link.send({ type: 'welcome', seat: id });
    this.broadcastLobby();
    return id;
  }

  removeClient(id: number): void {
    const seat = this.seat(id);
    if (!seat) return;
    if (!this.started) {
      this.seats[id] = null;
      this.broadcastLobby();
      return;
    }
    // Mid-game: a bot takes over so the table keeps going.
    seat.link = null;
    this.broadcastState([]);
    this.pump();
  }

  /** The seat behind a connection: the lobby seat, or its place at the table once started. */
  private seat(id: number): Seat | null {
    if (!this.started) return this.seats[id] ?? null;
    const p = this.playerOf.get(id);
    return p === undefined ? null : (this.table[p] ?? null);
  }

  handle(id: number, msg: ToHost): void {
    const seat = this.seat(id);
    if (!seat || this.closed) return;
    switch (msg.type) {
      case 'pick': {
        if (this.started) return;
        if (!CHARACTERS.some((c) => c.id === msg.character)) return;
        if (this.seats.some((s, i) => i !== id && s?.character === msg.character)) {
          seat.link?.send({ type: 'error', message: '这个角色已经被选了。' });
          return;
        }
        seat.character = msg.character;
        this.broadcastLobby();
        return;
      }
      case 'profile': {
        if (this.started) return;
        const name = cleanName(msg.name);
        if (name) seat.name = name;
        if (CHARACTERS.some((c) => c.id === msg.character)) {
          if (this.seats.some((x, i) => i !== id && x?.character === msg.character)) {
            if (seat.character)
              seat.link?.send({ type: 'error', message: `${character(msg.character).name}已经被别人选了，先给你换成${character(seat.character).name}，可以在大厅里再换。` });
          } else seat.character = msg.character;
        }
        this.broadcastLobby();
        return;
      }
      case 'start':
        if (id === 0 && !this.started) {
          if (this.code !== null && this.seats.filter((x, i) => x || this.bots[i]).length < 2) {
            seat.link?.send({ type: 'error', message: '至少要两个人才能开局：等朋友加入，或者加一个 AI。' });
            return;
          }
          this.start();
        }
        return;
      case 'setBot':
        if (id !== 0 || this.started || this.code === null) return;
        if (msg.seat < 0 || msg.seat >= SEAT_COUNT || this.seats[msg.seat]) return;
        this.bots[msg.seat] = msg.on;
        this.broadcastLobby();
        return;
      case 'restart': {
        // The host may restart once the game is over, or any time when nobody else is playing.
        const othersHere = this.table.some((s, i) => i !== 0 && s.link);
        if (id === 0 && this.state && (this.state.phase === 'gameOver' || !othersHere)) this.newGame();
        return;
      }
      case 'action': {
        if (!this.state) return;
        if (msg.action.playerId !== this.playerOf.get(id)) {
          seat.link?.send({ type: 'error', message: '不能替别人出牌。' });
          return;
        }
        this.apply(msg.action);
        return;
      }
    }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
  }

  // ---------- internals ----------

  private lobbyInfo(): LobbyInfo {
    return {
      code: this.code,
      seats: this.seats.map((s, id) => (s ? { id, name: s.name, character: s.character } : null)),
      hostSeat: 0,
      bots: this.bots.map((b, i) => b && !this.seats[i]),
    };
  }

  private broadcastLobby(): void {
    const lobby = this.lobbyInfo();
    for (const s of this.seats) s?.link?.send({ type: 'lobby', lobby });
  }

  private start(): void {
    // Fill empty seats (and humans who never picked) with unused characters.
    // Single player fills every empty seat with AI; an online room only the seats the host asked for.
    const unused = () => CHARACTERS.filter((c) => !this.seats.some((s) => s?.character === c.id));
    for (let i = 0; i < SEAT_COUNT; i++) {
      const s = this.seats[i];
      if (!s) {
        if (this.code !== null && !this.bots[i]) continue;
        const pool = unused();
        this.seats[i] = { name: null, character: pool[Math.floor(this.rng() * pool.length)]!.id, link: null, wasHuman: false };
      } else if (!s.character) s.character = unused()[0]!.id;
    }
    // Close the gaps: players sit in seat order, and each connection maps to its place.
    this.table = [];
    this.playerOf.clear();
    this.seats.forEach((s, i) => {
      if (!s) return;
      this.playerOf.set(i, this.table.length);
      this.table.push(s);
    });
    this.newGame();
  }

  private newGame(): void {
    const names = this.table.map((s) => this.displayName(s));
    const { state, events } = createGame(names, (this.rng() * 2 ** 32) >>> 0);
    this.state = state;
    this.broadcastState(events);
    this.pump(false, true);
  }

  private seatInfo(): SeatInfo[] {
    return this.table.map((s, id) => ({
      id,
      name: this.displayName(s),
      character: s.character!,
      kind: s.link ? 'human' : 'bot',
      connected: !s.wasHuman || s.link !== null,
    }));
  }

  private displayName(s: Seat): string {
    return s.name ?? character(s.character!).name;
  }

  viewOf(id: number): TableView {
    const st = this.state!;
    return { ...viewFor(st, id), seats: this.seatInfo(), phase: st.phase, winner: st.winner };
  }

  private broadcastState(events: GameEvent[]): void {
    this.table.forEach((s, id) => s.link?.send({ type: 'update', view: this.viewOf(id), events }));
  }

  private apply(action: Parameters<typeof applyAction>[1]): void {
    const st = this.state!;
    try {
      const { state, events } = applyAction(st, action);
      this.state = state;
      this.broadcastState(events);
      this.pump(events.some((e) => e.type === 'liarCalled'));
    } catch (e) {
      if (!(e instanceof IllegalAction)) throw e;
      this.table[action.playerId]?.link?.send({ type: 'error', message: e.message });
    }
  }

  /** If it's a bot's turn, schedule its move. */
  private pump(afterChallenge = false, newDeal = false): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const st = this.state;
    if (!st || st.phase !== 'turn' || this.closed) return;
    const seat = this.table[st.current]!;
    if (seat.link) return;
    const delay = (BOT_DELAY + (afterChallenge ? CHALLENGE_DELAY : 0) + (newDeal ? DEAL_DELAY : 0)) * this.speed;
    const move = () => {
      this.timer = null;
      const now = this.state!;
      if (now.phase !== 'turn' || this.table[now.current]!.link) return;
      const p = character(this.table[now.current]!.character!).personality;
      this.apply(chooseAction(viewFor(now, now.current), p, this.rng));
    };
    if (delay === 0) queueMicrotask(move);
    else this.timer = setTimeout(move, delay);
  }
}

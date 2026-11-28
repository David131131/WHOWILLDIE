import { chooseAction } from '../ai';
import { character, CHARACTERS, type CharacterId } from '../characters';
import { applyAction, createGame, createRng, IllegalAction, viewFor, type GameEvent, type GameState, type Rng } from '../engine';
import { SEAT_COUNT, type ClientLink, type LobbyInfo, type SeatInfo, type TableView, type ToHost } from './protocol';

interface Seat {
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
  private seats: (Seat | null)[] = Array.from({ length: SEAT_COUNT }, () => null);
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
    this.seats[id] = { character: free?.id ?? null, link, wasHuman: true };
    link.send({ type: 'welcome', seat: id });
    this.broadcastLobby();
    return id;
  }

  removeClient(id: number): void {
    const seat = this.seats[id];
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

  handle(id: number, msg: ToHost): void {
    const seat = this.seats[id];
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
      case 'start':
        if (id === 0 && !this.started) this.start();
        return;
      case 'restart': {
        // The host may restart once the game is over, or any time when nobody else is playing.
        const othersHere = this.seats.some((s, i) => i !== 0 && s?.link);
        if (id === 0 && this.state && (this.state.phase === 'gameOver' || !othersHere)) this.newGame();
        return;
      }
      case 'action': {
        if (!this.state) return;
        if (msg.action.playerId !== id) {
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
      seats: this.seats.map((s, id) => (s ? { id, character: s.character } : null)),
      hostSeat: 0,
    };
  }

  private broadcastLobby(): void {
    const lobby = this.lobbyInfo();
    for (const s of this.seats) s?.link?.send({ type: 'lobby', lobby });
  }

  private start(): void {
    // Fill empty seats (and humans who never picked) with unused characters.
    const unused = () => CHARACTERS.filter((c) => !this.seats.some((s) => s?.character === c.id));
    for (let i = 0; i < SEAT_COUNT; i++) {
      const s = this.seats[i];
      if (!s) {
        const pool = unused();
        this.seats[i] = { character: pool[Math.floor(this.rng() * pool.length)]!.id, link: null, wasHuman: false };
      } else if (!s.character) s.character = unused()[0]!.id;
    }
    this.newGame();
  }

  private newGame(): void {
    const names = this.seats.map((s) => character(s!.character!).name);
    const { state, events } = createGame(names, (this.rng() * 2 ** 32) >>> 0);
    this.state = state;
    this.broadcastState(events);
    this.pump(false, true);
  }

  private seatInfo(): SeatInfo[] {
    return this.seats.map((s, id) => ({
      id,
      character: s!.character!,
      kind: s!.link ? 'human' : 'bot',
      connected: !s!.wasHuman || s!.link !== null,
    }));
  }

  viewOf(id: number): TableView {
    const st = this.state!;
    return { ...viewFor(st, id), seats: this.seatInfo(), phase: st.phase, winner: st.winner };
  }

  private broadcastState(events: GameEvent[]): void {
    this.seats.forEach((s, id) => s?.link?.send({ type: 'update', view: this.viewOf(id), events }));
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
      this.seats[action.playerId]?.link?.send({ type: 'error', message: e.message });
    }
  }

  /** If it's a bot's turn, schedule its move. */
  private pump(afterChallenge = false, newDeal = false): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const st = this.state;
    if (!st || st.phase !== 'turn' || this.closed) return;
    const seat = this.seats[st.current]!;
    if (seat.link) return;
    const delay = (BOT_DELAY + (afterChallenge ? CHALLENGE_DELAY : 0) + (newDeal ? DEAL_DELAY : 0)) * this.speed;
    const move = () => {
      this.timer = null;
      const now = this.state!;
      if (now.phase !== 'turn' || this.seats[now.current]!.link) return;
      const p = character(this.seats[now.current]!.character!).personality;
      this.apply(chooseAction(viewFor(now, now.current), p, this.rng));
    };
    if (delay === 0) queueMicrotask(move);
    else this.timer = setTimeout(move, delay);
  }
}

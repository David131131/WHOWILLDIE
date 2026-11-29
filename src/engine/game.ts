import { buildDeck, CHAMBERS, HAND_SIZE, isHonest, MAX_PLAY, RANKS } from './deck';
import { createRng, randInt, shuffle, type Rng } from './rng';
import type { Action, GameEvent, GameState, Player, StepResult } from './types';

export class IllegalAction extends Error {}

function rngFor(state: Pick<GameState, 'seed' | 'step'>): Rng {
  return createRng((state.seed ^ Math.imul(state.step + 1, 0x9e3779b1)) >>> 0);
}

function clone(state: GameState): GameState {
  return structuredClone(state);
}

export function alivePlayers(state: GameState): Player[] {
  return state.players.filter((p) => p.alive);
}

/** Next alive player after `from` in this round's direction (wrapping, never `from` itself), optionally requiring cards in hand. */
function nextAlive(state: GameState, from: number, needCards = false): number | null {
  const n = state.players.length;
  for (let k = 1; k < n; k++) {
    const p = state.players[(((from + k * state.direction) % n) + n) % n]!;
    if (p.alive && (!needCards || p.hand.length > 0)) return p.id;
  }
  return null;
}

/** Deal fresh hands, pick a new table rank and choose the starting player. */
function startRound(state: GameState, preferredStarter: number, events: GameEvent[]): void {
  const rng = rngFor(state);
  state.step++;
  const deck = shuffle(buildDeck(), rng);
  for (const p of state.players) p.hand = p.alive ? deck.splice(0, HAND_SIZE) : [];
  state.tableRank = RANKS[randInt(rng, RANKS.length)]!;
  state.plays = [];
  state.lastPlay = null;
  state.round++;
  // Odd rounds go clockwise, even rounds counter-clockwise.
  state.direction = state.round % 2 === 1 ? 1 : -1;
  const starterPlayer = state.players[preferredStarter];
  state.current = starterPlayer?.alive ? preferredStarter : nextAlive(state, preferredStarter)!;
  events.push({ type: 'roundStarted', round: state.round, tableRank: state.tableRank, starter: state.current, direction: state.direction });
}

export function createGame(names: string[], seed: number = Date.now()): StepResult {
  if (names.length < 2 || names.length > 4) throw new Error('WHOWILLDIE? needs 2-4 players');
  const rng = createRng(seed >>> 0);
  const players: Player[] = names.map((name, id) => ({
    id,
    name,
    hand: [],
    alive: true,
    revolver: { bulletChamber: randInt(rng, CHAMBERS), pulls: 0 },
  }));
  const state: GameState = {
    players,
    tableRank: 'Q',
    current: 0,
    direction: 1,
    lastPlay: null,
    plays: [],
    round: 0,
    phase: 'turn',
    winner: null,
    seed: seed >>> 0,
    step: 0,
  };
  const events: GameEvent[] = [];
  startRound(state, randInt(rng, names.length), events);
  return { state, events };
}

/**
 * True when the current player has no choice but to call liar: they have no cards left.
 * This only happens when nobody else holding cards could take the turn.
 */
export function mustCallLiar(state: GameState): boolean {
  if (state.phase !== 'turn' || !state.lastPlay) return false;
  return state.players[state.current]!.hand.length === 0;
}

export function canCallLiar(state: GameState): boolean {
  return state.phase === 'turn' && state.lastPlay !== null && state.lastPlay.playerId !== state.current;
}

export function canPlay(state: GameState): boolean {
  const me = state.players[state.current]!;
  return state.phase === 'turn' && me.hand.length > 0 && !mustCallLiar(state);
}

function pullTrigger(state: GameState, playerId: number, events: GameEvent[]): void {
  const p = state.players[playerId]!;
  const died = p.revolver.pulls === p.revolver.bulletChamber;
  p.revolver.pulls++;
  if (died) p.alive = false;
  events.push({ type: 'triggerPulled', playerId, died, pulls: p.revolver.pulls });
}

export function applyAction(prev: GameState, action: Action): StepResult {
  if (prev.phase !== 'turn') throw new IllegalAction('Game is over');
  if (action.playerId !== prev.current) throw new IllegalAction('Not your turn');
  const state = clone(prev);
  const events: GameEvent[] = [];
  const me = state.players[state.current]!;

  if (action.type === 'play') {
    if (!canPlay(state)) throw new IllegalAction('You cannot play now');
    const ids = new Set(action.cardIds);
    if (ids.size < 1 || ids.size > MAX_PLAY || ids.size !== action.cardIds.length) {
      throw new IllegalAction(`Play 1-${MAX_PLAY} distinct cards`);
    }
    const cards = me.hand.filter((c) => ids.has(c.id));
    if (cards.length !== ids.size) throw new IllegalAction('Card not in hand');
    me.hand = me.hand.filter((c) => !ids.has(c.id));
    state.lastPlay = { playerId: me.id, cards };
    state.plays.push(state.lastPlay);
    events.push({ type: 'played', playerId: me.id, count: cards.length });

    // Pass the turn to the next player who still holds cards. If nobody else does, the next alive
    // player takes the turn anyway, empty-handed, and must call liar on this play.
    const next = nextAlive(state, me.id, true) ?? nextAlive(state, me.id)!;
    state.current = next;
    return { state, events };
  }

  // callLiar
  if (!canCallLiar(state)) throw new IllegalAction('Nothing to call');
  const accused = state.lastPlay!;
  const wasLie = !accused.cards.every((c) => isHonest(c, state.tableRank));
  const loserId = wasLie ? accused.playerId : me.id;
  events.push({ type: 'liarCalled', callerId: me.id, accusedId: accused.playerId, revealed: accused.cards, wasLie, loserId });
  pullTrigger(state, loserId, events);

  const alive = alivePlayers(state);
  if (alive.length === 1) {
    state.phase = 'gameOver';
    state.winner = alive[0]!.id;
    events.push({ type: 'gameOver', winner: state.winner });
    return { state, events };
  }
  startRound(state, loserId, events);
  return { state, events };
}

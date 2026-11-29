export type Rank = 'Q' | 'K' | 'A';
export type CardFace = Rank | 'JOKER';

export interface Card {
  id: number;
  face: CardFace;
}

export interface Revolver {
  /** Chamber index (0-5) holding the bullet. Hidden from players. */
  bulletChamber: number;
  /** How many times the trigger has been pulled. */
  pulls: number;
}

export interface Player {
  id: number;
  name: string;
  hand: Card[];
  alive: boolean;
  revolver: Revolver;
}

export interface Play {
  playerId: number;
  cards: Card[];
}

export type Phase = 'turn' | 'gameOver';

export interface GameState {
  players: Player[];
  tableRank: Rank;
  /** Whose turn it is. */
  current: number;
  /** Turn order this round: 1 = clockwise (to the left), -1 = counter-clockwise. Alternates every round. */
  direction: 1 | -1;
  /** The most recent face-down play this round, if any. */
  lastPlay: Play | null;
  /** Every face-down play made this round, in order. */
  plays: Play[];
  round: number;
  phase: Phase;
  winner: number | null;
  /** RNG cursor: the engine re-derives randomness from seed + step for pure transitions. */
  seed: number;
  step: number;
}

export type Action =
  | { type: 'play'; playerId: number; cardIds: number[] }
  | { type: 'callLiar'; playerId: number };

export type GameEvent =
  | { type: 'roundStarted'; round: number; tableRank: Rank; starter: number; direction: 1 | -1 }
  | { type: 'played'; playerId: number; count: number }
  | { type: 'liarCalled'; callerId: number; accusedId: number; revealed: Card[]; wasLie: boolean; loserId: number }
  | { type: 'triggerPulled'; playerId: number; died: boolean; pulls: number }
  | { type: 'gameOver'; winner: number };

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}

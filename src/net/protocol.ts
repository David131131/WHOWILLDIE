import type { CharacterId } from '../characters';
import type { Action, GameEvent, Phase } from '../engine';
import type { PlayerView } from '../engine/view';

export const SEAT_COUNT = 4;

export interface SeatInfo {
  id: number;
  character: CharacterId;
  kind: 'human' | 'bot';
  /** False when a human dropped and a bot took over their seat. */
  connected: boolean;
}

export interface TableView extends PlayerView {
  seats: SeatInfo[];
  phase: Phase;
  winner: number | null;
}

export interface LobbyInfo {
  /** Room code, or null for a single-player table. */
  code: string | null;
  /** Human seats so far; bots are added at start. */
  seats: (null | { id: number; character: CharacterId | null })[];
  hostSeat: number;
}

/** Host → client. */
export type ToClient =
  | { type: 'welcome'; seat: number }
  | { type: 'lobby'; lobby: LobbyInfo }
  | { type: 'update'; view: TableView; events: GameEvent[] }
  | { type: 'error'; message: string }
  | { type: 'closed'; reason: string };

/** Client → host. */
export type ToHost =
  | { type: 'pick'; character: CharacterId }
  | { type: 'start' }
  | { type: 'action'; action: Action }
  | { type: 'restart' };

/** Anything that can carry messages to one client: a direct call, or a WebRTC data channel. */
export interface ClientLink {
  send(msg: ToClient): void;
}

import type { CharacterId } from '../characters';
import type { Action, GameEvent, Phase } from '../engine';
import type { PlayerView } from '../engine/view';

export const SEAT_COUNT = 4;

export interface SeatInfo {
  id: number;
  /** Display name: the player's own name, or the character's name for AI. */
  name: string;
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
  seats: (null | { id: number; name: string | null; character: CharacterId | null })[];
  hostSeat: number;
  /** Empty seats the host wants an AI in (online rooms only; single player always fills with AI). */
  bots: boolean[];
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
  /** Sent right after joining: the name and character chosen on the profile page. */
  | { type: 'profile'; name: string; character: CharacterId }
  | { type: 'start' }
  /** Host only, before the game starts: put an AI in an empty seat, or take it out. */
  | { type: 'setBot'; seat: number; on: boolean }
  | { type: 'action'; action: Action }
  | { type: 'restart' };

/** Anything that can carry messages to one client: a direct call, or a WebRTC data channel. */
export interface ClientLink {
  send(msg: ToClient): void;
}

/** Trim a player name, drop control characters and cap its length. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return [...raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').trim()].slice(0, NAME_MAX).join('');
}
export const NAME_MAX = 8;

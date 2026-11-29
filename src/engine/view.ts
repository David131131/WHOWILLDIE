import { canCallLiar, canPlay, mustCallLiar } from './game';
import type { Card, GameState, Rank } from './types';

/** What one player is allowed to know. AI (and, later, network clients) only ever see this. */
export interface PlayerView {
  me: number;
  hand: Card[];
  tableRank: Rank;
  current: number;
  /** 1 = clockwise, -1 = counter-clockwise. */
  direction: 1 | -1;
  round: number;
  /** Cards this player has put face down this round (they remember what they were). */
  myPlayed: Card[];
  lastPlay: { playerId: number; count: number } | null;
  pileCount: number;
  players: { id: number; name: string; alive: boolean; handCount: number; pulls: number }[];
  canPlay: boolean;
  canCallLiar: boolean;
  mustCallLiar: boolean;
}

export function viewFor(state: GameState, me: number): PlayerView {
  const isMyTurn = state.current === me;
  return {
    me,
    hand: state.players[me]!.hand.slice(),
    tableRank: state.tableRank,
    current: state.current,
    direction: state.direction,
    round: state.round,
    myPlayed: state.plays.filter((p) => p.playerId === me).flatMap((p) => p.cards),
    lastPlay: state.lastPlay ? { playerId: state.lastPlay.playerId, count: state.lastPlay.cards.length } : null,
    pileCount: state.plays.reduce((n, p) => n + p.cards.length, 0),
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      handCount: p.hand.length,
      pulls: p.revolver.pulls,
    })),
    canPlay: isMyTurn && canPlay(state),
    canCallLiar: isMyTurn && canCallLiar(state),
    mustCallLiar: isMyTurn && mustCallLiar(state),
  };
}

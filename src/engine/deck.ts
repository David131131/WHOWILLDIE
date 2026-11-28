import type { Card, CardFace, Rank } from './types';

export const RANKS: readonly Rank[] = ['Q', 'K', 'A'];
export const HAND_SIZE = 5;
export const CHAMBERS = 6;
export const MAX_PLAY = 3;

/** 6 Queens, 6 Kings, 6 Aces and 2 Jokers (wild). */
export function buildDeck(): Card[] {
  const faces: CardFace[] = [];
  for (const r of RANKS) for (let i = 0; i < 6; i++) faces.push(r);
  faces.push('JOKER', 'JOKER');
  return faces.map((face, id) => ({ id, face }));
}

/** A card counts as "honest" if it matches the table rank or is a Joker. */
export function isHonest(card: Card, tableRank: Rank): boolean {
  return card.face === 'JOKER' || card.face === tableRank;
}

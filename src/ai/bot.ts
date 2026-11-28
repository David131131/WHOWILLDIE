import { buildDeck, isHonest, MAX_PLAY } from '../engine/deck';
import { shuffle, type Rng } from '../engine/rng';
import type { Action, Card } from '../engine/types';
import type { PlayerView } from '../engine/view';

export type Personality = 'cautious' | 'reckless' | 'wild';

interface Traits {
  /** Multiplier on the estimated chance the last play was a lie. */
  suspicion: number;
  /** Base chance to slip a bluff card in even when holding honest cards. */
  bluffRate: number;
  /** How much each pull already taken on their own revolver makes them avoid calling. */
  fear: number;
  /** Random noise added to every decision. */
  noise: number;
  /** Preferred number of cards per play. */
  greed: number;
}

export const TRAITS: Record<Personality, Traits> = {
  cautious: { suspicion: 0.85, bluffRate: 0.05, fear: 0.08, noise: 0.05, greed: 2 },
  reckless: { suspicion: 0.95, bluffRate: 0.15, fear: 0, noise: 0.1, greed: 1 },
  wild: { suspicion: 1, bluffRate: 0.2, fear: 0.03, noise: 0.25, greed: 1 },
};

/** n choose k as a float (small numbers only). */
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

/**
 * Chance that a face-down play of `count` cards contains at least one card that is neither the
 * table rank nor a Joker, if the play were a random draw from every card this player hasn't seen.
 */
export function chanceOfLie(view: PlayerView, count: number): number {
  const deck = buildDeck();
  const totalHonest = deck.filter((c) => isHonest(c, view.tableRank)).length;
  const seen = [...view.hand, ...view.myPlayed];
  const unseen = deck.length - seen.length;
  const unseenHonest = totalHonest - seen.filter((c) => isHonest(c, view.tableRank)).length;
  if (unseenHonest < count) return 1; // not enough honest cards left anywhere: must be a lie
  return 1 - choose(unseenHonest, count) / choose(unseen, count);
}

function shouldCall(view: PlayerView, t: Traits, rng: Rng): boolean {
  if (view.mustCallLiar) return true;
  if (!view.canCallLiar || !view.lastPlay) return false;
  const me = view.players[view.me]!;
  const accused = view.players[view.lastPlay.playerId]!;

  // Random-draw odds overstate lying: people play honest cards when they have them, so discount.
  let p = chanceOfLie(view, view.lastPlay.count) * 0.6 * t.suspicion;
  // The accused just emptied their hand: if we don't call, they're safe this round.
  if (accused.handCount === 0) p += 0.15;
  // We hold nothing honest, so playing means bluffing ourselves.
  if (!view.hand.some((c) => isHonest(c, view.tableRank))) p += 0.2;
  // Every pull we've survived makes the next one deadlier.
  p -= me.pulls * t.fear;
  p += (rng() - 0.5) * 2 * t.noise;
  return p > 0.5;
}

function choosePlay(view: PlayerView, t: Traits, rng: Rng): number[] {
  const honest = shuffle(view.hand.filter((c) => isHonest(c, view.tableRank)), rng);
  const bluffs = shuffle(view.hand.filter((c) => !isHonest(c, view.tableRank)), rng);
  // Save Jokers for last: spend real table cards first.
  honest.sort((a, b) => Number(a.face === 'JOKER') - Number(b.face === 'JOKER'));

  const wiggle = Math.round((rng() - 0.5) * 2 * t.noise * 2);
  let size = Math.max(1, Math.min(MAX_PLAY, t.greed + wiggle, view.hand.length));
  const picked: Card[] = [];

  if (honest.length === 0) {
    // Forced bluff: keep it small so it looks plausible.
    size = rng() < t.bluffRate + 0.5 ? 1 : Math.min(2, size);
    picked.push(...bluffs.slice(0, size));
  } else {
    picked.push(...honest.slice(0, size));
    // Pad or swap in bluffs to get rid of junk cards.
    while (picked.length < size && bluffs.length > 0 && rng() < t.bluffRate * 2) picked.push(bluffs.shift()!);
    if (bluffs.length > 0 && picked.length > 1 && rng() < t.bluffRate) picked[picked.length - 1] = bluffs.shift()!;
  }
  return picked.map((c) => c.id);
}

export function chooseAction(view: PlayerView, personality: Personality, rng: Rng): Action {
  const t = TRAITS[personality];
  if (shouldCall(view, t, rng) || !view.canPlay) return { type: 'callLiar', playerId: view.me };
  return { type: 'play', playerId: view.me, cardIds: choosePlay(view, t, rng) };
}

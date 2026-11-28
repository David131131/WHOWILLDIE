import { chanceOfLie, chooseAction, type Personality } from '../src/ai';
import { applyAction, createGame, createRng, viewFor, type Card, type GameState } from '../src/engine';

const NAMES = ['You', 'Rat', 'Crow', 'Moth'];
const ALL: Personality[] = ['cautious', 'reckless', 'wild'];

function hand(faces: Card['face'][]): Card[] {
  return faces.map((face, i) => ({ id: 500 + i, face }));
}

describe('chanceOfLie', () => {
  it('is certain when the honest cards are all accounted for', () => {
    const { state } = createGame(NAMES, 1);
    state.tableRank = 'Q';
    state.players[0]!.hand = hand(['Q', 'Q', 'Q', 'Q', 'Q']);
    state.plays = [{ playerId: 0, cards: hand(['Q', 'JOKER', 'JOKER']) }];
    expect(chanceOfLie(viewFor(state, 0), 1)).toBe(1);
  });

  it('grows with the number of cards played', () => {
    const { state } = createGame(NAMES, 1);
    const v = viewFor(state, 0);
    expect(chanceOfLie(v, 3)).toBeGreaterThan(chanceOfLie(v, 1));
  });
});

describe('chooseAction', () => {
  it('only uses cards from its own hand and plays 1-3', () => {
    for (const p of ALL) {
      for (let seed = 0; seed < 50; seed++) {
        const { state } = createGame(NAMES, seed);
        const a = chooseAction(viewFor(state, state.current), p, createRng(seed));
        expect(a.type).toBe('play');
        if (a.type !== 'play') continue;
        const mine = new Set(state.players[state.current]!.hand.map((c) => c.id));
        expect(a.cardIds.length).toBeGreaterThanOrEqual(1);
        expect(a.cardIds.length).toBeLessThanOrEqual(3);
        expect(a.cardIds.every((id) => mine.has(id))).toBe(true);
      }
    }
  });

  it('calls liar when it is forced to', () => {
    const { state } = createGame(NAMES, 2);
    state.current = 1;
    state.players[1]!.hand = [];
    state.lastPlay = { playerId: 0, cards: hand(['K']) };
    state.plays = [state.lastPlay];
    for (const p of ALL) expect(chooseAction(viewFor(state, 1), p, createRng(3)).type).toBe('callLiar');
  });

  it('calls a play that cannot be honest', () => {
    const { state } = createGame(NAMES, 4);
    state.current = 1;
    state.tableRank = 'A';
    state.players[1]!.hand = hand(['A', 'A', 'A', 'A', 'JOKER']);
    state.lastPlay = { playerId: 0, cards: hand(['K', 'K', 'Q']) };
    state.plays = [{ playerId: 1, cards: hand(['A', 'A', 'JOKER']) }, state.lastPlay];
    for (const p of ALL) expect(chooseAction(viewFor(state, 1), p, createRng(5)).type).toBe('callLiar');
  });

  it('a cautious bot with honest cards does not open with a bluff', () => {
    let bluffs = 0;
    for (let seed = 0; seed < 200; seed++) {
      const { state } = createGame(NAMES, seed);
      const me = state.players[state.current]!;
      if (!me.hand.some((c) => c.face === state.tableRank || c.face === 'JOKER')) continue;
      const a = chooseAction(viewFor(state, me.id), 'cautious', createRng(seed));
      if (a.type !== 'play') continue;
      const played = me.hand.filter((c) => a.cardIds.includes(c.id));
      if (played.some((c) => c.face !== state.tableRank && c.face !== 'JOKER')) bluffs++;
    }
    expect(bluffs).toBeLessThan(20);
  });
});

describe('bot-only games', () => {
  function playOut(seed: number, cast: Personality[]): GameState {
    let { state } = createGame(cast, seed);
    const rng = createRng(seed + 99);
    for (let guard = 0; state.phase === 'turn'; guard++) {
      if (guard > 2000) throw new Error(`seed ${seed} stalled`);
      state = applyAction(state, chooseAction(viewFor(state, state.current), cast[state.current]!, rng)).state;
    }
    return state;
  }

  it('finish with one winner, never making an illegal move', () => {
    const wins: Record<string, number> = {};
    for (let seed = 0; seed < 400; seed++) {
      const cast: Personality[] = ['cautious', 'reckless', 'wild', ALL[seed % 3]!];
      const end = playOut(seed, cast);
      expect(end.players.filter((p) => p.alive)).toHaveLength(1);
      const w = cast[end.winner!]!;
      wins[w] = (wins[w] ?? 0) + 1;
    }
    // No personality should be hopeless or unbeatable.
    for (const p of ALL) expect(wins[p] ?? 0).toBeGreaterThan(30);
  });
});

import {
  applyAction,
  buildDeck,
  canCallLiar,
  canPlay,
  createGame,
  IllegalAction,
  isHonest,
  mustCallLiar,
  type Card,
  type GameState,
} from '../src/engine';

const NAMES = ['You', 'Rat', 'Crow', 'Moth'];

function setHand(state: GameState, playerId: number, faces: Card['face'][]): void {
  state.players[playerId]!.hand = faces.map((face, i) => ({ id: 1000 + playerId * 10 + i, face }));
}

describe('deck', () => {
  it('has 6 Q, 6 K, 6 A and 2 Jokers', () => {
    const deck = buildDeck();
    expect(deck).toHaveLength(20);
    for (const f of ['Q', 'K', 'A'] as const) expect(deck.filter((c) => c.face === f)).toHaveLength(6);
    expect(deck.filter((c) => c.face === 'JOKER')).toHaveLength(2);
  });

  it('treats Jokers as honest for any table rank', () => {
    expect(isHonest({ id: 0, face: 'JOKER' }, 'K')).toBe(true);
    expect(isHonest({ id: 0, face: 'Q' }, 'K')).toBe(false);
  });
});

describe('createGame', () => {
  it('deals 5 unique cards to each of 4 players', () => {
    const { state, events } = createGame(NAMES, 42);
    const ids = state.players.flatMap((p) => p.hand.map((c) => c.id));
    expect(state.players.every((p) => p.hand.length === 5)).toBe(true);
    expect(new Set(ids).size).toBe(20);
    expect(events[0]).toMatchObject({ type: 'roundStarted', round: 1 });
  });

  it('is deterministic for the same seed', () => {
    expect(createGame(NAMES, 7).state).toEqual(createGame(NAMES, 7).state);
  });

  it('rejects bad player counts', () => {
    expect(() => createGame(['solo'])).toThrow();
    expect(() => createGame(['a', 'b', 'c', 'd', 'e'])).toThrow();
  });
});

describe('turns', () => {
  it('first player of a round cannot call liar', () => {
    const { state } = createGame(NAMES, 1);
    expect(canCallLiar(state)).toBe(false);
    expect(() => applyAction(state, { type: 'callLiar', playerId: state.current })).toThrow(IllegalAction);
  });

  it('rejects out-of-turn, empty, oversized and foreign plays', () => {
    const { state } = createGame(NAMES, 1);
    const me = state.players[state.current]!;
    const other = (state.current + 1) % 4;
    expect(() => applyAction(state, { type: 'play', playerId: other, cardIds: [state.players[other]!.hand[0]!.id] })).toThrow(IllegalAction);
    expect(() => applyAction(state, { type: 'play', playerId: me.id, cardIds: [] })).toThrow(IllegalAction);
    expect(() => applyAction(state, { type: 'play', playerId: me.id, cardIds: me.hand.slice(0, 4).map((c) => c.id) })).toThrow(IllegalAction);
    expect(() => applyAction(state, { type: 'play', playerId: me.id, cardIds: [state.players[other]!.hand[0]!.id] })).toThrow(IllegalAction);
  });

  it('a play moves cards to the pile and passes the turn', () => {
    const { state } = createGame(NAMES, 1);
    const me = state.players[state.current]!;
    const { state: s2, events } = applyAction(state, { type: 'play', playerId: me.id, cardIds: [me.hand[0]!.id, me.hand[1]!.id] });
    expect(s2.players[me.id]!.hand).toHaveLength(3);
    expect(s2.plays.flatMap((p) => p.cards)).toHaveLength(2);
    expect(s2.current).toBe((me.id + 1) % 4);
    expect(events).toEqual([{ type: 'played', playerId: me.id, count: 2 }]);
    expect(state.plays).toHaveLength(0); // original state untouched
  });
});

describe('calling liar', () => {
  function setup(accusedFaces: Card['face'][]) {
    const { state } = createGame(NAMES, 3);
    state.current = 0;
    state.tableRank = 'K';
    setHand(state, 0, accusedFaces);
    const played = applyAction(state, { type: 'play', playerId: 0, cardIds: state.players[0]!.hand.map((c) => c.id) });
    return played.state;
  }

  it('a caught liar pulls the trigger', () => {
    const s = setup(['K', 'Q']);
    const { events } = applyAction(s, { type: 'callLiar', playerId: 1 });
    expect(events[0]).toMatchObject({ type: 'liarCalled', wasLie: true, loserId: 0 });
    expect(events[1]).toMatchObject({ type: 'triggerPulled', playerId: 0 });
  });

  it('a wrong accusation makes the caller pull the trigger (Jokers are honest)', () => {
    const s = setup(['K', 'JOKER']);
    const { events } = applyAction(s, { type: 'callLiar', playerId: 1 });
    expect(events[0]).toMatchObject({ wasLie: false, loserId: 1 });
    expect(events[1]).toMatchObject({ type: 'triggerPulled', playerId: 1 });
  });

  it('after a challenge a new round is dealt and the loser starts if alive', () => {
    const s = setup(['Q']);
    s.players[0]!.revolver = { bulletChamber: 5, pulls: 0 }; // survives
    const { state, events } = applyAction(s, { type: 'callLiar', playerId: 1 });
    expect(events.at(-1)).toMatchObject({ type: 'roundStarted', round: 2, starter: 0 });
    expect(state.lastPlay).toBeNull();
    expect(state.plays).toHaveLength(0);
    expect(state.players.every((p) => p.hand.length === 5)).toBe(true);
  });

  it('the bullet kills on its chamber and the dead are skipped', () => {
    const s = setup(['Q']);
    s.players[0]!.revolver = { bulletChamber: 0, pulls: 0 };
    const { state, events } = applyAction(s, { type: 'callLiar', playerId: 1 });
    expect(events[1]).toMatchObject({ type: 'triggerPulled', playerId: 0, died: true });
    expect(state.players[0]!.alive).toBe(false);
    expect(state.players[0]!.hand).toHaveLength(0);
    // round 2 runs counter-clockwise, so the seat after the dead player is 3
    expect(state.direction).toBe(-1);
    expect(state.current).toBe(3);
  });
});

describe('turn direction', () => {
  it('alternates clockwise and counter-clockwise each round, starting from the loser', () => {
    const { state, events } = createGame(NAMES, 4);
    expect(state.direction).toBe(1);
    expect(events.at(-1)).toMatchObject({ type: 'roundStarted', direction: 1 });
    state.current = 1;
    setHand(state, 1, ['A']);
    let s = applyAction(state, { type: 'play', playerId: 1, cardIds: [1010] }).state;
    expect(s.current).toBe(2); // clockwise: 1 -> 2
    s.players[2]!.revolver = { bulletChamber: 5, pulls: 0 };
    s.tableRank = 'A';
    // honest play: the caller (2) loses, survives, and starts round 2 going the other way
    const r2 = applyAction(s, { type: 'callLiar', playerId: 2 });
    expect(r2.state.round).toBe(2);
    expect(r2.state.direction).toBe(-1);
    expect(r2.state.current).toBe(2);
    expect(r2.events.at(-1)).toMatchObject({ type: 'roundStarted', starter: 2, direction: -1 });
    setHand(r2.state, 2, ['A']);
    r2.state.tableRank = 'A';
    const s2 = applyAction(r2.state, { type: 'play', playerId: 2, cardIds: [1020] }).state;
    expect(s2.current).toBe(1); // counter-clockwise: 2 -> 1
    s2.players[1]!.revolver = { bulletChamber: 5, pulls: 0 };
    const r3 = applyAction(s2, { type: 'callLiar', playerId: 1 });
    expect(r3.state.direction).toBe(1);
    expect(r3.state.current).toBe(1);
  });

  it('when the loser dies, the next round starts with the next living seat in the new direction', () => {
    const { state } = createGame(NAMES, 4);
    state.current = 1;
    state.tableRank = 'A';
    setHand(state, 1, ['Q']);
    const s = applyAction(state, { type: 'play', playerId: 1, cardIds: [1010] }).state;
    s.players[1]!.revolver = { bulletChamber: 0, pulls: 0 };
    const { state: r2 } = applyAction(s, { type: 'callLiar', playerId: 2 }); // 1 lied and dies
    expect(r2.players[1]!.alive).toBe(false);
    expect(r2.direction).toBe(-1);
    expect(r2.current).toBe(0); // counter-clockwise from 1 is 0
  });
});

describe('empty hands', () => {
  it('skips players with no cards and forces the last judge to call liar', () => {
    const { state } = createGame(NAMES, 9);
    state.current = 0;
    state.tableRank = 'A';
    setHand(state, 0, ['A']);
    setHand(state, 1, []);
    setHand(state, 2, ['Q']);
    setHand(state, 3, []);
    let s = applyAction(state, { type: 'play', playerId: 0, cardIds: [1000] }).state;
    expect(s.current).toBe(2); // player 1 has no cards, skipped
    s = applyAction(s, { type: 'play', playerId: 2, cardIds: [1020] }).state;
    // nobody else holds cards: next alive player (3) must judge
    expect(s.current).toBe(3);
    expect(mustCallLiar(s)).toBe(true);
    expect(canPlay(s)).toBe(false);
    const { events } = applyAction(s, { type: 'callLiar', playerId: 3 });
    expect(events[0]).toMatchObject({ accusedId: 2, wasLie: true, loserId: 2 });
  });
});

describe('full games', () => {
  it('always end with exactly one survivor under random play', () => {
    for (let seed = 0; seed < 300; seed++) {
      let { state } = createGame(NAMES, seed);
      let r = seed * 7919 + 1;
      const rand = () => ((r = (r * 1103515245 + 12345) >>> 0) / 2 ** 32);
      let guard = 0;
      while (state.phase === 'turn') {
        if (++guard > 5000) throw new Error(`seed ${seed} did not finish`);
        const me = state.players[state.current]!;
        const call = canCallLiar(state) && (mustCallLiar(state) || rand() < 0.35);
        if (call) {
          state = applyAction(state, { type: 'callLiar', playerId: me.id }).state;
        } else {
          const n = 1 + Math.floor(rand() * Math.min(3, me.hand.length));
          state = applyAction(state, { type: 'play', playerId: me.id, cardIds: me.hand.slice(0, n).map((c) => c.id) }).state;
        }
      }
      expect(state.players.filter((p) => p.alive)).toHaveLength(1);
      expect(state.winner).toBe(state.players.find((p) => p.alive)!.id);
    }
  });
});

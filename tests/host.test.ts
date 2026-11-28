import { GameHost } from '../src/net/host';
import type { TableView, ToClient } from '../src/net/protocol';

/** A fake player that answers every turn of theirs with a legal move, from their view only. */
function fakePlayer(host: () => GameHost, seat: () => number) {
  const inbox: ToClient[] = [];
  let r = 12345;
  const rand = () => ((r = (r * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const link = {
    send(msg: ToClient) {
      inbox.push(structuredClone(msg));
      if (msg.type !== 'update') return;
      const v = msg.view;
      if (v.phase !== 'turn' || v.current !== v.me) return;
      queueMicrotask(() => {
        if (v.canCallLiar && (v.mustCallLiar || rand() < 0.3)) {
          host().handle(seat(), { type: 'action', action: { type: 'callLiar', playerId: v.me } });
        } else {
          const n = 1 + Math.floor(rand() * Math.min(3, v.hand.length));
          host().handle(seat(), { type: 'action', action: { type: 'play', playerId: v.me, cardIds: v.hand.slice(0, n).map((c) => c.id) } });
        }
      });
    },
  };
  return { link, inbox };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
async function until(cond: () => boolean, max = 5000) {
  for (let i = 0; i < max && !cond(); i++) await flush();
  if (!cond()) throw new Error('timed out');
}
const lastView = (inbox: ToClient[]) => (inbox.filter((m) => m.type === 'update').at(-1) as { view: TableView }).view;

describe('GameHost', () => {
  it('runs a single-player game to the end with bots filling 3 seats', async () => {
    const host = new GameHost({ code: null, speed: 0, seed: 5 });
    const me = fakePlayer(() => host, () => 0);
    expect(host.addClient(me.link)).toBe(0);
    host.handle(0, { type: 'pick', character: 'crow' });
    host.handle(0, { type: 'start' });
    await until(() => lastView(me.inbox)?.phase === 'gameOver');
    const v = lastView(me.inbox);
    expect(v.seats[0]!.character).toBe('crow');
    expect(new Set(v.seats.map((s) => s.character)).size).toBe(4);
    expect(v.seats.filter((s) => s.kind === 'bot')).toHaveLength(3);
    expect(v.winner).not.toBeNull();
  });

  it('never leaks other players\' cards', async () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0, seed: 8 });
    const a = fakePlayer(() => host, () => 0);
    const b = fakePlayer(() => host, () => 1);
    host.addClient(a.link);
    host.addClient(b.link);
    host.handle(0, { type: 'start' });
    await until(() => lastView(a.inbox)?.phase === 'gameOver');
    for (const m of [...a.inbox, ...b.inbox]) {
      if (m.type !== 'update') continue;
      const json = JSON.stringify(m.view);
      expect(json).not.toContain('bulletChamber');
      // Only the viewer's own hand has card faces (revealed cards travel in liarCalled events only).
      expect(m.view.players.every((p) => !('hand' in p))).toBe(true);
    }
  });

  it('lets two humans pick distinct characters and only the host start', () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0 });
    const a = fakePlayer(() => host, () => 0);
    const b = fakePlayer(() => host, () => 1);
    host.addClient(a.link);
    host.addClient(b.link);
    // New arrivals get a free character automatically; switching to a taken one is refused.
    host.handle(0, { type: 'pick', character: 'cat' });
    host.handle(1, { type: 'pick', character: 'cat' });
    expect(b.inbox.at(-1)).toMatchObject({ type: 'error' });
    host.handle(1, { type: 'start' });
    expect(host.started).toBe(false);
    host.handle(0, { type: 'start' });
    expect(host.started).toBe(true);
    host.close();
  });

  it('rejects acting for another seat', () => {
    const host = new GameHost({ code: 'ABCDE', speed: 1 });
    const a = fakePlayer(() => host, () => 0);
    const b = { link: { send: (m: ToClient) => inbox.push(m) } };
    const inbox: ToClient[] = [];
    host.addClient(a.link);
    host.addClient(b.link);
    host.handle(0, { type: 'start' });
    host.handle(1, { type: 'action', action: { type: 'callLiar', playerId: 0 } });
    expect(inbox.at(-1)).toMatchObject({ type: 'error' });
    host.close();
  });

  it('hands a dropped player\'s seat to a bot and finishes the game', async () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0, seed: 3 });
    const a = fakePlayer(() => host, () => 0);
    const silent: ToClient[] = [];
    host.addClient(a.link);
    host.addClient({ send: (m) => silent.push(m) }); // never acts
    host.handle(0, { type: 'start' });
    host.removeClient(1);
    await until(() => lastView(a.inbox)?.phase === 'gameOver');
    expect(lastView(a.inbox).seats[1]).toMatchObject({ kind: 'bot', connected: false });
  });

  it('turns away players once the game has started', () => {
    const host = new GameHost({ code: 'ABCDE', speed: 1 });
    host.addClient({ send: () => {} });
    host.handle(0, { type: 'setBot', seat: 1, on: true });
    host.handle(0, { type: 'start' });
    const late: ToClient[] = [];
    expect(host.addClient({ send: (m) => late.push(m) })).toBeNull();
    expect(late[0]).toMatchObject({ type: 'closed' });
    host.close();
  });

  it('plays an online room with just the humans when no AI is added', async () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0, seed: 11 });
    const a = fakePlayer(() => host, () => 0);
    const b = fakePlayer(() => host, () => 1);
    const c = fakePlayer(() => host, () => 2);
    host.addClient(a.link);
    host.addClient(b.link);
    host.addClient(c.link);
    host.handle(0, { type: 'start' });
    await until(() => lastView(a.inbox)?.phase === 'gameOver');
    const v = lastView(b.inbox);
    expect(v.players).toHaveLength(3);
    expect(v.seats.every((s) => s.kind === 'human')).toBe(true);
    expect(v.me).toBe(1);
  });

  it('adds AI only to the empty seats the host picks, closing gaps', async () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0, seed: 4 });
    const a = fakePlayer(() => host, () => 0);
    const gone: ToClient[] = [];
    host.addClient(a.link);
    host.addClient({ send: (m) => gone.push(m) });
    const c = fakePlayer(() => host, () => 2);
    host.addClient(c.link);
    host.removeClient(1); // seat 1 is now empty
    host.handle(0, { type: 'setBot', seat: 3, on: true });
    host.handle(2, { type: 'setBot', seat: 1, on: true }); // only the host may
    const lobby = a.inbox.filter((m) => m.type === 'lobby').at(-1) as Extract<ToClient, { type: 'lobby' }>;
    expect(lobby.lobby.bots).toEqual([false, false, false, true]);
    host.handle(0, { type: 'start' });
    await until(() => lastView(a.inbox)?.phase === 'gameOver');
    const v = lastView(c.inbox);
    expect(v.seats.map((s) => s.kind)).toEqual(['human', 'human', 'bot']);
    // The player from lobby seat 2 sits at table place 1 and acts from its own connection.
    expect(v.me).toBe(1);
  });

  it('will not start an online room with one player and no AI', () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0 });
    const inbox: ToClient[] = [];
    host.addClient({ send: (m) => inbox.push(m) });
    host.handle(0, { type: 'start' });
    expect(host.started).toBe(false);
    expect(inbox.at(-1)).toMatchObject({ type: 'error' });
    host.handle(0, { type: 'setBot', seat: 2, on: true });
    host.handle(0, { type: 'start' });
    expect(host.started).toBe(true);
    host.close();
  });

  it('shows each player\'s chosen name and swaps a taken character', async () => {
    const host = new GameHost({ code: 'ABCDE', speed: 0, seed: 2 });
    const a = fakePlayer(() => host, () => 0);
    const b = fakePlayer(() => host, () => 1);
    host.addClient(a.link);
    host.addClient(b.link);
    host.handle(0, { type: 'profile', name: '  大卫\u0007 ', character: 'cat' });
    host.handle(1, { type: 'profile', name: '一个特别特别长的名字啊啊', character: 'cat' });
    expect(b.inbox.some((m) => m.type === 'error')).toBe(true);
    host.handle(0, { type: 'start' });
    await until(() => lastView(a.inbox)?.phase === 'gameOver');
    const v = lastView(b.inbox);
    expect(v.seats[0]).toMatchObject({ name: '大卫', character: 'cat' });
    expect(v.seats[1]!.name).toBe('一个特别特别长的');
    expect(v.seats[1]!.character).not.toBe('cat');
  });
});

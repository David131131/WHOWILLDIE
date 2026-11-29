import { character } from '../characters';
import { isHonest, type GameEvent, type Rank } from '../engine';
import type { TableView, ToHost } from '../net/protocol';
import { chambers, closeOverlay, el, overlay, setChambers, sleep, SPEED } from './dom';
import { burst, clearFx, embers, flash, flyCard, gunshot, rectOf, shake, shatter, sparkle } from './fx';
import { calm, flashScene, setMood } from './scene';
import { heartbeat, isMusicOn, isSoundOn, setTension, sfx, stopHeartbeat, toggleMusic, toggleSound } from './sound';
import { card, drawCylinder, flipCard, livePortrait } from './sprites';

/** Seat position on screen, relative to the viewer (who always sits at the bottom). */
const SEAT_CLASS = ['', 'seat-left', 'seat-top', 'seat-right'];

export interface TableHooks {
  send(msg: ToHost): void;
  /** This browser is the room's host (can restart). */
  isHost: boolean;
  /** Single player: no other humans, restart any time. */
  solo: boolean;
  leave(): void;
}

interface Update {
  view: TableView;
  events: GameEvent[];
}

type LivePortrait = ReturnType<typeof livePortrait>;

interface SeatDom {
  id: number;
  root: HTMLElement;
  pic: LivePortrait;
  picBox: HTMLElement;
  bubble: HTMLElement;
  trait: HTMLElement;
  backs: HTMLElement;
  chambers: HTMLElement;
}

interface Dom {
  n: number;
  me: number;
  table: HTMLElement;
  log: HTMLElement;
  seats: Map<number, SeatDom>;
  felt: HTMLElement;
  roundNo: HTMLElement;
  rankCard: HTMLElement;
  rankShown: Rank | null;
  dir: HTMLElement;
  pile: HTMLElement;
  deck: HTMLElement;
  status: HTMLElement;
  meBox: HTMLElement;
  mePic: LivePortrait;
  mePicBox: HTMLElement;
  meName: HTMLElement;
  meBubble: HTMLElement;
  meChambers: HTMLElement;
  hand: HTMLElement;
  handKey: string;
  play: HTMLButtonElement;
  liar: HTMLButtonElement;
}

/** Where a card sits in the pile: offset from the centre and tilt. */
interface PileSpot {
  x: number;
  y: number;
  r: number;
}

/**
 * Draws the table from one player's point of view. Updates from the host are queued and
 * animated one at a time, so plays, reveals and revolver spins never overlap.
 */
export class TableClient {
  private view: TableView | null = null;
  private queue: Update[] = [];
  private running = false;
  private selected = new Set<number>();
  private status = '';
  private log: string[] = [];
  private spots: PileSpot[] = [];
  /** Bumped on restart so an animation in progress stops. */
  private gen = 0;
  private endOverlay: HTMLElement | null = null;
  private dom: Dom | null = null;
  /** While dealing, hands and backs are hidden until their card lands. */
  private dealing = false;
  /** Clicking during a cut-scene speeds it up (just for this browser). */
  private hurry = 1;
  private turnKey = '';
  private onKey = (e: KeyboardEvent) => this.key(e);

  constructor(
    private root: HTMLElement,
    private hooks: TableHooks,
  ) {
    window.addEventListener('keydown', this.onKey);
  }

  push(u: Update): void {
    this.queue.push(u);
    if (!this.running) void this.drain();
  }

  destroy(): void {
    this.gen++;
    this.queue = [];
    this.endOverlay?.remove();
    window.removeEventListener('keydown', this.onKey);
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
    clearFx();
    stopHeartbeat();
    setTension(1);
    calm();
  }

  private get busy(): boolean {
    return this.running || this.queue.length > 0;
  }

  private name(id: number): string {
    const v = this.view!;
    const n = v.seats[id]!.name ?? character(v.seats[id]!.character).name;
    return id === v.me ? `${n}（你）` : n;
  }

  private short(id: number): string {
    const v = this.view!;
    return id === v.me ? '你' : (v.seats[id]!.name ?? character(v.seats[id]!.character).name);
  }

  private pushLog(msg: string): void {
    this.log = [msg, ...this.log].slice(0, 7);
    if (this.dom) this.renderLog();
  }

  private wait(ms: number): Promise<void> {
    return sleep(ms * this.hurry);
  }

  private async drain(): Promise<void> {
    this.running = true;
    while (this.queue.length) {
      const u = this.queue.shift()!;
      const gen = this.gen;
      this.hurry = 1;
      try {
        await this.animate(u, gen);
      } catch (err) {
        // Never let a broken animation wedge the table: show the latest state.
        console.error(err);
        this.view = u.view;
      }
      if (gen !== this.gen) continue;
    }
    this.running = false;
    this.setTurnHint();
    this.render();
  }

  private setTurnHint(): void {
    const v = this.view;
    if (!v || v.phase !== 'turn' || v.current !== v.me) return;
    if (this.status.includes('轮到你') || this.status.includes('只能开牌')) return;
    this.status = v.mustCallLiar ? '你没牌了，只能开牌！' : v.lastPlay ? '轮到你：跟牌，还是喊骗子？' : '轮到你出牌。';
  }

  private async animate(u: Update, gen: number): Promise<void> {
    const before = this.view ?? u.view;
    if (!this.view) this.view = u.view;
    for (const e of u.events) {
      if (gen !== this.gen) return;
      switch (e.type) {
        case 'played':
          await this.animatePlay(e, before, u.view, gen);
          break;
        case 'liarCalled':
          this.pushLog(`${this.short(e.callerId)}喊${this.short(e.accusedId)}骗子：${e.wasLie ? '抓到了' : '冤枉'}`);
          await this.showReveal(e, before.tableRank, gen);
          break;
        case 'triggerPulled':
          await this.showTrigger(e, gen);
          this.pushLog(`${this.short(e.playerId)}扣扳机：${e.died ? '死了' : '活着'}`);
          if (gen !== this.gen) return;
          // Show the dead seat before moving on.
          this.view = { ...this.view!, players: u.view.players };
          this.render();
          if (e.died && e.playerId === u.view.me && u.view.phase !== 'gameOver') await this.showDeath();
          break;
        case 'roundStarted':
          await this.animateRound(e, u.view, gen);
          break;
        case 'gameOver':
          this.view = u.view;
          this.render();
          await this.wait(400);
          if (gen !== this.gen) return;
          this.showGameOver(e.winner);
          break;
      }
    }
    if (gen !== this.gen) return;
    this.view = u.view;
    const ids = new Set(u.view.hand.map((c) => c.id));
    for (const id of this.selected) if (!ids.has(id)) this.selected.delete(id);
    this.render();
  }

  // ---------- scaffold ----------

  private build(v: TableView): Dom {
    const table = el('div', 'table');
    const log = el('div', 'log');
    const top = el('div', 'topbar');
    const music = el('button', 'btn small icon', isMusicOn() ? '♫' : '♫̶');
    music.title = '音乐';
    music.classList.toggle('off', !isMusicOn());
    music.onclick = () => {
      const on = toggleMusic();
      music.classList.toggle('off', !on);
    };
    const snd = el('button', 'btn small icon', '♪');
    snd.title = '声音';
    snd.classList.toggle('off', !isSoundOn());
    snd.onclick = () => snd.classList.toggle('off', !toggleSound());
    const leave = el('button', 'btn small', '离开');
    leave.onclick = () => this.hooks.leave();
    top.append(music, snd, leave);
    table.append(log, top);

    const n = v.players.length;
    table.classList.add(`n${n}`);
    const seats = new Map<number, SeatDom>();
    for (let rel = 1; rel < n; rel++) {
      const id = (v.me + rel) % n;
      const s = v.seats[id]!;
      const ch = character(s.character);
      const root = el('div', `seat ${n === 2 ? 'seat-top' : n === 3 ? (rel === 1 ? 'seat-left' : 'seat-right') : SEAT_CLASS[rel]}`);
      const picBox = el('div', 'portrait');
      const pic = livePortrait(s.character);
      picBox.append(el('div', 'seat-glow'), pic, el('div', 'think', '···'));
      const bubble = el('div', 'bubble');
      const trait = el('div', 'trait');
      const backs = el('div', 'backs');
      const ch6 = chambers(0);
      const plate = el('div', 'plate');
      plate.append(el('div', 'name', s.name ?? ch.name), trait);
      root.append(bubble, picBox, plate, backs, ch6);
      table.append(root);
      seats.set(id, { id, root, pic, picBox, bubble, trait, backs, chambers: ch6 });
    }

    const felt = el('div', 'felt');
    const sign = el('div', 'rank-sign');
    const roundNo = el('div', 'round-no');
    const rankCard = el('div', 'rank-card');
    const lbl = el('div', 'rank-label');
    const dir = el('div', 'turn-dir');
    lbl.append(roundNo, el('span', '', '桌面牌'), dir);
    sign.append(lbl, rankCard);
    const pile = el('div', 'pile');
    const deck = el('div', 'deck');
    for (let i = 0; i < 4; i++) deck.append(card('back'));
    pile.append(deck);
    const status = el('div', 'status');
    felt.append(el('div', 'felt-light'), sign, pile, status);
    table.append(felt);

    const meBox = el('div', 'me');
    const who = el('div', 'who');
    const mePicBox = el('div', 'portrait');
    const mePic = livePortrait(v.seats[v.me]!.character);
    mePicBox.append(el('div', 'seat-glow'), mePic);
    const meBubble = el('div', 'bubble');
    const meName = el('div', 'name');
    const meChambers = chambers(0, true);
    who.append(meBubble, mePicBox, meName, meChambers);
    const hand = el('div', 'hand');
    const actions = el('div', 'actions');
    const play = el('button', 'btn gold');
    play.onclick = () => this.doPlay();
    const liar = el('button', 'btn danger', '骗子！');
    liar.onclick = () => this.doLiar();
    const keys = el('div', 'keys', '1-5 选牌 · 回车出牌 · L 骗子');
    actions.append(play, liar, keys);
    meBox.append(who, hand, actions);
    table.append(meBox);

    this.root.replaceChildren(table);
    const dom: Dom = {
      n,
      me: v.me,
      table,
      log,
      seats,
      felt,
      roundNo,
      rankCard,
      dir,
      rankShown: null,
      pile,
      deck,
      status,
      meBox,
      mePic,
      mePicBox,
      meName,
      meBubble,
      meChambers,
      hand,
      handKey: '',
      play,
      liar,
    };
    return dom;
  }

  // ---------- rendering ----------

  render(): void {
    const v = this.view;
    if (!v) return;
    if (!this.dom || this.dom.n !== v.players.length || this.dom.me !== v.me || !this.dom.table.isConnected) this.dom = this.build(v);
    const d = this.dom;
    const busy = this.busy;
    this.renderLog();

    for (const s of d.seats.values()) {
      const p = v.players[s.id]!;
      const info = v.seats[s.id]!;
      const ch = character(info.character);
      s.root.classList.toggle('dead', !p.alive);
      s.pic.setDead(!p.alive);
      s.root.classList.toggle('active', v.current === s.id && v.phase === 'turn' && p.alive);
      s.root.classList.toggle('thinking', v.current === s.id && v.phase === 'turn' && !busy && info.kind === 'bot');
      s.root.classList.toggle('winner', v.phase === 'gameOver' && v.winner === s.id);
      s.trait.textContent = !p.alive ? '已出局' : info.kind === 'human' ? (info.name && info.name !== ch.name ? `玩家 · ${ch.name}` : '玩家') : info.connected ? `AI · ${ch.trait}` : '掉线 · AI 接管';
      this.syncBacks(s.backs, p.handCount);
      setChambers(s.chambers, p.pulls);
    }

    // felt
    d.roundNo.textContent = `第 ${v.round} 轮`;
    d.dir.textContent = v.direction === 1 ? '顺时针 ↻' : '逆时针 ↺';
    d.dir.classList.toggle('ccw', v.direction === -1);
    if (d.rankShown !== v.tableRank) {
      d.rankShown = v.tableRank;
      d.rankCard.replaceChildren(card(v.tableRank));
    }
    this.syncPile(v.pileCount);
    d.status.textContent = this.status;

    // me
    const me = v.players[v.me]!;
    const ch = character(v.seats[v.me]!.character);
    d.mePic.setDead(!me.alive);
    d.meName.textContent = me.alive ? `${v.seats[v.me]!.name ?? ch.name}（你）` : '你（已死）';
    d.meBox.classList.toggle('dead', !me.alive);
    setChambers(d.meChambers, me.pulls);
    this.renderHand(v);

    const myTurn = v.phase === 'turn' && v.current === v.me && !busy;
    if (myTurn) {
      const key = `${v.round}:${v.pileCount}:${v.lastPlay?.playerId ?? '-'}`;
      if (key !== this.turnKey) {
        this.turnKey = key;
        sfx.turn();
      }
    }
  }

  private renderLog(): void {
    const d = this.dom!;
    d.log.replaceChildren(...this.log.map((l, i) => el('div', i === 0 ? 'new' : '', l)));
  }

  private syncBacks(box: HTMLElement, count: number): void {
    while (box.children.length < count) box.append(card('back'));
    while (box.children.length > count) box.lastElementChild!.remove();
    Array.from(box.children).forEach((c) => c.classList.toggle('undealt', this.dealing));
  }

  private spot(i: number): PileSpot {
    return (this.spots[i] ??= {
      x: Math.round((Math.random() - 0.5) * 64),
      y: Math.round((Math.random() - 0.5) * 26),
      r: Math.round((Math.random() - 0.5) * 50),
    });
  }

  private syncPile(count: number): void {
    const pile = this.dom!.pile;
    const cards = pile.querySelectorAll<HTMLElement>(':scope > .pile-card');
    for (let i = cards.length; i < count; i++) {
      const s = this.spot(i);
      const c = card('back');
      c.classList.add('pile-card');
      c.style.setProperty('--x', `${s.x}px`);
      c.style.setProperty('--y', `${s.y}px`);
      c.style.setProperty('--rot', `${s.r}deg`);
      pile.append(c);
    }
    for (let i = cards.length - 1; i >= count; i--) cards[i]!.remove();
    if (count === 0) this.spots = [];
  }

  private renderHand(v: TableView): void {
    const d = this.dom!;
    const myTurn = v.phase === 'turn' && v.current === v.me && !this.busy;
    const key = v.hand.map((c) => c.id).join(',') + (this.dealing ? 'd' : '');
    if (key !== d.handKey) {
      d.handKey = key;
      const n = v.hand.length;
      d.hand.replaceChildren(
        ...v.hand.map((c, i) => {
          const b = el('button', 'hand-card');
          b.dataset.id = String(c.id);
          b.style.setProperty('--i', String(i - (n - 1) / 2));
          b.style.setProperty('--a', String(Math.abs(i - (n - 1) / 2)));
          b.append(flipCard(c.face, !this.dealing));
          if (this.dealing) b.classList.add('undealt');
          b.setAttribute('aria-label', c.face === 'JOKER' ? '小丑' : c.face);
          b.onclick = () => this.toggle(c.id);
          b.onmouseenter = () => !b.disabled && sfx.hover();
          return b;
        }),
      );
    }
    d.hand.querySelectorAll<HTMLButtonElement>('.hand-card').forEach((b) => {
      b.disabled = !myTurn || !v.canPlay;
      b.classList.toggle('sel', this.selected.has(Number(b.dataset.id)));
    });
    d.meBox.classList.toggle('active', myTurn);
    d.play.textContent = this.selected.size ? `出 ${this.selected.size} 张 ${v.tableRank}` : '先选牌';
    d.play.disabled = !myTurn || !v.canPlay || this.selected.size === 0;
    d.liar.disabled = !myTurn || !v.canCallLiar;
    d.liar.classList.toggle('pulse', myTurn && v.mustCallLiar);
  }

  // ---------- input ----------

  private toggle(id: number): void {
    const v = this.view;
    if (!v) return;
    if (this.selected.has(id)) {
      this.selected.delete(id);
      sfx.deselect();
    } else if (this.selected.size < 3) {
      this.selected.add(id);
      sfx.select();
    } else return;
    this.renderHand(v);
  }

  private canAct(): boolean {
    const v = this.view;
    return !!v && v.phase === 'turn' && v.current === v.me && !this.busy;
  }

  private doPlay(): void {
    const v = this.view;
    if (!v || !this.canAct() || !v.canPlay || this.selected.size === 0) return;
    this.hooks.send({ type: 'action', action: { type: 'play', playerId: v.me, cardIds: [...this.selected] } });
    this.lockUntilUpdate();
  }

  private doLiar(): void {
    const v = this.view;
    if (!v || !this.canAct() || !v.canCallLiar) return;
    this.hooks.send({ type: 'action', action: { type: 'callLiar', playerId: v.me } });
    this.lockUntilUpdate();
  }

  private key(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    if (document.querySelector('.overlay')) {
      // Space/Enter/Escape speed up a cut-scene.
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') this.hurry = 0.3;
      return;
    }
    const v = this.view;
    if (!v || !this.canAct()) return;
    if (/^[1-5]$/.test(e.key)) {
      const c = v.hand[Number(e.key) - 1];
      if (c && v.canPlay) this.toggle(c.id);
    } else if (e.key === 'Enter') this.doPlay();
    else if (e.key === 'l' || e.key === 'L') this.doLiar();
  }

  /** Disable the controls right after sending, so a double click can't send twice. */
  private lockUntilUpdate(): void {
    this.root.querySelectorAll<HTMLButtonElement>('.me button').forEach((b) => (b.disabled = true));
  }

  // ---------- table animations ----------

  private bubbleOf(id: number): HTMLElement | null {
    const d = this.dom;
    if (!d) return null;
    return id === d.me ? d.meBubble : (d.seats.get(id)?.bubble ?? null);
  }

  private say(id: number, text: string, cls = ''): void {
    const b = this.bubbleOf(id);
    if (!b) return;
    b.textContent = text;
    b.className = `bubble show ${cls}`;
    // restart the pop animation
    void b.offsetWidth;
    b.classList.add('pop');
  }

  /** A one-off portrait animation on a seat. */
  private react(id: number, cls: string): void {
    const d = this.dom;
    if (!d) return;
    const target = id === d.me ? (d.meBubble.parentElement as HTMLElement) : d.seats.get(id)?.root;
    if (!target) return;
    target.classList.remove(cls);
    void target.offsetWidth;
    target.classList.add(cls);
    setTimeout(() => target.classList.remove(cls), 900);
  }

  private clearBubbles(): void {
    this.dom?.table.querySelectorAll('.bubble').forEach((b) => (b.className = 'bubble'));
  }

  private pileCardSize(): number {
    const d = this.dom!;
    return parseFloat(getComputedStyle(d.pile).getPropertyValue('--pile-w')) || 48;
  }

  private async animatePlay(e: Extract<GameEvent, { type: 'played' }>, before: TableView, after: TableView, gen: number): Promise<void> {
    this.render();
    const d = this.dom!;
    const rank = before.tableRank;
    this.status = `${this.name(e.playerId)}扣下 ${e.count} 张，声称都是 ${rank}。`;
    this.pushLog(`${this.short(e.playerId)}：${e.count} 张 ${rank}`);
    d.status.textContent = this.status;

    // Where the cards come from.
    let froms: { rect: DOMRect; face?: Parameters<typeof card>[0]; hide?: HTMLElement }[] = [];
    if (e.playerId === d.me) {
      const left = new Set(after.hand.map((c) => c.id));
      const gone = before.hand.filter((c) => !left.has(c.id));
      froms = gone.map((c) => {
        const b = d.hand.querySelector<HTMLElement>(`[data-id="${c.id}"]`);
        return { rect: rectOf(b?.querySelector('.flip-front') ?? b), face: c.face, hide: b ?? undefined };
      });
    } else {
      const s = d.seats.get(e.playerId);
      const backs = s ? Array.from(s.backs.children).slice(-e.count) : [];
      froms = Array.from({ length: e.count }, (_, i) => ({ rect: rectOf(backs[i] ?? s?.backs), hide: backs[i] as HTMLElement | undefined }));
    }
    this.selected.clear();
    froms.forEach((f) => f.hide && (f.hide.style.visibility = 'hidden'));
    this.say(e.playerId, `${e.count} 张 ${rank}`);
    this.react(e.playerId, 'nod');
    sfx.card();

    const pr = d.pile.getBoundingClientRect();
    const w = this.pileCardSize();
    const h = (w * 34) / 24;
    const start = before.pileCount;
    await Promise.all(
      froms.map((f, i) => {
        const s = this.spot(start + i);
        const to = new DOMRect(pr.left + pr.width / 2 - w / 2 + s.x, pr.top + pr.height / 2 - h / 2 + s.y, w, h);
        return flyCard({ from: f.rect, to, face: f.face ?? 'back', flipTo: f.face ? 'back' : undefined, rotate: s.r, delay: i * 90, duration: 420, arc: -30 }).then(() => {
          if (gen !== this.gen) return;
          sfx.land();
          this.syncPile(start + i + 1);
        });
      }),
    );
    if (gen !== this.gen) return;
    this.view = after;
    this.render();
  }

  private async animateRound(e: Extract<GameEvent, { type: 'roundStarted' }>, view: TableView, gen: number): Promise<void> {
    if (e.round === 1) {
      // A fresh game: clear the table history.
      this.endOverlay?.remove();
      this.endOverlay = null;
      this.log = [];
      this.selected.clear();
      calm();
    }
    this.clearBubbles();
    const way = e.direction === 1 ? '顺时针' : '逆时针';
    this.status = `第 ${e.round} 轮，桌面牌是 ${e.tableRank}，${way}出牌。${this.name(e.starter)}先出。`;
    this.pushLog(`第 ${e.round} 轮 · 桌面牌 ${e.tableRank} · ${way}`);

    // Sweep the old pile away.
    const old = this.dom?.pile.querySelectorAll<HTMLElement>('.pile-card');
    if (old?.length) {
      old.forEach((c, i) => c.animate([{ opacity: 1 }, { opacity: 0, transform: `translate(calc(-50% + var(--x)), calc(-50% + var(--y) - 30px)) rotate(var(--rot)) scale(.6)` }], { duration: 300 * SPEED, delay: i * 15 * SPEED, fill: 'forwards' }));
      await this.wait(350);
    }

    this.dealing = true;
    this.view = view;
    this.spots = [];
    this.render();
    const d = this.dom!;
    d.felt.classList.remove('new-round');
    void d.felt.offsetWidth;
    d.felt.classList.add('new-round');
    d.table.classList.add('dealing');
    sfx.round();
    sfx.shuffle();
    await this.wait(450);
    if (gen !== this.gen) return;

    // Deal round-robin from the starter, one card at a time.
    const n = view.players.length;
    const from = rectOf(d.deck.lastElementChild);
    const flights: Promise<unknown>[] = [];
    let k = 0;
    for (let i = 0; i < 5; i++)
      for (let r = 0; r < n; r++) {
        const id = (((e.starter + r * e.direction) % n) + n) % n;
        const p = view.players[id]!;
        if (!p.alive || p.handCount <= i) continue;
        let target: HTMLElement | null;
        if (id === d.me) target = d.hand.children[i] as HTMLElement | null;
        else target = (d.seats.get(id)?.backs.children[i] as HTMLElement | undefined) ?? null;
        if (!target) continue;
        const to = rectOf(id === d.me ? target.querySelector('.flip') : target);
        const delay = k++ * 55;
        flights.push(
          flyCard({ from, to, delay, duration: 330, arc: -20, rotate: (Math.random() - 0.5) * 30 }).then(() => {
            if (gen !== this.gen) return;
            target!.classList.remove('undealt');
            target!.classList.add('dealt');
            if (id === d.me) {
              sfx.flip();
              target!.querySelector('.flip')?.classList.add('up');
            } else sfx.deal();
          }),
        );
      }
    await Promise.all(flights);
    if (gen !== this.gen) return;
    this.dealing = false;
    d.table.classList.remove('dealing');
    d.handKey = '';
    this.render();
  }

  // ---------- cut-scenes ----------

  private async showReveal(e: Extract<GameEvent, { type: 'liarCalled' }>, rank: Rank, gen: number): Promise<void> {
    const d = this.dom!;
    // 1. The shout.
    this.say(e.callerId, '骗子！', 'shout');
    this.react(e.accusedId, 'flinch');
    sfx.liar();
    shake(d.table, 9, 380);
    flash('#d1242f', 300, 0.25);
    flashScene([0.8, 0.1, 0.1], 0.6);
    this.status = `${this.name(e.callerId)}喊${this.name(e.accusedId)}骗子！`;
    d.status.textContent = this.status;
    await this.wait(750);
    if (gen !== this.gen) return;

    // 2. The last play flies to centre stage, face down.
    const title = el('h2', 'stage-title', `${this.short(e.callerId)} 掀开 ${this.short(e.accusedId)} 的牌`);
    const claim = el('p', 'stage-claim', `声称：${e.revealed.length} 张 ${rank}`);
    const row = el('div', 'reveal');
    const flips = e.revealed.map((c) => {
      const f = flipCard(c.face);
      f.style.visibility = 'hidden';
      row.append(f);
      return f;
    });
    const verdict = el('div', 'stamp');
    const sub = el('p', 'stage-sub');
    const o = overlay([title, claim, row, verdict, sub], 'stage');
    o.onclick = () => (this.hurry = 0.3);
    const pileCards = Array.from(d.pile.querySelectorAll<HTMLElement>('.pile-card')).slice(-e.revealed.length);
    await Promise.all(
      flips.map((f, i) => {
        const pc = pileCards[i];
        const from = rectOf(pc);
        if (pc) pc.style.visibility = 'hidden';
        return flyCard({ from, to: rectOf(f), delay: i * 110, duration: 450, arc: -60, rotate: 0 }).then(() => (f.style.visibility = ''));
      }),
    );
    sfx.riser(0.4 + e.revealed.length * 0.5);
    await this.wait(350);

    // 3. Flip them one by one.
    for (let i = 0; i < e.revealed.length; i++) {
      if (gen !== this.gen) return void o.remove();
      const c = e.revealed[i]!;
      const f = flips[i]!;
      f.classList.add('up');
      sfx.flip();
      await this.wait(220);
      if (!isHonest(c, rank)) {
        f.classList.add('bad');
        sfx.bad();
        shake(f, 6, 300);
        const r = f.getBoundingClientRect();
        burst(r.left + r.width / 2, r.top + r.height / 2, { n: 18, cols: ['#d1242f', '#7a1218', '#ff3b3b'], speed: 160, life: 0.6 });
      } else {
        f.classList.add('good');
        sfx.good();
        sparkle(f.getBoundingClientRect(), 10);
      }
      await this.wait(380);
    }

    // 4. Verdict.
    await this.wait(200);
    verdict.textContent = e.wasLie ? '撒谎！' : '清白！';
    verdict.classList.add(e.wasLie ? 'lie' : 'truth', 'slam');
    sfx.stamp();
    shake(o.querySelector('.box') as HTMLElement, 8, 300);
    sub.textContent = e.wasLie ? `${this.name(e.loserId)}被抓了现行，要扣扳机。` : `全是 ${rank}。${this.name(e.loserId)}冤枉了人，自己扣扳机。`;
    await this.wait(1500);
    await closeOverlay(o);
  }

  private async showTrigger(e: Extract<GameEvent, { type: 'triggerPulled' }>, gen: number): Promise<void> {
    const v = this.view!;
    const who = this.name(e.playerId);
    const ch = v.seats[e.playerId]!.character;

    const pic = livePortrait(ch);
    const picBox = el('div', 'victim');
    picBox.append(pic);
    const cyl = document.createElement('canvas');
    cyl.width = cyl.height = 48;
    cyl.className = 'cylinder';
    const startAngle = -(Math.max(0, e.pulls - 2) * Math.PI) / 3;
    drawCylinder(cyl, startAngle, e.pulls - 1);
    const cylBox = el('div', 'cyl-box');
    cylBox.append(cyl);
    const title = el('h2', 'stage-title', `${who}举起了左轮`);
    const odds = el('p', 'odds', `第 ${e.pulls} 枪 · 中弹几率 1/${7 - e.pulls}`);
    const stage = el('div', 'duel');
    stage.append(picBox, cylBox);
    const o = overlay([title, stage, odds], 'stage trigger');
    o.onclick = () => (this.hurry = 0.3);

    setMood({ lamp: 0.55, red: 0.6, fire: 0.5 });
    setTension(0.2);
    heartbeat(72 + e.pulls * 10);
    picBox.classList.add('tremble');
    await this.wait(600);
    if (gen !== this.gen) return void this.endTrigger(o);

    // Spin: decelerating, one tick per chamber passing the hammer.
    const endAngle = -((e.pulls - 1) * Math.PI) / 3 + Math.PI * 2 * 3;
    const total = endAngle - startAngle;
    const dur = 1700 * SPEED * this.hurry;
    const t0 = performance.now();
    let lastStep = 0;
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        const t = Math.min(1, (now - t0) / Math.max(1, dur));
        const eased = 1 - Math.pow(1 - t, 3);
        const a = startAngle + total * eased;
        drawCylinder(cyl, a, e.pulls - 1);
        const stepN = Math.floor(((a - startAngle) / (Math.PI / 3)) + 0.5);
        if (stepN !== lastStep) {
          lastStep = stepN;
          sfx.tick(1 + (1 - t) * 0.3);
        }
        if (t < 1 && gen === this.gen) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    if (gen !== this.gen) return void this.endTrigger(o);

    await this.wait(300);
    sfx.cock();
    heartbeat(130 + e.pulls * 8);
    title.textContent = '……';
    cylBox.classList.add('cocked');
    await this.wait(800);
    stopHeartbeat();
    await this.wait(350);
    if (gen !== this.gen) return void this.endTrigger(o);

    const cr = cyl.getBoundingClientRect();
    if (e.died) {
      sfx.bang();
      flash('#fff', 140, 1);
      setTimeout(() => flash('#d1242f', 900, 0.75), 120 * SPEED);
      flashScene([1, 0.85, 0.6], 1.4);
      shake(document.body, 26, 700);
      gunshot(cr.left + cr.width / 2, cr.top);
      const pr = pic.getBoundingClientRect();
      shatter(pic, pr);
      pic.style.visibility = 'hidden';
      picBox.classList.remove('tremble');
      picBox.classList.add('gone');
      drawCylinder(cyl, endAngle, e.pulls, 0.6);
      setTimeout(() => drawCylinder(cyl, endAngle, e.pulls), 120);
      title.textContent = '砰！';
      title.className = 'stage-title bang slam';
      odds.textContent = `${who}倒下了。`;
      setMood({ lamp: 0.7, red: 1, fire: 0.6 });
      setTimeout(() => sfx.sting(), 400);
      await this.wait(2000);
    } else {
      sfx.click();
      drawCylinder(cyl, endAngle, e.pulls);
      picBox.classList.remove('tremble');
      picBox.classList.add('relief');
      title.textContent = '咔哒。';
      title.className = 'stage-title click slam';
      odds.textContent = `空膛。${who}活了下来。`;
      setMood({ lamp: 1, red: 0, fire: 1 });
      setTimeout(() => sfx.exhale(), 250);
      await this.wait(1400);
    }
    await this.endTrigger(o);
  }

  private async endTrigger(o: HTMLElement): Promise<void> {
    stopHeartbeat();
    setTension(1);
    calm();
    await closeOverlay(o, 300);
  }

  /** The viewer died while others play on: watch, restart (solo) or leave. */
  private showDeath(): Promise<void> {
    sfx.lose();
    const watch = el('button', 'btn', '继续观战');
    const buttons: HTMLElement[] = [];
    if (this.hooks.solo) {
      const again = el('button', 'btn danger', '再来一局');
      again.onclick = () => {
        o.remove();
        this.restart();
      };
      buttons.push(again);
    } else {
      const leave = el('button', 'btn danger', '离开房间');
      leave.onclick = () => this.hooks.leave();
      buttons.push(leave);
    }
    buttons.push(watch);
    const row = el('div', 'btn-row');
    row.append(...buttons);
    const o = overlay([el('h1', 'died', 'YOU DIED'), el('p', '', '子弹找到了你。剩下的人还在赌命。'), row], 'death');
    return new Promise((resolve) => {
      watch.onclick = () => {
        void closeOverlay(o);
        resolve();
      };
      // restart/leave bump `gen`, which stops the animation that is waiting here.
      const done = () => resolve();
      buttons[0]!.addEventListener('click', done);
    });
  }

  private restart(): void {
    this.gen++;
    this.queue = [];
    this.endOverlay?.remove();
    this.endOverlay = null;
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
    clearFx();
    stopHeartbeat();
    setTension(1);
    calm();
    this.hooks.send({ type: 'restart' });
  }

  private showGameOver(winner: number): void {
    const v = this.view!;
    const won = winner === v.me;
    if (won) {
      sfx.win();
      embers(60);
    } else sfx.lose();
    const pic = livePortrait(v.seats[winner]!.character);
    const picBox = el('div', 'victor');
    picBox.append(el('div', 'halo'), pic);
    const buttons: HTMLElement[] = [];
    if (this.hooks.isHost) {
      const again = el('button', 'btn danger', '再来一局');
      again.onclick = () => this.restart();
      buttons.push(again);
    } else {
      buttons.push(el('p', '', '等房主开新一局……'));
    }
    const leave = el('button', 'btn', '离开');
    leave.onclick = () => this.hooks.leave();
    buttons.push(leave);
    const row = el('div', 'btn-row');
    row.append(...buttons);
    const name = v.seats[winner]!.name ?? character(v.seats[winner]!.character).name;
    this.endOverlay = overlay(
      [
        el('h1', won ? 'won' : 'died', won ? '你活下来了' : 'YOU DIED'),
        picBox,
        el('p', '', won ? '酒馆里只剩你一个人。灯还亮着。' : `最后活下来的是${name}。`),
        row,
      ],
      `gameover ${won ? 'is-won' : 'is-lost'}`,
    );
    if (won) setTimeout(() => sparkle(pic.getBoundingClientRect(), 30), 300);
  }
}

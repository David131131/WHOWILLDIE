import { character } from '../characters';
import { isHonest, type GameEvent, type Rank } from '../engine';
import type { TableView, ToHost } from '../net/protocol';
import { cylinder } from './cylinder';
import { chambers, el, overlay, sleep } from './dom';
import { sfx, toggleMute } from './sound';
import { card, portrait } from './sprites';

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

/**
 * Draws the table from one player's point of view. Updates from the host are queued and
 * animated one at a time, so reveals and revolver spins never overlap.
 */
export class TableClient {
  private view: TableView | null = null;
  private queue: Update[] = [];
  private running = false;
  private selected = new Set<number>();
  private status = '';
  private log: string[] = [];
  private tilt: number[] = [];
  /** Bumped on restart so an animation in progress stops. */
  private gen = 0;
  private endOverlay: HTMLElement | null = null;

  constructor(
    private root: HTMLElement,
    private hooks: TableHooks,
  ) {}

  push(u: Update): void {
    this.queue.push(u);
    if (!this.running) void this.drain();
  }

  destroy(): void {
    this.gen++;
    this.queue = [];
    this.endOverlay?.remove();
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
  }

  private get busy(): boolean {
    return this.running || this.queue.length > 0;
  }

  private name(id: number): string {
    const v = this.view!;
    const n = character(v.seats[id]!.character).name;
    return id === v.me ? `${n}（你）` : n;
  }

  private pushLog(msg: string): void {
    this.log = [msg, ...this.log].slice(0, 8);
  }

  private async drain(): Promise<void> {
    this.running = true;
    while (this.queue.length) {
      const u = this.queue.shift()!;
      const gen = this.gen;
      await this.animate(u, gen);
      if (gen !== this.gen) continue;
    }
    this.running = false;
    this.setTurnHint();
    this.render();
  }

  private setTurnHint(): void {
    const v = this.view;
    if (!v || v.phase !== 'turn' || v.current !== v.me) return;
    if (this.status.includes('轮到你')) return;
    this.status = v.mustCallLiar
      ? `${this.status} 你没牌了，只能开牌！`
      : v.lastPlay
        ? `${this.status} 轮到你：跟牌，还是喊骗子？`
        : `${this.status} 轮到你出牌。`;
  }

  private async animate(u: Update, gen: number): Promise<void> {
    const before = this.view ?? u.view;
    if (!this.view) this.view = u.view;
    for (const e of u.events) {
      if (gen !== this.gen) return;
      switch (e.type) {
        case 'played':
          this.view = u.view;
          sfx.card();
          this.status = `${this.name(e.playerId)}扣下 ${e.count} 张，声称都是 ${before.tableRank}。`;
          this.pushLog(this.status);
          this.render();
          break;
        case 'liarCalled':
          this.pushLog(`${this.name(e.callerId)}喊${this.name(e.accusedId)}骗子：${e.wasLie ? '抓到了' : '冤枉'}`);
          await this.showReveal(e, before.tableRank);
          break;
        case 'triggerPulled':
          await this.showTrigger(e);
          this.pushLog(`${this.name(e.playerId)}扣扳机：${e.died ? '死了' : '活着'}`);
          if (e.died && e.playerId === u.view.me && u.view.phase !== 'gameOver') await this.showDeath();
          break;
        case 'roundStarted':
          if (e.round === 1) {
            // A fresh game: clear the table history.
            this.endOverlay?.remove();
            this.endOverlay = null;
            this.log = [];
            this.tilt = [];
            this.selected.clear();
          }
          this.view = u.view;
          this.status = `第 ${e.round} 轮，桌面牌是 ${e.tableRank}。${this.name(e.starter)}先出。`;
          this.pushLog(`第 ${e.round} 轮：桌面牌 ${e.tableRank}`);
          break;
        case 'gameOver':
          this.view = u.view;
          this.render();
          this.showGameOver(e.winner);
          break;
      }
    }
    if (gen !== this.gen) return;
    this.view = u.view;
    // Drop selections of cards that left the hand.
    const ids = new Set(u.view.hand.map((c) => c.id));
    for (const id of this.selected) if (!ids.has(id)) this.selected.delete(id);
    this.render();
  }

  // ---------- rendering ----------

  render(): void {
    const v = this.view;
    if (!v) return;
    const table = el('div', 'table');
    const log = el('div', 'log');
    this.log.forEach((l) => log.append(el('div', '', l)));
    table.append(log);

    const top = el('div', 'topbar');
    const mute = el('button', 'btn small', '♪');
    mute.onclick = () => (mute.textContent = toggleMute() ? '×' : '♪');
    const leave = el('button', 'btn small', '离开');
    leave.onclick = () => this.hooks.leave();
    top.append(mute, leave);
    table.append(top);

    const n = v.players.length;
    for (let rel = 1; rel < n; rel++) {
      const id = (v.me + rel) % n;
      const p = v.players[id]!;
      const s = v.seats[id]!;
      const ch = character(s.character);
      const seat = el('div', `seat ${SEAT_CLASS[rel]}`);
      if (!p.alive) seat.classList.add('dead');
      if (v.current === id && v.phase === 'turn') seat.classList.add('active');
      const pic = el('div', 'portrait');
      pic.append(portrait(s.character));
      const backs = el('div', 'backs');
      for (let i = 0; i < p.handCount; i++) backs.append(card('back'));
      const tag = s.kind === 'human' ? '玩家' : s.connected ? `AI · ${ch.trait}` : '掉线 · AI 接管';
      seat.append(pic, el('div', 'name', ch.name), el('div', 'trait', tag), backs, chambers(p.pulls));
      table.append(seat);
    }

    const felt = el('div', 'felt');
    const sign = el('div', 'rank-sign', `第 ${v.round} 轮 · 桌面牌`);
    sign.append(el('b', '', v.tableRank));
    const pile = el('div', 'pile');
    for (let i = 0; i < v.pileCount; i++) {
      this.tilt[i] ??= Math.round((Math.random() - 0.5) * 30);
      const cv = card('back');
      cv.style.setProperty('--rot', `${this.tilt[i]}deg`);
      pile.append(cv);
    }
    if (v.pileCount === 0) this.tilt = [];
    felt.append(sign, pile, el('div', 'status', this.status));
    table.append(felt, this.renderMe(v));
    this.root.replaceChildren(table);
  }

  private renderMe(v: TableView): HTMLElement {
    const me = v.players[v.me]!;
    const myTurn = v.phase === 'turn' && v.current === v.me && !this.busy;
    const box = el('div', 'me');
    if (myTurn) box.classList.add('active');

    const who = el('div', 'who');
    const ch = character(v.seats[v.me]!.character);
    who.append(portrait(ch.id), el('div', 'name', me.alive ? `${ch.name}（你）` : '你（已死）'), chambers(me.pulls));

    const hand = el('div', 'hand');
    for (const c of v.hand) {
      const b = el('button');
      b.append(card(c.face));
      b.disabled = !myTurn || !v.canPlay;
      b.setAttribute('aria-label', c.face === 'JOKER' ? '小丑' : c.face);
      if (this.selected.has(c.id)) b.classList.add('sel');
      b.onclick = () => {
        if (this.selected.has(c.id)) this.selected.delete(c.id);
        else if (this.selected.size < 3) this.selected.add(c.id);
        sfx.select();
        this.render();
      };
      hand.append(b);
    }

    const actions = el('div', 'actions');
    const play = el('button', 'btn', this.selected.size ? `出 ${this.selected.size} 张 ${v.tableRank}` : '选 1-3 张牌');
    play.disabled = !myTurn || !v.canPlay || this.selected.size === 0;
    play.onclick = () => {
      this.hooks.send({ type: 'action', action: { type: 'play', playerId: v.me, cardIds: [...this.selected] } });
      this.selected.clear();
      this.lockUntilUpdate();
    };
    const liar = el('button', 'btn danger', '骗子！');
    liar.disabled = !myTurn || !v.canCallLiar;
    liar.onclick = () => {
      this.hooks.send({ type: 'action', action: { type: 'callLiar', playerId: v.me } });
      this.lockUntilUpdate();
    };
    actions.append(play, liar);

    box.append(who, hand, actions);
    return box;
  }

  /** Disable the controls right after sending, so a double click can't send twice. */
  private lockUntilUpdate(): void {
    this.root.querySelectorAll<HTMLButtonElement>('.me button').forEach((b) => (b.disabled = true));
  }

  // ---------- overlays ----------

  private async showReveal(e: Extract<GameEvent, { type: 'liarCalled' }>, rank: Rank): Promise<void> {
    sfx.liar();
    const title = el('h2', '', `${this.name(e.callerId)}：「${this.name(e.accusedId)}，你是骗子！」`);
    const row = el('div', 'reveal');
    const verdict = el('h2', e.wasLie ? 'verdict-lie' : 'verdict-true', '');
    const o = overlay([title, row, verdict]);
    await sleep(500);
    for (const c of e.revealed) {
      const cv = card(c.face);
      if (!isHonest(c, rank)) cv.classList.add('bad');
      row.append(cv);
      sfx.card();
      await sleep(300);
    }
    await sleep(300);
    verdict.textContent = e.wasLie
      ? `真的在撒谎！${this.name(e.loserId)}要扣扳机。`
      : `全是 ${rank}！${this.name(e.loserId)}冤枉了人，自己扣扳机。`;
    await sleep(1500);
    o.remove();
  }

  private async showTrigger(e: Extract<GameEvent, { type: 'triggerPulled' }>): Promise<void> {
    const who = this.name(e.playerId);
    const cyl = cylinder(e.pulls - 1);
    cyl.className = 'cylinder';
    const title = el('h2', '', `${who}举起左轮……`);
    const odds = el('p', '', `第 ${e.pulls} 次扣扳机，中弹几率 1/${7 - e.pulls}`);
    const o = overlay([title, cyl, odds]);
    await sleep(500);
    cyl.classList.add('spin');
    sfx.spin();
    await sleep(1100);
    if (e.died) {
      sfx.bang();
      o.classList.add('flash');
      this.root.classList.add('shake');
      title.textContent = '砰！';
      title.className = 'verdict-lie';
      odds.textContent = `${who}倒下了。`;
    } else {
      sfx.click();
      title.textContent = '咔哒。';
      odds.textContent = `${who}活了下来。`;
    }
    await sleep(1600);
    this.root.classList.remove('shake');
    o.remove();
  }

  /** The viewer died while others play on: watch, restart (solo) or leave. */
  private showDeath(): Promise<void> {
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
    const o = overlay([el('h1', '', 'YOU DIED'), el('p', '', '子弹找到了你。剩下的人还在赌命。'), ...buttons]);
    return new Promise((resolve) => {
      watch.onclick = () => {
        o.remove();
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
    this.hooks.send({ type: 'restart' });
  }

  private showGameOver(winner: number): void {
    const v = this.view!;
    const won = winner === v.me;
    if (won) sfx.win();
    const pic = portrait(v.seats[winner]!.character);
    pic.style.width = pic.style.height = '96px';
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
    this.endOverlay = overlay([
      el('h1', '', won ? '你活下来了' : 'YOU DIED'),
      pic,
      el('p', '', won ? '酒馆里只剩你一个人。' : `最后活下来的是${character(v.seats[winner]!.character).name}。`),
      ...buttons,
    ]);
  }
}

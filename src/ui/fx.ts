import type { CardFace } from '../engine';
import { SPEED } from './dom';
import { card } from './sprites';

/**
 * Screen-space effects layered over the UI: cards flying between places, pixel particles
 * (sparks, smoke, embers, a shattering portrait), screen shake and flashes.
 */

let layer: HTMLElement | null = null;
let pcv: HTMLCanvasElement | null = null;
let pctx: CanvasRenderingContext2D;
/** Particle pixel size in CSS px. */
const PX = 3;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  max: number;
  col: string;
  size: number;
  drag: number;
  fade: boolean;
  grow?: number;
}
const parts: Particle[] = [];
let running = false;

function ensure(): void {
  if (layer) return;
  layer = document.createElement('div');
  layer.className = 'fx-layer';
  pcv = document.createElement('canvas');
  pcv.className = 'fx-particles';
  layer.append(pcv);
  document.body.append(layer);
  pctx = pcv.getContext('2d')!;
  const size = () => {
    pcv!.width = Math.ceil(window.innerWidth / PX);
    pcv!.height = Math.ceil(window.innerHeight / PX);
  };
  size();
  window.addEventListener('resize', size);
}

function loop(): void {
  if (!parts.length) {
    running = false;
    pctx.clearRect(0, 0, pcv!.width, pcv!.height);
    return;
  }
  running = true;
  requestAnimationFrame(loop);
  const dt = 1 / 60;
  pctx.clearRect(0, 0, pcv!.width, pcv!.height);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]!;
    p.life -= dt / Math.max(SPEED, 0.2);
    if (p.life <= 0) {
      parts.splice(i, 1);
      continue;
    }
    p.vx *= p.drag;
    p.vy = p.vy * p.drag + p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.grow) p.size += p.grow * dt;
    const a = p.fade ? Math.min(1, (p.life / p.max) * 1.5) : 1;
    pctx.globalAlpha = a;
    pctx.fillStyle = p.col;
    const s = Math.max(1, Math.round(p.size));
    pctx.fillRect(Math.round(p.x / PX), Math.round(p.y / PX), s, s);
  }
  pctx.globalAlpha = 1;
}

function add(p: Partial<Particle> & { x: number; y: number }): void {
  ensure();
  const life = p.life ?? 1;
  parts.push({ vx: 0, vy: 0, g: 0, col: '#fff', size: 1, drag: 0.98, fade: true, ...p, life, max: life });
  if (!running) requestAnimationFrame(loop);
}

export function burst(x: number, y: number, o: { n: number; cols: string[]; speed: number; g?: number; life?: number; size?: number; spread?: number; dir?: number; drag?: number; grow?: number }): void {
  for (let i = 0; i < o.n; i++) {
    const a = (o.dir ?? 0) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2);
    const s = o.speed * (0.3 + Math.random() * 0.7);
    add({
      x: x + (Math.random() - 0.5) * 6,
      y: y + (Math.random() - 0.5) * 6,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      g: o.g ?? 0,
      life: (o.life ?? 0.8) * (0.6 + Math.random() * 0.6),
      col: o.cols[Math.floor(Math.random() * o.cols.length)]!,
      size: o.size ?? 1,
      drag: o.drag ?? 0.96,
      grow: o.grow,
    });
  }
}

/** Gold sparkles around a rect (an honest card, a winner). */
export function sparkle(r: DOMRect, n = 14): void {
  for (let i = 0; i < n; i++)
    add({
      x: r.left + Math.random() * r.width,
      y: r.top + Math.random() * r.height,
      vx: (Math.random() - 0.5) * 30,
      vy: -20 - Math.random() * 40,
      life: 0.6 + Math.random() * 0.6,
      col: Math.random() < 0.5 ? '#ffe9a0' : '#c9a84a',
      drag: 0.97,
    });
}

/** Muzzle flash + smoke at a point. */
export function gunshot(x: number, y: number): void {
  burst(x, y, { n: 40, cols: ['#fff6d0', '#ffd23a', '#ff8a2a', '#d1242f'], speed: 520, life: 0.35, drag: 0.88, size: 2 });
  burst(x, y, { n: 26, cols: ['#3a3438', '#555057', '#2a262c'], speed: 90, life: 1.8, drag: 0.95, g: -30, size: 2, grow: 2.5 });
}

/** Break a canvas into its own pixels, flung outward and falling. */
export function shatter(src: HTMLCanvasElement, rect: DOMRect): void {
  ensure();
  const ctx = src.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = src;
  const data = ctx.getImageData(0, 0, w, h).data;
  const sx = rect.width / w;
  const sy = rect.height / h;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height * 0.4;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 128) continue;
      if (Math.random() < 0.35) continue;
      const px = rect.left + x * sx;
      const py = rect.top + y * sy;
      const dx = px - cx;
      const dy = py - cy;
      const d = Math.hypot(dx, dy) || 1;
      const sp = 80 + Math.random() * 260;
      add({
        x: px,
        y: py,
        vx: (dx / d) * sp + (Math.random() - 0.5) * 60,
        vy: (dy / d) * sp - 120 - Math.random() * 120,
        g: 900,
        life: 1.2 + Math.random() * 0.8,
        col: `rgb(${data[i]},${data[i + 1]},${data[i + 2]})`,
        size: Math.max(1, Math.round(sx / PX)),
        drag: 0.985,
      });
    }
}

/** Slow embers rising from the bottom of the screen. */
export function embers(n = 30): void {
  const W = window.innerWidth;
  const H = window.innerHeight;
  for (let i = 0; i < n; i++)
    setTimeout(() => {
      add({
        x: Math.random() * W,
        y: H + 10,
        vx: (Math.random() - 0.5) * 30,
        vy: -60 - Math.random() * 90,
        life: 3 + Math.random() * 3,
        col: ['#ffd23a', '#ff8a2a', '#c9a84a', '#d1242f'][Math.floor(Math.random() * 4)]!,
        drag: 0.995,
      });
    }, Math.random() * 2500);
}

// ---------- flying cards ----------

interface FlyOpts {
  from: DOMRect;
  to: DOMRect;
  face?: CardFace | 'back';
  /** Swap to this face half-way (e.g. your card turning face down as it leaves your hand). */
  flipTo?: CardFace | 'back';
  duration?: number;
  delay?: number;
  rotate?: number;
  arc?: number;
  /** Final width in CSS px; defaults to the target rect's width. */
  width?: number;
  keep?: boolean;
}

/** Animate a card from one rect to another. Resolves when it lands (the element is removed unless `keep`). */
export function flyCard(o: FlyOpts): Promise<HTMLElement> {
  ensure();
  const el = card(o.face ?? 'back');
  el.classList.add('flying');
  const w0 = o.from.width;
  const w1 = o.width ?? o.to.width;
  el.style.width = `${w0}px`;
  el.style.left = `${o.from.left}px`;
  el.style.top = `${o.from.top}px`;
  layer!.append(el);
  const dx = o.to.left + o.to.width / 2 - (o.from.left + o.from.width / 2);
  const dy = o.to.top + o.to.height / 2 - (o.from.top + o.from.height / 2);
  const s = w1 / w0;
  const rot = o.rotate ?? 0;
  const arc = o.arc ?? -40;
  const dur = (o.duration ?? 420) * SPEED;
  // anchor at the card's centre so scaling keeps it centred
  const anim = el.animate(
    [
      { transform: `translate(0px, 0px) rotate(0deg) scale(1)`, filter: 'drop-shadow(0 4px 0 rgba(0,0,0,.5))' },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arc}px) rotate(${rot * 0.6}deg) scale(${(1 + s) / 2 * 1.12})`, filter: 'drop-shadow(0 14px 0 rgba(0,0,0,.35))', offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(${s})`, filter: 'drop-shadow(0 3px 0 rgba(0,0,0,.5))' },
    ],
    { duration: dur, delay: (o.delay ?? 0) * SPEED, easing: 'cubic-bezier(.3,.6,.35,1)', fill: 'forwards' },
  );
  if (o.flipTo) {
    const swap = o.flipTo;
    setTimeout(() => {
      const nc = card(swap);
      el.getContext('2d')!.clearRect(0, 0, el.width, el.height);
      el.getContext('2d')!.drawImage(nc, 0, 0);
    }, ((o.delay ?? 0) + (o.duration ?? 420) * 0.5) * SPEED);
  }
  return anim.finished.then(
    () => {
      if (!o.keep) el.remove();
      return el;
    },
    () => {
      el.remove();
      return el;
    },
  );
}

/** Remove any cards still in flight (on leave/restart). */
export function clearFx(): void {
  layer?.querySelectorAll('.flying').forEach((e) => e.remove());
  parts.length = 0;
}

// ---------- screen ----------

export function shake(target: HTMLElement, strength = 10, ms = 450): void {
  const frames: Keyframe[] = [];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const k = (1 - i / n) * strength;
    frames.push({ transform: i === n ? 'none' : `translate(${(Math.random() - 0.5) * 2 * k}px, ${(Math.random() - 0.5) * 2 * k}px)` });
  }
  target.animate(frames, { duration: ms * Math.max(SPEED, 0.3), easing: 'linear' });
}

export function flash(color: string, ms = 500, peak = 0.9): void {
  ensure();
  const f = document.createElement('div');
  f.className = 'fx-flash';
  f.style.background = color;
  layer!.append(f);
  f.animate([{ opacity: peak }, { opacity: 0 }], { duration: ms * Math.max(SPEED, 0.2), easing: 'ease-out' }).finished.finally(() => f.remove());
}

/** Rect of an element, or a fallback at screen centre. */
export function rectOf(e: Element | null | undefined): DOMRect {
  if (e) return e.getBoundingClientRect();
  return new DOMRect(window.innerWidth / 2 - 30, window.innerHeight / 2 - 40, 60, 85);
}

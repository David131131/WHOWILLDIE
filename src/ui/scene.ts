/**
 * The tavern behind everything: a low-resolution pixel scene (back wall, shelves of bottles, a
 * rainy window, a fireplace glow) lit every frame by a swinging oil lamp, with ordered dithering
 * so the light falls off in visible pixel bands. Dust drifts through the lamp light and
 * lightning sometimes flashes in the window.
 */

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.5);

interface Mood {
  lamp: number;
  red: number;
  fire: number;
}

let canvas: HTMLCanvasElement | null = null;
let W = 320;
let H = 200;
let base: Float32Array; // rgb per pixel, 0..1
let emissive: Float32Array; // self-lit pixels (window, bottles' glints)
let img: ImageData;
let ctx2: CanvasRenderingContext2D;
const mood: Mood = { lamp: 1, red: 0, fire: 1 };
const target: Mood = { lamp: 1, red: 0, fire: 1 };
let flashT = 0;
let flashCol: [number, number, number] = [1, 1, 1];
let lightning = 0;
let nextLightning = 0;
let onThunder: (() => void) | null = null;
const motes: { x: number; y: number; vx: number; vy: number; p: number }[] = [];
const drops: { x: number; y: number; v: number }[] = [];
let win = { x: 0, y: 0, w: 0, h: 0 };
/** Where the lamp light lands, in viewport fractions (other layers follow it). */
let lampOut = { x: 0.5, y: 0.35 };

function rnd(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function buildBase(): void {
  base = new Float32Array(W * H * 3);
  emissive = new Float32Array(W * H * 3);
  const r = rnd(42);
  const set = (x: number, y: number, c: [number, number, number], arr = base) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    arr[i] = c[0];
    arr[i + 1] = c[1];
    arr[i + 2] = c[2];
  };
  const rect = (x: number, y: number, w: number, h: number, c: [number, number, number], arr = base) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(Math.round(xx), Math.round(yy), c, arr);
  };
  const floorY = Math.round(H * 0.8);
  const railY = Math.round(H * 0.58);
  // back wall: vertical planks
  const plankW = 14;
  for (let x = 0; x < W; x++) {
    const plank = Math.floor(x / plankW);
    const pr = rnd(plank * 97 + 3);
    const tone = 0.85 + pr() * 0.3;
    for (let y = 0; y < floorY; y++) {
      const grain = Math.sin(y * 0.35 + plank * 7 + Math.sin(y * 0.05 + plank) * 3) * 0.06;
      let c: [number, number, number] = [0.2 * tone + grain, 0.12 * tone + grain * 0.6, 0.085 * tone + grain * 0.4];
      if (x % plankW === 0) c = [0.05, 0.03, 0.03];
      else if (x % plankW === 1) c = [c[0] * 1.25, c[1] * 1.2, c[2] * 1.15];
      if (r() < 0.02) c = [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7];
      set(x, y, c);
    }
    // nails
    if (x % plankW === 7) {
      set(x, 6, [0.4, 0.38, 0.36]);
      set(x, railY - 6, [0.4, 0.38, 0.36]);
    }
  }
  // wainscot rail and darker panel below it
  rect(0, railY, W, 3, [0.32, 0.2, 0.12]);
  rect(0, railY + 3, W, 1, [0.06, 0.04, 0.03]);
  for (let y = railY + 4; y < floorY; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      base[i] = base[i]! * 0.7;
      base[i + 1] = base[i + 1]! * 0.7;
      base[i + 2] = base[i + 2]! * 0.7;
    }
  // floor boards
  for (let y = floorY; y < H; y++)
    for (let x = 0; x < W; x++) {
      const row = Math.floor((y - floorY) / 5);
      const off = (row * 37) % 23;
      let c: [number, number, number] = [0.16, 0.1, 0.07];
      if ((y - floorY) % 5 === 0) c = [0.05, 0.03, 0.025];
      else if ((x + off) % 41 === 0) c = [0.07, 0.045, 0.035];
      set(x, y, c);
    }
  rect(0, floorY, W, 1, [0.04, 0.025, 0.02]);

  // left shelf with bottles
  const shelfX = Math.round(W * 0.04);
  const shelfW = Math.round(W * 0.26);
  for (const sy of [Math.round(H * 0.22), Math.round(H * 0.4)]) {
    rect(shelfX, sy, shelfW, 2, [0.3, 0.18, 0.1]);
    rect(shelfX, sy + 2, shelfW, 1, [0.05, 0.03, 0.02]);
    let bx = shelfX + 2;
    while (bx < shelfX + shelfW - 4) {
      const kind = Math.floor(r() * 4);
      const bh = 7 + Math.floor(r() * 6);
      const bw = kind === 3 ? 4 : 3;
      const col: [number, number, number] = [
        [0.12, 0.25, 0.12],
        [0.35, 0.16, 0.08],
        [0.18, 0.12, 0.25],
        [0.45, 0.4, 0.3],
      ][kind] as [number, number, number];
      rect(bx, sy - bh, bw, bh, col);
      rect(bx + 1, sy - bh - 3, 1, 3, col);
      set(bx, sy - bh + 1, [col[0] * 2.2, col[1] * 2.2, col[2] * 2.2]); // glint
      set(bx, sy - bh + 1, [0.25, 0.22, 0.18], emissive);
      bx += bw + 1 + Math.floor(r() * 3);
    }
  }

  // right: window with rain
  win = { x: Math.round(W * 0.74), y: Math.round(H * 0.12), w: Math.round(W * 0.16), h: Math.round(H * 0.3) };
  rect(win.x - 3, win.y - 3, win.w + 6, win.h + 6, [0.08, 0.05, 0.04]);
  rect(win.x - 2, win.y - 2, win.w + 4, win.h + 4, [0.3, 0.19, 0.11]);
  rect(win.x, win.y, win.w, win.h, [0.02, 0.03, 0.06]);
  rect(win.x, win.y, win.w, win.h, [0.03, 0.05, 0.1], emissive);
  // distant moon glow
  for (let y = 0; y < win.h; y++)
    for (let x = 0; x < win.w; x++) {
      const d = Math.hypot(x - win.w * 0.7, y - win.h * 0.28);
      if (d < 4) set(win.x + x, win.y + y, [0.5, 0.55, 0.6], emissive);
      else if (d < 9) set(win.x + x, win.y + y, [0.06, 0.08, 0.13], emissive);
    }
  // mullions
  rect(win.x + Math.floor(win.w / 2), win.y, 2, win.h, [0.3, 0.19, 0.11]);
  rect(win.x, win.y + Math.floor(win.h / 2), win.w, 2, [0.3, 0.19, 0.11]);
  rect(win.x + Math.floor(win.w / 2), win.y, 2, win.h, [0, 0, 0], emissive);
  rect(win.x, win.y + Math.floor(win.h / 2), win.w, 2, [0, 0, 0], emissive);
  rect(win.x - 4, win.y + win.h + 3, win.w + 8, 2, [0.35, 0.22, 0.13]);

  // a framed notice on the wall (a wanted poster with no face)
  const px = Math.round(W * 0.6);
  const py = Math.round(H * 0.18);
  rect(px, py, 14, 18, [0.5, 0.42, 0.3]);
  rect(px + 2, py + 2, 10, 2, [0.2, 0.12, 0.1]);
  rect(px + 4, py + 6, 6, 6, [0.32, 0.26, 0.2]);
  rect(px + 2, py + 14, 10, 1, [0.25, 0.2, 0.15]);
  set(px + 7, py - 1, [0.45, 0.42, 0.4]);

  // motes and rain
  motes.length = 0;
  for (let i = 0; i < 46; i++) motes.push({ x: r() * W, y: r() * H, vx: (r() - 0.5) * 2, vy: (r() - 0.3) * 1.5, p: r() * 6 });
  drops.length = 0;
  for (let i = 0; i < 26; i++) drops.push({ x: r() * win.w, y: r() * win.h, v: 30 + r() * 30 });
}

function resize(): void {
  if (!canvas) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  W = vw < 700 ? 200 : 320;
  H = Math.max(120, Math.round((W * vh) / vw));
  canvas.width = W;
  canvas.height = H;
  img = ctx2.createImageData(W, H);
  buildBase();
}

let last = 0;
let frame = 0;
function draw(now: number): void {
  requestAnimationFrame(draw);
  // ~30 fps is plenty for a lamp
  if (now - last < 32) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  frame++;
  const t = now / 1000;
  for (const k of ['lamp', 'red', 'fire'] as const) mood[k] += (target[k] - mood[k]) * Math.min(1, dt * 3);
  if (flashT > 0) flashT = Math.max(0, flashT - dt * 2.5);

  // lightning: rare, double-flash
  if (!nextLightning) nextLightning = t + 25 + Math.random() * 40;
  if (t > nextLightning) {
    lightning = 1;
    nextLightning = t + 30 + Math.random() * 50;
    setTimeout(() => (lightning = 0.8), 140);
    setTimeout(() => onThunder?.(), 900 + Math.random() * 900);
  }
  lightning = Math.max(0, lightning - dt * 3.2);

  // swinging lamp
  const swing = Math.sin(t * 0.9) * 0.08 + Math.sin(t * 2.3) * 0.01;
  const pivotX = W / 2;
  const chain = H * 0.05 + 4;
  const lx = pivotX + Math.sin(swing) * chain;
  const ly = Math.cos(swing) * chain + 3;
  lampOut = { x: lx / W, y: (ly + H * 0.15) / H };
  const flick = (0.92 + Math.sin(t * 13) * 0.025 + Math.sin(t * 7.3) * 0.03 + (Math.random() - 0.5) * 0.05) * mood.lamp;
  const fireF = (0.75 + Math.sin(t * 5.1) * 0.12 + Math.sin(t * 11.7) * 0.08 + Math.random() * 0.1) * mood.fire;
  const reach = Math.max(W, H) * 0.62;
  const d = img.data;
  const red = mood.red;
  const lr = 1.0 + red * 0.3;
  const lg = 0.78 - red * 0.45;
  const lb = 0.52 - red * 0.35;
  const fl = flashT;
  const lt = lightning;
  for (let y = 0; y < H; y++) {
    const dy = y - ly;
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const i3 = p * 3;
      const dx = x - lx;
      // lamp: cone pointing down, soft falloff
      const dist = Math.sqrt(dx * dx + dy * dy * 1.4) / reach;
      let lamp = Math.max(0, 1 - dist);
      lamp = lamp * lamp * (dy < -2 ? 0.25 : 1) * flick * 1.7;
      // fireplace glow from bottom-left
      const fd = Math.sqrt((x + W * 0.05) ** 2 + (y - H * 0.95) ** 2) / (W * 0.55);
      const fire = Math.max(0, 1 - fd) ** 2 * fireF * 0.75;
      const amb = 0.09 + lt * 0.9;
      const dither = BAYER[(y & 3) * 4 + (x & 3)]!;
      const q = (v: number) => Math.max(0, Math.round(v * 14 + dither * 0.9) / 14);
      const R = amb * 0.8 + lamp * lr + fire * 1.0 + fl * flashCol[0];
      const G = amb * 0.85 + lamp * lg + fire * 0.45 + fl * flashCol[1];
      const B = amb * 1.1 + lamp * lb + fire * 0.18 + fl * flashCol[2];
      const e0 = emissive[i3]! * (1 + lt * 6);
      const e1 = emissive[i3 + 1]! * (1 + lt * 6);
      const e2 = emissive[i3 + 2]! * (1 + lt * 6);
      const i4 = p * 4;
      d[i4] = Math.min(255, q(base[i3]! * R + e0) * 255);
      d[i4 + 1] = Math.min(255, q(base[i3 + 1]! * G + e1) * 255);
      d[i4 + 2] = Math.min(255, q(base[i3 + 2]! * B + e2) * 255);
      d[i4 + 3] = 255;
    }
  }
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  };
  // rain streaks on the window
  for (const r of drops) {
    r.y += r.v * dt;
    if (r.y > win.h) {
      r.y = 0;
      r.x = Math.random() * win.w;
    }
    const c = 70 + lt * 180;
    put(win.x + r.x, win.y + r.y, c * 0.8, c * 0.9, c * 1.2);
    put(win.x + r.x, win.y + r.y - 1, c * 0.5, c * 0.6, c * 0.8);
  }
  // chain + lamp
  const steps = Math.ceil(chain);
  for (let s = 0; s < steps; s += 2) put(pivotX + Math.sin(swing) * s, Math.cos(swing) * s, 40, 36, 34);
  for (let yy = -2; yy <= 1; yy++)
    for (let xx = -4 - yy; xx <= 4 + yy; xx++) put(lx + xx, ly + yy, 30, 22, 18);
  for (let xx = -2; xx <= 2; xx++) put(lx + xx, ly + 2, 255, 220 - red * 120, 140 - red * 100);
  put(lx, ly + 3, 255, 245, 200);
  // dust in the light
  for (const m of motes) {
    m.x += (m.vx + Math.sin(t + m.p) * 0.6) * dt * 2;
    m.y += (m.vy + Math.cos(t * 0.7 + m.p) * 0.4) * dt * 2;
    if (m.x < 0) m.x += W;
    if (m.x >= W) m.x -= W;
    if (m.y < 0) m.y += H;
    if (m.y >= H) m.y -= H;
    const dl = Math.hypot(m.x - lx, (m.y - ly) * 1.2) / reach;
    const b = Math.max(0, 1 - dl * 1.6) * flick;
    if (b < 0.15) continue;
    put(m.x, m.y, 120 + 135 * b, 100 + 110 * b, 60 + 70 * b);
  }
  ctx2.putImageData(img, 0, 0);
  document.documentElement.style.setProperty('--lamp-x', `${(lampOut.x * 100).toFixed(1)}%`);
  document.documentElement.style.setProperty('--lamp-a', (0.16 * flick + lt * 0.15).toFixed(3));
  if (frame % 2 === 0) document.documentElement.style.setProperty('--fire-a', (0.08 * fireF).toFixed(3));
}

export function startScene(onThunderCb?: () => void): void {
  if (canvas) return;
  onThunder = onThunderCb ?? null;
  canvas = document.createElement('canvas');
  canvas.className = 'scene';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  ctx2 = canvas.getContext('2d')!;
  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(draw);
}

/** Lamp brightness (0..1+), how red the light is (0..1) and the fireplace (0..1). */
export function setMood(m: Partial<Mood>): void {
  Object.assign(target, m);
}
export function calm(): void {
  setMood({ lamp: 1, red: 0, fire: 1 });
}

/** Flash the whole room a colour for a moment. */
export function flashScene(col: [number, number, number] = [1, 1, 1], strength = 1): void {
  flashCol = col;
  flashT = strength;
}

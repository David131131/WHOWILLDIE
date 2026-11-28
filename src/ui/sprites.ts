import type { CharacterId } from '../characters';
import type { CardFace } from '../engine';

/**
 * Every sprite in the game is drawn in code: no image files.
 * Portraits are authored at 16x16, upscaled with Scale2x and then lit from the
 * hanging lamp above (rim light on top edges, shade underneath) so they read as 32x32 art.
 */

/** Palette for every sprite. One char = one pixel; '.' is transparent. */
const PAL: Record<string, string> = {
  k: '#0b0a0d', // outline
  K: '#1d1a22', // deep shadow
  g: '#6f6a73', // fur grey
  G: '#4a4550', // fur shade
  p: '#b5737a', // pink
  r: '#ff3b3b', // glowing red eyes
  R: '#7a1218', // dark red
  w: '#e8dcc0', // bone white
  W: '#b8a988', // bone shade
  b: '#2a2f45', // crow blue-black
  B: '#3d4562', // crow highlight
  y: '#c9a84a', // beak / gold
  Y: '#8a6f28', // gold shade
  f: '#6b4d36', // moth body
  F: '#8d6a4b', // moth body light
  m: '#a89b84', // moth wing
  M: '#6f6656', // moth wing pattern
  O: '#5b7a3f', // toad green
  o: '#34482a', // toad dark
  e: '#ffd23a', // cat eyes
  n: '#34303d', // cat fur
  c: '#d8c9a3', // card face
  C: '#a8987a', // card face shade
};

const EYES = new Set(['r', 'e']);

export const PORTRAITS: Record<CharacterId, string[]> = {
  rat: [
    '................',
    '..kk........kk..',
    '.kppk......kppk.',
    '.kpGkkkkkkkkGpk.',
    '..kggggggggggk..',
    '..kgGggggggGgk..',
    '.kggrrggggrrggk.',
    '.kggrkggggrkggk.',
    '.kggggggggggggk.',
    '..kGgggkkgggGk..',
    '...kgggppgggk...',
    '....kGggggGk....',
    '.....kwkkwk.....',
    '......kkkk......',
    '....k......k....',
    '...k........k...',
  ],
  crow: [
    '................',
    '.....kkkkkk.....',
    '....kbBBBbbk....',
    '...kbBbbbbbbk...',
    '..kbbbbbbbbbbk..',
    '..kbbrrbbbbbbk..',
    '..kbbrkbbbbbbk..',
    '..kbbbbbyyyyyyk.',
    '..kbbbbbYYYYYk..',
    '..kbbbbbbYYk....',
    '...kbbbbbbbk....',
    '...kbBbbbbbk....',
    '....kbbbbbk.....',
    '...kbbBbbbbk....',
    '..kbbbbbbbbbk...',
    '................',
  ],
  moth: [
    '...k........k...',
    '....k......k....',
    '.....kkkkkk.....',
    'kkk.kFffffFk.kkk',
    'kmmkfrrffrrfkmmk',
    'kmMmkffffffkmMmk',
    'kmmmkFffffFkmmmk',
    'kmMMmkffffkmMMmk',
    'kmmmmkfFFfkmmmmk',
    '.kmMmkffffkmMmk.',
    '.kmmmkfFFfkmmmk.',
    '..kmmkffffkmmk..',
    '...kkkfFFfkkk...',
    '.....kffffk.....',
    '......kffk......',
    '.......kk.......',
  ],
  hood: [
    '................',
    '.....kkkkkk.....',
    '....kKKKKKKk....',
    '...kKKKKKKKKk...',
    '...kKwwKKwwKk...',
    '...kKwrKKrwKk...',
    '...kKKKKKKKKk...',
    '...kKKKwwKKKk...',
    '....kKKKKKKk....',
    '.....kKwwKk.....',
    '......kkkk......',
    '....kkKKKKkk....',
    '...kKKKKKKKKk...',
    '..kKKKKKKKKKKk..',
    '..kKKKKKKKKKKk..',
    '................',
  ],
  toad: [
    '................',
    '................',
    '..kkk......kkk..',
    '.kOOOk....kOOOk.',
    '.kOrkOkkkkOkrOk.',
    '.kOOOOOOOOOOOOk.',
    'kOOoOOOOOOOOoOOk',
    'kOooOOOOOOOOooOk',
    'kOOOkkkkkkkkOOOk',
    'kOOOOOOOOOOOOOOk',
    '.kOWWWWWWWWWWOk.',
    '.kOWwWWWWWWwWOk.',
    '..kOOWWWWWWOOk..',
    '...kkOOOOOOkk...',
    '..kOok....kOok..',
    '..kkk......kkk..',
  ],
  cat: [
    '................',
    '..k..........k..',
    '.knk........knk.',
    '.kpnk......knpk.',
    '.knnnkkkkkknnnk.',
    '.knnnnnnnnnnnnk.',
    'knnnnnnnnnnnnnnk',
    'knneennnnnneennk',
    'knneknnnnnneknnk',
    'knnnnnnnnnnnnnnk',
    'kngnnnnppnnnngnk',
    '.kngnnknnknngnk.',
    '..knnnnkknnnnk..',
    '...kknnnnnnkk...',
    '.....kkkkkk.....',
    '................',
  ],
};

// ---------- colour helpers ----------

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shadeRgb([r, g, b]: [number, number, number], f: number, warm = 0): [number, number, number] {
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return [cl(r * f + warm * 18), cl(g * f + warm * 8), cl(b * f - warm * 6)];
}

// ---------- Scale2x (EPX) ----------

function scale2x(rows: string[]): string[] {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? '.' : (rows[y]![x] ?? '.'));
  const out: string[][] = Array.from({ length: h * 2 }, () => Array<string>(w * 2).fill('.'));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const P = at(x, y);
      const A = at(x, y - 1);
      const B = at(x + 1, y);
      const C = at(x - 1, y);
      const D = at(x, y + 1);
      let e1 = P, e2 = P, e3 = P, e4 = P;
      // Keep glowing eyes as solid 2x2 blocks: they read better.
      if (!EYES.has(P)) {
        if (C === A && C !== D && A !== B) e1 = A;
        if (A === B && A !== C && B !== D) e2 = B;
        if (D === C && D !== B && C !== A) e3 = C;
        if (B === D && B !== A && D !== C) e4 = D;
        if (EYES.has(e1)) e1 = P;
        if (EYES.has(e2)) e2 = P;
        if (EYES.has(e3)) e3 = P;
        if (EYES.has(e4)) e4 = P;
      }
      out[y * 2]![x * 2] = e1;
      out[y * 2]![x * 2 + 1] = e2;
      out[y * 2 + 1]![x * 2] = e3;
      out[y * 2 + 1]![x * 2 + 1] = e4;
    }
  return out.map((r) => r.join(''));
}

/**
 * Draw a char grid with lamp lighting: pixels whose upper neighbour is outline/empty get a warm
 * highlight, pixels sitting on the bottom edge get shade, and eyes get a soft glow halo.
 */
function drawLit(rows: string[], opts: { glow?: boolean; grey?: boolean } = {}): HTMLCanvasElement {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const pad = 2;
  const cv = document.createElement('canvas');
  cv.width = w + pad * 2;
  cv.height = h + pad * 2;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(cv.width, cv.height);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? '.' : (rows[y]![x] ?? '.'));
  const solid = (ch: string) => ch !== '.' && ch !== 'k';
  const put = (x: number, y: number, rgb: [number, number, number], a = 255) => {
    const i = ((y + pad) * cv.width + (x + pad)) * 4;
    if (a < 255 && img.data[i + 3]) {
      // blend onto what is there
      const t = a / 255;
      img.data[i] = img.data[i]! * (1 - t) + rgb[0] * t;
      img.data[i + 1] = img.data[i + 1]! * (1 - t) + rgb[1] * t;
      img.data[i + 2] = img.data[i + 2]! * (1 - t) + rgb[2] * t;
      return;
    }
    img.data[i] = rgb[0];
    img.data[i + 1] = rgb[1];
    img.data[i + 2] = rgb[2];
    img.data[i + 3] = a;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ch = at(x, y);
      const col = PAL[ch];
      if (!col) continue;
      let rgb = hex(col);
      if (solid(ch) && !EYES.has(ch)) {
        const up = solid(at(x, y - 1)) ? (solid(at(x, y - 2)) ? 0 : 0.5) : 1;
        const left = solid(at(x - 1, y)) ? 0 : 1;
        const down = solid(at(x, y + 1)) ? (solid(at(x, y + 2)) ? 0 : 0.5) : 1;
        const right = solid(at(x + 1, y)) ? 0 : 1;
        // light falls from the upper left
        const f = 1 + up * 0.28 + left * 0.12 - down * 0.3 - right * 0.14 - (y / h) * 0.18;
        rgb = shadeRgb(rgb, f, up);
      }
      if (opts.grey) {
        const l = rgb[0] * 0.3 + rgb[1] * 0.55 + rgb[2] * 0.15;
        rgb = [l * 0.7, l * 0.68, l * 0.72];
      }
      put(x, y, rgb);
    }
  if (opts.glow && !opts.grey) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const ch = at(x, y);
        if (!EYES.has(ch)) continue;
        const rgb = hex(PAL[ch]!);
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (EYES.has(at(nx, ny))) continue;
            const d = Math.abs(dx) + Math.abs(dy);
            if (d === 0 || d > 3) continue;
            if (nx < -pad || ny < -pad || nx >= w + pad || ny >= h + pad) continue;
            put(nx, ny, rgb, d === 1 ? 70 : d === 2 ? 38 : 18);
          }
      }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function swapEyes(rows: string[], to: string): string[] {
  return rows.map((r) => r.replace(/[re]/g, to));
}

export interface PortraitFrames {
  open: HTMLCanvasElement;
  blink: HTMLCanvasElement;
  dead: HTMLCanvasElement;
}

const frameCache = new Map<CharacterId, PortraitFrames>();

export function portraitFrames(kind: CharacterId): PortraitFrames {
  let f = frameCache.get(kind);
  if (!f) {
    const src = PORTRAITS[kind];
    const big = scale2x(src);
    const closed = scale2x(swapEyes(src, kind === 'hood' ? 'K' : 'k'));
    f = {
      open: drawLit(big, { glow: true }),
      blink: drawLit(closed, { glow: false }),
      dead: drawLit(closed, { grey: true }),
    };
    frameCache.set(kind, f);
  }
  return f;
}

function copyCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = src.width;
  cv.height = src.height;
  cv.getContext('2d')!.drawImage(src, 0, 0);
  return cv;
}

/** A still portrait (36x36 including glow padding). */
export function portrait(kind: CharacterId): HTMLCanvasElement {
  return copyCanvas(portraitFrames(kind).open);
}

// ---------- live portraits: blink, breathe, die ----------

interface Live {
  cv: HTMLCanvasElement;
  kind: CharacterId;
  next: number;
  blinkUntil: number;
  dead: boolean;
}
const lives = new Set<Live>();
let ticking = false;

function tickLives(now: number): void {
  for (const l of lives) {
    if (!l.cv.isConnected) {
      // Not attached yet, or removed: forget it after a grace period.
      if (now - l.next > 8000) lives.delete(l);
      continue;
    }
    if (l.dead) continue;
    const f = portraitFrames(l.kind);
    const ctx = l.cv.getContext('2d')!;
    if (l.blinkUntil && now > l.blinkUntil) {
      l.blinkUntil = 0;
      ctx.clearRect(0, 0, l.cv.width, l.cv.height);
      ctx.drawImage(f.open, 0, 0);
    } else if (!l.blinkUntil && now > l.next) {
      l.blinkUntil = now + 110 + Math.random() * 60;
      l.next = now + 1800 + Math.random() * 4200;
      ctx.clearRect(0, 0, l.cv.width, l.cv.height);
      ctx.drawImage(f.blink, 0, 0);
    }
  }
  if (lives.size) requestAnimationFrame(tickLives);
  else ticking = false;
}

/** A portrait that blinks now and then. Call `setDead` to grey it out. */
export function livePortrait(kind: CharacterId): HTMLCanvasElement & { setDead(d: boolean): void } {
  const cv = portrait(kind) as HTMLCanvasElement & { setDead(d: boolean): void };
  const l: Live = { cv, kind, next: performance.now() + Math.random() * 3000, blinkUntil: 0, dead: false };
  cv.setDead = (d: boolean) => {
    if (l.dead === d) return;
    l.dead = d;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(d ? portraitFrames(kind).dead : portraitFrames(kind).open, 0, 0);
  };
  lives.add(l);
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(tickLives);
  }
  return cv;
}

// ---------- cards ----------

/** 5x7 glyphs for the card centre. */
const GLYPHS: Record<string, string[]> = {
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  A: ['..#..', '.#.#.', '#...#', '#...#', '#####', '#...#', '#...#'],
};
/** 3x5 corner glyphs. */
const MINI: Record<string, string[]> = {
  Q: ['###', '#.#', '#.#', '##.', '.##'],
  K: ['#.#', '##.', '#..', '##.', '#.#'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  JOKER: ['###', '#.#', '###', '.#.', '...'],
};
/** Little emblem under the big letter. */
const EMBLEM: Record<string, string[]> = {
  Q: ['..#..', '.###.', '##.##', '.###.', '..#..'], // moon-stone
  K: ['#.#.#', '#####', '#####', '.....', '.....'], // crown
  A: ['.###.', '#.#.#', '#####', '.#.#.', '.....'], // little skull... of a different kind: an eye
};
const SKULL = [
  '...######...',
  '..########..',
  '.##########.',
  '.##########.',
  '.#..####..#.',
  '.#..####..#.',
  '.##########.',
  '..####.###..',
  '...######...',
  '...#.##.#...',
  '...######...',
];

export const CARD_W = 24;
export const CARD_H = 34;

const RANK_INK: Record<string, string> = { Q: '#2b3358', K: '#121014', A: '#7a1218', JOKER: '#a3151f' };
const cardCache = new Map<string, HTMLCanvasElement>();

function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function drawCard(face: CardFace | 'back'): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = CARD_W;
  cv.height = CARD_H;
  const ctx = cv.getContext('2d')!;
  const px = (x: number, y: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, 1, 1);
  };
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  const glyph = (g: string[], ox: number, oy: number, c: string, s = 1) =>
    g.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && rect(ox + x * s, oy + y * s, s, s, c)));
  // outline with clipped corners
  rect(1, 0, CARD_W - 2, CARD_H, '#0b0a0d');
  rect(0, 1, CARD_W, CARD_H - 2, '#0b0a0d');

  if (face === 'back') {
    rect(1, 1, CARD_W - 2, CARD_H - 2, '#3a0d12');
    for (let y = 3; y < CARD_H - 3; y++)
      for (let x = 3; x < CARD_W - 3; x++) {
        if ((x + y) % 4 === 0 || (x - y + 40) % 4 === 0) px(x, y, '#5c1720');
        else if ((x + y) % 4 === 2 && (x - y + 40) % 4 === 2) px(x, y, '#2a080c');
      }
    // gold frame
    rect(2, 2, CARD_W - 4, 1, '#c9a84a');
    rect(2, CARD_H - 3, CARD_W - 4, 1, '#8a6f28');
    rect(2, 2, 1, CARD_H - 4, '#c9a84a');
    rect(CARD_W - 3, 2, 1, CARD_H - 4, '#8a6f28');
    // central eye sigil
    const cx = CARD_W / 2;
    const cy = CARD_H / 2;
    rect(cx - 5, cy - 3, 10, 7, '#3a0d12');
    rect(cx - 4, cy - 2, 8, 1, '#c9a84a');
    rect(cx - 4, cy + 2, 8, 1, '#8a6f28');
    rect(cx - 5, cy - 1, 1, 3, '#c9a84a');
    rect(cx + 4, cy - 1, 1, 3, '#8a6f28');
    rect(cx - 2, cy - 1, 4, 3, '#e8dcc0');
    rect(cx - 1, cy - 1, 2, 3, '#d1242f');
    px(cx - 1, cy - 1, '#ff8a8a');
    // top shine
    rect(1, 1, CARD_W - 2, 1, '#6a1a22');
    return cv;
  }

  const r = seeded(face.charCodeAt(0) * 31 + face.length);
  rect(1, 1, CARD_W - 2, CARD_H - 2, '#d8c9a3');
  // paper grain
  for (let i = 0; i < 40; i++) px(2 + Math.floor(r() * (CARD_W - 4)), 2 + Math.floor(r() * (CARD_H - 4)), r() < 0.5 ? '#cbbb93' : '#e2d5b3');
  // shade + highlight edges
  rect(1, 1, CARD_W - 2, 1, '#f1e7cc');
  rect(1, 1, 1, CARD_H - 2, '#eadfc2');
  rect(1, CARD_H - 2, CARD_W - 2, 1, '#a8987a');
  rect(CARD_W - 2, 1, 1, CARD_H - 2, '#b5a685');
  // inner frame
  const ink = RANK_INK[face]!;
  ctx.globalAlpha = 0.35;
  rect(3, 3, CARD_W - 6, 1, ink);
  rect(3, CARD_H - 4, CARD_W - 6, 1, ink);
  rect(3, 3, 1, CARD_H - 6, ink);
  rect(CARD_W - 4, 3, 1, CARD_H - 6, ink);
  ctx.globalAlpha = 1;
  // corner glyphs (bottom one rotated 180)
  const mini = MINI[face]!;
  rect(2, 2, 5, 7, '#d8c9a3');
  glyph(mini, 3, 3, ink);
  const flipped = mini.map((row) => [...row].reverse().join('')).reverse();
  rect(CARD_W - 7, CARD_H - 9, 5, 7, '#d8c9a3');
  glyph(flipped, CARD_W - 6, CARD_H - 8, ink);

  if (face === 'JOKER') {
    const ox = (CARD_W - 12) / 2;
    const oy = 10;
    // shadow then skull
    glyph(SKULL, ox + 1, oy + 1, '#a8987a');
    glyph(SKULL, ox, oy, '#efe4c6');
    SKULL.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const isEdge = ch === '#' && (SKULL[y - 1]?.[x] !== '#' || row[x - 1] !== '#' || row[x + 1] !== '#' || SKULL[y + 1]?.[x] !== '#');
        if (isEdge) px(ox + x, oy + y, '#3a0d12');
      }),
    );
    // eye sockets glow red
    rect(ox + 2, oy + 4, 2, 2, '#d1242f');
    rect(ox + 8, oy + 4, 2, 2, '#d1242f');
    px(ox + 2, oy + 4, '#ff8a8a');
    px(ox + 8, oy + 4, '#ff8a8a');
    // tiny jester bells
    px(5, 9, '#c9a84a');
    px(CARD_W - 6, 9, '#c9a84a');
    px(CARD_W / 2, 24, '#c9a84a');
    return cv;
  }

  const g = GLYPHS[face]!;
  const ox = Math.floor((CARD_W - 10) / 2);
  const oy = 8;
  glyph(g, ox + 1, oy + 1, '#b3a27f', 2);
  glyph(g, ox, oy, ink, 2);
  // emblem
  const em = EMBLEM[face]!;
  glyph(em, Math.floor((CARD_W - 5) / 2), oy + 16, '#8a6f28');
  return cv;
}

/** A fresh canvas for a card (20x28 → now 24x34). */
export function card(face: CardFace | 'back'): HTMLCanvasElement {
  let src = cardCache.get(face);
  if (!src) {
    src = drawCard(face);
    cardCache.set(face, src);
  }
  const cv = copyCanvas(src);
  cv.className = 'card';
  return cv;
}

/** A card that can flip between its back and its face in 3D. */
export function flipCard(face: CardFace, showFace = false): HTMLElement {
  const box = document.createElement('div');
  box.className = 'flip' + (showFace ? ' up' : '');
  const inner = document.createElement('div');
  inner.className = 'flip-inner';
  const front = card(face);
  front.classList.add('flip-front');
  const back = card('back');
  back.classList.add('flip-back');
  inner.append(back, front);
  box.append(inner);
  return box;
}

// ---------- textures ----------

/** A tileable noise texture for the tavern backdrop. */
export function noiseTile(seed = 1): string {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d')!;
  const r = seeded(seed);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const v = r();
      if (v < 0.08) {
        ctx.fillStyle = v < 0.03 ? 'rgba(0,0,0,0.35)' : 'rgba(255,220,180,0.04)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  return cv.toDataURL();
}

/** Dithered green baize for the table. */
export function feltTile(): string {
  const S = 32;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const r = seeded(11);
  ctx.fillStyle = '#17271d';
  ctx.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const v = r();
      if (v < 0.12) {
        ctx.fillStyle = v < 0.05 ? '#122019' : '#1c3023';
        ctx.fillRect(x, y, 1, 1);
      }
      // faint woven diagonal
      if ((x + y * 3) % 11 === 0 && r() < 0.5) {
        ctx.fillStyle = '#1a2c21';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  return cv.toDataURL();
}

/** 9-slice wooden rim (for border-image), 24x24 with 8px slices; the centre is transparent. */
export function woodRim(): string {
  const S = 24;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const r = seeded(5);
  /** Pixel-rounded rectangle test: corners cut in a staircase. */
  const inside = (x: number, y: number, inset: number) => {
    const cx = Math.min(x - inset, S - 1 - inset - x);
    const cy = Math.min(y - inset, S - 1 - inset - y);
    if (cx < 0 || cy < 0) return false;
    return 3 - Math.min(cx, 3) + (3 - Math.min(cy, 3)) <= 3;
  };
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      if (!inside(x, y, 0) || inside(x, y, 6)) continue;
      let col = '#0b0a0d';
      if (inside(x, y, 1) && !inside(x, y, 5)) {
        const grain = Math.sin(y * 1.7 + x * 0.25) + r() * 0.8 > 0.9;
        col = grain ? '#4a2c1c' : '#3a2216';
        if (!inside(x, y - 1, 1)) col = '#8a5a34';
        else if (!inside(x, y - 2, 1)) col = '#5e3a22';
        else if (!inside(x, y + 1, 1)) col = '#24140c';
        else if (!inside(x - 1, y, 1)) col = '#5a3720';
        else if (!inside(x, y + 1, 5) || !inside(x, y - 1, 5) || !inside(x - 1, y, 5) || !inside(x + 1, y, 5)) col = '#2a180e';
      }
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  ctx.fillStyle = '#c9a84a';
  [[11, 2], [11, 21], [2, 11], [21, 11]].forEach(([x, y]) => ctx.fillRect(x!, y!, 2, 1));
  return cv.toDataURL();
}

// ---------- revolver cylinder (rendered per frame, so rotation stays pixel-crisp) ----------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Draws a revolver cylinder into a `size`x`size` canvas at `angle` radians.
 * Chambers below `fired` are empty; the hammer sits at the top.
 */
export function drawCylinder(cv: HTMLCanvasElement, angle: number, fired: number, flash = 0): void {
  const S = cv.width;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const c = (S - 1) / 2;
  const R = S * 0.44;
  const chR = R * 0.55;
  const holeR = R * 0.2;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const setPx = (i: number, r: number, g: number, b: number) => {
    img.data[i] = r;
    img.data[i + 1] = g;
    img.data[i + 2] = b;
    img.data[i + 3] = 255;
  };
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = x - c;
      const dy = y - c;
      const d = Math.hypot(dx, dy);
      if (d > R + 1) continue;
      if (d > R) {
        setPx(i, 11, 10, 13);
        continue;
      }
      // rotate into cylinder space
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      const a = Math.atan2(ry, rx);
      // flutes: notches on the rim between chambers
      const seg = ((a + Math.PI / 2) / (Math.PI / 3) + 6.5) % 1;
      if (d > R * 0.86 && Math.abs(seg - 0.5) < 0.12) {
        setPx(i, 11, 10, 13);
        continue;
      }
      // light from upper left, in screen space
      const nx = dx / R;
      const ny = dy / R;
      let l = 0.55 - nx * 0.3 - ny * 0.35 + (d > R * 0.8 ? 0.12 : 0);
      let base: [number, number, number] = [120, 116, 128];
      // chambers
      let inHole = false;
      for (let k = 0; k < 6; k++) {
        const ca = (k / 6) * Math.PI * 2 - Math.PI / 2;
        const hx = Math.cos(ca) * chR;
        const hy = Math.sin(ca) * chR;
        const hd = Math.hypot(rx - hx, ry - hy);
        if (hd <= holeR + 1.2) {
          inHole = true;
          if (hd > holeR) {
            base = [20, 18, 24];
            l = 1;
          } else if (k < fired) {
            base = [10, 9, 12];
            l = 1;
          } else {
            // brass cartridge with a primer
            base = hd < holeR * 0.38 ? [138, 111, 40] : [201, 168, 74];
            l = 0.75 - (rx - hx) / holeR * 0.2 - (ry - hy) / holeR * 0.25;
          }
          break;
        }
      }
      if (!inHole && d < R * 0.14) {
        base = [20, 18, 24];
        l = 1;
      }
      // ordered dither between 4 light levels
      const t = BAYER[(y % 4) * 4 + (x % 4)]! / 16;
      const q = Math.floor(l * 4 + t) / 4;
      const f = 0.55 + q * 0.7 + flash;
      setPx(i, Math.min(255, base[0] * f), Math.min(255, base[1] * f), Math.min(255, base[2] * f));
    }
  ctx.putImageData(img, 0, 0);
  // hammer marker at the top
  ctx.fillStyle = '#d1242f';
  ctx.fillRect(Math.round(c) - 1, 0, 3, 2);
  ctx.fillRect(Math.round(c), 2, 1, 1);
}

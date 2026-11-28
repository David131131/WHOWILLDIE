import type { CardFace } from '../engine';

/** Palette for every sprite. One char = one pixel; '.' is transparent. */
const PAL: Record<string, string> = {
  k: '#0b0a0d', // outline
  K: '#1d1a22', // deep shadow
  g: '#6f6a73', // fur grey
  G: '#4a4550', // fur shade
  p: '#b5737a', // pink
  r: '#d1242f', // blood red eyes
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
  e: '#d9b23a', // cat eyes
  n: '#34303d', // cat fur
  c: '#d8c9a3', // card face
  C: '#a8987a', // card face shade
};

function drawGrid(rows: string[], scale = 1): HTMLCanvasElement {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const cv = document.createElement('canvas');
  cv.width = w * scale;
  cv.height = h * scale;
  const ctx = cv.getContext('2d')!;
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const col = PAL[ch];
      if (!col) return;
      ctx.fillStyle = col;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    });
  });
  return cv;
}

import type { CharacterId } from '../characters';

export type PortraitKind = CharacterId;

const PORTRAITS: Record<PortraitKind, string[]> = {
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

export function portrait(kind: PortraitKind): HTMLCanvasElement {
  return drawGrid(PORTRAITS[kind]);
}

/** 5x7 glyphs for the card centre. */
const GLYPHS: Record<string, string[]> = {
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  A: ['..#..', '.#.#.', '#...#', '#...#', '#####', '#...#', '#...#'],
  JOKER: ['.###.', '#####', '#.#.#', '#####', '.###.', '.#.#.', '.....'], // skull
};

const CARD_W = 20;
const CARD_H = 28;

export function card(face: CardFace | 'back'): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = CARD_W;
  cv.height = CARD_H;
  const ctx = cv.getContext('2d')!;
  const px = (x: number, y: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, 1, 1);
  };
  // rounded outline
  ctx.fillStyle = PAL.k!;
  ctx.fillRect(1, 0, CARD_W - 2, CARD_H);
  ctx.fillRect(0, 1, CARD_W, CARD_H - 2);

  if (face === 'back') {
    ctx.fillStyle = '#3a0d12';
    ctx.fillRect(1, 1, CARD_W - 2, CARD_H - 2);
    for (let y = 3; y < CARD_H - 3; y++)
      for (let x = 3; x < CARD_W - 3; x++) if ((x + y) % 4 === 0 || (x - y + 40) % 4 === 0) px(x, y, '#5c1720');
    ctx.strokeStyle = PAL.Y!;
    ctx.lineWidth = 1;
    ctx.strokeRect(2.5, 2.5, CARD_W - 5, CARD_H - 5);
    return cv;
  }

  ctx.fillStyle = PAL.c!;
  ctx.fillRect(1, 1, CARD_W - 2, CARD_H - 2);
  ctx.fillStyle = PAL.C!;
  ctx.fillRect(1, CARD_H - 3, CARD_W - 2, 2);
  ctx.fillRect(CARD_W - 3, 1, 2, CARD_H - 2);
  // stains
  [[4, 20], [5, 21], [14, 5]].forEach(([x, y]) => px(x!, y!, PAL.W!));

  const ink = face === 'JOKER' ? PAL.R! : PAL.k!;
  const g = GLYPHS[face]!;
  const ox = Math.floor((CARD_W - 5) / 2);
  const oy = Math.floor((CARD_H - 7) / 2);
  g.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && px(ox + x, oy + y, ink)));
  if (face === 'JOKER') {
    px(ox + 1, oy + 2, PAL.c!);
    px(ox + 3, oy + 2, PAL.c!);
  }
  // corner pips
  px(3, 3, ink);
  px(4, 3, ink);
  px(3, 4, ink);
  px(CARD_W - 5, CARD_H - 5, ink);
  px(CARD_W - 6, CARD_H - 5, ink);
  px(CARD_W - 5, CARD_H - 6, ink);
  return cv;
}

/** A tileable noise texture for the tavern backdrop. */
export function noiseTile(seed = 1): string {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d')!;
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const v = r();
      if (v < 0.08) {
        ctx.fillStyle = v < 0.03 ? 'rgba(0,0,0,0.35)' : 'rgba(255,220,180,0.04)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  // wood plank seams
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < 64; y += 16) ctx.fillRect(0, y, 64, 1);
  return cv.toDataURL();
}

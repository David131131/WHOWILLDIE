/** A 32x32 pixel revolver cylinder; `fired` chambers are drawn empty and dark. */
export function cylinder(fired: number): HTMLCanvasElement {
  const S = 32;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const disc = (cx: number, cy: number, r: number, col: string) => {
    ctx.fillStyle = col;
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) ctx.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
  };
  disc(16, 16, 14, '#0b0a0d');
  disc(16, 16, 13, '#5d5a63');
  disc(15, 15, 11, '#77737d');
  disc(16, 16, 3, '#0b0a0d');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const cx = 16 + Math.cos(a) * 8;
    const cy = 16 + Math.sin(a) * 8;
    disc(cx, cy, 3, '#0b0a0d');
    disc(cx, cy, 2, i < fired ? '#141217' : '#2b2620');
  }
  return cv;
}

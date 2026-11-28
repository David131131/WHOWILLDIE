/**
 * The title: the game's pixel font rasterised at its native 12px, thresholded to hard pixels,
 * then painted blood-red with an outline, a drop shadow and drips that slowly run down.
 * Like a failing neon sign, it flickers now and then.
 */
export const FONT = '"WWD Pixel", monospace';

interface Drip {
  x: number;
  y0: number;
  len: number;
  max: number;
  speed: number;
  drop: number;
}

export function logo(text = 'WHOWILLDIE?'): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.className = 'logo-canvas';
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', text);
  let mask: Uint8Array | null = null;
  let W = 0;
  let H = 0;
  const drips: Drip[] = [];

  const build = () => {
    const off = document.createElement('canvas');
    const octx = off.getContext('2d')!;
    octx.font = `12px ${FONT}`;
    const tw = Math.ceil(octx.measureText(text).width);
    W = tw + 6;
    H = 26;
    off.width = W;
    off.height = H;
    octx.font = `12px ${FONT}`;
    octx.textBaseline = 'top';
    octx.fillStyle = '#fff';
    octx.fillText(text, 2, 2);
    const d = octx.getImageData(0, 0, W, H).data;
    mask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) mask[i] = d[i * 4 + 3]! > 110 ? 1 : 0;
    cv.width = W;
    cv.height = H;
    // drips hang from the bottom edge of letters
    drips.length = 0;
    const bottoms: { x: number; y: number }[] = [];
    for (let x = 0; x < W; x++)
      for (let y = H - 2; y >= 0; y--)
        if (mask[y * W + x]) {
          if (!mask[(y + 1) * W + x]) bottoms.push({ x, y: y + 1 });
          break;
        }
    for (let i = 0; i < 9 && bottoms.length; i++) {
      const b = bottoms.splice(Math.floor(Math.random() * bottoms.length), 1)[0]!;
      drips.push({ x: b.x, y0: b.y, len: Math.random() * 2, max: 2 + Math.random() * 7, speed: 0.4 + Math.random() * 1.2, drop: -1 });
    }
  };

  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : mask![y * W + x]!);
  let flicker = 0;
  let nextFlicker = performance.now() + 2000;
  let last = performance.now();

  const draw = (now: number) => {
    if (!cv.isConnected && mask) return;
    requestAnimationFrame(draw);
    if (!mask) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (now > nextFlicker) {
      flicker = 1;
      nextFlicker = now + 1500 + Math.random() * 5000;
    }
    flicker = Math.max(0, flicker - dt * 6);
    const dim = flicker > 0.5 ? 0.45 : flicker > 0.2 ? 0.8 : 1;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    const put = (x: number, y: number, r: number, g: number, b: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = (y * W + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    };
    // shadow
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x - 2, y - 2) && !at(x, y)) put(x, y, 0, 0, 0);
    // outline
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (!at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) put(x, y, 12, 8, 10);
    // drips
    for (const dr of drips) {
      dr.len = Math.min(dr.max, dr.len + dr.speed * dt * 0.6);
      for (let k = 0; k < Math.floor(dr.len); k++) put(dr.x, dr.y0 + k, 140 * dim, 20 * dim, 28 * dim);
      put(dr.x, dr.y0 + Math.floor(dr.len), 90, 10, 16);
      if (dr.len >= dr.max) {
        if (dr.drop < 0) dr.drop = dr.y0 + dr.len;
        dr.drop += dt * 22;
        if (dr.drop < H) put(dr.x, Math.floor(dr.drop), 160, 24, 30);
        else {
          dr.drop = -1;
          dr.len = 0;
          dr.max = 2 + Math.random() * 7;
        }
      }
    }
    // fill: bright at the top of each glyph, darker toward the bottom
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!at(x, y)) continue;
        const top = !at(x, y - 1);
        const f = (top ? 1.25 : 1) * (1 - (y / H) * 0.6) * dim;
        put(x, y, Math.min(255, 235 * f), Math.min(255, 45 * f + (top ? 40 : 0)), Math.min(255, 52 * f + (top ? 30 : 0)));
      }
    ctx.putImageData(img, 0, 0);
  };

  const fontReady = document.fonts?.load ? document.fonts.load(`12px ${FONT}`, text) : Promise.resolve();
  void fontReady.catch(() => undefined).then(() => {
    build();
    requestAnimationFrame(draw);
  });
  return cv;
}

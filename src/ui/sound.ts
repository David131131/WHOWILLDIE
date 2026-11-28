/** Tiny synthesized sound effects: no audio files needed. */
let ctx: AudioContext | null = null;
let muted = false;

export function unlockAudio(): void {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}

export function toggleMute(): boolean {
  muted = !muted;
  return muted;
}

function noise(duration: number, gain: number, cutoff: number): void {
  if (!ctx || muted) return;
  const len = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start();
}

function tone(freq: number, duration: number, gain: number, type: OscillatorType = 'square'): void {
  if (!ctx || muted) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
  osc.connect(g).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

export const sfx = {
  card: () => noise(0.06, 0.25, 3000),
  select: () => tone(660, 0.05, 0.05),
  liar: () => {
    tone(196, 0.25, 0.08, 'sawtooth');
    setTimeout(() => tone(147, 0.35, 0.08, 'sawtooth'), 120);
  },
  spin: () => {
    for (let i = 0; i < 6; i++) setTimeout(() => noise(0.03, 0.2, 5000), i * 70);
  },
  click: () => {
    noise(0.04, 0.5, 6000);
    tone(1200, 0.03, 0.05);
  },
  bang: () => {
    noise(0.9, 1.2, 900);
    noise(0.15, 0.8, 8000);
  },
  win: () => [392, 494, 587, 784].forEach((f, i) => setTimeout(() => tone(f, 0.25, 0.06), i * 150)),
};

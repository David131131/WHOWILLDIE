/**
 * Everything you hear is synthesized with Web Audio: no audio files.
 * Buses: sfx and music go through a shared reverb and a compressor; ambience (fire, rain,
 * a low room drone) runs underneath and ducks during the revolver.
 */
let ctx: AudioContext | null = null;
let master: GainNode;
let sfxBus: GainNode;
let musicBus: GainNode;
let ambBus: GainNode;
let reverbSend: GainNode;
let noiseBuf: AudioBuffer;

function load(key: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? def : v === '1';
  } catch {
    return def;
  }
}
function save(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? '1' : '0');
  } catch {
    /* private mode */
  }
}

let soundOn = load('wwd-sound', true);
let musicOn = load('wwd-music', true);

function impulse(c: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function unlockAudio(): void {
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    const c = ctx;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master = c.createGain();
    master.gain.value = soundOn ? 0.9 : 0;
    master.connect(comp).connect(c.destination);
    const verb = c.createConvolver();
    verb.buffer = impulse(c, 2.2, 3);
    reverbSend = c.createGain();
    reverbSend.gain.value = 0.35;
    reverbSend.connect(verb).connect(master);
    sfxBus = c.createGain();
    sfxBus.connect(master);
    sfxBus.connect(reverbSend);
    musicBus = c.createGain();
    musicBus.gain.value = musicOn ? 0.5 : 0;
    musicBus.connect(master);
    musicBus.connect(reverbSend);
    ambBus = c.createGain();
    ambBus.gain.value = 0.6;
    ambBus.connect(master);
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startAmbience();
    startMusic();
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

export function isSoundOn(): boolean {
  return soundOn;
}
export function isMusicOn(): boolean {
  return musicOn;
}
export function toggleSound(): boolean {
  soundOn = !soundOn;
  save('wwd-sound', soundOn);
  if (ctx) master.gain.setTargetAtTime(soundOn ? 0.9 : 0, ctx.currentTime, 0.05);
  return soundOn;
}
export function toggleMusic(): boolean {
  musicOn = !musicOn;
  save('wwd-music', musicOn);
  if (ctx) musicBus.gain.setTargetAtTime(musicOn ? 0.5 : 0, ctx.currentTime, 0.3);
  return musicOn;
}
/** @deprecated kept for older callers: toggles all sound, returns true when muted. */
export function toggleMute(): boolean {
  return !toggleSound();
}

// ---------- building blocks ----------

interface NoiseOpts {
  dur: number;
  gain: number;
  type?: BiquadFilterType;
  freq?: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
  at?: number;
  bus?: AudioNode;
  pan?: number;
}

function noise(o: NoiseOpts): void {
  if (!ctx) return;
  const t = ctx.currentTime + (o.at ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? 'lowpass';
  f.frequency.setValueAtTime(o.freq ?? 3000, t);
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + o.dur);
  f.Q.value = o.q ?? 0.7;
  const g = ctx.createGain();
  const a = o.attack ?? 0.002;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  let node: AudioNode = src.connect(f).connect(g);
  if (o.pan) {
    const p = ctx.createStereoPanner();
    p.pan.value = o.pan;
    node = node.connect(p);
  }
  node.connect(o.bus ?? sfxBus);
  src.start(t, Math.random() * 1.5);
  src.stop(t + o.dur + 0.05);
}

interface ToneOpts {
  freq: number;
  dur: number;
  gain: number;
  type?: OscillatorType;
  freqEnd?: number;
  attack?: number;
  at?: number;
  bus?: AudioNode;
  detune?: number;
  lowpass?: number;
}

function tone(o: ToneOpts): void {
  if (!ctx) return;
  const t = ctx.currentTime + (o.at ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + o.dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = ctx.createGain();
  const a = o.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  let node: AudioNode = osc;
  if (o.lowpass) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lowpass;
    node = node.connect(f);
  }
  node.connect(g).connect(o.bus ?? sfxBus);
  osc.start(t);
  osc.stop(t + o.dur + 0.05);
}

/** A soft low "thump" (body of a hit, heartbeat, table knock). */
function thump(freq: number, gain: number, at = 0, dur = 0.25): void {
  tone({ freq, freqEnd: freq * 0.45, dur, gain, at, attack: 0.003 });
}

// ---------- ambience: fire, rain on the window, room tone ----------

function startAmbience(): void {
  if (!ctx) return;
  const c = ctx;
  // rain / wind bed
  const rain = c.createBufferSource();
  rain.buffer = noiseBuf;
  rain.loop = true;
  const rf = c.createBiquadFilter();
  rf.type = 'bandpass';
  rf.frequency.value = 1400;
  rf.Q.value = 0.4;
  const rg = c.createGain();
  rg.gain.value = 0.035;
  rain.connect(rf).connect(rg).connect(ambBus);
  rain.start();
  // low room drone
  for (const [f, v] of [[55, 0.05], [82.4, 0.025], [55.4, 0.04]] as const) {
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.value = v;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07 + Math.random() * 0.05;
    const lg = c.createGain();
    lg.gain.value = v * 0.6;
    lfo.connect(lg).connect(g.gain);
    o.connect(g).connect(ambBus);
    o.start();
    lfo.start();
  }
  // fire crackles
  const crackle = () => {
    if (!ctx) return;
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++)
      noise({ dur: 0.015 + Math.random() * 0.03, gain: 0.04 + Math.random() * 0.08, type: 'highpass', freq: 1500 + Math.random() * 3000, at: i * 0.03, bus: ambBus, pan: -0.6 });
    setTimeout(crackle, 120 + Math.random() * 900);
  };
  crackle();
}

/** Duck the room (and music) while the revolver is out. 0 = silent, 1 = normal. */
export function setTension(level: number): void {
  if (!ctx) return;
  ambBus.gain.setTargetAtTime(0.6 * level, ctx.currentTime, 0.25);
  if (musicOn) musicBus.gain.setTargetAtTime(0.5 * level, ctx.currentTime, 0.4);
}

// ---------- music: a slow, sparse minor-key loop ----------

const CHORDS = [
  [146.83, 174.61, 220.0], // Dm
  [116.54, 146.83, 174.61], // Bb
  [98.0, 116.54, 146.83], // Gm
  [110.0, 138.59, 164.81], // A
];

function startMusic(): void {
  if (!ctx) return;
  let bar = 0;
  const beat = 60 / 64;
  let next = ctx.currentTime + 0.5;
  const schedule = () => {
    if (!ctx) return;
    while (next < ctx.currentTime + 1.5) {
      const chord = CHORDS[bar % 4]!;
      const at = next - ctx.currentTime;
      // bass note on the 1
      tone({ freq: chord[0]! / 2, dur: beat * 3.5, gain: 0.08, type: 'triangle', at, bus: musicBus, lowpass: 400 });
      // plucked arpeggio, sparse and a little random
      for (let i = 0; i < 4; i++) {
        if (Math.random() < 0.35) continue;
        const f = chord[Math.floor(Math.random() * 3)]! * (Math.random() < 0.3 ? 2 : 1) * 2;
        tone({ freq: f, dur: 0.9, gain: 0.035, type: 'triangle', at: at + i * beat + (Math.random() - 0.5) * 0.03, bus: musicBus, lowpass: 2200 });
      }
      next += beat * 4;
      bar++;
    }
    setTimeout(schedule, 400);
  };
  schedule();
}

// ---------- heartbeat ----------

let heartTimer: ReturnType<typeof setTimeout> | null = null;
let heartRate = 70;

export function heartbeat(bpm: number): void {
  heartRate = bpm;
  if (heartTimer || !ctx) return;
  const beat = () => {
    thump(62, 0.5, 0, 0.18);
    thump(55, 0.35, 0.16, 0.2);
    heartTimer = setTimeout(beat, 60000 / heartRate);
  };
  beat();
}
export function stopHeartbeat(): void {
  if (heartTimer) clearTimeout(heartTimer);
  heartTimer = null;
}

// ---------- effects ----------

export const sfx = {
  /** Card slides across felt. */
  card: () => noise({ dur: 0.12, gain: 0.22, type: 'bandpass', freq: 2600, freqEnd: 900, q: 1.2, attack: 0.01 }),
  /** Card snapped down onto the table. */
  land: () => {
    noise({ dur: 0.05, gain: 0.3, type: 'lowpass', freq: 2200 });
    thump(140, 0.12, 0, 0.08);
  },
  /** One card flicked off the deck. */
  deal: () => noise({ dur: 0.06, gain: 0.16, type: 'highpass', freq: 2500, freqEnd: 5000, attack: 0.005 }),
  shuffle: () => {
    for (let i = 0; i < 14; i++) noise({ dur: 0.04, gain: 0.08 + Math.random() * 0.06, type: 'bandpass', freq: 3000 + Math.random() * 2000, at: i * 0.028 });
  },
  select: () => {
    tone({ freq: 880, dur: 0.06, gain: 0.04, type: 'square', lowpass: 2500 });
    noise({ dur: 0.03, gain: 0.08, type: 'highpass', freq: 3000 });
  },
  deselect: () => tone({ freq: 620, dur: 0.05, gain: 0.03, type: 'square', lowpass: 2000 }),
  hover: () => noise({ dur: 0.02, gain: 0.025, type: 'highpass', freq: 4000 }),
  ui: () => {
    tone({ freq: 330, dur: 0.07, gain: 0.05, type: 'square', lowpass: 1200 });
    noise({ dur: 0.03, gain: 0.06, type: 'lowpass', freq: 1500 });
  },
  /** Your turn: a quiet, low bell. */
  turn: () => {
    tone({ freq: 523.25, dur: 1.2, gain: 0.05, type: 'sine' });
    tone({ freq: 1046.5, dur: 0.8, gain: 0.015, type: 'sine', at: 0.01 });
  },
  /** New round: distant church bell + shuffle. */
  round: () => {
    for (const [f, g] of [[196, 0.08], [392.5, 0.04], [588, 0.02], [930, 0.012]] as const) tone({ freq: f, dur: 2.4, gain: g, type: 'sine' });
  },
  /** "Liar!" — a fist slammed on the table and a dissonant stab. */
  liar: () => {
    thump(90, 0.9, 0, 0.35);
    noise({ dur: 0.25, gain: 0.5, type: 'lowpass', freq: 900 });
    for (const f of [146.8, 155.6, 207.7]) tone({ freq: f, dur: 0.9, gain: 0.05, type: 'sawtooth', lowpass: 1400, at: 0.02 });
  },
  /** A tense rising whine under the reveal. */
  riser: (dur = 1.6) => {
    tone({ freq: 180, freqEnd: 520, dur, gain: 0.03, type: 'sawtooth', lowpass: 900, attack: dur * 0.8 });
    noise({ dur, gain: 0.05, type: 'bandpass', freq: 400, freqEnd: 3000, q: 3, attack: dur * 0.8 });
  },
  flip: () => {
    noise({ dur: 0.08, gain: 0.18, type: 'bandpass', freq: 1800, freqEnd: 4000, q: 1.5, attack: 0.02 });
    noise({ dur: 0.03, gain: 0.2, type: 'highpass', freq: 3000, at: 0.07 });
  },
  /** A revealed lie: low dissonant hit. */
  bad: () => {
    thump(110, 0.5, 0, 0.3);
    tone({ freq: 233, dur: 0.6, gain: 0.06, type: 'sawtooth', lowpass: 800 });
    tone({ freq: 247, dur: 0.6, gain: 0.06, type: 'sawtooth', lowpass: 800 });
  },
  /** An honest card: a small bright chime. */
  good: () => {
    tone({ freq: 1318.5, dur: 0.5, gain: 0.04 });
    tone({ freq: 1975.5, dur: 0.35, gain: 0.02, at: 0.04 });
  },
  /** The verdict lands. */
  stamp: () => {
    thump(70, 0.9, 0, 0.4);
    noise({ dur: 0.18, gain: 0.4, type: 'lowpass', freq: 600 });
  },
  /** One chamber clicking past the hammer while the cylinder spins. */
  tick: (pitch = 1) => {
    noise({ dur: 0.025, gain: 0.22, type: 'highpass', freq: 3500 * pitch });
    tone({ freq: 2400 * pitch, dur: 0.02, gain: 0.03, type: 'square' });
  },
  spin: () => {
    for (let i = 0; i < 6; i++) sfx.tick(1 + i * 0.02);
  },
  /** Hammer pulled back. */
  cock: () => {
    noise({ dur: 0.03, gain: 0.35, type: 'highpass', freq: 2500 });
    noise({ dur: 0.04, gain: 0.4, type: 'bandpass', freq: 1800, q: 2, at: 0.11 });
    tone({ freq: 900, dur: 0.03, gain: 0.04, type: 'square', at: 0.11 });
  },
  /** Empty chamber. */
  click: () => {
    noise({ dur: 0.04, gain: 0.6, type: 'highpass', freq: 2200 });
    tone({ freq: 1250, dur: 0.04, gain: 0.06, type: 'square' });
    thump(180, 0.15, 0, 0.06);
  },
  /** The shot: crack, boom, room reverb and a ringing in your ears. */
  bang: () => {
    noise({ dur: 0.08, gain: 1.4, type: 'highpass', freq: 1500 });
    noise({ dur: 1.6, gain: 1.2, type: 'lowpass', freq: 2400, freqEnd: 120 });
    tone({ freq: 90, freqEnd: 28, dur: 0.9, gain: 1.0 });
    tone({ freq: 4100, dur: 3.2, gain: 0.018, type: 'sine', attack: 0.4, at: 0.2 });
  },
  /** Low cluster after a death. */
  sting: () => {
    for (const f of [73.4, 77.8, 110, 116.5]) tone({ freq: f, dur: 3, gain: 0.07, type: 'sawtooth', lowpass: 500, attack: 0.05 });
  },
  /** Survived: a shaky exhale. */
  exhale: () => noise({ dur: 0.9, gain: 0.08, type: 'bandpass', freq: 900, freqEnd: 500, q: 0.8, attack: 0.15 }),
  win: () => {
    const notes = [293.7, 349.2, 440, 587.3, 440, 587.3, 740];
    notes.forEach((f, i) => tone({ freq: f, dur: i === notes.length - 1 ? 1.8 : 0.35, gain: 0.07, type: 'triangle', at: i * 0.16 }));
    tone({ freq: 146.8, dur: 2.4, gain: 0.08, type: 'triangle', at: 0.9 });
  },
  lose: () => {
    [220, 207.7, 196, 146.8].forEach((f, i) => tone({ freq: f, dur: i === 3 ? 2.2 : 0.5, gain: 0.07, type: 'triangle', at: i * 0.35, lowpass: 1200 }));
  },
  /** Distant thunder after the lightning. */
  thunder: () => {
    if (!ctx) return;
    noise({ dur: 3.5, gain: 0.35, type: 'lowpass', freq: 260, freqEnd: 50, attack: 0.25, bus: ambBus });
    noise({ dur: 1.2, gain: 0.15, type: 'lowpass', freq: 500, freqEnd: 90, attack: 0.05, at: 0.3, bus: ambBus });
  },
  /** Someone joined the room. */
  join: () => {
    tone({ freq: 659, dur: 0.15, gain: 0.05, type: 'triangle' });
    tone({ freq: 988, dur: 0.25, gain: 0.05, type: 'triangle', at: 0.09 });
  },
};

import type { Vector3 } from "three";
import { clamp, lerp, rand, TAU } from "./math";

/*
 * Every sound is synthesised at load: no samples, no downloads. Impacts and mechanisms are modal
 * (a handful of ringing partials struck by noise), gunshots are layered crack, body, thump and tail.
 */
type Filter = (x: number) => number;

function biquad(kind: "lp" | "hp" | "bp", f: number, q: number, sr: number): Filter {
  const w = (TAU * Math.min(f, sr * 0.45)) / sr;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  if (kind === "lp") {
    b1 = 1 - c;
    b0 = b2 = b1 / 2;
  } else if (kind === "hp") {
    b1 = -(1 + c);
    b0 = b2 = -b1 / 2;
  } else {
    b0 = al;
    b2 = -al;
  }
  const a0 = 1 + al;
  const a1 = -2 * c;
  const a2 = 1 - al;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** rate everything is rendered at; browsers resample if their output differs */
const SR = 48000;

const white = () => Math.random() * 2 - 1;
/** Exponential decay starting at t0. */
const ex = (t: number, t0: number, tau: number) => (t < t0 ? 0 : Math.exp(-(t - t0) / tau));

type Mode = [freq: number, decay: number, amp: number];
const ring = (t: number, t0: number, modes: Mode[]) => {
  if (t < t0) return 0;
  const u = t - t0;
  let s = 0;
  for (const [f, d, a] of modes) s += Math.sin(TAU * f * u) * Math.exp(-u / d) * a;
  return s * Math.min(1, u * 4000);
};

export type Sound =
  | "rifle"
  | "pistol"
  | "eagle"
  | "enemy"
  | "enemyShotgun"
  | "enemyLong"
  | "dry"
  | "magOut"
  | "magIn"
  | "bolt"
  | "slide"
  | "cloth"
  | "aimIn"
  | "stepStone"
  | "stepMetal"
  | "stepWood"
  | "land"
  | "hitMetal"
  | "hitStone"
  | "hitWood"
  | "hitBody"
  | "ricochet"
  | "whizz"
  | "case"
  | "tick"
  | "head"
  | "kill"
  | "boom"
  | "pin"
  | "bounce"
  | "swing"
  | "hurt"
  | "heart"
  | "nvgOn"
  | "nvgOff"
  | "radio"
  | "pickup"
  | "hover"
  | "click"
  | "deploy"
  | "clear"
  | "fail"
  | "horn"
  | "thunder"
  | "jet"
  | "bodyFall";

interface PlayOptions {
  gain?: number;
  rate?: number;
  /** metres; leave out for sounds in the player's own hands */
  at?: { x: number; y: number; z: number };
  /** 0 clear, 1 fully behind something */
  muffled?: number;
  echo?: number;
  delay?: number;
  bus?: "world" | "ui";
}

type Bed = "wind" | "sea" | "rain" | "hum";

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private tone!: BiquadFilterNode;
  private world!: GainNode;
  private ui!: GainNode;
  private echo!: GainNode;
  private musicGain!: GainNode;
  private bank = new Map<Sound, AudioBuffer[]>();
  private loops: Partial<Record<Bed, AudioBuffer>> = {};
  private beds: Partial<Record<Bed, GainNode>> = {};
  private ear = { x: 0, y: 0, z: 0 };
  private volume = 0.8;
  private music = 0.5;
  private deaf = 0;
  private faint = 0;
  private score: Score | null = null;
  private live = 0;

  /** Must run inside a click, tap or key press. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.frequency.value = 20000;
    this.tone.Q.value = 0.3;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.16;
    this.world = ctx.createGain();
    this.ui = ctx.createGain();
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.music * 0.55;
    this.world.connect(this.tone);
    this.tone.connect(comp);
    this.ui.connect(comp);
    this.musicGain.connect(comp);
    comp.connect(this.master);
    this.master.connect(ctx.destination);
    const verb = ctx.createConvolver();
    verb.buffer = this.yard(ctx);
    this.echo = ctx.createGain();
    this.echo.gain.value = 0.9;
    this.echo.connect(verb);
    verb.connect(this.world);
    for (const k of Object.keys(this.loops) as Bed[]) {
      const s = ctx.createBufferSource();
      s.buffer = this.loops[k]!;
      s.loop = true;
      const g = ctx.createGain();
      g.gain.value = this.levels[k];
      s.connect(g).connect(this.world);
      s.start();
      this.beds[k] = g;
    }
    this.score = new Score(ctx, this.musicGain);
    if (ctx.state === "suspended") void ctx.resume();
  }

  /** Echo of an open yard walled in by steel boxes. */
  private yard(ctx: BaseAudioContext) {
    const sr = ctx.sampleRate;
    const n = Math.floor(sr * 1.9);
    const b = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      const lp = biquad("lp", 2600, 0.6, sr);
      const hp = biquad("hp", 170, 0.6, sr);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        d[i] = hp(lp(white())) * (Math.exp(-t / 0.3) * 0.5 + Math.exp(-t / 0.7) * 0.12) * Math.min(1, t * 60);
      }
      for (const [t, a] of [
        [0.043, 0.5],
        [0.071, 0.42],
        [0.118, 0.36],
        [0.167, 0.26],
        [0.241, 0.18],
      ]) {
        const o = Math.floor((t + c * 0.007) * sr);
        const bp = biquad("bp", 900 + c * 160, 0.6, sr);
        for (let i = 0; i < 700; i++) d[o + i] += bp(white()) * a * Math.exp(-i / 150) * 1.8;
      }
    }
    return b;
  }

  private make(sec: number, f: (t: number, sr: number) => number, peak = 0.9) {
    const sr = SR;
    const n = Math.floor(sec * sr);
    const b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: sr });
    const d = b.getChannelData(0);
    let m = 1e-6;
    for (let i = 0; i < n; i++) {
      d[i] = f(i / sr, sr);
      m = Math.max(m, Math.abs(d[i]));
    }
    const fade = Math.min(n, Math.floor(sr * 0.012));
    for (let i = 0; i < n; i++) d[i] *= (peak / m) * (i > n - fade ? (n - i) / fade : 1);
    return b;
  }

  private shot(o: { crack: number; body: number; f0: number; f1: number; drop: number; tail: number; mech: number; bright: number; drive: number; sec: number }) {
    const sr = SR;
    const bp = biquad("bp", 2600 * o.bright, 0.7, sr);
    const bp2 = biquad("bp", 1150 * o.bright, 0.8, sr);
    const hp = biquad("hp", 4800, 0.7, sr);
    const lp = biquad("lp", 780, 0.8, sr);
    const lpt = biquad("lp", 1500 * o.bright, 0.5, sr);
    const out = biquad("hp", 34, 0.7, sr);
    const j = rand(0.95, 1.05);
    let ph = 0;
    return this.make(o.sec, (t) => {
      const n = white();
      ph += (TAU * lerp(o.f1, o.f0, Math.exp(-t / o.drop)) * j) / sr;
      const crack = hp(n) * ex(t, 0, 0.0035) * 2.2 + bp(n) * ex(t, 0, 0.014) * 4 * o.crack + bp2(n) * ex(t, 0.001, 0.034) * 3.2 * o.crack;
      const body = lp(n) * ex(t, 0.001, 0.06) * 3.6 * o.body;
      const thump = Math.sin(ph) * ex(t, 0.001, 0.085) * 1.5 * o.body * Math.min(1, t * 900);
      const tail = lpt(n) * (ex(t, 0.02, 0.19) * 0.42 + ex(t, 0.085, 0.07) * 0.35 + ex(t, 0.165, 0.12) * 0.2) * o.tail;
      const mech = ring(t, 0.046, [
        [2140 * j, 0.011, 0.5],
        [3420 * j, 0.008, 0.4],
        [5310, 0.006, 0.3],
      ]) * o.mech;
      return out(Math.tanh((crack + body + thump) * o.drive) + tail + mech * 0.5);
    });
  }

  /**
   * Renders every sound ahead of time, in short slices so the loading screen keeps moving.
   * Needs no permission: only playback has to wait for a click or key.
   */
  async prepare(tick: (done: number) => Promise<void>) {
    if (typeof AudioBuffer === "undefined") return;
    const jobs: (() => void)[] = [];
    this.compose(jobs);
    this.ambience(jobs);
    let t = performance.now();
    for (let i = 0; i < jobs.length; i++) {
      jobs[i]();
      if (performance.now() - t < 40) continue;
      await tick((i + 1) / jobs.length);
      t = performance.now();
    }
  }

  private compose(jobs: (() => void)[]) {
    const sr = SR;
    const set = (k: Sound, n: number, f: () => AudioBuffer) => {
      const list: AudioBuffer[] = [];
      this.bank.set(k, list);
      for (let i = 0; i < n; i++) jobs.push(() => list.push(f()));
    };
    set("rifle", 4, () => this.shot({ crack: 1, body: 1, f0: 190, f1: 46, drop: 0.022, tail: 0.8, mech: 0.7, bright: 1, drive: 1.5, sec: 0.62 }));
    set("pistol", 3, () => this.shot({ crack: 1.25, body: 0.72, f0: 250, f1: 72, drop: 0.016, tail: 0.6, mech: 0.9, bright: 1.25, drive: 1.35, sec: 0.5 }));
    // .50 AE: heavier than the pistol, deeper body, longer crack
    set("eagle", 3, () => this.shot({ crack: 1.5, body: 0.9, f0: 210, f1: 55, drop: 0.02, tail: 0.85, mech: 1.0, bright: 1.15, drive: 1.6, sec: 0.58 }));
    set("enemy", 4, () => this.shot({ crack: 0.8, body: 1.1, f0: 160, f1: 52, drop: 0.026, tail: 1.3, mech: 0.1, bright: 0.72, drive: 1.6, sec: 0.8 }));
    set("enemyShotgun", 2, () => this.shot({ crack: 0.7, body: 1.7, f0: 130, f1: 38, drop: 0.035, tail: 1.5, mech: 0.1, bright: 0.6, drive: 1.9, sec: 0.95 }));
    set("enemyLong", 2, () => this.shot({ crack: 1.5, body: 1.4, f0: 170, f1: 40, drop: 0.03, tail: 2, mech: 0, bright: 0.85, drive: 1.9, sec: 1.3 }));

    const clack = (sec: number, hits: [number, Mode[], number][], noise: number, f: number, peak: number) => {
      const bp = biquad("bp", f, 1.1, sr);
      return this.make(
        sec,
        (t) => {
          const n = bp(white());
          let s = 0;
          for (const [t0, m, a] of hits) s += (ring(t, t0, m) + n * ex(t, t0, 0.008) * 2.4 * noise) * a;
          return s;
        },
        peak,
      );
    };
    const steel: Mode[] = [
      [1850, 0.014, 0.6],
      [2960, 0.01, 0.5],
      [4410, 0.007, 0.35],
      [640, 0.012, 0.5],
    ];
    const heavy: Mode[] = [
      [420, 0.022, 0.9],
      [980, 0.014, 0.6],
      [2300, 0.01, 0.4],
      [3900, 0.006, 0.25],
    ];
    set("dry", 1, () => clack(0.1, [[0, steel, 1]], 0.5, 3200, 0.5));
    set("magOut", 1, () => {
      const c = biquad("bp", 1700, 0.8, sr);
      return this.make(0.32, (t) => ring(t, 0, steel) * 0.8 + c(white()) * ex(t, 0.02, 0.05) * 1.6 * Math.min(1, t * 30) + ring(t, 0.13, heavy) * 0.35, 0.6);
    });
    set("magIn", 1, () => clack(0.3, [[0, steel, 0.35], [0.055, heavy, 1.2], [0.07, steel, 0.5]], 0.9, 1500, 0.8));
    set("bolt", 1, () => clack(0.3, [[0, heavy, 1], [0.012, steel, 0.8], [0.058, heavy, 0.55]], 0.8, 2300, 0.85));
    set("slide", 1, () => clack(0.28, [[0, steel, 0.9], [0.045, heavy, 0.9], [0.06, steel, 0.6]], 0.8, 2700, 0.75));
    set("cloth", 3, () => {
      const bp = biquad("bp", 900, 0.6, sr);
      const k = rand(16, 28);
      return this.make(0.26, (t) => bp(white()) * Math.sin(Math.PI * Math.min(1, t / 0.24)) * (0.55 + 0.45 * Math.sin(t * k * 6)), 0.28);
    });
    set("aimIn", 1, () => {
      const bp = biquad("bp", 1300, 0.7, sr);
      return this.make(0.15, (t) => bp(white()) * Math.sin(Math.PI * Math.min(1, t / 0.13)) + ring(t, 0.07, steel) * 0.12, 0.22);
    });

    const step = (f: number, grit: number, modes: Mode[], amp: number) => () => {
      const lp = biquad("lp", f * rand(0.85, 1.15), 0.9, sr);
      const hp = biquad("bp", 3400, 0.7, sr);
      const g2 = rand(0.05, 0.085);
      return this.make(
        0.3,
        (t) => {
          const n = white();
          return lp(n) * (ex(t, 0, 0.022) * 2.4 + ex(t, g2, 0.03) * 1.5) + hp(n) * (ex(t, 0.004, 0.02) + ex(t, g2, 0.035)) * grit * (0.4 + Math.random()) + ring(t, 0, modes) + ring(t, g2, modes) * 0.6;
        },
        amp,
      );
    };
    set("stepStone", 5, step(520, 0.55, [[95, 0.03, 0.7]], 0.5));
    set("stepWood", 4, step(420, 0.25, [[128, 0.05, 1], [236, 0.035, 0.6], [410, 0.02, 0.3]], 0.55));
    set("stepMetal", 4, step(700, 0.3, [[174, 0.12, 0.7], [331, 0.09, 0.6], [612, 0.06, 0.4], [1130, 0.04, 0.25]], 0.55));
    set("land", 2, step(360, 0.4, [[70, 0.06, 1.6]], 0.8));

    set("hitMetal", 5, () => {
      const k = rand(0.8, 1.35);
      const hp = biquad("hp", 2600, 0.7, sr);
      const m: Mode[] = [
        [412 * k, 0.09, 0.7],
        [887 * k, 0.12, 0.8],
        [1493 * k, 0.09, 0.7],
        [2381 * k, 0.07, 0.5],
        [3677 * k, 0.045, 0.4],
        [5210 * k, 0.03, 0.3],
      ];
      return this.make(0.5, (t) => ring(t, 0, m) + hp(white()) * ex(t, 0, 0.004) * 3, 0.75);
    });
    set("hitStone", 4, () => {
      const bp = biquad("bp", rand(1500, 2600), 0.6, sr);
      const lp = biquad("lp", 500, 0.8, sr);
      return this.make(0.3, (t) => {
        const n = white();
        return bp(n) * ex(t, 0, 0.018) * 2.6 + lp(n) * ex(t, 0, 0.03) * 2 + bp(n) * ex(t, 0.03, 0.06) * (Math.random() > 0.86 ? 2.4 : 0.15);
      }, 0.65);
    });
    set("hitWood", 3, () => {
      const k = rand(0.85, 1.2);
      const bp = biquad("bp", 1300, 0.7, sr);
      return this.make(0.24, (t) => ring(t, 0, [[310 * k, 0.03, 1], [690 * k, 0.018, 0.7], [1240 * k, 0.01, 0.5]]) + bp(white()) * ex(t, 0, 0.012) * 2.2, 0.6);
    });
    set("hitBody", 4, () => {
      const lp = biquad("lp", rand(700, 1100), 1, sr);
      const bp = biquad("bp", 2100, 0.8, sr);
      return this.make(0.2, (t) => {
        const n = white();
        return lp(n) * ex(t, 0, 0.022) * 3 + bp(n) * ex(t, 0, 0.007) * 1.4 + Math.sin(TAU * 105 * t) * ex(t, 0, 0.03) * 0.9;
      }, 0.7);
    });
    set("ricochet", 4, () => {
      const f = rand(2100, 3600);
      const len = rand(0.35, 0.6);
      let ph = 0;
      return this.make(len, (t) => {
        ph += (TAU * f * (1 - (t / len) * 0.62) * (1 + 0.02 * Math.sin(t * 190))) / sr;
        return (Math.sin(ph) + 0.35 * Math.sin(ph * 2.01)) * ex(t, 0, len * 0.3) * Math.min(1, t * 200);
      }, 0.32);
    });
    set("whizz", 5, () => {
      const c = rand(0.055, 0.1);
      const lo = biquad("bp", 1500, 1.4, sr);
      const hi = biquad("bp", 4200, 1.6, sr);
      return this.make(0.24, (t) => {
        const n = white();
        const e = Math.exp(-(((t - c) / 0.026) ** 2));
        return (t < c ? hi(n) : lo(n)) * e * 2 + hi(n) * ex(t, c - 0.012, 0.004) * 4;
      }, 0.75);
    });
    set("case", 5, () => {
      const k = rand(0.85, 1.25);
      const m: Mode[] = [[4180 * k, 0.03, 0.8], [6320 * k, 0.022, 0.6], [8900 * k, 0.012, 0.35]];
      const g = rand(0.07, 0.12);
      return this.make(0.42, (t) => ring(t, 0, m) + ring(t, g, m) * 0.6 + ring(t, g * 1.7, m) * 0.35 + ring(t, g * 2.1, m) * 0.2, 0.3);
    });

    set("tick", 2, () => {
      const bp = biquad("bp", 3100, 2.2, sr);
      return this.make(0.07, (t) => bp(white()) * ex(t, 0, 0.006) * 3 + Math.sin(TAU * 1750 * t) * ex(t, 0, 0.012) * 0.8 + bp(white()) * ex(t, 0.022, 0.006) * 1.6, 0.6);
    });
    set("head", 1, () => this.make(0.3, (t) => ring(t, 0, [[2730, 0.06, 0.8], [4120, 0.05, 0.6], [6480, 0.03, 0.4], [1360, 0.03, 0.4]]) + white() * ex(t, 0, 0.003), 0.55));
    set("kill", 1, () => {
      const bp = biquad("bp", 2300, 1.6, sr);
      return this.make(0.22, (t) => bp(white()) * (ex(t, 0, 0.007) * 3 + ex(t, 0.055, 0.009) * 2.6) + Math.sin(TAU * 240 * t) * ex(t, 0.05, 0.035) * 0.9 + Math.sin(TAU * 1180 * t) * ex(t, 0.055, 0.02) * 0.5, 0.65);
    });
    set("boom", 2, () => {
      const lp = biquad("lp", 240, 0.7, sr);
      const lp2 = biquad("lp", 1100, 0.6, sr);
      const hp = biquad("bp", 2700, 0.7, sr);
      let ph = 0;
      let br = 0;
      return this.make(2.6, (t) => {
        const n = white();
        br = br * 0.985 + n * 0.12;
        ph += (TAU * lerp(26, 92, Math.exp(-t / 0.11))) / sr;
        const s = Math.sin(ph) * ex(t, 0, 0.42) * 1.8 + lp(n) * ex(t, 0, 0.4) * 5 + lp2(n) * ex(t, 0, 0.13) * 3 + hp(n) * ex(t, 0, 0.022) * 2.4 + br * ex(t, 0.05, 0.75) * 1.5;
        return Math.tanh(s * 1.25) + hp(n) * ex(t, 0.25, 0.5) * (Math.random() > 0.975 ? 1.2 : 0);
      }, 0.98);
    });
    set("pin", 1, () => clack(0.25, [[0, steel, 0.7], [0.08, [[3300, 0.05, 0.6], [5200, 0.03, 0.4]], 0.8]], 0.4, 3600, 0.45));
    set("bounce", 3, () => clack(0.22, [[0, [[720 * rand(0.9, 1.1), 0.03, 0.9], [1610, 0.03, 0.6], [2900, 0.02, 0.35]], 1]], 0.7, 1500, 0.55));
    set("swing", 2, () => {
      const bp = biquad("bp", 620, 0.8, sr);
      return this.make(0.3, (t) => bp(white()) * Math.exp(-(((t - 0.11) / 0.055) ** 2)), 0.55);
    });
    set("hurt", 3, () => {
      const lp = biquad("lp", 420, 0.9, sr);
      return this.make(0.28, (t) => lp(white()) * ex(t, 0, 0.035) * 3.4 + Math.sin(TAU * (88 - t * 90) * t) * ex(t, 0, 0.07) * 1.4, 0.8);
    });
    set("heart", 1, () => this.make(0.5, (t) => (Math.sin(TAU * 52 * t) * ex(t, 0, 0.05) + Math.sin(TAU * 44 * (t - 0.17)) * ex(t, 0.17, 0.06) * 0.75) * Math.min(1, t * 200), 0.85));
    set("nvgOn", 1, () => {
      let ph = 0;
      return this.make(0.75, (t) => {
        ph += (TAU * (1800 + 5200 * (1 - Math.exp(-t / 0.22)))) / sr;
        return ring(t, 0, steel) * 1.2 + Math.sin(ph) * 0.09 * ex(t, 0.05, 0.28) * Math.min(1, t * 12) + ring(t, 0.09, heavy) * 0.5;
      }, 0.5);
    });
    set("nvgOff", 1, () => clack(0.22, [[0, steel, 0.8], [0.07, heavy, 0.5]], 0.4, 2600, 0.4));
    set("radio", 2, () => {
      const bp = biquad("bp", 1750, 1.4, sr);
      return this.make(0.34, (t) => bp(white()) * (t < 0.05 || t > 0.27 ? 1.5 : 0.35) + Math.sin(TAU * 1220 * t) * (t > 0.05 && t < 0.12 ? 0.35 : 0) + Math.sin(TAU * 1640 * t) * (t > 0.14 && t < 0.21 ? 0.35 : 0), 0.32);
    });
    set("pickup", 1, () => clack(0.3, [[0, heavy, 0.5], [0.06, steel, 0.6], [0.13, steel, 0.5]], 0.5, 2100, 0.5));
    set("hover", 1, () => this.make(0.05, (t) => Math.sin(TAU * 920 * t) * ex(t, 0, 0.007), 0.16));
    set("click", 1, () => clack(0.12, [[0, [[1250, 0.012, 0.8], [2510, 0.008, 0.5], [310, 0.018, 0.7]], 1]], 0.4, 2300, 0.42));

    // stings share one low brass-like voice
    const brass = (sec: number, notes: [number, number, number, number][], sub: number, peak: number) => {
      const lp = biquad("lp", 900, 0.7, sr);
      const lp2 = biquad("lp", 160, 0.8, sr);
      const ph = notes.map(() => [Math.random(), Math.random(), Math.random()]);
      return this.make(
        sec,
        (t) => {
          let s = 0;
          notes.forEach(([f, t0, rise, len], i) => {
            if (t < t0) return;
            const u = t - t0;
            const e = Math.min(1, u / rise) * Math.exp(-Math.max(0, u - rise) / len);
            for (let k = 0; k < 3; k++) {
              ph[i][k] = (ph[i][k] + (f * (1 + (k - 1) * 0.0045)) / sr) % 1;
              s += (ph[i][k] * 2 - 1) * e * 0.3;
            }
          });
          return Math.tanh(lp(s) * 1.6) + (Math.sin(TAU * (34 + 40 * Math.exp(-t * 9)) * t) * ex(t, 0, 0.5) + lp2(white()) * ex(t, 0, 0.28) * 2.6) * sub;
        },
        peak,
      );
    };
    set("deploy", 1, () => brass(3.4, [[36.7, 0, 0.05, 1.3], [73.4, 0, 0.25, 0.9], [110, 0.05, 0.4, 0.7], [146.8, 0.1, 0.5, 0.6]], 1.4, 0.8));
    set("clear", 1, () => brass(3.6, [[73.4, 0, 0.08, 1.1], [110, 0, 0.12, 1.1], [146.8, 0.24, 0.12, 1.1], [174.6, 0.24, 0.14, 1], [220, 0.52, 0.18, 1.2], [293.7, 0.52, 0.22, 1]], 0.9, 0.7));
    set("fail", 1, () => brass(4, [[73.4, 0, 0.08, 1.2], [69.3, 0.7, 0.4, 1.4], [103.8, 0.7, 0.5, 1.2], [36.7, 0, 0.1, 2]], 1.5, 0.75));
    set("horn", 1, () => {
      const lp = biquad("lp", 520, 0.8, sr);
      let a = 0;
      let b = 0;
      return this.make(4.6, (t) => {
        a = (a + 82.4 / sr) % 1;
        b = (b + 98.6 / sr) % 1;
        const e = Math.min(1, t / 0.35) * (t > 3 ? Math.exp(-(t - 3) / 0.4) : 1);
        return lp(a * 2 - 1 + (b * 2 - 1) * 0.8) * e;
      }, 0.6);
    });
    set("thunder", 2, () => {
      const lp = biquad("lp", 150, 0.6, sr);
      const lp2 = biquad("lp", 700, 0.6, sr);
      const peaks = Array.from({ length: 6 }, (_, i) => [0.02 + i * rand(0.2, 0.5), rand(0.3, 1)]);
      return this.make(5.2, (t) => {
        const n = white();
        let e = 0;
        for (const [p, a] of peaks) e += ex(t, p, 0.4) * a * Math.min(1, (t - p) * 14 > 0 ? (t - p) * 14 : 0);
        return lp(n) * e * 5 + lp2(n) * ex(t, 0.02, 0.2) * 1.4;
      }, 0.95);
    });
    set("jet", 1, () => {
      const bp = biquad("bp", 850, 0.5, sr);
      const lp = biquad("lp", 300, 0.7, sr);
      const hp = biquad("bp", 3000, 0.7, sr);
      return this.make(4.4, (t) => {
        const n = white();
        const e = Math.exp(-(((t - 1.9) / 0.75) ** 2));
        const l = Math.exp(-(((t - 2.4) / 1.1) ** 2));
        return bp(n) * e * 1.6 + hp(n) * Math.exp(-(((t - 1.75) / 0.4) ** 2)) * 0.8 + lp(n) * l * 3.2;
      }, 0.9);
    });
    set("bodyFall", 3, () => {
      const lp = biquad("lp", 330, 0.8, sr);
      const bp = biquad("bp", 1400, 0.7, sr);
      const g = rand(0.1, 0.2);
      return this.make(0.5, (t) => {
        const n = white();
        return lp(n) * (ex(t, 0, 0.04) * 3 + ex(t, g, 0.05) * 2.2) + bp(n) * (ex(t, 0, 0.03) + ex(t, g, 0.05)) * 0.4;
      }, 0.7);
    });
  }

  private levels: Record<Bed, number> = { wind: 0, sea: 0, rain: 0, hum: 0 };

  private ambience(jobs: (() => void)[]) {
    const sr = SR;
    const loop = (key: Bed, sec: number, f: () => (t: number) => number) =>
      jobs.push(() => {
        const n = Math.floor(sec * sr);
        const x = Math.floor(sr * 0.5);
        const b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr });
        for (let c = 0; c < 2; c++) {
          const g = f();
          const raw = new Float32Array(n + x);
          for (let i = 0; i < raw.length; i++) raw[i] = g(i / sr);
          const d = b.getChannelData(c);
          for (let i = 0; i < n; i++) d[i] = i < x ? raw[i] * (i / x) + raw[n + i] * (1 - i / x) : raw[i];
        }
        this.loops[key] = b;
      });
    loop("wind", 9, () => {
      const a = biquad("bp", 260, 0.8, sr);
      const b = biquad("bp", 720, 1.6, sr);
      const p = Math.random() * 6;
      return (t) => {
        const n = white();
        const g = 0.6 + 0.4 * Math.sin((t * TAU) / 9 + p);
        return a(n) * 1.6 * g + b(n) * 0.35 * g * g;
      };
    });
    loop("sea", 8, () => {
      const a = biquad("lp", 420, 0.6, sr);
      const p = Math.random();
      return (t) => a(white()) * (0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin((t * TAU) / 4 + p), 3));
    });
    loop("rain", 5, () => {
      const a = biquad("hp", 1900, 0.6, sr);
      const b = biquad("bp", 5200, 1.2, sr);
      const c = biquad("lp", 600, 0.6, sr);
      return () => {
        const n = white();
        return a(n) * 0.42 + b(Math.random() > 0.9965 ? white() * 9 : 0) * 1.4 + c(n) * 0.5;
      };
    });
    loop("hum", 4, () => (t) => (Math.sin(TAU * 100 * t) * 0.5 + Math.sin(TAU * 200 * t) * 0.3 + Math.sin(TAU * 50 * t) * 0.4) * 0.5);
  }

  setBeds(o: Record<Bed, number>) {
    this.levels = o;
    if (!this.ctx) return;
    for (const k of ["wind", "sea", "rain", "hum"] as const) this.beds[k]?.gain.setTargetAtTime(o[k], this.ctx.currentTime, 0.7);
  }

  play(k: Sound, o: PlayOptions = {}) {
    const ctx = this.ctx;
    const list = this.bank.get(k);
    if (!ctx || !list || ctx.state !== "running" || this.live > 46) return;
    const src = ctx.createBufferSource();
    src.buffer = list[(Math.random() * list.length) | 0];
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    let gain = o.gain ?? 1;
    let tail: AudioNode = src;
    if (o.at) {
      const dx = o.at.x - this.ear.x;
      const dy = o.at.y - this.ear.y;
      const dz = o.at.z - this.ear.z;
      const d = Math.hypot(dx, dy, dz);
      gain *= 1 / (1 + Math.max(0, d - 2) * 0.11);
      if (gain < 0.012) return;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = clamp(16000 * Math.exp(-d / 26), 700, 18000) * lerp(1, 0.22, o.muffled ?? 0);
      f.Q.value = 0.4;
      const p = ctx.createPanner();
      p.panningModel = "equalpower";
      p.distanceModel = "linear";
      p.rolloffFactor = 0;
      p.positionX.value = o.at.x;
      p.positionY.value = o.at.y;
      p.positionZ.value = o.at.z;
      tail.connect(f);
      f.connect(p);
      tail = p;
    }
    g.gain.value = gain;
    tail.connect(g);
    g.connect(o.bus === "ui" ? this.ui : this.world);
    if (o.echo) {
      const e = ctx.createGain();
      e.gain.value = o.echo;
      g.connect(e);
      e.connect(this.echo);
    }
    this.live++;
    src.onended = () => {
      this.live--;
      g.disconnect();
    };
    src.start(ctx.currentTime + (o.delay ?? 0));
  }

  listen(p: Vector3, f: Vector3) {
    this.ear.x = p.x;
    this.ear.y = p.y;
    this.ear.z = p.z;
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = p.x;
      l.positionY.value = p.y;
      l.positionZ.value = p.z;
      l.forwardX.value = f.x;
      l.forwardY.value = f.y;
      l.forwardZ.value = f.z;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  /** Close blasts dull the hearing for a moment. */
  stun(k: number) {
    this.deaf = Math.max(this.deaf, k);
  }

  update(dt: number, faint: number, heat: number) {
    this.deaf = Math.max(0, this.deaf - dt * 0.45);
    this.faint = faint;
    if (!this.ctx) return;
    const k = clamp(this.deaf * 0.95 + this.faint * 0.6, 0, 0.97);
    this.tone.frequency.setTargetAtTime(20000 * Math.pow(0.025, k), this.ctx.currentTime, 0.05);
    this.score?.heat(heat);
  }

  setVolume(master: number, music: number) {
    this.volume = master;
    this.music = music;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(master, this.ctx.currentTime, 0.03);
    this.musicGain.gain.setTargetAtTime(music * 0.55, this.ctx.currentTime, 0.1);
  }

  /** Silences the world but keeps menus audible. */
  hush(on: boolean) {
    if (!this.ctx) return;
    this.world.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, on ? 0.06 : 0.12);
  }

  dispose() {
    this.score?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}

/** Quiet generative score in D minor. Layers come in as the fight heats up. */
class Score {
  private next: number;
  private i = 0;
  private level = 0;
  private want = 0;
  private timer: number;
  private bed: GainNode;
  private noise: AudioBuffer;

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
  ) {
    this.next = ctx.currentTime + 0.2;
    this.bed = ctx.createGain();
    this.bed.gain.value = 0.16;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 210;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = ctx.createGain();
    lg.gain.value = 90;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    for (const [hz, a] of [
      [36.71, 0.5],
      [36.94, 0.5],
      [55.2, 0.22],
      [73.2, 0.2],
    ]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.value = a;
      o.connect(g).connect(f);
      o.start();
    }
    f.connect(this.bed).connect(out);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = white();
    this.timer = window.setInterval(() => this.run(), 90);
  }

  heat(k: number) {
    this.want = k;
  }

  private run() {
    if (this.ctx.state !== "running") return;
    this.level = lerp(this.level, this.want, this.want > this.level ? 0.06 : 0.018);
    const step = 60 / 92 / 4;
    if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.05;
    while (this.next < this.ctx.currentTime + 0.3) {
      this.beat(this.i++, this.next);
      this.next += step;
    }
  }

  private beat(i: number, t: number) {
    const k = this.level;
    const s = i % 16;
    const bar = (i / 16) | 0;
    const root = [36.71, 36.71, 34.65, 29.14][(bar >> 1) % 4];
    if (k > 0.22 && s % 2 === 0) this.pluck(t, root * (s === 6 || s === 14 ? 3 : 2), 0.2 * Math.min(1, (k - 0.22) * 2.4), 260 + k * 700);
    if (k > 0.4) this.hiss(t, (s % 4 === 2 ? 0.05 : 0.022) * Math.min(1, (k - 0.4) * 2.4));
    const drum = [1, 0, 0, 0.55, 0, 0, 0.8, 0, 0.9, 0, 0, 0.6, 0, 0.7, 0, 0.4][s];
    if (k > 0.5 && drum) this.thud(t, drum * 0.7 * Math.min(1, (k - 0.5) * 2.6));
    if (s === 0 && bar % 2 === 0) this.pad(t, root * 4, 0.028 + k * 0.05);
  }

  private env(t: number, a: number, rise: number, fall: number) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(a, t + rise);
    g.gain.exponentialRampToValueAtTime(0.0001, t + rise + fall);
    g.connect(this.out);
    return g;
  }

  private pluck(t: number, hz: number, a: number, cut: number) {
    const o = this.ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = hz;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(cut, t);
    f.frequency.exponentialRampToValueAtTime(90, t + 0.16);
    o.connect(f).connect(this.env(t, a, 0.006, 0.2));
    o.start(t);
    o.stop(t + 0.3);
  }

  private hiss(t: number, a: number) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 7200;
    s.connect(f).connect(this.env(t, a, 0.002, 0.04));
    s.start(t, Math.random() * 0.8, 0.07);
  }

  private thud(t: number, a: number) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(118, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.09);
    o.connect(this.env(t, a, 0.003, 0.32));
    o.start(t);
    o.stop(t + 0.4);
  }

  private pad(t: number, hz: number, a: number) {
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 760;
    f.connect(this.env(t, a, 1.8, 3.6));
    for (const r of [1, 1.4983, 2.004, 2.3784]) {
      const o = this.ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = hz * r * rand(0.997, 1.003);
      o.connect(f);
      o.start(t);
      o.stop(t + 5.6);
    }
  }

  stop() {
    window.clearInterval(this.timer);
  }
}

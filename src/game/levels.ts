import * as THREE from "three";
import { DEG, lerp } from "./math";

/** Everything that gives an hour of the night its look. Colours are sRGB hex. */
interface EnvSource {
  /** compass bearing and height of the sun or moon, degrees */
  sun: [number, number];
  sunColor: number;
  sunPower: number;
  zenith: number;
  middle: number;
  horizon: number;
  glow: number;
  glowPower: number;
  disc: number;
  cloudLit: number;
  cloudDark: number;
  cover: number;
  stars: number;
  city: number;
  fog: number;
  fogSun: number;
  density: number;
  fall: number;
  skyLight: number;
  groundLight: number;
  ambient: number;
  mirror: number;
  lamps: number;
  exposure: number;
  shadows: number;
  highlights: number;
  saturation: number;
  contrast: number;
  wet: number;
  rain: number;
  storm: number;
}

export type Env = { [K in keyof EnvSource]: K extends "sun" ? THREE.Vector3 : K extends ColorKey ? THREE.Color : number };

type ColorKey =
  | "sunColor"
  | "zenith"
  | "middle"
  | "horizon"
  | "glow"
  | "cloudLit"
  | "cloudDark"
  | "fog"
  | "fogSun"
  | "skyLight"
  | "groundLight"
  | "shadows"
  | "highlights";

const COLORS: ColorKey[] = [
  "sunColor",
  "zenith",
  "middle",
  "horizon",
  "glow",
  "cloudLit",
  "cloudDark",
  "fog",
  "fogSun",
  "skyLight",
  "groundLight",
  "shadows",
  "highlights",
];

function env(s: EnvSource): Env {
  const out = { ...s } as unknown as Record<string, unknown>;
  const [az, el] = s.sun;
  out.sun = new THREE.Vector3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG));
  for (const k of COLORS) out[k] = new THREE.Color(s[k] as number);
  return out as Env;
}

export function mixEnv(a: Env, b: Env, t: number): Env {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a) as (keyof Env)[]) {
    const x = a[k];
    const y = b[k];
    if (typeof x === "number") out[k] = lerp(x, y as number, t);
    else if (x instanceof THREE.Color) out[k] = x.clone().lerp(y as THREE.Color, t);
    else out[k] = (x as THREE.Vector3).clone().lerp(y as THREE.Vector3, t).normalize();
  }
  return out as Env;
}

export type EnemyKind = "rifle" | "rusher" | "marksman" | "heavy" | "shield" | "grenadier" | "officer" | "pointman";

export interface Level {
  /** 1-based number shown to the player */
  n: number;
  name: string;
  clock: string;
  /** hours since 18:00, used to place the level on the night's timeline */
  hour: number;
  brief: string;
  total: number;
  /** most hostiles on the field at once */
  crowd: number;
  /** most hostiles allowed to shoot at once */
  shooters: number;
  mix: Partial<Record<EnemyKind, number>>;
  /** chance of a hit at 15 m against a standing target */
  aim: number;
  /** seconds from sighting to first shot */
  react: number;
  damage: number;
  /** average seconds between arrivals */
  pace: number;
  health: number;
  speed: number;
  /** chance a hostile throws a frag when the player holds one spot */
  frag: number;
  dark: boolean;
  env: Env;
}

const NIGHT: Level[] = [
  {
    n: 1,
    name: "Last Light",
    clock: "18:40",
    hour: 0.67,
    brief: "Dusk over the terminal. A few terminal workers with carbines, spread thin.",
    total: 10,
    crowd: 3,
    shooters: 2,
    mix: { rifle: 1 },
    aim: 0.12,
    react: 1.15,
    damage: 6,
    pace: 3.4,
    health: 90,
    speed: 0.92,
    frag: 0,
    dark: false,
    env: env({
      sun: [-52, 10],
      sunColor: 0xffa862,
      sunPower: 6.2,
      zenith: 0x233a52,
      middle: 0x7d8790,
      horizon: 0xe0a272,
      glow: 0xffb066,
      glowPower: 2.4,
      disc: 14,
      cloudLit: 0xf0b48c,
      cloudDark: 0x4a5461,
      cover: 0.55,
      stars: 0,
      city: 0.12,
      fog: 0x6d7276,
      fogSun: 0xe2a070,
      density: 0.0052,
      fall: 0.045,
      skyLight: 0x8ea3b8,
      groundLight: 0x5a4c40,
      ambient: 1.25,
      mirror: 0.95,
      lamps: 0.32,
      exposure: 1.16,
      shadows: 0x0b1720,
      highlights: 0xfff0dc,
      saturation: 0.84,
      contrast: 1.08,
      wet: 0.06,
      rain: 0,
      storm: 0,
    }),
  },
  {
    n: 2,
    name: "Floodlights",
    clock: "21:15",
    hour: 3.25,
    brief: "Full dark, mast lights on. Rushers close in fast and pointmen spray from SMGs. Flank them.",
    total: 15,
    crowd: 4,
    shooters: 2,
    mix: { rifle: 0.5, rusher: 0.32, pointman: 0.18 },
    aim: 0.128,
    react: 1.0,
    damage: 6.2,
    pace: 3.1,
    health: 100,
    speed: 1,
    frag: 0.1,
    dark: false,
    env: env({
      sun: [38, 42],
      sunColor: 0x8fb0d8,
      sunPower: 1.35,
      zenith: 0x0a1320,
      middle: 0x162433,
      horizon: 0x343c46,
      glow: 0x5a7390,
      glowPower: 0.16,
      disc: 3.2,
      cloudLit: 0x2c3743,
      cloudDark: 0x0b1017,
      cover: 0.42,
      stars: 0.6,
      city: 0.5,
      fog: 0x171b20,
      fogSun: 0x27323f,
      density: 0.0085,
      fall: 0.05,
      skyLight: 0x4d6786,
      groundLight: 0x2b2a2a,
      ambient: 1.5,
      mirror: 1,
      lamps: 0.85,
      exposure: 1.24,
      shadows: 0x07131d,
      highlights: 0xffeed6,
      saturation: 0.9,
      contrast: 1.12,
      wet: 0.24,
      rain: 0,
      storm: 0,
    }),
  },
  {
    n: 3,
    name: "Blackout",
    clock: "00:30",
    hour: 6.5,
    brief: "They cut the power. Night vision on, watch for lasers — grenadiers will lob frags your way.",
    total: 19,
    crowd: 4,
    shooters: 2,
    mix: { rifle: 0.42, rusher: 0.26, shield: 0.12, grenadier: 0.12, pointman: 0.08 },
    aim: 0.132,
    react: 0.92,
    damage: 6.5,
    pace: 2.9,
    health: 105,
    speed: 1.02,
    frag: 0.16,
    dark: true,
    env: env({
      sun: [-24, 38],
      sunColor: 0x7f9cc4,
      sunPower: 0.22,
      zenith: 0x03060b,
      middle: 0x070c14,
      horizon: 0x0d131b,
      glow: 0x3c5068,
      glowPower: 0.12,
      disc: 2.6,
      cloudLit: 0x141c26,
      cloudDark: 0x05080c,
      cover: 0.3,
      stars: 1,
      city: 0.1,
      fog: 0x090d12,
      fogSun: 0x131c27,
      density: 0.009,
      fall: 0.06,
      skyLight: 0x26364a,
      groundLight: 0x10110f,
      ambient: 0.3,
      mirror: 0.32,
      lamps: 0,
      exposure: 1.2,
      shadows: 0x050d16,
      highlights: 0xe6eefa,
      saturation: 0.8,
      contrast: 1.1,
      wet: 0.2,
      rain: 0,
      storm: 0,
    }),
  },
  {
    n: 4,
    name: "Squall",
    clock: "03:10",
    hour: 9.17,
    brief: "The storm lands. Marksmen take the long lanes — and officers hunt in pairs. Look for the glint.",
    total: 22,
    crowd: 4,
    shooters: 3,
    mix: { rifle: 0.34, rusher: 0.2, marksman: 0.16, shield: 0.12, officer: 0.1, pointman: 0.08 },
    aim: 0.136,
    react: 0.86,
    damage: 6.7,
    pace: 2.8,
    health: 110,
    speed: 1.05,
    frag: 0.24,
    dark: false,
    env: env({
      sun: [60, 48],
      sunColor: 0x8ea6c2,
      sunPower: 0.36,
      zenith: 0x0a0f15,
      middle: 0x141b22,
      horizon: 0x262d33,
      glow: 0x38444f,
      glowPower: 0.05,
      disc: 0,
      cloudLit: 0x2f3941,
      cloudDark: 0x0d1217,
      cover: 0.95,
      stars: 0,
      city: 0.35,
      fog: 0x1d2329,
      fogSun: 0x262e36,
      density: 0.0165,
      fall: 0.035,
      skyLight: 0x587084,
      groundLight: 0x29292a,
      ambient: 1.4,
      mirror: 1,
      lamps: 0.9,
      exposure: 1.18,
      shadows: 0x08141c,
      highlights: 0xf2f1e6,
      saturation: 0.78,
      contrast: 1.12,
      wet: 1,
      rain: 1,
      storm: 1,
    }),
  },
  {
    n: 5,
    name: "First Light",
    clock: "05:50",
    hour: 11.83,
    brief: "Fog off the water. Everyone left is coming, and some wear plate.",
    total: 26,
    crowd: 5,
    shooters: 3,
    mix: { rifle: 0.28, rusher: 0.18, marksman: 0.11, heavy: 0.11, shield: 0.11, grenadier: 0.07, officer: 0.06, pointman: 0.08 },
    aim: 0.14,
    react: 0.8,
    damage: 6.9,
    pace: 2.6,
    health: 115,
    speed: 1.08,
    frag: 0.3,
    dark: false,
    env: env({
      sun: [62, 13],
      sunColor: 0xffcfa4,
      sunPower: 3.1,
      zenith: 0x4d6880,
      middle: 0x93a2ab,
      horizon: 0xd9bfae,
      glow: 0xffd2a8,
      glowPower: 1.1,
      disc: 6,
      cloudLit: 0xe3c6b4,
      cloudDark: 0x76858f,
      cover: 0.5,
      stars: 0,
      city: 0.05,
      fog: 0x8f9ca2,
      fogSun: 0xe0bfa6,
      density: 0.021,
      fall: 0.11,
      skyLight: 0xa5b8c6,
      groundLight: 0x605a52,
      ambient: 1.05,
      mirror: 0.8,
      lamps: 0.12,
      exposure: 0.92,
      shadows: 0x122029,
      highlights: 0xfff4e6,
      saturation: 0.78,
      contrast: 1.03,
      wet: 0.5,
      rain: 0,
      storm: 0,
    }),
  },
];

export const LEVELS = NIGHT;

/** Levels past dawn reuse the night's hours and keep turning the pressure up. */
export function levelAt(n: number): Level {
  if (n <= NIGHT.length) return NIGHT[n - 1];
  const over = n - NIGHT.length;
  const base = NIGHT[[1, 3, 2, 0, 4][(over - 1) % 5]];
  const k = Math.min(over, 14);
  return {
    ...base,
    n,
    name: `Overtime ${over}`,
    brief: "Reinforcements. More of them, quicker and better armoured.",
    total: 26 + k * 3,
    crowd: Math.min(10, 5 + Math.floor((k + 1) / 2)),
    shooters: Math.min(6, 3 + Math.floor((k + 1) / 3)),
    mix: { rifle: 0.25, rusher: 0.18, marksman: 0.11, heavy: 0.12, shield: 0.11, grenadier: 0.08, officer: 0.07, pointman: 0.08 },
    aim: Math.min(0.3, 0.142 + k * 0.009),
    react: Math.max(0.35, 0.8 - k * 0.03),
    damage: Math.min(14, 6.9 + k * 0.4),
    pace: Math.max(1, 2.6 - k * 0.12),
    health: 115 + k * 7,
    speed: Math.min(1.28, 1.08 + k * 0.015),
    frag: Math.min(0.55, 0.3 + k * 0.02),
  };
}

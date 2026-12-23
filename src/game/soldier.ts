import * as THREE from "three";
import { buildEnemyRifle, enemyGunMaterial } from "./gun";
import type { EnemyKind } from "./levels";
import { cloth } from "./materials";
import { clamp, lerp, rand, smooth, TAU } from "./math";
import type { Physics } from "./physics";
import { noise3, polygonise, Sdf, type V3 } from "./sdf";

/* ------------------------------------------------------------------ skeleton */

const PELVIS = 0;
const CHEST = 1;
const HEAD = 2;
const UARM = [3, 5];
const FARM = [4, 6];
const THIGH = [7, 10];
const SHIN = [8, 11];
const FOOT = [9, 12];
const BONES = 13;

// joints; paired ones are left then right
const HIP = [0, 1];
const KNEE = [2, 3];
const ANKLE = [4, 5];
const SHOULDER = [6, 7];
const ELBOW = [8, 9];
const HAND = [10, 11];
const SKULL = 12;
const JOINTS = 13;

const REST: V3[] = [
  [-0.095, 0.95, 0],
  [0.095, 0.95, 0],
  [-0.105, 0.51, -0.015],
  [0.105, 0.51, -0.015],
  [-0.11, 0.1, 0.02],
  [0.11, 0.1, 0.02],
  [-0.185, 1.455, 0.01],
  [0.185, 1.455, 0.01],
  [-0.36, 1.235, 0.03],
  [0.36, 1.235, 0.03],
  [-0.5, 1.03, -0.03],
  [0.5, 1.03, -0.03],
  [0, 1.685, 0.005],
];
const span = (a: number, b: number) => Math.hypot(REST[a][0] - REST[b][0], REST[a][1] - REST[b][1], REST[a][2] - REST[b][2]);
const THIGH_L = span(0, 2);
const SHIN_L = span(2, 4);
const UPPER_L = span(6, 8);
const FORE_L = span(8, 10);

/* ------------------------------------------------------------------ sculpting */

interface Outfit {
  top: string;
  legs: string;
  gear: string;
  hat: string;
  camoTop: boolean;
  headgear: "helmet" | "hood" | "visor" | "cap" | "beret" | "balaclava";
  heavy: boolean;
  /** width multiplier baked into the torso/limb geometry — each kind has its own build */
  bulk: number;
  /** face tone, varies per variant */
  skin: string;
}

const OUTFITS: Record<EnemyKind, Outfit> = {
  // terminal worker: muted safety-yellow torso, ochre hard hat, slim build
  rifle: { top: "#a8933f", legs: "#46403a", gear: "#3a3a36", hat: "#9a6a3a", camoTop: false, headgear: "helmet", heavy: false, bulk: 0.92, skin: "#8a6550" },
  // brawler: dusty maroon hoodie, short and stocky
  rusher: { top: "#6a3a30", legs: "#2c2824", gear: "#1e1e1e", hat: "#3a2a26", camoTop: false, headgear: "hood", heavy: false, bulk: 1.12, skin: "#8a6550" },
  // stalker: slate long coat, balaclava, tall and thin
  marksman: { top: "#3a4250", legs: "#2f343c", gear: "#22262c", hat: "#22252a", camoTop: false, headgear: "balaclava", heavy: false, bulk: 0.94, skin: "#8a6550" },
  heavy: { top: "#2f3336", legs: "#2f3336", gear: "#454947", hat: "#383b39", camoTop: false, headgear: "visor", heavy: true, bulk: 1.18, skin: "#6b4a38" },
  shield: { top: "#394047", legs: "#2c3136", gear: "#20242a", hat: "#23262b", camoTop: false, headgear: "visor", heavy: true, bulk: 1.12, skin: "#8a6550" },
  grenadier: { top: "#6b6c4b", legs: "#55573f", gear: "#3b3a2a", hat: "#4c4d36", camoTop: true, headgear: "cap", heavy: false, bulk: 1.04, skin: "#8a6550" },
  officer: { top: "#31363f", legs: "#22262d", gear: "#191b1f", hat: "#6a1f26", camoTop: false, headgear: "beret", heavy: false, bulk: 0.96, skin: "#8a6550" },
  pointman: { top: "#6f4f33", legs: "#3f3a33", gear: "#2a2723", hat: "#54432e", camoTop: false, headgear: "cap", heavy: false, bulk: 0.95, skin: "#8a6550" },
};

/**
 * Per-spawn looks within a kind: different colours, headgear and skin tones,
 * so two soldiers of the same kind never read as clones. Overrides are merged
 * over OUTFITS (bulk and heavy stay with the kind).
 */
const VARIANTS: Record<EnemyKind, Partial<Outfit>[]> = {
  rifle: [
    { headgear: "helmet", top: "#a8933f", legs: "#46403a", gear: "#3a3a36", hat: "#9a6a3a", skin: "#8a6550" },
    { headgear: "cap", top: "#8a9448", legs: "#3d4438", gear: "#33352f", hat: "#6a7038", skin: "#6b4a38" },
    { headgear: "helmet", top: "#5a5348", legs: "#3a362f", gear: "#2e2c28", hat: "#4a4238", skin: "#c99a74" },
    { headgear: "cap", top: "#9a6a3a", legs: "#40392e", gear: "#36302a", hat: "#6a4a2a", skin: "#4e3628" },
  ],
  rusher: [
    { headgear: "hood", top: "#6a3a30", legs: "#2c2824", gear: "#1e1e1e", hat: "#3a2a26", skin: "#8a6550" },
    { headgear: "hood", top: "#5a5a56", legs: "#33302c", gear: "#262422", hat: "#4a4a48", skin: "#a87a5c" },
    { headgear: "hood", top: "#222222", legs: "#26221e", gear: "#1a1a1a", hat: "#2c2c2c", skin: "#6b4a38" },
    { headgear: "hood", top: "#55604a", legs: "#33352e", gear: "#24261f", hat: "#41492f", skin: "#c99a74" },
  ],
  marksman: [
    { headgear: "balaclava", top: "#3a4250", legs: "#2f343c", gear: "#22262c", hat: "#22252a", skin: "#8a6550" },
    { headgear: "balaclava", top: "#3d4a33", legs: "#31382b", gear: "#242a1e", hat: "#232b1d", skin: "#6b4a38" },
    { headgear: "balaclava", top: "#232a36", legs: "#202630", gear: "#171c24", hat: "#161b22", skin: "#a87a5c" },
  ],
  heavy: [
    { headgear: "visor", top: "#2f3336", legs: "#2f3336", gear: "#454947", hat: "#383b39", skin: "#6b4a38" },
    { headgear: "visor", top: "#6a5a42", legs: "#5a4d38", gear: "#4a4234", hat: "#54482f", skin: "#8a6550" },
    { headgear: "visor", top: "#1c1e20", legs: "#1c1e20", gear: "#26282a", hat: "#141516", skin: "#4e3628" },
  ],
  shield: [
    { headgear: "visor", top: "#394047", legs: "#2c3136", gear: "#20242a", hat: "#23262b", skin: "#8a6550" },
    { headgear: "visor", top: "#35506a", legs: "#2e4158", gear: "#20324a", hat: "#24384e", skin: "#a87a5c" },
    { headgear: "visor", top: "#4a5238", legs: "#3c442e", gear: "#303721", hat: "#3f4630", skin: "#6b4a38" },
  ],
  grenadier: [
    { headgear: "cap", top: "#6b6c4b", legs: "#55573f", gear: "#3b3a2a", hat: "#4c4d36", skin: "#8a6550" },
    { headgear: "cap", top: "#4a4d33", legs: "#3e402c", gear: "#2e2f22", hat: "#3a3c28", skin: "#c99a74" },
    { headgear: "cap", top: "#72573c", legs: "#5a4630", gear: "#423627", hat: "#5c4a31", skin: "#6b4a38" },
  ],
  officer: [
    { headgear: "beret", top: "#31363f", legs: "#22262d", gear: "#191b1f", hat: "#6a1f26", skin: "#8a6550" },
    { headgear: "beret", top: "#4a4540", legs: "#35302c", gear: "#26221e", hat: "#1c1c1e", skin: "#a87a5c" },
    { headgear: "beret", top: "#2e3d5e", legs: "#232c44", gear: "#18203a", hat: "#5a1f28", skin: "#6b4a38" },
  ],
  pointman: [
    { headgear: "cap", top: "#6f4f33", legs: "#3f3a33", gear: "#2a2723", hat: "#54432e", skin: "#8a6550" },
    { headgear: "cap", top: "#4a3826", legs: "#33302a", gear: "#24211c", hat: "#3d2f20", skin: "#c99a74" },
    { headgear: "cap", top: "#4d5248", legs: "#3c4039", gear: "#2a2d28", hat: "#42473e", skin: "#6b4a38" },
  ],
};

interface Part {
  sdf: Sdf;
  lo: V3;
  hi: V3;
  cell: number;
  sigma: number;
  tint: (p: V3) => [string, number];
}

interface Baked {
  pos: Float32Array;
  nrm: Float32Array;
  idx: number[];
  ao: Float32Array;
  bone: Uint8Array;
  weight: Float32Array;
  part: Part;
}

function sculpt() {
  const mix = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const off = (a: V3, x: number, y: number, z: number): V3 => [a[0] + x, a[1] + y, a[2] + z];

  const body = new Sdf();
  // tapered torso: broad chest, narrower waist, slim hips — no slab silhouette
  body.box([0, 1.315, 0.012], [0.138, 0.17, 0.09], 0.085, { bone: CHEST, k: 0.05 });
  body.box([0, 1.15, 0.012], [0.118, 0.09, 0.085], 0.08, { bone: CHEST, k: 0.05 });
  body.box([0, 1.03, 0.014], [0.128, 0.09, 0.09], 0.08, { bone: PELVIS, k: 0.05 });
  body.box([0, 0.955, 0.016], [0.132, 0.085, 0.1], 0.08, { bone: PELVIS, k: 0.04 });
  body.cone([0, 1.44, 0.012], [0, 1.54, 0.008], 0.078, 0.058, { bone: CHEST, k: 0.05 });
  for (const s of [0, 1]) {
    const m = s ? 1 : -1;
    const [hip, knee, ank, sh, el, ha] = [HIP, KNEE, ANKLE, SHOULDER, ELBOW, HAND].map((j) => REST[j[s]]);
    body.ell([m * 0.074, 0.925, 0.062], [0.076, 0.1, 0.072], { bone: PELVIS, k: 0.05 });
    body.cone([m * 0.05, 1.5, 0.012], [m * 0.165, 1.468, 0.012], 0.038, 0.048, { bone: CHEST, k: 0.05 });
    body.ell(off(sh, m * 0.004, -0.004, 0), [0.06, 0.074, 0.068], { bone: UARM[s], k: 0.05 });
    body.cone(sh, el, 0.062, 0.053, { bone: UARM[s], k: 0.03 });
    body.cone(el, ha, 0.053, 0.043, { bone: FARM[s], k: 0.03 });
    body.ell(off(mix(el, ha, 0.86), 0, 0, 0), [0.048, 0.04, 0.048], { bone: FARM[s], k: 0.02 });
    body.cone(off(hip, m * 0.008, -0.03, 0.004), knee, 0.082, 0.06, { bone: THIGH[s], k: 0.05 });
    body.cone(knee, off(ank, 0, 0.08, 0), 0.058, 0.047, { bone: SHIN[s], k: 0.03 });
    body.ell(off(mix(knee, ank, 0.34), 0, 0, 0.026), [0.052, 0.11, 0.052], { bone: SHIN[s], k: 0.04 });
    body.ell(off(ank, 0, 0.14, 0.002), [0.06, 0.046, 0.067], { bone: SHIN[s], k: 0.03 });
  }
  body.warp = (x, y, z) => {
    const n = noise3(x * 7, y * 7, z * 7);
    const arm = Math.abs(x) > 0.2 ? 1 : 0;
    const joint = Math.max(0, 1 - Math.abs(y - 0.51) / 0.13) + Math.max(0, 1 - Math.abs(y - 0.24) / 0.1) + Math.max(0, 1 - Math.abs(y - 1.2) / 0.2) * arm * 1.5;
    return Math.sin((arm ? y - Math.abs(x) * 0.6 : y) * 88 + n * 10 + x * 9) * 0.0046 * joint + (noise3(x * 19, y * 13, z * 19) - 0.5) * 0.016 + (noise3(x * 46, y * 38, z * 46) - 0.5) * 0.006;
  };

  const gear = new Sdf();
  const g = (c: V3, h: V3, r: number, bone = CHEST, rot?: V3) => gear.box(c, h, r, { bone, k: 0.004, rot });
  g([0, 1.32, -0.112], [0.132, 0.15, 0.03], 0.026);
  g([0, 1.33, 0.134], [0.132, 0.16, 0.03], 0.026);
  g([0, 1.2, 0.012], [0.171, 0.078, 0.115], 0.075);
  g([0, 1.35, 0.186], [0.104, 0.15, 0.036], 0.03);
  g([0, 1.24, 0.212], [0.07, 0.05, 0.022], 0.016);
  for (const x of [-0.088, 0, 0.088]) {
    g([x, 1.19, -0.156], [0.037, 0.068, 0.021], 0.008);
    g([x, 1.243, -0.158], [0.039, 0.02, 0.024], 0.008);
  }
  g([0.03, 1.372, -0.149], [0.084, 0.038, 0.013], 0.008);
  g([-0.112, 1.345, -0.144], [0.03, 0.07, 0.022], 0.008);
  gear.cone([-0.126, 1.4, -0.14], [-0.17, 1.63, -0.05], 0.0062, 0.0045, { bone: CHEST, k: 0.002 });
  for (const m of [-1, 1]) {
    gear.cone([m * 0.092, 1.44, -0.106], [m * 0.112, 1.528, 0.012], 0.024, 0.027, { bone: CHEST, k: 0.01 });
    gear.cone([m * 0.112, 1.528, 0.012], [m * 0.098, 1.45, 0.128], 0.027, 0.024, { bone: CHEST, k: 0.01 });
  }
  g([0, 1.0, 0.016], [0.163, 0.026, 0.122], 0.024, PELVIS);
  g([-0.172, 0.955, 0.03], [0.03, 0.062, 0.056], 0.014, PELVIS);
  g([0.09, 0.975, 0.136], [0.05, 0.045, 0.026], 0.014, PELVIS);
  g([0.182, 0.845, 0.004], [0.022, 0.1, 0.044], 0.014, THIGH[1]);
  g([0.176, 0.93, 0.006], [0.016, 0.05, 0.03], 0.01, PELVIS);
  for (const s of [0, 1]) gear.ell(off(REST[KNEE[s]], 0, 0.004, -0.048), [0.055, 0.076, 0.035], { bone: SHIN[s], k: 0.004 });

  const head = new Sdf();
  head.ell([0, 1.69, 0.006], [0.081, 0.11, 0.102], { bone: HEAD, k: 0.03 });
  head.box([0, 1.642, -0.042], [0.05, 0.06, 0.048], 0.04, { bone: HEAD, k: 0.03 });
  head.cone([0, 1.5, 0.014], [0, 1.6, 0.008], 0.07, 0.058, { bone: HEAD, k: 0.03 });
  head.ell([0, 1.548, 0.002], [0.09, 0.046, 0.088], { bone: CHEST, k: 0.02 });
  head.ell([0, 1.665, -0.1], [0.016, 0.026, 0.02], { bone: HEAD, k: 0.012 });
  for (const m of [-1, 1]) head.ell([m * 0.082, 1.685, -0.005], [0.013, 0.024, 0.019], { bone: HEAD, k: 0.012 });
  head.warp = (x, y, z) => (y < 1.6 ? Math.sin(y * 210 + noise3(x * 16, y * 16, z * 16) * 9) * 0.0034 : 0) + (noise3(x * 42, y * 42, z * 42) - 0.5) * 0.0035;

  const goggles = new Sdf();
  goggles.box([0, 1.698, -0.088], [0.069, 0.029, 0.022], 0.02, { bone: HEAD, k: 0.004 });
  goggles.box([0, 1.7, -0.01], [0.086, 0.013, 0.094], 0.012, { bone: HEAD, k: 0.004 });

  const helmet = new Sdf();
  helmet.ell([0, 1.718, 0.012], [0.109, 0.11, 0.129], { bone: HEAD, k: 0.01 });
  helmet.box([0, 1.6, 0], [0.2, 0.086, 0.2], 0.01, { bone: HEAD, k: 0.008, cut: true, rot: [-0.1, 0, 0] });
  for (const m of [-1, 1]) {
    helmet.box([m * 0.107, 1.738, 0.012], [0.007, 0.013, 0.056], 0.004, { bone: HEAD, k: 0.004 });
    helmet.ell([m * 0.095, 1.668, 0.014], [0.03, 0.047, 0.038], { bone: HEAD, k: 0.006 });
    helmet.cone([m * 0.029, 1.822, -0.112], [m * 0.031, 1.866, -0.158], 0.019, 0.022, { bone: HEAD, k: 0.004 });
  }
  helmet.box([0, 1.78, -0.12], [0.02, 0.03, 0.014], 0.006, { bone: HEAD, k: 0.004 });
  helmet.box([0, 1.818, -0.116], [0.036, 0.012, 0.016], 0.006, { bone: HEAD, k: 0.004 });
  helmet.box([0, 1.735, 0.14], [0.036, 0.028, 0.017], 0.008, { bone: HEAD, k: 0.004 });

  const hood = new Sdf();
  hood.ell([0, 1.7, 0.02], [0.104, 0.122, 0.118], { bone: HEAD, k: 0.03 });
  hood.ell([0, 1.55, 0.04], [0.13, 0.062, 0.11], { bone: CHEST, k: 0.05 });
  hood.ell([0, 1.672, -0.1], [0.07, 0.092, 0.075], { bone: HEAD, k: 0.03, cut: true });
  hood.warp = (x, y, z) => (noise3(x * 24, y * 20, z * 24) - 0.5) * 0.014;

  const visor = new Sdf();
  visor.ell([0, 1.722, 0.008], [0.118, 0.118, 0.137], { bone: HEAD, k: 0.01 });
  visor.box([0, 1.58, 0.05], [0.2, 0.08, 0.2], 0.01, { bone: HEAD, k: 0.01, cut: true });
  visor.box([0, 1.668, -0.112], [0.092, 0.082, 0.034], 0.03, { bone: HEAD, k: 0.004 });

  const cap = new Sdf();
  cap.ell([0, 1.742, 0.012], [0.105, 0.08, 0.118], { bone: HEAD, k: 0.01 });
  cap.box([0, 1.6, 0], [0.2, 0.086, 0.2], 0.01, { bone: HEAD, k: 0.008, cut: true, rot: [-0.1, 0, 0] });
  cap.box([0, 1.716, -0.185], [0.085, 0.012, 0.055], 0.006, { bone: HEAD, k: 0.004 });
  cap.ell([0, 1.825, 0.012], [0.014, 0.012, 0.014], { bone: HEAD, k: 0.004 });

  const beret = new Sdf();
  beret.ell([0.012, 1.8, 0.012], [0.118, 0.042, 0.12], { bone: HEAD, k: 0.01 });
  beret.cone([0.03, 1.836, -0.02], [0.035, 1.87, -0.03], 0.012, 0.009, { bone: HEAD, k: 0.004 });
  beret.box([0, 1.68, 0], [0.2, 0.086, 0.2], 0.01, { bone: HEAD, k: 0.008, cut: true, rot: [-0.1, 0, 0] });

  // balaclava: full face cover with eye holes cut back to the face underneath
  const balaclava = new Sdf();
  balaclava.ell([0, 1.685, 0.006], [0.088, 0.118, 0.106], { bone: HEAD, k: 0.03 });
  balaclava.ell([0, 1.548, 0.002], [0.09, 0.046, 0.088], { bone: CHEST, k: 0.05 });
  for (const m of [-1, 1]) balaclava.ell([m * 0.038, 1.7, -0.09], [0.02, 0.014, 0.02], { bone: HEAD, k: 0.012, cut: true });
  const armour = new Sdf();
  for (const s of [0, 1]) {
    const m = s ? 1 : -1;
    const sh = REST[SHOULDER[s]];
    armour.ell(off(sh, m * 0.028, 0.008, 0), [0.088, 0.092, 0.094], { bone: UARM[s], k: 0.01 });
    armour.box(mix(sh, REST[ELBOW[s]], 0.62), [0.056, 0.062, 0.062], 0.03, { bone: UARM[s], k: 0.006 });
    armour.box(off(mix(REST[HIP[s]], REST[KNEE[s]], 0.42), m * 0.012, 0, -0.052), [0.074, 0.12, 0.05], 0.03, { bone: THIGH[s], k: 0.006 });
    armour.box(off(mix(REST[KNEE[s]], REST[ANKLE[s]], 0.45), 0, 0, -0.036), [0.056, 0.13, 0.036], 0.026, { bone: SHIN[s], k: 0.006 });
  }
  armour.box([0, 0.9, -0.108], [0.078, 0.085, 0.022], 0.016, { bone: PELVIS, k: 0.006 });
  armour.ell([0, 1.535, 0.0], [0.132, 0.062, 0.125], { bone: CHEST, k: 0.01 });
  armour.box([0, 1.32, -0.13], [0.146, 0.165, 0.032], 0.026, { bone: CHEST, k: 0.006 });

  const ends = new Sdf();
  for (const s of [0, 1]) {
    const m = s ? 1 : -1;
    const el = REST[ELBOW[s]];
    const ha = REST[HAND[s]];
    const d = mix(el, ha, 1.32);
    ends.cone(mix(el, ha, 0.86), ha, 0.046, 0.043, { bone: FARM[s], k: 0.01 });
    ends.cone(ha, d, 0.041, 0.038, { bone: FARM[s], k: 0.015 });
    ends.cone(ha, off(mix(el, ha, 1.22), -m * 0.034, 0, -0.03), 0.02, 0.016, { bone: FARM[s], k: 0.012 });
    const an = REST[ANKLE[s]];
    ends.cone(off(an, 0, 0.12, 0), an, 0.052, 0.05, { bone: SHIN[s], k: 0.015 });
    ends.box(off(an, 0, -0.048, -0.05), [0.046, 0.044, 0.13], 0.036, { bone: FOOT[s], k: 0.02 });
    ends.box(off(an, 0, -0.084, -0.05), [0.051, 0.015, 0.137], 0.012, { bone: FOOT[s], k: 0.004 });
  }

  const box = (y0: number, y1: number, x: number, z0: number, z1: number): [V3, V3] => [
    [-x, y0, z0],
    [x, y1, z1],
  ];
  const parts = { body, gear, head, goggles, helmet, hood, visor, cap, beret, balaclava, armour, ends };
  const areas: Record<keyof typeof parts, [V3, V3]> = {
    body: box(0.12, 1.66, 0.6, -0.2, 0.24),
    gear: box(0.38, 1.7, 0.28, -0.22, 0.27),
    head: box(1.46, 1.84, 0.13, -0.16, 0.14),
    goggles: box(1.65, 1.74, 0.11, -0.13, 0.12),
    helmet: box(1.6, 1.92, 0.15, -0.2, 0.18),
    hood: box(1.46, 1.86, 0.17, -0.15, 0.19),
    visor: box(1.56, 1.86, 0.15, -0.17, 0.18),
    cap: box(1.6, 1.88, 0.15, -0.28, 0.18),
    beret: box(1.72, 1.9, 0.17, -0.18, 0.18),
    balaclava: box(1.44, 1.86, 0.14, -0.17, 0.17),
    armour: box(0.3, 1.62, 0.38, -0.2, 0.16),
    ends: box(-0.02, 1.16, 0.62, -0.25, 0.14),
  };
  return { parts, areas };
}

/** Builds one skinned geometry per outfit. */
function dress(c: number) {
  const { parts, areas } = sculpt();
  const spec: Record<keyof typeof parts, { cell: number; sigma: number }> = {
    body: { cell: 0.0225 * c, sigma: 0.022 },
    gear: { cell: 0.0155 * c, sigma: 0.006 },
    head: { cell: 0.0145 * c, sigma: 0.02 },
    goggles: { cell: 0.012 * c, sigma: 0.01 },
    helmet: { cell: 0.0135 * c, sigma: 0.01 },
    hood: { cell: 0.0155 * c, sigma: 0.02 },
    visor: { cell: 0.014 * c, sigma: 0.01 },
    cap: { cell: 0.0135 * c, sigma: 0.01 },
    beret: { cell: 0.0135 * c, sigma: 0.01 },
    balaclava: { cell: 0.0135 * c, sigma: 0.01 },
    armour: { cell: 0.018 * c, sigma: 0.008 },
    ends: { cell: 0.017 * c, sigma: 0.012 },
  };
  type Key = keyof typeof parts;
  const cache = new Map<string, Baked>();
  const field = (x: number, y: number, z: number) => Math.min(parts.body.d(x, y, z), parts.gear.d(x, y, z), parts.head.d(x, y, z), parts.ends.d(x, y, z));
  const bake = (key: Key, bulk: number): Baked => {
    const cacheKey = key + "@" + bulk;
    const hit = cache.get(cacheKey);
    if (hit) return hit;
    const sdf = parts[key];
    const { cell, sigma } = spec[key];
    const [lo, hi] = areas[key];
    const m = polygonise(sdf, lo, hi, cell);
    const ao = new Float32Array(m.count);
    const bone = new Uint8Array(m.count * 4);
    const weight = new Float32Array(m.count * 4);
    const w = new Float32Array(BONES);
    for (let i = 0; i < m.count; i++) {
      const [x, y, z] = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
      const [nx, ny, nz] = [m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2]];
      let o = 0;
      let k = 1;
      for (let j = 1; j <= 4; j++) {
        const h = j * 0.02;
        o += Math.max(0, h - field(x + nx * h, y + ny * h, z + nz * h)) * k;
        k *= 0.6;
      }
      ao[i] = clamp(1 - o * 17, 0.16, 1) * lerp(0.72, 1, smooth(-0.9, 0.5, ny));
      w.fill(0);
      sdf.weigh(x, y, z, w, sigma);
      let total = 0;
      for (let j = 0; j < 4; j++) {
        let b = 0;
        for (let q = 1; q < BONES; q++) if (w[q] > w[b]) b = q;
        bone[i * 4 + j] = b;
        weight[i * 4 + j] = w[b];
        total += w[b];
        w[b] = 0;
      }
      for (let j = 0; j < 4; j++) weight[i * 4 + j] /= total || 1;
    }
    // Widen only the torso/limb parts; heads keep their size so a bulky build
    // still reads as a head on shoulders. Weights were computed above in
    // unscaled space, so skinning is untouched.
    const bx = key === "body" || key === "gear" || key === "ends" || key === "armour" ? bulk : 1;
    if (bx !== 1) {
      for (let i = 0; i < m.count; i++) {
        m.pos[i * 3] *= bx;
        m.pos[i * 3 + 2] *= bx;
        const nx = m.nrm[i * 3];
        const ny = m.nrm[i * 3 + 1];
        const nz = m.nrm[i * 3 + 2];
        const il = 1 / Math.hypot(nx / bx, ny, nz / bx);
        m.nrm[i * 3] = (nx / bx) * il;
        m.nrm[i * 3 + 1] = ny * il;
        m.nrm[i * 3 + 2] = (nz / bx) * il;
      }
    }
    const out = { pos: m.pos, nrm: m.nrm, idx: m.idx, ao, bone, weight, part: null as unknown as Part };
    cache.set(cacheKey, out);
    return out;
  };

  const make = (kind: EnemyKind, vi = 0) => {
    const o: Outfit = { ...OUTFITS[kind], ...VARIANTS[kind][vi % VARIANTS[kind].length] };
    const list: Key[] = ["body", "gear", "head", "ends"];
    if (o.headgear === "helmet") list.push("helmet", "goggles");
    if (o.headgear === "hood") list.push("hood", "goggles");
    if (o.headgear === "visor") list.push("visor");
    if (o.headgear === "cap") list.push("cap", "goggles");
    if (o.headgear === "beret") list.push("beret", "goggles");
    if (o.headgear === "balaclava") list.push("balaclava");
    if (o.heavy) list.push("armour");
    const pos: number[] = [];
    const nrm: number[] = [];
    const col: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const idx: number[] = [];
    const C = new THREE.Color();
    for (const key of list) {
      const b = bake(key, o.bulk);
      const base = pos.length / 3;
      for (let i = 0; i < b.ao.length; i++) {
        const [x, y, z] = [b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]];
        let tone = o.gear;
        let finish = 0.6;
        if (key === "body") {
          const top = y > 1.01 || Math.abs(x) > 0.24;
          tone = top ? o.top : o.legs;
          finish = (top ? o.camoTop : kind === "marksman" || kind === "rifle") ? 1 : 0.65;
        } else if (key === "gear") {
          if (y > 1.36 && x > -0.08 && z < -0.15) tone = "#7d7866";
          if (y < 0.62) {
            tone = "#1b1c1d";
            finish = 0.45;
          }
        } else if (key === "head") {
          // skin covers the front of the head; hair only on top, back and sides
          const face = y > 1.58 && y < 1.74 && z < -0.045 && Math.abs(x) < 0.075;
          const pupil = Math.abs(Math.abs(x) - 0.03) < 0.016 && y > 1.688 && y < 1.712 && z < -0.085;
          tone = pupil ? "#14100c" : face ? o.skin : kind === "rusher" ? "#2c2926" : "#2a2c2d";
          finish = pupil ? 0.1 : face ? 0.65 : 0.6;
        } else if (key === "goggles") {
          tone = z < -0.075 ? "#0a0c10" : "#1d1e1f";
          finish = 0;
        } else if (key === "helmet") {
          tone = Math.abs(x) > 0.09 && y < 1.71 ? "#1c1d1e" : z < -0.128 && y > 1.8 ? "#141516" : o.hat;
          finish = 0.62;
        } else if (key === "hood") {
          tone = o.top;
          finish = 0.65;
        } else if (key === "visor") {
          const slot = z < -0.13 && y > 1.683 && y < 1.722;
          tone = slot ? "#06080a" : o.hat;
          finish = slot ? 0 : 0.55;
        } else if (key === "cap") {
          tone = z < -0.17 && y < 1.72 ? "#1d1e20" : o.hat;
          finish = 0.65;
        } else if (key === "beret") {
          tone = o.hat;
          finish = 0.75;
        } else if (key === "balaclava") {
          tone = o.hat;
          finish = 0.7;
        } else if (key === "armour") {
          tone = "#434743";
          finish = 0.5;
        } else {
          tone = y > 0.6 ? "#26282a" : y < 0.022 ? "#0e0e0e" : "#38322a";
          finish = 0.55;
        }
        C.set(tone).multiplyScalar(b.ao[i]);
        pos.push(x, y, z);
        nrm.push(b.nrm[i * 3], b.nrm[i * 3 + 1], b.nrm[i * 3 + 2]);
        col.push(C.r, C.g, C.b, finish);
        for (let j = 0; j < 4; j++) {
          si.push(b.bone[i * 4 + j]);
          sw.push(b.weight[i * 4 + j]);
        }
      }
      for (const i of b.idx) idx.push(base + i);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    geo.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(si, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
    geo.setIndex(idx);
    return geo;
  };
  return make;
}

export interface Wardrobe {
  /** one baked geometry per outfit variant of the kind */
  bodies: Record<EnemyKind, THREE.BufferGeometry[]>;
  /** coarser versions for soldiers further away */
  distant: Record<EnemyKind, THREE.BufferGeometry[]>;
  guns: Record<EnemyKind, THREE.BufferGeometry>;
  /** fresh cloth material per soldier, so each spawn can wear a slightly different tint */
  makeCloth: () => THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  /** riot shield carried by shield bearers */
  shield: THREE.BufferGeometry;
  shieldMat: THREE.MeshStandardMaterial;
  /** officer sidearm and service pistol */
  pistol: THREE.BufferGeometry;
  /** heavier sidearm drawn by legged soldiers fighting from the ground */
  eagle: THREE.BufferGeometry;
}

/** Sculpts every outfit up front. Takes a moment, so it reports back between them. */
export async function buildWardrobe(fine: boolean, tick: () => Promise<void>): Promise<Wardrobe> {
  const near = dress(fine ? 1 : 1.5);
  const far = dress(fine ? 1.75 : 2.1);
  const bodies = {} as Record<EnemyKind, THREE.BufferGeometry[]>;
  const distant = {} as Record<EnemyKind, THREE.BufferGeometry[]>;
  for (const k of Object.keys(OUTFITS) as EnemyKind[]) {
    bodies[k] = [];
    distant[k] = [];
    for (let vi = 0; vi < VARIANTS[k].length; vi++) {
      bodies[k].push(near(k, vi));
      distant[k].push(far(k, vi));
      await tick();
    }
  }
  const pistol = buildEnemyRifle("pistol");
  const eagle = buildEnemyRifle("eagle");
  return {
    bodies,
    distant,
    guns: {
      rifle: buildEnemyRifle("rifle"),
      rusher: buildEnemyRifle("shotgun"),
      marksman: buildEnemyRifle("long"),
      heavy: buildEnemyRifle("lmg"),
      shield: buildEnemyRifle("rifle"),
      grenadier: buildEnemyRifle("launcher"),
      officer: pistol,
      pointman: buildEnemyRifle("smg"),
    },
    makeCloth: () => cloth({ roughness: 0.9, metalness: 0 }, { scale: 2.1, bump: 0.005, camo: ["#4c4a33", "#23271d"], rim: 0.55 }),
    metal: enemyGunMaterial(),
    shield: new THREE.BoxGeometry(0.62, 1.1, 0.045),
    shieldMat: new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.7, metalness: 0.15 }),
    pistol,
    eagle,
  };
}

/* ------------------------------------------------------------------ pose */

const v = () => new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const t1 = v();
const t2 = v();
const t3 = v();

/** Matrix from an origin, a unit y axis and a rough x axis. */
function frameXY(out: THREE.Matrix4, o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, s: number) {
  t3.crossVectors(x, y).normalize();
  t2.crossVectors(y, t3);
  const e = out.elements;
  e[0] = t2.x * s;
  e[1] = t2.y * s;
  e[2] = t2.z * s;
  e[4] = y.x * s;
  e[5] = y.y * s;
  e[6] = y.z * s;
  e[8] = t3.x * s;
  e[9] = t3.y * s;
  e[10] = t3.z * s;
  e[12] = o.x;
  e[13] = o.y;
  e[14] = o.z;
}

/** Limb matrix: y along the bone, z towards the pole. */
function frameLimb(out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, pole: THREE.Vector3, s: number) {
  t1.subVectors(b, a).normalize();
  t2.crossVectors(t1, pole);
  frameXY(out, a, t2.normalize(), t1, s);
}

/** Two-bone IK. Moves `end` closer when the target is out of reach. */
function solve(a: THREE.Vector3, end: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, mid: THREE.Vector3) {
  t1.subVectors(end, a);
  const raw = t1.length() || 1e-4;
  const d = clamp(raw, Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.997);
  t1.multiplyScalar(1 / raw);
  if (d !== raw) end.copy(a).addScaledVector(t1, d);
  const c = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  t2.copy(pole).addScaledVector(t1, -pole.dot(t1)).normalize();
  mid.copy(a)
    .addScaledVector(t1, l1 * c)
    .addScaledVector(t2, l1 * Math.sqrt(Math.max(0, 1 - c * c)));
}

export interface Motion {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  /** 0 standing, 1 kneeling */
  crouch: number;
  /** 0 upright, 1 knocked down seated (legged, fighting from the ground) */
  downed: number;
  /** 0 weapon lowered, 1 shouldered */
  aim: number;
  kick: number;
  /** body jolt from being hit, metres */
  jolt: THREE.Vector3;
}

export type HitZone = "head" | "body" | "limb" | "legs";

const RAG_LINKS: [number, number, number][] = [];
{
  const link = (a: number, b: number, k = 1) => RAG_LINKS.push([a, b, k]);
  link(HIP[0], HIP[1]);
  link(SHOULDER[0], SHOULDER[1]);
  for (const a of HIP) for (const b of SHOULDER) link(a, b);
  for (const b of SHOULDER) link(SKULL, b);
  for (const b of HIP) link(SKULL, b, 0.35);
  for (const s of [0, 1]) {
    link(HIP[s], KNEE[s]);
    link(KNEE[s], ANKLE[s]);
    link(SHOULDER[s], ELBOW[s]);
    link(ELBOW[s], HAND[s]);
  }
}
const RAG_R = [0.11, 0.11, 0.075, 0.075, 0.07, 0.07, 0.1, 0.1, 0.06, 0.06, 0.05, 0.05, 0.12];

export class Soldier {
  readonly body: THREE.SkinnedMesh;
  readonly gun: THREE.Mesh;
  /** riot shield mesh, visible only on shield bearers */
  readonly shield: THREE.Mesh;
  readonly j = Array.from({ length: JOINTS }, v);
  readonly muzzle = v();
  readonly aimDir = v();
  readonly chest = v();
  kind: EnemyKind = "rifle";
  limp = false;
  /** true while fighting with the sidearm (legged/down) */
  sidearm = false;
  private bones: THREE.Bone[] = [];
  private phase = Math.random();
  private size = 1;
  private bulk = 1;
  private variant = 0;
  private clothMat: THREE.MeshStandardMaterial;
  private prev = Array.from({ length: JOINTS }, v);
  private rod = [v(), v(), v(), v()];
  private clock = 0;
  private still = 0;
  private cr = v();
  private up = v();
  private hf = v();
  private hr = v();
  private pelvis = v();

  constructor(private w: Wardrobe) {
    const inv: THREE.Matrix4[] = [];
    const rest = REST.map((p) => new THREE.Vector3(...p));
    const back = new THREE.Vector3(0, 0, 1);
    const front = new THREE.Vector3(0, 0, -1);
    const X = new THREE.Vector3(1, 0, 0);
    const m = Array.from({ length: BONES }, () => new THREE.Matrix4());
    frameXY(m[PELVIS], rest[0].clone().lerp(rest[1], 0.5), X, Y, 1);
    frameXY(m[CHEST], rest[6].clone().lerp(rest[7], 0.5), X, Y, 1);
    frameXY(m[HEAD], rest[SKULL], X, Y, 1);
    for (const s of [0, 1]) {
      frameLimb(m[UARM[s]], rest[SHOULDER[s]], rest[ELBOW[s]], back, 1);
      frameLimb(m[FARM[s]], rest[ELBOW[s]], rest[HAND[s]], back, 1);
      frameLimb(m[THIGH[s]], rest[HIP[s]], rest[KNEE[s]], front, 1);
      frameLimb(m[SHIN[s]], rest[KNEE[s]], rest[ANKLE[s]], front, 1);
      frameXY(m[FOOT[s]], rest[ANKLE[s]], X, Y, 1);
    }
    for (let i = 0; i < BONES; i++) {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      b.matrixWorldAutoUpdate = false;
      this.bones.push(b);
      inv.push(m[i].clone().invert());
    }
    this.clothMat = w.makeCloth();
    this.body = new THREE.SkinnedMesh(w.bodies.rifle[0], this.clothMat);
    this.body.bind(new THREE.Skeleton(this.bones, inv), new THREE.Matrix4());
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.boundingSphere = new THREE.Sphere(v(), 1.5);
    this.gun = new THREE.Mesh(w.guns.rifle, w.metal);
    this.gun.castShadow = true;
    this.gun.matrixAutoUpdate = false;
    this.shield = new THREE.Mesh(w.shield, w.shieldMat);
    this.shield.castShadow = true;
    this.shield.matrixAutoUpdate = false;
    this.shield.visible = false;
  }

  outfit(kind: EnemyKind) {
    this.kind = kind;
    this.sidearm = false;
    this.variant = Math.floor(Math.random() * this.w.bodies[kind].length);
    this.body.geometry = this.w.bodies[kind][this.variant];
    this.gun.geometry = this.w.guns[kind];
    const base = kind === "heavy" ? 1.09 : kind === "rusher" ? 0.94 : kind === "shield" ? 1.03 : kind === "officer" ? 1.01 : kind === "pointman" ? 0.97 : kind === "marksman" ? 1.06 : 1;
    this.size = base * rand(0.965, 1.045);
    this.bulk = OUTFITS[kind].bulk;
    this.clothMat.color.setRGB(rand(0.8, 1.1), rand(0.82, 1.08), rand(0.8, 1.1));
    this.limp = false;
    this.still = 0;
    this.show(true);
  }

  show(on: boolean) {
    this.body.visible = this.gun.visible = on;
    this.shield.visible = on && this.kind === "shield" && !this.limp && !this.sidearm;
  }

  /** Draws (or holsters) the sidearm; a legged shield bearer drops the plate. */
  armPistol(on: boolean) {
    this.sidearm = on;
    this.gun.geometry = on ? this.w.pistol : this.w.guns[this.kind];
    if (on) this.shield.visible = false;
  }

  /** Legged enemies draw the heavier Desert Eagle rather than the officer's P2. */
  armEagle() {
    this.sidearm = true;
    this.gun.geometry = this.w.eagle;
    this.shield.visible = false;
  }

  /** Hides the held mesh once the separate world pickup has been spawned. */
  releaseWeapon() {
    this.gun.visible = false;
  }

  /** Swaps to the lighter mesh when far from the eye. */
  detail(distance: number) {
    const g = (distance > 17 ? this.w.distant : this.w.bodies)[this.kind][this.variant];
    if (this.body.geometry !== g) this.body.geometry = g;
  }

  /** Works out every joint for this frame from how the soldier is moving and aiming. */
  pose(m: Motion, dt: number) {
    const s = this.size;
    const { pos, vel, yaw, pitch, crouch, aim } = m;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const speed = Math.hypot(vel.x, vel.z);
    const vf = vel.x * fx + vel.z * fz;
    const vr = vel.x * -fz + vel.z * fx;
    const move = smooth(0.12, 0.9, speed);
    const run = smooth(2.3, 4.3, speed);
    const stride = lerp(1.28, 2.45, run) * s;
    this.phase = (this.phase + (speed * dt) / stride) % 1;
    const duty = lerp(0.6, 0.38, run);
    const reach = stride * duty * 0.96;
    let ang = Math.atan2(vr, vf);
    if (Math.abs(ang) > 1.75) ang -= Math.sign(ang) * Math.PI;
    const hy = yaw - clamp(ang * 0.6, -0.8, 0.8) * move - aim * (1 - move) * 0.42;
    const hf = this.hf.set(-Math.sin(hy), 0, -Math.cos(hy));
    const hr = this.hr.set(-hf.z, 0, hf.x);
    const mx = speed > 0.05 ? vel.x / speed : 0;
    const mz = speed > 0.05 ? vel.z / speed : 0;

    const bob = Math.cos(this.phase * TAU * 2) * lerp(0.014, 0.036, run) * move;
    // knocked down: pelvis drops to sitting height on the ground
    const baseH = lerp(lerp(0.94, 0.56, crouch), 0.32, m.downed);
    const h = (baseH - move * 0.05 * (1 - crouch) - run * 0.03 + bob) * s;
    const P = this.pelvis.set(pos.x, pos.y + h, pos.z).addScaledVector(hf, -0.09 * crouch * s).addScaledVector(m.jolt, 0.35);
    const J = this.j;
    J[0].copy(P).addScaledVector(hr, -0.095 * s);
    J[1].copy(P).addScaledVector(hr, 0.095 * s);

    const toe = [0, 0];
    for (const i of [0, 1]) {
      const side = i ? 1 : -1;
      const p = (this.phase + (i ? 0.5 : 0)) % 1;
      let along = 0;
      let lift = 0;
      let roll = 0;
      if (p < duty) {
        const t = p / duty;
        along = (0.5 - t) * reach;
        roll = smooth(0.62, 1, t) * 0.55;
      } else {
        const t = (p - duty) / (1 - duty);
        along = (-0.5 + t * t * (3 - 2 * t)) * reach;
        lift = Math.sin(Math.PI * Math.pow(t, 0.8)) * lerp(0.09, 0.3, run);
        roll = (1 - t) * lerp(0.65, 1.25, run);
      }
      const plant = (i ? -1 : 1) * lerp(0.13, 0.27, crouch) * (1 - move);
      const heel = i ? crouch * (1 - move) * 0.75 : 0;
      toe[i] = roll * move + heel;
      const f = J[ANKLE[i]];
      f.set(pos.x, pos.y + (0.1 + lift * move + Math.sin(toe[i]) * 0.1) * s, pos.z);
      f.addScaledVector(hr, side * lerp(0.115, 0.09, run) * s).addScaledVector(hf, plant * s);
      f.x += mx * along * move;
      f.z += mz * along * move;
      if (m.downed > 0) {
        // seated: legs stretched forward, feet flat on the ground
        const seat = v().copy(m.pos).addScaledVector(hf, 0.55 * s).addScaledVector(hr, side * 0.22 * s);
        seat.y = m.pos.y + 0.06 * s;
        f.lerp(seat, m.downed);
        toe[i] = lerp(toe[i], 0.12, m.downed);
      }
    }
    for (const i of [0, 1]) {
      const side = i ? 1 : -1;
      const pole = v().copy(hf).addScaledVector(hr, side * lerp(0.16, 0.34, crouch));
      if (m.downed > 0) pole.lerp(v().copy(hf).addScaledVector(Y, 0.35).normalize(), m.downed);
      solve(J[HIP[i]], J[ANKLE[i]], THIGH_L * s, SHIN_L * s, pole, J[KNEE[i]]);
    }

    const lean = (0.07 + run * 0.24 + crouch * 0.24 + aim * 0.07) * (1 - m.downed * 0.75);
    const up = this.up.set(0, Math.cos(lean), 0).addScaledVector(hf.clone().set(fx, 0, fz), Math.sin(lean)).normalize();
    const C = this.chest.copy(P).addScaledVector(up, 0.505 * s).add(m.jolt);
    const by = yaw - (0.1 + aim * 0.5) + Math.sin(this.phase * TAU) * 0.13 * run;
    const cr = this.cr.set(Math.cos(by), 0, -Math.sin(by));
    J[6].copy(C).addScaledVector(cr, -0.185 * s);
    J[7].copy(C).addScaledVector(cr, 0.185 * s);
    J[7].y += aim * 0.02 * s;

    // weapon: shouldered along the aim line, or carried low across the body
    const ad = this.aimDir.set(fx * Math.cos(pitch), Math.sin(pitch), fz * Math.cos(pitch));
    const grip = v().copy(J[7]).addScaledVector(ad, (0.33 - m.kick * 0.035) * s).addScaledVector(cr, -0.05 * s);
    grip.y -= 0.012 * s;
    const sway = Math.sin(this.phase * TAU) * 0.04 * move;
    const low = v().copy(C);
    low.x += fx * 0.2 * s + -fz * (0.1 + sway) * s;
    low.y -= (0.3 - Math.abs(sway) * 0.5) * s;
    low.z += fz * 0.2 * s + fx * (0.1 + sway) * s;
    grip.lerp(low, 1 - aim);
    const dir = v().set(fx * 0.62 + fz * 0.52, -0.5, fz * 0.62 - fx * 0.52).normalize();
    dir.lerp(ad, aim);
    dir.y += m.kick * 0.04;
    dir.normalize();
    this.holdGun(grip, dir, s);
    const e = this.gun.matrix.elements;
    const gx = v().set(e[0], e[1], e[2]).normalize();
    const gy = v().set(e[4], e[5], e[6]).normalize();
    J[11].copy(grip).addScaledVector(gy, -0.05 * s).addScaledVector(dir, -0.058 * s).addScaledVector(gx, 0.018 * s);
    J[10].copy(grip).addScaledVector(dir, 0.215 * s).addScaledVector(gy, -0.022 * s).addScaledVector(gx, -0.028 * s);
    const er = v().copy(cr).multiplyScalar(0.75);
    er.y -= 0.8;
    solve(J[7], J[11], UPPER_L * s, FORE_L * s, er, J[9]);
    const el = v().copy(cr).multiplyScalar(-0.4);
    el.y -= 1;
    solve(J[6], J[10], UPPER_L * s, FORE_L * s, el, J[8]);

    const H = J[SKULL];
    H.copy(C).addScaledVector(up, 0.15 * s);
    H.y += 0.078 * s;
    H.x += (fx * (0.02 + aim * 0.03) + cr.x * aim * 0.03) * s;
    H.z += (fz * (0.02 + aim * 0.03) + cr.z * aim * 0.03) * s;
    H.addScaledVector(m.jolt, 0.6);

    // matrices
    const b = this.bones;
    const mid = v().copy(up).lerp(Y, 0.5).normalize();
    frameXY(b[PELVIS].matrixWorld, P, hr, mid, s);
    frameXY(b[CHEST].matrixWorld, C, cr, up, s);
    const hx = v().set(-fz, -0.16 * aim, fx).normalize();
    const hu = v().set(-fx * Math.sin(pitch) - fz * 0.16 * aim, Math.cos(pitch), -fz * Math.sin(pitch) + fx * 0.16 * aim).normalize();
    frameXY(b[HEAD].matrixWorld, H, hx, hu, s);
    for (const i of [0, 1]) {
      const pole = i ? er : el;
      frameLimb(b[UARM[i]].matrixWorld, J[SHOULDER[i]], J[ELBOW[i]], pole, s);
      frameLimb(b[FARM[i]].matrixWorld, J[ELBOW[i]], J[HAND[i]], pole, s);
      const k = v().copy(hf).addScaledVector(hr, (i ? 1 : -1) * 0.12);
      frameLimb(b[THIGH[i]].matrixWorld, J[HIP[i]], J[KNEE[i]], k, s);
      frameLimb(b[SHIN[i]].matrixWorld, J[KNEE[i]], J[ANKLE[i]], k, s);
      const a = toe[i];
      const fu = v().copy(Y).multiplyScalar(Math.cos(a)).addScaledVector(hf, Math.sin(a));
      frameXY(b[FOOT[i]].matrixWorld, J[ANKLE[i]], hr, fu, s);
    }
    // riot shield rides in front of the chest, top tilted back a touch
    if (this.shield.visible && !m.downed) {
      const c = v().copy(C).addScaledVector(hf, 0.5 * s).addScaledVector(hr, -0.06 * s);
      c.y = m.pos.y + (0.82 - crouch * 0.12) * s;
      const su = v().copy(up).addScaledVector(hf, -0.16).normalize();
      frameXY(this.shield.matrix, c, hr, su, s);
      this.shield.matrixWorldNeedsUpdate = true;
    }
    this.finish(P);
  }

  private holdGun(o: THREE.Vector3, dir: THREE.Vector3, s: number) {
    const x = v().crossVectors(dir, Y).normalize();
    const y = v().crossVectors(x, dir);
    const m = this.gun.matrix;
    m.makeBasis(x, y, v().copy(dir).negate());
    m.scale(v().set(s, s, s));
    m.setPosition(o);
    this.gun.matrixWorldNeedsUpdate = true;
    const len = this.sidearm ? 0.29 : this.kind === "marksman" ? 0.69 : this.kind === "rusher" ? 0.48 : this.kind === "grenadier" ? 0.46 : this.kind === "pointman" ? 0.45 : 0.53;
    this.muzzle.copy(o).addScaledVector(dir, len * s).addScaledVector(y, 0.048 * s);
  }

  private finish(c: THREE.Vector3) {
    const b = this.body.boundingSphere!;
    b.center.copy(c);
    b.center.y += 0.05;
  }

  /** Nearest hit on the body along a unit ray. */
  hit(o: THREE.Vector3, d: THREE.Vector3, max: number): { t: number; zone: HitZone; joint: number } | null {
    const J = this.j;
    const s = this.size;
    const rb = this.bulk;
    const c = this.pelvis;
    const px = c.x - o.x;
    const py = c.y - o.y;
    const pz = c.z - o.z;
    const along = px * d.x + py * d.y + pz * d.z;
    if (along < -1.4 || along > max + 1.4) return null;
    if (px * px + py * py + pz * pz - along * along > 1.7) return null;
    let t = max;
    let zone: HitZone | null = null;
    let joint = 0;
    const cap = (a: THREE.Vector3, b: THREE.Vector3, r: number, z: HitZone, q: number) => {
      const k = rayCapsule(o, d, a, b, r * s);
      if (k >= 0 && k < t) {
        t = k;
        zone = z;
        joint = q;
      }
    };
    const top = v().copy(J[SKULL]);
    top.y += 0.045 * s;
    cap(J[SKULL], top, 0.128, "head", SKULL);
    // torso and limbs widen with the baked bulk; the head stays the same size
    cap(this.pelvis, this.chest, 0.195 * rb, "body", SHOULDER[0]);
    cap(J[6], J[7], 0.105 * rb, "body", SHOULDER[1]);
    for (const i of [0, 1]) {
      cap(J[HIP[i]], J[KNEE[i]], 0.092 * rb, "legs", KNEE[i]);
      cap(J[KNEE[i]], J[ANKLE[i]], 0.078 * rb, "legs", ANKLE[i]);
      cap(J[SHOULDER[i]], J[ELBOW[i]], 0.068 * rb, "limb", ELBOW[i]);
      cap(J[ELBOW[i]], J[HAND[i]], 0.062 * rb, "limb", HAND[i]);
    }
    return zone ? { t, zone, joint } : null;
  }

  /* -------------------------------------------------------------- ragdoll */

  /** Lets go of the pose. The body keeps its motion and takes a shove at one joint. */
  collapse(vel: THREE.Vector3, joint: number, push: THREE.Vector3, spread = 0) {
    this.limp = true;
    this.shield.visible = false; // dropped with the body
    this.clock = 0;
    this.still = 0;
    const dt = 1 / 60;
    for (let i = 0; i < JOINTS; i++) {
      const p = this.prev[i].copy(this.j[i]);
      p.addScaledVector(vel, -dt * 0.8);
      const d = this.j[i].distanceTo(this.j[joint]);
      p.addScaledVector(push, -dt * Math.exp(-d * (spread ? 0.6 : 2.6)));
    }
    const e = this.gun.matrix.elements;
    const s = this.size;
    const [a, b, pa, pb] = this.rod;
    a.set(e[12] + e[8] * 0.28, e[13] + e[9] * 0.28, e[14] + e[10] * 0.28);
    b.copy(this.muzzle);
    pa.copy(a).addScaledVector(push, -dt * 0.35).addScaledVector(vel, -dt);
    pb.copy(b).addScaledVector(push, -dt * 0.2).addScaledVector(vel, -dt);
    pb.y -= 0.012 * s;
  }

  /** Extra shove for bodies already on the ground, from later shots or blasts. */
  shove(joint: number, push: THREE.Vector3) {
    this.still = 0;
    for (let i = 0; i < JOINTS; i++) this.prev[i].addScaledVector(push, (-1 / 60) * Math.exp(-this.j[i].distanceTo(this.j[joint]) * 2.6));
  }

  tumble(dt: number, phys: Physics) {
    if (this.still < 0.7) {
      this.clock = Math.min(this.clock + dt, 0.07);
      while (this.clock >= 1 / 60) {
        this.clock -= 1 / 60;
        this.physics(phys);
      }
    }
    this.drape();
  }

  private physics(phys: Physics) {
    const J = this.j;
    const s = this.size;
    const g = -9.8 / 3600;
    let motion = 0;
    for (let i = 0; i < JOINTS; i++) {
      const p = J[i];
      const q = this.prev[i];
      const dx = clamp((p.x - q.x) * 0.988, -0.3, 0.3);
      const dy = clamp((p.y - q.y) * 0.988, -0.3, 0.3);
      const dz = clamp((p.z - q.z) * 0.988, -0.3, 0.3);
      q.copy(p);
      p.x += dx;
      p.y += dy + g;
      p.z += dz;
      motion += Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    }
    const [a, b, pa, pb] = this.rod;
    for (const [p, q] of [
      [a, pa],
      [b, pb],
    ]) {
      const dx = (p.x - q.x) * 0.985;
      const dy = (p.y - q.y) * 0.985;
      const dz = (p.z - q.z) * 0.985;
      q.copy(p);
      p.set(p.x + dx, p.y + dy + g, p.z + dz);
    }
    const pull = (p: THREE.Vector3, q: THREE.Vector3, len: number, k: number) => {
      t1.subVectors(q, p);
      const d = t1.length() || 1e-5;
      t1.multiplyScalar(((d - len) / d) * 0.5 * k);
      p.add(t1);
      q.sub(t1);
    };
    const fwd = v();
    for (let it = 0; it < 7; it++) {
      for (const [p, q, k] of RAG_LINKS) pull(J[p], J[q], span(p, q) * s, k);
      // knees and elbows only fold one way, and never flat
      fwd.subVectors(J[1], J[0]);
      t2.copy(J[6]).add(J[7]).sub(J[0]).sub(J[1]);
      fwd.cross(t2).normalize().negate();
      for (const i of [0, 1]) {
        const hip = J[HIP[i]];
        const knee = J[KNEE[i]];
        const ank = J[ANKLE[i]];
        t1.copy(hip).add(ank).multiplyScalar(0.5);
        const bend = (knee.x - t1.x) * fwd.x + (knee.y - t1.y) * fwd.y + (knee.z - t1.z) * fwd.z;
        if (bend < 0.02) {
          knee.addScaledVector(fwd, (0.02 - bend) * 0.4);
          ank.addScaledVector(fwd, (bend - 0.02) * 0.3);
        }
        if (hip.distanceTo(ank) < 0.36 * s) pull(hip, ank, 0.36 * s, 0.5);
        if (J[SHOULDER[i]].distanceTo(J[HAND[i]]) < 0.2 * s) pull(J[SHOULDER[i]], J[HAND[i]], 0.2 * s, 0.5);
      }
      pull(a, b, 0.8 * s, 1);
      if (it % 3 !== 2) continue;
      for (let i = 0; i < JOINTS; i++) this.ground(J[i], this.prev[i], RAG_R[i] * s, phys, 0.42);
      this.ground(a, pa, 0.035, phys, 0.3);
      this.ground(b, pb, 0.025, phys, 0.3);
    }
    this.still = motion < 0.05 ? this.still + 1 / 60 : 0;
  }

  private ground(p: THREE.Vector3, q: THREE.Vector3, r: number, phys: Physics, grip: number) {
    const base = p.y - r;
    p.y = base;
    phys.resolve(p, r, r * 2, 0.16);
    p.y = base + r;
    const f = phys.floor(p.x, p.z, 0.02, p.y + 0.12) + r;
    if (p.y < f) {
      p.y = f;
      q.x = lerp(q.x, p.x, grip);
      q.z = lerp(q.z, p.z, grip);
      q.y = lerp(q.y, p.y, 0.8);
    }
  }

  /** Skins the body over the loose joints. */
  private drape() {
    const J = this.j;
    const b = this.bones;
    const s = this.size;
    const P = this.pelvis.copy(J[0]).lerp(J[1], 0.5);
    const C = this.chest.copy(J[6]).lerp(J[7], 0.5);
    const up = this.up.subVectors(C, P).normalize();
    const hr = this.hr.subVectors(J[1], J[0]).normalize();
    const cr = this.cr.subVectors(J[7], J[6]).normalize();
    const pz = v().crossVectors(hr, up).normalize();
    const front = v().copy(pz).negate();
    frameXY(b[PELVIS].matrixWorld, P, hr, up, s);
    frameXY(b[CHEST].matrixWorld, C, cr, up, s);
    const hu = v().subVectors(J[SKULL], C).normalize();
    frameXY(b[HEAD].matrixWorld, J[SKULL], cr, hu, s);
    const bent = v().copy(pz).addScaledVector(up, -0.4);
    for (const i of [0, 1]) {
      frameLimb(b[UARM[i]].matrixWorld, J[SHOULDER[i]], J[ELBOW[i]], bent, s);
      frameLimb(b[FARM[i]].matrixWorld, J[ELBOW[i]], J[HAND[i]], bent, s);
      frameLimb(b[THIGH[i]].matrixWorld, J[HIP[i]], J[KNEE[i]], front, s);
      frameLimb(b[SHIN[i]].matrixWorld, J[KNEE[i]], J[ANKLE[i]], front, s);
      const leg = v().subVectors(J[KNEE[i]], J[ANKLE[i]]).normalize();
      frameXY(b[FOOT[i]].matrixWorld, J[ANKLE[i]], hr, leg.addScaledVector(front, -0.35).normalize(), s);
    }
    const [q, w] = this.rod;
    const dir = v().subVectors(w, q).normalize();
    const flat = Math.abs(dir.y) > 0.95 ? hr : Y;
    const side = v().crossVectors(dir, flat).normalize();
    // lying weapons rest on their side
    const m = this.gun.matrix;
    m.makeBasis(v().crossVectors(side, dir), side, v().copy(dir).negate());
    m.scale(v().set(s, s, s));
    m.setPosition(v().copy(q).addScaledVector(dir, 0.28 * s));
    this.gun.matrixWorldNeedsUpdate = true;
    this.finish(P);
  }

  /** Lowers a settled body out of sight. */
  sink(dy: number) {
    for (const p of this.j) p.y -= dy;
    for (const p of this.rod) p.y -= dy;
  }
}

/** Ray against a capsule; returns distance or -1. */
export function rayCapsule(o: THREE.Vector3, d: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const bax = b.x - a.x;
  const bay = b.y - a.y;
  const baz = b.z - a.z;
  const oax = o.x - a.x;
  const oay = o.y - a.y;
  const oaz = o.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * d.x + bay * d.y + baz * d.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = d.x * oax + d.y * oay + d.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const qa = baba - bard * bard;
  let qb = baba * rdoa - baoa * bard;
  let qc = baba * oaoa - baoa * baoa - r * r * baba;
  let h = qb * qb - qa * qc;
  if (h >= 0 && qa > 1e-9) {
    const t = (-qb - Math.sqrt(h)) / qa;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t;
    const k = y <= 0;
    const cx = k ? oax : o.x - b.x;
    const cy = k ? oay : o.y - b.y;
    const cz = k ? oaz : o.z - b.z;
    qb = d.x * cx + d.y * cy + d.z * cz;
    qc = cx * cx + cy * cy + cz * cz - r * r;
    h = qb * qb - qc;
    if (h > 0) return -qb - Math.sqrt(h);
  }
  return -1;
}

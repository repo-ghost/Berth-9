import * as THREE from "three";
import { buildArms, gripFrame, type Arms } from "./arms";
import { buildCarbine, buildEagle, buildFrag, buildPistol, enemyGunMaterial, type GunExtras, type Weapon } from "./gun";
import { BASE_EAGLE, type EagleLoadout } from "./eagle";
import type { CarbineLoadout, PistolLoadout } from "./gun-loadouts";
import { clamp, damp, lerp, smooth, Spring, TAU } from "./math";
import { plain } from "./materials";
import { GUN_DEPTH } from "./post";

type Pose = [number, number, number, number, number, number];
/** time, then offset x y z and turn x y z */
type Key = [number, number, number, number, number, number, number];
type Track = Key[];

const Zero: Pose = [0, 0, 0, 0, 0, 0];

function sample(track: Track, t: number, out: Pose, continuous = false): Pose {
  if (t <= track[0][0]) return copy(track[0], out);
  const last = track[track.length - 1];
  if (t >= last[0]) return copy(last, out);
  let i = 1;
  while (track[i][0] < t) i++;
  const a = track[i - 1];
  const b = track[i];
  if (!continuous) {
    const k = smooth(a[0], b[0], t);
    for (let j = 0; j < 6; j++) out[j] = lerp(a[j + 1], b[j + 1], k);
    return out;
  }
  // Catmull-Rom tangents: velocity carries through keys instead of stopping at
  // each one — the difference between a spline swing and a stop-start slide
  const prev = track[i - 2] ?? a;
  const next = track[i + 1] ?? b;
  const span = b[0] - a[0];
  const u = (t - a[0]) / span;
  const u2 = u * u;
  const u3 = u2 * u;
  for (let j = 0; j < 6; j++) {
    const p0 = a[j + 1];
    const p1 = b[j + 1];
    const m0 = ((p1 - prev[j + 1]) / (b[0] - prev[0])) * span;
    const m1 = ((next[j + 1] - p0) / (next[0] - a[0])) * span;
    out[j] = (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1;
  }
  return out;
}
const copy = (k: Key, out: Pose) => {
  for (let j = 0; j < 6; j++) out[j] = k[j + 1];
  return out;
};

export type Cue = "magOut" | "magIn" | "bolt" | "slide" | "cloth" | "pin" | "throw" | "swing" | "strike";

interface Clip {
  length: number;
  gun: Track;
  left?: Track;
  cues: [number, Cue][];
  /** when the magazine is held, and when it is out of sight */
  held?: [number, number][];
  hidden?: [number, number];
  drop?: number;
  /** when a locked-back action slams home */
  release?: number;
  /** interval during which the slide is held back independently of ammo state */
  locked?: [number, number];
  /** continuous-velocity spline interpolation instead of per-segment easing */
  smooth?: boolean;
}

const SEAT: Key = [0, -0.012, -0.125, 0.19, 0.55, 0.1, 0.1];
const seat = (t: number, dy = 0): Key => [t, SEAT[1], SEAT[2] + dy, SEAT[3], SEAT[4], SEAT[5], SEAT[6]];
const rest = (t: number): Key => [t, 0, 0, 0, 0, 0, 0];
const PSEAT: Key = [0, -0.012, -0.075, 0.03, 0.1, 0.1, 0];
const pseat = (t: number, dy = 0): Key => [t, PSEAT[1], PSEAT[2] + dy, PSEAT[3], PSEAT[4], PSEAT[5], PSEAT[6]];

const CLIPS = {
  carbine: {
    length: 2.05,
    gun: [rest(0), [0.3, -0.015, 0.028, 0.012, 0.14, 0.2, -0.38], [0.44, -0.015, 0.032, 0.012, 0.17, 0.2, -0.4], [0.64, -0.02, 0.02, 0.015, 0.11, 0.23, -0.45], [1.1, -0.015, 0.03, 0.01, 0.16, 0.22, -0.42], [1.24, -0.015, 0.047, 0.006, 0.22, 0.2, -0.4], [1.36, -0.015, 0.031, 0.01, 0.15, 0.2, -0.4], [1.62, -0.008, 0.01, 0, 0.06, 0.08, -0.15], rest(2.05)],
    left: [rest(0), seat(0.28), seat(0.42), [0.66, -0.06, -0.36, 0.25, 0.7, 0.2, 0.1], [0.84, -0.08, -0.42, 0.27, 0.7, 0.2, 0.1], [1.1, -0.02, -0.2, 0.205, 0.55, 0.1, 0.1], seat(1.25), seat(1.36, 0.008), [1.5, -0.04, -0.15, 0.15, 0.4, 0.1, 0.1], rest(1.9)],
    cues: [[0.05, "cloth"], [0.4, "magOut"], [1.22, "magIn"], [1.5, "cloth"]],
    held: [[0.42, 0.74], [0.8, 1.25]],
    hidden: [0.74, 0.8],
  } as Clip,
  carbineEmpty: {
    length: 2.6,
    gun: [rest(0), [0.3, -0.015, 0.028, 0.012, 0.14, 0.2, -0.38], [0.44, -0.015, 0.032, 0.012, 0.17, 0.2, -0.4], [0.64, -0.02, 0.02, 0.015, 0.11, 0.23, -0.45], [1.1, -0.015, 0.03, 0.01, 0.16, 0.22, -0.42], [1.24, -0.015, 0.047, 0.006, 0.22, 0.2, -0.4], [1.36, -0.015, 0.031, 0.01, 0.15, 0.2, -0.4], [1.68, -0.01, 0.03, 0.01, 0.13, 0.3, -0.3], [1.78, -0.01, 0.03, 0.01, 0.13, 0.3, -0.3], [1.83, 0.004, 0.026, 0.02, 0.1, 0.22, -0.22], [2.05, -0.004, 0.014, 0.006, 0.06, 0.12, -0.14], rest(2.55)],
    left: [rest(0), seat(0.28), seat(0.42), [0.66, -0.06, -0.36, 0.25, 0.7, 0.2, 0.1], [0.84, -0.08, -0.42, 0.27, 0.7, 0.2, 0.1], [1.1, -0.02, -0.2, 0.205, 0.55, 0.1, 0.1], seat(1.25), seat(1.36, 0.008), [1.52, -0.07, -0.1, 0.22, 0.3, 0.1, 0.2], [1.72, -0.062, -0.035, 0.275, 0.2, 0, 0.3], [1.8, -0.04, -0.026, 0.278, 0.16, 0, 0.3], [1.98, -0.07, -0.05, 0.2, 0.1, 0, 0.2], rest(2.4)],
    cues: [[0.05, "cloth"], [0.4, "magOut"], [1.22, "magIn"], [1.8, "bolt"], [2, "cloth"]],
    held: [[0.42, 0.74], [0.8, 1.25]],
    hidden: [0.74, 0.8],
    release: 1.8,
  } as Clip,
  pistol: {
    length: 1.6,
    gun: [rest(0), [0.24, -0.03, 0.04, 0.02, 0.22, 0.24, -0.5], [0.86, -0.03, 0.045, 0.02, 0.25, 0.24, -0.5], [1.0, -0.03, 0.062, 0.016, 0.32, 0.23, -0.47], [1.12, -0.028, 0.044, 0.02, 0.24, 0.22, -0.44], [1.55, 0, 0, 0, 0, 0, 0]],
    left: [rest(0), [0.22, -0.06, -0.1, 0.05, 0, 0.1, 0], [0.5, -0.09, -0.36, 0.1, 0.2, 0.2, 0], [0.7, -0.08, -0.34, 0.1, 0.2, 0.2, 0], [0.92, -0.02, -0.15, 0.045, 0.1, 0.1, 0], pseat(1.0), pseat(1.1, -0.006), rest(1.45)],
    cues: [[0.04, "cloth"], [0.2, "magOut"], [0.98, "magIn"]],
    held: [[0.62, 1.0]],
    hidden: [0.5, 0.62],
    drop: 0.2,
  } as Clip,
  pistolEmpty: {
    length: 1.85,
    gun: [rest(0), [0.24, -0.03, 0.04, 0.02, 0.22, 0.24, -0.5], [0.86, -0.03, 0.045, 0.02, 0.25, 0.24, -0.5], [1.0, -0.03, 0.062, 0.016, 0.32, 0.23, -0.47], [1.12, -0.028, 0.044, 0.02, 0.24, 0.22, -0.44], [1.34, -0.01, 0.02, 0.01, 0.12, 0.1, -0.2], [1.4, -0.01, 0.014, 0.026, 0.05, 0.1, -0.18], [1.8, 0, 0, 0, 0, 0, 0]],
    left: [rest(0), [0.22, -0.06, -0.1, 0.05, 0, 0.1, 0], [0.5, -0.09, -0.36, 0.1, 0.2, 0.2, 0], [0.7, -0.08, -0.34, 0.1, 0.2, 0.2, 0], [0.92, -0.02, -0.15, 0.045, 0.1, 0.1, 0], pseat(1.0), pseat(1.1, -0.006), rest(1.36)],
    cues: [[0.04, "cloth"], [0.2, "magOut"], [0.98, "magIn"], [1.38, "slide"]],
    held: [[0.62, 1.0]],
    hidden: [0.5, 0.62],
    drop: 0.2,
    release: 1.38,
  } as Clip,
  // Desert Eagle: deliberate two-hand reload, with a full old-mag removal and a firm fresh-mag seat.
  eagle: {
    length: 2.12,
    smooth: true,
    gun: [rest(0), [0.16, -0.018, 0.018, 0.008, 0.08, 0.13, -0.2], [0.42, -0.032, 0.052, 0.018, 0.27, 0.24, -0.48], [0.68, -0.036, 0.065, 0.018, 0.32, 0.22, -0.5], [0.96, -0.028, 0.06, 0.016, 0.3, 0.18, -0.45], [1.22, -0.022, 0.044, 0.01, 0.23, 0.15, -0.34], [1.54, -0.018, 0.035, 0.006, 0.17, 0.12, -0.28], [1.78, -0.01, 0.018, 0.003, 0.09, 0.06, -0.13], [2.12, 0, 0, 0, 0, 0, 0]],
    left: [rest(0), [0.18, -0.04, -0.07, 0.035, 0.05, 0.08, 0.02], [0.39, -0.075, -0.23, 0.11, 0.17, 0.18, 0.06], [0.55, -0.09, -0.36, 0.14, 0.24, 0.2, 0.08], [0.82, -0.09, -0.39, 0.16, 0.27, 0.18, 0.1], [0.98, -0.12, -0.28, 0.11, 0.35, 0.25, 0.14], [1.12, -0.16, -0.13, 0.07, 0.4, 0.3, 0.16], [1.3, -0.1, -0.28, 0.12, 0.23, 0.17, 0.08], [1.48, -0.06, -0.34, 0.12, 0.18, 0.14, 0.06], [1.62, -0.04, -0.25, 0.09, 0.12, 0.1, 0.03], [1.82, -0.02, -0.12, 0.04, 0.06, 0.06, 0.02], rest(2.08)],
    cues: [[0.04, "cloth"], [0.52, "magOut"], [1.02, "cloth"], [1.52, "magIn"], [1.94, "cloth"]],
    held: [[0.48, 0.92], [1.34, 1.62]],
    hidden: [0.92, 1.34],
  } as Clip,
  // Empty reload keeps the slide locked open while the new magazine is seated, then racks it home.
  eagleEmpty: {
    length: 2.5,
    smooth: true,
    gun: [rest(0), [0.16, -0.018, 0.018, 0.008, 0.08, 0.13, -0.2], [0.42, -0.032, 0.052, 0.018, 0.27, 0.24, -0.48], [0.68, -0.036, 0.065, 0.018, 0.32, 0.22, -0.5], [0.96, -0.028, 0.06, 0.016, 0.3, 0.18, -0.45], [1.22, -0.022, 0.044, 0.01, 0.23, 0.15, -0.34], [1.54, -0.018, 0.035, 0.006, 0.17, 0.12, -0.28], [1.78, -0.01, 0.018, 0.003, 0.09, 0.06, -0.13], [2.02, -0.022, 0.039, 0.012, 0.22, 0.2, -0.38], [2.13, -0.03, 0.047, 0.014, 0.25, 0.22, -0.44], [2.24, -0.01, 0.018, 0.003, 0.09, 0.06, -0.13], rest(2.5)],
    left: [rest(0), [0.18, -0.04, -0.07, 0.035, 0.05, 0.08, 0.02], [0.39, -0.075, -0.23, 0.11, 0.17, 0.18, 0.06], [0.55, -0.09, -0.36, 0.14, 0.24, 0.2, 0.08], [0.82, -0.09, -0.39, 0.16, 0.27, 0.18, 0.1], [0.98, -0.12, -0.28, 0.11, 0.35, 0.25, 0.14], [1.12, -0.16, -0.13, 0.07, 0.4, 0.3, 0.16], [1.3, -0.1, -0.28, 0.12, 0.23, 0.17, 0.08], [1.48, -0.06, -0.34, 0.12, 0.18, 0.14, 0.06], [1.62, -0.04, -0.25, 0.09, 0.12, 0.1, 0.03], [1.8, 0.035, -0.12, 0.055, -0.16, -0.22, -0.48], [1.98, 0.07, -0.075, 0.035, -0.27, -0.4, -0.68], [2.1, 0.085, -0.07, 0.03, -0.34, -0.48, -0.82], [2.22, 0.025, -0.1, 0.035, -0.12, -0.2, -0.3], rest(2.48)],
    cues: [[0.04, "cloth"], [0.52, "magOut"], [1.02, "cloth"], [1.52, "magIn"], [2.14, "slide"], [2.32, "cloth"]],
    held: [[0.48, 0.92], [1.34, 1.62]],
    hidden: [0.92, 1.34],
    locked: [0, 2.12],
    release: 2.14,
  } as Clip,
  melee: {
    length: 0.62,
    gun: [rest(0), [0.1, 0.03, -0.01, 0.06, 0.12, -0.3, 0.2], [0.2, -0.1, 0.04, -0.2, 0.16, 1.05, 0.55], [0.3, -0.12, 0.02, -0.17, 0.14, 1, 0.5], rest(0.62)],
    cues: [[0.06, "swing"], [0.18, "strike"]],
  } as Clip,
  frag: {
    length: 0.92,
    gun: [rest(0), [0.2, 0.05, -0.1, 0.03, -0.3, -0.12, -0.25], [0.6, 0.05, -0.1, 0.03, -0.3, -0.12, -0.25], rest(0.92)],
    left: [rest(0), [0.2, -0.17, -0.02, 0.12, -0.2, 0.3, 0.4], [0.36, -0.2, 0.05, 0.2, -0.7, 0.3, 0.5], [0.48, -0.03, 0.17, -0.12, 0.5, 0, 0], [0.62, 0, 0.02, -0.16, 0.9, 0, 0], rest(0.9)],
    cues: [[0.14, "pin"], [0.44, "throw"]],
  } as Clip,
  inspect: {
    length: 3.3,
    gun: [rest(0), [0.55, -0.1, 0.045, -0.06, 0.1, 0.95, -0.16], [1.35, -0.1, 0.05, -0.07, 0.13, 1.1, -0.1], [1.95, 0, 0.07, -0.08, 0.3, -0.75, 0.5], [2.65, 0, 0.07, -0.08, 0.32, -0.9, 0.55], rest(3.3)],
    cues: [[0.05, "cloth"], [1.5, "cloth"], [2.8, "cloth"]],
  } as Clip,
  // MW staging: weight shifts and the muzzle drops as the support hand lets go,
  // the hand rises along the left side of the face, grips the mount, and only
  // then do the goggles swing (their motion is keyed to these times in update).
  // The hand pushes/pulls through the arc, releases, and returns to the foregrip
  // while the weapon settles with a slight overshoot.
  nvgOn: {
    length: 1.0,
    smooth: true,
    gun: [rest(0), [0.16, 0, -0.005, 0.005, -0.035, 0.01, 0.015], [0.36, -0.004, -0.016, 0.012, -0.105, 0.028, 0.038], [0.55, -0.006, -0.024, 0.016, -0.15, 0.04, 0.05], [0.72, -0.005, -0.022, 0.014, -0.135, 0.035, 0.045], [0.86, -0.002, -0.01, 0.007, -0.065, 0.018, 0.022], [0.95, 0, 0.004, 0.002, 0.02, 0.005, 0.005], rest(1.0)],
    left: [rest(0), [0.14, -0.02, 0.035, 0.055, 0.18, 0.05, 0.1], [0.3, -0.08, 0.17, 0.075, 0.52, 0.14, 0.24], [0.44, -0.135, 0.315, 0.09, 0.84, 0.26, 0.38], [0.54, -0.16, 0.36, 0.09, 0.98, 0.32, 0.46], [0.68, -0.155, 0.325, 0.09, 0.92, 0.32, 0.44], [0.8, -0.125, 0.25, 0.08, 0.72, 0.24, 0.33], [0.92, -0.05, 0.085, 0.045, 0.3, 0.08, 0.13], rest(1.0)],
    cues: [[0.5, "cloth"], [0.78, "cloth"]],
  } as Clip,
  nvgOff: {
    length: 0.95,
    smooth: true,
    gun: [rest(0), [0.14, 0, -0.005, 0.005, -0.035, 0.01, 0.015], [0.34, -0.004, -0.016, 0.012, -0.1, 0.028, 0.038], [0.52, -0.006, -0.022, 0.016, -0.145, 0.038, 0.048], [0.68, -0.005, -0.02, 0.014, -0.12, 0.032, 0.042], [0.82, -0.002, -0.009, 0.007, -0.06, 0.015, 0.02], [0.915, 0, 0.004, 0.002, 0.02, 0.005, 0.005], rest(0.95)],
    left: [rest(0), [0.13, -0.06, 0.145, 0.07, 0.48, 0.12, 0.2], [0.28, -0.125, 0.29, 0.09, 0.82, 0.24, 0.36], [0.4, -0.16, 0.355, 0.09, 0.96, 0.32, 0.45], [0.54, -0.155, 0.33, 0.09, 0.94, 0.32, 0.44], [0.7, -0.12, 0.225, 0.08, 0.62, 0.2, 0.27], [0.84, -0.05, 0.075, 0.04, 0.26, 0.06, 0.12], rest(0.95)],
    cues: [[0.38, "cloth"], [0.68, "cloth"]],
  } as Clip,
};
export type ClipName = keyof typeof CLIPS;

interface Held {
  weapon: Weapon;
  group: THREE.Group;
  left: THREE.Mesh;
  leftHome: { p: THREE.Vector3; q: THREE.Quaternion };
  hip: Pose;
  /** eye to weapon origin when aiming */
  relief: number;
  /** per-slot relief used when the weapon has no magnified optic */
  baseRelief: number;
  recoil: { back: number; up: number; side: number; roll: number };
  travel: number;
  /** weapon tilt while sprinting */
  run: Pose;
}

export interface ViewInput {
  dt: number;
  time: number;
  speed: number;
  stride: number;
  sprint: boolean;
  ads: number;
  /** night-vision flip amount, 0 (stowed) .. 1 (worn) */
  nvg: number;
  grounded: boolean;
  slide: boolean;
  crouched: boolean;
  lookX: number;
  lookY: number;
  strafe: number;
  fov: number;
  empty: boolean;
  aspect: number;
}

const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const tmp: Pose = [0, 0, 0, 0, 0, 0];

/** The player's weapon and arms, animated entirely from springs and short key tracks. */
export class ViewModel {
  readonly root = new THREE.Group();
  readonly weapons: Held[] = [];
  current = 0;
  /** receives timed moments from the running clip */
  onCue: ((c: Cue) => void) | null = null;
  private rig = new THREE.Group();
  /** helmet-mounted night-vision goggles, swung by the left hand in the nvg clips */
  private nvgRig = new THREE.Group();
  /** fixed shroud/arm the goggles hinge on (does not rotate with them) */
  private nvgMount = new THREE.Group();
  private nvgMats: THREE.Material[] = [];
  private nvgLens!: THREE.MeshBasicMaterial;
  private arms: Arms;
  private clip: { c: Clip; name: ClipName; t: number; rate: number; done: () => void } | null = null;
  private lower = 1;
  private switchTo = -1;
  private run = 0;
  private slideK = 0;
  private back = new Spring(420, 26);
  private up = new Spring(330, 22);
  private side = new Spring(280, 20);
  private roll = new Spring(260, 18);
  private dip = new Spring(190, 17);
  private lagX = 0;
  private lagY = 0;
  private bolt = 0;
  private frag: THREE.Mesh;
  private blast: THREE.Group;
  private blastMat: THREE.ShaderMaterial;
  private blastT = 0;
  private reticle: THREE.ShaderMaterial;
  private fragMat = enemyGunMaterial();

  private gl: WebGL2RenderingContext | WebGLRenderingContext;

  constructor(gl: WebGL2RenderingContext | WebGLRenderingContext, sprites: THREE.Texture, fine: boolean) {
    this.gl = gl;
    this.arms = buildArms(fine);
    const carbine = buildCarbine();
    const pistol = buildPistol();
    this.reticle = (carbine.root.getObjectByName("reticle") as THREE.Mesh).material as THREE.ShaderMaterial;
    this.hold(carbine, null, null, {
      hip: [0.104, -0.142, -0.29, 0, 0.03, -0.03],
      relief: 0.15,
      recoil: { back: 0.95, up: 1.5, side: 0.7, roll: 1.1 },
      travel: 0.052,
      run: [-0.05, -0.028, 0.05, -0.22, 0.72, 0.3],
    });
    this.hold(pistol, new THREE.Matrix4().makeTranslation(0, 0.012, 0.002), gripFrame([-1, -80, 40], [0, -0.968, 0.252], [-0.9, 0, 0.35]), {
      hip: [0.075, -0.105, -0.33, 0, 0.035, -0.03],
      relief: 0.3,
      recoil: { back: 1.15, up: 3.4, side: 0.9, roll: 1.6 },
      travel: 0.034,
      run: [-0.02, -0.05, 0.08, 0.5, 0.25, 0.1],
    });
    // Desert Eagle (slot 2): built with the base loadout and rebuilt on pickup.
    this.hold(buildEagle(BASE_EAGLE), new THREE.Matrix4().makeTranslation(0, 0.012, 0.002), gripFrame([-1, -80, 40], [0, -0.968, 0.252], [-0.9, 0, 0.35]), {
      hip: [0.075, -0.105, -0.33, 0, 0.035, -0.03],
      relief: 0.3,
      recoil: { back: 1.3, up: 4.2, side: 1.0, roll: 1.8 },
      travel: 0.038,
      run: [-0.02, -0.05, 0.08, 0.5, 0.25, 0.1],
    });

    this.frag = new THREE.Mesh(buildFrag(), this.fragMat);
    this.frag.visible = false;
    this.rig.add(this.frag);

    // muzzle flash: a star facing the shooter and two tongues of flame along the bore
    this.blastMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: sprites }, uPower: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float cell; varying vec2 vUv;
        void main() { vUv = (vec2(mod(cell, 4.), floor(cell / 4.)) + uv * .96 + .02) * .25; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uPower; varying vec2 vUv;
        void main() { vec4 t = texture2D(uMap, vUv); gl_FragColor = vec4(vec3(20., 10.5, 3.8) * t.r * t.a * uPower, 1.); }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.blast = new THREE.Group();
    const sheet = (cell: number, w: number, h: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      g.setAttribute("cell", new THREE.BufferAttribute(new Float32Array(4).fill(cell), 1));
      const m = new THREE.Mesh(g, this.blastMat);
      m.userData.gunOrder = 3;
      this.blast.add(m);
      return m;
    };
    sheet(8, 0.21, 0.21);
    sheet(9, 0.16, 0.16).position.z = -0.03;
    for (const r of [0, Math.PI / 2]) {
      const m = sheet(6, 0.26, 0.09);
      m.rotation.set(0, Math.PI / 2, r, "ZYX");
      m.position.z = -0.11;
    }
    this.blast.visible = false;

    this.root.add(this.rig);

    // night-vision goggles: a fixed helmet shroud the housing hinges on.
    // Stowed the tubes are flipped up above the view; worn they rest at the
    // top edge with the eyepieces toward the player and a power LED on the bridge.
    const shell = plain({ color: 0x23261f, roughness: 0.6, metalness: 0.2 });
    const dark = plain({ color: 0x141613, roughness: 0.85, metalness: 0.05 });
    const lens = new THREE.MeshBasicMaterial({ color: 0x2e7d4f, side: THREE.DoubleSide });
    const eyeGlass = new THREE.MeshBasicMaterial({ color: 0x2f7a4f, side: THREE.DoubleSide });
    this.nvgLens = lens;
    for (const m of [shell, dark, lens, eyeGlass]) {
      m.transparent = true;
      this.nvgMats.push(m);
    }
    // fixed mount: shroud block against the helmet, swing arm, hinge knob
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.055), dark);
    shroud.position.set(0, 0.032, 0.03);
    const mountArm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.052, 0.018), shell);
    mountArm.position.set(0, -0.016, -0.002);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.026, 12), dark);
    knob.rotation.z = Math.PI / 2;
    this.nvgMount.add(shroud, mountArm, knob);
    this.nvgMount.position.set(0, 0.155, -0.165);
    this.nvgMount.visible = false;
    this.root.add(this.nvgMount);
    // rotating housing
    const tube = (sx: number) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.026, 0.048, 20), shell);
      body.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0225, 0.0055, 10, 24), dark);
      rim.position.z = 0.024;
      const eye = new THREE.Mesh(new THREE.CircleGeometry(0.0195, 20), eyeGlass);
      eye.position.z = 0.0235;
      const glass = new THREE.Mesh(new THREE.CircleGeometry(0.0205, 20), lens);
      glass.position.z = -0.0245;
      glass.rotation.y = Math.PI;
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.04), dark);
      pod.position.set(sx * 0.028, 0.004, 0);
      g.add(body, rim, eye, glass, pod);
      g.position.set(sx * 0.04, -0.07, -0.012);
      return g;
    };
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.014, 0.03), shell);
    bridge.position.set(0, -0.044, -0.012);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.01, 0.02), dark);
    rail.position.set(0, -0.032, -0.006);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.005, 0.004), lens);
    led.position.set(0, -0.044, 0.004);
    this.nvgRig.add(tube(-1), tube(1), bridge, rail, led);
    this.nvgRig.position.set(0, 0.155, -0.165);
    this.nvgRig.rotation.x = -1.25;
    this.nvgRig.visible = false;
    this.root.add(this.nvgRig);

    this.root.traverse((o) => this.prime(o, gl));
    this.blast.traverse((o) => this.prime(o, gl));
    this.show(0);
  }

  /** Keeps every part inside the front depth slice and off the mirror pass. */
  private prime(o: THREE.Object3D, gl: WebGL2RenderingContext | WebGLRenderingContext) {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.layers.set(1);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.renderOrder = -10 + ((m.userData.gunOrder as number) ?? 0);
    m.onBeforeRender = () => gl.depthRange(0, GUN_DEPTH);
    m.onAfterRender = () => gl.depthRange(0, 1);
  }

  private hold(weapon: Weapon, rightShift: THREE.Matrix4 | null, leftFrame: THREE.Matrix4 | null, o: Omit<Held, "weapon" | "group" | "left" | "leftHome" | "baseRelief">) {
    const group = new THREE.Group();
    const right = this.arms.right.clone();
    const left = this.arms.left.clone();
    if (rightShift) right.applyMatrix4(rightShift);
    if (leftFrame) {
      left.position.set(0, 0, 0);
      left.quaternion.identity();
      left.applyMatrix4(leftFrame);
    }
    group.add(weapon.root, right, left);
    group.visible = false;
    this.rig.add(group);
    this.weapons.push({ ...o, weapon, group, left, leftHome: { p: left.position.clone(), q: left.quaternion.clone() }, baseRelief: o.relief, relief: weapon.eyeRelief ?? o.relief });
  }

  private show(i: number) {
    this.current = i;
    this.weapons.forEach((w, k) => (w.group.visible = k === i));
    this.weapons[i].weapon.muzzle.add(this.blast);
  }

  get held() {
    return this.weapons[this.current];
  }

  get busy() {
    return this.clip !== null || this.switchTo >= 0;
  }
  get clipName() {
    return this.clip?.name ?? null;
  }

  /** Drops the current weapon out of view and brings up another. */
  swap(i: number) {
    if (this.switchTo >= 0) return false;
    this.stop();
    this.switchTo = i;
    return true;
  }

  play(name: ClipName, done: () => void = () => {}, rate = 1) {
    this.clip = { c: CLIPS[name], name, t: 0, rate, done };
  }

  /** 0 to 1 through the running clip */
  get progress() {
    return this.clip ? this.clip.t / this.clip.c.length : 0;
  }

  stop() {
    this.clip = null;
  }

  lengthOf(name: ClipName) {
    return CLIPS[name].length;
  }

  private rebuild(slot: number, next: Weapon) {
    const h = this.weapons[slot];
    if (!h) return;
    next.root.traverse((o) => this.prime(o, this.gl));
    h.group.remove(h.weapon.root);
    h.group.add(next.root);
    h.weapon = next;
    h.relief = next.eyeRelief ?? h.baseRelief;
    if (slot === 0) {
      const reticle = next.root.getObjectByName("reticle") as THREE.Mesh | undefined;
      if (reticle?.material && !Array.isArray(reticle.material)) this.reticle = reticle.material as THREE.ShaderMaterial;
    }
    if (this.current === slot) this.show(slot);
    for (const m of next.materials) {
      m.envMap = this.envTex;
      m.envMapIntensity = this.envPower;
      m.needsUpdate = true;
    }
  }

  setCarbine(loadout: CarbineLoadout, extras: GunExtras = {}) { this.rebuild(0, buildCarbine(loadout, extras)); }
  setPistol(loadout: PistolLoadout, extras: GunExtras = {}) { this.rebuild(1, buildPistol(loadout, extras)); }
  setEagle(loadout: EagleLoadout, extras: GunExtras = {}) { this.rebuild(2, buildEagle(loadout, extras)); }

  reset(i: number) {
    this.stop();
    this.switchTo = -1;
    this.lower = 1;
    this.show(i);
    for (const s of [this.back, this.up, this.side, this.roll, this.dip]) s.reset();
  }

  kick(ads: number) {
    const r = this.held.recoil;
    const k = lerp(1, 0.5, ads);
    this.back.kick(r.back * lerp(1, 0.75, ads));
    this.up.kick(r.up * k * (0.85 + Math.random() * 0.3));
    this.side.kick((Math.random() - 0.5) * r.side * k * 2);
    this.roll.kick((Math.random() - 0.45) * r.roll * k * 2);
    this.bolt = 1;
    this.blastT = 0.045;
    this.blast.rotation.z = Math.random() * TAU;
    this.blast.scale.setScalar(0.75 + Math.random() * 0.5);
  }

  thump(speed: number) {
    this.dip.kick(-clamp(speed * 0.11, 0, 0.8));
  }

  private envTex: THREE.Texture | null = null;
  private envPower = 0;

  relight(tex: THREE.Texture | null, power: number) {
    this.envTex = tex;
    this.envPower = power;
    for (const m of [...this.weapons.flatMap((w) => w.weapon.materials), this.arms.material, this.fragMat]) {
      m.envMap = tex;
      m.envMapIntensity = power;
      m.needsUpdate = m.needsUpdate || !tex;
    }
  }

  update(v: ViewInput) {
    const { dt, time, ads } = v;
    const h = this.held;

    // weapon change
    if (this.switchTo >= 0) {
      this.lower = Math.min(1, this.lower + dt / 0.2);
      if (this.lower >= 1) {
        this.show(this.switchTo);
        this.switchTo = -1;
        this.onCue?.("cloth");
      }
    } else this.lower = Math.max(0, this.lower - dt / 0.3);

    // running clip
    const g: Pose = [...Zero];
    const l: Pose = [...Zero];
    let c = this.clip;
    let ct = 0;
    if (c) {
      const before = c.t;
      c.t += dt * c.rate;
      ct = c.t;
      for (const [at, cue] of c.c.cues) if (before < at && c.t >= at) this.onCue?.(cue);
      if (c.t >= c.c.length) {
        this.clip = null;
        c.done();
        c = null;
      } else {
        sample(c.c.gun, c.t, g, c.c.smooth);
        if (c.c.left) sample(c.c.left, c.t, l, c.c.smooth);
      }
    }

    const busy = c !== null && c.name !== "inspect";
    this.run = damp(this.run, v.sprint && !busy && this.lower < 0.4 ? 1 : 0, 9, dt);
    this.slideK = damp(this.slideK, v.slide ? 1 : 0, 10, dt);
    const lw = this.lower * this.lower * (3 - 2 * this.lower);
    const a = ads * ads * (3 - 2 * ads);
    const calm = 1 - a * 0.94;
    const moving = clamp(v.speed / 4.4, 0, 1.4) * (v.grounded && !v.slide ? 1 : 0.15);
    const ph = v.stride * TAU;

    this.lagX = damp(this.lagX, clamp(v.lookX * 1.5, -0.09, 0.09), 14, dt);
    this.lagY = damp(this.lagY, clamp(v.lookY * 1.5, -0.07, 0.07), 14, dt);
    this.back.step(dt);
    this.up.step(dt);
    this.side.step(dt);
    this.roll.step(dt);
    this.dip.step(dt, v.grounded ? 0 : 0.02);

    const p = tmp;
    const bobX = Math.sin(ph) * 0.0075 * moving;
    const bobY = -Math.abs(Math.cos(ph)) * 0.0085 * moving + Math.sin(time * 1.35) * 0.0014;
    const r = this.run;
    const run = h.run;
    const sr = Math.sin(ph) * r;
    p[0] = lerp(h.hip[0] * clamp(v.aspect / 1.15, 0.5, 1), 0, a) + (run[0] + sr * 0.022) * r + bobX * calm + g[0] - this.lagX * 0.11 * calm;
    p[1] = lerp(h.hip[1], -h.weapon.sight, a) + (run[1] - Math.abs(sr) * 0.014) * r + bobY * calm + g[1] + this.lagY * 0.09 * calm + this.dip.x * 0.5 * calm - lw * 0.26 + (v.crouched ? 0.007 * calm : 0);
    p[2] = lerp(h.hip[2], -h.relief, a) + run[2] * r + g[2] + this.back.x * 0.75 + lw * 0.05;
    p[3] = run[3] * r + g[3] + this.up.x * 0.1 - lw * 0.75 + this.lagY * 0.6 * calm + this.dip.x * 0.8 * calm + Math.sin(time * 0.9) * 0.0028 * calm;
    p[4] = lerp(h.hip[4], 0, a) + (run[4] + sr * 0.05) * r + g[4] + this.side.x * 0.06 + lw * 0.2 + this.lagX * 0.75 * calm + Math.sin(time * 0.63) * 0.0032 * calm;
    p[5] = lerp(h.hip[5], 0, a) + (run[5] + sr * 0.04) * r + g[5] + this.roll.x * 0.05 - v.strafe * 0.035 * calm + this.lagX * 0.5 * calm + this.slideK * -0.24 * calm;
    this.rig.position.set(p[0], p[1], p[2]);
    this.rig.quaternion.setFromEuler(E.set(p[3], p[4], p[5], "YXZ"));

    // Goggles hinge between the helmet mount (stowed) and the eyes (worn).
    // During a flip the swing is keyed to the hand: nothing moves until the
    // fingers reach the housing, then it travels with the push/pull and
    // settles with a small damped bounce as it locks. Worn housings stay
    // visible at the top edge; stowed ones fade out above the frame.
    {
      const u = c && (c.name === "nvgOn" || c.name === "nvgOff") ? clamp(ct / c.c.length, 0, 1) : -1;
      let e = v.nvg; // worn amount outside a flip (settled states)
      if (u >= 0) e = c!.name === "nvgOn" ? smooth(0.3, 0.88, u) : 1 - smooth(0.3, 0.84, u);
      const dir = c?.name === "nvgOff" ? -1 : 1;
      const sway = Math.sin(Math.PI * clamp(e, 0, 1));
      let settle = 0;
      if (u >= 0 && c!.name === "nvgOn" && u > 0.88) settle = -0.06 * Math.sin(Math.PI * clamp((u - 0.88) / 0.12, 0, 1));
      if (u >= 0 && c!.name === "nvgOff" && u > 0.84) settle = 0.05 * Math.sin(Math.PI * clamp((u - 0.84) / 0.16, 0, 1));
      this.nvgRig.position.set(0.004 * sway * dir, 0.155, -0.165);
      this.nvgRig.rotation.set(lerp(-1.25, 0.32, e) + settle, 0, 0.045 * sway * dir);
      let vis = smooth(0, 0.07, e);
      if (u >= 0) vis = Math.max(vis, smooth(0.08, 0.28, u));
      if (!c && e > 0.97) vis = 1;
      this.nvgRig.visible = vis > 0.02;
      this.nvgMount.visible = this.nvgRig.visible;
      if (this.nvgRig.visible) {
        for (const m of this.nvgMats) m.opacity = vis;
        // power pulse as the tubes land (charge LED + objective glass)
        const glowU = u >= 0 && c!.name === "nvgOn" ? Math.exp(-Math.pow((u - 0.9) / 0.07, 2)) : e > 0.95 ? 0.3 : 0;
        this.nvgLens.color.setHSL(0.37, 0.6, 0.14 + 0.08 * e + 0.38 * glowU);
      }
    }

    // left hand
    const home = h.leftHome;
    h.left.position.set(home.p.x + l[0], home.p.y + l[1], home.p.z + l[2]);
    h.left.quaternion.copy(Q.setFromEuler(E.set(l[3], l[4], l[5], "YXZ"))).multiply(home.q);

    // magazine
    const mag = h.weapon.mag;
    mag.visible = true;
    mag.position.set(0, 0, 0);
    mag.rotation.set(0, 0, 0);
    if (c?.c.held) {
      const s = this.current === 0 ? SEAT : PSEAT;
      for (const [t0, t1] of c.c.held) {
        if (ct < t0 || ct > t1) continue;
        mag.position.set(l[0] - s[1], l[1] - s[2], l[2] - s[3]);
        mag.rotation.set((l[3] - s[4]) * 0.8, (l[4] - s[5]) * 0.6, 0);
      }
      if (c.c.hidden && ct > c.c.hidden[0] && ct < c.c.hidden[1]) mag.visible = false;
      if (c.c.drop && c.c.hidden && ct > c.c.drop && ct < c.c.hidden[0]) {
        const u = ct - c.c.drop;
        mag.position.set(0, -7 * u * u - 0.2 * u, 2 * u * u);
      }
    }

    // action: cycles when firing, stays back on an empty magazine
    this.bolt = Math.max(0, this.bolt - dt / 0.055);
    const shut = c?.c.release !== undefined && ct >= c.c.release;
    const heldOpen = c?.c.locked !== undefined && ct >= c.c.locked[0] && ct < c.c.locked[1];
    const open = heldOpen || (v.empty && !shut) ? 1 : 0;
    const back = Math.max(open, Math.sin(Math.min(1, this.bolt) * Math.PI));
    h.weapon.bolt.position.z = back * h.travel;

    // frag in the left hand until it leaves
    this.frag.visible = c?.name === "frag" && ct > 0.1 && ct < 0.45;
    if (this.frag.visible) {
      h.left.updateMatrix();
      this.frag.position.set(0, 0.004, -0.01).applyMatrix4(h.left.matrix);
      this.frag.quaternion.copy(h.left.quaternion);
    }

    this.blastT -= dt;
    this.blast.visible = this.blastT > 0;
    this.blastMat.uniforms.uPower.value = clamp(this.blastT / 0.045, 0, 1) * lerp(1, 0.4, a);

    // weapons are drawn with a narrower lens than the world
    const lens = lerp(52, 41, a);
    const narrow = lerp(clamp(1.2 / v.aspect, 1, 1.55), 1, a);
    const k = Math.tan((v.fov * Math.PI) / 360) / (Math.tan((lens * Math.PI) / 360) * narrow);
    this.root.scale.set(k, k, 1);
    this.reticle.uniforms.uK.value = k;
    this.reticle.uniforms.uPower.value = smooth(0.35, 0.95, ads) * 0.9 + 0.1;
  }

  /** World position of a point on the weapon as it appears on screen. */
  spot(which: "muzzle" | "port" | "laser", out: THREE.Vector3) {
    const w = this.held.weapon;
    const o = which === "laser" ? (w.laser ?? w.muzzle) : w[which];
    o.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(o.matrixWorld);
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
  }
}

import * as THREE from "three";
import { arc, at, Batch, cbox, lathe, prism, rod, type V2 } from "./geo";
import type { Env } from "./levels";
import { FOG_FN, plain, sea, U, weathered, yard } from "./materials";
import { DEG, lerp, rng, TAU } from "./math";
import { Nav } from "./nav";
import { Physics, type Box } from "./physics";
import { LIVERIES, makeFabric, makeFence, makeGround, makeLivery, makeNoise, makeSign, makeYardMap, SHEET } from "./textures";

export type Quality = "low" | "medium" | "high";

const CW = 2.438;
const CH = 2.591;
const L40 = 12.192;
const L20 = 6.058;
const HULL_Z = -46;
type P3 = [number, number, number];

/* ------------------------------------------------------------------ container geometry */

class Panels {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  quad(a: P3, b: P3, c: P3, d: P3, uv: [number, number][], shade: number | number[]) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const o = this.pos.length / 3;
    [a, b, c, d].forEach((p, i) => {
      this.pos.push(...p);
      this.nrm.push(nx, ny, nz);
      this.uv.push(...uv[i]);
      const s = typeof shade === "number" ? shade : shade[i];
      this.col.push(s, s, s);
    });
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rect: readonly number[], s = 0.85) {
    const u = [px(rect, 0, 0), px(rect, 1, 0), px(rect, 1, 1), px(rect, 0, 1)];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], u, s);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], u, s);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], u, s);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], u, s);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], u, s);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], u, s * 0.6);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const px = (r: readonly number[], s: number, t: number): [number, number] => [
  (r[0] + s * r[2]) / 2048,
  1 - (r[1] + (1 - t) * r[3]) / 1024,
];

/** Shipping container with its long axis on x and its base at y = 0. Doors face +x. */
function container(len: number, open: boolean) {
  const g = new Panels();
  const hx = len / 2;
  const hz = CW / 2;
  const art = len > 8 ? SHEET.side40 : SHEET.side20;
  const deep = 0.036;
  const corr = (
    P: (s: number, y: number, o: number) => P3,
    length: number,
    lead: number,
    full: number,
    rect: readonly number[],
    y0: number,
    y1: number,
    depth: number,
    shade: number,
  ) => {
    const n = Math.round(length / 0.278);
    const p = length / n;
    const xs = [0, 0.26 * p, 0.5 * p, 0.76 * p, p];
    const os = [0, 0, -depth, -depth, 0];
    const sh = [1, 1, 0.66, 0.66, 1];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        const a = i * p + xs[k];
        const b = i * p + xs[k + 1];
        const ua = (a + lead) / full;
        const ub = (b + lead) / full;
        g.quad(
          P(a, y0, os[k]),
          P(b, y0, os[k + 1]),
          P(b, y1, os[k + 1]),
          P(a, y1, os[k]),
          [px(rect, ua, y0 / CH), px(rect, ub, y0 / CH), px(rect, ub, y1 / CH), px(rect, ua, y1 / CH)],
          [sh[k] * shade * 0.76, sh[k + 1] * shade * 0.76, sh[k + 1] * shade * 0.93, sh[k] * shade * 0.93],
        );
      }
    }
  };
  const wl = len - 0.32;
  corr((s, y, o) => [-hx + 0.16 + s, y, hz - 0.012 + o], wl, 0.16, len, art, 0.15, CH - 0.1, deep, 1);
  corr((s, y, o) => [hx - 0.16 - s, y, -(hz - 0.012 + o)], wl, 0.16, len, art, 0.15, CH - 0.1, deep, 1);
  const top = CH - 0.022;
  g.quad(
    [-hx, top, hz],
    [hx, top, hz],
    [hx, top, -hz],
    [-hx, top, -hz],
    [px(SHEET.roof, 0, 0), px(SHEET.roof, 1, 0), px(SHEET.roof, 1, 1), px(SHEET.roof, 0, 1)],
    0.85,
  );
  g.quad(
    [-hx, 0.04, -hz],
    [hx, 0.04, -hz],
    [hx, 0.04, hz],
    [-hx, 0.04, hz],
    [px(SHEET.rubber, 0, 0), px(SHEET.rubber, 1, 0), px(SHEET.rubber, 1, 1), px(SHEET.rubber, 0, 1)],
    0.6,
  );
  const pr = SHEET.paint;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const a = sx * hx;
      const b = sx * (hx - 0.16);
      const c = sz * hz;
      const d = sz * (hz - 0.11);
      g.box(Math.min(a, b), 0, Math.min(c, d), Math.max(a, b), CH, Math.max(c, d), pr, 0.92);
      for (const y of [0, CH - 0.118]) {
        const e = sx * (hx + 0.005);
        const f = sx * (hx - 0.174);
        const k = sz * (hz + 0.005);
        const l = sz * (hz - 0.158);
        g.box(Math.min(e, f), y - (y ? 0 : 0.004), Math.min(k, l), Math.max(e, f), y + 0.122, Math.max(k, l), pr, 0.74);
        g.box(
          sx * (hx - 0.085) - 0.04,
          y + 0.032,
          sz * (hz + 0.006) - 0.001,
          sx * (hx - 0.085) + 0.04,
          y + 0.084,
          sz * (hz + 0.006) + 0.001,
          SHEET.rubber,
          0.3,
        );
      }
    }
    const e0 = Math.min(sx * hx, sx * (hx - 0.09));
    const e1 = Math.max(sx * hx, sx * (hx - 0.09));
    g.box(e0, 0.03, -hz + 0.1, e1, 0.155, hz - 0.1, pr, 0.7);
    g.box(e0, CH - 0.13, -hz + 0.1, e1, CH - 0.02, hz - 0.1, pr, 0.9);
  }
  for (const sz of [-1, 1]) {
    const c = Math.min(sz * hz, sz * (hz - 0.06));
    g.box(-hx + 0.15, 0.03, c, hx - 0.15, 0.158, c + 0.06, pr, 0.7);
    g.box(-hx + 0.15, CH - 0.105, c, hx - 0.15, CH - 0.02, c + 0.06, pr, 0.95);
  }
  if (open) {
    const zi = hz - 0.012 - deep - 0.022;
    corr((s, y, o) => [hx - 0.1 - s, y, zi - o], len - 0.2, 0.1, len, SHEET.inner, 0.14, CH - 0.1, 0.018, 0.5);
    corr((s, y, o) => [-hx + 0.1 + s, y, -(zi - o)], len - 0.2, 0.1, len, SHEET.inner, 0.14, CH - 0.1, 0.018, 0.5);
    const f = SHEET.ply;
    const n = Math.round(len / 1.22);
    for (let i = 0; i < n; i++) {
      const a = -hx + (len * i) / n;
      const b = -hx + (len * (i + 1)) / n;
      const mid = 0.42 + 0.4 * Math.abs(((i + 0.5) / n) * 2 - 1);
      g.quad(
        [a, 0.14, zi],
        [b, 0.14, zi],
        [b, 0.14, -zi],
        [a, 0.14, -zi],
        [px(f, 0, 0), px(f, 1, 0), px(f, 1, 1), px(f, 0, 1)],
        mid,
      );
      g.quad(
        [a, CH - 0.1, -zi],
        [b, CH - 0.1, -zi],
        [b, CH - 0.1, zi],
        [a, CH - 0.1, zi],
        [px(SHEET.inner, 0, 0), px(SHEET.inner, 1, 0), px(SHEET.inner, 1, 1), px(SHEET.inner, 0, 1)],
        mid * 0.6,
      );
    }
    return g.build();
  }
  corr((s, y, o) => [-(hx - 0.022 + o), y, -hz + 0.11 + s], CW - 0.22, 0.11, CW, SHEET.front, 0.15, CH - 0.12, deep, 0.95);
  leaf(g, hx - 0.03, hz, 0, 1);
  return g.build();
}

/** Door end: art panel, locking bars, handles and hinges. */
function leaf(g: Panels, x: number, hz: number, from: number, to: number) {
  const w = hz * 2;
  const zAt = (s: number) => hz - s * w;
  g.quad(
    [x, 0.14, zAt(from)],
    [x, 0.14, zAt(to)],
    [x, CH - 0.12, zAt(to)],
    [x, CH - 0.12, zAt(from)],
    [px(SHEET.door, from, 0.05), px(SHEET.door, to, 0.05), px(SHEET.door, to, 0.95), px(SHEET.door, from, 0.95)],
    [0.74, 0.74, 0.95, 0.95],
  );
  for (const s of [0.13, 0.39, 0.61, 0.87]) {
    if (s < from || s > to) continue;
    const z = zAt(s);
    const r = 0.019;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      const b = ((k + 1) / 6) * TAU;
      const pt = (t: number, y: number): P3 => [x + 0.032 + Math.cos(t) * r, y, z - Math.sin(t) * r];
      const st = SHEET.steel;
      g.quad(pt(a, 0.08), pt(b, 0.08), pt(b, CH - 0.06), pt(a, CH - 0.06), [px(st, 0, 0), px(st, 0.2, 0), px(st, 0.2, 1), px(st, 0, 1)], 0.8);
    }
    for (const y of [0.1, 0.62, 1.55, CH - 0.2]) g.box(x, y, z - 0.045, x + 0.06, y + 0.07, z + 0.045, SHEET.steel, 0.7);
    const dir = s < 0.5 ? 1 : -1;
    const zh = z - dir * 0.2;
    g.box(x + 0.035, 1.02 + (s === 0.13 || s === 0.87 ? 0 : 0.1), Math.min(z, zh), x + 0.055, 1.05 + (s === 0.13 || s === 0.87 ? 0 : 0.1), Math.max(z, zh), SHEET.steel, 0.95);
  }
  for (const s of [0.035, 0.965]) {
    if (s < from || s > to) continue;
    for (const y of [0.32, 0.9, 1.6, 2.2]) g.box(x, y, zAt(s) - 0.035, x + 0.045, y + 0.12, zAt(s) + 0.035, SHEET.paint, 0.6);
  }
}

/** Ten-triangle stand-in for the stacks nobody can reach. */
function distant() {
  const g = new Panels();
  const hx = L40 / 2;
  const hz = CW / 2;
  const face = (r: readonly number[]) => [px(r, 0, 0), px(r, 1, 0), px(r, 1, 1), px(r, 0, 1)];
  g.quad([-hx, 0, hz], [hx, 0, hz], [hx, CH, hz], [-hx, CH, hz], face(SHEET.side40), 0.72);
  g.quad([hx, 0, -hz], [-hx, 0, -hz], [-hx, CH, -hz], [hx, CH, -hz], face(SHEET.side40), 0.72);
  g.quad([hx, 0, hz], [hx, 0, -hz], [hx, CH, -hz], [hx, CH, hz], face(SHEET.door), 0.72);
  g.quad([-hx, 0, -hz], [-hx, 0, hz], [-hx, CH, hz], [-hx, CH, -hz], face(SHEET.front), 0.72);
  g.quad([-hx, CH, hz], [hx, CH, hz], [hx, CH, -hz], [-hx, CH, -hz], face(SHEET.roof), 0.75);
  return g.build();
}

/* ------------------------------------------------------------------ the port */

export interface Barrel {
  x: number;
  y: number;
  z: number;
  hp: number;
  fuse: number;
  alive: boolean;
  box: Box;
  i: number;
}

interface Lamp {
  light: THREE.SpotLight;
  cone: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  glow: THREE.Sprite;
  level: number;
  flicker: number;
}

const LAMP_POWER = 3400;
const WARM = new THREE.Color(0xffc083);
const COOL = new THREE.Color(0xcfe0f2);

export class World {
  readonly phys = new Physics();
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  readonly lamps: Lamp[] = [];
  readonly barrels: Barrel[] = [];
  readonly start = { x: 1.5, z: 24, yaw: 0 };
  readonly bounds = { x0: -33.5, x1: 33.5, z0: -27.4, z1: 27.6 };
  readonly spawns: [number, number][] = [
    [-31.5, -24],
    [-31.5, 3],
    [-31.5, 21],
    [-24, -24.5],
    [1, -25.5],
    [17, -25.5],
    [31, -23.5],
    [32.2, -9],
    [32.2, 5],
    [27.5, 12],
    [30.5, 24.5],
    [21.8, 25.5],
    [-17, 25],
  ];
  nav!: Nav;
  env!: Env;
  /** 0 to 1 brightness of the current lightning flash */
  flash = 0;
  onThunder: ((delay: number) => void) | null = null;

  private batches = { solid: new Batch(), metal: new Batch(), stone: new Batch() };
  private slots = new Map<string, { m: THREE.Matrix4[]; tint: number[] }>();
  private barrelMesh!: THREE.InstancedMesh;
  private sky!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private rain!: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private bulbs: THREE.MeshBasicMaterial;
  private windows: THREE.MeshBasicMaterial;
  private beacons: THREE.Sprite[] = [];
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envGround: THREE.MeshBasicMaterial;
  private envLamps: THREE.MeshBasicMaterial;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private storm = { next: 4, t: 9, seq: [0, 0.09, 0.22] };
  private glowTex: THREE.Texture;
  private trainingRangeRoot: THREE.Group | null = null;
  private trainingRangeBoxes: Box[] = [];
  private trainingState: {
    boxes: Box[];
    children: { object: THREE.Object3D; visible: boolean }[];
    start: { x: number; z: number; yaw: number };
    bounds: { x0: number; x1: number; z0: number; z1: number };
    background: THREE.Color | THREE.Texture | null;
    fog: THREE.Fog | THREE.FogExp2 | null;
  } | null = null;

  constructor(
    readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    readonly quality: Quality,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.bulbs = new THREE.MeshBasicMaterial({ fog: false });
    this.windows = new THREE.MeshBasicMaterial({ color: 0xffc887 });
    this.envGround = new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide });
    this.envLamps = new THREE.MeshBasicMaterial();
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const g = cv.getContext("2d")!;
    const k = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [t, a] of [
      [0, 1],
      [0.05, 0.58],
      [0.11, 0.33],
      [0.2, 0.18],
      [0.32, 0.09],
      [0.48, 0.04],
      [0.68, 0.013],
      [1, 0],
    ])
      k.addColorStop(t, `rgba(255,255,255,${a})`);
    g.fillStyle = k;
    g.fillRect(0, 0, 128, 128);
    this.glowTex = new THREE.CanvasTexture(cv);
    scene.add(this.group);
  }

  /** Swaps the dockyard dressing for a self-contained indoor firing-range map. */
  useTrainingRange(enabled: boolean) {
    if (enabled && !this.trainingState) {
      this.trainingState = {
        boxes: this.phys.boxes.slice(),
        children: this.group.children.map((object) => ({ object, visible: object.visible })),
        start: { ...this.start },
        bounds: { ...this.bounds },
        background: this.scene.background instanceof THREE.Color ? this.scene.background.clone() : this.scene.background,
        fog: this.scene.fog?.clone() ?? null,
      };
      for (const child of this.group.children) child.visible = child === this.sun || child === this.hemi;
      this.phys.boxes.length = 0;
      this.start.x = 1.5;
      this.start.z = 24;
      this.start.yaw = 0;
      this.bounds.x0 = -15.2;
      this.bounds.x1 = 15.2;
      this.bounds.z0 = -30.6;
      this.bounds.z1 = 30.6;
      this.scene.background = new THREE.Color(0x15191c);
      this.scene.fog = new THREE.FogExp2(0x15191c, 0.002);
      if (!this.trainingRangeRoot) this.buildTrainingRange();
      else {
        this.trainingRangeRoot.visible = true;
        this.phys.boxes.push(...this.trainingRangeBoxes);
      }
    } else if (!enabled && this.trainingState) {
      const state = this.trainingState;
      if (this.trainingRangeRoot) this.trainingRangeRoot.visible = false;
      this.phys.boxes.splice(0, this.phys.boxes.length, ...state.boxes);
      for (const child of state.children) child.object.visible = child.visible;
      Object.assign(this.start, state.start);
      Object.assign(this.bounds, state.bounds);
      this.scene.background = state.background;
      this.scene.fog = state.fog;
      this.trainingState = null;
    }
  }

  private buildTrainingRange() {
    const root = (this.trainingRangeRoot = new THREE.Group());
    root.name = "original-indoor-firing-range";
    const concrete = new THREE.MeshStandardMaterial({ color: 0x45494a, roughness: 0.96, metalness: 0.04 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x626464, roughness: 0.9, metalness: 0.08 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x202526, roughness: 0.84, metalness: 0.16 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x343a3b, roughness: 0.62, metalness: 0.55 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd3a32a, roughness: 0.74, metalness: 0.16 });
    const glow = new THREE.MeshBasicMaterial({ color: 0xd9e7dd, toneMapped: false });
    const warning = new THREE.MeshBasicMaterial({ color: 0xe3b13a, toneMapped: false });
    const meshBox = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, shadow = false) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      root.add(mesh);
      return mesh;
    };
    const sign = (text: string, detail: string, x: number, y: number, z: number, rotationY = 0) => {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 192;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#171b1c";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = "#d4a62d";
        ctx.lineWidth = 8;
        ctx.strokeRect(5, 5, 502, 182);
        ctx.fillStyle = "#eee9dc";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "900 52px sans-serif";
        ctx.fillText(text, 256, 77);
        ctx.fillStyle = "#d6a833";
        ctx.font = "700 23px sans-serif";
        ctx.fillText(detail, 256, 139);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 1), material);
      panel.position.set(x, y, z);
      panel.rotation.y = rotationY;
      root.add(panel);
    };

    // Compact, enclosed concrete gallery with a long clear sightline to the bullet trap.
    meshBox(30.4, 0.4, 62.2, 0, -0.2, 0, concrete, true);
    meshBox(30.4, 0.42, 62.2, 0, 7.35, 0, dark);
    meshBox(0.42, 7.2, 62.2, -15, 3.58, 0, wallMat, true);
    meshBox(0.42, 7.2, 62.2, 15, 3.58, 0, wallMat, true);
    meshBox(30.4, 7.2, 0.5, 0, 3.58, -30.85, dark, true);
    // A sealed, framed entry wall keeps the training lane enclosed behind the firing line.
    meshBox(11.6, 7.2, 0.5, -9.4, 3.58, 30.85, wallMat, true);
    meshBox(11.6, 7.2, 0.5, 9.4, 3.58, 30.85, wallMat, true);
    meshBox(7.2, 6.3, 0.5, 0, 3.15, 30.85, wallMat, true);
    meshBox(7.2, 1.05, 0.5, 0, 6.82, 30.85, wallMat, true);

    // Layered bullet-trap wall, painted safety bands, and worn concrete panels.
    meshBox(29.5, 2.1, 0.22, 0, 1.15, -30.45, steel);
    meshBox(29.5, 0.16, 0.24, 0, 2.25, -30.32, yellow);
    for (let i = 0; i < 10; i++) {
      const x = -13.1 + i * 2.9;
      meshBox(0.055, 2.2, 0.07, x, 1.16, -30.18, warning);
    }
    for (const side of [-1, 1]) {
      for (const z of [-24, -12, 0, 12, 24]) {
        meshBox(0.055, 1.05, 0.055, side * 14.72, 1.55, z, steel);
        meshBox(0.08, 0.08, 2.1, side * 14.72, 2.25, z, yellow);
      }
      for (const y of [2.7, 4.6, 6.55]) meshBox(0.18, 0.12, 61.5, side * 14.68, y, 0, steel);
    }

    // Painted lane markings and numbered firing positions.
    for (const x of [-10.5, -3.5, 3.5, 10.5]) {
      meshBox(0.09, 0.018, 47, x, 0.012, -2.5, warning);
      meshBox(1.4, 0.024, 0.12, x, 0.016, 18.2, yellow);
      meshBox(1.4, 0.024, 0.12, x, 0.016, 16.8, yellow);
    }
    // Low dividers separate the firing stalls without obstructing the long target lanes.
    for (const x of [-7, 0, 7]) {
      meshBox(0.13, 1.12, 7.2, x, 0.56, 20.5, steel);
      meshBox(0.2, 0.08, 7.3, x, 1.16, 20.5, yellow);
      this.trainingRangeBoxes.push(this.phys.add(x, 20.5, 0.13, 7.2, 0, 1.12, 0, "metal", { quiet: true }));
    }

    // Overhead acoustic panels, fluorescent fixtures, and an original range sign.
    for (const z of [24, 12, 0, -12, -24]) {
      meshBox(24, 0.11, 1.2, 0, 6.75, z, steel);
      meshBox(5.4, 0.08, 0.34, 0, 6.62, z, glow);
      const light = new THREE.PointLight(0xffe8c6, 48, 21, 2);
      light.position.set(0, 6.25, z);
      light.castShadow = false;
      root.add(light);
    }
    for (const x of [-9, -3, 3, 9]) {
      meshBox(0.12, 0.08, 0.34, x, 6.62, 18.7, glow);
      meshBox(1.1, 0.09, 0.12, x, 5.95, 18.7, dark);
    }
    sign("FIRING RANGE", "AUTHORIZED TRAINING ONLY", 0, 5.9, 30.54, Math.PI);
    sign("BACKSTOP", "KEEP MUZZLE DOWNRANGE", 0, 4.7, -30.16);
    sign("LANE 01", "25 METER LINE", -14.72, 3.5, 13, Math.PI / 2);
    sign("LANE 04", "40 METER LINE", 14.72, 3.5, -14, -Math.PI / 2);

    this.trainingRangeBoxes.push(
      this.phys.add(-15, 0, 0.42, 62.2, 0, 7.2, 0, "concrete"),
      this.phys.add(15, 0, 0.42, 62.2, 0, 7.2, 0, "concrete"),
      this.phys.add(0, -30.85, 30.4, 0.5, 0, 7.2, 0, "metal"),
      this.phys.add(-9.4, 30.85, 11.6, 0.5, 0, 7.2, 0, "concrete"),
      this.phys.add(9.4, 30.85, 11.6, 0.5, 0, 7.2, 0, "concrete"),
      this.phys.add(0, 30.85, 7.2, 0.5, 0, 7.35, 0, "concrete"),
      this.phys.add(0, -30.45, 29.5, 0.22, 0, 2.25, 0, "metal", { quiet: true }),
    );
    this.scene.add(root);
  }

  async build(tick: (label: string) => Promise<void>) {
    const hi = this.quality !== "low";
    const aniso = hi ? 8 : 2;
    await tick("Surfaces");
    U.uNoise.value = makeNoise(aniso);
    U.uFabric.value = makeFabric(aniso);
    await tick("Yard");
    const ground = makeGround(hi ? 1024 : 512, aniso);
    U.uGround.value = ground.map;
    U.uDetailN.value = ground.normal;
    await tick("Containers");
    this.layout();
    this.vehicles();
    this.structures();
    this.backdrop();
    await tick("Containers");
    const mats: THREE.MeshStandardMaterial[] = [];
    for (const l of LIVERIES) {
      mats.push(
        weathered(
          { map: makeLivery(l, hi ? 1 : 0.5, aniso), vertexColors: true, roughness: 0.62, metalness: 0.12 },
          { grime: 0.5, bump: 0.2, scale: 0.9, lift: 0.2 },
        ),
      );
      await tick("Containers");
    }
    // both faces block light, so no sun leaks through roof seams
    for (const m of mats) m.shadowSide = THREE.DoubleSide;
    this.fill(mats);
    this.props();
    this.floor(aniso);
    await tick("Lights");
    this.skyAndWeather();
    this.lighting();
    this.nav = new Nav(this.phys, -34, -28, 34, 28);
    this.nav.flood(this.start.x, this.start.z);
  }

  /* ---------------------------------------------------------------- placement helpers */

  private slot(key: string, x: number, y: number, z: number, rot: number) {
    let s = this.slots.get(key);
    if (!s) this.slots.set(key, (s = { m: [], tint: [] }));
    s.m.push(at(x, y, z, 0, rot, 0));
    const v = Math.abs(Math.sin(x * 12.98 + z * 78.2 + y * 3.1) * 43758.5) % 1;
    s.tint.push(0.8 + v * 0.36);
  }

  /** Places a container. `turn` is in degrees; 0 lies east-west. */
  private box(x: number, z: number, turn: number, level: number, len: 20 | 40, livery: number, y = level * CH) {
    const rot = turn * DEG;
    this.slot(`${len}|${livery}`, x, y, z, rot);
    this.phys.add(x, z, len === 40 ? L40 : L20, CW, y, y + CH, rot, "metal", { tag: livery });
  }

  /** Walk-through container, doors swung open at the +x end. */
  private tunnel(x: number, z: number, turn: number, livery: number) {
    const rot = turn * DEG;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    this.slot(`40o|${livery}`, x, 0, z, rot);
    const wall = (lx: number, lz: number, w: number, d: number, y0: number, y1: number, quiet = false) =>
      this.phys.add(x + lx * c + lz * s, z - lx * s + lz * c, w, d, y0, y1, rot, "metal", { tag: livery, quiet });
    wall(0, CW / 2 - 0.05, L40, 0.1, 0, CH);
    wall(0, -CW / 2 + 0.05, L40, 0.1, 0, CH);
    wall(0, 0, L40, CW, CH - 0.12, CH, true);
    this.phys.add(x, z, L40, CW, 0, 0.14, rot, "wood", { quiet: true });
    for (const side of [-1, 1]) {
      // hinge post, then the leaf swung out past square
      const px0 = x + (L40 / 2) * c + side * (CW / 2) * s;
      const pz0 = z - (L40 / 2) * s + side * (CW / 2) * c;
      const t = rot - side * 118 * DEG;
      this.slot(`door${side}|${livery}`, px0, 0, pz0, t);
      const lz = -side * 0.58;
      this.phys.add(px0 + lz * Math.sin(t), pz0 + lz * Math.cos(t), 0.08, 1.12, 0, CH, t, "metal", { quiet: true });
    }
  }

  private jersey(x: number, z: number, turn: number, len = 3) {
    const p: V2[] = [
      [-0.3, 0],
      [0.3, 0],
      [0.3, 0.09],
      [0.17, 0.3],
      [0.1, 0.86],
      [-0.1, 0.86],
      [-0.17, 0.3],
      [-0.3, 0.09],
    ];
    const s = this.batches.stone;
    s.origin = at(x, 0, z, 0, turn * DEG);
    s.add(prism(p, len / 2, 0.02), 0x8c8a82);
    for (const k of [-1, 1]) s.box(0.34, 0.06, 0.05, (k * len) / 3.2, 0.03, 0.31, 0x2a2a28);
    this.batches.solid.origin = s.origin;
    for (const i of [-0.4, 0, 0.4]) this.batches.solid.box(0.12, 0.05, 0.02, i * len, 0.74, 0.118, 0xb07a1c, 0.004, -0.12);
    this.phys.add(x, z, len, 0.42, 0, 0.86, turn * DEG, "concrete");
  }

  private crate(x: number, z: number, turn: number, w: number, h: number, d: number, y = 0, tone = 0x5e4a30) {
    const b = this.batches.solid;
    b.origin = at(x, y, z, 0, turn * DEG);
    b.box(w - 0.06, h - 0.04, d - 0.06, 0, h / 2, 0, tone);
    const t = 0.09;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) b.box(t, h, t, sx * (w / 2 - t / 2), h / 2, sz * (d / 2 - t / 2), 0x6d5738, 0.008);
      for (const e of [t / 2, h - t / 2]) {
        b.box(t * 0.8, t, d - 0.18, sx * (w / 2 - 0.036), e, 0, 0x685233, 0.008);
        b.box(w - 0.18, t, t * 0.8, 0, e, sx * (d / 2 - 0.036), 0x685233, 0.008);
      }
    }
    const diag = Math.atan2(h - 0.2, d - 0.2);
    const l = Math.hypot(h - 0.2, d - 0.2);
    for (const sx of [-1, 1]) b.box(0.03, t, l, sx * (w / 2 - 0.02), h / 2, 0, 0x62502f, 0, sx * diag);
    this.phys.add(x, z, w, d, y, y + h, turn * DEG, "wood");
  }

  /** Olive transit case. */
  private kit(x: number, z: number, turn: number, w: number, h: number, d: number, y = 0, tone = 0x3b4030) {
    const b = this.batches.solid;
    b.origin = at(x, y, z, 0, turn * DEG);
    b.box(w, h * 0.7, d, 0, h * 0.35, 0, tone, 0.02);
    b.box(w * 1.01, h * 0.3, d * 1.01, 0, h * 0.85, 0, tone, 0.025);
    for (const k of [-0.3, 0.3]) {
      b.box(0.05, 0.12, 0.02, k * w, h * 0.7, d / 2 + 0.012, 0x20221c, 0.004);
      b.box(0.05, 0.12, 0.02, k * w, h * 0.7, -d / 2 - 0.012, 0x20221c, 0.004);
    }
    this.phys.add(x, z, w, d, y, y + h, turn * DEG, "wood");
  }

  private pallet(x: number, z: number, turn: number, load: "wrap" | "sacks" | "none", y = 0) {
    const b = this.batches.solid;
    b.origin = at(x, y, z, 0, turn * DEG);
    for (const k of [-0.52, 0, 0.52]) b.box(1.2, 0.09, 0.1, 0, 0.055, k * 0.86, 0x5a452c);
    for (let i = 0; i < 7; i++) b.box(0.11, 0.022, 1, -0.54 + i * 0.18, 0.111, 0, i % 2 ? 0x6a5334 : 0x5c472d, 0.003);
    let h = 0.13;
    if (load === "wrap") {
      h = 1.25;
      b.box(1.08, 1.1, 0.94, 0, 0.68, 0, 0x84888a, 0.05);
      for (const q of [0.4, 0.78]) b.box(1.1, 0.03, 0.96, 0, 0.13 + q, 0, 0x5b5f61, 0.01);
      b.box(0.34, 0.24, 0.01, 0.2, 0.86, 0.476, 0xb8b6ab);
    } else if (load === "sacks") {
      h = 0.82;
      for (let l = 0; l < 4; l++)
        for (let i = 0; i < 4; i++) {
          const sx = l % 2 ? 0.27 : 0.27;
          b.box(0.52, 0.17, 0.46, (i % 2 ? 1 : -1) * sx, 0.21 + l * 0.165, (i < 2 ? -1 : 1) * 0.24, l % 2 ? 0x8b8371 : 0x7d7564, 0.07, 0, (l * 7 + i * 3) * 0.02);
        }
    }
    this.phys.add(x, z, 1.16, 1, y, y + h, turn * DEG, "wood");
  }

  private drum(x: number, z: number, color: number) {
    this.batches.metal.origin = at(x, 0, z, 0, x * 7);
    this.batches.metal.add(BARREL(), color, at(0, 0, 0, Math.PI / 2));
    this.phys.add(x, z, 0.52, 0.52, 0, 0.88, 0, "metal", { quiet: true });
  }

  private volatile(x: number, z: number) {
    const box = this.phys.add(x, z, 0.52, 0.52, 0, 0.88, 0, "metal", { quiet: true });
    const b: Barrel = { x, y: 0.44, z, hp: 40, fuse: -1, alive: true, box, i: this.barrels.length };
    box.tag = 1000 + b.i;
    this.barrels.push(b);
  }

  private reel(x: number, z: number, turn: number) {
    const b = this.batches.solid;
    b.origin = at(x, 0.75, z, 0, turn * DEG);
    const disc = rod(0.75, 0, 0.07, 22, 0.008);
    b.add(disc, 0x665033, at(0, 0, 0.5));
    b.add(disc, 0x6d5636, at(0, 0, -0.43));
    b.add(rod(0.52, 0, 0.88, 22, 0.01), 0x17181a, at(0, 0, 0.44));
    b.add(rod(0.09, 0, 1.02, 10, 0.004), 0x2c2a26, at(0, 0, 0.51));
    this.phys.add(x, z, 1.4, 1, 0, 1.45, turn * DEG, "wood");
  }

  private tyres(x: number, z: number, n: number) {
    const b = this.batches.solid;
    const ring = lathe(
      [...arc(0.4, 0.13, 0.15, -70, 250, 9).map((p) => [p[0], p[1]] as V2)],
      18,
      0,
    );
    for (let i = 0; i < n; i++) {
      b.origin = at(x + Math.sin(i * 5 + x) * 0.05, i * 0.27, z + Math.cos(i * 3 + z) * 0.05);
      b.add(ring, 0x151516, at(0, 0, 0, Math.PI / 2));
    }
    this.phys.add(x, z, 0.95, 0.95, 0, n * 0.27, 0, "wood", { quiet: true });
  }

  private pylon(x: number, z: number) {
    const b = this.batches.solid;
    b.origin = at(x, 0, z, 0, x);
    b.box(0.3, 0.03, 0.3, 0, 0.015, 0, 0x1a1a1a, 0.006);
    b.add(
      lathe(
        [
          [0.11, 0.03],
          [0.075, 0.28],
          [0.055, 0.44],
          [0.02, 0.66],
          [0, 0.66],
        ],
        12,
        0,
      ),
      0xb2441a,
      at(0, 0, 0, Math.PI / 2),
    );
    b.add(
      lathe(
        [
          [0.078, 0.28],
          [0.057, 0.44],
        ],
        12,
        0,
      ),
      0xc4c2b6,
      at(0, 0.002, 0, Math.PI / 2, 0, 0, 1.03, 1.03, 1),
    );
  }

  /* ---------------------------------------------------------------- the yard */

  private layout() {
    // west rows
    this.box(-28, 16.4, 90, 0, 40, 1);
    this.box(-28, 16.4, 90, 1, 40, 4);
    this.box(-28, 2, -90, 0, 20, 5);
    this.box(-28, -14, 90, 0, 40, 0);
    this.box(-28, -13.6, -90, 1, 40, 3);
    this.tunnel(-20.6, 12.4, 90, 3);
    this.box(-20.6, -6.2, -90, 0, 40, 4);
    this.box(-20.6, -3.2, 90, 1, 20, 1);
    this.box(-19, -19.4, 4, 0, 20, 2);
    // centre
    this.box(-5, 15.2, 0, 0, 40, 0);
    this.box(-8.1, 15.2, 180, 1, 20, 2);
    this.tunnel(-3.2, -17.2, 180, 5);
    this.box(11, -16.2, 90, 0, 20, 4);
    this.box(11, -16.2, -90, 1, 20, 0);
    // east rows
    this.box(18.6, 15.4, -90, 0, 40, 5);
    this.box(18.6, 15.2, 90, 1, 40, 1);
    this.tunnel(18.4, -5.4, -90, 0);
    this.box(25.6, -15.2, 0, 0, 20, 3);
    this.box(25.4, -15.2, 180, 1, 20, 2);
    // perimeter walls
    const walls: [number, number, number, number][] = [
      [-35.4, -21.8, 90, 0],
      [-35.4, -9.3, -90, 2],
      [-35.4, 3.2, 90, 4],
      [-35.4, 15.7, 90, 0],
      [-35.4, 28.2, -90, 1],
      [-25.6, 29.4, 0, 3],
      [-13.1, 29.4, 180, 5],
      [-0.6, 29.4, 0, 1],
      [11.9, 29.4, 0, 0],
      [24.4, 29.4, 180, 4],
    ];
    walls.forEach(([x, z, t, l], i) => {
      this.box(x, z, t, 0, 40, l);
      this.box(x + (i < 5 ? 0 : Math.sin(i * 9) * 0.25), z + (i < 5 ? Math.sin(i * 7) * 0.25 : 0), t + 180, 1, 40, (l + 2 + i) % 6);
    });
    this.box(35.4, -24.6, 90, 0, 20, 1);
    this.box(35.4, -24.6, -90, 1, 20, 4);
    // tank container
    this.tank(9.4, 10.8, 2);

    // low cover
    this.jersey(-3.6, 5.4, 8);
    this.jersey(-0.3, 5.9, -4);
    this.jersey(8.2, 2.6, 82);
    this.jersey(-9.6, -4.4, 48);
    this.jersey(-12.6, -7, 62);
    this.jersey(4.6, 12.4, -20);
    this.jersey(-14.6, 17.4, 90);
    this.jersey(13.8, 19.6, 12);
    this.jersey(24.2, -5.6, 90);
    this.jersey(-24.4, -22.6, 0);
    this.jersey(4.8, -22.4, -8);
    this.jersey(18, -20, 25);
    this.jersey(26.2, 21.6, 78);

    this.crate(-14.4, -13.2, 12, 1.25, 1.1, 1.25);
    this.crate(-13.1, -13.5, -6, 1.15, 1, 1.15);
    this.crate(-14.2, -13.2, 24, 0.95, 0.85, 0.95, 1.1);
    this.crate(2.1, 14.2, 3, 1.15, 0.95, 1.15);
    this.crate(3.4, 14.5, 18, 1.35, 1.65, 1.35);
    this.crate(-24.6, 19.4, 0, 1.2, 1.1, 1.2);
    this.crate(14.1, 3.4, 30, 1.2, 1.05, 1.2);
    this.crate(-17.9, 0.4, 8, 1.1, 0.95, 1.1);
    this.crate(22.7, 9.6, -12, 1.3, 1.15, 1.3);
    this.kit(-15.2, 9, 14, 1.3, 0.55, 0.7);
    this.kit(-15.1, 9.05, 4, 1.1, 0.45, 0.62, 0.55);
    this.kit(-15.4, 7.7, 80, 1.3, 0.55, 0.7, 0, 0x4a4433);
    this.kit(28.4, -21.2, 8, 1.3, 0.55, 0.7);
    this.kit(6.2, -10.6, -20, 1.3, 0.55, 0.7);
    this.kit(7.1, 21.9, 5, 1.2, 0.5, 0.66);
    this.pallet(23.6, 4.8, 6, "wrap");
    this.pallet(23.5, 3.5, -4, "sacks");
    this.pallet(-24.2, 7.4, 90, "wrap");
    this.pallet(-10.2, 1.6, 20, "sacks");
    this.pallet(13.6, -8.2, 70, "wrap");
    this.pallet(-4.2, -10.8, 12, "sacks");
    this.pallet(-23.9, -9.2, 84, "wrap");
    this.pallet(27.6, -3.2, 0, "wrap");
    this.pallet(5.6, 22.2, -10, "wrap");
    this.reel(-12.4, 22.4, 24);
    this.reel(22.6, -20.4, -30);
    this.tyres(15.9, 7.9, 4);
    this.tyres(-17.6, -16.2, 3);
    this.tyres(14.8, 24.6, 5);
    for (const [x, z] of [
      [-11, 9.4],
      [-6.4, 8.2],
      [0.2, -1.4],
      [12.4, 13.8],
      [21.2, -12.4],
      [-22.6, 21.8],
    ])
      this.pylon(x, z);
    this.drum(-24.5, -4.2, 0x2b4a63);
    this.drum(-24.1, -3.6, 0x5c5a52);
    this.drum(26.8, 9.2, 0x2b4a63);
    this.drum(12.4, -20.6, 0x5c5a52);
    this.volatile(-16.4, -9.6);
    this.volatile(-15.8, -9.9);
    this.volatile(5.4, 7.6);
    this.volatile(14.9, -13.4);
    this.volatile(15.4, -12.9);
    this.volatile(22.4, -9.4);
    this.volatile(-23.8, 2.6);
    this.volatile(-7.4, -21.4);
    this.volatile(-6.8, -21.1);
    this.volatile(24.6, 14.6);
    this.volatile(-9.8, 19.2);
    this.volatile(28.8, 2.2);

    // hard limits
    const { x0, x1, z0, z1 } = this.bounds;
    for (const [x, z, w, d] of [
      [x0 - 1, 0, 2, 70],
      [x1 + 1, 0, 2, 70],
      [0, z0 - 1, 80, 2],
      [0, z1 + 1, 80, 2],
    ])
      this.phys.add(x, z, w, d, 0, 30, 0, "concrete", { open: true, quiet: true });
  }

  private tank(x: number, z: number, turn: number) {
    const m = this.batches.metal;
    m.origin = at(x, 0, z, 0, (turn + 90) * DEG);
    const c = 0xa7aaa5;
    m.add(
      lathe(
        [
          [0, -2.72],
          [0.55, -2.68],
          [0.95, -2.5],
          [1.1, -2.2],
          [1.1, 2.2],
          [0.95, 2.5],
          [0.55, 2.68],
          [0, 2.72],
        ],
        26,
        0,
      ),
      c,
      at(0, 1.3, 0),
    );
    for (const k of [-1.6, -0.5, 0.6, 1.7]) m.add(lathe([[1.1, k], [1.125, k], [1.125, k + 0.09], [1.1, k + 0.09]], 26, 0), 0x8b8e8a, at(0, 1.3, 0));
    const f = 0x35506a;
    const hz = L20 / 2 - 0.07;
    const hx = CW / 2 - 0.07;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        m.box(0.14, CH, 0.14, sx * hx, CH / 2, sz * hz, f, 0.008);
        m.beam([sx * hx, 0.1, sz * hz], [sx * hx * 0.2, 1.2, sz * (hz - 0.35)], 0.08, 0.08, f);
      }
      for (const y of [0.08, CH - 0.08]) m.box(0.12, 0.14, L20 - 0.28, sx * hx, y, 0, f);
    }
    for (const sz of [-1, 1]) for (const y of [0.08, CH - 0.08]) m.box(CW - 0.28, 0.14, 0.12, 0, y, sz * hz, f);
    m.box(0.5, 0.05, 3.4, 0, 2.46, 0, 0x55585a);
    m.add(rod(0.24, 0, 0.12, 14, 0.01), 0x6d7072, at(0, 2.4, 0.5, Math.PI / 2));
    this.phys.add(x, z, L20, CW, 0, CH, turn * DEG, "metal", { tag: 4 });
  }

  private vehicles() {
    // yard tractor and trailer across the middle of the yard
    const X = 4.4;
    const Z = -4.6;
    const T = 81 * DEG;
    const s = this.batches.solid;
    const m = this.batches.metal;
    s.origin = m.origin = at(X, 0, Z, 0, T);
    const steel = 0x2c2f30;
    for (const k of [-0.48, 0.48]) {
      m.box(0.12, 0.3, 12, k, 1.08, 0, steel);
      m.box(0.26, 0.03, 12, k, 1.235, 0, steel);
    }
    for (let i = 0; i < 9; i++) m.box(2.36, 0.12, 0.1, 0, 1.18, -5.8 + i * 1.45, steel);
    m.box(2.44, 0.16, 0.14, 0, 1.2, -6.0, steel);
    m.box(2.44, 0.16, 0.14, 0, 1.2, 6.0, steel);
    for (const z of [3.4, 4.7]) {
      m.add(rod(0.07, -1.0, 1.0, 8), steel, at(0, 0.52, z, 0, Math.PI / 2));
      for (const k of [-1, 1]) this.wheel(k * 0.92, z, 0.52, 0.52);
    }
    for (const k of [-0.7, 0.7]) {
      m.box(0.12, 0.95, 0.12, k, 0.62, -2.9, steel);
      m.box(0.26, 0.05, 0.3, k, 0.13, -2.9, steel);
    }
    s.box(0.3, 0.13, 0.04, 0.9, 1.02, 6.1, 0x6d1712);
    s.box(0.3, 0.13, 0.04, -0.9, 1.02, 6.1, 0x6d1712);

    const c = Math.cos(T);
    const n = Math.sin(T);
    const w = (lx: number, lz: number): [number, number] => [X + lx * c + lz * n, Z - lx * n + lz * c];
    const [bx, bz] = w(0, 0.02);
    this.slot("40|2", bx, 1.26, bz, T - Math.PI / 2);
    this.phys.add(bx, bz, L40, CW, 0.98, 1.26 + CH, T - Math.PI / 2, "metal", { tag: 2 });
    const [ax, az] = w(0, 4.05);
    this.phys.add(ax, az, 2.4, 2.4, 0, 1.05, T, "metal", { quiet: true });

    // tractor
    const cab = 0x9c9a8f;
    const tz = -7.7;
    m.box(1.0, 0.26, 4.9, 0, 0.78, tz + 0.2, steel, 0.01);
    s.box(1.22, 1.78, 1.55, -0.58, 1.98, tz - 1.1, cab, 0.06);
    s.box(1.12, 0.62, 0.03, -0.58, 2.36, tz - 1.89, 0x0a0d10, 0.01, 0.0);
    s.box(0.03, 0.62, 1.05, -1.2, 2.36, tz - 1.1, 0x0a0d10);
    s.box(0.03, 0.62, 1.05, 0.04, 2.36, tz - 1.1, 0x0a0d10);
    s.box(0.9, 0.7, 0.03, -0.58, 2.3, tz - 0.31, 0x0a0d10);
    s.box(1.12, 0.92, 1.9, 0.6, 1.42, tz - 1.1, cab, 0.08);
    for (let i = 0; i < 6; i++) s.box(0.84, 0.04, 0.03, 0.6, 1.16 + i * 0.1, tz - 2.07, 0x161616);
    s.box(2.44, 0.42, 0.22, 0, 0.72, tz - 2.2, 0xa57a1c, 0.03);
    for (let i = 0; i < 7; i++) s.box(0.17, 0.4, 0.015, -1.05 + i * 0.35, 0.72, tz - 2.315, 0x15150f, 0, 0, 0, 0.6);
    for (const k of [-1, 1]) {
      s.box(0.24, 0.16, 0.06, k * 0.98, 1.06, tz - 2.12, 0xb9bbb2, 0.02);
      this.wheel(k * 1.02, tz - 1.25, 0.52, 0.34);
      this.wheel(k * 0.95, tz + 1.35, 0.52, 0.56);
      s.box(0.42, 0.05, 1.3, k * 1.02, 1.12, tz - 1.25, 0x1b1c1c, 0.01);
    }
    m.box(1.0, 0.12, 1.0, 0, 1.0, tz + 1.4, 0x1c1c1c, 0.02);
    m.add(rod(0.06, 0, 1.6, 10), 0x4a4a48, at(0.22, 1.3, tz + 0.1, Math.PI / 2));
    s.box(0.24, 0.14, 0.16, -0.58, 2.94, tz - 1.1, 0xc07a18, 0.03);
    m.box(0.5, 0.5, 1.0, -0.95, 0.75, tz + 0.1, 0x7a7c78, 0.06);
    const [cx, cz] = w(-0.55, tz - 1.1);
    this.phys.add(cx, cz, 1.24, 1.6, 0.5, 2.88, T, "metal");
    const [hx, hz] = w(0, tz + 0.0);
    this.phys.add(hx, hz, 2.4, 4.7, 0, 1.12, T, "metal");
    const [ex, ez] = w(0.6, tz - 1.1);
    this.phys.add(ex, ez, 1.14, 1.9, 0.5, 1.88, T, "metal", { quiet: true });

    // forklift
    const FX = 26.2;
    const FZ = 5.6;
    const FT = 32 * DEG;
    s.origin = m.origin = at(FX, 0, FZ, 0, FT);
    const y = 0xa67a1e;
    s.box(1.15, 0.62, 1.7, 0, 0.62, 0.1, y, 0.06);
    s.box(1.1, 0.75, 0.6, 0, 0.98, 0.85, 0x2a2b2b, 0.1);
    s.box(0.55, 0.12, 0.5, 0, 1.0, 0.25, 0x111111, 0.04);
    s.box(0.55, 0.55, 0.12, 0, 1.25, 0.52, 0x111111, 0.04, 0.15);
    for (const k of [-1, 1]) {
      m.box(0.07, 1.25, 0.07, k * 0.5, 1.52, -0.55, 0x202121, 0, -0.12);
      m.box(0.07, 1.1, 0.07, k * 0.5, 1.58, 0.75, 0x202121);
      m.box(0.12, 2.3, 0.14, k * 0.34, 1.2, -1.02, 0x2a2c2c);
      m.box(0.11, 0.05, 1.15, k * 0.28, 0.12, -1.68, 0x3a3c3c);
      m.box(0.11, 0.6, 0.05, k * 0.28, 0.4, -1.13, 0x3a3c3c);
      this.wheel(k * 0.52, -0.55, 0.33, 0.24);
      this.wheel(k * 0.5, 0.72, 0.27, 0.2);
    }
    m.box(1.1, 0.06, 1.45, 0, 2.14, 0.1, 0x202121);
    m.box(0.9, 0.09, 0.08, 0, 0.62, -1.1, 0x3a3c3c);
    m.box(0.9, 0.09, 0.08, 0, 2.3, -1.02, 0x2a2c2c);
    this.phys.add(FX, FZ, 1.2, 2.3, 0, 1.3, FT, "metal");
  }

  private wheel(x: number, z: number, r: number, w: number) {
    const s = this.batches.solid;
    const m = at(x, r, z, 0, Math.PI / 2);
    s.add(
      lathe(
        [
          [r * 0.55, -w / 2],
          [r * 0.92, -w / 2],
          [r, -w / 2 + 0.05],
          [r, w / 2 - 0.05],
          [r * 0.92, w / 2],
          [r * 0.55, w / 2],
        ],
        20,
        0,
      ),
      0x131314,
      m,
    );
    s.add(
      lathe(
        [
          [0, -w / 2 + 0.05],
          [r * 0.2, -w / 2 + 0.02],
          [r * 0.3, -w / 2 + 0.09],
          [r * 0.56, -w / 2 + 0.01],
          [r * 0.56, w / 2 - 0.01],
          [r * 0.3, w / 2 - 0.09],
          [r * 0.2, w / 2 - 0.02],
          [0, w / 2 - 0.05],
        ],
        14,
        0,
      ),
      0x77776f,
      m,
    );
  }

  private structures() {
    const s = this.batches.solid;
    const m = this.batches.metal;
    const c = this.batches.stone;
    // loading dock and warehouse along the east side
    s.origin = m.origin = c.origin = new THREE.Matrix4();
    const wx = 34;
    c.box(3.4, 1.1, 25, wx - 1.7, 0.55, -4, 0x7f7c74, 0.03);
    this.phys.add(wx - 1.7, -4, 3.4, 25, 0, 1.1, 0, "concrete");
    for (let i = 0; i < 25; i++) s.box(0.02, 0.2, 0.5, wx - 3.41, 0.98, -16 + i, i % 2 ? 0x1a1a18 : 0xae8422);
    for (const [z0, dir] of [
      [8.5, 1],
      [-16.5, -1],
    ] as const) {
      for (let i = 0; i < 3; i++) {
        const h = 0.825 - i * 0.275;
        const z = z0 + dir * (0.2 + i * 0.4);
        c.box(1.8, h, 0.4, wx - 1.0, h / 2, z, 0x76736b, 0.015);
        this.phys.add(wx - 1.0, z, 1.8, 0.4, 0, h, 0, "concrete", { quiet: true });
      }
    }
    // no thickness needed behind the wall, only a face and a roof line
    s.box(20, 10.4, 52, wx + 10, 5.2, 4, 0x5d6663);
    for (let i = 0; i < 104; i++) s.box(0.07, 9.4, 0.16, wx - 0.03, 5.7, -21.7 + i * 0.5, 0x5a6360);
    c.box(0.12, 1.05, 52, wx - 0.04, 0.52, 4, 0x6c6a63);
    m.box(0.5, 0.5, 52.4, wx + 0.1, 10.5, 4, 0x3a4040);
    this.phys.add(wx + 5, 4, 10, 52, 0, 10.4, 0, "metal", { tag: 9 });
    const door = (z: number, y: number, w: number, h: number, tone: number) => {
      const n = Math.round(h / 0.22);
      for (let i = 0; i < n; i++) m.box(0.09, h / n - 0.018, w, wx - 0.05, y + (i + 0.5) * (h / n), z, tone, 0.012);
      for (const k of [-1, 1]) {
        m.box(0.2, h + 0.24, 0.16, wx - 0.1, y + h / 2 + 0.05, z + k * (w / 2 + 0.08), 0xa27b20);
      }
      m.box(0.34, 0.42, w + 0.4, wx - 0.16, y + h + 0.2, z, 0x3a4040, 0.02);
    };
    door(-12.4, 1.1, 3.2, 3, 0x7d8582);
    door(-4.4, 1.1, 3.2, 3, 0x6f7774);
    door(3.6, 1.1, 3.2, 3, 0x7d8582);
    door(14.6, 0, 4.6, 4.6, 0x737b78);
    for (const z of [-12.4, -4.4, 3.6]) for (const k of [-1.35, 1.35]) s.box(0.16, 0.5, 0.3, wx - 3.46, 0.7, z + k, 0x111111, 0.02);
    // canopy
    m.box(3.7, 0.1, 25.6, wx - 1.85, 5.45, -4, 0x454c4c);
    m.box(0.1, 0.34, 25.6, wx - 3.7, 5.36, -4, 0x3a4040);
    for (let i = 0; i < 5; i++) {
      const z = -15.6 + i * 5.8;
      m.beam([wx, 7.2, z], [wx - 3.4, 5.5, z], 0.06, 0.06, 0x3a4040);
      m.box(3.5, 0.14, 0.1, wx - 1.8, 5.34, z, 0x3a4040);
    }
    this.phys.add(wx - 1.85, -4, 3.7, 25.6, 5.3, 5.5, 0, "metal", { quiet: true });

    // site office
    const ox = 29.6;
    const oz = 17.6;
    s.origin = m.origin = c.origin = at(ox, 0, oz, 0, 0);
    for (const k of [-1, 1]) for (const q of [-2.6, 0, 2.6]) c.box(0.4, 0.3, 0.4, k * 0.95, 0.15, q, 0x6e6b64);
    s.box(2.5, 2.55, 6, 0, 1.58, 0, 0x87908e, 0.04);
    for (let i = 0; i < 20; i++) {
      s.box(0.02, 2.3, 0.05, -1.255, 1.58, -2.85 + i * 0.3, 0x7b8482);
      if (i < 8) s.box(0.05, 2.3, 0.02, -1.05 + i * 0.3, 1.58, 3.005, 0x7b8482);
    }
    s.box(2.6, 0.12, 6.1, 0, 2.9, 0, 0x4d5452, 0.02);
    s.box(0.05, 2.0, 0.86, -1.27, 1.32, 1.9, 0x5a6260, 0.01);
    m.box(0.06, 0.03, 0.12, -1.32, 1.3, 1.6, 0xb0b2ac);
    for (const z of [-1.7, 0.2]) {
      s.box(0.07, 1.02, 1.32, -1.26, 1.85, z, 0x3b4240, 0.01);
      for (let i = 0; i < 7; i++) s.box(0.02, 0.035, 1.12, -1.31, 1.47 + i * 0.125, z, 0x5d5a50, 0, 0.0, 0, 0.5);
    }
    s.box(0.6, 0.02, 0.9, -1.55, 0.29, 1.9, 0x55595a);
    s.box(0.55, 0.15, 0.9, -1.55, 0.08, 1.9, 0x44484a);
    m.box(0.42, 0.62, 0.9, 0.4, 3.27, -1.8, 0x9a9d98, 0.03);
    m.add(rod(0.24, 0, 0.03, 16), 0x2a2c2c, at(0.17, 3.27, -1.8, 0, Math.PI / 2));
    this.phys.add(ox, oz, 2.5, 6, 0, 2.95, 0, "metal", { tag: 4 });
    const win = new THREE.PlaneGeometry(1.16, 0.88);
    for (const z of [-1.7, 0.2]) {
      const w = new THREE.Mesh(win, this.windows);
      w.position.set(ox - 1.298, 1.85, oz + z);
      w.rotation.y = -Math.PI / 2;
      this.group.add(w);
    }

    // north barrier with chain-link on top
    for (let i = 0; i < 23; i++) this.jersey(-33.2 + i * 3.02, -28.1, 0, 2.96);
    s.origin = m.origin = new THREE.Matrix4();
    for (let i = 0; i < 24; i++) m.add(rod(0.032, 0, 2.1, 6, 0), 0x7c7f7e, at(-34.6 + i * 3.02, 0.8, -28.1, Math.PI / 2));
    m.add(rod(0.026, -35, 35, 6, 0), 0x7c7f7e, at(0, 2.84, -28.1, 0, Math.PI / 2));
    const fence = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 2),
      plain({ map: makeFence(4), transparent: true, alphaTest: 0.08, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.5, depthWrite: false }),
    );
    const fuv = fence.geometry.attributes.uv;
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * 210, fuv.getY(i) * 6);
    fence.position.set(0, 1.84, -28.1);
    this.group.add(fence);

    for (const x of [-15, 17]) this.crane(x);

    // light masts
    const masts: [number, number, number, number, boolean][] = [
      [-15.4, 21.4, -9, 10, false],
      [13.4, 6.6, 5, 2, false],
      [-16.6, -12.8, -10, -10, false],
      [28.6, -18.8, 17, -13, true],
    ];
    for (const [x, z, ax, az, cool] of masts) this.mast(x, z, ax, az, cool);
  }

  private crane(x: number) {
    const m = this.batches.solid;
    m.origin = at(x, 0, 0);
    const c = 0x8a4129;
    const d = 0x7a3823;
    const zl = -25.1;
    const zw = -38;
    for (const k of [-7, 7]) {
      for (const z of [zl, zw]) {
        m.box(1.15, 30, 1.15, k, 16, z, c, 0.05);
        m.box(2.9, 1.0, 1.05, k, 0.78, z, 0x33383a, 0.06);
        for (const q of [-1.1, -0.38, 0.38, 1.1]) m.add(rod(0.3, -0.36, 0.36, 14, 0.02), 0x202323, at(k + q, 0.3, z, 0, 0));
        m.box(1.5, 0.5, 1.3, k, 1.5, z, c, 0.05);
      }
      m.box(0.9, 1.3, 13, k, 14, (zl + zw) / 2, c);
      m.box(0.8, 1.1, 13, k, 29, (zl + zw) / 2, c);
      m.beam([k, 14.6, zl], [k, 28.6, zw], 0.4, 0.4, d);
      if (Math.abs(k) === 7) {
        this.phys.add(x + k, zl, 2.9, 1.1, 0, 1.75, 0, "metal");
        this.phys.add(x + k, zl, 1.2, 1.2, 1.7, 14, 0, "metal", { quiet: true });
      }
      // hazard bands
      for (let i = 0; i < 6; i++) m.box(1.18, 0.16, 1.18, k, 2.0 + i * 0.32, zl, i % 2 ? 0x191917 : 0xaf8421);
      m.beam([k, 31, zl], [k * 0.35, 45, -33], 0.5, 0.5, c);
      m.beam([k, 31, zw], [k * 0.35, 45, -33], 0.5, 0.5, c);
    }
    for (const z of [zl, zw]) {
      m.box(14, 1.4, 0.9, 0, 15.2, z, c);
      m.box(14, 1.2, 0.9, 0, 29.6, z, c);
      m.beam([-6.6, 15.8, z], [6.6, 29, z], 0.34, 0.34, d);
    }
    m.box(6, 0.8, 0.8, 0, 45, -33, c);
    for (const k of [-2.4, 2.4]) {
      m.box(0.8, 1.5, 76, k, 31.2, -52, c);
      for (const [z, y] of [
        [-62, 32],
        [-84, 32],
        [-18, 32],
      ])
        m.beam([k, 45, -33], [k, y, z], 0.14, 0.14, d);
    }
    for (let i = 0; i < 14; i++) m.box(4.8, 0.3, 0.3, 0, 31.8, -16 - i * 5.6, d);
    m.box(6.4, 3.6, 8, 0, 33.8, -19.5, 0x777a75, 0.1);
    m.box(1.9, 2.1, 2.2, 1.2, 28.6, -42, 0x8b8e89, 0.1);
    m.box(1.7, 0.9, 0.04, 1.2, 28.7, -43.12, 0x0b1013);
    // spreader with a box on the hook
    for (const k of [-2.2, 2.2]) for (const z of [-34.2, -32.6]) m.beam([k, 30.4, z], [k, 17.6, z], 0.05, 0.05, 0x1c1d1d);
    m.box(11.6, 0.4, 0.8, 0, 17.4, -33.4, 0xa27b20, 0.04);
    m.box(0.5, 0.4, 2.4, -5.8, 17.4, -33.4, 0xa27b20);
    m.box(0.5, 0.4, 2.4, 5.8, 17.4, -33.4, 0xa27b20);
    this.slot(`far|${x < 0 ? 1 : 4}`, x, 14.6, -33.4, 0);
    for (const [bx, by, bz] of [
      [x, 46, -33],
      [x, 32.4, -89.6],
      [x - 7, 31.6, zl],
    ])
      this.beacon(bx, by, bz, 0xff2a14, 3.4);
    const bulb = new THREE.SphereGeometry(0.22, 8, 6);
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(bulb, this.bulbs);
      b.position.set(x + (i % 2 ? 2.9 : -2.9), 30.3, -26 - i * 10);
      this.group.add(b);
      if (i < 4) this.beacon(b.position.x, b.position.y, b.position.z, 0xffd9a8, 2.6, true);
    }
  }

  private beacon(x: number, y: number, z: number, color: number, size: number, steady = false) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    s.userData = { color: new THREE.Color(color), steady, phase: x * 0.7 };
    this.beacons.push(s);
    this.group.add(s);
  }

  private mast(x: number, z: number, ax: number, az: number, cool: boolean) {
    const H = 17.5;
    const m = this.batches.metal;
    m.origin = at(x, 0, z);
    this.batches.stone.origin = m.origin;
    this.batches.stone.box(1.3, 0.95, 1.3, 0, 0.475, 0, 0x8c8a82, 0.05);
    this.batches.solid.origin = m.origin;
    for (const [dx, dz, ry] of [
      [0, 0.655, 0],
      [0, -0.655, 0],
      [0.655, 0, Math.PI / 2],
      [-0.655, 0, Math.PI / 2],
    ])
      for (let i = 0; i < 4; i++)
        this.batches.solid.add(cbox(0.2, 0.42, 0.012), i % 2 ? 0x171715 : 0xaf8421, at(dx + (ry ? 0 : -0.45 + i * 0.3), 0.5, dz + (ry ? -0.45 + i * 0.3 : 0), 0, ry, 0));
    m.post(0.2, 0.1, H - 0.8, 0, 0.9, 0, 0x6f7375, 10);
    m.add(rod(1.15, 0, 0.1, 16, 0.01), 0x4a4e50, at(0, H, 0, Math.PI / 2));
    const face = Math.atan2(ax - x, az - z);
    for (let i = 0; i < 6; i++) {
      const a = face + (i - 2.5) * 0.44;
      const bx = Math.sin(a) * 1.2;
      const bz = Math.cos(a) * 1.2;
      m.add(cbox(0.52, 0.42, 0.24, 0.03), 0x34383a, at(bx, H - 0.1, bz, 0.72, a, 0));
      const lens = new THREE.Mesh(LENS, this.bulbs);
      lens.position.set(x + bx + Math.sin(a) * 0.1, H - 0.19, z + bz + Math.cos(a) * 0.1);
      lens.rotation.set(0.72, a, 0, "YXZ");
      this.group.add(lens);
    }
    this.phys.add(x, z, 1.3, 1.3, 0, 0.95, 0, "concrete");
    this.phys.add(x, z, 0.36, 0.36, 0.9, H, 0, "metal", { quiet: true });

    const light = new THREE.SpotLight(cool ? COOL : WARM, 0, 62, 0.98, 0.6, 2);
    light.position.set(x + Math.sin(face) * 1.2, H - 0.5, z + Math.cos(face) * 1.2);
    light.target.position.set(ax, 0, az);
    if (this.quality !== "low") {
      light.castShadow = true;
      const n = this.quality === "high" ? 1536 : 1024;
      light.shadow.mapSize.set(n, n);
      light.shadow.camera.near = 3;
      light.shadow.camera.far = 60;
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.04;
      light.shadow.radius = 2.2;
      light.shadow.autoUpdate = false;
      light.shadow.needsUpdate = true;
    }
    this.group.add(light, light.target);

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(13, 17, 40, 1, true),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: (cool ? COOL : WARM).clone() }, uPower: { value: 0 }, uNoise: U.uNoise, uTime: U.uTime },
        vertexShader: /* glsl */ `
          varying float vH; varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main() {
            vH = 1. - uv.y;
            vec4 w = modelMatrix * vec4(position, 1.);
            vW = w.xyz;
            vN = normalize(mat3(modelMatrix) * normal);
            vV = normalize(cameraPosition - w.xyz);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uPower, uTime; uniform sampler2D uNoise;
          varying float vH; varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main() {
            float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.4);
            float n = texture2D(uNoise, vW.xz * .02 + vec2(uTime * .012, vW.y * .03)).r;
            float a = e * pow(1. - vH, 1.7) * smoothstep(0., .05, vH) * (.55 + .7 * n);
            gl_FragColor = vec4(uColor * a * uPower, 1.);
          }`,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
      }),
    );
    const tilt = new THREE.Vector3(ax - light.position.x, -H, az - light.position.z).normalize();
    tilt.lerp(new THREE.Vector3(0, -1, 0), 0.45).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), tilt);
    cone.position.copy(light.position).addScaledVector(tilt, 8.4);
    cone.renderOrder = 5;
    this.group.add(cone);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    glow.position.copy(light.position);
    glow.scale.setScalar(9);
    this.group.add(glow);
    this.lamps.push({ light, cone, glow, level: 0, flicker: 1 });
  }

  private backdrop() {
    const r = rng(5);
    const any = () => (r() * 6) | 0;
    for (let row = 0; row < 7; row++)
      for (let i = 0; i < 6; i++) {
        const h = 2 + ((r() * 3) | 0);
        const base = row === 0 ? 2 : 0;
        const top = row === 0 ? (r() > 0.45 ? 3 : 2) : h + 1;
        for (let l = base; l < top; l++) this.slot(`far|${any()}`, -35.4 - row * 2.7 - (row > 2 ? 5 : 0), l * CH, -34 + i * 12.55, (r() > 0.5 ? 90 : -90) * DEG);
      }
    for (let row = 0; row < 5; row++)
      for (let i = 0; i < 7; i++) {
        const h = 2 + ((r() * 3) | 0);
        const base = row === 0 ? 2 : 0;
        const top = row === 0 ? (r() > 0.45 ? 3 : 2) : h + 1;
        for (let l = base; l < top; l++) this.slot(`far|${any()}`, -38 + i * 12.55, l * CH, 29.4 + row * 2.7 + (row > 1 ? 6 : 0), (r() > 0.5 ? 0 : 180) * DEG);
      }
    // ship
    const s = this.batches.solid;
    s.origin = at(0, 0, HULL_Z - 15.5, 0, Math.PI / 2);
    const hull: V2[] = [
      [-92, -4],
      [-96, 4],
      [-97, 9.4],
      [96, 9.4],
      [110, 12.6],
      [100, -4],
    ];
    s.add(prism(hull, 15.5, 1.2), 0x1c2a36);
    const boot: V2[] = [
      [-91, -4],
      [-93.5, 0.4],
      [101, 0.4],
      [99, -4],
    ];
    s.add(prism(boot, 15.56, 0.1), 0x5a2118);
    s.origin = at(0, 0, 0);
    for (let i = 0; i < 24; i++) s.box(0.08, 1.1, 0.08, -92 + i * 8, 9.9, HULL_Z - 0.4, 0x8a8c86);
    s.box(188, 0.06, 0.06, 0, 10.4, HULL_Z - 0.4, 0x8a8c86);
    for (let i = 0; i < 13; i++) {
      const x = -72 + i * 13;
      if (x > -66 && x < -40) continue;
      for (let row = 0; row < 3; row++) {
        const h = 2 + ((r() * 3.4) | 0);
        for (let l = 0; l < h; l++) this.slot(`far|${any()}`, x, 9.9 + l * CH, HULL_Z - 3.4 - row * 2.7, (r() > 0.5 ? 0 : 180) * DEG);
      }
    }
    s.box(15, 27, 27, -53, 23, HULL_Z - 15.5, 0x8e9089, 0.2);
    s.box(17, 3.2, 31, -53, 35, HULL_Z - 15.5, 0x9b9d96, 0.2);
    s.box(17.2, 1.2, 30, -53, 35.4, HULL_Z - 15.5, 0x0b1013);
    s.box(7, 9, 7, -62.5, 38, HULL_Z - 17, 0x1c2a36, 0.4);
    s.box(0.5, 13, 0.5, -52, 43, HULL_Z - 15, 0x7c7e78);
    const lit = new Batch();
    for (let f = 0; f < 7; f++)
      for (let i = 0; i < 8; i++) if (r() > 0.42) lit.box(0.9, 0.62, 0.06, -59 + i * 1.75, 13.4 + f * 3, HULL_Z - 1.96, 0xffffff);
    const lm = new THREE.Mesh(lit.build(), this.windows);
    this.group.add(lm);
    this.beacon(-52, 49.6, HULL_Z - 15, 0xff2a14, 4);
    // quay edge
    const c = this.batches.stone;
    c.origin = new THREE.Matrix4();
    c.box(240, 4.4, 1.4, 0, -1.98, -40.4, 0x7f7c74, 0.08);
    for (let i = 0; i < 19; i++) {
      const x = -81 + i * 9;
      this.batches.metal.origin = at(x, 0.2, -39.9);
      this.batches.metal.add(
        lathe(
          [
            [0.3, 0],
            [0.2, 0.1],
            [0.17, 0.32],
            [0.3, 0.42],
            [0.3, 0.52],
            [0, 0.56],
          ],
          14,
          0,
        ),
        0xa27b20,
        at(0, 0, 0, Math.PI / 2),
      );
      if (i % 3 === 0) this.batches.solid.beam([x, 0.5, -40], [x + 5, 9.6, HULL_Z + 0.1], 0.09, 0.09, 0x3a3730);
    }
    // far shore
    s.origin = new THREE.Matrix4();
    const rr = rng(9);
    for (let i = 0; i < 26; i++) s.box(26 + rr() * 44, 5 + rr() * 16, 10, -420 + i * 34, 0, -430 - rr() * 60, 0x15191c);
    const pts: number[] = [];
    const cols: number[] = [];
    const col = new THREE.Color();
    for (let i = 0; i < 260; i++) {
      pts.push(-460 + rr() * 920, 1.5 + rr() * rr() * 20, -422 - rr() * 4);
      col.set(rr() > 0.3 ? 0xffb469 : rr() > 0.5 ? 0xcfe2ff : 0xff5a3c).multiplyScalar(0.35 + rr() * 1.4);
      cols.push(col.r, col.g, col.b);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    pg.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    this.shore = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.group.add(new THREE.Points(pg, this.shore));
  }
  private shore!: THREE.PointsMaterial;

  /** Turns collected placements into instanced meshes. */
  private fill(mats: THREE.MeshStandardMaterial[]) {
    const shapes: Record<string, THREE.BufferGeometry> = {
      "40": container(L40, false),
      "20": container(L20, false),
      "40o": container(L40, true),
      far: distant(),
    };
    for (const side of [-1, 1]) {
      const g = new Panels();
      const from = side > 0 ? 0 : 0.5;
      leaf(g, 0.02, CW / 2, from, from + 0.5);
      // back of the leaf
      const zs = [CW / 2 - from * CW, CW / 2 - (from + 0.5) * CW];
      g.quad([0, 0.14, zs[1]], [0, 0.14, zs[0]], [0, CH - 0.12, zs[0]], [0, CH - 0.12, zs[1]], [px(SHEET.inner, 0, 0), px(SHEET.inner, 1, 0), px(SHEET.inner, 1, 1), px(SHEET.inner, 0, 1)], 0.7);
      g.box(0, 0.12, Math.min(...zs), 0.022, 0.16, Math.max(...zs), SHEET.rubber, 0.6);
      const geo = g.build();
      // hinge line on the origin
      geo.translate(0, 0, (-side * CW) / 2);
      shapes[`door${side}`] = geo;
    }
    const tint = new THREE.Color();
    for (const [key, { m, tint: t }] of this.slots) {
      const [shape, l] = key.split("|");
      // One InstancedMesh per map cell: same geometry/material/instances,
      // but each cell's bounding sphere lets frustum culling skip the
      // containers behind the camera instead of drawing every instance.
      const cells = new Map<string, number[]>();
      m.forEach((q, i) => {
        const k = `${Math.floor(q.elements[12] / 16)},${Math.floor(q.elements[14] / 16)}`;
        let list = cells.get(k);
        if (!list) cells.set(k, (list = []));
        list.push(i);
      });
      for (const list of cells.values()) {
        const mesh = new THREE.InstancedMesh(shapes[shape], mats[+l], list.length);
        list.forEach((src, i) => {
          mesh.setMatrixAt(i, m[src]);
          mesh.setColorAt(i, tint.setRGB(t[src], t[src], t[src] * 0.99));
        });
        mesh.castShadow = shape !== "far";
        mesh.receiveShadow = shape !== "far";
        mesh.computeBoundingSphere();
        this.group.add(mesh);
      }
    }
  }

  private props() {
    const { solid, metal, stone } = this.batches;
    const add = (b: Batch, m: THREE.Material) => {
      // Chunked: identical triangles/materials, tight per-chunk bounds so
      // off-screen yard sections are frustum-culled instead of always drawn.
      for (const g of b.buildChunked(16)) {
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    };
    add(solid, weathered({ vertexColors: true, roughness: 0.7, metalness: 0.02 }, { grime: 0.7, bump: 0.25 }));
    add(metal, weathered({ vertexColors: true, roughness: 0.46, metalness: 0.55 }, { grime: 0.75, bump: 0.18 }));
    add(stone, weathered({ vertexColors: true, roughness: 0.92, metalness: 0 }, { grime: 0.85, bump: 0.36, scale: 0.6 }));

    const b = new Batch();
    b.add(BARREL(), 0x8c1f14, at(0, 0, 0, Math.PI / 2));
    b.add(
      lathe(
        [
          [0.2925, 0.36],
          [0.2925, 0.52],
        ],
        18,
        0,
      ),
      0xb08a22,
      at(0, 0, 0, Math.PI / 2),
    );
    this.barrelMesh = new THREE.InstancedMesh(
      b.build(),
      weathered({ vertexColors: true, roughness: 0.42, metalness: 0.35 }, { grime: 0.55, bump: 0.15 }),
      this.barrels.length,
    );
    this.barrelMesh.castShadow = this.barrelMesh.receiveShadow = true;
    this.barrels.forEach((q, i) => this.barrelMesh.setMatrixAt(i, at(q.x, 0, q.z, 0, i * 1.7, 0)));
    this.barrelMesh.computeBoundingSphere();
    this.group.add(this.barrelMesh);

    const sign = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry: number) => {
      const q = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        plain({ map: tex, transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      q.position.set(x, y, z);
      q.rotation.y = ry;
      q.receiveShadow = true;
      this.group.add(q);
    };
    sign(
      makeSign(
        1024,
        256,
        (g, face) => {
          g.fillStyle = "#c9cbc2";
          g.font = `800 expanded 210px ${face}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText("BERTH 9", 512, 138);
        },
        0.46,
      ),
      17,
      4.25,
      33.9,
      7.9,
      -4,
      -Math.PI / 2,
    );
    sign(
      makeSign(
        512,
        256,
        (g, face) => {
          g.fillStyle = "#b08a22";
          g.fillRect(0, 0, 512, 256);
          g.fillStyle = "#15150f";
          g.fillRect(12, 12, 488, 232);
          g.fillStyle = "#b08a22";
          g.font = `700 semi-expanded 64px ${face}`;
          g.textAlign = "center";
          g.fillText("HARD HATS", 256, 104);
          g.font = `500 condensed 46px ${face}`;
          g.fillText("BEYOND THIS POINT", 256, 178);
        },
        0.34,
      ),
      1.7,
      0.85,
      33.9,
      2.6,
      18.6,
      -Math.PI / 2,
    );
    sign(
      makeSign(
        256,
        256,
        (g, face) => {
          g.fillStyle = "#c9cbc2";
          g.font = `800 230px ${face}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText("3", 128, 140);
        },
        0.42,
      ),
      1.7,
      1.7,
      33.87,
      6.4,
      14.6,
      -Math.PI / 2,
    );
  }

  /** Hides a spent barrel. */
  spend(b: Barrel) {
    b.alive = false;
    this.phys.remove(b.box);
    this.barrelMesh.setMatrixAt(b.i, at(b.x, -50, b.z));
    this.barrelMesh.instanceMatrix.needsUpdate = true;
  }

  restock() {
    for (const b of this.barrels) {
      if (!b.alive) this.phys.boxes.push(b.box);
      b.alive = true;
      b.hp = 40;
      b.fuse = -1;
      this.barrelMesh.setMatrixAt(b.i, at(b.x, 0, b.z, 0, b.i * 1.7, 0));
    }
    this.barrelMesh.instanceMatrix.needsUpdate = true;
  }

  private floor(aniso: number) {
    const size = this.quality === "low" ? 1024 : 2048;
    const [x0, z0, span] = U.uYardBox.value.toArray();
    U.uYard.value = makeYardMap(size, span, x0, z0, {
      white: (g, face) => {
        g.strokeStyle = g.fillStyle = "#fff";
        g.lineWidth = 0.14;
        for (const x of [-15.9, 14.6]) {
          g.setLineDash([2, 1.4]);
          g.beginPath();
          g.moveTo(x, -21);
          g.lineTo(x, 27);
          g.stroke();
        }
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(-34, -21);
        g.lineTo(34, -21);
        g.moveTo(-34, -20.6);
        g.lineTo(34, -20.6);
        g.stroke();
        const arrow = (x: number, z: number, s: number) => {
          g.beginPath();
          g.moveTo(x, z - 1.8 * s);
          g.lineTo(x + 0.55, z - 0.5 * s);
          g.lineTo(x + 0.17, z - 0.5 * s);
          g.lineTo(x + 0.17, z + 1.6 * s);
          g.lineTo(x - 0.17, z + 1.6 * s);
          g.lineTo(x - 0.17, z - 0.5 * s);
          g.lineTo(x - 0.55, z - 0.5 * s);
          g.fill();
        };
        arrow(1.6, 20.4, 1);
        arrow(-17.8, 5, -1);
        arrow(22, -1, 1);
        g.font = `700 condensed 1.9px ${face}`;
        g.textAlign = "center";
        g.save();
        g.scale(1, 1.5);
        g.fillText("9A", -0.8, 9.9 / 1.5);
        g.fillText("9B", 21.8, 24.6 / 1.5);
        g.fillText("SLOW", 1.6, 25.8 / 1.5);
        g.restore();
        for (let i = 0; i < 7; i++) g.fillRect(-1.6 + i * 1, 17.6, 0.5, 1.3);
      },
      yellow: (g, face) => {
        g.strokeStyle = g.fillStyle = "#fff";
        g.lineWidth = 0.13;
        for (const [x, z, w, h] of [
          [-29.6, 9.8, 3.2, 13.2],
          [-29.6, -20.6, 3.2, 13.2],
          [-22.2, 5.8, 3.2, 13.2],
          [-22.2, -12.8, 3.2, 13.2],
          [-11.6, 13.6, 13.2, 3.2],
          [17, 8.8, 3.2, 13.2],
          [16.8, -12, 3.2, 13.2],
          [6, 9.2, 6.8, 3.2],
          [22.2, -16.8, 6.8, 3.2],
        ])
          g.strokeRect(x, z, w, h);
        g.lineWidth = 0.2;
        g.beginPath();
        g.moveTo(-34, -23.2);
        g.lineTo(34, -23.2);
        g.moveTo(-34, -27);
        g.lineTo(34, -27);
        g.stroke();
        g.lineWidth = 0.16;
        g.save();
        g.beginPath();
        g.rect(29.4, -17, 1.2, 26);
        g.clip();
        for (let i = 0; i < 40; i++) {
          g.beginPath();
          g.moveTo(28.6, -18 + i * 0.8);
          g.lineTo(31.4, -20.4 + i * 0.8);
          g.stroke();
        }
        g.restore();
        g.font = `700 condensed 1.3px ${face}`;
        g.textAlign = "center";
        g.fillText("CRANE TRACK", 0, -23.7);
        g.fillText("KEEP CLEAR", 26, -23.7);
        g.fillText("KEEP CLEAR", -26.5, -23.7);
      },
      stain: (g) => {
        const r = rng(17);
        g.strokeStyle = "rgba(255,255,255,.34)";
        for (let i = 0; i < 34; i++) {
          g.lineWidth = 0.24;
          const x = -30 + r() * 60;
          const z = -26 + r() * 52;
          const a = r() * 0.5 - 0.25 + (r() > 0.4 ? Math.PI / 2 : 0);
          const l = 4 + r() * 12;
          for (const k of [-0.95, 0.95]) {
            g.beginPath();
            const ox = -Math.sin(a) * k;
            const oz = Math.cos(a) * k;
            g.moveTo(x + ox, z + oz);
            g.quadraticCurveTo(x + ox + Math.cos(a) * l * 0.5 + r() * 0.6, z + oz + Math.sin(a) * l * 0.5, x + ox + Math.cos(a + 0.1) * l, z + oz + Math.sin(a + 0.1) * l);
            g.stroke();
          }
        }
        for (let i = 0; i < 90; i++) {
          const x = -33 + r() * 66;
          const z = -27 + r() * 54;
          const s = 0.2 + r() * r() * 1.5;
          const k = g.createRadialGradient(x, z, 0, x, z, s);
          k.addColorStop(0, `rgba(255,255,255,${0.5 + r() * 0.5})`);
          k.addColorStop(0.7, "rgba(255,255,255,.3)");
          k.addColorStop(1, "rgba(255,255,255,0)");
          g.fillStyle = k;
          g.fillRect(x - s, z - s, s * 2, s * 2);
        }
      },
      shade: (g, soft) => {
        const far = -4 * span;
        const rects = (grow: number, a: number) => {
          g.fillStyle = `rgba(255,255,255,${a})`;
          for (const b of this.phys.boxes) {
            if (b.y0 > 0.4 || b.y1 < 0.4 || b.open) continue;
            g.save();
            g.translate(b.x + far, b.z);
            g.rotate(-Math.atan2(b.s, b.c));
            g.fillRect(-b.hx - grow, -b.hz - grow, (b.hx + grow) * 2, (b.hz + grow) * 2);
            g.restore();
          }
        };
        soft(2.4);
        rects(0.1, 0.55);
        soft(0.55);
        rects(0.02, 0.75);
        // the open containers and the canopy are dark underneath
        g.shadowBlur *= 2;
        g.fillStyle = "rgba(255,255,255,.5)";
        for (const [x, z, w, h] of [
          [-20.6, 12.4, 2.4, 12],
          [-3.2, -17.2, 12, 2.4],
          [18.4, -5.4, 2.4, 12],
        ])
          g.fillRect(x - w / 2 + far, z - h / 2, w, h);
      },
    });
    const g = new THREE.PlaneGeometry(320, 170);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 45);
    const m = new THREE.Mesh(g, yard({ roughness: 0.9, metalness: 0, normalMap: null }));
    m.receiveShadow = true;
    // kept off the mirror pass
    m.layers.set(1);
    this.group.add(m);
    for (const z of [-25.75, -24.45]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(140, 0.03, 0.09), weathered({ color: 0x5a5d5e, roughness: 0.32, metalness: 0.9 }, { grime: 0.4 }));
      rail.position.set(0, 0.012, z + 0.02);
      rail.receiveShadow = true;
      this.group.add(rail);
    }
    const w = new THREE.PlaneGeometry(1000, 420);
    w.rotateX(-Math.PI / 2);
    w.translate(0, -2.5, -250);
    this.group.add(new THREE.Mesh(w, sea({ color: 0x0b151a, roughness: 0.16, metalness: 0 })));
    void aniso;
  }

  /* ---------------------------------------------------------------- sky, light, weather */

  private skyAndWeather() {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uMiddle: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uGlowPower: { value: 0 },
        uDisc: { value: 0 },
        uLit: { value: new THREE.Color() },
        uDark: { value: new THREE.Color() },
        uCover: { value: 0 },
        uStars: { value: 0 },
        uCity: { value: 0 },
        uFlash: { value: 0 },
        uFog: { value: new THREE.Color() },
        uDensity: { value: 0 },
        uNight: { value: 0 },
        uFogSun: U.uFogSun,
        uFogFall: U.uFogFall,
        uSunDir: U.uSunDir,
        uNoise: U.uNoise,
        uTime: U.uTime,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uMiddle, uHorizon, uGlow, uLit, uDark, uFog, uFogSun, uSunDir;
        uniform float uGlowPower, uDisc, uCover, uStars, uCity, uFlash, uDensity, uFogFall, uTime, uNight;
        uniform sampler2D uNoise;
        varying vec3 vDir;
        ${FOG_FN}
        void main() {
          vec3 rd = normalize(vDir);
          float h = max(rd.y, 0.);
          vec3 col = mix(uHorizon, uMiddle, smoothstep(0., .2, h));
          col = mix(col, uZenith, smoothstep(.1, .75, h));
          float sd = max(dot(rd, uSunDir), 0.);
          col += uGlow * uGlowPower * (pow(sd, 5.) * .16 + pow(sd, 40.) * .4 + pow(sd, 400.) * .8);
          vec2 q = rd.xz / (rd.y + .14);
          vec2 drift = vec2(uTime * .0022, uTime * .0011);
          if (uStars > 0.) {
            vec2 sp = rd.xz / (1. + rd.y) * 210.;
            vec2 id = floor(sp);
            float r = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
            float s = smoothstep(.985, 1., r) * exp(-dot(fract(sp) - .5, fract(sp) - .5) * 26.);
            col += vec3(.8, .9, 1.) * s * uStars * smoothstep(.02, .3, h) * 1.4;
          }
          float disc = smoothstep(.99945, .9998, sd);
          col += uGlow * uDisc * disc;
          float c1 = texture2D(uNoise, q * .11 + drift).r;
          float c2 = texture2D(uNoise, q * .31 + drift * 2.2 + .4).b;
          float c3 = texture2D(uNoise, q * .9 + drift * 3.).g;
          float c = c1 * .6 + c2 * .3 + c3 * .1;
          float cl = smoothstep(.72 - uCover * .52, .98 - uCover * .42, c) * smoothstep(.0, .16, rd.y);
          float thick = smoothstep(.3, .85, c);
          vec3 cc = mix(uLit, uDark, clamp(thick * .9 + h * .35, 0., 1.));
          cc += uGlow * uGlowPower * pow(sd, 7.) * (1. - thick * .7) * .4;
          cc += vec3(.75, .85, 1.) * uFlash * (.3 + .7 * c2) * .8;
          col = mix(col, cc, cl * .94);
          col += vec3(.5, .6, .8) * uFlash * .12;
          col += vec3(1., .52, .2) * uCity * exp(-h * 9.) * .11;
          col = portFog(col, rd * 520., uFog, uFogSun, uSunDir, uDensity * .5, uFogFall);
          gl_FragColor = vec4(col, 1.);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -50;
    this.group.add(this.sky);

    const es = new THREE.Mesh(this.sky.geometry, mat);
    this.envScene.add(es);
    const eg = new THREE.Mesh(new THREE.CircleGeometry(9, 24), this.envGround);
    eg.rotation.x = -Math.PI / 2;
    eg.position.y = -0.35;
    this.envScene.add(eg);
    for (let i = 0; i < 5; i++) {
      const q = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), this.envLamps);
      const a = i * 1.35 + 0.4;
      q.position.set(Math.sin(a) * 4, 2.6 + (i % 2) * 0.6, Math.cos(a) * 4);
      this.envScene.add(q);
    }
    for (let i = 0; i < 7; i++) {
      const q = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1, 0.4), this.envGround);
      const a = i * 0.9;
      q.position.set(Math.sin(a) * 5, 0, Math.cos(a) * 5);
      q.rotation.y = a;
      this.envScene.add(q);
    }

    const n = this.quality === "low" ? 700 : 1700;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(n * 4);
    const r = rng(3);
    for (let i = 0; i < seed.length; i++) seed[i] = r();
    g.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = n;
    this.rain = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uAmount: { value: 0 }, uLight: { value: new THREE.Color(0.2, 0.22, 0.25) } },
        vertexShader: /* glsl */ `
          attribute vec4 seed; uniform float uTime; varying float vA; varying float vY;
          void main() {
            vec3 box = vec3(26., 15., 26.);
            vec3 vel = vec3(2.2, -17. - seed.w * 5., 1.1);
            vec3 p = seed.xyz * box + vel * uTime;
            p = mod(p - cameraPosition, box) - box * .5 + cameraPosition;
            vec3 dir = normalize(vel);
            vec3 side = normalize(cross(dir, p - cameraPosition));
            float d = length(p - cameraPosition);
            p += dir * position.y * (.42 + seed.w * .4) + side * position.x * (.004 + d * .0011);
            vA = smoothstep(.7, 2.2, d) * (1. - smoothstep(9., 13.5, d));
            vY = position.y;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uAmount; uniform vec3 uLight; varying float vA; varying float vY;
          void main() { gl_FragColor = vec4(uLight, vA * uAmount * .34 * sin(vY * 3.14159)); }`,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 8;
    this.rain.visible = false;
    this.group.add(this.rain);
  }

  private lighting() {
    const s = this.sun;
    s.castShadow = true;
    s.shadow.autoUpdate = false; // manual: flagged in update() while live, and by apply()/refreshShadows()
    const n = this.quality === "high" ? 3072 : this.quality === "medium" ? 2048 : 1024;
    s.shadow.mapSize.set(n, n);
    const c = s.shadow.camera;
    c.left = -46;
    c.right = 46;
    c.top = 40;
    c.bottom = -40;
    c.near = 10;
    c.far = 190;
    s.shadow.bias = -0.0005;
    s.shadow.normalBias = 0.05;
    s.shadow.radius = 1.6;
    this.group.add(s, s.target, this.hemi);
  }

  /** Relights the whole port. `mirror` also refreshes reflections, which costs a few milliseconds. */
  apply(e: Env, mirror = true) {
    this.env = e;
    const u = this.sky.material.uniforms;
    u.uZenith.value.copy(e.zenith);
    u.uMiddle.value.copy(e.middle);
    u.uHorizon.value.copy(e.horizon);
    u.uGlow.value.copy(e.glow);
    u.uGlowPower.value = e.glowPower;
    u.uDisc.value = e.disc;
    u.uLit.value.copy(e.cloudLit);
    u.uDark.value.copy(e.cloudDark);
    u.uCover.value = e.cover;
    u.uStars.value = e.stars;
    u.uCity.value = e.city;
    u.uFog.value.copy(e.fog);
    u.uDensity.value = e.density;
    U.uSunDir.value.copy(e.sun);
    U.uFogSun.value.copy(e.fogSun);
    U.uFogFall.value = e.fall;
    U.uFill.value
      .copy(e.skyLight)
      .multiplyScalar(0.55 + e.ambient * 0.45)
      .add(new THREE.Color(0.2, 0.15, 0.095).multiplyScalar(0.55 + e.lamps));
    U.uWet.value = e.wet;
    U.uRain.value = e.rain;
    const f = (this.scene.fog ??= new THREE.FogExp2(0, 0)) as THREE.FogExp2;
    f.color.copy(e.fog);
    f.density = e.density;
    this.hemi.color.copy(e.skyLight);
    this.hemi.groundColor.copy(e.groundLight);
    this.hemi.intensity = e.ambient;
    this.sun.color.copy(e.sunColor);
    this.sun.intensity = e.sunPower;
    // light never comes in flatter than 19 degrees, or the stacks would shade the whole yard
    const d = this.sun.position.copy(e.sun);
    d.y = Math.max(d.y, 0.33);
    d.normalize().multiplyScalar(90);
    this.sun.shadow.needsUpdate = true;
    this.rain.visible = !this.trainingState && e.rain > 0.01;
    this.rain.material.uniforms.uAmount.value = e.rain;
    this.shore.opacity = 0.15 + e.city;
    this.windows.color.set(0xffc887).multiplyScalar(0.05 + e.city * 2.1);
    if (mirror) this.remirror();
  }

  remirror() {
    const e = this.env;
    this.envGround.color.copy(e.groundLight).multiplyScalar(0.18 + e.ambient * 0.16);
    this.envLamps.color.copy(WARM).multiplyScalar(e.lamps * 26);
    const rt = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = e.mirror;
    this.envRT?.dispose();
    this.envRT = rt;
  }

  /** Redraws fixed lamp shadows on the next frame. */
  refreshShadows() {
    for (const l of this.lamps) l.light.shadow.needsUpdate = true;
    this.sun.shadow.needsUpdate = true;
  }

  /** True when any shadow light has been flagged since the last shadow render. */
  shadowPending() {
    if (this.sun.shadow.needsUpdate) return true;
    for (const l of this.lamps) if (l.light.shadow.needsUpdate) return true;
    return false;
  }

  update(dt: number, eye: THREE.Vector3, live: boolean) {
    const e = this.env;
    // The live sim may have moved shadow casters (soldiers, ragdolls), so the
    // sun map must refresh. When paused the sim does not step and update()
    // is not called: nothing moved, the cached sun map is reused exactly.
    if (live) this.sun.shadow.needsUpdate = true;
    U.uTime.value += dt;
    const t = U.uTime.value;
    if (e.storm > 0) {
      const s = this.storm;
      s.next -= dt;
      s.t += dt;
      if (s.next <= 0) {
        s.next = 7 + Math.random() * 13;
        s.t = 0;
        this.onThunder?.(0.5 + Math.random() * 1.9);
      }
      let f = 0;
      for (const k of s.seq) if (s.t > k) f += Math.exp(-(s.t - k) * 11) * (k ? 0.8 : 0.55);
      this.flash = f * e.storm;
    } else this.flash = 0;
    this.sky.material.uniforms.uFlash.value = this.flash * 2.2;
    this.sun.intensity = e.sunPower + this.flash * 5;
    this.hemi.intensity = e.ambient + this.flash * 1.6;

    let near = 0;
    let best = Infinity;
    this.lamps.forEach((l, i) => {
      const target = e.lamps;
      l.level = target;
      const flick = e.storm > 0 && i !== 1 ? (Math.sin(t * 31 + i * 9) * Math.sin(t * 7.3 + i) > 0.86 ? 0.35 : 1) : 1;
      l.flicker = lerp(l.flicker, flick, Math.min(1, dt * 30));
      const p = l.level * l.flicker;
      l.light.intensity = LAMP_POWER * p;
      l.cone.visible = p > 0.02;
      l.cone.material.uniforms.uPower.value = p * (0.07 + e.density * 10);
      l.glow.material.color.copy(l.light.color).multiplyScalar(p * 3.4);
      l.glow.visible = p > 0.02;
      const d = l.light.position.distanceToSquared(eye);
      if (d < best) {
        best = d;
        near = i;
      }
    });
    // moving bodies only need live shadows from the closest mast
    if (live && e.lamps > 0.05 && this.quality !== "low") this.lamps[near].light.shadow.needsUpdate = true;
    this.bulbs.color.setRGB(1, 0.78, 0.5).multiplyScalar(0.03 + e.lamps * 22);
    for (const b of this.beacons) {
      const u = b.userData as { color: THREE.Color; steady: boolean; phase: number };
      const k = u.steady ? e.lamps * 1.2 : (Math.sin(t * 2.4 + u.phase) > 0.2 ? 1 : 0.08) * (e.lamps > 0 || e.city > 0.05 ? 1 : 0);
      b.material.color.copy(u.color).multiplyScalar(k * 1.6);
    }
  }

  dispose() {
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.trainingRangeRoot?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const materials = Array.isArray(o.material) ? o.material : [o.material];
      for (const material of materials) {
        if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose();
        material.dispose();
      }
    });
    this.trainingRangeRoot?.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat && !Array.isArray(mat)) {
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
  }
}

const LENS = new THREE.PlaneGeometry(0.44, 0.34);

const BARREL = () =>
  lathe(
    [
      [0, 0],
      [0.28, 0],
      [0.29, 0.012],
      [0.29, 0.27],
      [0.302, 0.285],
      [0.302, 0.3],
      [0.29, 0.315],
      [0.29, 0.565],
      [0.302, 0.58],
      [0.302, 0.595],
      [0.29, 0.61],
      [0.29, 0.866],
      [0.281, 0.88],
      [0.268, 0.86],
      [0, 0.86],
    ],
    18,
    0,
  );

import * as THREE from "three";
import { arc, at, Batch, cbox, lathe, pill, prism, type V2 } from "./geo";
import { gunmetal } from "./materials";
import { makeSign } from "./textures";
import { BASE_CARBINE, BASE_PISTOL, type CarbineLoadout, type PistolLoadout } from "./gun-loadouts";

/*
 * Weapons are modelled in millimetres. Profile points are [forward, up] with the bore at up = 0
 * and the trigger at forward = 0, then scaled to metres.
 */
const MM = 0.001;
const BLACK = 0x303236;
const TAN = 0x7a684f;
const POLY = 0x232527;
const BRASS = 0x9a6f2c;

type Bank = "alloy" | "poly" | "steel";

/** Three material banks sharing one transform. */
class Kit {
  readonly group = new THREE.Group();
  private b: Record<Bank, Batch> = { alloy: new Batch(), poly: new Batch(), steel: new Batch() };
  constructor(private mats: Record<Bank, THREE.Material>) {
    for (const k of Object.values(this.b)) k.origin = new THREE.Matrix4().makeScale(MM, MM, MM);
  }
  pr(bank: Bank, p: V2[], half: number, c: number, color: number, x = 0, holes: V2[][] = [], rz = 0, y = 0) {
    this.b[bank].add(prism(p, half, c, holes), color, at(x, y, 0, 0, 0, rz));
  }
  la(bank: Bank, p: V2[], color: number, x = 0, u = 0, f = 0, seg = 22, rx = 0, ry = 0, rz = 0) {
    this.b[bank].add(lathe(p, seg, 1.7), color, at(x, u, -f, rx, ry, rz));
  }
  rod(bank: Bank, r: number, f0: number, f1: number, color: number, x = 0, u = 0, seg = 18, c = 0.6) {
    this.la(
      bank,
      [
        [0, f0],
        [r - c, f0],
        [r, f0 + c],
        [r, f1 - c],
        [r - c, f1],
        [0, f1],
      ],
      color,
      x,
      u,
      0,
      seg,
    );
  }
  /** Pin running sideways through the receiver. */
  pin(bank: Bank, r: number, half: number, f: number, u: number, color: number, x = 0) {
    this.la(
      bank,
      [
        [0, -half],
        [r - 0.5, -half],
        [r, -half + 0.5],
        [r, half - 0.5],
        [r - 0.5, half],
        [0, half],
      ],
      color,
      x,
      u,
      f,
      14,
      0,
      Math.PI / 2,
    );
  }
  bx(bank: Bank, w: number, h: number, d: number, x: number, u: number, f: number, color: number, c = 0.6, rx = 0, ry = 0, rz = 0) {
    this.b[bank].add(cbox(w, h, d, c), color, at(x, u, -f, rx, ry, rz));
  }
  /** Frame seen from behind: profile is [sideways, up], pushed along the barrel. */
  frame(bank: Bank, p: V2[], f: number, half: number, c: number, color: number, holes: V2[][] = []) {
    this.b[bank].add(prism(p, half, c, holes), color, at(0, 0, -f, 0, Math.PI / 2, 0));
  }
  done() {
    for (const k of Object.keys(this.b) as Bank[]) {
      if (this.b[k].empty) continue;
      this.group.add(new THREE.Mesh(this.b[k].build(true), this.mats[k]));
    }
    return this.group;
  }
}

export interface GunExtras { barrel?: string; barrelId?: string; stock?: string; laser?: boolean; laserId?: string; underbarrel?: string; underbarrelId?: string; optic?: string; opticId?: string; magazine?: string; grip?: string; muzzle?: string; muzzleId?: string; triggerId?: string; }

export interface Weapon {
  root: THREE.Group;
  /** slides back when firing */
  bolt: THREE.Group;
  mag: THREE.Group;
  trigger: THREE.Group;
  muzzle: THREE.Object3D;
  port: THREE.Object3D;
  laser: THREE.Object3D | null;
  /** eye line height above the bore, metres */
  sight: number;
  /** camera-to-rear-lens distance while aiming through a magnified optic */
  eyeRelief?: number;
  materials: THREE.MeshStandardMaterial[];
}

const banks = () => ({
  alloy: gunmetal({ roughness: 0.47, metalness: 0.5 }, { wear: 0.62, bare: "#87837b" }),
  poly: gunmetal({ roughness: 0.7, metalness: 0 }, { wear: 0.1, bare: "#4b4a47", grain: 0.36 }),
  steel: gunmetal({ roughness: 0.34, metalness: 0.92 }, { wear: 0.6, bare: "#b8b4ac" }),
});

const mark = (x: number, u: number, f: number) => {
  const o = new THREE.Object3D();
  o.position.set(x * MM, u * MM, -f * MM);
  return o;
};

/** Collimated reticle: painted at infinity along the bore, so it stays on target while the gun moves. */
function reticle(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uK: { value: 1 }, uPower: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec2 vUv; varying vec3 vAxis;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vP = p.xyz; vUv = uv;
        vAxis = mat3(modelViewMatrix) * vec3(0., 0., -1.);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uK, uPower; varying vec3 vP; varying vec2 vUv; varying vec3 vAxis;
      void main() {
        vec2 q = (vP.xy / -vP.z - vAxis.xy / -vAxis.z) / uK;
        float d = length(q);
        float w = max(fwidth(d), 2e-4);
        float ring = 1. - smoothstep(.0007, .0007 + w * 1.4, abs(d - .0175));
        float dot_ = 1. - smoothstep(.0011, .0011 + w * 1.4, d);
        float a = 0.;
        vec2 t = abs(q);
        a = max(a, (1. - smoothstep(.0006, .0006 + w, t.x)) * step(.0175, t.y) * step(t.y, .0215));
        a = max(a, (1. - smoothstep(.0006, .0006 + w, t.y)) * step(.0175, t.x) * step(t.x, .0215));
        float k = max(max(ring * .85, dot_), a);
        float halo = exp(-d * d * 9000.) * .12;
        vec2 e = smoothstep(vec2(0.), vec2(.05), vUv) * smoothstep(vec2(0.), vec2(.05), 1. - vUv);
        gl_FragColor = vec4(uColor * (k + halo) * uPower, 1.) * (e.x * e.y);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/** Short-barrelled carbine with a free-float rail, holographic sight and laser. */
export function buildCarbine(loadout: CarbineLoadout = BASE_CARBINE, extras: GunExtras = {}): Weapon {
  const mats = banks();
  const k = new Kit(mats);

  // upper receiver
  k.rod("alloy", 16.4, -62, 118, BLACK, 0, 1, 28, 1);
  k.pr("alloy", [[-63, -13], [118, -13], [118, 15], [-63, 15]], 13.4, 1.2, BLACK);
  k.pr("alloy", [[-60, 10], [118, 10], [118, 23], [-54, 23], [-60, 18]], 10.8, 1.2, BLACK);
  // forward assist, deflector, ejection port
  k.la("alloy", [[0, 0], [6.4, 0], [6.4, 16], [5.6, 17.4], [0, 17.4]], BLACK, 13, 3, -44, 16, 0, -0.5);
  k.pr("alloy", [[-4, -6], [10, -6], [10, 13], [2, 13]], 4, 1.2, BLACK, 16);
  k.bx("poly", 1, 16, 66, 16.2, 4, 46, 0x050505, 0.2);
  k.bx("alloy", 1.2, 15, 66, 18.6, -12, 46, BLACK, 0.3, 0, 0, 0.35);
  // lower receiver and magazine well
  k.pr("alloy", [[-62, -11], [-62, -26], [-48, -37], [27, -38], [25, -70], [97, -74], [104, -44], [113, -30], [113, -11]], 11.6, 1.2, BLACK);
  k.pr("alloy", [[23, -63], [22, -74], [99, -78.5], [101, -67]], 14.6, 1.8, BLACK);
  k.pr("alloy", [[37, -26], [35, -58], [91, -62], [97, -40], [97, -26]], 12.7, 0.8, BLACK);
  k.pr("alloy", [[-54, -16], [-50, -31], [18, -33], [18, -16]], 12.3, 0.6, BLACK);
  // trigger guard
  k.pr("alloy", [[-17, -36], [-14, -64], [-10, -68], [20, -69], [27, -63], [29, -37]], 5.4, 1, BLACK, 0, [
    [[-11, -39], [-9, -61], [-6, -63.5], [18, -64.5], [22, -60], [23, -39]],
  ]);
  for (const [f, u, r] of [[99, -22, 4], [-57, -22, 4], [3, -28, 2.6], [-21, -23, 2.6]]) k.pin("steel", r, 13.3, f, u, 0x2b2c2e);
  // left-side controls: selector, bolt catch
  k.pin("alloy", 7, 2.4, -38, -25, BLACK, -13);
  k.bx("alloy", 4, 5.4, 25, -15, -24.4, -28, 0x43464b, 1.2, 0.12);
  k.bx("alloy", 4.4, 17, 8.4, -13.6, -19, 25, 0x43464b, 1.4, 0, 0, 0.1);
  k.bx("alloy", 5.4, 7, 12, -14.6, -11, 25, 0x43464b, 1.6);
  k.pin("alloy", 5, 2.2, 21, -40, 0x43464b, 13);
  // grip
  k.pr("poly", [[-13, -36], [-57, -36], [-63, -43], [-70, -80], [-85, -131], [-82, -139], [-53, -146], [-46, -141], [-37, -100], [-25, -62], [-13, -48]], 14.6, 4.6, POLY);
  for (let i = 0; i < 6; i++) k.bx("poly", 30, extras.grip?.includes("rubber") ? 2.8 : extras.grip?.includes("granulated") ? 1.1 : 2.2, 5, 0, -72 - i * 11, -32.5 - i * 3.3, extras.grip?.includes("stippled") ? 0x2b2d30 : 0x101112, 1, extras.grip?.includes("stippled") ? -0.08 : -0.28);
  if (extras.grip?.includes("granulated")) for (let i=0;i<7;i++) k.bx("poly", 24, 1.1, 3, 0, -75-i*8, -35-i*2.5, 0x55504a, 0.6);
  // buffer tube, plate, nut and stock
  k.rod("alloy", 18, -70, -58, BLACK, 0, 1, 26, 1);
  k.la("alloy", [[0, -86], [17.4, -86], [18.6, -84.6], [18.6, -73], [17.4, -72], [0, -72]], BLACK, 0, 0, 0, 12);
  k.rod("alloy", 14.6, extras.stock === "no-stock" ? -148 : -262, -84, BLACK, 0, 0, 24, 1);
  if (extras.stock !== "no-stock") {
    k.pr("alloy", [[-255, -13], [-100, -13], [-100, -19], [-255, -19]], 5, 0.8, BLACK);
    if (extras.stock === "skeleton-stock") {
      k.pr("alloy", [[-142,18],[-151,23],[-306,19],[-314,11],[-314,-82],[-305,-90],[-271,-88],[-250,-37],[-162,-27],[-142,-16]], 15, 3, 0x34373b);
      for (const x of [-13,13]) k.rod("alloy", 5, -298, -157, 0x34373b, x, 4, 12, 1);
    } else if (extras.stock === "stock") {
      k.pr("alloy", [[-142,18],[-152,24],[-321,24],[-327,18],[-329,-90],[-318,-100],[-293,-96],[-250,-36],[-162,-27],[-142,-16]], 18, 4, 0x25282b);
      k.bx("poly", 19, 56, 68, 0, -51, -297, 0x34373b, 4);
    } else {
      k.pr("poly", [[-142,18],[-152,24],[-318,24],[-325,18],[-327,-90],[-318,-100],[-296,-97],[-252,-36],[-162,-27],[-142,-16]],17.4,4,TAN,0,[[[-266,-36],[-300,-80],[-309,-76],[-309,-36]]]);
      for (const x of [-15,15]) k.rod("poly",9.5,-312,-156,TAN,x,9,16,2);
      k.pr("poly",[[-326,21],[-337,16],[-340,-91],[-329,-99]],16.6,3,0x161616);
    }
  }
  // charging handle
  k.bx("alloy", 14, 7, 62, 0, 17.4, -38, BLACK, 1);
  k.pr("alloy", [[-80, 12.5], [-68, 12.5], [-66, 21], [-78, 21]], 20.5, 2, 0x3b3e43);
  k.bx("alloy", 9, 7, 17, -18, 16.8, -68, 0x3b3e43, 1.6, 0, 0.2);

  // full length top rail
  k.pr("alloy", [[-60, 21], [392, 21], [392, 26], [-60, 26]], 7.8, 0.6, BLACK);
  k.pr("alloy", [[-60, 25], [392, 25], [392, 29.4], [-60, 29.4]], 10.7, 1.6, BLACK);
  for (let i = 0; i < 45; i++) k.bx("alloy", 21.2, 3.4, 5.3, 0, 30.2, -56 + i * 10, i > 17 ? TAN : BLACK, 0.7);

  // handguard: slotted plates around a visible barrel
  const F0 = 121;
  const F1 = 392;
  const mid = (F0 + F1) / 2;
  const slots = Array.from({ length: 6 }, (_, i) => pill(F0 + 30 + i * 42, 0, 32, 7.4));
  const plate: V2[] = [[F0, -11.5], [F1, -11.5], [F1, 11.5], [F0, 11.5]];
  for (const s of [-1, 1]) {
    k.pr("alloy", plate, 1.7, 0.7, TAN, s * 20, slots);
    k.bx("alloy", 17.4, 3.2, F1 - F0, s * 14.8, -18.6, mid, TAN, 0.9, 0, 0, s * 0.93);
    k.bx("alloy", 14.6, 3.2, F1 - F0, s * 15.4, 16.4, mid, TAN, 0.9, 0, 0, s * -0.8);
    for (let i = 0; i < 6; i++) k.bx("poly", 7, 1.2, 15, s * 15.6, -19.6, F0 + 30 + i * 42, 0x070707, 0.2, 0, 0, s * 0.93);
  }
  k.pr("alloy", plate, 1.7, 0.7, TAN, 0, slots, Math.PI / 2, -25.4);
  k.la("alloy", [[17, 117], [22.4, 117], [23.4, 118.4], [23.4, 124], [22, 125.4], [17, 125.4]], TAN, 0, -2, 0, 8, 0, 0, Math.PI / 8);
  k.la("alloy", [[16, 388], [21.6, 388], [22.4, 389.4], [22.4, 394], [21, 395.4], [16, 395.4]], TAN, 0, -2, 0, 8, 0, 0, Math.PI / 8);
  k.rod("steel", 11.6, 110, 398, 0x141516, 0, 0, 18);
  k.rod("steel", 3, 110, 330, 0x26282b, 0, 15.5, 8);
  // Barrel-end attachment: the compensator, standard flash hider, or a full-length suppressor.
  k.rod("steel", 8.4, 392, 434, 0x2a2c2f, 0, 0, 24);
  let muzzleF = 455;
  if (loadout.barrel === "compensator") {
    k.la("steel", [[0, 430], [9.6, 430], [11, 431.4], [11, 446], [10, 447], [10, 450], [11.6, 451.4], [11.6, 478], [10, 480], [5, 480], [5, 470], [0, 470]], 0x303236, 0, 0, 0, 24);
    for (const f of [457, 465, 473]) {
      k.bx("poly", 24, 9, 4.2, 0, 1.4, f, 0x040404, 0.2);
      k.bx("poly", 6, 24, 4.2, 0, 0, f, 0x040404, 0.2);
    }
    muzzleF = 486;
  } else if (loadout.barrel === "suppressor") {
    const canEnd = extras.muzzleId === "tac-suppressor-k4" ? 504 : 535;
    const canStart = canEnd - 114;
    k.la("steel", [[10.5, canStart], [12.7, canStart+4], [14, canStart+10], [14, canEnd-15], [12.2, canEnd-6], [10.1, canEnd]], 0x24272a, 0, 0, 0, 32);
    for (const f of [canStart+8, canStart+13, canEnd-19, canEnd-14])
      k.la("steel", [[12.5,f-0.8],[14.4,f-0.8],[14.4,f+0.8],[12.5,f+0.8],[12.5,f-0.8]], 0x55575a, 0, 0, 0, 28);
    k.la("steel", [[7,canEnd-1],[10.2,canEnd-1],[10.2,canEnd],[7,canEnd]], 0x090a0b, 0, 0, 0, 32);
    muzzleF = canEnd;
  } else {
    k.la("steel", [[0,434],[9,434],[9,436],[8,439],[8,450],[0,450]], 0x3a3c3e, 0, 0, 0, 24);
    k.la("steel", [[0,450],[7.5,450],[7.5,451],[0,451]], 0x090a0b, 0, 0, 0, 24);
    if (extras.muzzleId === "flash-guard-k4") {
      for (const x of [-7,7]) k.bx("steel", 2, 10, 24, x, 0, 444, 0x34373a, 0.7);
      k.bx("steel", 20, 2, 3, 0, 0, 449, 0x55585a, 0.7);
    } else if (extras.muzzleId === "brake-k4") {
      for (const x of [-7,7]) k.bx("steel", 2.2, 5, 6, x, 0, 465, 0x121416, 0.5);
    }
  }
  // hand stop
  k.pr("poly", [[336, -26], [372, -26], [364, -37], [354, -50], [347, -50], [340, -38]], 10, 2.6, POLY);

  // folded back-up sights
  for (const f of [-42]) {
    k.bx("alloy", 22, 6, 28, 0, 34, f, BLACK, 1);
    k.bx("alloy", 15, 4, 24, 0, 38.4, f + 2, 0x3e4146, 1);
    k.pin("steel", 2.6, 12, f - 9, 36, 0x3a3b3e);
    k.pin("alloy", 4, 2, f, 34, 0x3e4146, 12.4);
  }

  if (loadout.optic === "holo") {
    // Raised holographic hood and open viewing window.
    k.pr("alloy", [[-2, 31], [92, 31], [92, 42], [86, 46], [2, 46], [-2, 42]], 15, 1.6, BLACK);
    k.pr("alloy", [[44, 36], [94, 36], [94, 45], [86, 49], [44, 49]], 20, 2.2, BLACK);
    const hood: V2[] = [[-23, 40], [23, 40], [25, 45], [25, 86], [18.5, 95], [-18.5, 95], [-25, 86], [-25, 45]];
    const win: V2[] = [[-19.6, 49.5], [19.6, 49.5], [20.8, 51], [20.8, 84.5], [16.4, 91], [-16.4, 91], [-20.8, 84.5], [-20.8, 51]];
    k.frame("alloy", hood, 26, 17, 1.6, BLACK, [win]);
    k.frame("alloy", [[-19, 94], [19, 94], [15, 97.6], [-15, 97.6]], 27, 13, 1.2, 0x3a3c41, []);
    k.bx("alloy", 5, 13, 36, -21, 39, 42, 0x3e4146, 1.6);
    k.bx("alloy", 4, 7, 26, -25, 37, 26, 0x2a2b2e, 1.4, 0, 0.16);
    for (const f of [12, 48]) k.pin("steel", 3.2, 2, f, 39, 0x3a3b3e, 16);
    for (const x of [-7, 7]) k.la("poly", [[0, 0], [3, 0], [3, 2], [2.4, 2.6], [0, 2.6]], 0x0a0a0a, x, 44.4, 9, 14, 0, Math.PI);
    for (const [x, u] of [[-21, 46], [21, 46], [-20.6, 88.4], [20.6, 88.4]]) k.la("steel", [[0, 0], [1.3, 0], [1.3, 0.8], [0, 0.8]], 0x808286, x, u, 9, 10, 0, Math.PI);
  } else if (loadout.optic === "dot") {
    // Low-profile reflex: a narrow open hood with no opaque block across the sight picture.
    k.bx("alloy", 31, 3, 26, 0, 33, 8, 0x303236, 1.1);
    for (const x of [-15,15]) k.bx("steel", 1.8, 13, 2, x, 44, 8, 0x34373a, 0.6);
    for (const z of [-4,20]) {
      k.bx("steel", 31, 1.6, 2, 0, 37.5, z, 0x3c3f42, 0.5);
      k.bx("steel", 31, 1.6, 2, 0, 50.5, z, 0x3c3f42, 0.5);
    }
    k.bx("steel", 6, 2.5, 6, 0, 53, 8, 0x44474a, 0.6);
  } else if (loadout.optic === "scope") {
    // Open 3x tube optic with tapered bells and real hollow rings.
    k.bx("alloy", 38, 5, 66, 0, 33, 2, 0x303236, 1.6);
    k.la("steel", [[8.3,-43],[8.3,-41],[8.3,40],[8.3,42]], 0x34373a, 0, 51, 0, 32);
    k.la("steel", [[8.1,-34],[9.4,-31],[14,-29],[15.2,-25],[13.8,-22],[8.8,-20]], 0x45474a, 0, 51, 0, 32);
    k.la("steel", [[8.8,19],[13.8,21],[15.2,24],[14.5,28],[9.4,31],[8.1,35]], 0x45474a, 0, 51, 0, 32);
    for (const f of [-26, 25]) {
      k.la("steel", [[8,f-2.5],[13.8,f-2.5],[13.8,f+2.5],[8,f+2.5],[8,f-2.5]], 0x686a6d, 0, 51, 0, 32);
      k.bx("alloy", 27, 4, 17, 0, 35, f, 0x383a3d, 1.4);
    }
    k.la("steel", [[0,-2],[5,-2],[5,4],[0,4]], 0x525457, 0, 62, 0, 28, Math.PI/2);
    k.la("steel", [[0,-2],[4.5,-2],[4.5,4],[0,4]], 0x525457, 10, 51, 1, 28, 0, Math.PI/2);
    k.bx("steel", 22, 1, 1, 0, 51, -16, 0xffcc68, 0.1);
    k.bx("steel", 1, 22, 1, 0, 51, -16, 0xffcc68, 0.1);
    if (extras.opticId === "variable-zoom") {
      k.bx("steel", 10, 12, 11, 14, 47, 4, 0x34373a, 1.1);
      k.bx("steel", 13, 3, 8, 14, 55, 4, 0x4b4f52, 0.8);
      k.bx("steel", 3, 4, 4, 14, 55, 4, 0x9a8356, 0.5);
    } else if (extras.opticId === "thermal") {
      k.bx("alloy", 12, 10, 15, 15, 50, 8, 0x303438, 1.3);
      k.bx("steel", 2, 5, 8, 20, 50, 8, 0x9d5938, 0.5);
    }
  }
  let laser: THREE.Object3D | null = null;
  if (loadout.underbarrel === "laser") {
    // Rail-mounted aiming unit; compact visible-light module or larger tactical housing.
    const tacLaser = extras.laserId === "tac-laser-k4";
    const unitLength = tacLaser ? 76 : 56;
    const unitF = tacLaser ? 338 : 350;
    k.bx("alloy", tacLaser ? 38 : 32, tacLaser ? 13 : 11, unitLength, 0, 38, unitF, 0x2c2e32, 2.6);
    k.bx("alloy", tacLaser ? 24 : 20, 3, tacLaser ? 46 : 34, 0, 45, unitF-6, 0x2c2e32, 1.2);
    for (const x of [-10.5, 10.5]) k.la("alloy", [[3.4, 0], [5.6, 0], [6.2, 0.8], [6.2, 7], [5.6, 8], [4.4, 8], [4.4, 3], [0, 3]], 0x3a3c40, x, 38, unitF+37, 18);
    k.bx("poly", 11, 0.6, 15, -5, 46.7, unitF-12, 0x9a8220, 0.1);
    k.bx("poly", 5, 3, 13, -20, 36, unitF+18, 0x111213, 0.8);
    const cable: [number, number, number][] = [[-16,37,unitF-38],[-23,31,unitF-50],[-25,22,unitF-70],[-23.6,14,unitF-94],[-22.6,9,unitF-124]];
    for (let i = 0; i < cable.length - 1; i++) {
      const a = cable[i], b = cable[i + 1];
      k["b"].poly.beam([a[0], a[1], -a[2]], [b[0], b[1], -b[2]], 3, 3, 0x0a0a0a);
    }
    k.bx("poly", 5, 12, 44, -22.6, 6, unitF-146, 0x111213, 1.4);
    laser = mark(-10.5, 38, unitF+46);
  } else if (loadout.underbarrel === "vertical" && !extras.underbarrelId) {
    // Factory vertical grip, retained for NPC/factory builds only.
    k.pr("poly", [[238,-27],[284,-27],[280,-40],[275,-79],[246,-79],[242,-42]], 11, 2.4, POLY);
    for (let i=0;i<6;i++) k.bx("poly", 26, 2, 14, 0, -43-i*5.3, 256, 0x151719, 0.7);
    k.bx("alloy", 31, 3, 25, 0, -29, 258, 0x34363a, 1.2);
  }
  if (extras.underbarrelId === "bipod-k4") {
    k.bx("alloy", 38, 5, 42, 0, -27, 329, 0x2e3235, 1.3);
    for (const x of [-15,15]) {
      k.bx("steel", 3.2, 39, 3.2, x, -48, 333, 0x35393c, 0.8, x*0.012);
      k.bx("poly", 7, 4, 9, x*1.05, -68, 333, 0x111315, 0.7);
    }
  } else if (extras.underbarrelId === "ranger-grip") {
    k.pr("poly", [[238,-27],[284,-27],[280,-40],[275,-82],[246,-82],[242,-42]], 11.5, 2.6, 0x25282b);
    for (let i=0;i<7;i++) k.bx("poly", 26, 2, 14, 0, -43-i*5.4, 256, 0x111416, 0.7);
    k.bx("alloy", 34, 4, 27, 0, -29, 258, 0x3d4144, 1.2);
  } else if (extras.underbarrelId === "merc-grip") {
    k.pr("poly", [[240,-27],[282,-27],[277,-39],[251,-75],[239,-72],[252,-39]], 10.5, 2.5, 0x292c30);
    for (let i=0;i<5;i++) k.bx("poly", 21, 2, 11, 0, -41-i*5.4, 256-i*1.2, 0x111315, 0.7,-0.13);
    k.bx("alloy", 30, 3, 25, 0, -29, 258, 0x414448, 1.1);
  } else if (extras.underbarrelId === "commando-grip") {
    k.pr("poly", [[242,-27],[280,-27],[276,-39],[268,-62],[246,-69],[238,-62]], 10, 2.3, 0x25282b);
    for (let i=0;i<4;i++) k.bx("poly", 21, 1.8, 9, 0, -42-i*5, 255, 0x131517, 0.6);
    k.bx("alloy", 28, 3, 22, 0, -29, 258, 0x3d4144, 1);
  } else if (extras.underbarrelId === "vertical-grip") {
    k.pr("poly", [[238,-27],[284,-27],[280,-40],[275,-79],[246,-79],[242,-42]], 11, 2.4, POLY);
    for (let i=0;i<6;i++) k.bx("poly", 26, 2, 14, 0, -43-i*5.3, 256, 0x151719, 0.7);
    k.bx("alloy", 31, 3, 25, 0, -29, 258, 0x34363a, 1.2);
  }
  if (extras.barrel === "short-barrel") {
    const tip = extras.barrelId === "short103" ? 416 : 435;
    const start = extras.barrelId === "short103" ? 344 : 360;
    k.rod("steel", 9.3, start, tip, 0x24272a, 0, 0, 24);
    for (const f of [start+8,tip-7]) k.bx("steel", 22, 2.2, 3, 0, 0, f, 0x57595c, 0.7);
  } else if (extras.barrel === "long-barrel") {
    const tip = extras.barrelId === "grenadier20" ? 516 : 482;
    k.rod("steel", 8.8, 392, tip, 0x202225, 0, 0, 24);
    for (const f of [405,tip-14]) k.bx("steel", 19, 2, 2.5, 0, 0, f, 0x55575a, 0.6);
    if (extras.barrelId === "grenadier20") k.bx("alloy", 25, 18, 48, 0, 0, 455, 0x292d30, 1.6);
  }

  const root = new THREE.Group();
  root.add(k.done());
  if (loadout.optic === "scope") {
    const lensMat = new THREE.MeshBasicMaterial({ color: extras.opticId === "thermal" ? 0xc96d32 : 0x91b9c8, transparent: true, opacity: extras.opticId === "thermal" ? 0.035 : 0.025, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    for (const f of [-38, 37]) {
      const lens = new THREE.Mesh(new THREE.CircleGeometry(13.8*MM, 28), lensMat);
      lens.position.set(0, 51*MM, -f*MM);
      lens.userData.gunOrder = 1;
      root.add(lens);
    }
  }

  // moving parts
  const bk = new Kit(mats);
  bk.rod("steel", 9.6, 14, 78, 0x8c8e92, 6.4, 4, 16, 1);
  bk.bx("steel", 2, 5, 20, 16.4, 7, 52, 0x4a4c50, 0.6);
  const bolt = bk.done();

  const mk = new Kit(mats);
  const magBottom = extras.magazine === "mag60-k4" ? -296 : loadout.mag === "extended" ? -274 : -208;
  const body: V2[] = [[36, -40], [92, -40], [94, -88], [99, -138], [108, magBottom + 24], [110, magBottom + 12], [54, magBottom], [50, magBottom + 9], [42, -148], [36.5, -96]];
  mk.pr("poly", body, 11.4, 2.2, 0x26282a);
  for (let i = 0; i < (loadout.mag === "extended" ? 10 : 6); i++) {
    const u = -106 - i * 14;
    const lean = (u + 90) * -0.13;
    mk.bx("poly", 24.2, 3.4, 44, 0, u - 4, 69 + lean, 0x202224, 1, 0.17);
  }
  mk.pr("poly", [[49, magBottom + 7], [112, magBottom + 20], [115, magBottom + 11], [52, magBottom - 5]], 13.6, 2, 0x202224);
  for (let i = 0; i < 4; i++) mk.bx("steel", 23.4, 3.2, 26, 0, -55 - i * 9, 63 + i * 0.6, BRASS, 0.8, 0.04 * i);
  mk.la("steel", [[0, 40], [4.6, 40], [4.8, 41], [4.8, 76], [3.2, 80], [3.2, 84], [0, 84]], BRASS, 0, -36, 0, 12);
  mk.la("steel", [[3, 84], [2.6, 90], [1.2, 95], [0, 96]], 0x9c5a34, 0, -36, 0, 12);
  const mag = mk.done();

  const tk = new Kit(mats);
  tk.pr("alloy", [[-3, -36], [5, -36], [3, -46], [4.4, -55], [7, -60], [4, -62], [-1, -55], [-3, -46]], 3, 0.8, 0x26272a);
  const trigger = tk.done();
  root.add(bolt, mag, trigger);

  // glass and reticle
  const glass = new THREE.MeshStandardMaterial({ color: 0x0a0f12, roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const g1 = new THREE.Mesh(new THREE.PlaneGeometry(41 * MM, 41 * MM), glass);
  g1.position.set(0, 70 * MM, -41 * MM);
  g1.userData.gunOrder = 1;
  g1.visible = loadout.optic === "holo";
  if (loadout.optic === "dot") {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(27*MM,12*MM),new THREE.MeshBasicMaterial({color:0x91b9c8,transparent:true,opacity:0.11,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
    pane.position.set(0,44*MM,8*MM); pane.userData.gunOrder=1; root.add(pane);
  }
  const rm = reticle(new THREE.Color(7, 0.35, 0.18));
  const dot = new THREE.Mesh(new THREE.PlaneGeometry((loadout.optic === "dot" ? 27 : 41) * MM, (loadout.optic === "dot" ? 12 : 41) * MM), rm);
  dot.position.set(0, (loadout.optic === "dot" ? 44 : loadout.optic === "holo" ? 70 : 51) * MM, (loadout.optic === "dot" ? 4 : -(loadout.optic === "scope" ? -16 : 26)) * MM);
  dot.name = "reticle";
  dot.visible = loadout.optic === "holo" || loadout.optic === "dot";
  dot.userData.gunOrder = 2;
  root.add(g1, dot);

  // engraving
  const ink = makeSign(
    512,
    256,
    (g, face) => {
      g.fillStyle = "#8d8d88";
      g.font = `600 semi-expanded 46px ${face}`;
      g.fillText("KESSARY ARMS", 10, 60);
      g.font = `500 38px ${face}`;
      g.fillText("MOD. K4  CAL 5.56 MM", 10, 116);
      g.fillText("SER. 0482-17", 10, 166);
    },
    0.18,
  );
  const roll = new THREE.Mesh(
    new THREE.PlaneGeometry(54 * MM, 27 * MM),
    new THREE.MeshStandardMaterial({ map: ink, transparent: true, roughness: 0.6, metalness: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  roll.position.set(-12.85 * MM, -44 * MM, -65 * MM);
  roll.rotation.set(0, -Math.PI / 2, 0.05);
  roll.userData.gunOrder = 1;
  root.add(roll);

  const muzzle = mark(0, 0, muzzleF);
  const port = mark(20, 5, 46);
  if (laser) root.add(laser);
  root.add(muzzle, port);
  const sight = loadout.optic === "scope" ? 51 : loadout.optic === "holo" ? 70 : loadout.optic === "dot" ? 44 : 34;
  return { root, bolt, mag, trigger, muzzle, port, laser, sight: sight * MM, eyeRelief: loadout.optic === "scope" ? 0.18 : undefined, materials: Object.values(mats) };
}

/** Service pistol with tritium sights. */
export function buildPistol(loadout: PistolLoadout = BASE_PISTOL, extras: GunExtras = {}): Weapon {
  const mats = banks();
  const k = new Kit(mats);
  // frame
  k.pr("poly", [[-80, -8], [92, -8], [92, -21], [84, -23], [32, -24], [26, -28], [-34, -28], [-62, -22], [-84, -15]], 11.4, 2, POLY);
  for (const f of [52, 62, 72]) k.bx("poly", 23.4, 3, 4.4, 0, -20, f, 0x0b0b0b, 0.6);
  k.pr("poly", [[-12, -24], [-10, -52], [-5, -56], [22, -57], [31, -50], [34, -22]], 5.6, 1.6, POLY, 0, [
    [[-6, -27], [-4.6, -48], [-2, -51], [20, -52], [26, -46], [28, -27]],
  ]);
  const gripIsRubber = loadout.grip === "rubber" || extras.grip?.includes("rubber");
  const gripIsStippled = extras.grip?.includes("stippled") ?? false;
  const gripColor = gripIsRubber ? 0x191b1e : gripIsStippled ? 0x303236 : loadout.grip === "palm" ? 0x38332d : POLY;
  k.pr("poly", [[-13, -24], [-62, -20], [-75, -30], [-70, -58], [-88, -121], [-86, -127], [-43, -130], [-35, -124], [-27, -76], [-17, -44]], loadout.grip === "palm" ? 16 : 14.2, 5, gripColor);
  for (let i = 0; i < (gripIsRubber ? 9 : 7); i++) k.bx("poly", 29.4, gripIsRubber ? 2.4 : gripIsStippled ? 1.3 : 1.8, 30, 0, -56 - i * (gripIsRubber ? 7.5 : 9.4), -47 - i * 2.5, gripIsRubber ? 0x090a0b : gripIsStippled ? 0x55504a : 0x101112, 0.8, gripIsStippled ? -0.02 : -0.06);
  if (loadout.grip === "palm") for (const x of [-14.8,14.8]) k.bx("poly", 31, 72, 2.2, x, -84, -55, 0x51463b, 2.8, 0, 0, -0.1);
  k.pin("steel", 2.2, 12.2, 8, -14, 0x4a4b4e);
  k.pin("steel", 2.2, 12.2, -52, -14, 0x4a4b4e);
  k.bx("alloy", 3, 5, 20, -12.6, -11, 16, 0x3e4146, 1);
  k.bx("alloy", 3, 6, 10, -13, -30, -16, 0x3e4146, 1.2);
  const pistolMuzzleF = loadout.barrel === "suppressor" ? extras.muzzleId === "light-suppressor-p2" ? 132 : extras.muzzleId === "tac-suppressor-p2" ? 145 : 158 : extras.barrelId === "featherweight-p2" ? 94 : extras.barrelId === "extended-p2" ? 132 : extras.barrelId === "vanguard-p2" ? 143 : loadout.barrel === "threaded" ? 118 : 102;
  k.rod("steel", 7, 40, Math.max(pistolMuzzleF - (loadout.barrel === "suppressor" ? 0 : 5), 80), 0x6d6f73, 0, 2, 28);
  if (loadout.barrel === "threaded") for (const f of [102,108,114]) k.rod("steel", 7.5, f, f+1.7, 0x383a3d, 0, 2, 24, 0.15);
  k.la("steel", [[0,pistolMuzzleF],[5.5,pistolMuzzleF],[5.5,pistolMuzzleF+0.8],[0,pistolMuzzleF+0.8]], 0x070707, 0, 2, 0, 28);
  const root = new THREE.Group();
  root.add(k.done());
  let laser: THREE.Object3D | null = null;
  if (extras.muzzle && extras.muzzle !== "suppressor") {
    const tip = new Kit(mats);
    tip.bx("steel", 17, 16, 5, 0, 2, pistolMuzzleF+1, 0x35383b, 1.2);
    if (extras.muzzleId === "comp-p2") {
      for (const x of [-6,6]) for (const y of [-2,5]) tip.bx("steel", 2, 3.5, 3, x, y, pistolMuzzleF+3, 0x111315, 0.4);
    } else if (extras.muzzleId === "brake-p2") {
      for (const x of [-5,5]) tip.bx("steel", 3, 2, 4, x, 8, pistolMuzzleF+2, 0x111315, 0.4);
    } else if (extras.muzzle === "flash") {
      for (const x of [-6,0,6]) tip.bx("steel", 1.6, 7, 6, x, 2, pistolMuzzleF+4, 0x151719, 0.4);
    }
    root.add(tip.done());
  }
  if (extras.laser) {
    const tacLaser = extras.laserId === "tac-laser-p2";
    const mount = new Kit(mats);
    mount.bx("alloy", tacLaser ? 15 : 12, tacLaser ? 8 : 6, tacLaser ? 24 : 18, 0, -23, 48, 0x25272a, 1.2);
    mount.bx("steel", tacLaser ? 11 : 9, 5, tacLaser ? 9 : 7, 0, -27, 60, 0x34373b, 0.8);
    if (tacLaser) mount.bx("poly", 5, 2, 8, 5, -25, 50, 0x9a8220, 0.5);
    root.add(mount.done());
    laser = mark(0, -26, tacLaser ? 65 : 61);
    root.add(laser);
  }

  const sk = new Kit(mats);
  sk.pr("alloy", [[-92, -8.4], [-92, 11], [-88, 15.4], [88, 15.4], [94, 10], [94, -8.4]], 12.7, 2.6, BLACK);
  for (let i = 0; i < 7; i++) sk.bx("alloy", 26.2, 17, 2, 0, 3, -84 + i * 4.6, 0x0c0c0d, 0.4, 0.12);
  for (let i = 0; i < 4; i++) sk.bx("alloy", 26.2, 15, 2, 0, 3, 68 + i * 4.6, 0x0c0c0d, 0.4, 0.12);
  sk.bx("steel", 16, 1.4, 36, 4.6, 15.2, 20, 0x74767a, 0.3);
  sk.bx("steel", 1.4, 9, 36, 12.6, 10.5, 20, 0x74767a, 0.3);
  sk.bx("steel", 26, 7, 0.8, 0, 2, 94.4, 0x070707, 0.1);
  sk.pr("steel", [[82, 14], [92, 14], [90, 21.6], [85, 21.6]], 1.8, 0.4, 0x1c1d1f);
  for (const x of [-7, 7]) sk.pr("steel", [[-90, 14], [-76, 14], [-80, 21.6], [-89, 21.6]], 3.6, 0.5, 0x1c1d1f, x);
  if (loadout.barrel === "suppressor") {
    const end = pistolMuzzleF;
    const start = end - 54;
    sk.la("steel", [[7.2,start-6],[10.3,start-3],[11.8,start+3],[11.8,end-10],[10.6,end-4],[8.7,end]], 0x292c30, 0, 2, 0, 28);
    for (const f of [start+1,start+5,end-12,end-7]) sk.la("steel", [[10.7,f-0.8],[12.7,f-0.8],[12.7,f+0.8],[10.7,f+0.8],[10.7,f-0.8]], 0x55575a, 0, 2, 0, 24);
    sk.la("steel", [[0,end-1],[8.8,end-1],[8.8,end],[0,end]], 0x08090a, 0, 2, 0, 28);
  }
  const reflex = loadout.optic === "dot" || loadout.optic === "micro";
  const opticF = 8;
  const opticW = loadout.optic === "micro" ? 19 : 24;
  const opticH = loadout.optic === "micro" ? 10 : 12;
  if (reflex) {
    // Low-profile reflex sight: a slim foot and open four-post hood, not a solid black box.
    sk.bx("alloy", opticW+9, 3.2, 23, 0, 18.7, opticF, 0x414347, 1.1);
    sk.bx("steel", 2.2, opticH, 17, -(opticW/2), 27, opticF, 0x272a2d, 0.7);
    sk.bx("steel", 2.2, opticH, 17, opticW/2, 27, opticF, 0x272a2d, 0.7);
    for (const f of [opticF-8.5, opticF+8.5]) {
      sk.bx("steel", opticW+1, 1.8, 1.8, 0, 27+opticH/2, f, 0x3d4043, 0.6);
      sk.bx("steel", opticW+1, 1.8, 1.8, 0, 27-opticH/2, f, 0x3d4043, 0.6);
    }
    sk.bx("steel", 6, 3, 8, 0, 34, opticF, 0x4a4c50, 0.8);
  }
  const bolt = sk.done();
  if (reflex) {
    const glassMat = new THREE.MeshBasicMaterial({ color: 0x86adbc, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const pane = new THREE.Mesh(new THREE.PlaneGeometry((opticW-3)*MM, (opticH-2)*MM), glassMat);
    pane.position.set(0,27*MM,-opticF*MM);
    pane.userData.gunOrder = 1;
    bolt.add(pane);
    const ret = new THREE.Mesh(new THREE.PlaneGeometry((opticW-3)*MM, (opticH-2)*MM), reticle(new THREE.Color(7,0.35,0.18)));
    ret.position.set(0,27*MM,-(opticF-3)*MM);
    ret.userData.gunOrder = 2;
    bolt.add(ret);
  }
  const tr = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.2, 0.7) });
  const bead = new THREE.SphereGeometry(0.95 * MM, 8, 6);
  for (const [x, f] of [[0, 84.8], [-7, -89.4], [7, -89.4]]) {
    const b = new THREE.Mesh(bead, tr);
    b.position.set(x * MM, 18.6 * MM, -f * MM);
    bolt.add(b);
  }

  const mk = new Kit(mats);
  const pistolMagEnd = extras.magazine === "mag30-p2" ? -220 : loadout.mag === "extended" ? -174 : -127;
  mk.pr("steel", [[-30, -40], [-62, -36], [-80, pistolMagEnd+3], [-46, pistolMagEnd]], 9.4, 1.6, 0x34363a);
  mk.pr("poly", [[-91, pistolMagEnd+2], [-89, pistolMagEnd-8], [-40, pistolMagEnd-11], [-37, pistolMagEnd-3]], loadout.mag === "extended" ? 15.2 : 13.4, 2, 0x101011);
  for (let i=0;i<(loadout.mag === "extended" ? 8 : 4);i++) mk.bx("steel", 2, 2, 22, 0, -58-i*11, -49-i*5, 0x626468, 0.5);
  mk.la("steel", [[0, 32], [4.4, 32], [4.4, 50], [3.8, 56], [0, 58]], BRASS, 0, -34, -86, 12, -0.2);
  const mag = mk.done();

  const tk = new Kit(mats);
  tk.pr("poly", [[-2, -26], [6, -26], [4, -36], [6, -45], [3, -46.4], [-1, -40]], 2.6, 0.7, 0x1c1d1f);
  const trigger = tk.done();
  root.add(bolt, mag, trigger);
  const muzzle = mark(0, 2, pistolMuzzleF);
  const port = mark(12, 14, 20);
  root.add(muzzle, port);
  return { root, bolt, mag, trigger, muzzle, port, laser, sight: (loadout.optic === "irons" ? 20.4 : 27) * MM, materials: Object.values(mats) };
}

/**
 * Desert Eagle sidearm. Chrome slide over a tan frame, built like the pistol
 * (separate slide / magazine / trigger groups) with per-attachment geometry:
 * reflex or 2x optics on the slide, long / threaded / braked barrels, and
 * bigger magazines and alternate grips. Bore at u = 2, forward is +f.
 */
export function buildEagle(loadout: import("./eagle").EagleLoadout, extras: GunExtras = {}): Weapon {
  const mats = banks();
  const barrelId = extras.barrelId ?? "";
  const muzzleId = extras.muzzleId ?? "";
  const barrelEnd = barrelId === "hand-cannon" ? 170
    : barrelId === "enforcer-eagle" || barrelId === "extended-eagle" ? 146
    : loadout.barrel === "long" ? 144
    : loadout.barrel === "threaded" ? 128
    : 108;
  const muzzleKind = extras.muzzle ?? (loadout.barrel === "suppressor" ? "suppressor" : loadout.barrel === "muzzle" ? "brake" : "");
  const suppressorLength = muzzleId === "oil-can-eagle" ? 86 : muzzleId === "mono-eagle" ? 72 : muzzleId === "tac-suppressor-eagle" ? 62 : 54;
  const muzzleF = muzzleKind === "suppressor" ? barrelEnd + suppressorLength
    : muzzleKind === "brake" || muzzleKind === "compensator" ? barrelEnd + 19
    : muzzleKind === "flash" ? barrelEnd + 8
    : barrelEnd;
  const chrome = 0xc9c6bd, bright = 0xe0ded7, dark = 0x202225, black = 0x090a0b;
  const frame = new Kit(mats);
  const frameColor = 0x29282a;
  // Dark forged frame and squared dust cover, matching the .50 GS silhouette.
  frame.pr("alloy", [[-84,-10],[96,-10],[98,-17],[89,-23],[42,-26],[31,-31],[-31,-31],[-59,-25],[-84,-17]], 13, 2, frameColor);
  frame.pr("alloy", [[-12,-25],[-9,-52],[-5,-57],[23,-57],[32,-51],[35,-23]], 6.5, 1.8, frameColor, 0, [
    [[-6,-28],[-4,-47],[-1,-51],[19,-52],[26,-47],[28,-29]]
  ]);

  // The grip is a black, pebbled panel over a shaped backstrap, not a tan block.
  const gripId = extras.grip ?? "";
  const gripType = gripId.includes("granulated") ? "granulated" : gripId.includes("stippled") ? "stippled" : gripId.includes("rubber") ? "rubber" : loadout.grip;
  const gripHalf = loadout.grip === "palm" ? 16.2 : 14.5;
  frame.pr("poly", [[-14,-26],[-63,-22],[-77,-34],[-72,-58],[-89,-116],[-87,-126],[-43,-131],[-34,-124],[-27,-77],[-17,-44]], gripHalf, 4.5, 0x111315);
  const panel: V2[] = [[-29,-39],[-55,-39],[-67,-49],[-78,-102],[-70,-113],[-46,-119],[-37,-108],[-30,-70]];
  for (const side of [-1,1]) {
    const sideX = side * gripHalf;
    const panelColor = gripType === "rubber" ? 0x18191a : gripType === "palm" ? 0x252321 : 0x151617;
    frame.pr("poly", panel, 0.75, 1.2, panelColor, sideX);
    const rows = gripType === "granulated" ? 9 : 8;
    const cols = gripType === "stippled" ? 8 : 7;
    for (let row=0; row<rows; row++) {
      for (let col=0; col<cols; col++) {
        const u = -46 - row * (gripType === "granulated" ? 7.1 : 7.8);
        const f = -43 - row * 4.7 + (col - (cols-1)/2) * 3.4;
        const textureColor = gripType === "rubber" ? 0x303133 : gripType === "granulated" ? 0x343333 : 0x292a2b;
        frame.bx("poly", 1.15, 1.35, 0.75, side * (gripHalf + 0.72), u, f, textureColor, 0.45);
      }
    }
    // Round grip medallion and border on both panels.
    frame.la("steel", [[0,-0.9],[5.8,-0.9],[6.2,-0.4],[6.2,0.4],[5.8,0.9],[0,0.9]], 0x38383a, side * (gripHalf + 0.9), -87, -59, 24, 0, Math.PI/2);
    frame.la("poly", [[0,-0.55],[4.7,-0.55],[5,0],[4.7,0.55],[0,0.55]], 0x191a1b, side * (gripHalf + 1.05), -87, -59, 24, 0, Math.PI/2);
    if (gripType === "palm") {
      for (let i=0;i<5;i++) frame.bx("poly", 22, 1.3, 1.2, side * (gripHalf + 0.85), -53-i*10, -56-i*1.8, 0x45403a, 0.6, 0, 0, -0.1);
    }
  }

  // Dust-cover rail, front-strap serrations, controls, and takedown pins.
  frame.bx("alloy", 19, 3.2, 56, 0, -18, 61, 0x3b3b3e, 1.1);
  frame.bx("alloy", 2.5, 4, 44, 0, -14, 72, 0x66666a, 0.8);
  for (const f of [43,50,57,64,71]) frame.bx("poly", 25.5, 2.1, 2.2, 0, -20.5, f, 0x292a2c, 0.7, -0.08);
  frame.pin("steel",2.4,13.4,8,-14,0x77787a);
  frame.pin("steel",2.2,13.4,-49,-14,0x77787a);
  frame.pin("steel",1.8,13.4,27,-14,0x626468);
  frame.pin("steel",1.6,13.4,-73,-13,0x626468);
  for (const x of [-14.1,14.1]) {
    frame.bx("steel", 7, 1.8, 11, x, -12, -28, 0x44464a, 0.8);
    frame.bx("alloy", 13, 3.2, 6, x*1.07, -8, -33, 0x5a5b5d, 1.1, 0, 0, -0.18);
    frame.bx("steel", 6, 2.8, 15, x, -17, -5, 0x7a7a78, 1.1);
    frame.la("steel", [[0,-0.55],[1.2,-0.55],[1.5,-0.25],[1.5,0.25],[1.2,0.55],[0,0.55]], 0xb52f29, x*1.02, 8, -45, 18, 0, Math.PI/2);
  }
  const root = new THREE.Group();
  root.add(frame.done());
  let laser: THREE.Object3D | null = null;
  if (extras.laser) {
    const tacLaser = extras.laserId === "tac-laser-eagle";
    const fiveMw = extras.laserId === "5mw-eagle";
    const length = tacLaser ? 34 : fiveMw ? 27 : 21;
    const width = tacLaser ? 22 : fiveMw ? 18 : 14;
    const height = tacLaser ? 12 : fiveMw ? 10 : 8;
    const module = new Kit(mats);
    module.bx("alloy", width, height, length, 0, -32, 48, 0x202225, 1.5);
    module.bx("steel", width-5, height-3, 6, 0, -32, 48+length/2-2, 0x3d4144, 0.8);
    module.la("steel", [[0,0],[3.4,0],[3.8,1.2],[3.8,4],[3.2,5],[0,5]], fiveMw ? 0xc9362c : 0x262a2d, 0, -32, 48+length/2, 16);
    if (tacLaser) {
      module.bx("poly", 8, 2, 9, 6, -26, 47, 0xa08a26, 0.5);
      module.bx("steel", 2, 7, 7, -width/2+1, -32, 47, 0x55585a, 0.6);
    }
    if (fiveMw) for (let i=0;i<3;i++) module.bx("poly", 2, 4, 1.4, -width/2+2, -29-i*2.6, 43, 0x4b4e50, 0.4);
    root.add(module.done());
    laser = mark(0, -34, tacLaser ? 68 : fiveMw ? 66 : 63);
    root.add(laser);
  }
  if (extras.optic === "irons") {
    const irons = new Kit(mats);
    irons.bx("steel", 4, 12, 5, 0, 25, -87, 0x25272a, 0.7);
    irons.bx("steel", 7, 2, 5, 0, 29, -87, 0x4c4e51, 0.5);
    irons.bx("steel", 4, 12, 5, 0, 24, 83, 0x25272a, 0.7);
    root.add(irons.done());
  }

  // Slide is its own moving assembly. The shaped ejection port is genuinely cut through it.
  const slide = new Kit(mats);
  const slideProfile: V2[] = [[-96,-8],[-96,8],[-91,14],[-85,17],[81,17],[93,12],[98,7],[98,-8]];
  const portHole: V2[] = [[31,5],[35,11],[59,11],[64,7],[61,3],[36,3]];
  slide.pr("steel", slideProfile, 14.1, 3.2, chrome, 0, [portHole]);
  // Long sculpted upper slide channel and lower guide flats, kept clear of the ejection port.
  const upperChannel: V2[] = [[-82,5],[-76,11],[-69,14],[19,14],[28,10],[24,6],[-73,6]];
  const lowerGuide: V2[] = [[-81,-4],[-74,-8],[24,-8],[47,-6],[55,-3],[45,-1],[-76,-1]];
  for (const side of [-1,1]) {
    slide.pr("alloy", upperChannel, 0.38, 0.8, 0x4f4d4b, side*14.05);
    slide.pr("steel", lowerGuide, 0.32, 0.6, 0x3f4042, side*14.05);
  }
  // Chamfered slide top and longitudinal rib, interrupted for optics.
  slide.bx("steel", 20, 2, 142, 0, 17.8, -2, bright, 0.8);
  for (let i=0;i<11;i++) slide.bx("steel", 1.3, 2.5, 110, -8.8+i*1.76, 19.7, -2, 0x878782, 0.4);
  // Angled front and rear serrations on both slide flats.
  for (const x of [-14.5,14.5]) {
    for (let i=0;i<7;i++) {
      const f=-84+i*5.1;
      slide.bx("steel", 1.7, 15, 2.2, x, 2.5, f, 0x777873, 0.55, 0, 0, -0.14);
    }
    for (let i=0;i<5;i++) {
      const f=70+i*4.6;
      slide.bx("steel", 1.7, 13, 2.1, x, 2, f, 0x8a8881, 0.5, 0, 0, -0.14);
    }
    // Slide stop and ambidextrous thumb safety levers.
    slide.bx("alloy", 5, 4, 12, x, -1, -27, 0x626368, 1.5);
    slide.bx("steel", 12, 2.8, 8, x*1.08, 9, -39, 0x4c4e51, 1.2, 0, 0, 0.18);
  }
  // Barrel visible through the ejection port and extending out the nose.
  slide.rod("steel", 7.4, 34, muzzleF, 0x707176, 0, 2, 32);
  slide.la("steel", [[7.4,muzzleF],[7.4,muzzleF-9],[0,muzzleF-9]], black, 0, 2, 0, 28);
  // Front sight post and two-dot rear notch.
  slide.bx("steel", 5.2, 10, 5, 0, 22.2, 83, dark, 0.8);
  slide.bx("steel", 20, 3, 5, 0, 20, 84, 0x343538, 0.8);
  for (const x of [-6.6,6.6]) slide.bx("steel", 4, 8, 5, x, 22, -87, dark, 0.5);
  slide.bx("steel", 22, 3, 7, 0, 20, -87, 0x343538, 0.7);
  // External hammer, spur, beavertail, and rear frame ribs.
  slide.pr("steel", [[-99,8],[-93,17],[-82,20],[-78,16],[-85,10]], 4.8, 1, 0x44464a, -9);
  slide.bx("steel", 13, 2.5, 6, -9, 16, -91, 0x5c5e60, 1);
  slide.bx("alloy", 22, 5, 14, 0, 0, -98, 0x77736b, 2, 0.15);

  // Exposed barrel and the model-specific FORGE TAC shrouds.
  if (barrelEnd > 108 && loadout.barrel !== "threaded") {
    slide.rod("steel", 8.8, 101, barrelEnd, 0x73757a, 0, 2, 32);
    const enforcer = barrelId === "enforcer-eagle";
    slide.la("steel", enforcer
      ? [[9,100],[11.8,103],[13.2,108],[13.2,barrelEnd-8],[11.5,barrelEnd-2],[0,barrelEnd]]
      : [[8.8,100],[10.2,103],[10.2,barrelEnd-4],[8.8,barrelEnd],[0,barrelEnd]],
      enforcer ? 0x424346 : 0x626267, 0, 2, 0, 32);
    if (enforcer) {
      // FORGE TAC Enforcer: three angled top ports and four long side windows.
      for (let i=0;i<3;i++) slide.bx("steel", 2.6, 8, 3.2, -7+i*7, 13.8, 110+i*9, black, 0.6, 0, 0, -0.28);
      for (const x of [-13.25,13.25]) for (let i=0;i<4;i++)
        slide.bx("steel", 1.2, 4.4, 13, x, 2.2, 109+i*8, 0x151719, 1.2, 0, 0, -0.06);
      for (const x of [-13.5,13.5]) slide.bx("steel", 1, 6, 2, x, 2, 105, 0x8f8e8a, 0.4);
    } else if (barrelId === "hand-cannon") {
      // Aggressive ported long barrel with deep angular cuts.
      for (const x of [-9.4,9.4]) for (let i=0;i<3;i++)
        slide.bx("steel", 1, 6, 9, x, 8.5, 116+i*14, black, 0.8, 0, 0, -0.34);
    }
  } else if (loadout.barrel === "threaded") {
    slide.rod("steel", 8.3, 101, barrelEnd, 0x73757a, 0, 2, 32);
    for (const f of [barrelEnd-15,barrelEnd-11,barrelEnd-7,barrelEnd-3]) slide.rod("steel", 8.8, f, f+1.7, 0x34363a, 0, 2, 28, 0);
  }

  if (muzzleKind === "suppressor") {
    const canStart = barrelEnd - 4;
    const canEnd = muzzleF;
    if (muzzleId === "oil-can-eagle") {
      // Original painted oil-can suppressor inspired by the distressed reference finish.
      slide.la("poly", [[10.5,canStart],[15.5,canStart+3],[17.2,canStart+8],[17.2,canEnd-11],[15.8,canEnd-4],[12.5,canEnd],[0,canEnd]], 0x943d29, 0, 2, 0, 32);
      for (const f of [canStart+5,canStart+9]) slide.rod("steel", 17.5, f, f+1.6, 0x512e27, 0, 2, 32, 0.2);
      slide.la("poly", [[0,canEnd-3],[12.7,canEnd-3],[13.2,canEnd-1],[0,canEnd-1]], 0x101112, 0, 2, 0, 32);
      slide.bx("poly", 1.2, 4, 34, 0, 18.7, canStart+35, 0x4b2721, 0.5);
    } else {
      const radius = muzzleId === "mono-eagle" ? 13.3 : muzzleId === "tac-suppressor-eagle" ? 12.4 : 11.5;
      const bodyColor = muzzleId === "mono-eagle" ? 0x272a2d : 0x303236;
      slide.la("steel", [[8.2,canStart],[radius-1.2,canStart+2],[radius,canStart+7],[radius,canEnd-8],[radius-1.4,canEnd-3],[radius-3,canEnd],[0,canEnd]], bodyColor, 0, 2, 0, 32);
      for (const f of [canStart+3,canStart+6,canEnd-15,canEnd-11]) slide.rod("steel", radius+0.4, f, f+1.3, 0x55575a, 0, 2, 32, 0.15);
      slide.la("steel", [[0,canEnd-1],[radius-2,canEnd-1],[radius-2,canEnd],[0,canEnd]], black, 0, 2, 0, 32);
      if (muzzleId === "mono-eagle") for (let i=0;i<12;i++)
        slide.bx("steel", 0.9, 2, canEnd-canStart-12, -7+i*1.27, 15, (canStart+canEnd)/2, 0x3b3e41, 0.35);
    }
  } else if (muzzleKind === "brake" || muzzleKind === "compensator") {
    const comp = muzzleKind === "compensator";
    const f = barrelEnd + 9;
    slide.bx("steel", comp ? 24 : 22, comp ? 20 : 18, 18, 0, 2, f, dark, 1.8);
    slide.bx("steel", comp ? 25 : 23, comp ? 21 : 19, 3, 0, 2, f+9.2, 0x4a4b4d, 0.7);
    for (const x of [-11,11]) for (const u of (comp ? [-3,4] : [-1,5]))
      slide.bx("steel", 2.8, 4.2, 7, x, u+2, f-2, black, 0.8, 0, 0.12);
  } else if (muzzleKind === "flash") {
    const f = barrelEnd + 4;
    slide.la("steel", [[8.4,f-2],[10.6,f],[10.6,muzzleF-2],[9.5,muzzleF],[0,muzzleF]], 0x303236, 0, 2, 0, 28);
    for (const x of [-7.5,7.5]) slide.bx("steel", 2, 10, 12, x, 2, f+4, black, 0.5);
    slide.bx("steel", 19, 1.8, 2, 0, 2, muzzleF-1, 0x55575a, 0.5);
  }

  // MW-style optic silhouettes are represented with separate procedural mounts and housings.
  const opticId = extras.opticId ?? "";
  const reflex = loadout.optic === "dot" || loadout.optic === "micro" || loadout.optic === "holo";
  const enclosed = ["apx5-eagle", "aim-op-eagle", "corp-holo-eagle", "viper-eagle"].includes(opticId);
  const micro = ["cronen-lp945-eagle", "gi-mini-eagle", "solozero-mini-eagle"].includes(opticId) || loadout.optic === "micro";
  const opticW = micro ? 20 : opticId === "aim-op-eagle" || opticId === "viper-eagle" ? 34 : opticId === "corp-holo-eagle" ? 32 : opticId === "apx5-eagle" ? 29 : 25;
  const opticH = opticId === "aim-op-eagle" || opticId === "viper-eagle" ? 21 : opticId === "apx5-eagle" || opticId === "corp-holo-eagle" ? 18 : micro ? 10 : 12;
  const opticF = 8;
  const opticCenter = 31.5;
  const scopeScale = opticId === "cronen-c480-eagle" ? 1.16 : opticId === "scout-combat-eagle" ? 1.08 : opticId === "vlk25-eagle" ? 1.12 : 1;
  if (reflex) {
    const depth = enclosed ? 24 : 18;
    slide.bx("alloy", opticW+8, 3.2, depth+7, 0, 19.7, opticF, 0x303236, 1.1);
    // Open reflexes use four posts; enclosed holos get broader rails without filling the window.
    for (const x of [-opticW/2,opticW/2])
      slide.bx("steel", enclosed ? 2.8 : 1.8, opticH, 3, x, opticCenter, opticF, 0x292c30, 0.7);
    for (const f of [opticF-depth/2,opticF+depth/2]) {
      slide.bx("steel", opticW+1, enclosed ? 2.2 : 1.7, 2.2, 0, opticCenter+opticH/2, f, 0x3b3e42, 0.7);
      slide.bx("steel", opticW+1, enclosed ? 2.2 : 1.7, 2.2, 0, opticCenter-opticH/2, f, 0x3b3e42, 0.7);
    }
    if (enclosed) {
      slide.bx("alloy", opticW+4, 2.5, depth+2, 0, opticCenter+opticH/2+1.2, opticF, 0x292c30, 1);
      slide.bx("alloy", opticW+4, 2.1, depth+2, 0, opticCenter-opticH/2-1, opticF, 0x292c30, 0.9);
      slide.bx("steel", 4, opticH+2, 3, -opticW/2-1, opticCenter, opticF, 0x34373a, 0.8);
      if (opticId === "aim-op-eagle" || opticId === "viper-eagle") {
        slide.bx("alloy", 7, 8, 9, opticW/2+3, opticCenter, opticF, 0x34373a, 1.1);
        slide.la("steel", [[0,-1],[3.3,-1],[3.7,0],[3.7,1],[0,1]], 0x77716a, opticW/2+3, opticCenter, opticF, 20, 0, Math.PI/2);
      } else {
        slide.bx("steel", 6, 2, 5, opticW/2+1, opticCenter+opticH/2+1.2, opticF, 0x55575a, 0.6);
      }
    } else {
      slide.bx("steel", 7, 3.2, 6, 0, opticCenter+opticH/2+3, opticF, 0x414347, 0.7);
      if (opticId === "monocle-eagle") {
        slide.la("steel", [[0,-4],[5.4,-4],[6,-2],[6,2],[5.4,4],[0,4]], 0x393b3e, 0, opticCenter, opticF+depth/2, 24);
      }
    }
  } else if (loadout.optic === "long" || loadout.optic === "scope") {
    // Tubular combat optics have a generous ocular, slim tube, rings and clear center.
    const magnified = loadout.optic === "scope";
    const rear = (magnified ? -49 : -41) * scopeScale, front = (magnified ? 49 : 41) * scopeScale;
    const tubeR = (magnified ? 9.2 : 8) * scopeScale, bellR = (magnified ? 16.5 : 14.3) * scopeScale;
    slide.la("steel", [[tubeR,rear+8],[tubeR,rear+6],[tubeR,front-6],[tubeR,front-8]], 0x34373a, 0, opticCenter, 0, 32);
    slide.la("steel", [[tubeR,rear+10],[tubeR+0.5,rear+5],[tubeR+2,rear+2],[bellR-1,rear],[bellR,rear+4],[bellR-1,rear+7],[tubeR+1,rear+9]], 0x3e4246, 0, opticCenter, 0, 32);
    slide.la("steel", [[tubeR,front-10],[tubeR+0.5,front-5],[tubeR+2,front-2],[bellR-1,front],[bellR,front+5],[bellR-1,front+8],[tubeR+1,front+10]], 0x3e4246, 0, opticCenter, 0, 32);
    slide.bx("steel", 22, 1, 1, 0, opticCenter, -22*scopeScale, 0xffcc68, 0.1);
    slide.bx("steel", 1, 22, 1, 0, opticCenter, -22*scopeScale, 0xffcc68, 0.1);
    for (const f of [-27,27]) {
      slide.la("steel", [[tubeR-0.25,f-2.2],[tubeR+3.4,f-2.2],[tubeR+3.4,f+2.2],[tubeR-0.25,f+2.2],[tubeR-0.25,f-2.2]], 0x55575a, 0, opticCenter, 0, 32);
      slide.bx("alloy", 22, 3.6, 17, 0, 20.2, f, 0x44464a, 1.3);
      slide.bx("steel", 4, 8, 11, 0, 24, f, 0x515357, 1);
    }
    slide.la("steel", [[0,-3],[5.8,-3],[6.4,-1],[6.4,5],[5.5,7],[0,7]], 0x515357, 0, 42, 0, 28, Math.PI/2);
    slide.la("steel", [[0,-3],[5,-3],[5.6,-1],[5.6,5],[4.8,7],[0,7]], 0x515357, 11, opticCenter, 1, 28, 0, Math.PI/2);
    for (let i=0;i<8;i++) slide.bx("steel", 1.2, 2.2, 2.2, -5+i*1.4, 49, 1, 0x77797a, 0.4);
    slide.bx("steel", 20, 2.2, 7, 0, 18.7, 0, 0x55575a, 0.8);
    if (opticId === "cronen-c480-eagle") {
      slide.bx("alloy", 6, 8, 10, 11, opticCenter+2, -2, 0x333639, 1.2);
      slide.bx("steel", 4, 3, 5, 11, opticCenter+7, -2, 0x5c5e60, 0.6);
    }
  }
  const bolt = slide.done();
  if (reflex) {
    const paneSize = opticW - 3;
    const paneHeight = opticH - 2;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(paneSize*MM, paneHeight*MM), new THREE.MeshBasicMaterial({ color: 0x91b9c8, transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    glass.position.set(0, opticCenter*MM, 7*MM);
    glass.userData.gunOrder = 1;
    bolt.add(glass);
    const ret = new THREE.Mesh(new THREE.PlaneGeometry(paneSize*MM, paneHeight*MM), reticle(new THREE.Color(7,0.35,0.18)));
    ret.position.set(0, opticCenter*MM, 4*MM);
    ret.userData.gunOrder = 2;
    bolt.add(ret);
  }
  if (loadout.optic === "long" || loadout.optic === "scope") {
    const magnified = loadout.optic === "scope";
    const rear = (magnified ? -49 : -41) * scopeScale, front = (magnified ? 49 : 41) * scopeScale;
    const bellR = (magnified ? 16.5 : 14.3) * scopeScale;
    const glassMat = new THREE.MeshBasicMaterial({ color: 0x91b9c8, transparent: true, opacity: 0.025, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    for (const f of [rear+5, front+5]) {
      const glass = new THREE.Mesh(new THREE.CircleGeometry((bellR-1)*MM, 32), glassMat);
      glass.position.set(0, 31.5*MM, -f*MM);
      glass.userData.gunOrder = 1;
      bolt.add(glass);
    }
  }
  const bead = new THREE.SphereGeometry(0.85*MM, 12, 8);
  const tr = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.2, 0.7) });
  for (const [x,f] of [[0,84],[-6.6,-87],[6.6,-87]] as const) {
    const b = new THREE.Mesh(bead,tr); b.position.set(x*MM,22.3*MM,-f*MM); bolt.add(b);
  }

  // Magazine: machined side ribs, witness marks and a loadout-specific flared floorplate.
  const magazine = new Kit(mats);
  const magEnd = extras.magazine === "mag13-eagle" || loadout.mag === "extended" ? -178 : extras.magazine === "mag10-eagle" || loadout.mag === "l" ? -144 : loadout.mag === "heavy" ? -158 : -128;
  magazine.pr("steel", [[-31,-40],[-62,-37],[-81,magEnd],[-47,magEnd-4]], 10.2, 1.8, 0x34363a);
  magazine.pr("poly", [[-92,magEnd-1],[-91,magEnd-11],[-39,magEnd-15],[-36,magEnd-5]], loadout.mag === "heavy" || loadout.mag === "extended" ? 15 : 13.8, 2, 0x111214);
  for (const x of [-9.7,9.7]) {
    for (let i=0;i<8;i++) magazine.bx("steel", 1.5, 9, 52, x, -58-i*9, -60-i*5.7, 0x53555a, 0.5);
    for (let i=0;i<4;i++) magazine.bx("steel", 2, 2.4, 10, x, -68-i*13, -49-i*9, 0x817450, 0.8);
  }
  for (let i=0;i<4;i++) magazine.bx("poly", 29, 1.8, 26, 0, magEnd-5-i*2.3, -67, 0x202123, 0.7);
  const mag = magazine.done();

  const triggerKit = new Kit(mats);
  const matchTrigger = extras.triggerId === "match-trigger-eagle";
  const heavyTrigger = extras.triggerId === "heavy-trigger-eagle";
  const lightTrigger = extras.triggerId === "light-trigger-eagle";
  const triggerProfile: V2[] = heavyTrigger
    ? [[-2,-26],[6,-26],[4,-34],[8,-43],[5,-48],[0,-43],[-2,-36]]
    : lightTrigger
      ? [[-2,-26],[6,-26],[4,-35],[5,-43],[2,-45],[-1,-40]]
      : [[-2,-26],[6,-26],[4,-36],[7,-45],[3,-47],[-1,-41]];
  triggerKit.pr("steel", triggerProfile, heavyTrigger ? 3.1 : lightTrigger ? 2.2 : 2.8, 0.7, matchTrigger ? 0xb63935 : 0x252629);
  triggerKit.bx("steel", 5, 1.8, 8, 0, -29, 3, matchTrigger ? 0x812a27 : 0x737476, 0.8);
  const trigger = triggerKit.done();
  root.add(bolt,mag,trigger);
  const muzzle = mark(0,2,muzzleF), port = mark(14,10,48);
  root.add(muzzle,port);
  const scopeRelief = loadout.optic === "scope" ? 0.18 : loadout.optic === "long" ? 0.19 : undefined;
  const sight = loadout.optic === "none" ? 22.3 : 31.5;
  return { root, bolt, mag, trigger, muzzle, port, laser, sight: sight * MM, eyeRelief: scopeRelief, materials:Object.values(mats) };
}

/** Rifle carried by the enemy: curved magazine, timber furniture, one merged mesh. Metres, grip at the origin. */
export function buildEnemyRifle(kind: "rifle" | "shotgun" | "long" | "lmg" | "pistol" | "eagle" | "launcher" | "smg") {
  const b = new Batch();
  b.origin = new THREE.Matrix4().makeScale(MM, MM, MM);
  const steel = 0x1c1d1f;
  const wood = kind === "rifle" || kind === "launcher" || kind === "smg" ? 0x4a2c18 : 0x17181a;
  const add = (p: V2[], half: number, c: number, col: number) => b.add(prism(p, half, c), col);
  const tube = (r: number, f0: number, f1: number, u: number, col: number) => b.add(lathe([[0, f0], [r, f0], [r, f1], [0, f1]], 10, 0), col, at(0, u, 0));
  if (kind === "pistol") {
    // sidearm drawn when a soldier is legged and fighting from the ground
    add([[-45, 18], [-45, 58], [130, 58], [130, 20]], 11, 2, steel);
    add([[-25, 20], [-55, 18], [-70, -74], [-38, -80]], 10, 3, 0x1c1a17);
    tube(6, 120, 205, 40, steel);
    b.box(8, 12, 8, 0, 66, -150, steel);
    return b.build(true);
  }
  if (kind === "eagle") {
    // Oversized .50-caliber sidearm: broad square slide, long barrel, heavy grip.
    add([[-56, 18], [-57, 60], [-50, 68], [132, 68], [146, 59], [146, 20]], 13, 2, 0x292a2d);
    add([[-20, 21], [-53, 18], [-74, -72], [-68, -82], [-39, -86], [-31, -80], [-20, -39]], 12, 3, 0x111315);
    add([[-45, -45], [-65, -94], [-58, -112], [-40, -116], [-34, -106], [-30, -72]], 8, 3, 0x17191b);
    tube(6.8, 132, 213, 43, 0x77797c);
    b.box(9, 13, 7, 0, 70, -151, 0x17191b);
    b.box(8, 3, 42, 0, 70, 28, 0x55575a);
    b.box(2, 14, 3, 0, 77, -139, 0x141618);
    for (let i=0;i<6;i++) b.box(2, 13, 2, 0, 62, -38-i*5, 0x77797c);
    // Thick flared magazine floor and a simple trigger guard make the profile read at distance.
    add([[-80, -111], [-74, -124], [-32, -129], [-28, -117]], 9, 3, 0x202225);
    add([[-7, 20], [18, 18], [18, -6], [7, -22], [-3, -21], [5, -7], [8, 11]], 3.2, 2, 0x55575a);
    return b.build(true);
  }
  if (kind === "launcher") {
    // underslung grenade tube on a timber-stocked frame: fat barrel, drum feed
    add([[-60, 26], [-60, 62], [180, 66], [180, 30]], 16, 3, steel);
    add([[-20, 26], [-56, 26], [-76, -78], [-44, -84]], 14, 4, wood);
    add([[-58, 34], [-58, 56], [-290, 42], [-296, -62], [-268, -64], [-196, 8]], 16, 4, wood);
    tube(21, 150, 430, 48, 0x2c2d30);
    tube(24, 430, 460, 48, 0x1a1b1d);
    // drum magazine under the tube: disc with a vertical axis
    b.add(lathe([[0, 0], [33, 0], [36, 6], [36, 56], [33, 62], [0, 62]], 16, 0), 0x2c3022, at(0, -32, -118, Math.PI / 2, 0, 0));
    // ladder sight: front post and rear notch on the tube
    tube(3.5, 150, 430, 74, steel);
    b.box(6, 12, 4, 0, 74, -404, steel);
    b.box(14, 10, 4, 0, 72, -170, steel);
    return b.build(true);
  }
  if (kind === "smg") {
    // compact SMG: stick magazine, suppressor, short timber stock
    add([[-56, 24], [-56, 60], [150, 64], [150, 28]], 15, 3, steel);
    add([[-18, 24], [-52, 24], [-70, -76], [-42, -82]], 13, 4, wood);
    add([[-56, 32], [-56, 52], [-238, 40], [-244, -56], [-218, -58], [-192, 8]], 15, 4, wood);
    tube(9, 140, 380, 44, steel);
    tube(15, 380, 445, 44, 0x1a1b1d);
    add([[36, 28], [52, 28], [58, -128], [38, -134], [30, -52]], 11, 2, 0x26231f);
    b.box(8, 22, 6, 0, 66, -136, steel);
    return b.build(true);
  }
  const len = kind === "long" ? 640 : kind === "shotgun" ? 430 : 480;
  add([[-60, 20], [-60, 66], [190, 70], [190, 24]], 18, 3, steel);
  add([[-20, 20], [-56, 20], [-78, -80], [-46, -86]], 14, 4, wood);
  add([[-60, 28], [-60, 58], [-290, 44], [-296, -66], [-270, -68], [-200, 6]], 18, 4, wood);
  add([[190, 26], [190, 62], [360, 58], [360, 30]], 22, 5, wood);
  tube(9, 180, len, 48, steel);
  tube(kind === "shotgun" ? 12 : 7, 180, kind === "shotgun" ? 420 : 400, kind === "shotgun" ? 24 : 70, steel);
  tube(13, len - 6, len + 46, 48, steel);
  b.box(6, 34, 10, 0, 82, -(len - 30), steel);
  if (kind === "rifle") add([[76, 26], [128, 24], [146, -60], [176, -138], [122, -158], [92, -74]], 12, 2, 0x26231f);
  if (kind === "lmg") {
    b.box(76, 96, 116, -6, -30, -104, 0x2c3022, 6);
    b.box(10, 150, 10, 26, -30, -420, steel, 0, 0.5);
    b.box(10, 150, 10, -26, -30, -420, steel, 0, 0.5);
  }
  if (kind === "long") {
    add([[70, 26], [126, 26], [128, -30], [72, -30]], 13, 2, steel);
    tube(19, -20, 60, 104, 0x101112);
    tube(16, 60, 130, 104, 0x101112);
    tube(24, 130, 200, 104, 0x101112);
    b.box(14, 26, 20, 0, 84, 0, steel);
    b.box(14, 26, 20, 0, 84, -110, steel);
  }
  return b.build(true);
}

export const enemyGunMaterial = () => gunmetal({ roughness: 0.55, metalness: 0.35 }, { wear: 0.4 });

/** Fragmentation grenade. */
export function buildFrag() {
  const b = new Batch();
  b.origin = new THREE.Matrix4().makeScale(MM, MM, MM);
  const p: V2[] = [[0, -30], ...arc(0, 0, 30, -80, 62, 12).map(([x, y]) => [Math.max(0, x), y] as V2), [13, 30], [13, 44], [0, 44]];
  b.add(lathe(p, 18, 0), 0x3c4229, at(0, 0, 0, Math.PI / 2));
  b.box(10, 60, 3, 17, 14, 0, 0x55575a, 0.8, 0, Math.PI / 2, 0.12);
  b.add(lathe([[8, -1], [10, -1], [10, 1], [8, 1]], 14, 0), 0x8a8c90, at(-16, 40, 0));
  return b.build(true);
}

/** Spent case, base at the origin. */
export function buildCase() {
  const b = new Batch();
  b.origin = new THREE.Matrix4().makeScale(MM, MM, MM);
  b.add(lathe([[0, -22], [4.8, -22], [4.8, -19], [4, -18], [4.8, -17], [4.8, 12], [3.2, 16], [3.2, 22], [0, 22]], 10, 0), BRASS);
  return b.build();
}

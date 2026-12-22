import * as THREE from "three";
import { cloth } from "./materials";
import { noise3, polygonise, Sdf, type V3 } from "./sdf";

/*
 * Gloved hands closed around a bar. Local axes: x runs the way the fingers leave the palm,
 * y points from the palm to the bar, z runs from the index finger to the little finger
 * (reversed for the right hand). Millimetres, bar at the origin.
 */
interface HandSpec {
  /** 1 left, -1 right */
  side: 1 | -1;
  /** bar radius */
  bar: number;
  thumb: V3[];
  /** replaces the wrapped index finger, for the trigger */
  index?: V3[];
  /** direction of the forearm from the wrist */
  arm: V3;
}

const PALM = new THREE.Color("#35373a");
const BACK = new THREE.Color("#6f6950");
const PLATE = new THREE.Color("#26282a");
const STRAP = new THREE.Color("#1c1e20");
const SLEEVE = new THREE.Color("#6a6c55");

interface Sink {
  pos: number[];
  nrm: number[];
  col: number[];
  idx: number[];
}

function occlusion(d: (x: number, y: number, z: number) => number, p: V3, n: V3, step: number) {
  let o = 0;
  let w = 1;
  for (let i = 1; i <= 5; i++) {
    const h = i * step;
    o += Math.max(0, h - d(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h)) * w;
    w *= 0.62;
  }
  return Math.max(0.12, 1 - (o / step) * 0.42);
}

function bake(
  out: Sink,
  f: Sdf,
  lo: V3,
  hi: V3,
  cell: number,
  field: (x: number, y: number, z: number) => number,
  tint: (p: V3, n: V3) => [THREE.Color, number],
) {
  const m = polygonise(f, lo, hi, cell);
  const base = out.pos.length / 3;
  for (let i = 0; i < m.count; i++) {
    const p: V3 = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    const n: V3 = [m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2]];
    const [c, kind] = tint(p, n);
    const ao = occlusion(field, p, n, cell * 1.6);
    out.pos.push(p[0] * 0.001, p[1] * 0.001, p[2] * 0.001);
    out.nrm.push(...n);
    out.col.push(c.r * ao, c.g * ao, c.b * ao, kind);
  }
  for (const i of m.idx) out.idx.push(base + i);
}

export function buildHand(s: HandSpec, fine = true) {
  const { side: m, bar: R } = s;
  const out: Sink = { pos: [], nrm: [], col: [], idx: [] };
  const ring = (deg: number, r: number, z: number): V3 => [Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r, z];
  const z = [-33, -11, 11, 31].map((v) => v * m);
  const rad = [10.4, 10.7, 10.2, 9];
  const knuckle = z.map((v, i) => ring(36, R + 13 + (i === 1 ? 1 : 0), v * 0.96));

  const glove = new Sdf();
  z.forEach((v, i) => {
    const r = rad[i];
    const c = R + r;
    const pts = i === 0 && s.index ? [knuckle[0], ...s.index] : [knuckle[i], ring(92, c + 3, v), ring(146, c + 0.5, v), ring(190, c - 0.5, v * 0.99)];
    glove.chain(pts, [r + 1.4, r + 0.4, r - 0.3, r - 1.3], { k: 4 });
    glove.cone([-46, -(R + 19), v * 0.55 + 3 * m], knuckle[i], 12, 11.6, { k: 11 });
  });
  glove.box([-12, -(R + 13), 1 * m], [33, 11, 37], 10, { k: 9 });
  glove.ell([-35, -(R + 3), -20 * m], [17, 15, 23], { k: 10 });
  glove.ell([-35, -(R + 11), 25 * m], [16, 13, 17], { k: 10 });
  glove.chain(s.thumb, [13.4, 12, 11, 9.4], { k: 7 });
  const wrist: V3 = [-52, -(R + 17), 3 * m];
  const L = Math.hypot(...s.arm);
  const a: V3 = [s.arm[0] / L, s.arm[1] / L, s.arm[2] / L];
  const along = (d: number, up = 0): V3 => [wrist[0] + a[0] * d, wrist[1] + a[1] * d + up, wrist[2] + a[2] * d];
  glove.cone([-40, -(R + 15), 2 * m], along(26), 24, 27, { k: 12 });
  glove.warp = (x, y, w) => (noise3(x * 0.16, y * 0.16, w * 0.16) - 0.5) * 1.5;

  const plate = new Sdf();
  for (let i = s.index ? 1 : 0; i < 4; i++) {
    const q = ring(33, R + 13 + rad[i] * 0.78, z[i] * 0.96);
    plate.ell(q, [9.4, 6.4, 9.2], { k: 5 });
  }
  const strap = new Sdf();
  strap.cone(along(8), along(20), 28.6, 29.4, { k: 1 });

  const sleeve = new Sdf();
  sleeve.cone(along(24), along(300), 33, 50, { k: 4 });
  sleeve.cone(along(24), along(31), 35.4, 35.4, { k: 5 });
  sleeve.warp = (x, y, w) => {
    const d = (x - wrist[0]) * a[0] + (y - wrist[1]) * a[1] + (w - wrist[2]) * a[2];
    const bunch = Math.max(0, 1 - Math.abs(d - 70) / 90);
    const n = noise3(x * 0.021 + 5, y * 0.021, w * 0.021);
    return (
      Math.sin(d * 0.21 + n * 9) * 2.6 * bunch +
      (noise3(x * 0.045, y * 0.045, w * 0.045) - 0.5) * 7 +
      (noise3(x * 0.12, y * 0.12, w * 0.12) - 0.5) * 2
    );
  };

  const all = (x: number, y: number, w: number) =>
    Math.min(glove.d(x, y, w), plate.d(x, y, w), strap.d(x, y, w), sleeve.d(x, y, w), Math.max(Math.hypot(x, y) - R + 1.5, Math.abs(w) - 90));

  const cell = fine ? 2.6 : 3.6;
  bake(out, glove, [-95, -(R + 60), -84], [R + 34, R + 34, 84], cell, all, (p, n) => {
    const r = Math.hypot(p[0], p[1]) || 1;
    const outward = (n[0] * p[0] + n[1] * p[1]) / r;
    const back = outward > 0.35 && p[0] > -40;
    const seam = Math.abs(outward - 0.35) < 0.07 ? 0.55 : 1;
    return [(back ? BACK : PALM).clone().multiplyScalar(seam), back ? 0.55 : 0.32];
  });
  bake(out, plate, [-10, -(R + 40), -60], [R + 40, 10, 60], cell, all, () => [PLATE, 0]);
  const e = along(14);
  bake(out, strap, [e[0] - 45, e[1] - 45, e[2] - 45], [e[0] + 45, e[1] + 45, e[2] + 45], cell * 1.3, all, () => [STRAP, 0.5]);
  const p0 = along(0);
  const p1 = along(300);
  const lo: V3 = [0, 1, 2].map((i) => Math.min(p0[i], p1[i]) - 62) as V3;
  const hi: V3 = [0, 1, 2].map((i) => Math.max(p0[i], p1[i]) + 62) as V3;
  bake(out, sleeve, lo, hi, cell * 2.1, all, () => [SLEEVE, 1]);

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(out.nrm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(out.col, 4));
  g.setIndex(out.idx);
  g.computeBoundingSphere();
  return g;
}

/** Orthonormal grip frame: `up` runs along the bar towards the index finger of a right hand. */
export function gripFrame(origin: V3, zAxis: V3, palmDir: V3) {
  const z = new THREE.Vector3(...zAxis).normalize();
  const y = new THREE.Vector3(...palmDir).multiplyScalar(-1);
  y.addScaledVector(z, -y.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(origin[0] * 0.001, origin[1] * 0.001, origin[2] * 0.001);
}

/** Converts gun-space millimetres into a grip frame's local millimetres. */
const toLocal = (m: THREE.Matrix4, p: V3): V3 => {
  const v = new THREE.Vector3(p[0] * 0.001, p[1] * 0.001, p[2] * 0.001).applyMatrix4(m.clone().invert());
  return [v.x * 1000, v.y * 1000, v.z * 1000];
};
const dirLocal = (m: THREE.Matrix4, d: V3): V3 => {
  const v = new THREE.Vector3(...d).transformDirection(m.clone().invert());
  return [v.x, v.y, v.z];
};

export interface Arms {
  right: THREE.Mesh;
  left: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

/** Both arms posed for the carbine. The pistol reuses the same meshes in a different frame. */
export function buildArms(fine: boolean): Arms {
  const material = cloth({ roughness: 0.9, metalness: 0 }, { scale: 2.8, bump: 0.0016, camo: ["#5d5138", "#2c3126"] });
  // pistol grip leans back; the palm sits behind and to the right of it
  const rf = gripFrame([0, -82, 47], [0, 0.956, -0.293], [0.88, 0, 0.47]);
  const right = new THREE.Mesh(
    buildHand(
      {
        side: -1,
        bar: 18.5,
        index: [toLocal(rf, [26, -49, -8]), toLocal(rf, [21, -47, -26]), toLocal(rf, [3, -49, -12])],
        thumb: [toLocal(rf, [6, -52, 88]), toLocal(rf, [-16, -40, 74]), toLocal(rf, [-26, -35, 50]), toLocal(rf, [-26, -34, 26])],
        arm: dirLocal(rf, [0.36, -0.5, 0.79]),
      },
      fine,
    ),
    material,
  );
  right.applyMatrix4(rf);
  const lf = gripFrame([0, -2, -262], [0, 0, 1], [-0.42, -0.9, 0]);
  const left = new THREE.Mesh(
    buildHand(
      {
        side: 1,
        bar: 25,
        thumb: [toLocal(lf, [-47, -22, -240]), toLocal(lf, [-39, 4, -284]), toLocal(lf, [-32, 17, -312]), toLocal(lf, [-28, 22, -336])],
        arm: dirLocal(lf, [-0.5, -0.5, 0.71]),
      },
      fine,
    ),
    material,
  );
  left.applyMatrix4(lf);
  return { right, left, material };
}

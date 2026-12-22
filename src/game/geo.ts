import * as THREE from "three";

/**
 * Small hard-surface modelling kit. Every edge gets a chamfer whose normals borrow from the
 * neighbouring faces, so parts catch light like machined metal without needing dense meshes.
 * Chamfers also carry wear = 1, which the gun material turns into rubbed bare edges.
 */
export type V2 = [number, number];

export interface Soup {
  pos: number[];
  nrm: number[];
  wear: number[];
  idx: number[];
}

const soup = (): Soup => ({ pos: [], nrm: [], wear: [], idx: [] });

function vert(s: Soup, x: number, y: number, z: number, nx: number, ny: number, nz: number, w: number) {
  s.pos.push(x, y, z);
  s.nrm.push(nx, ny, nz);
  s.wear.push(w);
  return s.wear.length - 1;
}

/** Adds a triangle, turning it to agree with its vertex normals. */
function tri(s: Soup, a: number, b: number, c: number) {
  const p = s.pos;
  const n = s.nrm;
  const ux = p[b * 3] - p[a * 3];
  const uy = p[b * 3 + 1] - p[a * 3 + 1];
  const uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3];
  const vy = p[c * 3 + 1] - p[a * 3 + 1];
  const vz = p[c * 3 + 2] - p[a * 3 + 2];
  const gx = uy * vz - uz * vy;
  const gy = uz * vx - ux * vz;
  const gz = ux * vy - uy * vx;
  const d =
    gx * (n[a * 3] + n[b * 3] + n[c * 3]) +
    gy * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) +
    gz * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
  if (d < 0) s.idx.push(a, c, b);
  else s.idx.push(a, b, c);
}

function quad(s: Soup, a: number, b: number, c: number, d: number) {
  tri(s, a, b, c);
  tri(s, a, c, d);
}

/** Box with chamfered edges. */
export function cbox(w: number, h: number, d: number, c = 0): Soup {
  const s = soup();
  const half = [w / 2, h / 2, d / 2];
  c = Math.min(c, half[0] * 0.98, half[1] * 0.98, half[2] * 0.98);
  const corner = (axis: number, sg: number[], wear: number) => {
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    for (let i = 0; i < 3; i++) p[i] = sg[i] * (i === axis ? half[i] : half[i] - c);
    n[axis] = sg[axis];
    return vert(s, p[0], p[1], p[2], n[0], n[1], n[2], wear);
  };
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3;
    const v = (a + 2) % 3;
    for (const e of [-1, 1]) {
      const ids = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([p, q]) => {
        const sg = [0, 0, 0];
        sg[a] = e;
        sg[u] = p;
        sg[v] = q;
        return corner(a, sg, 0);
      });
      quad(s, ids[0], ids[1], ids[2], ids[3]);
    }
  }
  if (c <= 0) return s;
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3;
    const v = (a + 2) % 3;
    for (const p of [-1, 1]) {
      for (const q of [-1, 1]) {
        const lo = [0, 0, 0];
        const hi = [0, 0, 0];
        lo[u] = hi[u] = p;
        lo[v] = hi[v] = q;
        lo[a] = -1;
        hi[a] = 1;
        quad(s, corner(u, lo, 1), corner(u, hi, 1), corner(v, hi, 1), corner(v, lo, 1));
      }
    }
  }
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) tri(s, corner(0, [x, y, z], 1), corner(1, [x, y, z], 1), corner(2, [x, y, z], 1));
  return s;
}

const area = (p: V2[]) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
};

function edgeNormals(p: V2[]) {
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l] as V2;
  });
}

/** Moves a contour into the material by `c`. */
function inset(p: V2[], n: V2[], c: number) {
  return p.map((q, i) => {
    const a = n[(i + p.length - 1) % p.length];
    const b = n[i];
    const k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [q[0] - ((a[0] + b[0]) / k) * c, q[1] - ((a[1] + b[1]) / k) * c] as V2;
  });
}

/**
 * Side profile extruded sideways. Points are [forward, up]; the result spans x = ±half with
 * forward along -z. Holes are cut straight through.
 */
export function prism(outer: V2[], half: number, c = 0, holes: V2[][] = []): Soup {
  const s = soup();
  const rings = [outer, ...holes].map((r, i) => {
    const ccw = area(r) > 0;
    return (i === 0) === ccw ? r : [...r].reverse();
  });
  const normals = rings.map(edgeNormals);
  const caps = rings.map((r, i) => (c > 0 ? inset(r, normals[i], c) : r));
  const v2 = (p: V2[]) => p.map((q) => new THREE.Vector2(q[0], q[1]));
  const faces = THREE.ShapeUtils.triangulateShape(v2(caps[0]), caps.slice(1).map(v2));
  const flat = caps.flat();
  for (const sx of [-1, 1]) {
    const ids = flat.map((p) => vert(s, sx * half, p[1], -p[0], sx, 0, 0, 0));
    for (const f of faces) tri(s, ids[f[0]], ids[f[1]], ids[f[2]]);
  }
  rings.forEach((r, k) => {
    const n = normals[k];
    const cap = caps[k];
    const m = r.length;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const soften = (a: V2, b: V2): V2 => {
        if (a[0] * b[0] + a[1] * b[1] < 0.8) return b;
        const x = a[0] + b[0];
        const y = a[1] + b[1];
        const l = Math.hypot(x, y) || 1;
        return [x / l, y / l];
      };
      const na = soften(n[(i + m - 1) % m], n[i]);
      const nb = soften(n[j], n[i]);
      const e = half - c;
      quad(
        s,
        vert(s, -e, r[i][1], -r[i][0], 0, na[1], -na[0], 0),
        vert(s, e, r[i][1], -r[i][0], 0, na[1], -na[0], 0),
        vert(s, e, r[j][1], -r[j][0], 0, nb[1], -nb[0], 0),
        vert(s, -e, r[j][1], -r[j][0], 0, nb[1], -nb[0], 0),
      );
      if (c > 0) {
        for (const sx of [-1, 1]) {
          quad(
            s,
            vert(s, sx * e, r[i][1], -r[i][0], 0, na[1], -na[0], 1),
            vert(s, sx * e, r[j][1], -r[j][0], 0, nb[1], -nb[0], 1),
            vert(s, sx * half, cap[j][1], -cap[j][0], sx, 0, 0, 1),
            vert(s, sx * half, cap[i][1], -cap[i][0], sx, 0, 0, 1),
          );
        }
      }
    }
  });
  return s;
}

/** Turned part around the forward axis. Profile points are [radius, forward]. */
export function lathe(profile: V2[], seg = 20, edge = 0.0016): Soup {
  const s = soup();
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, f0] = profile[i];
    const [r1, f1] = profile[i + 1];
    const len = Math.hypot(r1 - r0, f1 - f0);
    if (len < 1e-7) continue;
    const nr = (f1 - f0) / len;
    const nf = -(r1 - r0) / len;
    const w = len < edge ? 1 : 0;
    const a: number[] = [];
    const b: number[] = [];
    for (let k = 0; k <= seg; k++) {
      const t = (k / seg) * Math.PI * 2;
      const x = Math.cos(t);
      const y = Math.sin(t);
      a.push(vert(s, r0 * x, r0 * y, -f0, nr * x, nr * y, -nf, w));
      b.push(vert(s, r1 * x, r1 * y, -f1, nr * x, nr * y, -nf, w));
    }
    for (let k = 0; k < seg; k++) quad(s, a[k], a[k + 1], b[k + 1], b[k]);
  }
  return s;
}

/** Capped cylinder along the forward axis. */
export const rod = (r: number, f0: number, f1: number, seg = 12, c = 0.0006) =>
  lathe(
    [
      [0, f0],
      [r - c, f0],
      [r, f0 + c],
      [r, f1 - c],
      [r - c, f1],
      [0, f1],
    ],
    seg,
  );

export const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number): V2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [cx + Math.cos(t) * r, cy + Math.sin(t) * r] as V2;
  });

export const pill = (cx: number, cy: number, w: number, h: number, n = 5): V2[] => {
  const r = Math.min(w, h) / 2;
  return w > h
    ? [...arc(cx + w / 2 - r, cy, r, -90, 90, n), ...arc(cx - w / 2 + r, cy, r, 90, 270, n)]
    : [...arc(cx, cy + h / 2 - r, r, 0, 180, n), ...arc(cx, cy - h / 2 + r, r, 180, 360, n)];
};

const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const C = new THREE.Color();
const V = new THREE.Vector3();
const NM = new THREE.Matrix3();

export const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, "YXZ")), S.set(sx, sy, sz));

/** Collects parts into one mesh with vertex colours, under a movable origin. */
export class Batch {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private wear: number[] = [];
  private idx: number[] = [];
  origin = new THREE.Matrix4();
  private work = new THREE.Matrix4();

  add(s: Soup, color: THREE.ColorRepresentation, m?: THREE.Matrix4, shade = 1) {
    const mat = m ? this.work.multiplyMatrices(this.origin, m) : this.work.copy(this.origin);
    NM.getNormalMatrix(mat);
    C.set(color);
    const base = this.wear.length;
    const flip = mat.determinant() < 0;
    for (let i = 0; i < s.wear.length; i++) {
      V.set(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]).applyMatrix4(mat);
      this.pos.push(V.x, V.y, V.z);
      V.set(s.nrm[i * 3], s.nrm[i * 3 + 1], s.nrm[i * 3 + 2]).applyMatrix3(NM).normalize();
      this.nrm.push(V.x, V.y, V.z);
      this.col.push(C.r * shade, C.g * shade, C.b * shade);
      this.wear.push(s.wear[i]);
    }
    for (let i = 0; i < s.idx.length; i += 3) {
      if (flip) this.idx.push(base + s.idx[i], base + s.idx[i + 2], base + s.idx[i + 1]);
      else this.idx.push(base + s.idx[i], base + s.idx[i + 1], base + s.idx[i + 2]);
    }
    return this;
  }

  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: THREE.ColorRepresentation,
    c = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    return this.add(cbox(w, h, d, c), color, at(x, y, z, rx, ry, rz));
  }

  /** Beam between two points. */
  beam(a: [number, number, number], b: [number, number, number], w: number, h: number, color: THREE.ColorRepresentation) {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    dir.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
      q,
      new THREE.Vector3(1, 1, 1),
    );
    return this.add(cbox(w, h, len, 0), color, m);
  }

  /** Upright cylinder. */
  post(r0: number, r1: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, seg = 10) {
    return this.add(
      lathe(
        [
          [0, 0],
          [r0, 0],
          [r1, h],
          [0, h],
        ],
        seg,
        0,
      ),
      color,
      at(x, y, z, Math.PI / 2),
    );
  }

  get empty() {
    return this.idx.length === 0;
  }

  build(withWear = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    if (withWear) g.setAttribute("wear", new THREE.Float32BufferAttribute(this.wear, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }

  /**
   * Same soup, split into spatial chunks (by triangle centroid, XZ cells).
   * Every triangle lands in exactly one chunk with identical attributes, so
   * the rendered pixels are unchanged - but each chunk gets a tight bounding
   * sphere, letting frustum culling skip off-screen parts of the yard
   * instead of drawing one map-sized mesh that always intersects.
   */
  buildChunked(cell = 16, withWear = false) {
    if (this.idx.length === 0) return [this.build(withWear)];
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < this.idx.length; i += 3) {
      const a = this.idx[i] * 3, b = this.idx[i + 1] * 3, c = this.idx[i + 2] * 3;
      const cx = (this.pos[a] + this.pos[b] + this.pos[c]) / 3;
      const cz = (this.pos[a + 2] + this.pos[b + 2] + this.pos[c + 2]) / 3;
      const key = `${Math.floor(cx / cell)},${Math.floor(cz / cell)}`;
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = []));
      bucket.push(this.idx[i], this.idx[i + 1], this.idx[i + 2]);
    }
    const geos: THREE.BufferGeometry[] = [];
    for (const ids of buckets.values()) {
      const remap = new Map<number, number>();
      const pos: number[] = [], nrm: number[] = [], col: number[] = [], wear: number[] = [], idx: number[] = [];
      for (const id of ids) {
        let n = remap.get(id);
        if (n === undefined) {
          n = remap.size;
          remap.set(id, n);
          pos.push(this.pos[id * 3], this.pos[id * 3 + 1], this.pos[id * 3 + 2]);
          nrm.push(this.nrm[id * 3], this.nrm[id * 3 + 1], this.nrm[id * 3 + 2]);
          col.push(this.col[id * 3], this.col[id * 3 + 1], this.col[id * 3 + 2]);
          if (withWear) wear.push(this.wear[id]);
        }
        idx.push(n);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      if (withWear) g.setAttribute("wear", new THREE.Float32BufferAttribute(wear, 1));
      g.setIndex(idx);
      g.computeBoundingSphere();
      geos.push(g);
    }
    return geos;
  }
}

/**
 * Signed-distance sculpting. Bodies and gloved hands are described as blended primitives and
 * polygonised with surface nets, which gives cloth-like organic shapes no box model can.
 */
export type V3 = [number, number, number];

interface Prim {
  kind: 0 | 1 | 2;
  op: 1 | -1;
  k: number;
  bone: number;
  mat: number;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  len2: number;
  r0: number;
  r1: number;
  hx: number;
  hy: number;
  hz: number;
  /** inverse rotation, row major, for turned boxes */
  m: number[] | null;
  cx: number;
  cy: number;
  cz: number;
  br: number;
}

interface Opt {
  k?: number;
  bone?: number;
  mat?: number;
  cut?: boolean;
  rot?: V3;
}

function hash(x: number, y: number, z: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 3D value noise, 0 to 1. */
export function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let u = x - xi;
  let v = y - yi;
  let w = z - zi;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  w = w * w * (3 - 2 * w);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(
      l(hash(xi, yi, zi), hash(xi + 1, yi, zi), u),
      l(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u),
      v,
    ),
    l(
      l(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u),
      l(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u),
      v,
    ),
    w,
  );
}

const blank = (o: Opt): Prim => ({
  kind: 0,
  op: o.cut ? -1 : 1,
  k: o.k ?? 0.02,
  bone: o.bone ?? 0,
  mat: o.mat ?? 0,
  ax: 0,
  ay: 0,
  az: 0,
  bx: 0,
  by: 0,
  bz: 0,
  len2: 1,
  r0: 0,
  r1: 0,
  hx: 0,
  hy: 0,
  hz: 0,
  m: null,
  cx: 0,
  cy: 0,
  cz: 0,
  br: 0,
});

export class Sdf {
  prims: Prim[] = [];
  warp: ((x: number, y: number, z: number) => number) | null = null;

  /** Tapered capsule from a to b. */
  cone(a: V3, b: V3, r0: number, r1: number, o: Opt = {}) {
    const p = blank(o);
    p.kind = 0;
    [p.ax, p.ay, p.az] = a;
    p.bx = b[0] - a[0];
    p.by = b[1] - a[1];
    p.bz = b[2] - a[2];
    p.len2 = p.bx * p.bx + p.by * p.by + p.bz * p.bz || 1e-9;
    p.r0 = r0;
    p.r1 = r1;
    p.cx = (a[0] + b[0]) / 2;
    p.cy = (a[1] + b[1]) / 2;
    p.cz = (a[2] + b[2]) / 2;
    p.br = Math.sqrt(p.len2) / 2 + Math.max(r0, r1);
    this.prims.push(p);
    return this;
  }

  /** Chain of capsules through several joints. */
  chain(pts: V3[], radii: number[], o: Opt = {}) {
    for (let i = 0; i < pts.length - 1; i++) this.cone(pts[i], pts[i + 1], radii[i], radii[i + 1], o);
    return this;
  }

  ell(c: V3, r: V3, o: Opt = {}) {
    const p = blank(o);
    p.kind = 1;
    [p.ax, p.ay, p.az] = c;
    [p.hx, p.hy, p.hz] = r;
    [p.cx, p.cy, p.cz] = c;
    p.br = Math.max(r[0], r[1], r[2]);
    this.prims.push(p);
    return this;
  }

  /** Rounded box, half extents including the rounding. */
  box(c: V3, h: V3, r: number, o: Opt = {}) {
    const p = blank(o);
    p.kind = 2;
    [p.ax, p.ay, p.az] = c;
    [p.hx, p.hy, p.hz] = h;
    p.r0 = r;
    [p.cx, p.cy, p.cz] = c;
    p.br = Math.hypot(h[0], h[1], h[2]);
    if (o.rot) {
      const [a, b, g] = o.rot;
      const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
      // R = Ry * Rx * Rz, stored transposed
      const m = [
        cb * cg + sb * sa * sg,
        ca * sg,
        -sb * cg + cb * sa * sg,
        -cb * sg + sb * sa * cg,
        ca * cg,
        sb * sg + cb * sa * cg,
        sb * ca,
        -sa,
        cb * ca,
      ];
      p.m = m;
    }
    this.prims.push(p);
    return this;
  }

  private one(p: Prim, x: number, y: number, z: number) {
    x -= p.ax;
    y -= p.ay;
    z -= p.az;
    if (p.kind === 0) {
      let h = (x * p.bx + y * p.by + z * p.bz) / p.len2;
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      x -= p.bx * h;
      y -= p.by * h;
      z -= p.bz * h;
      return Math.sqrt(x * x + y * y + z * z) - (p.r0 + (p.r1 - p.r0) * h);
    }
    if (p.kind === 1) {
      const a = x / p.hx;
      const b = y / p.hy;
      const c = z / p.hz;
      const k0 = Math.sqrt(a * a + b * b + c * c);
      const a2 = a / p.hx;
      const b2 = b / p.hy;
      const c2 = c / p.hz;
      const k1 = Math.sqrt(a2 * a2 + b2 * b2 + c2 * c2);
      return k1 < 1e-6 ? -Math.min(p.hx, p.hy, p.hz) : (k0 * (k0 - 1)) / k1;
    }
    if (p.m) {
      const m = p.m;
      const u = m[0] * x + m[1] * y + m[2] * z;
      const v = m[3] * x + m[4] * y + m[5] * z;
      const w = m[6] * x + m[7] * y + m[8] * z;
      x = u;
      y = v;
      z = w;
    }
    const qx = Math.abs(x) - p.hx + p.r0;
    const qy = Math.abs(y) - p.hy + p.r0;
    const qz = Math.abs(z) - p.hz + p.r0;
    const ox = qx > 0 ? qx : 0;
    const oy = qy > 0 ? qy : 0;
    const oz = qz > 0 ? qz : 0;
    const inner = Math.max(qx, qy, qz);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + (inner < 0 ? inner : 0) - p.r0;
  }

  d(x: number, y: number, z: number) {
    let d = 1e3;
    for (const p of this.prims) {
      const ex = x - p.cx;
      const ey = y - p.cy;
      const ez = z - p.cz;
      const far = Math.sqrt(ex * ex + ey * ey + ez * ez) - p.br;
      if (p.op > 0) {
        if (far > d + p.k) continue;
        const q = this.one(p, x, y, z);
        const h = Math.max(p.k - Math.abs(d - q), 0) / p.k;
        d = Math.min(d, q) - h * h * p.k * 0.25;
      } else {
        if (far > p.k) continue;
        const q = -this.one(p, x, y, z);
        const h = Math.max(p.k - Math.abs(d - q), 0) / p.k;
        d = Math.max(d, q) + h * h * p.k * 0.25;
      }
    }
    return this.warp ? d + this.warp(x, y, z) : d;
  }

  /** Material of the closest primitive. */
  matAt(x: number, y: number, z: number) {
    let best = 1e9;
    let m = 0;
    for (const p of this.prims) {
      if (p.op < 0) continue;
      const q = this.one(p, x, y, z);
      if (q < best) {
        best = q;
        m = p.mat;
      }
    }
    return m;
  }

  /** Accumulates how strongly each bone owns a point. */
  weigh(x: number, y: number, z: number, out: Float32Array, sigma: number) {
    for (const p of this.prims) {
      if (p.op < 0) continue;
      out[p.bone] += Math.exp(-Math.max(this.one(p, x, y, z), -sigma) / sigma);
    }
  }
}

export interface MeshData {
  pos: Float32Array;
  nrm: Float32Array;
  idx: number[];
  count: number;
}

/** Surface nets over a grid, skipping blocks that cannot contain the surface. */
export function polygonise(f: Sdf, lo: V3, hi: V3, cell: number): MeshData {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1;
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 1;
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const field = new Float32Array(nx * ny * nz).fill(1);
  const B = 4;
  const reach = B * cell * 0.87 * 1.35;
  for (let k = 0; k < nz; k += B) {
    for (let j = 0; j < ny; j += B) {
      for (let i = 0; i < nx; i += B) {
        const mid = (B - 1) * 0.5;
        const c = f.d(lo[0] + (i + mid) * cell, lo[1] + (j + mid) * cell, lo[2] + (k + mid) * cell);
        const skip = Math.abs(c) > reach;
        for (let kk = k; kk < Math.min(nz, k + B); kk++)
          for (let jj = j; jj < Math.min(ny, j + B); jj++)
            for (let ii = i; ii < Math.min(nx, i + B); ii++)
              field[(kk * ny + jj) * nx + ii] = skip
                ? c
                : f.d(lo[0] + ii * cell, lo[1] + jj * cell, lo[2] + kk * cell);
      }
    }
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const ids = new Int32Array(nx * ny * nz).fill(-1);
  const sx = 1;
  const sy = nx;
  const sz = nx * ny;
  const corner = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz];
  const cp = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
  ];
  const edges = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const o = k * sz + j * sy + i;
        let mask = 0;
        for (let c = 0; c < 8; c++) if (field[o + corner[c]] < 0) mask |= 1 << c;
        if (mask === 0 || mask === 255) continue;
        let x = 0;
        let y = 0;
        let z = 0;
        let n = 0;
        for (const [a, b] of edges) {
          if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
          const va = field[o + corner[a]];
          const vb = field[o + corner[b]];
          const t = va / (va - vb);
          x += cp[a][0] + (cp[b][0] - cp[a][0]) * t;
          y += cp[a][1] + (cp[b][1] - cp[a][1]) * t;
          z += cp[a][2] + (cp[b][2] - cp[a][2]) * t;
          n++;
        }
        ids[o] = pos.length / 3;
        pos.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell);
        if (!i || !j || !k) continue;
        const s0 = mask & 1;
        const emit = (bit: number, u: number, v: number) => {
          if (s0 === ((mask >> bit) & 1)) return;
          const a = ids[o];
          const b = ids[o - u];
          const c = ids[o - u - v];
          const d = ids[o - v];
          if (b < 0 || c < 0 || d < 0) return;
          if (s0) idx.push(a, b, c, a, c, d);
          else idx.push(a, c, b, a, d, c);
        };
        emit(1, sy, sz);
        emit(2, sz, sx);
        emit(4, sx, sy);
      }
    }
  }
  const count = pos.length / 3;
  const p = new Float32Array(pos);
  const nrm = new Float32Array(pos.length);
  const e = cell * 0.6;
  for (let i = 0; i < count; i++) {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const z = p[i * 3 + 2];
    const gx = f.d(x + e, y, z) - f.d(x - e, y, z);
    const gy = f.d(x, y + e, z) - f.d(x, y - e, z);
    const gz = f.d(x, y, z + e) - f.d(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nrm[i * 3] = gx / l;
    nrm[i * 3 + 1] = gy / l;
    nrm[i * 3 + 2] = gz / l;
  }
  return { pos: p, nrm, idx, count };
}

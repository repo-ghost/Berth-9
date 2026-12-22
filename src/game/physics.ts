import type { Vector3 } from "three";
import { clamp } from "./math";

export type Surface = "metal" | "concrete" | "wood";

/** A box that can be turned around the vertical axis. Everything solid in the port is one of these. */
export interface Box {
  x: number;
  z: number;
  hx: number;
  hz: number;
  y0: number;
  y1: number;
  /** cos / sin of the turn, matching three's rotation.y */
  c: number;
  s: number;
  /** bounding radius on the ground plane */
  r: number;
  surface: Surface;
  /** true for chain-link and railings: stops bodies, not bullets or eyes */
  open: boolean;
  /** hidden from the minimap */
  quiet: boolean;
  tag: number;
}

export interface Hit {
  t: number;
  nx: number;
  ny: number;
  nz: number;
  box: Box | null;
}

const hit: Hit = { t: 0, nx: 0, ny: 0, nz: 0, box: null };

export class Physics {
  boxes: Box[] = [];

  add(
    x: number,
    z: number,
    w: number,
    d: number,
    y0: number,
    y1: number,
    rot = 0,
    surface: Surface = "concrete",
    opts: { open?: boolean; quiet?: boolean; tag?: number } = {},
  ): Box {
    const b: Box = {
      x,
      z,
      hx: w / 2,
      hz: d / 2,
      y0,
      y1,
      c: Math.cos(rot),
      s: Math.sin(rot),
      r: Math.hypot(w, d) / 2,
      surface,
      open: !!opts.open,
      quiet: !!opts.quiet,
      tag: opts.tag ?? -1,
    };
    this.boxes.push(b);
    return b;
  }

  remove(b: Box) {
    const i = this.boxes.indexOf(b);
    if (i >= 0) this.boxes.splice(i, 1);
  }

  /** Nearest hit along a unit ray. Returns a shared object: copy what you need before casting again. */
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): Hit | null {
    let best = max;
    let found: Box | null = null;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let any = false;
    if (dy < -1e-6) {
      const t = -oy / dy;
      if (t >= 0 && t < best) {
        best = t;
        ny = 1;
        any = true;
      }
    }
    for (const b of this.boxes) {
      if (b.open) continue;
      const rx = ox - b.x;
      const rz = oz - b.z;
      const along = -(rx * dx + rz * dz);
      if (along < -b.r) continue;
      const lx = rx * b.c - rz * b.s;
      const lz = rx * b.s + rz * b.c;
      const ex = dx * b.c - dz * b.s;
      const ez = dx * b.s + dz * b.c;
      let t0 = -Infinity;
      let t1 = Infinity;
      let ax = 0;
      let sg = 0;
      // x slab
      if (Math.abs(ex) < 1e-9) {
        if (Math.abs(lx) > b.hx) continue;
      } else {
        const inv = 1 / ex;
        let a = (-b.hx - lx) * inv;
        let c = (b.hx - lx) * inv;
        let s = -1;
        if (a > c) {
          const q = a;
          a = c;
          c = q;
          s = 1;
        }
        if (a > t0) {
          t0 = a;
          ax = 0;
          sg = s;
        }
        if (c < t1) t1 = c;
      }
      // y slab
      if (Math.abs(dy) < 1e-9) {
        if (oy < b.y0 || oy > b.y1) continue;
      } else {
        const inv = 1 / dy;
        let a = (b.y0 - oy) * inv;
        let c = (b.y1 - oy) * inv;
        let s = -1;
        if (a > c) {
          const q = a;
          a = c;
          c = q;
          s = 1;
        }
        if (a > t0) {
          t0 = a;
          ax = 1;
          sg = s;
        }
        if (c < t1) t1 = c;
      }
      // z slab
      if (Math.abs(ez) < 1e-9) {
        if (Math.abs(lz) > b.hz) continue;
      } else {
        const inv = 1 / ez;
        let a = (-b.hz - lz) * inv;
        let c = (b.hz - lz) * inv;
        let s = -1;
        if (a > c) {
          const q = a;
          a = c;
          c = q;
          s = 1;
        }
        if (a > t0) {
          t0 = a;
          ax = 2;
          sg = s;
        }
        if (c < t1) t1 = c;
      }
      if (t0 > t1 || t0 < 0 || t0 >= best) continue;
      best = t0;
      found = b;
      any = true;
      if (ax === 1) {
        nx = 0;
        ny = sg;
        nz = 0;
      } else {
        const px = ax === 0 ? sg : 0;
        const pz = ax === 2 ? sg : 0;
        nx = px * b.c + pz * b.s;
        ny = 0;
        nz = -px * b.s + pz * b.c;
      }
    }
    if (!any) return null;
    hit.t = best;
    hit.nx = nx;
    hit.ny = ny;
    hit.nz = nz;
    hit.box = found;
    return hit;
  }

  /** True when nothing solid sits between two points. */
  sees(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    const h = this.cast(ax, ay, az, dx / d, dy / d, dz / d, d - 0.02);
    return h === null;
  }

  /** Pushes an upright body out of whatever it overlaps. */
  resolve(p: Vector3, radius: number, height: number, step: number) {
    for (let k = 0; k < 3; k++) {
      let moved = false;
      for (const b of this.boxes) {
        if (b.y1 <= p.y + step || b.y0 >= p.y + height) continue;
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const rr = b.r + radius;
        if (dx * dx + dz * dz > rr * rr) continue;
        const lx = dx * b.c - dz * b.s;
        const lz = dx * b.s + dz * b.c;
        let ex = lx - clamp(lx, -b.hx, b.hx);
        let ez = lz - clamp(lz, -b.hz, b.hz);
        const d2 = ex * ex + ez * ez;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const m = (radius - d) / d;
          ex *= m;
          ez *= m;
        } else {
          const px = b.hx - Math.abs(lx);
          const pz = b.hz - Math.abs(lz);
          if (px < pz) {
            ex = (lx < 0 ? -1 : 1) * (px + radius);
            ez = 0;
          } else {
            ex = 0;
            ez = (lz < 0 ? -1 : 1) * (pz + radius);
          }
        }
        p.x += ex * b.c + ez * b.s;
        p.z += -ex * b.s + ez * b.c;
        moved = true;
      }
      if (!moved) break;
    }
  }

  floorSurface: Surface = "concrete";

  /** Highest surface under a foot circle that is not above `maxY`. */
  floor(x: number, z: number, radius: number, maxY: number) {
    let y = 0;
    this.floorSurface = "concrete";
    for (const b of this.boxes) {
      if (b.y1 > maxY || b.y1 <= y) continue;
      if (this.overlaps(b, x, z, radius)) {
        y = b.y1;
        this.floorSurface = b.surface;
      }
    }
    return y;
  }

  /** Lowest underside above a point, used to stop jumps. */
  ceiling(x: number, z: number, radius: number, minY: number) {
    let y = Infinity;
    for (const b of this.boxes) {
      if (b.y0 < minY || b.y0 >= y) continue;
      if (this.overlaps(b, x, z, radius)) y = b.y0;
    }
    return y;
  }

  overlaps(b: Box, x: number, z: number, radius: number) {
    const dx = x - b.x;
    const dz = z - b.z;
    const rr = b.r + radius;
    if (dx * dx + dz * dz > rr * rr) return false;
    const lx = dx * b.c - dz * b.s;
    const lz = dx * b.s + dz * b.c;
    const ex = lx - clamp(lx, -b.hx, b.hx);
    const ez = lz - clamp(lz, -b.hz, b.hz);
    return ex * ex + ez * ez < radius * radius;
  }
}

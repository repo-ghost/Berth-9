import type { Physics } from "./physics";

const STEP = 0.42;
const HEAD = 1.75;

/** Height-aware walking grid with A*, built once from the collision boxes. */
export class Nav {
  readonly w: number;
  readonly h: number;
  readonly y: Float32Array;
  readonly ok: Uint8Array;
  private hug: Uint8Array;
  private g: Float32Array;
  private from: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private run = 0;
  private heap: Int32Array;
  private heapF: Float32Array;
  private heapN = 0;

  constructor(
    phys: Physics,
    readonly x0: number,
    readonly z0: number,
    x1: number,
    z1: number,
    readonly cell = 0.5,
    radius = 0.36,
  ) {
    this.w = Math.floor((x1 - x0) / cell);
    this.h = Math.floor((z1 - z0) / cell);
    const n = this.w * this.h;
    this.y = new Float32Array(n);
    this.ok = new Uint8Array(n);
    this.hug = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n * 4);
    this.heapF = new Float32Array(n * 4);

    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const x = this.cx(i);
        const z = this.cz(j);
        const near = phys.boxes.filter((b) => phys.overlaps(b, x, z, radius));
        const levels = [0, ...near.map((b) => b.y1)].sort((a, b) => a - b);
        let y = 99;
        for (const l of levels) {
          if (near.every((b) => b.y1 <= l + 0.02 || b.y0 >= l + HEAD)) {
            y = l;
            break;
          }
        }
        this.y[j * this.w + i] = y;
      }
    }
  }

  private cx(i: number) {
    return this.x0 + (i + 0.5) * this.cell;
  }
  private cz(j: number) {
    return this.z0 + (j + 0.5) * this.cell;
  }
  x(k: number) {
    return this.cx(k % this.w);
  }
  z(k: number) {
    return this.cz((k / this.w) | 0);
  }

  /** Keeps only cells that can be walked to from the given point. */
  flood(x: number, z: number) {
    const start = this.at(x, z);
    const queue = [start];
    this.ok.fill(0);
    this.ok[start] = 1;
    while (queue.length) {
      const k = queue.pop()!;
      const i = k % this.w;
      const j = (k / this.w) | 0;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= this.w || b >= this.h) continue;
        const q = b * this.w + a;
        if (this.ok[q] || Math.abs(this.y[q] - this.y[k]) > STEP) continue;
        this.ok[q] = 1;
        queue.push(q);
      }
    }
    for (let j = 1; j < this.h - 1; j++) {
      for (let i = 1; i < this.w - 1; i++) {
        const k = j * this.w + i;
        if (!this.ok[k]) continue;
        let blocked = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (!this.ok[k + b * this.w + a]) blocked++;
        this.hug[k] = blocked;
      }
    }
  }

  at(x: number, z: number) {
    const i = Math.min(this.w - 1, Math.max(0, Math.floor((x - this.x0) / this.cell)));
    const j = Math.min(this.h - 1, Math.max(0, Math.floor((z - this.z0) / this.cell)));
    return j * this.w + i;
  }

  /** How boxed-in a cell is, 0 to 8. Cells beside a wall make decent cover. */
  cover(k: number) {
    return this.hug[k];
  }

  nearest(x: number, z: number) {
    const k = this.at(x, z);
    if (this.ok[k]) return k;
    const ci = k % this.w;
    const cj = (k / this.w) | 0;
    for (let r = 1; r < 24; r++) {
      let best = -1;
      let bd = Infinity;
      for (let j = cj - r; j <= cj + r; j++) {
        if (j < 0 || j >= this.h) continue;
        const edge = j === cj - r || j === cj + r;
        for (let i = ci - r; i <= ci + r; i += edge ? 1 : 2 * r) {
          if (i < 0 || i >= this.w) continue;
          const q = j * this.w + i;
          if (!this.ok[q]) continue;
          const d = (i - ci) ** 2 + (j - cj) ** 2;
          if (d < bd) {
            bd = d;
            best = q;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  private push(k: number, f: number) {
    let i = this.heapN++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heapF[p] <= f) break;
      this.heap[i] = this.heap[p];
      this.heapF[i] = this.heapF[p];
      i = p;
    }
    this.heap[i] = k;
    this.heapF[i] = f;
  }

  private pop() {
    const top = this.heap[0];
    const k = this.heap[--this.heapN];
    const f = this.heapF[this.heapN];
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= this.heapN) break;
      if (c + 1 < this.heapN && this.heapF[c + 1] < this.heapF[c]) c++;
      if (this.heapF[c] >= f) break;
      this.heap[i] = this.heap[c];
      this.heapF[i] = this.heapF[c];
      i = c;
    }
    this.heap[i] = k;
    this.heapF[i] = f;
    return top;
  }

  /** Returns waypoints as [x, z, x, z, ...], already straightened, or null when there is no way through. */
  path(ax: number, az: number, bx: number, bz: number): number[] | null {
    const s = this.nearest(ax, az);
    const e = this.nearest(bx, bz);
    if (s < 0 || e < 0) return null;
    if (s === e) return [this.x(e), this.z(e)];
    const run = ++this.run;
    const { w, h, g, from, stamp, closed, ok, y, hug } = this;
    const ei = e % w;
    const ej = (e / w) | 0;
    const est = (k: number) => {
      const dx = Math.abs((k % w) - ei);
      const dz = Math.abs(((k / w) | 0) - ej);
      return dx > dz ? dx + 0.414 * dz : dz + 0.414 * dx;
    };
    this.heapN = 0;
    g[s] = 0;
    from[s] = -1;
    stamp[s] = run;
    this.push(s, est(s));
    let found = false;
    while (this.heapN > 0) {
      const k = this.pop();
      if (closed[k] === run) continue;
      closed[k] = run;
      if (k === e) {
        found = true;
        break;
      }
      const i = k % w;
      const j = (k / w) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= w || b >= h) continue;
          const q = b * w + a;
          if (!ok[q] || closed[q] === run || Math.abs(y[q] - y[k]) > STEP) continue;
          if (di && dj && (!ok[j * w + a] || !ok[b * w + i])) continue;
          const c = g[k] + (di && dj ? 1.414 : 1) + hug[q] * 0.12;
          if (stamp[q] === run && g[q] <= c) continue;
          stamp[q] = run;
          g[q] = c;
          from[q] = k;
          this.push(q, c + est(q));
        }
      }
    }
    if (!found) return null;
    const cells: number[] = [];
    for (let k = e; k >= 0; k = from[k]) cells.push(k);
    cells.reverse();
    const out: number[] = [];
    let i = 0;
    while (i < cells.length - 1) {
      let j = Math.min(cells.length - 1, i + 28);
      while (j > i + 1 && !this.straight(cells[i], cells[j])) j--;
      out.push(this.x(cells[j]), this.z(cells[j]));
      i = j;
    }
    return out;
  }

  private straight(a: number, b: number) {
    const ax = this.x(a);
    const az = this.z(a);
    const dx = this.x(b) - ax;
    const dz = this.z(b) - az;
    const n = Math.ceil(Math.hypot(dx, dz) / (this.cell * 0.5));
    let last = this.y[a];
    for (let i = 1; i <= n; i++) {
      const k = this.at(ax + (dx * i) / n, az + (dz * i) / n);
      if (!this.ok[k] || Math.abs(this.y[k] - last) > STEP) return false;
      last = this.y[k];
    }
    return true;
  }
}

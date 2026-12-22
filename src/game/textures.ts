import * as THREE from "three";
import { clamp, lerp, rng, smooth, TAU } from "./math";

/** Tileable fractal value noise, 0 to 1. */
export function fbm(size: number, period: number, octaves: number, seed: number, gain = 0.5) {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const p = Math.min(period << o, size >> 1);
    const r = rng(seed * 977 + o * 131);
    const lat = new Float32Array(p * p);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * p;
      const y0 = fy | 0;
      let ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      const ya = (y0 % p) * p;
      const yb = ((y0 + 1) % p) * p;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * p;
        const x0 = fx | 0;
        let tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        const xa = x0 % p;
        const xb = (x0 + 1) % p;
        const a = lat[ya + xa] + (lat[ya + xb] - lat[ya + xa]) * tx;
        const b = lat[yb + xa] + (lat[yb + xb] - lat[yb + xa]) * tx;
        out[y * size + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Tileable cell noise: distance to the nearest and second-nearest point, in cell units. */
export function worley(size: number, cells: number, seed: number): [Float32Array, Float32Array] {
  const r = rng(seed * 4513);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let i = 0; i < px.length; i++) {
    px[i] = r();
    py[i] = r();
  }
  const f1 = new Float32Array(size * size);
  const f2 = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const cy = fy | 0;
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const cx = fx | 0;
      let a = 9;
      let b = 9;
      for (let j = -1; j <= 1; j++) {
        const gy = (cy + j + cells) % cells;
        for (let i = -1; i <= 1; i++) {
          const k = gy * cells + ((cx + i + cells) % cells);
          const dx = cx + i + px[k] - fx;
          const dy = cy + j + py[k] - fy;
          const d = dx * dx + dy * dy;
          if (d < a) {
            b = a;
            a = d;
          } else if (d < b) b = d;
        }
      }
      f1[y * size + x] = Math.sqrt(a);
      f2[y * size + x] = Math.sqrt(b);
    }
  }
  return [f1, f2];
}

const byte = (v: number) => clamp(v * 255, 0, 255) | 0;

function data(px: Uint8Array<ArrayBuffer>, size: number, srgb: boolean, aniso = 1, repeat = true) {
  const t = new THREE.DataTexture(px, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function normals(h: Float32Array, size: number, strength: number, aniso: number) {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const up = ((y + size - 1) % size) * size;
    const dn = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x + size - 1) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const dx = (l - r) * strength;
      const dy = (h[up + x] - h[dn + x]) * strength;
      const n = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * size + x) * 4;
      px[i] = byte(dx * n * 0.5 + 0.5);
      px[i + 1] = byte(dy * n * 0.5 + 0.5);
      px[i + 2] = byte(n * 0.5 + 0.5);
      px[i + 3] = 255;
    }
  }
  return data(px, size, false, aniso);
}

/** General purpose noise: R soft grime, G fine grain, B streak source, A chips. */
export function makeNoise(aniso: number) {
  const n = 512;
  const a = fbm(n, 4, 6, 41);
  const b = fbm(n, 48, 3, 42);
  const c = fbm(n, 9, 5, 43);
  const [w] = worley(n, 34, 44);
  const px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    px[i * 4] = byte(smooth(0.22, 0.78, a[i]));
    px[i * 4 + 1] = byte(smooth(0.18, 0.82, b[i]));
    px[i * 4 + 2] = byte(smooth(0.2, 0.8, c[i]));
    px[i * 4 + 3] = byte(1 - w[i]);
  }
  return data(px, n, false, aniso);
}

/** Five-metre concrete slab: joints on the border, hairline cracks, aggregate, stains. Alpha is roughness. */
export function makeGround(size: number, aniso: number) {
  const n1 = fbm(size, 5, 6, 3);
  const n2 = fbm(size, 56, 3, 7);
  const n3 = fbm(size, 3, 4, 19);
  const [ag] = worley(size, Math.round(size / 8), 5);
  const [c1, c2] = worley(size, 4, 13);
  const h = new Float32Array(size * size);
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const j = (Math.min(x, size - x, y, size - y) / size) * 5 + (n2[i] - 0.5) * 0.012;
      const joint = 1 - smooth(0.007, 0.022, j);
      const side = 1 - smooth(0, 0.55, j);
      const ck = c2[i] - c1[i] + (n2[i] - 0.5) * 0.09 + (n1[i] - 0.5) * 0.06;
      const crack = (1 - smooth(0, 0.016, Math.abs(ck))) * smooth(0.48, 0.6, n3[i]);
      const peb = smooth(0.3, 0.62, ag[i]);
      let l = 0.43 + (n1[i] - 0.5) * 0.34 + (n2[i] - 0.5) * 0.17 - peb * 0.05;
      l *= 1 - crack * 0.55;
      l *= 1 - joint * 0.62;
      l *= 1 - side * 0.3 * n1[i];
      l *= 1 - smooth(0.52, 0.8, n3[i]) * 0.26;
      h[i] = n2[i] * 0.55 + (1 - ag[i]) * 0.32 - crack * 0.8 - joint * 1.3 + n1[i] * 0.5;
      px[i * 4] = byte(l * 0.99);
      px[i * 4 + 1] = byte(l * 0.975);
      px[i * 4 + 2] = byte(l * 0.94);
      px[i * 4 + 3] = byte(clamp(0.78 + (n2[i] - 0.5) * 0.3 + joint * 0.1, 0, 1));
    }
  }
  return { map: data(px, size, true, aniso), normal: normals(h, size, size / 300, aniso) };
}

/** Woven cloth: R weave height, G and B camo blotches, A dirt. */
export function makeFabric(aniso: number) {
  const n = 512;
  const a = fbm(n, 7, 4, 71, 0.42);
  const b = fbm(n, 9, 4, 72, 0.42);
  const c = fbm(n, 5, 5, 73);
  const px = new Uint8Array(n * n * 4);
  const f = (TAU * 86) / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const warp = Math.sin((x + y) * f * 0.5) * Math.sin((x - y) * f * 0.5);
      const rib = ((x >> 1) + (y >> 1)) % 21 === 0 ? 0.25 : 0;
      px[i * 4] = byte(0.5 + warp * 0.32 + rib);
      px[i * 4 + 1] = byte(smooth(0.5, 0.56, a[i]));
      px[i * 4 + 2] = byte(smooth(0.55, 0.6, b[i]));
      px[i * 4 + 3] = byte(c[i]);
    }
  }
  return data(px, n, false, aniso);
}

/* ------------------------------------------------------------------ containers */

export interface Livery {
  name: string;
  code: string;
  size: string;
  paint: [number, number, number];
  ink: string;
  seed: number;
}

export const LIVERIES: Livery[] = [
  { name: "NORDHAV", code: "NHVU 284016", size: "45G1", paint: [50, 74, 92], ink: "#d4d8d3", seed: 11 },
  { name: "KESTREL", code: "KSTU 730458", size: "42G1", paint: [118, 44, 32], ink: "#e2d9c8", seed: 23 },
  { name: "MERIDIAN", code: "MRDU 119273", size: "45G1", paint: [156, 110, 42], ink: "#26231d", seed: 37 },
  { name: "OSTERA", code: "OSTU 562904", size: "42G1", paint: [44, 70, 58], ink: "#cfd5c6", seed: 41 },
  { name: "HALLA", code: "HLCU 904117", size: "45G1", paint: [150, 150, 140], ink: "#2a4358", seed: 53 },
  { name: "", code: "TGRU 336820", size: "22G1", paint: [86, 48, 37], ink: "#c9bfac", seed: 67 },
];

/** Pixel regions of the 2048 x 1024 livery sheet. */
export const SHEET = {
  side40: [0, 0, 2048, 436],
  side20: [0, 440, 1024, 436],
  door: [1030, 440, 410, 436],
  front: [1446, 440, 410, 436],
  paint: [12, 892, 220, 116],
  rubber: [262, 892, 50, 116],
  steel: [332, 892, 110, 116],
  roof: [470, 892, 490, 116],
  inner: [990, 892, 190, 116],
  ply: [1210, 892, 470, 116],
} as const;

type G = CanvasRenderingContext2D;
const FACE = "'Saira Variable', 'Arial Narrow', sans-serif";
const css = (c: number[], a = 1, k = 1) => `rgba(${(c[0] * k) | 0},${(c[1] * k) | 0},${(c[2] * k) | 0},${a})`;

function streak(g: G, x: number, y: number, w: number, len: number, color: string, a: number) {
  const k = g.createLinearGradient(0, y, 0, y + len);
  k.addColorStop(0, color.replace("$", String(a)));
  k.addColorStop(0.25, color.replace("$", String(a * 0.7)));
  k.addColorStop(1, color.replace("$", "0"));
  g.fillStyle = k;
  g.fillRect(x, y, w, len);
}

function blob(g: G, r: () => number, x: number, y: number, s: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  const n = 7 + ((r() * 5) | 0);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU;
    const d = s * (0.45 + r() * 0.75);
    if (i) g.lineTo(x + Math.cos(t) * d * 1.25, y + Math.sin(t) * d);
    else g.moveTo(x + Math.cos(t) * d * 1.25, y + Math.sin(t) * d);
  }
  g.fill();
}

const RUST = "rgba(86,44,24,$)";
const RUST2 = "rgba(52,29,19,$)";
const GRIME = "rgba(16,15,13,$)";

export function makeLivery(l: Livery, scale: number, aniso: number) {
  const cv = document.createElement("canvas");
  cv.width = 2048 * scale;
  cv.height = 1024 * scale;
  const g = cv.getContext("2d")!;
  g.scale(scale, scale);
  const r = rng(l.seed);
  g.fillStyle = css(l.paint);
  g.fillRect(0, 0, 2048, 1024);

  const panel = (rect: readonly number[], kind: "side" | "door" | "front", px: number) => {
    const [x, y, w, h] = rect;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    // sun-bleached and shaded areas
    for (let i = 0; i < w / 90; i++) {
      const cx = x + r() * w;
      const cy = y + r() * h;
      const s = 90 + r() * 260;
      const k = g.createRadialGradient(cx, cy, 0, cx, cy, s);
      const c = r() > 0.45 ? "255,250,235" : "0,0,0";
      k.addColorStop(0, `rgba(${c},${0.05 + r() * 0.07})`);
      k.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = k;
      g.fillRect(cx - s, cy - s, s * 2, s * 2);
    }
    // repaired plates in slightly wrong paint
    for (let i = 0; i < (kind === "side" ? w / 520 : 1); i++) {
      g.fillStyle = css(l.paint, 0.75, 0.82 + r() * 0.42);
      const pw = 40 + r() * 130;
      const ph = 50 + r() * 140;
      g.fillRect(x + r() * (w - pw), y + h - ph - r() * h * 0.45, pw, ph);
    }
    g.fillStyle = l.ink;
    g.textBaseline = "alphabetic";
    if (kind === "side") {
      const big = w > 1500;
      if (l.name) {
        g.globalAlpha = 0.86;
        g.font = `800 expanded ${big ? 178 : 116}px ${FACE}`;
        g.textAlign = "left";
        g.fillText(l.name, x + (big ? 190 : 90), y + h * 0.62);
        g.fillRect(x + (big ? 190 : 90), y + h * 0.69, big ? 520 : 260, big ? 13 : 9);
      }
      g.globalAlpha = 0.84;
      g.textAlign = "right";
      g.font = `600 condensed ${big ? 60 : 44}px ${FACE}`;
      g.fillText(l.code, x + w - 60, y + 92);
      g.font = `600 condensed ${big ? 46 : 36}px ${FACE}`;
      g.fillText(l.size, x + w - 60, y + 92 + (big ? 56 : 44));
    } else if (kind === "door") {
      g.fillStyle = "rgba(0,0,0,.5)";
      g.fillRect(x + w / 2 - 2, y, 4, h);
      for (let i = 0; i < 2; i++) {
        for (let k = 0; k < 4; k++) {
          const bx = x + 26 + i * (w / 2);
          const by = y + 26 + (k * (h - 52)) / 4;
          g.fillStyle = "rgba(0,0,0,.16)";
          g.fillRect(bx, by, w / 2 - 52, 3);
          g.fillStyle = "rgba(255,255,255,.07)";
          g.fillRect(bx, by + (h - 52) / 4 - 8, w / 2 - 52, 3);
        }
      }
      g.fillStyle = l.ink;
      g.globalAlpha = 0.84;
      g.textAlign = "left";
      g.font = `600 condensed 30px ${FACE}`;
      g.fillText(l.code, x + w / 2 + 34, y + 64);
      g.fillText(l.size, x + w / 2 + 34, y + 96);
      g.font = `500 condensed 14px ${FACE}`;
      ["MAX GROSS   30,480 KG", "                     67,200 LB", "TARE            3,870 KG", "PAYLOAD   26,610 KG", "CU. CAP.        76.3 M3"].forEach(
        (t, i) => g.fillText(t, x + w / 2 + 34, y + 150 + i * 19),
      );
      g.fillStyle = "#b9a03a";
      g.fillRect(x + 40, y + h * 0.56, 34, 24);
      g.fillStyle = "#b7b9b4";
      g.fillRect(x + 84, y + h * 0.56, 46, 32);
    } else {
      g.globalAlpha = 0.84;
      g.textAlign = "right";
      g.font = `600 condensed 32px ${FACE}`;
      g.fillText(l.code, x + w - 40, y + 70);
    }
    g.globalAlpha = 1;
    // forklift scrapes
    for (let i = 0; i < w / 100; i++) {
      g.strokeStyle = r() > 0.4 ? `rgba(200,195,180,${0.05 + r() * 0.16})` : `rgba(20,16,12,${0.1 + r() * 0.2})`;
      g.lineWidth = 0.8 + r() * 2;
      g.beginPath();
      const sx = x + r() * w;
      const sy = y + h * (0.35 + r() * 0.62);
      g.moveTo(sx, sy);
      g.lineTo(sx + 14 + r() * 120, sy + (r() - 0.5) * 18);
      g.stroke();
    }
    // rain-washed dirt and rust runs
    for (let i = 0; i < w / 9; i++)
      streak(g, x + r() * w, y + r() * h * 0.3, 1.5 + r() * 9, h * (0.25 + r() * 0.75), GRIME, 0.03 + r() * 0.1);
    for (let i = 0; i < w / 26; i++) {
      const sx = x + r() * w;
      const sy = y + (r() > 0.45 ? 4 : r() * h * 0.7);
      const n = 2 + r() * 7;
      blob(g, r, sx, sy, n, RUST.replace("$", String(0.45 + r() * 0.4)));
      if (r() > 0.5) blob(g, r, sx, sy, n * 0.5, RUST2.replace("$", "0.8"));
      streak(g, sx - n * 0.4, sy, 1.5 + n * 0.7, 30 + r() * 150, RUST, 0.16 + r() * 0.24);
    }
    for (let i = 0; i < w / 13; i++) {
      const s = 2 + r() * r() * 17;
      blob(g, r, x + r() * w, y + h - r() * r() * 46, s, RUST.replace("$", String(0.35 + r() * 0.5)));
      if (r() > 0.6) blob(g, r, x + r() * w, y + h - r() * 20, s * 0.6, RUST2.replace("$", "0.75"));
    }
    const k = g.createLinearGradient(0, y + h, 0, y + h - px * 0.7);
    k.addColorStop(0, "rgba(20,17,13,.62)");
    k.addColorStop(1, "rgba(20,17,13,0)");
    g.fillStyle = k;
    g.fillRect(x, y, w, h);
    g.restore();
  };

  panel(SHEET.side40, "side", 168);
  panel(SHEET.side20, "side", 168);
  panel(SHEET.door, "door", 168);
  panel(SHEET.front, "front", 168);

  const swatch = (rect: readonly number[], color: string, n: number, spot: string) => {
    const [x, y, w, h] = rect;
    g.save();
    g.beginPath();
    g.rect(x - 8, y - 8, w + 16, h + 16);
    g.clip();
    g.fillStyle = color;
    g.fillRect(x - 8, y - 8, w + 16, h + 16);
    for (let i = 0; i < n; i++) blob(g, r, x + r() * w, y + r() * h, 1 + r() * 9, spot.replace("$", String(0.2 + r() * 0.5)));
    g.restore();
  };
  swatch(SHEET.paint, css(l.paint, 1, 0.8), 34, RUST);
  swatch(SHEET.rubber, "#0c0c0c", 4, GRIME);
  swatch(SHEET.steel, "#74777a", 26, RUST);
  swatch(SHEET.roof, css(l.paint, 1, 0.72), 90, RUST);
  swatch(SHEET.inner, "#6d6c65", 40, GRIME);
  swatch(SHEET.ply, "#4d3a28", 60, GRIME);
  g.strokeStyle = "rgba(0,0,0,.35)";
  for (let i = 0; i < 5; i++) g.strokeRect(SHEET.ply[0] + i * 94, SHEET.ply[1], 94, 116);

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/* ------------------------------------------------------------------ decals and sprites */

/** Bullet holes and scorch marks. */
export function makeMark(kind: "metal" | "concrete" | "scorch") {
  const n = 128;
  const px = new Uint8Array(n * n * 4);
  const f = fbm(n, 8, 4, kind === "metal" ? 5 : 6);
  const g = fbm(n, 24, 2, 9);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = x / n - 0.5;
      const dy = y / n - 0.5;
      const a = Math.atan2(dy, dx);
      const d = Math.hypot(dx, dy) * 2;
      let l = 0;
      let o = 0;
      if (kind === "metal") {
        const rim = 0.3 + (f[i] - 0.5) * 0.22 + Math.sin(a * 5) * 0.02;
        const hole = 1 - smooth(0.13, 0.17, d);
        const bare = 1 - smooth(rim, rim + 0.05, d);
        l = lerp(0.62 + g[i] * 0.25, 0.015, hole);
        o = Math.max(bare * 0.95, (1 - smooth(rim, 0.85, d)) * 0.42);
        if (bare < 0.5) l = 0.03;
      } else if (kind === "concrete") {
        const edge = 0.42 + (f[i] - 0.5) * 0.7;
        const chip = 1 - smooth(edge, edge + 0.07, d);
        const hole = 1 - smooth(0.12, 0.24, d);
        l = lerp(0.52 + (g[i] - 0.5) * 0.4, 0.05, hole);
        o = Math.max(chip * 0.9, (1 - smooth(edge, 0.98, d)) * 0.28);
      } else {
        l = 0.018 + g[i] * 0.02;
        o = clamp((1 - smooth(0.05, 0.95, d + (f[i] - 0.5) * 0.75)) * 1.05, 0, 0.92);
      }
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = byte(l);
      px[i * 4 + 3] = byte(o);
    }
  }
  return data(px, n, true, 4, false);
}

/**
 * Sprite sheet, 4 x 4 cells of 128 px.
 * 0-3 smoke, 4 spark, 5 glow, 6-7 fire, 8-9 muzzle star, 10 chip, 11 mist, 12 ring, 13 streak flare
 */
export function makeSprites() {
  const c = 128;
  const n = c * 4;
  const px = new Uint8Array(n * n * 4);
  const a = fbm(n, 12, 5, 91, 0.55);
  const b = fbm(n, 30, 4, 92, 0.55);
  const r = rng(77);
  const spikes = [0, 1].map(() =>
    Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * TAU + r() * 0.5, l: 0.45 + r() * 0.55, w: 0.07 + r() * 0.1 })),
  );
  const drops = Array.from({ length: 22 }, () => ({ x: (r() - 0.5) * 1.3, y: (r() - 0.5) * 1.3, s: 0.05 + r() * 0.13 }));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const cell = ((y / c) | 0) * 4 + ((x / c) | 0);
      const u = ((x % c) + 0.5) / (c / 2) - 1;
      const v = ((y % c) + 0.5) / (c / 2) - 1;
      const d = Math.hypot(u, v);
      const t = Math.atan2(v, u);
      let l = 1;
      let o = 0;
      const fall = 1 - smooth(0.25, 0.97, d);
      if (cell < 4) {
        const m = smooth(0.3, 0.72, a[i] * 0.7 + b[i] * 0.3 + (1 - d) * 0.28);
        o = fall * m;
        l = 0.62 + (a[i] - 0.5) * 0.9 - v * 0.14;
      } else if (cell === 4) o = Math.exp(-d * d * 9) * (1 - smooth(0.8, 1, d));
      else if (cell === 5) o = Math.pow(clamp(1 - d, 0, 1), 2.4);
      else if (cell < 8) {
        const m = smooth(0.32, 0.62, a[i] * 0.55 + b[i] * 0.45 + (1 - d) * 0.3);
        o = fall * m;
        l = clamp(0.35 + (1 - d) * 0.8 + (b[i] - 0.5) * 0.9, 0, 1);
      } else if (cell < 10) {
        let s = Math.exp(-d * d * 14) * 1.1;
        for (const k of spikes[cell - 8]) {
          const q = Math.abs(((t - k.a + Math.PI * 3) % TAU) - Math.PI);
          s = Math.max(s, (1 - smooth(0, k.w * (1.15 - d * 0.8), q)) * (1 - smooth(k.l * 0.35, k.l, d)));
        }
        o = clamp(s * (0.72 + b[i] * 0.6), 0, 1) * (1 - smooth(0.85, 1, d));
        l = clamp(1.25 - d * 0.7, 0, 1);
      } else if (cell === 10) {
        o = Math.max(Math.abs(u) * 0.9 + Math.abs(v) * 1.5, d) + (b[i] - 0.5) * 0.7 < 0.7 ? 1 : 0;
        l = 0.6 + b[i] * 0.5;
      } else if (cell === 11) {
        let s = fall * smooth(0.42, 0.75, a[i] + (1 - d) * 0.2) * 0.7;
        for (const k of drops) s = Math.max(s, 1 - smooth(k.s * 0.6, k.s, Math.hypot(u - k.x, v - k.y)));
        o = s * (1 - smooth(0.75, 0.98, d));
        l = 0.75 + (b[i] - 0.5) * 0.5;
      } else if (cell === 12) o = Math.exp(-(((d - 0.72) / 0.11) ** 2)) * (0.6 + a[i] * 0.6) * (1 - smooth(0.9, 1, d));
      else if (cell === 13) o = Math.exp(-v * v * 900) * Math.pow(clamp(1 - Math.abs(u), 0, 1), 2);
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = byte(l);
      px[i * 4 + 3] = byte(o);
    }
  }
  const tex = data(px, n, false, 1, false);
  return tex;
}

/** Spatter field for the damage overlay. Brighter values show up first. */
export function makeSpatter() {
  const n = 256;
  const px = new Uint8Array(n * n * 4);
  const a = fbm(n, 7, 5, 33, 0.6);
  const [w] = worley(n, 15, 34);
  const [w2] = worley(n, 34, 35);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const u = x / n - 0.5;
      const v = y / n - 0.5;
      const edge = clamp(Math.hypot(u * 1.02, v * 1.02) * 1.62, 0, 1.2);
      const s = edge * 0.78 + (a[i] - 0.5) * 0.75 + (0.42 - w[i]) * 0.34 + (0.4 - w2[i]) * 0.2;
      px[i * 4] = byte(s);
      px[i * 4 + 1] = byte(a[i]);
      px[i * 4 + 3] = 255;
    }
  }
  return data(px, n, false, 1, false);
}

export function makeFence(aniso: number) {
  const n = 128;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const a = Math.abs((((x + y) % 64) + 64) % 64 - 32);
      const b = Math.abs((((x - y) % 64) + 64) % 64 - 32);
      const d = Math.min(32 - a, 32 - b);
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 150;
      px[i * 4 + 3] = byte(1 - smooth(1.4, 3.4, d));
    }
  }
  return data(px, n, true, aniso);
}

/** Worn stencil lettering for walls. */
export function makeSign(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, face: string) => void,
  wear = 0.5,
  aniso = 4,
) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d")!;
  draw(g, FACE);
  if (wear > 0) {
    const im = g.getImageData(0, 0, w, h);
    const f = fbm(256, 14, 5, 61, 0.6);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = f[((y >> 1) % 256) * 256 + ((x >> 1) % 256)];
        im.data[(y * w + x) * 4 + 3] *= 1 - smooth(1 - wear, 1.12 - wear, k) * 0.9;
      }
    g.putImageData(im, 0, 0);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** World-space control map for the yard. R white paint, G yellow paint, B stains, A contact shade. */
export function makeYardMap(
  size: number,
  span: number,
  x0: number,
  z0: number,
  draw: {
    white: (g: CanvasRenderingContext2D, face: string) => void;
    yellow: (g: CanvasRenderingContext2D, face: string) => void;
    stain: (g: CanvasRenderingContext2D) => void;
    shade: (g: CanvasRenderingContext2D, soft: (metres: number) => void) => void;
  },
) {
  const px = new Uint8Array(size * size * 4);
  const layer = (channel: number, paint: (g: CanvasRenderingContext2D) => void) => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = size;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, size, size);
    const k = size / span;
    g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
    paint(g);
    const im = g.getImageData(0, 0, size, size).data;
    for (let i = 0; i < size * size; i++) px[i * 4 + channel] = im[i * 4];
  };
  layer(0, (g) => draw.white(g, FACE));
  layer(1, (g) => draw.yellow(g, FACE));
  layer(2, draw.stain);
  layer(3, (g) =>
    draw.shade(g, (m) => {
      // shadowBlur works everywhere canvas filters do not
      g.shadowColor = "#fff";
      g.shadowBlur = (m * size) / span;
      g.shadowOffsetX = size * 4;
    }),
  );
  const t = data(px, size, false, 4, false);
  return t;
}

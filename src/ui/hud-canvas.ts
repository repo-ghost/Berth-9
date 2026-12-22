import type { Game } from "../game/game";
import { clamp, DEG, TAU, wrapAngle } from "../game/math";
import type { World } from "../game/world";

const BONE = "235,232,223";
const FLARE = "239,77,54";
const PAINT = "228,168,47";

/** Sizes a canvas for the screen's pixel density and returns a context in CSS pixels. */
export function fit(c: HTMLCanvasElement) {
  const w = c.clientWidth;
  const h = c.clientHeight;
  const k = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) {
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
  }
  const g = c.getContext("2d")!;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

/* ------------------------------------------------------------------ minimap */

const PPM = 8;
const PAD = 6;

/** The yard from above, drawn once from the collision boxes so it can never disagree with the level. */
export function chart(world: World) {
  const { x0, x1, z0, z1 } = world.bounds;
  const c = document.createElement("canvas");
  c.width = (x1 - x0 + PAD * 2) * PPM;
  c.height = (z1 - z0 + PAD * 2) * PPM;
  const g = c.getContext("2d")!;
  g.scale(PPM, PPM);
  g.translate(-x0 + PAD, -z0 + PAD);
  g.fillStyle = "rgba(118,126,126,.3)";
  g.fillRect(x0, z0, x1 - x0, z1 - z0);
  const boxes = world.phys.boxes.filter((b) => !b.quiet && !b.open && b.y0 < 1.5).sort((a, b) => a.y1 - b.y1);
  for (const b of boxes) {
    g.save();
    g.translate(b.x, b.z);
    g.rotate(-Math.atan2(b.s, b.c));
    const tall = b.y1 > 1.9;
    g.fillStyle = tall ? "rgba(203,207,199,.86)" : "rgba(196,200,190,.42)";
    g.fillRect(-b.hx, -b.hz, b.hx * 2, b.hz * 2);
    if (tall) {
      g.strokeStyle = "rgba(20,24,25,.8)";
      g.lineWidth = 0.16;
      g.strokeRect(-b.hx, -b.hz, b.hx * 2, b.hz * 2);
    }
    g.restore();
  }
  return c;
}

export function minimap(canvas: HTMLCanvasElement, map: HTMLCanvasElement, game: Game) {
  const { g, w, h } = fit(canvas);
  const { player, world, squad } = game;
  const { x0, z0 } = world.bounds;
  const { x, z } = player.pos;
  // about 40 m across, looking further ahead than behind
  const k = w / 40;
  const cx = w / 2;
  const cy = h * 0.62;
  g.save();
  g.translate(cx, cy);
  g.rotate(player.yaw);
  g.scale(k, k);
  g.drawImage(map, x0 - PAD - x, z0 - PAD - z, map.width / PPM, map.height / PPM);
  g.restore();

  const s = Math.sin(player.yaw);
  const c = Math.cos(player.yaw);
  for (const e of squad.enemies) {
    // they only show up when they give themselves away by firing
    if (!e.alive || e.quiet > 2.4) continue;
    const dx = e.pos.x - x;
    const dz = e.pos.z - z;
    let px = cx + (dx * c - dz * s) * k;
    let py = cy + (dx * s + dz * c) * k;
    const out = px < 5 || px > w - 5 || py < 5 || py > h - 5;
    px = clamp(px, 5, w - 5);
    py = clamp(py, 5, h - 5);
    g.fillStyle = `rgba(${FLARE},${1 - e.quiet / 2.4})`;
    g.beginPath();
    g.arc(px, py, out ? 2.4 : 3.8, 0, TAU);
    g.fill();
  }

  g.fillStyle = `rgba(${BONE},.12)`;
  g.beginPath();
  g.moveTo(cx, cy);
  g.arc(cx, cy, w * 0.62, -Math.PI / 2 - 0.62, -Math.PI / 2 + 0.62);
  g.fill();
  g.fillStyle = `rgb(${PAINT})`;
  g.beginPath();
  g.moveTo(cx, cy - 7);
  g.lineTo(cx + 5, cy + 5);
  g.lineTo(cx, cy + 2.4);
  g.lineTo(cx - 5, cy + 5);
  g.fill();
}

/* ------------------------------------------------------------------ compass */

const POINTS: Record<number, string> = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };

export function compass(canvas: HTMLCanvasElement, game: Game) {
  const { g, w } = fit(canvas);
  const { player, squad } = game;
  const at = -player.yaw / DEG;
  const span = 150;
  const k = w / span;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const from = Math.ceil((at - span / 2) / 15) * 15;
  for (let d = from; d <= at + span / 2; d += 15) {
    const px = (d - at) * k + w / 2;
    const fade = clamp(1.25 - Math.abs(px / w - 0.5) * 2.5, 0, 1);
    const deg = ((d % 360) + 360) % 360;
    const name = POINTS[deg];
    g.fillStyle = `rgba(${BONE},${fade * (name ? 1 : 0.62)})`;
    g.fillRect(px - 0.75, name ? 0 : 2, 1.5, name ? 8 : 5);
    g.font = `${name ? 700 : 500} ${name ? 15 : 12}px 'Saira Variable', sans-serif`;
    g.shadowColor = "rgba(5,7,8,.9)";
    g.shadowBlur = 4;
    g.fillText(name ?? String(deg), px, 24);
    g.shadowBlur = 0;
  }
  for (const e of squad.enemies) {
    if (!e.alive || e.quiet > 1.8) continue;
    const a = wrapAngle(Math.atan2(-(e.pos.x - player.pos.x), -(e.pos.z - player.pos.z)) - player.yaw) / DEG;
    if (Math.abs(a) > span / 2) continue;
    g.fillStyle = `rgba(${FLARE},${1 - e.quiet / 1.8})`;
    g.beginPath();
    g.arc(w / 2 - a * k, 4, 3.4, 0, TAU);
    g.fill();
  }
  g.fillStyle = `rgb(${PAINT})`;
  g.beginPath();
  g.moveTo(w / 2, 30);
  g.lineTo(w / 2 + 5, 37);
  g.lineTo(w / 2 - 5, 37);
  g.fill();
}

/* ------------------------------------------------------------------ crosshair and everything around it */

export interface Marks {
  /** seconds left on the hit marker */
  hit: number;
  kill: boolean;
  head: boolean;
}

export function centre(canvas: HTMLCanvasElement, game: Game, m: Marks) {
  const { g, w, h } = fit(canvas);
  const { view: v, player } = game;
  const cx = w / 2;
  const cy = h / 2;
  g.lineCap = "butt";

  if (v.cross > 0.02) {
    const gap = clamp(v.gap, 4, 74);
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    };
    for (const [width, style] of [
      [4, `rgba(5,7,8,${0.45 * v.cross})`],
      [2, `rgba(${BONE},${0.95 * v.cross})`],
    ] as const) {
      g.lineWidth = width;
      g.strokeStyle = style;
      const o = width > 2 ? 1 : 0;
      line(cx - gap - 9 - o, cy, cx - gap + o, cy);
      line(cx + gap - o, cy, cx + gap + 9 + o, cy);
      line(cx, cy + gap - o, cx, cy + gap + 9 + o);
      line(cx, cy - gap - 9 - o, cx, cy - gap + o);
    }
    g.fillStyle = `rgba(${BONE},${0.95 * v.cross})`;
    g.fillRect(cx - 1, cy - 1, 2, 2);
  }

  if (m.hit > 0) {
    const k = clamp(m.hit / 0.24, 0, 1);
    const grow = m.kill ? 1.35 - k * 0.25 : 1.1 - k * 0.1;
    const color = m.kill ? FLARE : m.head ? PAINT : BONE;
    const r0 = 6 * grow;
    const r1 = (m.kill ? 15 : 12.5) * grow;
    for (const [width, style] of [
      [m.kill ? 5 : 4.4, `rgba(5,7,8,${0.5 * k})`],
      [m.kill ? 3 : 2.4, `rgba(${color},${k})`],
    ] as const) {
      g.lineWidth = width;
      g.strokeStyle = style;
      g.beginPath();
      for (const [sx, sy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        g.moveTo(cx + sx * r0, cy + sy * r0);
        g.lineTo(cx + sx * r1, cy + sy * r1);
      }
      g.stroke();
    }
  }

  // where the last rounds came from
  for (const a of v.arcs) {
    const t = -wrapAngle(Math.atan2(-(a.x - player.pos.x), -(a.z - player.pos.z)) - player.yaw) - Math.PI / 2;
    const k = clamp(a.life * 1.6, 0, 1);
    const r = Math.min(w, h) * 0.36;
    g.lineWidth = 9;
    g.strokeStyle = `rgba(5,7,8,${0.3 * k})`;
    g.beginPath();
    g.arc(cx, cy, r, t - 0.31, t + 0.31);
    g.stroke();
    g.lineWidth = 6;
    g.strokeStyle = `rgba(${FLARE},${0.92 * k})`;
    g.beginPath();
    g.arc(cx, cy, r, t - 0.3, t + 0.3);
    g.stroke();
  }

  // live grenades close by
  for (const q of v.threats) {
    const t = -wrapAngle(Math.atan2(-(q.x - player.pos.x), -(q.z - player.pos.z)) - player.yaw) - Math.PI / 2;
    const r = Math.min(w, h) * 0.25;
    const px = cx + Math.cos(t) * r;
    const py = cy + Math.sin(t) * r;
    const near = clamp(1.3 - q.d / 9, 0.35, 1);
    g.fillStyle = `rgba(5,7,8,${0.6 * near})`;
    g.beginPath();
    g.arc(px, py, 16, 0, TAU);
    g.fill();
    g.fillStyle = `rgba(${FLARE},${near})`;
    g.beginPath();
    g.arc(px, py + 2.5, 6, 0, TAU);
    g.fill();
    g.fillRect(px - 2.5, py - 8, 5, 6);
    g.fillRect(px + 1, py - 8, 7, 2.4);
    g.save();
    g.translate(px, py);
    g.rotate(t);
    g.beginPath();
    g.moveTo(25, 0);
    g.lineTo(18.5, -5);
    g.lineTo(18.5, 5);
    g.fill();
    g.restore();
  }
}

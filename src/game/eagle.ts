
/**
 * The Desert Eagle — a modular sidearm carried by every enemy and pickup-able
 * by the player. This module owns the full configuration: the balanced base
 * stats, the attachment slots (optic / barrel / magazine / grip), the stat
 * modifiers each attachment applies, and the procedural gun model so every
 * loadout reads differently in hand and on the ground.
 *
 * Attachments are picked from fixed tables, so a loadout is just four ids —
 * one per slot — and `buildEagle` turns that into a Weapon with its stats
 * and geometry. Enemy loadouts are generated per spawn (see `loadoutFor`), so
 * no two enemies ever carry the same gun.
 */

export type EagleSlot = "optic" | "barrel" | "mag" | "grip";
export type EagleId = "none" | "dot" | "micro" | "holo" | "long" | "scope" | "threaded" | "muzzle" | "suppressor" | "s" | "l" | "heavy" | "extended" | "tactical" | "serrated" | "palm" | "rubber";

export interface EagleLoadout {
  optic: EagleId;
  barrel: EagleId;
  mag: EagleId;
  grip: EagleId;
}

/**
 * Multipliers on the base stats. `damage` is a flat add instead. `size` adds
 * chamber capacity, `rate` scales the fire interval, `hip`/`aimed` scale
 * spread, `kick` scales recoil, `raise` scales aim time, and `fov` shifts
 * the aim zoom (smaller = tighter zoom).
 */
export interface EagleMods {
  damage?: number;
  size?: number;
  rate?: number;
  hip?: number;
  aimed?: number;
  kick?: number;
  raise?: number;
  fov?: number;
}

/** Base stats in game.ts `Spec` units: spreads and kick in degrees, fov in degrees. */
export const EAGLE_BASE = {
  name: "Desert Eagle",
  auto: false,
  size: 7,
  reserve: 0,
  cap: 42,
  rate: 0.36,
  damage: 30,
  hip: 3.8,
  aimed: 0.25,
  raise: 0.28,
  fov: 45,
  kick: [0.95, 0.3] as [number, number],
  clips: ["eagle", "eagleEmpty"] as ["eagle", "eagleEmpty"],
  sound: "eagle" as "eagle",
};

export interface EagleAttachment {
  id: EagleId;
  name: string;
  mods: EagleMods;
  /** Whether this piece is visible in the model. */
  model: boolean;
}

export const EAGLE_SLOTS: Record<EagleSlot, { label: string; options: EagleAttachment[] }> = {
  optic: {
    label: "Optic",
    options: [
      { id: "none", name: "Iron sights", mods: { aimed: 1.35 }, model: false },
      { id: "dot", name: "Red dot", mods: { aimed: 0.8, hip: 1.1, raise: 0.9, fov: 48 }, model: true },
      { id: "micro", name: "Micro reflex", mods: { aimed: 0.7, hip: 1.15, raise: 0.85, fov: 49 }, model: true },
      { id: "holo", name: "Holographic sight", mods: { aimed: 0.72, hip: 1.08, raise: 0.95, fov: 48 }, model: true },
      { id: "long", name: "2x tubular scope", mods: { aimed: 0.45, hip: 1.25, raise: 1.15, fov: 38, kick: 1.1 }, model: true },
      { id: "scope", name: "3x optic scope", mods: { aimed: 0.34, hip: 1.35, raise: 1.22, fov: 34, kick: 1.16 }, model: true },
    ],
  },
  barrel: {
    label: "Barrel",
    options: [
      { id: "s", name: "Standard barrel", mods: {}, model: false },
      { id: "long", name: "Long barrel", mods: { aimed: 0.85, hip: 0.95, kick: 1.1 }, model: true },
      { id: "threaded", name: "Threaded barrel", mods: { hip: 0.9, kick: 1.05 }, model: true },
      { id: "muzzle", name: "Muzzle brake", mods: { kick: 0.72, hip: 1.05 }, model: true },
      { id: "suppressor", name: "Suppressor", mods: { kick: 0.94, hip: 0.94, raise: 1.08 }, model: true },
    ],
  },
  mag: {
    label: "Magazine",
    options: [
      { id: "s", name: "7-round magazine", mods: {}, model: false },
      { id: "l", name: "9-round magazine", mods: { size: 2 }, model: true },
      { id: "heavy", name: "Heavy 12-round", mods: { size: 5, kick: 1.12, rate: 1.08 }, model: true },
      { id: "extended", name: "Extended 15-round", mods: { size: 8, kick: 1.18, rate: 1.1 }, model: true },
    ],
  },
  grip: {
    label: "Grip",
    options: [
      { id: "tactical", name: "Tactical grip", mods: { hip: 0.85, kick: 0.94 }, model: false },
      { id: "serrated", name: "Serrated grip", mods: { hip: 0.8, kick: 0.92, raise: 0.95 }, model: true },
      { id: "palm", name: "Palm swell grip", mods: { hip: 0.9, kick: 0.85, raise: 0.92 }, model: true },
      { id: "rubber", name: "Rubber grip", mods: { hip: 0.85, kick: 0.9 }, model: true },
    ],
  },
};

const LOADOUT_SLOTS: [EagleSlot, keyof EagleLoadout][] = [["optic", "optic"], ["barrel", "barrel"], ["mag", "mag"], ["grip", "grip"]];
const attachment = (slot: EagleSlot, id: EagleId) => EAGLE_SLOTS[slot].options.find((a) => a.id === id);

/** Applies the selected modifier from each specific slot (ids can overlap between slots). */
export function eagleSpec(loadout: EagleLoadout): typeof EAGLE_BASE {
  const spec: typeof EAGLE_BASE = { ...EAGLE_BASE, kick: [...EAGLE_BASE.kick] as [number, number] };
  for (const [slot, key] of LOADOUT_SLOTS) {
    const m = attachment(slot, loadout[key])?.mods ?? {};
    if (m.damage !== undefined) spec.damage += m.damage;
    if (m.size !== undefined) spec.size += m.size;
    if (m.rate !== undefined) spec.rate *= m.rate;
    if (m.hip !== undefined) spec.hip *= m.hip;
    if (m.aimed !== undefined) spec.aimed *= m.aimed;
    if (m.kick !== undefined) spec.kick = [spec.kick[0] * m.kick, spec.kick[1] * m.kick];
    if (m.raise !== undefined) spec.raise *= m.raise;
    if (m.fov !== undefined) spec.fov = Math.min(62, spec.fov + (m.fov - EAGLE_BASE.fov));
  }
  return spec;
}

export const BASE_EAGLE: EagleLoadout = { optic: "none", barrel: "s", mag: "s", grip: "tactical" };

/**
 * Builds a loadout that differs from the previous one — at least one slot
 * changes, so consecutive enemies never share a gun. Pass the previous
 * loadout (or null on the first spawn) to guarantee distinction.
 */
export function loadoutFor(prev: EagleLoadout | null): EagleLoadout {
  const slots: EagleSlot[] = ["optic", "barrel", "mag", "grip"];
  const next: EagleLoadout = { ...(prev ?? BASE_EAGLE) };
  let changed = false;
  for (const s of slots) {
    if (Math.random() < 0.55) {
      const pool = EAGLE_SLOTS[s].options;
      next[s] = pool[Math.floor(Math.random() * pool.length)].id;
      if (next[s] !== (prev ?? BASE_EAGLE)[s]) changed = true;
    }
  }
  if (!changed) {
    const s = slots[Math.floor(Math.random() * slots.length)];
    const pool = EAGLE_SLOTS[s].options;
    const cur = pool.findIndex((o) => o.id === next[s]);
    next[s] = pool[(cur + 1) % pool.length].id;
  }
  return next;
}

/** Human-readable description, e.g. "Desert Eagle · Red dot · Muzzle brake". */
export function loadoutLabel(loadout: EagleLoadout): string {
  const defaults = new Set(["Iron sights", "Standard barrel", "7-round magazine", "Tactical grip"]);
  const parts = LOADOUT_SLOTS.map(([slot, key]) => attachment(slot, loadout[key])?.name).filter((name): name is string => !!name && !defaults.has(name));
  return parts.length ? `Desert Eagle · ${parts.join(" · ")}` : "Desert Eagle";
}


/** Procedural Desert Eagle model (chrome slide, tan frame, per-attachment geometry), in gun.ts. */
export { buildEagle } from "./gun";

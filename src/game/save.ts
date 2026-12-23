import { DEFAULT_BINDS } from "./input";
import type { Quality } from "./world";
import { EMPTY_BUILDS, type GunBuilds } from "./gunsmith";

export interface Settings {
  quality: "auto" | Quality;
  /** 1 is the default turn speed */
  sensitivity: number;
  volume: number;
  music: number;
  invert: boolean;
  /** right mouse click toggles aim instead of holding it (off = hold) */
  adsToggle: boolean;
  /** vertical field of view at the hip, degrees */
  fov: number;
  colorblind: "off" | "deuteranopia" | "protanopia" | "tritanopia";
  /** logical action -> KeyboardEvent.code (see DEFAULT_BINDS in input.ts) */
  keys: Record<string, string>;
  /** Independently saved attachment build for each player weapon. */
  gunsmith: GunBuilds;
}

export interface Saved {
  best: number;
  /** furthest level reached */
  reached: number;
  settings: Settings;
}

const KEY = "berth9";
const FRESH: Saved = {
  best: 0,
  reached: 1,
  settings: { quality: "auto", sensitivity: 1, volume: 0.8, music: 0.5, invert: false, adsToggle: false, fov: 62, colorblind: "off", keys: { ...DEFAULT_BINDS }, gunsmith: { k4: { ...EMPTY_BUILDS.k4 }, p2: { ...EMPTY_BUILDS.p2 }, eagle: { ...EMPTY_BUILDS.eagle } } },
};

/** Reads progress. Falls back quietly when storage is blocked, as it is in some frames. */
export function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      ...FRESH,
      ...raw,
      settings: {
        ...FRESH.settings,
        ...raw.settings,
        keys: { ...FRESH.settings.keys, ...(raw.settings?.keys ?? {}) },
        gunsmith: {
          k4: { ...FRESH.settings.gunsmith.k4, ...(raw.settings?.gunsmith?.k4 ?? {}) },
          p2: { ...FRESH.settings.gunsmith.p2, ...(raw.settings?.gunsmith?.p2 ?? {}) },
          eagle: { ...FRESH.settings.gunsmith.eagle, ...(raw.settings?.gunsmith?.eagle ?? {}) },
        },
      },
    };
  } catch {
    return { ...FRESH, settings: { ...FRESH.settings, keys: { ...FRESH.settings.keys } } };
  }
}

export function store(patch: Partial<Saved>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), ...patch }));
  } catch {
    // private windows and sandboxed frames: the run still works, it just is not remembered
  }
}

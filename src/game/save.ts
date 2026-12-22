import type { Quality } from "./world";

export interface Settings {
  quality: "auto" | Quality;
  /** 1 is the default turn speed */
  sensitivity: number;
  volume: number;
  music: number;
  invert: boolean;
  /** right mouse click toggles aim instead of holding it (off = hold) */
  adsToggle: boolean;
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
  settings: { quality: "auto", sensitivity: 1, volume: 0.8, music: 0.5, invert: false, adsToggle: false },
};

/** Reads progress. Falls back quietly when storage is blocked, as it is in some frames. */
export function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return { ...FRESH, ...raw, settings: { ...FRESH.settings, ...raw.settings } };
  } catch {
    return { ...FRESH, settings: { ...FRESH.settings } };
  }
}

export function store(patch: Partial<Saved>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), ...patch }));
  } catch {
    // private windows and sandboxed frames: the run still works, it just is not remembered
  }
}

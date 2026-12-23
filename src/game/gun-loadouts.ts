export interface GunMods {
  size?: number;
  hip?: number;
  aimed?: number;
  raise?: number;
  rate?: number;
  damage?: number;
  kick?: number;
  fov?: number;
  range?: number;
  reload?: number;
  reserve?: number;
}

export type CarbineLoadout = {
  optic: "holo" | "scope" | "irons" | "dot";
  barrel: "standard" | "compensator" | "suppressor";
  mag: "standard" | "extended";
  underbarrel: "laser" | "vertical" | "none";
};

export type PistolLoadout = {
  optic: "irons" | "dot" | "micro";
  barrel: "standard" | "threaded" | "suppressor";
  mag: "standard" | "extended";
  grip: "standard" | "rubber" | "palm";
};

export const BASE_CARBINE: CarbineLoadout = { optic: "holo", barrel: "compensator", mag: "standard", underbarrel: "laser" };
export const BASE_PISTOL: PistolLoadout = { optic: "irons", barrel: "standard", mag: "standard", grip: "standard" };

const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];
export function carbineLoadoutFor(): CarbineLoadout {
  return {
    optic: pick(["holo", "scope", "irons"]),
    barrel: pick(["standard", "compensator", "suppressor"]),
    mag: pick(["standard", "extended"]),
    underbarrel: pick(["laser", "vertical"]),
  };
}
export function pistolLoadoutFor(): PistolLoadout {
  return {
    optic: pick(["irons", "dot", "micro"]),
    barrel: pick(["standard", "threaded", "suppressor"]),
    mag: pick(["standard", "extended"]),
    grip: pick(["standard", "rubber", "palm"]),
  };
}

export function carbineMods(loadout: CarbineLoadout): GunMods {
  const mods: GunMods = {};
  const merge = (m: GunMods) => {
    for (const k of Object.keys(m) as (keyof GunMods)[]) mods[k] = k === "size" || k === "damage" ? (mods[k] ?? 0) + m[k]! : (mods[k] ?? 1) * m[k]!;
  };
  merge(loadout.optic === "scope" ? { aimed: 0.72, hip: 1.18, raise: 1.14, fov: -7 } : loadout.optic === "irons" ? { aimed: 1.08, raise: 0.93 } : loadout.optic === "dot" ? { aimed: 0.96 } : {});
  merge(loadout.barrel === "compensator" ? { kick: 0.78, hip: 1.04 } : loadout.barrel === "suppressor" ? { kick: 0.9, hip: 0.98 } : {});
  merge(loadout.mag === "extended" ? { size: 10 } : {});
  merge(loadout.underbarrel === "vertical" ? { kick: 0.86, hip: 0.96 } : loadout.underbarrel === "laser" ? { hip: 0.94 } : {});
  return mods;
}

export function pistolMods(loadout: PistolLoadout): GunMods {
  const mods: GunMods = {};
  const merge = (m: GunMods) => {
    for (const k of Object.keys(m) as (keyof GunMods)[]) mods[k] = k === "size" || k === "damage" ? (mods[k] ?? 0) + m[k]! : (mods[k] ?? 1) * m[k]!;
  };
  merge(loadout.optic === "dot" ? { aimed: 0.82, raise: 0.94 } : loadout.optic === "micro" ? { aimed: 0.7, raise: 0.88, fov: -3 } : { aimed: 1.1 });
  merge(loadout.barrel === "threaded" ? { kick: 1.04, aimed: 0.92 } : loadout.barrel === "suppressor" ? { kick: 0.94, hip: 0.96, raise: 1.08 } : {});
  merge(loadout.mag === "extended" ? { size: 5 } : {});
  merge(loadout.grip === "rubber" ? { kick: 0.88, hip: 0.91 } : loadout.grip === "palm" ? { kick: 0.82, raise: 0.94 } : {});
  return mods;
}

export function carbineLabel(loadout: CarbineLoadout) {
  const parts = [
    loadout.optic === "holo" ? "Holographic sight" : loadout.optic === "scope" ? "3x scope" : loadout.optic === "dot" ? "Mini reflex" : "Iron sights",
    loadout.barrel === "compensator" ? "Compensator" : loadout.barrel === "suppressor" ? "Suppressor" : "Standard barrel",
    loadout.mag === "extended" ? "Extended magazine" : "Standard magazine",
    loadout.underbarrel === "vertical" ? "Vertical grip" : "Laser module",
  ].filter((x) => !["Standard barrel", "Standard magazine"].includes(x));
  return parts.length ? `Kessary K4 · ${parts.join(" · ")}` : "Kessary K4";
}

export function pistolLabel(loadout: PistolLoadout) {
  const parts = [
    loadout.optic === "dot" ? "Red dot" : loadout.optic === "micro" ? "Micro reflex" : "Iron sights",
    loadout.barrel === "threaded" ? "Threaded barrel" : loadout.barrel === "suppressor" ? "Suppressor" : "Standard barrel",
    loadout.mag === "extended" ? "Extended magazine" : "Standard magazine",
    loadout.grip === "rubber" ? "Rubber grip" : loadout.grip === "palm" ? "Palm swell grip" : "Standard grip",
  ].filter((x) => !["Iron sights", "Standard barrel", "Standard magazine", "Standard grip"].includes(x));
  return parts.length ? `Kessary P2 · ${parts.join(" · ")}` : "Kessary P2";
}

import { BASE_EAGLE, type EagleLoadout } from "./eagle";
import type { GunExtras } from "./gun";
import { type CarbineLoadout, type GunMods, type PistolLoadout } from "./gun-loadouts";

export type WeaponId = "k4" | "p2" | "eagle";
export type AttachCategory = "optic" | "muzzle" | "barrel" | "underbarrel" | "ammunition" | "rearGrip" | "stock" | "laser" | "perk" | "trigger";
export interface GunBuild { [category: string]: string }
export type GunBuilds = Record<WeaponId, GunBuild>;
export interface GunStats { damage: number; range: number; accuracy: number; recoil: number; mobility: number; handling: number }
export interface StatMods { damage?: number; range?: number; accuracy?: number; recoil?: number; mobility?: number; handling?: number; mag?: number; rate?: number; kick?: number; hip?: number; aimed?: number; raise?: number; fov?: number; reload?: number; reserve?: number }
export interface Attachment { id: string; name: string; category: AttachCategory; mods: StatMods; visual?: string; }

export const EMPTY_BUILDS: GunBuilds = { k4: {}, p2: {}, eagle: {} };

// Each weapon owns its catalog: category IDs and attachment variants never bleed across guns.
export const GUNSMITH: Record<WeaponId, Attachment[]> = {
  k4: [
    { id:"mini-reflex", name:"Mini Reflex", category:"optic", mods:{accuracy:5,handling:2,aimed:-0.03}, visual:"dot" },
    { id:"holo-k4", name:"Holographic Sight", category:"optic", mods:{accuracy:7,handling:-2,raise:0.02}, visual:"holo" },
    { id:"scout-325", name:"Scout Optic 3.25x", category:"optic", mods:{accuracy:13,range:8,mobility:-5,handling:-5,fov:-7}, visual:"scope" },
    { id:"variable-zoom", name:"Variable Zoom Scope", category:"optic", mods:{accuracy:17,range:14,mobility:-9,handling:-8,fov:-11}, visual:"scope" },
    { id:"thermal", name:"Thermal Scope", category:"optic", mods:{accuracy:12,range:10,mobility:-8,handling:-7,fov:-8}, visual:"scope" },
    { id:"flash-guard-k4", name:"Flash Guard", category:"muzzle", mods:{range:2,handling:-1}, visual:"flash" },
    { id:"comp-k4", name:"Compensator", category:"muzzle", mods:{recoil:8,accuracy:2,handling:-2}, visual:"compensator" },
    { id:"brake-k4", name:"Muzzle Brake", category:"muzzle", mods:{recoil:6,accuracy:1,handling:-1}, visual:"brake" },
    { id:"mono-k4", name:"Monolithic Suppressor", category:"muzzle", mods:{range:8,recoil:2,mobility:-5,handling:-4}, visual:"suppressor" },
    { id:"tac-suppressor-k4", name:"Tactical Suppressor", category:"muzzle", mods:{range:4,mobility:-2,handling:-2}, visual:"suppressor" },
    { id:"short103", name:'10.3" Short', category:"barrel", mods:{mobility:7,handling:7,range:-12,accuracy:-4}, visual:"short-barrel" },
    { id:"commando115", name:'11.5" Commando', category:"barrel", mods:{mobility:4,handling:4,range:-6}, visual:"short-barrel" },
    { id:"corvus16", name:'Corvus Marksman 16"', category:"barrel", mods:{range:9,accuracy:5,recoil:3,mobility:-4,handling:-3}, visual:"long-barrel" },
    { id:"grenadier20", name:'M16 Grenadier 20"', category:"barrel", mods:{range:15,accuracy:8,recoil:5,mobility:-8,handling:-6}, visual:"long-barrel" },
    { id:"commando-grip", name:"Commando Foregrip", category:"underbarrel", mods:{recoil:8,accuracy:3,mobility:-2}, visual:"foregrip" },
    { id:"ranger-grip", name:"Ranger Foregrip", category:"underbarrel", mods:{recoil:10,accuracy:5,mobility:-5,handling:-2}, visual:"foregrip" },
    { id:"merc-grip", name:"Merc Foregrip", category:"underbarrel", mods:{accuracy:7,recoil:6,mobility:-3}, visual:"foregrip" },
    { id:"vertical-grip", name:"Vertical Grip", category:"underbarrel", mods:{recoil:7,mobility:-2}, visual:"foregrip" },
    { id:"bipod-k4", name:"Bipod", category:"underbarrel", mods:{accuracy:10,recoil:8,mobility:-7,handling:-4}, visual:"bipod" },
    { id:"mag50-k4", name:"50 Rd Mag", category:"ammunition", mods:{mag:20,mobility:-2,handling:-1}, visual:"extended-mag" },
    { id:"mag60-k4", name:"60 Rd Mag", category:"ammunition", mods:{mag:30,mobility:-4,handling:-3}, visual:"extended-mag" },
    { id:"stippled-k4", name:"Stippled Grip Tape", category:"rearGrip", mods:{mobility:4,handling:6,recoil:-3}, visual:"grip" },
    { id:"rubber-k4", name:"Rubberized Grip Tape", category:"rearGrip", mods:{recoil:7,accuracy:2,mobility:-2}, visual:"grip" },
    { id:"granulated-k4", name:"Granulated Grip Tape", category:"rearGrip", mods:{accuracy:6,recoil:3,handling:-2}, visual:"grip" },
    { id:"no-stock", name:"No Stock", category:"stock", mods:{mobility:9,handling:8,accuracy:-7,recoil:-5}, visual:"no-stock" },
    { id:"strike-stock", name:"FTAC Strike Stock", category:"stock", mods:{accuracy:7,recoil:4,mobility:-5,handling:-3}, visual:"stock" },
    { id:"skeleton-stock", name:"Skeleton Stock", category:"stock", mods:{mobility:5,handling:5,accuracy:-3}, visual:"stock" },
    { id:"tac-laser-k4", name:"Tac Laser", category:"laser", mods:{accuracy:6,handling:5,mobility:-1}, visual:"laser" },
    { id:"5mw-k4", name:"5mW Laser", category:"laser", mods:{accuracy:4,mobility:3,handling:2}, visual:"laser" },
    { id:"sleight-k4", name:"Sleight of Hand", category:"perk", mods:{handling:10,reload:0.75} },
    { id:"loaded-k4", name:"Fully Loaded", category:"perk", mods:{reserve:120} },
    { id:"fmj-k4", name:"FMJ", category:"perk", mods:{damage:3,handling:-1} },
  ],
  p2: [
    { id:"flash-guard-p2", name:"Flash Guard", category:"muzzle", mods:{range:2}, visual:"flash" },
    { id:"brake-p2", name:"Muzzle Brake", category:"muzzle", mods:{recoil:6,accuracy:2}, visual:"brake" },
    { id:"comp-p2", name:"Compensator", category:"muzzle", mods:{recoil:8,accuracy:2,handling:-1}, visual:"compensator" },
    { id:"mono-p2", name:"Monolithic Suppressor", category:"muzzle", mods:{range:7,recoil:2,mobility:-4,handling:-3}, visual:"suppressor" },
    { id:"light-suppressor-p2", name:"Lightweight Suppressor", category:"muzzle", mods:{mobility:2,range:-2}, visual:"suppressor" },
    { id:"tac-suppressor-p2", name:"Tactical Suppressor", category:"muzzle", mods:{range:4,mobility:-2,handling:-2}, visual:"suppressor" },
    { id:"featherweight-p2", name:"Singuard Featherweight", category:"barrel", mods:{mobility:5,handling:4,range:-4}, visual:"short-barrel" },
    { id:"extended-p2", name:"Extended Barrel", category:"barrel", mods:{range:8,accuracy:4,mobility:-3}, visual:"long-barrel" },
    { id:"vanguard-p2", name:"Vanguard Elite", category:"barrel", mods:{range:11,accuracy:6,recoil:2,mobility:-5,handling:-3}, visual:"long-barrel" },
    { id:"tac-laser-p2", name:"Tac Laser", category:"laser", mods:{accuracy:5,handling:5,mobility:-1}, visual:"laser" },
    { id:"5mw-p2", name:"5mW Laser", category:"laser", mods:{accuracy:3,mobility:3,handling:2}, visual:"laser" },
    { id:"stippled-p2", name:"Stippled Grip Tape", category:"rearGrip", mods:{mobility:4,handling:6,recoil:-2}, visual:"grip" },
    { id:"rubber-p2", name:"Rubberized Grip Tape", category:"rearGrip", mods:{recoil:6,accuracy:2,mobility:-2}, visual:"grip" },
    { id:"mag15-p2", name:"15 Rd Mag", category:"ammunition", mods:{mag:5,mobility:-1}, visual:"extended-mag" },
    { id:"mag30-p2", name:"30 Rd Mag", category:"ammunition", mods:{mag:15,mobility:-5,handling:-3}, visual:"extended-mag" },
    { id:"light-trigger-p2", name:"Lightweight Trigger", category:"trigger", mods:{rate:0.86,recoil:-2,accuracy:-2} },
    { id:"mini-reflex-p2", name:"Mini Reflex", category:"optic", mods:{accuracy:5,handling:2,aimed:-0.02}, visual:"dot" },
  ],
  eagle: [
    { id:"comp-eagle", name:"Compensator", category:"muzzle", mods:{recoil:9,accuracy:2,handling:-1}, visual:"compensator" },
    { id:"brake-eagle", name:"Muzzle Brake", category:"muzzle", mods:{recoil:7,accuracy:1}, visual:"brake" },
    { id:"flash-eagle", name:"Flash Guard", category:"muzzle", mods:{range:2,handling:-1}, visual:"flash" },
    { id:"mono-eagle", name:"Monolithic Suppressor", category:"muzzle", mods:{range:8,recoil:2,mobility:-5,handling:-4}, visual:"suppressor" },
    { id:"light-suppressor-eagle", name:"Lightweight Suppressor", category:"muzzle", mods:{mobility:2,range:-2}, visual:"suppressor" },
    { id:"tac-suppressor-eagle", name:"Tactical Suppressor", category:"muzzle", mods:{range:4,mobility:-2,handling:-2}, visual:"suppressor" },
    { id:"oil-can-eagle", name:"Oil Can Suppressor", category:"muzzle", mods:{range:3,mobility:-7,handling:-5}, visual:"suppressor" },
    { id:"extended-eagle", name:'FORGE TAC Extended', category:"barrel", mods:{range:8,accuracy:3,mobility:-3}, visual:"long-barrel" },
    { id:"enforcer-eagle", name:'FORGE TAC Enforcer', category:"barrel", mods:{range:10,accuracy:5,recoil:2,mobility:-5,handling:-3}, visual:"long-barrel" },
    { id:"hand-cannon", name:"Long Ported Barrel", category:"barrel", mods:{range:13,accuracy:5,recoil:3,mobility:-7,handling:-4}, visual:"long-barrel" },
    { id:"1mw-eagle", name:"1mW Laser", category:"laser", mods:{accuracy:3,handling:2}, visual:"laser" },
    { id:"5mw-eagle", name:"5mW Laser", category:"laser", mods:{accuracy:3,mobility:3,handling:2}, visual:"laser" },
    { id:"tac-laser-eagle", name:"Tac Laser", category:"laser", mods:{accuracy:5,handling:4,mobility:-1}, visual:"laser" },
    { id:"granulated-eagle", name:"Granulated Grip Tape", category:"rearGrip", mods:{accuracy:5,recoil:2,handling:-2}, visual:"grip" },
    { id:"stippled-eagle", name:"Stippled Grip Tape", category:"rearGrip", mods:{mobility:4,handling:5,recoil:-2}, visual:"grip" },
    { id:"rubber-eagle", name:"Rubberized Grip Tape", category:"rearGrip", mods:{recoil:7,accuracy:2,mobility:-2}, visual:"grip" },
    { id:"mag10-eagle", name:"10-Round Magazine", category:"ammunition", mods:{mag:3,mobility:-1}, visual:"extended-mag" },
    { id:"mag13-eagle", name:"13-Round Magazine", category:"ammunition", mods:{mag:6,mobility:-3,handling:-2}, visual:"extended-mag" },
    { id:"light-trigger-eagle", name:"Lightweight Trigger", category:"trigger", mods:{rate:0.88,recoil:-2,accuracy:-2} },
    { id:"match-trigger-eagle", name:"Match Grade Trigger", category:"trigger", mods:{rate:0.82,accuracy:3,handling:2} },
    { id:"heavy-trigger-eagle", name:"Heavy Duty Trigger", category:"trigger", mods:{rate:1.08,accuracy:2,recoil:2} },
    { id:"apx5-eagle", name:"APX5 Holographic Sight", category:"optic", mods:{accuracy:5,handling:-2}, visual:"holo" },
    { id:"aim-op-eagle", name:"Aim-Op Reflex Sight", category:"optic", mods:{accuracy:5,handling:-1}, visual:"holo" },
    { id:"corp-holo-eagle", name:"Corp Combat Holo Sight", category:"optic", mods:{accuracy:7,handling:-2}, visual:"holo" },
    { id:"cronen-c480-eagle", name:"Cronen C480 Pro Optic", category:"optic", mods:{accuracy:12,range:8,mobility:-6,handling:-6,fov:-7}, visual:"scope" },
    { id:"cronen-lp945-eagle", name:"Cronen LP945 Mini Reflex", category:"optic", mods:{accuracy:4,handling:2}, visual:"dot" },
    { id:"gi-mini-eagle", name:"G.I. Mini Reflex", category:"optic", mods:{accuracy:5,handling:2}, visual:"dot" },
    { id:"monocle-eagle", name:"Monocle Reflex Sight", category:"optic", mods:{accuracy:5,handling:1}, visual:"dot" },
    { id:"operator-eagle", name:"Operator Reflex Sight", category:"optic", mods:{accuracy:6,handling:-1}, visual:"dot" },
    { id:"scout-combat-eagle", name:"Scout Combat Optic", category:"optic", mods:{accuracy:10,range:6,mobility:-5,handling:-4,fov:-5}, visual:"scope" },
    { id:"solozero-mini-eagle", name:"Solozero Optics Mini Reflex", category:"optic", mods:{accuracy:5,handling:2}, visual:"dot" },
    { id:"vlk25-eagle", name:"VLK 2.5x Optic", category:"optic", mods:{accuracy:11,range:7,mobility:-5,handling:-5,fov:-6}, visual:"scope" },
    { id:"viper-eagle", name:"Viper Reflex Sight", category:"optic", mods:{accuracy:6,handling:-1}, visual:"holo" },
    { id:"flip-iron-eagle", name:"Flip-Up Iron Sights", category:"optic", mods:{accuracy:2,handling:3}, visual:"irons" },
  ],
};

export const CATEGORIES: Record<WeaponId, AttachCategory[]> = {
  k4:["optic","muzzle","barrel","underbarrel","ammunition","rearGrip","stock","laser","perk"],
  p2:["muzzle","barrel","laser","rearGrip","ammunition","trigger","optic"],
  eagle:["muzzle","barrel","laser","rearGrip","ammunition","trigger","optic"],
};
export const CATEGORY_LABEL: Record<AttachCategory,string> = { optic:"Optic",muzzle:"Muzzle",barrel:"Barrel",underbarrel:"Underbarrel",ammunition:"Ammunition",rearGrip:"Rear Grip",stock:"Stock",laser:"Laser",perk:"Perk",trigger:"Trigger" };
export const WEAPON_LABEL: Record<WeaponId,string> = { k4:"Kessary K4 Carbine",p2:"Service Pistol",eagle:"Desert Eagle" };
export const attachmentById = (gun: WeaponId, id: string) => GUNSMITH[gun].find((x) => x.id === id);
export const attachmentFor = (gun: WeaponId, build: GunBuild, category: AttachCategory) => GUNSMITH[gun].find((x) => x.category === category && x.id === build[category]);
export function buildStats(gun: WeaponId, build: GunBuild): GunStats {
  const base: GunStats = gun === "k4" ? {damage:61,range:54,accuracy:59,recoil:55,mobility:62,handling:65} : gun === "p2" ? {damage:58,range:38,accuracy:62,recoil:45,mobility:85,handling:82} : {damage:94,range:49,accuracy:55,recoil:28,mobility:67,handling:58};
  for (const category of CATEGORIES[gun]) {
    const mods = attachmentFor(gun,build,category)?.mods;
    if (!mods) continue;
    for (const k of Object.keys(base) as (keyof GunStats)[]) base[k] = Math.max(5,Math.min(100,base[k] + (mods[k] ?? 0)));
  }
  return base;
}
export function buildMods(gun: WeaponId, build: GunBuild): GunMods {
  const totals: StatMods = {};
  for (const category of CATEGORIES[gun]) {
    const mods = attachmentFor(gun,build,category)?.mods;
    if (!mods) continue;
    for (const key of ["mag","rate","kick","hip","aimed","raise","fov","reload","reserve"] as const) {
      const value = mods[key];
      if (value === undefined) continue;
      if (key === "mag" || key === "reserve") totals[key] = (totals[key] ?? 0) + value;
      else if (key === "rate" || key === "reload") totals[key] = (totals[key] ?? 1) * value;
      else if (key === "kick") totals.kick = (totals.kick ?? 1) * (1 - value / 100);
      else if (key === "hip") totals.hip = (totals.hip ?? 1) * (1 + value / 100);
      else if (key === "aimed") totals.aimed = (totals.aimed ?? 1) * (1 + value / 100);
      else if (key === "raise") totals.raise = (totals.raise ?? 1) * (1 + value / 100);
      else totals.fov = (totals.fov ?? 0) + value;
    }
    if (mods.damage) totals.damage = (totals.damage ?? 0) + mods.damage;
  }
  const recoil = Object.values(build).map((id) => attachmentById(gun,id)?.mods.recoil ?? 0).reduce((a,b)=>a+b,0);
  const accuracy = Object.values(build).map((id) => attachmentById(gun,id)?.mods.accuracy ?? 0).reduce((a,b)=>a+b,0);
  const mobility = Object.values(build).map((id) => attachmentById(gun,id)?.mods.mobility ?? 0).reduce((a,b)=>a+b,0);
  const handling = Object.values(build).map((id) => attachmentById(gun,id)?.mods.handling ?? 0).reduce((a,b)=>a+b,0);
  const range = Object.values(build).map((id) => attachmentById(gun,id)?.mods.range ?? 0).reduce((a,b)=>a+b,0);
  return {
    ...(totals as GunMods),
    ...(recoil ? { kick: 1 - recoil / 100 } : {}),
    ...(accuracy ? { aimed: 1 - accuracy / 250, hip: 1 - accuracy / 400 } : {}),
    ...(mobility ? { raise: 1 - mobility / 250, hip: (totals.hip ?? 1) * (1 - mobility / 500) } : {}),
    ...(handling ? { raise: (totals.raise ?? 1) * (1 - handling / 400) } : {}),
    ...(range ? { range } : {}),
    ...(handling || totals.reload !== undefined ? { reload: (totals.reload ?? 1) * (1 - handling / 500) } : {}),
  };
}
export function visualsFor(gun: WeaponId, build: GunBuild): GunExtras {
  const pick = (category: AttachCategory) => attachmentFor(gun,build,category)?.visual;
  const barrel = attachmentFor(gun,build,"barrel");
  const muzzle = attachmentFor(gun,build,"muzzle");
  const underbarrel = attachmentFor(gun,build,"underbarrel");
  const laser = attachmentFor(gun,build,"laser");
  return {
    barrel: barrel?.visual, barrelId: barrel?.id,
    stock: pick("stock"),
    laser: !!laser, laserId: laser?.id,
    underbarrel: underbarrel?.visual, underbarrelId: underbarrel?.id,
    optic: pick("optic"), opticId: attachmentFor(gun,build,"optic")?.id,
    magazine: attachmentFor(gun,build,"ammunition")?.id,
    grip: attachmentFor(gun,build,"rearGrip")?.id,
    muzzle: muzzle?.visual, muzzleId: muzzle?.id,
    triggerId: attachmentFor(gun,build,"trigger")?.id,
  };
}
export function movementMultiplier(gun: WeaponId, build: GunBuild) {
  const mobility = Object.values(build).map((id) => attachmentById(gun,id)?.mods.mobility ?? 0).reduce((a,b)=>a+b,0);
  return Math.max(0.9,Math.min(1.12,1 + mobility/100*0.18));
}
export function scopeInstalled(gun: WeaponId, build: GunBuild) {
  return CATEGORIES[gun].some((category) => attachmentFor(gun,build,category)?.visual === "scope");
}
export function suppressed(gun: WeaponId, build: GunBuild) {
  return CATEGORIES[gun].some((category) => attachmentFor(gun,build,category)?.visual === "suppressor");
}

export function legacyCarbine(build: GunBuild): CarbineLoadout {
  const optic = attachmentFor("k4",build,"optic")?.visual;
  const muzzle = attachmentFor("k4",build,"muzzle")?.visual;
  const ammo = attachmentFor("k4",build,"ammunition")?.id;
  const grip = attachmentFor("k4",build,"underbarrel")?.visual;
  const laser = attachmentFor("k4",build,"laser")?.visual;
  return { optic: optic === "scope" ? "scope" : optic === "holo" ? "holo" : optic === "dot" ? "dot" : "irons", barrel: muzzle === "suppressor" ? "suppressor" : muzzle === "compensator" || muzzle === "brake" ? "compensator" : "standard", mag: ammo ? "extended" : "standard", underbarrel: laser ? "laser" : grip ? "vertical" : "none" };
}
export function legacyPistol(build: GunBuild): PistolLoadout {
  const optic = attachmentFor("p2",build,"optic")?.visual;
  const muzzle = attachmentFor("p2",build,"muzzle")?.visual;
  const barrel = attachmentFor("p2",build,"barrel")?.visual;
  const ammo = attachmentFor("p2",build,"ammunition")?.id;
  const grip = attachmentFor("p2",build,"rearGrip")?.visual;
  return { optic: optic === "dot" ? "dot" : "irons", barrel: muzzle === "suppressor" ? "suppressor" : muzzle === "compensator" || muzzle === "brake" || barrel === "long-barrel" ? "threaded" : "standard", mag: ammo ? "extended" : "standard", grip: grip ? "rubber" : "standard" };
}
export function legacyEagle(build: GunBuild): EagleLoadout {
  const out: EagleLoadout = { ...BASE_EAGLE };
  const optic = attachmentFor("eagle",build,"optic");
  const muzzle = attachmentFor("eagle",build,"muzzle")?.visual;
  const barrel = attachmentFor("eagle",build,"barrel")?.visual;
  const ammo = attachmentFor("eagle",build,"ammunition")?.id;
  const grip = attachmentFor("eagle",build,"rearGrip");
  if (optic?.visual === "dot") out.optic = optic.id === "gi-mini-eagle" || optic.id === "cronen-lp945-eagle" || optic.id === "solozero-mini-eagle" ? "micro" : "dot";
  else if (optic?.visual === "holo") out.optic = "holo";
  else if (optic?.visual === "scope") out.optic = optic.id === "vlk25-eagle" || optic.id === "scout-combat-eagle" ? "long" : "scope";
  else if (optic?.visual === "irons") out.optic = "none";
  if (muzzle === "suppressor") out.barrel = "suppressor";
  else if (muzzle === "compensator" || muzzle === "brake" || muzzle === "flash") out.barrel = "muzzle";
  else if (barrel === "long-barrel") out.barrel = "long";
  if (ammo) out.mag = ammo === "mag13-eagle" ? "extended" : "l";
  if (grip) out.grip = grip.id === "rubber-eagle" ? "rubber" : "serrated";
  return out;
}

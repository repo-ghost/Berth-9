import * as THREE from "three";
import { Audio, type Sound } from "./audio";
import { BASE_EAGLE, eagleSpec, loadoutLabel, type EagleLoadout } from "./eagle";
import { Squad, TRAITS, type Enemy } from "./enemies";
import { Fx } from "./fx";
import { at, Batch, lathe, prism } from "./geo";
import { buildCarbine, buildEagle, buildFrag, buildPistol, enemyGunMaterial } from "./gun";
import { BASE_CARBINE, BASE_PISTOL, carbineLabel, pistolLabel, type CarbineLoadout, type GunMods, type PistolLoadout } from "./gun-loadouts";
import { DEFAULT_BINDS, Input } from "./input";
import { EMPTY_BUILDS, buildMods, legacyCarbine, legacyEagle, legacyPistol, movementMultiplier, scopeInstalled, suppressed as buildSuppressed, visualsFor, type GunBuilds } from "./gunsmith";
import { levelAt, LEVELS, mixEnv, type EnemyKind, type Env, type Level } from "./levels";
import { plain, U } from "./materials";
import { clamp, damp, DEG, lerp, rand, smooth, TAU, wrapAngle } from "./math";
import type { Box } from "./physics";
import { Player } from "./player";
import { Post, type Look } from "./post";
import { load, store, type Settings } from "./save";
import { buildWardrobe, Soldier, type HitZone, type Motion, type Wardrobe } from "./soldier";
import { createTacticalEnemy, type TacticalEnemyModel } from "./createTacticalEnemy";
import { ViewModel, type ClipName, type Cue } from "./viewmodel";
import { World, type Barrel, type Quality } from "./world";

/* ------------------------------------------------------------------ what the interface sees */

export type Phase = "load" | "menu" | "play" | "clear" | "over";

export interface Upgrade {
  id: "mag" | "hands" | "plate" | "power" | "steady" | "frags" | "feet" | "strike";
  name: string;
  text: string;
  /** times it can be taken */
  max: number;
}

export const UPGRADES: Upgrade[] = [
  { id: "mag", name: "Extended magazine", text: "10 more rounds per carbine magazine", max: 2 },
  { id: "hands", name: "Quick hands", text: "Reload 25% faster", max: 2 },
  { id: "plate", name: "Body armour", text: "25 more health", max: 3 },
  { id: "power", name: "Heavy rounds", text: "15% more bullet damage", max: 4 },
  { id: "steady", name: "Compensator", text: "30% less recoil", max: 2 },
  { id: "frags", name: "Grenade pouch", text: "2 more frags, refilled every level", max: 2 },
  { id: "feet", name: "Light boots", text: "Move 8% faster", max: 2 },
  { id: "strike", name: "Direct line", text: "Air strikes need 2 fewer kills", max: 2 },
];

export interface Report {
  level: Level;
  kills: number;
  heads: number;
  accuracy: number;
  seconds: number;
  bonus: { text: string; points: number }[];
  score: number;
  best: number;
  record: boolean;
  next: Level | null;
  choices: Upgrade[];
}

export interface Shown {
  phase: Phase;
  paused: boolean;
  training: boolean;
  armory: boolean;
  /** 0 to 1 */
  loading: number;
  loadingText: string;
  /** level highlighted in the menu */
  picked: number;
  level: Level;
  best: number;
  report: Report | null;
  touch: boolean;
  error: string | null;
}

export type GameEvent =
  | { type: "hit"; kill: boolean; head: boolean }
  | { type: "score"; lines: { text: string; points: number }[] }
  | { type: "toast"; text: string; tone: "plain" | "good" }
  | { type: "level"; level: Level };

/** Live numbers, rewritten every frame. The heads-up display reads these directly. */
export interface View {
  hp: number;
  maxHp: number;
  weapon: string;
  mag: number;
  size: number;
  reserve: number;
  frags: number;
  kills: number;
  need: number;
  ready: boolean;
  left: number;
  score: number;
  yaw: number;
  /** crosshair gap from centre, CSS pixels */
  gap: number;
  cross: number;
  ads: number;
  /** 0 to 1 while reloading, otherwise -1 */
  reload: number;
  nvg: boolean;
  aiming: boolean;
  hint: "" | "reload" | "swap" | "click";
  arcs: { x: number; z: number; life: number }[];
  threats: { x: number; y: number; z: number; d: number }[];
  pickup: PickupInfo | null;
  stationNear: boolean;
}

export interface PickupInfo {
  weaponType: "rifle" | "pistol" | "eagle";
  name: string;
  detail: string;
  mag: number;
  reserve: number;
  drop: string;
  mode: "add" | "swap" | "replace";
}

interface TrainingTarget {
  x: number;
  z: number;
  yaw: number;
  width: number;
  bottom: number;
  top: number;
  distance: number;
}
interface TrainingHit extends TrainingTarget {
  t: number;
  xHit: number;
  yHit: number;
  zHit: number;
}
interface TrainingBot {
  soldier: Soldier;
  motion: Motion;
  centerX: number;
  centerZ: number;
  sideX: number;
  sideZ: number;
  faceYaw: number;
  phase: number;
}

/* ------------------------------------------------------------------ weapons */

interface Spec {
  name: string;
  auto: boolean;
  size: number;
  reserve: number;
  cap: number;
  /** seconds between shots */
  rate: number;
  damage: number;
  /** cone half angle in degrees, from the hip and through the sights */
  hip: number;
  aimed: number;
  /** seconds to bring the sights up */
  raise: number;
  fov: number;
  /** climb and drift per shot, degrees */
  kick: [number, number];
  /** percentage extension to the range before damage falloff */
  range?: number;
  /** multiplier on reload animation duration */
  reload?: number;
  clips: [ClipName, ClipName];
  sound: Sound;
}

const HEAD = 3.5;
const LIMB = 0.8;
const LEGS = 0.75;

const SPECS: Spec[] = [
  { name: "Kessary K4", auto: true, size: 30, reserve: 150, cap: 270, rate: 0.075, damage: 34, hip: 2.3, aimed: 0.14, raise: 0.21, fov: 44, kick: [0.4, 0.15], clips: ["carbine", "carbineEmpty"], sound: "rifle" },
  { name: "Kessary P2", auto: false, size: 15, reserve: Infinity, cap: Infinity, rate: 0.13, damage: 31, hip: 1.9, aimed: 0.2, raise: 0.15, fov: 52, kick: [0.95, 0.24], clips: ["pistol", "pistolEmpty"], sound: "pistol" },
];

const NAMES: Record<EnemyKind, string> = { rifle: "Worker down", rusher: "Brawler down", marksman: "Stalker down", heavy: "Heavy down", shield: "Shield down", grenadier: "Grenadier down", officer: "Officer down", pointman: "Pointman down" };
const MEDALS: Record<number, [string, number]> = { 2: ["Double kill", 50], 3: ["Triple kill", 100], 4: ["Four in a row", 150] };

type How = "shot" | "frag" | "barrel" | "strike" | "melee";

interface Nade {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  fuse: number;
  hostile: boolean;
  live: boolean;
  spin: number;
}

interface Sortie {
  t: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  sent: number;
}

/* ------------------------------------------------------------------ menu backdrop */

/** One fixed composition: choosing a level only moves the clock. */
const STAGE = { eye: [3.1, 1.28, 22.6], look: [2.35, 2.05, 0], fov: 50 } as const;

interface Part {
  kind: EnemyKind;
  x: number;
  z: number;
  yaw: number;
  crouch?: number;
  aim?: number;
  pitch?: number;
}

const CAST: Part[][] = [
  [
    { kind: "rifle", x: 4.3, z: 18.2, yaw: 2.5 },
    { kind: "rifle", x: 6.5, z: 16.6, yaw: -2.2 },
  ],
  [
    { kind: "rusher", x: 4.4, z: 18.6, yaw: 2.75 },
    { kind: "rifle", x: 6.6, z: 16.8, yaw: -2.1 },
  ],
  [
    { kind: "rifle", x: 4.3, z: 18.2, yaw: 1.95, aim: 1 },
    { kind: "rusher", x: 6.4, z: 16.2, yaw: 2.3, aim: 1 },
  ],
  [
    { kind: "marksman", x: 4.7, z: 17.4, yaw: 2.1, crouch: 1, aim: 1 },
    { kind: "rifle", x: 6.7, z: 16.6, yaw: -2.4 },
  ],
  [
    { kind: "heavy", x: 4.5, z: 18.3, yaw: 2.6 },
    { kind: "rifle", x: 6.8, z: 16.4, yaw: -2.5 },
    { kind: "marksman", x: 2.2, z: 13.2, yaw: 3 },
  ],
];

const GONE = Symbol("disposed");
const CAP: Record<Quality, number> = { low: 1, medium: 1.25, high: 1.6 };

function guess(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return "low";
  if (window.matchMedia("(pointer: coarse)").matches) return /apple gpu|adreno \(tm\) [78]|mali-g7|immortalis/i.test(name) ? "medium" : "low";
  if (/intel|uhd|iris|vega \d+ |radeon\(tm\) graphics/i.test(name)) return "medium";
  return "high";
}

/* ------------------------------------------------------------------ the game */

export class Game {
  shown: Shown;
  readonly view: View = {
    hp: 100,
    maxHp: 100,
    weapon: SPECS[0].name,
    mag: 30,
    size: 30,
    reserve: 150,
    frags: 2,
    kills: 0,
    need: 7,
    ready: false,
    left: 0,
    score: 0,
    yaw: 0,
    gap: 10,
    cross: 1,
    ads: 0,
    reload: -1,
    nvg: false,
    aiming: false,
    hint: "",
    arcs: [],
    threats: [],
    pickup: null,
    stationNear: false,
  };
  readonly audio = new Audio();
  readonly input: Input;
  world!: World;
  squad!: Squad;
  player!: Player;
  quality: Quality = "medium";
  private fovBase = 62;
  private dalton = 0;
  /** set false to stop the automatic resolution scaling */
  governed = true;

  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(62, 1, 0.05, 600);
  private post!: Post;
  private fx!: Fx;
  private vm!: ViewModel;
  private canvas = document.createElement("canvas");
  private watch: ResizeObserver;
  private raf = 0;
  private last = 0;
  private gone = false;
  private width = 0;
  private height = 0;

  private subs = new Set<() => void>();
  private ears = new Set<(e: GameEvent) => void>();
  private painters = new Set<(dt: number) => void>();

  // run state
  private level: Level = LEVELS[0];
  private training = false;
  private trainingRoot: THREE.Group | null = null;
  private trainingTargets: TrainingTarget[] = [];
  private stationRoot: THREE.Group | null = null;
  private stationCollider: Box | null = null;
  private readonly stationPosition = { x: -3.5, z: 22 };
  private armorer: { soldier: Soldier; motion: Motion } | null = null;
  private trainingBot: TrainingBot | null = null;
  private botEnabled = true;
  private botMoving = true;
  private botSpeed = 1.8;
  private botLaneWidth = 4;
  private score = 0;
  private startScore = 0;
  private best: number;
  private taken: Partial<Record<Upgrade["id"], number>> = {};
  private ammo = [...SPECS.map((s) => ({ mag: s.size, reserve: s.reserve })), { mag: 0, reserve: 0 }];
  private slot = 0;
  /** Desert Eagle (slot 2): loadout held, and whether one has been picked up yet */
  private carbine: CarbineLoadout = BASE_CARBINE;
  private pistol: PistolLoadout = BASE_PISTOL;
  private eagle: EagleLoadout = BASE_EAGLE;
  private gunBuilds: GunBuilds = { k4: { ...EMPTY_BUILDS.k4 }, p2: { ...EMPTY_BUILDS.p2 }, eagle: { ...EMPTY_BUILDS.eagle } };
  private buildsSource: GunBuilds | undefined;
  private hasCarbine = true;
  private hasPistol = true;
  private hasEagle = false;
  /** Weapons laid on the ground, retaining their magazine and attachments. */
  private dropped: { root: THREE.Group; slot: number; loadout: CarbineLoadout | PistolLoadout | EagleLoadout; build?: GunBuilds[keyof GunBuilds]; mag: number; reserve: number }[] = [];

  private owned(slot: number) {
    return slot === 0 ? this.hasCarbine : slot === 1 ? this.hasPistol : slot === 2 ? this.hasEagle : false;
  }

  private setOwned(slot: number, value: boolean) {
    if (slot === 0) this.hasCarbine = value;
    else if (slot === 1) this.hasPistol = value;
    else if (slot === 2) this.hasEagle = value;
  }
  private frags = 2;
  private streak = 0;
  private sorties: Sortie[] = [];
  private kills = 0;
  private heads = 0;
  private shots = 0;
  private landed = 0;
  private untouched = true;
  private clock = 0;
  private waiting = 0;
  private spawnIn = 0;
  private chain = 0;
  private chainT = 0;
  private ended: "" | "won" | "lost" = "";
  private endT = 0;
  private slow = 0;

  // handling
  private cool = 0;
  private bloom = 0;
  private ready = 0;
  private held = false;
  /** seconds of aim still owed after the raw aim signal drops (flicker debounce) */
  private aimGrace = 0;
  private sprintHeld = false;
  private sinceShot = 9;
  private climb = 0;
  private climbTo = 0;
  private drift = 0;
  private driftTo = 0;
  private trauma = 0;
  private snap = 0;
  private wasAiming = false;
  private lookX = 0;
  private lookY = 0;
  private roll = 0;
  private fall = 0;
  private nvg = false;
  private nvgT = 9;
  /** 0..1 goggle flip progress (0 = off, 1 = fully on), animated in play() */
  private nvgAnim = 0;
  private rounds = 0;
  private heat = 0;
  private hurtK = 0;
  private shock = 0;
  private flash = 0;
  private fade = 0;
  private beatT = 0;
  private hornT = 14;

  private nades: Nade[] = [];
  private jet!: THREE.Mesh;
  private cast: { model: TacticalEnemyModel; m: Motion }[] = [];
  private blend: { from: Env; to: Env; t: number; cast: number } | null = null;
  private stageT = 0;
  private mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  private calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // performance governor
  private scale = 1;
  private ceiling = 1;
  private sample = { n: 0, sum: 0, wait: 0 };
  private eased = 0;
  private strain = 0;

  private look: Look = {
    exposure: 1,
    shadows: new THREE.Color(),
    highlights: new THREE.Color(1, 1, 1),
    saturation: 1,
    contrast: 1,
    hurt: 0,
    low: 0,
    nvg: 0,
    colorblind: 0,
    ads: 0,
    flash: 0,
    shock: 0,
    fade: 1,
  };

  private dir = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(
    private host: HTMLElement,
    settings: Settings,
  ) {
    const saved = load();
    this.best = saved.best;
    this.shown = {
      phase: "load",
      paused: false,
      training: false,
      armory: false,
      loading: 0,
      loadingText: "Starting",
      picked: 1,
      level: LEVELS[0],
      best: saved.best,
      report: null,
      touch: window.matchMedia("(pointer: coarse)").matches,
      error: null,
    };
    this.canvas.className = "block h-full w-full";
    host.appendChild(this.canvas);
    this.r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.shadowMap.autoUpdate = false; // manual: gated per-frame in draw() from World flags
    this.quality = settings.quality === "auto" ? guess(this.r.getContext()) : settings.quality;
    this.input = new Input(host);
    this.input.touch = this.shown.touch;
    this.input.onPause = () => this.pause();
    this.input.onShot = () => this.takeShot();
    this.tune(settings);
    this.cam.layers.enable(1);
    this.scene.add(this.cam);
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(host);
    document.addEventListener("visibilitychange", this.hidden);
    window.addEventListener("pointermove", this.pointer);
    this.canvas.addEventListener("webglcontextlost", this.lost);
    this.boot().catch((e) => {
      if (e === GONE) return;
      console.error(e);
      this.set({ error: "The game could not start on this device's graphics." });
    });
  }

  /* -------------------------------------------------------------- plumbing */

  readonly subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  };
  readonly snapshot = () => this.shown;

  on(f: (e: GameEvent) => void) {
    this.ears.add(f);
    return () => void this.ears.delete(f);
  }

  /** Runs after every drawn frame. */
  onFrame(f: (dt: number) => void) {
    this.painters.add(f);
    return () => void this.painters.delete(f);
  }

  private set(p: Partial<Shown>) {
    this.shown = { ...this.shown, ...p };
    this.subs.forEach((f) => f());
  }

  private emit(e: GameEvent) {
    this.ears.forEach((f) => f(e));
  }

  private hidden = () => {
    if (document.hidden) this.pause();
  };

  private pointer = (e: PointerEvent) => {
    this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
    if (e.pointerType === "touch" && !this.shown.touch) this.set({ touch: true });
  };

  private lost = (e: Event) => {
    e.preventDefault();
    this.set({ error: "The browser took the graphics away from the game. Reload the page to carry on." });
  };

  private syncBuildModels() {
    this.vm.setCarbine(this.carbine, visualsFor("k4", this.gunBuilds.k4));
    this.vm.setPistol(this.pistol, visualsFor("p2", this.gunBuilds.p2));
    this.vm.setEagle(this.eagle, visualsFor("eagle", this.gunBuilds.eagle));
  }

  /** Applies settings that can change on the fly. */
  tune(s: Settings) {
    this.input.sensitivity = s.sensitivity;
    this.input.invert = s.invert;
    this.input.adsToggle = s.adsToggle;
    this.input.bind = { ...DEFAULT_BINDS, ...s.keys };
    this.fovBase = s.fov;
    if (s.gunsmith !== this.buildsSource) {
      this.buildsSource = s.gunsmith;
      this.gunBuilds = { k4: { ...(s.gunsmith?.k4 ?? {}) }, p2: { ...(s.gunsmith?.p2 ?? {}) }, eagle: { ...(s.gunsmith?.eagle ?? {}) } };
      this.carbine = legacyCarbine(this.gunBuilds.k4);
      this.pistol = legacyPistol(this.gunBuilds.p2);
      this.eagle = legacyEagle(this.gunBuilds.eagle);
      if (this.vm) this.syncBuildModels();
    }
    this.dalton = { off: 0, deuteranopia: 1, protanopia: 2, tritanopia: 3 }[s.colorblind];
    this.audio.setVolume(s.volume, s.music);
  }

  private async boot() {
    let done = 0;
    const tick = async (label: string) => {
      done++;
      this.set({ loading: Math.min(0.96, done / 27), loadingText: label });
      // let the bar paint; a hidden tab gets no frames, so do not wait on them alone
      await new Promise<void>((ok) => {
        const t = window.setTimeout(ok, 50);
        requestAnimationFrame(() => {
          window.clearTimeout(t);
          window.setTimeout(ok, 0);
        });
      });
      if (this.gone) throw GONE;
    };
    const face = "'Saira Variable'";
    await Promise.race([
      Promise.all([document.fonts.load(`800 expanded 100px ${face}`), document.fonts.load(`600 condensed 40px ${face}`)]).catch(() => []),
      new Promise((ok) => window.setTimeout(ok, 2500)),
    ]);
    if (this.gone) throw GONE;

    this.world = new World(this.scene, this.r, this.quality);
    await this.world.build((l) => tick(l));
    const fine = this.quality !== "low";
    const wardrobe = await buildWardrobe(fine, () => tick("Soldiers"));
    await tick("Weapons");
    this.fx = new Fx(this.world.phys);
    this.fx.onRing = (p) => this.audio.play("case", { at: p, gain: 0.3 });
    this.scene.add(this.fx.group);
    this.vm = new ViewModel(this.r.getContext(), this.fx.sprites, fine);
    this.syncBuildModels();
    this.vm.onCue = (c) => this.cue(c);
    this.cam.add(this.vm.root);
    await this.audio.prepare(() => tick("Sound"));
    this.props();

    this.player = new Player({
      step: (s, loud) => this.audio.play(s === "metal" ? "stepMetal" : s === "wood" ? "stepWood" : "stepStone", { gain: 0.16 + loud * 0.34, rate: rand(0.94, 1.07) }),
      land: (v) => {
        this.audio.play("land", { gain: clamp(v * 0.12, 0.15, 0.9) });
        this.vm.thump(v);
        if (v > 6) this.trauma = Math.min(1, this.trauma + (v - 6) * 0.08);
      },
      jump: () => this.audio.play("cloth", { gain: 0.5 }),
      slide: () => {
        this.audio.play("cloth", { gain: 0.9, rate: 0.7 });
        this.audio.play("stepStone", { gain: 0.5, rate: 0.6 });
      },
    });
    this.player.place(this.world.start.x, this.world.start.z, this.world.start.yaw);
    this.squad = new Squad(this.scene, this.world, this.player, this.fx, this.audio, {
      hurt: (d, from) => this.hurt(d, from),
      stray: (from, d) => this.stray(from, d),
      lob: (from, v) => this.toss(from, v, 2.9, true),
    });
    this.world.onThunder = (delay) => this.audio.play("thunder", { delay, gain: lerp(0.9, 0.4, delay / 2.4) });
    for (let i = 0; i < 3; i++) {
      const model = createTacticalEnemy();
      model.group.visible = false;
      this.scene.add(model.group);
      this.cast.push({
        model,
        m: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, crouch: 0, downed: 0, aim: 0, kick: 0, jolt: new THREE.Vector3() },
      });
    }
    this.createTrainingStation(wardrobe);
    this.createTrainingBot(wardrobe);

    await tick("Lights");
    this.post = new Post(this.r, this.quality);
    this.resize();
    this.toMenu();
    await this.post.compile(this.scene, this.cam);
    await tick("Lights");
    // the first frame uploads every texture and mesh, so take it behind the loading screen
    this.draw();
    await tick("Ready");
    this.set({ phase: "menu", loading: 1 });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Grenades and the jet that delivers air strikes. */
  private props() {
    const g = buildFrag();
    const m = enemyGunMaterial();
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(g, m);
      mesh.visible = false;
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.nades.push({ mesh, v: new THREE.Vector3(), fuse: 0, hostile: false, live: false, spin: 0 });
    }
    const b = new Batch();
    const c = 0x2d3134;
    b.add(
      lathe(
        [
          [0, -7],
          [0.62, -6.7],
          [0.8, -2.5],
          [0.72, 2],
          [0.34, 5.6],
          [0, 7.6],
        ],
        14,
        0,
      ),
      c,
    );
    for (const s of [-1, 1]) {
      b.add(prism([[2.2, 0.3], [-2.6, 5.2], [-4, 5.2], [-3.8, 0.3]], 0.07), c, at(0, 0, 0, 0, 0, s * Math.PI / 2));
      b.add(prism([[-4.6, 0.3], [-6.7, 2.5], [-7.4, 2.5], [-7, 0.3]], 0.05), c, at(0, 0, 0, 0, 0, s * Math.PI / 2));
      b.add(prism([[-3.6, 0.3], [-6.2, 2.9], [-7.1, 2.9], [-7, 0.3]], 0.05), c, at(s * 0.5, 0, 0, 0, 0, s * -0.3));
    }
    this.jet = new THREE.Mesh(b.build(), plain({ vertexColors: true, roughness: 0.6, metalness: 0.3 }));
    this.jet.visible = false;
    this.scene.add(this.jet);
  }

  private resize() {
    if (!this.post) return;
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, CAP[this.quality]) * this.scale;
    const W = Math.max(2, Math.round(w * pr));
    const H = Math.max(2, Math.round(h * pr));
    if (W === this.width && H === this.height) return;
    this.width = W;
    this.height = H;
    this.r.setSize(W, H, false);
    this.post.setSize(W, H);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    if (this.shown.paused) this.draw();
  }

  private loop = (t: number) => {
    if (this.gone) return;
    this.raf = requestAnimationFrame(this.loop);
    const real = (t - this.last) / 1000;
    this.last = t;
    if (this.shown.paused) return;
    this.govern(real);
    const dt = clamp(real, 0, 0.05);
    this.step(dt);
    this.draw();
    this.painters.forEach((f) => f(dt));
  };

  /** Trades resolution, then reflections and smoothing, for a steady frame rate. */
  private govern(real: number) {
    const s = this.sample;
    if (!this.governed || real > 0.4 || real <= 0) return;
    if (s.wait > 0) {
      s.wait -= real;
      return;
    }
    s.sum += real;
    s.n++;
    if (s.sum < 0.8) return;
    const ms = (s.sum / s.n) * 1000;
    s.sum = s.n = 0;
    const floor = this.quality === "low" ? 0.55 : 0.6;
    if (ms > 21) {
      if (this.scale > floor) {
        this.ceiling = this.scale - 0.04;
        this.scale = Math.max(floor, this.scale * clamp(17 / ms, 0.72, 0.93));
        this.resize();
        s.wait = 0.3;
      } else if (++this.strain > 1 && this.eased < 2) {
        this.strain = 0;
        this.post.ease(++this.eased);
        s.wait = 0.5;
      }
    } else {
      this.strain = 0;
      if (ms < 14 && this.scale < this.ceiling) {
        this.scale = Math.min(this.ceiling, this.scale * 1.05);
        this.resize();
        s.wait = 0.8;
      }
    }
  }

  /** Advances the simulation without drawing. */
  step(dt: number) {
    if (this.shown.phase === "menu" || this.shown.phase === "load") this.idle(dt);
    else this.play(dt);
  }

  private draw() {
    const e = this.world.env;
    const l = this.look;
    l.exposure = e.exposure * (1 + 0.5 * this.nvgAnim);
    l.shadows.copy(e.shadows);
    l.highlights.copy(e.highlights);
    l.saturation = e.saturation;
    l.contrast = e.contrast;
    l.hurt = this.hurtK;
    // the green grade lands with the tubes: nothing until the hand has gripped
    // and swung them most of the way down, full as they settle over the eyes
    l.nvg = smooth(0.6, 0.95, this.nvgAnim);
    l.colorblind = this.dalton;
    const activeGun = this.slot === 0 ? "k4" : this.slot === 1 ? "p2" : "eagle";
    const scoped = scopeInstalled(activeGun, this.gunBuilds[activeGun]);
    // A magnified optic must keep the distant target sharp; only non-scoped ADS gets
    // the near-weapon focus effect, which otherwise smears the view through the lens.
    l.ads = this.shown.phase === "menu" || scoped ? 0 : (this.player?.ads ?? 0);
    l.flash = this.flash;
    l.shock = this.shock;
    // goggles swing down/up MW-style: only a slight dip mid-flip (the housings
    // themselves do the covering); the old 88% blackout hid the hand's grip beat
    const swing = this.nvgAnim > 0.001 && this.nvgAnim < 0.999 ? Math.sin(Math.PI * this.nvgAnim) : 0;
    l.fade = clamp(this.fade + swing * 0.18, 0, 1);
    // Open the shadow gate only when a light was actually flagged (apply /
    // refreshShadows / live movement in World.update). Otherwise Three.js
    // reuses the cached shadow maps — identical pixels, no re-render cost.
    this.r.shadowMap.needsUpdate = this.world.shadowPending();
    // Reflections cost a second full render: skip when the env has no wet
    // mirror factor, and while paused (the scene is frozen, last frame's
    // reflection texture stays valid). The governor's own ease() flag is
    // still honoured inside Post.
    this.post.render(this.scene, this.cam, l, e.mirror > 0.001 && !this.shown.paused);
  }

  /**
   * TEMPORARY screenshot taker (F9, or the pause-screen button): renders one
   * frame at up to 2x (2560 wide max), copies the pixels out of the drawing
   * buffer in the same task, and downloads a clean PNG of the 3D view —
   * gun included, HUD not (the HUD is page furniture, not in the canvas).
   * Remove once the README shots are taken.
   */
  takeShot() {
    if (!this.post || this.gone) return;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (!cw || !ch) return;
    // phones cap lower: a 2560-wide frame plus bloom buffers is a lot of memory there
    const cap = window.matchMedia("(pointer: coarse)").matches ? 1600 : 2560;
    const tw = Math.round(Math.min(cap, Math.max(cw, cw * 2)));
    const th = Math.max(2, Math.round((ch * tw) / cw));
    const copy = document.createElement("canvas");
    copy.width = tw;
    copy.height = th;
    const wasPaused = this.shown.paused;
    let ok = false;
    try {
      // one honest frame, reflections included even from the pause screen
      this.shown.paused = false;
      if (tw !== cw) {
        this.r.setSize(tw, th, false);
        this.post.setSize(tw, th);
      }
      this.draw();
      // still inside this task, so the drawing buffer has not been cleared
      // by compositing yet: copy the pixels out before returning
      copy.getContext("2d")?.drawImage(this.canvas, 0, 0, tw, th);
      ok = copy.width > 0 && copy.height > 0;
    } catch (err) {
      console.error(err);
    }
    this.shown.paused = wasPaused;
    if (tw !== cw) {
      this.r.setSize(cw, ch, false);
      this.post.setSize(cw, ch);
    }
    if (!ok) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
    const name = `berth9-L${this.level.n}-${this.level.name.toLowerCase().replace(/\s+/g, "-")}-${stamp}.png`;
    copy.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.emit({ type: "toast", text: "Screenshot saved", tone: "good" });
    }, "image/png");
  }

  /* -------------------------------------------------------------- menu */

  toMenu() {
    if (this.score > this.best) this.keep();
    this.training = false;
    this.world?.useTrainingRange(false);
    if (this.trainingRoot) this.trainingRoot.visible = false;
    this.setTrainingStationVisible(false);
    this.input.active = false;
    this.input.release();
    this.input.uncapture();
    this.audio.hush(false);
    this.squad?.clear();
    this.fx.clear();
    this.world.restock();
    this.sorties.length = 0;
    this.jet.visible = false;
    for (const n of this.nades) this.retire(n);
    this.vm.root.visible = false;
    this.nvg = false;
    this.hurtK = this.shock = this.flash = this.look.low = this.trauma = this.fall = 0;
    this.fade = 1;
    this.stageT = 0;
    const picked = this.shown.picked;
    this.light(LEVELS[picked - 1].env);
    this.direct(picked);
    this.blend = null;
    this.idle(0);
    if (this.shown.phase !== "load") this.set({ phase: "menu", paused: false, training: false, armory: false, report: null, best: this.best });
  }

  /** Adds human-silhouette targets downrange in the indoor gallery. */
  private showTrainingTargets() {
    if (!this.trainingRoot) {
      const root = (this.trainingRoot = new THREE.Group());
      root.name = "training-ground-targets";
      const start = this.world.start;
      const yaw = start.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const distances = [8, 16, 28, 40];
      const lanes = [-5, 4, -7, 7];
      const laneChoices = [-7, -5, -3, 3, 5, 7, 0];
      for (let i=0;i<distances.length;i++) {
        const wanted = distances[i];
        const options = [lanes[i], ...laneChoices.filter((v) => v !== lanes[i])];
        let x = start.x + fx * wanted + rx * options[0];
        let z = start.z + fz * wanted + rz * options[0];
        let distance = Math.hypot(x - start.x, z - start.z);
        const eye = new THREE.Vector3(start.x, 1.55, start.z);
        for (const offset of options) {
          const tx = start.x + fx * wanted + rx * offset;
          const tz = start.z + fz * wanted + rz * offset;
          const dx = tx - start.x, dz = tz - start.z;
          const len = Math.hypot(dx, dz);
          const ray = new THREE.Vector3(dx / len, (1.5 - eye.y) / len, dz / len).normalize();
          if (Math.abs(tx) > 31 || Math.abs(tz) > 25.5 || this.world.phys.cast(eye.x, eye.y, eye.z, ray.x, ray.y, ray.z, len - 0.7)) continue;
          x = tx;
          z = tz;
          distance = len;
          break;
        }
        const normalX = start.x - x, normalZ = start.z - z;
        const targetYaw = Math.atan2(normalX, normalZ);
        const width = wanted > 24 ? 0.64 : 0.76;
        const bottom = 0.74, height = 1.38, top = bottom + height;
        const group = new THREE.Group();
        group.position.set(x, 0, z);
        group.rotation.y = targetYaw;
        const stand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.1, 0.055), new THREE.MeshStandardMaterial({ color: 0x323536, roughness: 0.8, metalness: 0.45 }));
        stand.position.set(0, 0.55, -0.09);
        group.add(stand);
        const feet = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.24), new THREE.MeshStandardMaterial({ color: 0x272a2c, roughness: 0.8, metalness: 0.4 }));
        feet.position.set(0, 0.05, -0.09);
        group.add(feet);
        const board = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.055), new THREE.MeshStandardMaterial({ color: 0x25282a, roughness: 0.88, metalness: 0.12 }));
        board.position.set(0, bottom + height / 2, 0);
        group.add(board);
        const silhouette = document.createElement("canvas");
        silhouette.width = 160;
        silhouette.height = 300;
        const targetCtx = silhouette.getContext("2d");
        if (targetCtx) {
          targetCtx.fillStyle = "#c5c5b9";
          targetCtx.fillRect(0, 0, silhouette.width, silhouette.height);
          targetCtx.strokeStyle = "#75786f";
          targetCtx.lineWidth = 3;
          targetCtx.strokeRect(4, 4, silhouette.width - 8, silhouette.height - 8);
          targetCtx.fillStyle = "#252b2b";
          targetCtx.beginPath();
          targetCtx.arc(80, 34, 16, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.fillRect(73, 48, 14, 15);
          targetCtx.beginPath();
          targetCtx.moveTo(58, 60); targetCtx.lineTo(102, 60); targetCtx.lineTo(112, 151); targetCtx.lineTo(99, 169);
          targetCtx.lineTo(61, 169); targetCtx.lineTo(48, 151); targetCtx.closePath(); targetCtx.fill();
          targetCtx.lineCap = "round";
          targetCtx.lineWidth = 14;
          targetCtx.beginPath();
          targetCtx.moveTo(58, 71); targetCtx.lineTo(37, 155);
          targetCtx.moveTo(102, 71); targetCtx.lineTo(123, 155);
          targetCtx.moveTo(69, 162); targetCtx.lineTo(62, 276);
          targetCtx.moveTo(91, 162); targetCtx.lineTo(98, 276);
          targetCtx.stroke();
          targetCtx.fillStyle = "#b82e25";
          targetCtx.beginPath(); targetCtx.arc(80, 105, 8, 0, Math.PI * 2); targetCtx.fill();
          targetCtx.strokeStyle = "#f1ece0";
          targetCtx.lineWidth = 2;
          targetCtx.beginPath(); targetCtx.arc(80, 105, 14, 0, Math.PI * 2); targetCtx.stroke();
        }
        const targetTexture = new THREE.CanvasTexture(silhouette);
        targetTexture.colorSpace = THREE.SRGBColorSpace;
        const paper = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.045, height - 0.045), new THREE.MeshBasicMaterial({ map: targetTexture, toneMapped: false }));
        paper.position.set(0, bottom + height / 2, 0.03);
        group.add(paper);
        const label = document.createElement("canvas");
        label.width = 192; label.height = 56;
        const ctx = label.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#171a1b"; ctx.fillRect(0, 0, label.width, label.height);
          ctx.strokeStyle = "#d99e2b"; ctx.lineWidth = 4; ctx.strokeRect(2, 2, label.width-4, label.height-4);
          ctx.fillStyle = "#f1ece0"; ctx.font = "bold 30px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(`${Math.round(distance)} M`, label.width/2, label.height/2);
        }
        const labelTexture = new THREE.CanvasTexture(label);
        labelTexture.colorSpace = THREE.SRGBColorSpace;
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.21), new THREE.MeshBasicMaterial({ map: labelTexture, toneMapped: false }));
        sign.position.set(0, top + 0.15, 0.034);
        group.add(sign);
        root.add(group);
        this.trainingTargets.push({ x, z, yaw: targetYaw, width, bottom, top, distance });
      }
      this.scene.add(root);
    }
    this.trainingRoot.visible = true;
  }

  private createTrainingStation(wardrobe: Wardrobe) {
    const root = (this.stationRoot = new THREE.Group());
    root.name = "training-armory-laptop";
    const metal = new THREE.MeshStandardMaterial({ color: 0x34383a, roughness: 0.7, metalness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x171a1c, roughness: 0.75, metalness: 0.22 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a4030, roughness: 0.88 });
    const screen = new THREE.MeshBasicMaterial({ color: 0x39c6b0, toneMapped: false });
    const place = (mesh: THREE.Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };
    root.position.set(this.stationPosition.x, 0, this.stationPosition.z);
    place(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.1, 0.74), wood), 0, 0.95, 0);
    for (const x of [-0.61, 0.61]) for (const z of [-0.27, 0.27])
      place(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.94, 0.07), metal), x, 0.47, z);
    place(new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.035, 0.32), dark), 0.02, 1.02, 0.04);
    place(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.31, 0.045), metal), 0.02, 1.19, -0.11);
    const display = place(new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.24), screen), 0.02, 1.19, -0.084);
    display.rotation.x = -0.04;
    place(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.2), dark), -0.51, 1.02, 0.06);
    place(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.33), metal), 0.54, 0.57, -0.02);
    const ammoCrate = place(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.26), wood), -0.52, 0.12, -0.02);
    ammoCrate.rotation.y = -0.08;
    root.visible = false;
    this.scene.add(root);

    const soldier = new Soldier(wardrobe);
    soldier.outfit("officer");
    const x = this.stationPosition.x - 1.15, z = this.stationPosition.z - 0.12;
    const motion: Motion = {
      pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(),
      yaw: Math.atan2(x - this.world.start.x, z - this.world.start.z), pitch: 0,
      crouch: 0, downed: 0, aim: 0, kick: 0, jolt: new THREE.Vector3(),
    };
    soldier.pose(motion, 0);
    soldier.show(false);
    this.scene.add(soldier.body, soldier.gun, soldier.shield);
    this.armorer = { soldier, motion };
  }

  private createTrainingBot(wardrobe: Wardrobe) {
    const soldier = new Soldier(wardrobe);
    soldier.outfit("rifle");
    const start = this.world.start;
    const fx = -Math.sin(start.yaw), fz = -Math.cos(start.yaw);
    const sideX = Math.cos(start.yaw), sideZ = -Math.sin(start.yaw);
    const centerX = start.x + fx * 22, centerZ = start.z + fz * 22;
    const motion: Motion = {
      pos: new THREE.Vector3(centerX, 0, centerZ), vel: new THREE.Vector3(),
      yaw: Math.atan2(centerX - start.x, centerZ - start.z), pitch: 0,
      crouch: 0, downed: 0, aim: 0, kick: 0, jolt: new THREE.Vector3(),
    };
    soldier.pose(motion, 0);
    soldier.show(false);
    this.scene.add(soldier.body, soldier.gun, soldier.shield);
    this.trainingBot = { soldier, motion, centerX, centerZ, sideX, sideZ, faceYaw: motion.yaw, phase: 0 };
  }

  private setTrainingStationVisible(visible: boolean) {
    if (this.stationRoot) this.stationRoot.visible = visible;
    if (this.armorer) {
      this.armorer.soldier.show(visible);
      this.armorer.soldier.gun.visible = false;
      if (visible) this.armorer.soldier.pose(this.armorer.motion, 0);
    }
    if (this.trainingBot) {
      this.trainingBot.soldier.show(visible && this.botEnabled);
      if (visible) this.updateTrainingBot(0);
    }
    if (visible && !this.stationCollider) {
      this.stationCollider = this.world.phys.add(this.stationPosition.x, this.stationPosition.z, 1.45, 0.74, 0, 1.05, 0, "wood", { quiet: true });
    } else if (!visible && this.stationCollider) {
      this.world.phys.remove(this.stationCollider);
      this.stationCollider = null;
    }
  }

  private updateTrainingBot(dt: number) {
    const bot = this.trainingBot;
    if (!this.training || !bot || !this.botEnabled) return;
    const halfWidth = this.botLaneWidth / 2;
    let offset = 0, velocity = 0;
    if (this.botMoving && this.botSpeed > 0) {
      bot.phase += (dt * this.botSpeed) / Math.max(0.5, halfWidth);
      offset = Math.sin(bot.phase) * halfWidth;
      velocity = Math.cos(bot.phase) * this.botSpeed;
    }
    bot.motion.pos.set(bot.centerX + bot.sideX * offset, 0, bot.centerZ + bot.sideZ * offset);
    bot.motion.vel.set(bot.sideX * velocity, 0, bot.sideZ * velocity);
    bot.motion.yaw = bot.faceYaw;
    bot.motion.jolt.multiplyScalar(Math.exp(-dt * 8));
    bot.soldier.pose(bot.motion, dt);
  }

  /** Moves the menu's clock to another level. The port relights as the night passes. */
  pick(n: number) {
    if (n === this.shown.picked) return;
    this.set({ picked: n });
    this.audio.play("hover", { bus: "ui" });
    this.blend = { from: this.world.env, to: LEVELS[n - 1].env, t: 0, cast: n };
  }

  private direct(n: number) {
    const list = CAST[n - 1];
    this.nvg = LEVELS[n - 1].dark;
    this.nvgAnim = this.nvg ? 1 : 0;
    U.uNvg.value = this.nvg ? 1 : 0;
    this.cast.forEach(({ model, m }, i) => {
      const p = list[i];
      if (!p) {
        model.group.visible = false;
        return;
      }
      model.group.visible = true;
      model.setWeapon(p.kind === "marksman" ? 0 : p.kind === "officer" ? 1 : 0);
      m.pos.set(p.x, 0, p.z);
      m.yaw = p.yaw;
      m.aim = p.aim ?? 0;
      m.crouch = p.crouch ?? 0;
      m.pitch = p.pitch ?? 0;
      model.group.position.copy(m.pos);
      model.group.rotation.y = m.yaw + Math.PI;
      model.updateAnimation(0, { mode: m.aim > 0.5 ? "aim" : "idle", crouch: m.crouch, aiming: m.aim > 0.5, pitch: m.pitch });
    });
  }

  private light(e: Env, mirror = true) {
    this.world.apply(e, mirror);
    this.fx.ambient(e);
    if (mirror) {
      this.vm.relight(this.scene.environment, e.mirror * 1.5);
      this.world.refreshShadows();
    }
    this.audio.setBeds({ wind: 0.1 + e.rain * 0.12, sea: 0.09, rain: e.rain * 0.3, hum: e.lamps * 0.012 });
  }

  private idle(dt: number) {
    const { cam, mouse, world } = this;
    this.stageT += dt;
    const b = this.blend;
    if (b) {
      const before = b.t;
      b.t = Math.min(1, b.t + dt / (this.calm ? 0.3 : 0.95));
      if (before < 0.5 && b.t >= 0.5) this.direct(b.cast);
      const k = smooth(0, 1, b.t);
      this.light(k >= 1 ? b.to : mixEnv(b.from, b.to, k), k >= 1);
      if (b.t >= 1) this.blend = null;
    }
    this.fade = damp(this.fade, b ? Math.sin(b.t * Math.PI) * 0.72 : 0, b ? 16 : 3, dt);
    mouse.sx = damp(mouse.sx, this.calm ? 0 : mouse.x, 2.4, dt);
    mouse.sy = damp(mouse.sy, this.calm ? 0 : mouse.y, 2.4, dt);
    const t = this.calm ? 0 : this.stageT;
    const [ex, ey, ez] = STAGE.eye;
    const [lx, ly, lz] = STAGE.look;
    cam.position.set(ex + Math.sin(t * 0.11) * 0.34 + mouse.sx * 0.22, ey + Math.sin(t * 0.17) * 0.05 - mouse.sy * 0.08, ez + Math.sin(t * 0.07) * 0.3);
    const tall = clamp(1.1 / cam.aspect, 1, 1.8);
    // upright screens lose the sides, so centre on the figures instead
    const side = clamp((1.3 - cam.aspect) / 0.8, 0, 1);
    cam.up.set(0, 1, 0);
    cam.lookAt(lx + side * 2.6, ly - side * 0.2, lz + side * 6);
    cam.fov = (2 * Math.atan(Math.tan((STAGE.fov * DEG) / 2) * tall)) / DEG;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    for (const [i, { model, m }] of this.cast.entries()) {
      if (!model.group.visible) continue;
      const w = this.stageT * 0.8 + i * 2;
      m.jolt.set(Math.sin(w) * 0.006, 0, Math.cos(w * 0.7) * 0.006);
      const part = CAST[this.blend ? this.blend.cast - 1 : this.shown.picked - 1][i] ?? CAST[this.shown.picked - 1][i];
      if (part) m.yaw = part.yaw + Math.sin(this.stageT * 0.23 + i * 1.7) * 0.13;
      model.group.position.copy(m.pos);
      model.group.rotation.y = m.yaw + Math.PI;
      model.updateAnimation(dt, { mode: m.aim > 0.5 ? "aim" : "idle", crouch: m.crouch, aiming: m.aim > 0.5, pitch: m.pitch });
      if (this.nvg && m.aim > 0.5) {
        const muzzle = model.getMuzzlePosition(this.a);
        const aimDir = new THREE.Vector3(-Math.sin(m.yaw) * Math.cos(m.pitch), Math.sin(m.pitch), -Math.cos(m.yaw) * Math.cos(m.pitch)).normalize();
        this.beam(muzzle, aimDir, [0.3, 5, 1.4]);
      }
    }
    this.nvgT += dt;
    world.update(dt, cam.position, true);
    this.fx.update(dt);
    // a work lamp behind the camera picks the figures out of the dusk
    this.fx.flash(0, this.a.set(7.6, 3.5, 21.6), 40);
    this.cam.getWorldDirection(this.dir);
    this.audio.listen(cam.position, this.dir);
    this.audio.update(dt, 0, 0.12);
  }

  /** Call from a click, tap or key press so the browser allows sound. */
  wake() {
    this.audio.wake();
  }

  sound(k: "hover" | "click") {
    this.audio.play(k, { bus: "ui" });
  }

  /* -------------------------------------------------------------- run control */

  private has(id: Upgrade["id"]) {
    return this.taken[id] ?? 0;
  }

  private modified(s: Spec, mods: GunMods, extraSize = 0): Spec {
    const kick = mods.kick ?? 1;
    return {
      ...s,
      size: s.size + (mods.size ?? 0) + extraSize,
      reserve: Number.isFinite(s.reserve) ? s.reserve + (mods.reserve ?? 0) : s.reserve,
      hip: s.hip * (mods.hip ?? 1),
      aimed: s.aimed * (mods.aimed ?? 1),
      raise: s.raise * (mods.raise ?? 1),
      rate: s.rate * (mods.rate ?? 1),
      damage: s.damage + (mods.damage ?? 0),
      fov: clamp(s.fov + (mods.fov ?? 0), 30, 62),
      kick: [s.kick[0] * kick, s.kick[1] * kick],
      range: (s.range ?? 0) + (mods.range ?? 0),
      reload: (s.reload ?? 1) * (mods.reload ?? 1),
    };
  }

  private spec(i = this.slot): Spec {
    if (i === 2) return this.modified({ ...eagleSpec(BASE_EAGLE), reserve: 42 }, buildMods("eagle", this.gunBuilds.eagle));
    if (i === 0) return this.modified(SPECS[0], buildMods("k4", this.gunBuilds.k4), this.has("mag") * 10);
    return this.modified(SPECS[1], buildMods("p2", this.gunBuilds.p2));
  }

  /** Starts a normal run from the chosen hour. */
  begin(n: number, training = false) {
    this.training = training;
    this.world.useTrainingRange(training);
    this.score = 0;
    this.taken = {};
    this.frags = 2;
    this.streak = 0;
    this.slot = 0;
    this.hasCarbine = this.hasPistol = this.hasEagle = true;
    this.ammo = [...SPECS.map((_s, i) => ({ mag: this.spec(i).size, reserve: this.training ? Infinity : this.spec(i).reserve })), { mag: this.spec(2).size, reserve: this.training ? Infinity : this.spec(2).reserve }];
    this.eagle = legacyEagle(this.gunBuilds.eagle);
    this.clearDropped();
    this.enter(n);
  }

  beginTraining() {
    this.begin(1, true);
  }

  get trainingBotSettings() {
    return { enabled: this.botEnabled, moving: this.botMoving, speed: this.botSpeed, laneWidth: this.botLaneWidth };
  }
  get trainingWeaponSlot() {
    return this.slot;
  }

  openTrainingArmory() {
    if (!this.training || !this.view.stationNear || this.shown.paused) return;
    this.input.active = false;
    this.input.release();
    this.input.uncapture();
    this.audio.hush(true);
    this.set({ paused: true, armory: true });
  }

  closeTrainingArmory() {
    if (!this.shown.armory) return;
    this.input.active = true;
    this.input.capture();
    this.audio.wake();
    this.audio.hush(false);
    this.last = performance.now();
    this.sample.wait = 0.5;
    this.set({ paused: false, armory: false });
  }

  equipTrainingWeapon(slot: 0 | 1 | 2) {
    if (!this.training) return;
    this.slot = slot;
    this.cool = 0;
    this.bloom = 0;
    this.vm.reset(slot);
    this.refreshArmoryReadout();
  }

  refillTrainingSupplies() {
    if (!this.training) return;
    for (let slot=0;slot<3;slot++) this.ammo[slot] = { mag: this.spec(slot).size, reserve: Infinity };
    this.frags = 8;
    this.player.hp = this.maxHp;
    this.refreshArmoryReadout();
  }

  private refreshArmoryReadout() {
    const ammo = this.ammo[this.slot];
    this.view.mag = ammo.mag;
    this.view.size = this.spec().size;
    this.view.reserve = ammo.reserve;
    this.view.weapon = this.weaponName(this.slot);
    this.view.frags = this.frags;
    this.view.hp = this.player.hp;
    this.view.maxHp = this.maxHp;
    this.set({ armory: true });
  }

  setTrainingBotEnabled(enabled: boolean) {
    if (!this.training) return;
    this.botEnabled = enabled;
    if (this.trainingBot) {
      this.trainingBot.soldier.show(enabled);
      if (enabled) this.updateTrainingBot(0);
    }
    this.set({ armory: true });
  }

  setTrainingBotMoving(moving: boolean) {
    if (!this.training) return;
    this.botMoving = moving;
    this.set({ armory: true });
  }

  setTrainingBotSpeed(speed: number) {
    if (!this.training) return;
    this.botSpeed = clamp(speed, 0.2, 5);
    this.set({ armory: true });
  }

  setTrainingBotLaneWidth(width: number) {
    if (!this.training) return;
    this.botLaneWidth = clamp(width, 1, 10);
    this.set({ armory: true });
  }

  /** Same level again with the score it was entered with. */
  retry() {
    this.score = this.startScore;
    this.streak = 0;
    this.slot = 0;
    this.hasCarbine = this.hasPistol = this.hasEagle = true;
    this.eagle = legacyEagle(this.gunBuilds.eagle);
    this.frags = Math.max(this.frags, 2 + this.has("frags") * 2);
    this.ammo = [...SPECS.map((_s, i) => ({ mag: this.spec(i).size, reserve: this.training ? Infinity : this.spec(i).reserve })), { mag: this.spec(2).size, reserve: this.training ? Infinity : this.spec(2).reserve }];
    this.clearDropped();
    this.enter(this.level.n);
  }

  /** Takes an upgrade and moves on to the next level. */
  advance(id: Upgrade["id"] | null) {
    if (id) this.taken[id] = this.has(id) + 1;
    const a = this.ammo[0];
    a.mag = this.spec(0).size;
    a.reserve = Math.max(a.reserve, SPECS[0].reserve);
    this.ammo[1].mag = this.spec(1).size;
    this.hasCarbine = this.hasPistol = true;
    if (this.hasEagle) {
      const e = this.ammo[2];
      const need = Math.min(this.spec(2).size - e.mag, e.reserve);
      if (need > 0) {
        e.mag += need;
        e.reserve -= need;
      }
    }
    this.frags = Math.max(Math.min(this.frags + 1, 4), 2 + this.has("frags") * 2);
    this.enter(this.level.n + 1);
  }

  private enter(n: number) {
    this.audio.wake();
    const l = (this.level = levelAt(n));
    const p = this.player;
    const { start } = this.world;
    this.clearDropped();
    this.startScore = this.score;
    this.kills = this.heads = this.shots = this.landed = 0;
    this.untouched = true;
    this.clock = this.chain = this.chainT = this.slow = this.endT = 0;
    this.ended = "";
    this.waiting = this.training ? 0 : l.total;
    if (this.training) {
      this.showTrainingTargets();
      this.setTrainingStationVisible(true);
    } else {
      if (this.trainingRoot) this.trainingRoot.visible = false;
      this.setTrainingStationVisible(false);
    }
    this.spawnIn = 0.2;
    this.cool = this.bloom = this.climb = this.climbTo = this.drift = this.driftTo = this.trauma = 0;
    this.hurtK = this.shock = this.flash = this.roll = this.fall = 0;
    this.fade = 1;
    this.sorties.length = 0;
    this.jet.visible = false;
    this.hornT = rand(9, 24);
    for (const c of this.cast) c.model.group.visible = false;
    for (const q of this.nades) this.retire(q);
    this.fx.clear();
    this.world.restock();
    this.blend = null;
    this.nvg = l.dark;
    this.nvgAnim = this.nvg ? 1 : 0;
    this.nvgT = 9;
    U.uNvg.value = l.dark ? 1 : 0;
    p.boost = 1 + this.has("feet") * 0.08;
    p.place(start.x, start.z, start.yaw);
    p.hp = this.maxHp;
    p.eye(this.squad.eye);
    this.squad.begin(l);
    this.light(l.env);
    this.vm.reset(this.slot);
    this.vm.root.visible = true;
    this.held = false;
    this.input.release();
    this.input.active = true;
    this.input.capture();
    this.view.arcs.length = 0;
    this.audio.hush(false);
    this.audio.play("deploy", { gain: 0.55, bus: "ui" });
    if (l.dark) this.audio.play("nvgOn", { delay: 0.5 });
    if (n > load().reached) store({ reached: n });
    this.set({ phase: "play", paused: false, training: this.training, armory: false, level: l, report: null });
    this.emit({ type: "level", level: l });
  }

  pause() {
    if (this.shown.phase !== "play" || this.shown.paused || this.ended) return;
    this.input.active = false;
    this.input.release();
    this.input.uncapture();
    this.audio.hush(true);
    this.set({ paused: true });
  }

  resume() {
    if (!this.shown.paused) return;
    this.held = false;
    this.input.active = true;
    this.input.capture();
    this.audio.wake();
    this.audio.hush(false);
    this.last = performance.now();
    this.sample.wait = 0.5;
    this.set({ paused: false, armory: false });
  }

  private get maxHp() {
    return 100 + this.has("plate") * 25;
  }

  private keep() {
    this.best = Math.max(this.best, this.score);
    store({ best: this.best });
  }

  private finish() {
    const won = this.ended === "won";
    const accuracy = this.shots ? this.landed / this.shots : 0;
    const bonus: Report["bonus"] = [];
    if (won) {
      bonus.push({ text: `Level ${this.level.n} cleared`, points: 250 * this.level.n });
      if (this.shots > 0) bonus.push({ text: `Accuracy ${Math.round(accuracy * 100)}%`, points: Math.round((accuracy * 500) / 10) * 10 });
      if (this.untouched) bonus.push({ text: "Not hit once", points: 500 });
      for (const b of bonus) this.score += b.points;
    }
    const record = this.score > this.best && this.score > 0;
    this.keep();
    const pool = UPGRADES.filter((u) => this.has(u.id) < u.max);
    const choices: Upgrade[] = [];
    while (won && choices.length < 3 && pool.length) choices.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
    this.input.active = false;
    this.input.release();
    this.input.uncapture();
    this.set({
      phase: won ? "clear" : "over",
      best: this.best,
      report: {
        level: this.level,
        kills: this.kills,
        heads: this.heads,
        accuracy,
        seconds: Math.round(this.clock),
        bonus,
        score: this.score,
        best: this.best,
        record,
        next: won ? levelAt(this.level.n + 1) : null,
        choices,
      },
    });
  }

  /* -------------------------------------------------------------- one frame of play */

  private play(real: number) {
    const { player: p, input, squad, vm, world, fx, audio } = this;
    let dt = real;
    if (this.slow > 0) {
      this.slow -= real;
      dt *= lerp(1, 0.26, smooth(0, 0.4, this.slow));
    }
    // ended (last enemy down, or the player down): the end screen is only
    // endT away, but until then the player must not be able to walk, look,
    // or shoot — otherwise they ghost around an empty yard in slow-mo
    const live = this.shown.phase === "play" && !this.ended;
    input.poll(real);
    if (live) this.turn(real);
    else input.takeLook();
    if (this.ended) {
      input.moveX = input.moveY = 0;
      input.sprint = false;
      input.dropEdges();
    }

    const s = this.spec();
    const reloading = vm.clipName === s.clips[0] || vm.clipName === s.clips[1];
    // Sprinting cancels *toggled* aim the moment sprint starts (COD-style), but a
    // physically held RMB breaks the sprint instead — the old "no ADS while the
    // sprint flag is up" rule meant ADS pressed mid-sprint only engaged in the
    // frames where sprinting flickered off (grounded/busy edges), i.e. jumping.
    const sprintEdge = input.sprint && !this.sprintHeld;
    this.sprintHeld = input.sprint;
    if (sprintEdge && p.ads > 0.35 && !input.rmbHeld) input.dropAim();
    const wantAimRaw = live && input.aim && (!vm.busy || vm.clipName === "inspect");
    // Hold aim through brief signal drops (button chatter, event quirks, busy blips):
    // a 1-frame drop sawtooths the zoom and gun up/down; a 120ms tail hides inside the ramp-down.
    this.aimGrace = wantAimRaw ? 0.12 : Math.max(0, this.aimGrace - real);
    const wantAim = wantAimRaw || this.aimGrace > 0;
    p.update(dt, input, world.phys, { wantAim, busy: input.fire || vm.clipName === "melee" || vm.clipName === "nvgOn" || vm.clipName === "nvgOff", ready: s.raise, moveScale: movementMultiplier(this.slot === 0 ? "k4" : this.slot === 1 ? "p2" : "eagle", this.gunBuilds[this.slot === 0 ? "k4" : this.slot === 1 ? "p2" : "eagle"]) });
    this.camera(dt, s);
    if (live) this.handle(dt, s, reloading);

    // the squad
    this.clock += this.ended ? 0 : dt;
    squad.engaged = live && !this.ended && this.clock > 2.6;
    squad.zoom = lerp(1, 0.62, p.ads);
    this.reinforce(dt);
    squad.update(dt);
    this.updateTrainingBot(dt);
    if (this.nvg || this.level.mix.marksman) this.lasers();

    this.fly(dt);
    this.burn(dt);
    this.sortie(dt);
    if (live) this.scavenge();

    vm.update({
      dt,
      time: U.uTime.value,
      speed: p.speed,
      stride: p.stride,
      sprint: p.sprinting,
      ads: p.ads,
      nvg: this.nvgAnim,
      grounded: p.grounded,
      slide: p.slide > 0,
      crouched: p.crouched,
      lookX: this.lookX,
      lookY: this.lookY,
      strafe: input.moveX,
      fov: this.cam.fov,
      empty: this.ammo[this.slot].mag === 0,
      aspect: this.cam.aspect,
    });
    if (!p.sprinting && vm.held.weapon.laser && live) this.pointerBeam();
    fx.update(dt);
    world.update(dt, this.eye, true);

    // Health creeps back only after 6 quiet seconds (any hit restarts the
    // clock via hurt()): a slow ease-in, a modest mid-recovery rate, and a
    // long taper near full — enemy chips are 1-4 hp, so anything faster than
    // ~9 hp/s would erase a burst before the fight is even over.
    p.sinceHurt += dt;
    if (live && p.sinceHurt > 6 && p.hp < this.maxHp) {
      const missing = 1 - p.hp / this.maxHp;
      const ramp = clamp((p.sinceHurt - 6) / 2, 0, 1);
      const rate = (2 + 7 * missing) * (0.25 + 0.75 * ramp);
      p.hp = Math.min(this.maxHp, p.hp + rate * dt);
    }
    const frail = clamp(1 - p.hp / (this.maxHp * 0.5), 0, 1);
    this.look.low = damp(this.look.low, live ? frail : 1, 5, dt);
    this.hurtK = damp(this.hurtK, frail * 0.75, 2.6, dt);
    this.shock = damp(this.shock, 0, 2.6, dt);
    this.flash = damp(this.flash, 0, 9, dt);
    this.fade = damp(this.fade, 0, 2.6, real);
    this.nvgT += dt;
    // goggle flip: ~1s down, ~0.95s up, synced to the hand clips in the viewmodel
    this.nvgAnim = clamp(this.nvgAnim + (this.nvg ? dt / 1.0 : -dt / 0.95), 0, 1);
    U.uNvg.value = this.nvgAnim;
    this.chainT -= dt;
    if (live && frail > 0.25) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.beatT = lerp(0.95, 0.6, frail);
        audio.play("heart", { gain: 0.35 + frail * 0.5, bus: "ui" });
      }
    }
    this.hornT -= dt;
    if (this.hornT <= 0) {
      this.hornT = rand(45, 90);
      audio.play("horn", { at: { x: -40, y: 20, z: -70 }, gain: 1.6, echo: 0.6 });
    }

    this.cam.getWorldDirection(this.dir);
    audio.listen(this.eye, this.dir);
    this.heat = damp(this.heat, this.ended ? 0.1 : clamp(0.24 + squad.alive * 0.05 + (this.sinceShot < 3 ? 0.25 : 0) + (p.sinceHurt < 3 ? 0.2 : 0) + frail * 0.2, 0, 1), 1.2, dt);
    audio.update(real, live ? frail : 0.5, this.heat);

    if (this.ended && this.shown.phase === "play") {
      this.endT -= real;
      if (this.endT <= 0) this.finish();
    }
    this.report(dt, s, reloading);
  }

  /** Keeps hostiles coming until the level's count is used up. */
  private reinforce(dt: number) {
    const { squad, level } = this;
    if (this.ended || this.training) return;
    const alive = squad.alive;
    squad.last = this.waiting === 0 && alive <= 2;
    if (this.waiting > 0) {
      this.spawnIn -= dt;
      const room = Math.min(level.crowd, 2 + Math.floor(this.clock / 9) + (level.n > 2 ? 1 : 0) + Math.floor(Math.max(0, level.n - 6) / 3));
      if (alive < room && this.spawnIn <= 0) {
        squad.spawn(squad.draft());
        this.waiting--;
        this.spawnIn = level.pace * rand(0.6, 1.4) * (alive < 2 ? 0.45 : 1);
      }
    } else if (alive === 0) this.win();
  }

  private win() {
    this.ended = "won";
    this.endT = 2.5;
    this.slow = 1.25;
    this.audio.play("clear", { gain: 0.6, delay: 0.55, bus: "ui" });
  }

  /* -------------------------------------------------------------- looking */

  private turn(dt: number) {
    const { player: p, input } = this;
    let [yaw, pitch] = input.takeLook();
    const zoom = lerp(1, 0.58, p.ads);
    yaw *= zoom;
    pitch *= zoom;
    const aiming = input.aim;
    if (aiming && !this.wasAiming) this.snap = 0.2;
    this.wasAiming = aiming;
    this.snap -= dt;
    // thumbs and arrow keys get a little help holding a target, a mouse does not
    if (input.touch || input.keyLook) {
      const t = this.nearest();
      if (t) {
        const k = 1 - t.off / t.cone;
        yaw *= 1 - 0.42 * k;
        pitch *= 1 - 0.42 * k;
        const busy = input.fire || Math.abs(yaw) + Math.abs(pitch) > 1e-4 || Math.abs(input.moveX) > 0.2;
        const pull = this.snap > 0 ? 13 : busy ? (aiming ? (input.touch ? 5.2 : 3.4) : input.touch ? 3.0 : 2.2) * k : 0;
        const g = 1 - Math.exp(-pull * dt);
        yaw += t.yaw * g;
        pitch += t.pitch * g;
      }
    }
    // pulling down against recoil uses up the climb first
    if (pitch < 0 && this.climbTo > 0) {
      const use = Math.min(this.climbTo, -pitch);
      this.climbTo -= use;
      this.climb = Math.max(0, this.climb - use);
      pitch += use;
    }
    this.lookX = yaw;
    this.lookY = pitch;
    p.yaw = wrapAngle(p.yaw + yaw);
    p.pitch = clamp(p.pitch + pitch, -1.45, 1.45);
  }

  private nearest() {
    let best: { yaw: number; pitch: number; off: number; cone: number } | null = null;
    const eye = this.eye;
    const yaw = this.player.yaw + this.drift;
    const pitch = this.player.pitch + this.climb;
    for (const e of this.squad.enemies) {
      if (!e.alive || !e.sees) continue;
      const c = e.chest;
      const dx = c.x - eye.x;
      const dy = c.y - eye.y;
      const dz = c.z - eye.z;
      const d = Math.hypot(dx, dz);
      if (d > 48) continue;
      const y = wrapAngle(Math.atan2(-dx, -dz) - yaw);
      const q = Math.atan2(dy, d) - pitch;
      const off = Math.hypot(y, q);
      const cone = Math.atan(0.8 / d) + (this.snap > 0 ? 0.13 : 0.065) + (this.input.touch ? 0.045 : 0);
      if (off < cone && (!best || off < best.off)) best = { yaw: y, pitch: q, off, cone };
    }
    return best;
  }

  private camera(dt: number, s: Spec) {
    const { player: p, cam } = this;
    this.sinceShot += dt;
    if (this.sinceShot > 0.1) {
      this.climbTo = damp(this.climbTo, 0, 7, dt);
      this.driftTo = damp(this.driftTo, 0, 7, dt);
    }
    this.climb = damp(this.climb, this.climbTo, 34, dt);
    this.drift = damp(this.drift, this.driftTo, 34, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const k = this.trauma * this.trauma * (this.calm ? 0.3 : 1);
    const t = U.uTime.value;
    const gunId = this.slot === 0 ? "k4" : this.slot === 1 ? "p2" : "eagle";
    const scopeSway = scopeInstalled(gunId, this.gunBuilds[gunId]) ? 0.0018 * p.ads : 0;
    const bob = this.calm ? 0 : clamp(p.speed / 4.4, 0, 1.5) * (p.grounded && p.slide <= 0 ? 1 : 0) * (1 - p.ads * 0.92);
    const ph = p.stride * TAU;

    p.eye(this.eye);
    if (this.ended === "lost") {
      this.fall = Math.min(1, this.fall + dt * 1.5);
      const f = this.fall * this.fall;
      this.eye.y = lerp(this.eye.y, p.pos.y + 0.24, f);
    }
    this.eye.y += -Math.abs(Math.cos(ph)) * 0.02 * bob;
    cam.position.copy(this.eye);
    this.roll = damp(this.roll, -this.input.moveX * 0.008 * (1 - p.ads) + (p.slide > 0 ? 0.05 : 0), 9, dt);
    // the head reacts to the flip: glance down toward the mount and roll a touch
    // into the supporting hand, peaking mid-swing and settling as the tubes land
    const nvgSwing = this.nvgAnim > 0.001 && this.nvgAnim < 0.999 ? Math.sin(Math.PI * this.nvgAnim) : 0;
    const nvgPitch = -0.05 * nvgSwing;
    const nvgYaw = (this.nvg ? 0.014 : -0.01) * nvgSwing;
    const nvgRoll = (this.nvg ? -0.016 : 0.012) * nvgSwing;
    cam.rotation.set(
      p.pitch + this.climb + nvgPitch + k * 0.07 * Math.sin(t * 47) + Math.cos(ph * 2) * 0.0016 * bob + Math.sin(t * 1.4) * scopeSway,
      p.yaw + this.drift + nvgYaw + k * 0.06 * Math.sin(t * 39 + 2) + Math.cos(t * 1.1) * scopeSway,
      this.roll + nvgRoll + k * 0.05 * Math.sin(t * 43 + 4) + Math.sin(ph) * 0.0022 * bob + this.fall * this.fall * 1.05,
      "YXZ",
    );
    const wide = clamp(1.2 / cam.aspect, 1, 1.55);
    const base = this.fovBase + (p.sprinting ? 4 : 0) + (p.slide > 0 ? 5 : 0);
    const want = (2 * Math.atan(Math.tan((base * DEG) / 2) * wide)) / DEG;
    const near = (2 * Math.atan(Math.tan((s.fov * DEG) / 2) * lerp(1, wide, 0.6))) / DEG;
    const a = p.ads * p.ads * (3 - 2 * p.ads);
    const fov = lerp(damp(cam.fov, want, 9, dt), near, a > 0.001 ? a : 0);
    if (Math.abs(fov - cam.fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  /* -------------------------------------------------------------- weapon handling */

  private handle(dt: number, s: Spec, reloading: boolean) {
    const { input, vm, audio, player: p } = this;
    const a = this.ammo[this.slot];
    this.cool -= dt;
    this.bloom = damp(this.bloom, 0, 7, dt);
    if (p.sprinting) this.ready = 0.17;
    else this.ready -= dt;

    if (input.took("nvg")) this.goggles();
    if (input.took("strike")) this.call();
    const cycle = (from: number) => {
      let next = from;
      do {
        next = (next + 1) % 3;
      } while (!this.owned(next));
      return next;
    };
    if (input.took("pickup")) {
      if (this.training && this.view.stationNear) this.openTrainingArmory();
      else this.tryPickup();
      return;
    }
    const pick = input.took("swap") ? cycle(this.slot) : input.took("primary") && this.owned(0) ? 0 : input.took("sidearm") && this.owned(1) ? 1 : input.took("eagle") && this.owned(2) ? 2 : -1;
    if (pick >= 0 && pick !== this.slot && vm.clipName !== "frag" && vm.clipName !== "nvgOn" && vm.clipName !== "nvgOff" && vm.swap(pick)) {
      this.slot = pick;
      this.cool = 0.34;
      this.bloom = 0;
      audio.play("cloth", { gain: 0.6 });
      return;
    }
    if (input.took("melee") && (!vm.busy || reloading || vm.clipName === "inspect")) {
      vm.play("melee");
      this.cool = 0.5;
    }
    if (input.took("frag")) {
      if (this.frags <= 0) audio.play("dry", { gain: 0.4 });
      else if (!vm.busy || vm.clipName === "inspect") {
        this.frags--;
        vm.play("frag");
      }
    }
    if (input.took("inspect") && !vm.busy && p.ads < 0.1) vm.play("inspect");
    if (input.took("reload")) this.reload();

    const pull = input.fire;
    const fresh = pull && !this.held;
    this.held = pull;
    // firing interrupts a reload while the old magazine is still in
    if (fresh && reloading && a.mag > 0 && vm.progress < 0.18) vm.stop();
    const idle = !vm.busy || vm.clipName === "inspect";
    const again = s.auto || fresh || (input.touch && this.cool < -0.09);
    if (pull && idle && this.ready <= 0 && this.cool <= 0 && again) {
      if (vm.clipName === "inspect") vm.stop();
      if (a.mag > 0) {
        // keep the cadence honest when frames are long
        for (let i = 0; i < 3 && this.cool <= 0 && a.mag > 0; i++) {
          this.cool = Math.max(this.cool, -dt) + s.rate;
          this.fire(s, a);
          if (!s.auto) break;
        }
      } else if (fresh) {
        audio.play("dry", { gain: 0.6 });
        this.cool = 0.2;
        this.reload();
      }
    }
    if (a.mag === 0 && idle && this.cool < -0.12) this.reload();
  }

  private reload() {
    const s = this.spec();
    const a = this.ammo[this.slot];
    if (a.mag >= s.size || a.reserve <= 0 || (this.vm.busy && this.vm.clipName !== "inspect")) return;
    this.input.dropAim();
    this.vm.play(a.mag === 0 ? s.clips[1] : s.clips[0], () => {}, (1 + this.has("hands") * 0.25) / (s.reload ?? 1));
  }

  /** Moments inside weapon animations. */
  private cue(c: Cue) {
    const { audio } = this;
    if (c === "magIn") {
      audio.play("magIn", { gain: 0.6 });
      const a = this.ammo[this.slot];
      const n = Math.min(this.spec().size - a.mag, a.reserve);
      a.mag += n;
      a.reserve -= n;
    } else if (c === "strike") this.stab();
    else if (c === "throw") {
      audio.play("swing", { gain: 0.6 });
      this.cam.getWorldDirection(this.dir);
      const v = this.dir.clone().multiplyScalar(15.5);
      v.y += 3.1;
      v.x += this.player.vel.x * 0.6;
      v.z += this.player.vel.z * 0.6;
      this.toss(this.eye.clone().addScaledVector(this.dir, 0.45), v, 2.3, false);
    } else audio.play(c, { gain: c === "swing" ? 0.7 : 0.5 });
  }

  private spread(s: Spec) {
    const p = this.player;
    const hip = s.hip * (p.crouched ? 0.74 : 1) * (1 + clamp(p.speed / 4.4, 0, 1.3) * 0.5) * (p.grounded ? 1 : 1.9) + this.bloom * 1.9;
    return lerp(hip, s.aimed + this.bloom * 0.24, smooth(0.45, 0.98, p.ads)) * DEG;
  }

  private fire(s: Spec, a: { mag: number }) {
    const { vm, fx, audio, player: p } = this;
    a.mag--;
    this.shots++;
    this.rounds++;
    this.sinceShot = 0;
    const cone = this.spread(s) * Math.sqrt(Math.random());
    const turn = Math.random() * TAU;
    const d = new THREE.Vector3(Math.cos(turn) * Math.tan(cone), Math.sin(turn) * Math.tan(cone), -1).normalize().applyQuaternion(this.cam.quaternion);
    const muzzle = vm.spot("muzzle", new THREE.Vector3());
    this.trace(this.eye, d, muzzle, s.damage * (1 + this.has("power") * 0.15), s.auto ? this.rounds % 3 === 0 : true, s.range ?? 0);

    const steady = Math.pow(0.7, this.has("steady")) * (p.crouched ? 0.82 : 1) * lerp(1, 0.78, p.ads);
    this.climbTo += s.kick[0] * DEG * steady * rand(0.85, 1.15);
    // drift wanders in a slow pattern that can be learned, plus a little noise
    this.driftTo += s.kick[1] * DEG * steady * (Math.sin(this.rounds * 0.55) + rand(-0.6, 0.6));
    this.bloom = Math.min(1.5, this.bloom + (s.auto ? 0.16 : 0.42));
    this.trauma = Math.min(1, Math.max(this.trauma, 0.16));
    vm.kick(p.ads);
    const gunId = this.slot === 0 ? "k4" : this.slot === 1 ? "p2" : "eagle";
    const silenced = buildSuppressed(gunId, this.gunBuilds[gunId]) || (this.slot === 0 && this.carbine.barrel === "suppressor") || (this.slot === 1 && this.pistol.barrel === "suppressor") || (this.slot === 2 && this.eagle.barrel === "suppressor");
    audio.play(s.sound, { gain: silenced ? 0.34 : 0.72, rate: rand(0.97, 1.03), echo: silenced ? 0.12 : 0.42, muffled: silenced ? 0.5 : 0 });
    for (const e of this.squad.enemies) if (e.alive && e.pos.distanceTo(p.pos) < (silenced ? 18 : 55)) e.hearShot(silenced);
    if (a.mag > 0 && a.mag <= 5) audio.play("dry", { gain: 0.16 + (5 - a.mag) * 0.04, rate: 1.3 });
    fx.flash(0, muzzle, this.nvg ? 9 : silenced ? 13 : 26);
    if (this.rounds % 2 === 0) fx.haze(muzzle, d);
    const right = this.a.set(1, 0, 0).applyQuaternion(this.cam.quaternion);
    const v = right.clone().multiplyScalar(rand(1.7, 2.7)).addScaledVector(d, rand(-0.6, 0.2));
    v.y += rand(1.1, 2);
    v.add(p.vel);
    fx.drop(vm.spot("port", this.b), v);
  }

  private trainingHit(o: THREE.Vector3, d: THREE.Vector3, max: number): TrainingHit | null {
    let nearest: TrainingHit | null = null;
    for (const target of this.trainingTargets) {
      const nx = Math.sin(target.yaw), nz = Math.cos(target.yaw);
      const denominator = d.x * nx + d.z * nz;
      if (Math.abs(denominator) < 1e-6) continue;
      const t = ((target.x - o.x) * nx + (target.z - o.z) * nz) / denominator;
      if (t <= 0 || t >= max || (nearest && t >= nearest.t)) continue;
      const xHit = o.x + d.x * t, yHit = o.y + d.y * t, zHit = o.z + d.z * t;
      const localX = (xHit - target.x) * Math.cos(target.yaw) - (zHit - target.z) * Math.sin(target.yaw);
      if (Math.abs(localX) > target.width / 2 || yHit < target.bottom || yHit > target.top) continue;
      nearest = { ...target, t, xHit, yHit, zHit };
    }
    return nearest;
  }

  /** Follows one bullet to whatever it meets. */
  private trace(o: THREE.Vector3, d: THREE.Vector3, from: THREE.Vector3, damage: number, streak: boolean, range = 0) {
    const { world, squad, fx, audio } = this;
    const h = world.phys.cast(o.x, o.y, o.z, d.x, d.y, d.z, 140);
    const wall = h ? { t: h.t, nx: h.nx, ny: h.ny, nz: h.nz, box: h.box } : null;
    const max = wall ? wall.t : 140;
    const target = this.training ? this.trainingHit(o, d, max) : null;
    const bot = this.training && this.botEnabled ? this.trainingBot : null;
    const botHit = bot ? bot.soldier.hit(o, d, max) : null;
    const botFirst = !!botHit && (!target || botHit.t < target.t);
    const targetFirst = !!target && !botFirst;
    const hit = squad.hit(o, d, botFirst ? botHit!.t : targetFirst ? target!.t : max);
    const end = new THREE.Vector3();
    if (hit?.blocked) {
      // round sparks off the shield plate: no damage, bearer barely flinches
      end.copy(o).addScaledVector(d, hit.t);
      fx.spark(end, d);
      audio.play("hitMetal", { at: end, gain: 0.85, rate: rand(1.5, 1.9) });
      hit.e.jolt(d, 0.45);
    } else if (hit) {
      end.copy(o).addScaledVector(d, hit.t);
      const far = hit.t > 45 * (1 + range / 100) ? 0.8 : 1;
      const multiplier = hit.multiplier ?? (hit.zone === "head" ? HEAD : hit.zone === "limb" ? LIMB : hit.zone === "legs" ? LEGS : 1);
      this.landed++;
      this.wound(hit.e, damage * far * multiplier, hit.zone, hit.joint, end, d, "shot");
    } else if (botFirst && botHit && bot) {
      end.copy(o).addScaledVector(d, botHit.t);
      this.landed++;
      bot.motion.jolt.addScaledVector(d, -0.045);
      fx.strike(end, d, false);
      audio.play("hitBody", { at: end, gain: 0.38, rate: rand(0.92, 1.08) });
      this.emit({ type: "hit", kill: false, head: botHit.zone === "head" });
    } else if (target) {
      end.set(target.xHit, target.yHit, target.zHit);
      this.landed++;
      fx.strike(end, d, false);
      audio.play("hitWood", { at: end, gain: 0.35, rate: rand(0.9, 1.1) });
      this.emit({ type: "hit", kill: false, head: target.yHit > target.bottom + 1.04 });
    } else {
      const c = squad.corpse(o, d, max);
      end.copy(o).addScaledVector(d, c ? c.t : max);
      if (c) {
        c.e.shove(c.joint, this.a.copy(d).multiplyScalar(2.6));
        fx.strike(end, d, false);
      } else if (wall) {
        const surface = wall.box?.surface ?? "concrete";
        fx.impact(end.x, end.y, end.z, wall.nx, wall.ny, wall.nz, surface, wall.box);
        audio.play(surface === "metal" ? "hitMetal" : surface === "wood" ? "hitWood" : "hitStone", { at: end, gain: 0.55, rate: rand(0.9, 1.1) });
        if (Math.random() < 0.12 && surface !== "wood") audio.play("ricochet", { at: end, gain: 0.45 });
        this.puncture(wall.box, damage, true);
      }
    }
    if (streak) fx.tracer(from, end, false);
  }

  /** Enemy rounds that missed still hit something. */
  private stray(from: THREE.Vector3, d: THREE.Vector3) {
    const h = this.world.phys.cast(from.x, from.y, from.z, d.x, d.y, d.z, 90);
    const end = this.a.copy(from).addScaledVector(d, h ? h.t : 90);
    this.fx.tracer(from, end, true);
    if (!h) return;
    const surface = h.box?.surface ?? "concrete";
    this.fx.impact(end.x, end.y, end.z, h.nx, h.ny, h.nz, surface, h.box);
    if (Math.random() < 0.6) this.audio.play(surface === "metal" ? "hitMetal" : surface === "wood" ? "hitWood" : "hitStone", { at: end, gain: 0.4 });
    this.puncture(h.box, 14, false);
  }

  private stab() {
    this.cam.getWorldDirection(this.dir);
    const p = this.player;
    let best: Enemy | null = null;
    let near = 2.5;
    for (const e of this.squad.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - p.pos.x;
      const dz = e.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < near && (dx * this.dir.x + dz * this.dir.z) / (d || 1) > 0.55) {
        near = d;
        best = e;
      }
    }
    if (!best) return;
    this.trauma = Math.min(1, this.trauma + 0.35);
    const c = best.chest.clone();
    this.audio.play("hitBody", { gain: 0.9 });
    this.wound(best, 150, "body", 6, c, this.dir.clone(), "melee");
  }

  private goggles() {
    // MW-style wear/take-off: gun dips, left hand flips the goggles (~1s, no firing meanwhile)
    if (this.vm.busy) return;
    this.nvg = !this.nvg;
    this.nvgT = 0;
    this.vm.play(this.nvg ? "nvgOn" : "nvgOff");
    this.audio.play(this.nvg ? "nvgOn" : "nvgOff");
  }

  /* -------------------------------------------------------------- damage */

  private wound(e: Enemy, damage: number, zone: HitZone, joint: number, p: THREE.Vector3, d: THREE.Vector3, how: How) {
    if (!e.alive) return;
    e.hp -= damage;
    // Legged: a hit low enough to drop the soldier (lethal, or under 30%
    // health) knocks him down instead of killing him — he fights on from
    // the ground with his sidearm until actually finished.
    if (how === "shot" && zone === "legs" && !e.downed && e.hp < e.max * 0.3) {
      this.fx.strike(p, d, false);
      this.audio.play("hitBody", { at: p, gain: 0.8 });
      e.jolt(d, 1.7);
      e.enterDowned();
      this.audio.play("cloth", { at: e.pos, gain: 0.7 });
      this.emit({ type: "hit", kill: false, head: false });
      this.audio.play("tick", { gain: 0.42, bus: "ui" });
      const lines = [{ text: "Legged — last stand", points: 25 }];
      this.score += 25;
      this.emit({ type: "score", lines });
      return;
    }
    const dead = e.hp <= 0;
    if (how === "shot" || how === "melee") {
      const plated = e.kind === "heavy" && !dead;
      if (plated) this.fx.spark(p, d);
      else this.fx.strike(p, d, dead);
      this.audio.play(plated ? "hitMetal" : "hitBody", { at: p, gain: plated ? 0.5 : 0.8 });
      e.jolt(d, e.kind === "heavy" ? 0.5 : 1.7);
    }
    this.emit({ type: "hit", kill: dead, head: zone === "head" });
    this.audio.play("tick", { gain: 0.42, bus: "ui" });
    if (!dead) return;

    const push = d.clone().multiplyScalar(how === "shot" ? 5.2 : how === "melee" ? 6 : 9);
    push.y += how === "shot" ? 0.9 : how === "melee" ? 1.4 : 5;
    this.squad.kill(e, joint, push, how !== "shot" && how !== "melee");
    // Spawn the pickup at the moment of elimination, including the final kill;
    // delaying this until scavenging can miss the end-of-level update entirely.
    if (!e.weaponDropped) {
      e.weaponDropped = true;
      e.tactical.releaseWeapon();
      this.dropEnemyWeapon(e);
    }
    this.audio.play("kill", { gain: 0.5, bus: "ui", delay: 0.03 });

    const lines = [{ text: NAMES[e.kind], points: TRAITS[e.kind].points }];
    if (e.downed) lines.push({ text: "Last stand ended", points: 50 });
    this.kills++;
    if (zone === "head") {
      this.heads++;
      lines.push({ text: "Headshot", points: 50 });
      this.audio.play("head", { gain: 0.35, bus: "ui" });
    }
    if (how === "melee") lines.push({ text: "Close quarters", points: 60 });
    if (how === "barrel") lines.push({ text: "Barrel kill", points: 60 });
    const far = e.pos.distanceTo(this.player.pos);
    if (how === "shot" && far > 32) lines.push({ text: `Long shot, ${Math.round(far)} m`, points: 40 });
    this.chain = this.chainT > 0 ? this.chain + 1 : 1;
    this.chainT = 3.4;
    if (this.chain > 1) {
      const m = MEDALS[this.chain] ?? [`${this.chain} in a row`, 200];
      lines.push({ text: m[0], points: m[1] });
    }
    for (const l of lines) this.score += l.points;
    this.emit({ type: "score", lines });

    if (how !== "strike" && this.streak < this.need) {
      this.streak++;
      if (this.streak >= this.need) {
        this.audio.play("radio", { gain: 0.6, bus: "ui" });
        this.emit({ type: "toast", text: "Air strike ready", tone: "good" });
      }
    }
  }

  private get need() {
    return 7 - this.has("strike") * 2;
  }

  private hurt(damage: number, from: THREE.Vector3) {
    const p = this.player;
    if (this.training || this.ended || this.shown.phase !== "play") return;
    if (this.input.touch) damage *= 0.8;
    p.hp -= damage;
    p.sinceHurt = 0;
    this.untouched = false;
    this.hurtK = Math.min(1, this.hurtK + 0.22 + damage * 0.012);
    this.trauma = Math.min(1, this.trauma + 0.16 + damage * 0.008);
    this.climbTo += rand(-0.004, 0.009);
    this.driftTo += rand(-0.007, 0.007);
    this.audio.play("hurt", { gain: clamp(0.4 + damage * 0.02, 0.4, 1), bus: "ui" });
    const arcs = this.view.arcs;
    const same = arcs.find((a) => Math.hypot(a.x - from.x, a.z - from.z) < 1.5);
    if (same) same.life = 1;
    else {
      arcs.push({ x: from.x, z: from.z, life: 1 });
      if (arcs.length > 5) arcs.shift();
    }
    if (p.hp <= 0) this.die();
  }

  private die() {
    this.player.hp = 0;
    this.ended = "lost";
    this.endT = 2.1;
    this.slow = 0.9;
    this.input.release();
    this.vm.swap(this.slot);
    this.audio.play("bodyFall", { gain: 0.9, delay: 0.35 });
    this.audio.play("fail", { gain: 0.6, delay: 0.3, bus: "ui" });
  }

  /* -------------------------------------------------------------- explosives */

  private blast(p: THREE.Vector3, o: { radius: number; damage: number; how: How; mine: boolean; size: number; walls: boolean }) {
    const { fx, audio, squad, world } = this;
    const { phys } = world;
    fx.explode(p, o.size);
    audio.play("boom", { at: p, gain: 1.6 * o.size, rate: rand(0.9, 1.08), echo: 0.8 });
    const y = p.y + 0.35;
    const eye = this.eye;
    const d = Math.hypot(eye.x - p.x, eye.y - 0.5 - p.y, eye.z - p.z);
    const near = clamp(1 - d / (o.radius * 3), 0, 1);
    this.trauma = Math.min(1, this.trauma + near * 0.95);
    this.shock = Math.max(this.shock, clamp(1 - d / (o.radius * 1.4), 0, 1));
    this.flash = Math.max(this.flash, near * near * (this.nvg ? 0.7 : 0.22));
    if (d < o.radius * 1.3) audio.stun(clamp(1.1 - d / (o.radius * 1.3), 0, 1));
    if (d < o.radius && (!o.walls || phys.sees(p.x, y, p.z, eye.x, eye.y - 0.35, eye.z))) {
      const k = Math.pow(1 - d / o.radius, 0.75);
      this.hurt(o.mine ? Math.min(75, o.damage * 0.4 * k) : Math.min(80, o.damage * 0.55 * k), p);
    }
    for (const e of squad.enemies) {
      if (!e.visible) continue;
      const c = e.chest;
      const r = Math.hypot(c.x - p.x, (c.y - p.y) * 0.5, c.z - p.z);
      if (r > o.radius) continue;
      const out = new THREE.Vector3(c.x - p.x, 0, c.z - p.z).normalize();
      if (!e.alive) {
        e.shove(6, out.multiplyScalar(2.6 * (1 - r / o.radius)));
        continue;
      }
      if (o.walls && !phys.sees(p.x, y, p.z, c.x, c.y, c.z)) continue;
      if (o.mine) this.wound(e, o.damage * Math.pow(1 - r / o.radius, 0.6), "body", 6, c.clone(), out, o.how);
    }
    for (const b of world.barrels) {
      if (!b.alive) continue;
      const r = Math.hypot(b.x - p.x, b.z - p.z);
      if (r < o.radius * 0.62) this.ignite(b, rand(0.06, 0.24), o.mine);
    }
  }

  /** barrels the player set off, so the kills count */
  private credit = new Set<Barrel>();

  private ignite(b: Barrel, fuse: number, mine: boolean) {
    b.hp = 0;
    b.fuse = b.fuse < 0 ? fuse : Math.min(b.fuse, fuse);
    if (mine) this.credit.add(b);
  }

  private puncture(box: Box | null, damage: number, mine: boolean) {
    if (!box || box.tag < 1000) return;
    const b = this.world.barrels[box.tag - 1000];
    if (!b?.alive) return;
    b.hp -= damage;
    if (mine) this.credit.add(b);
    if (b.hp <= 0) this.ignite(b, 0.05, mine);
    else if (b.fuse < 0) b.fuse = 2.6;
  }

  private burn(dt: number) {
    for (const b of this.world.barrels) {
      if (!b.alive || b.fuse < 0) continue;
      b.fuse -= dt;
      if (Math.random() < dt * 26) {
        this.fx.puff(b.x + rand(-0.15, 0.15), 0.9, b.z + rand(-0.15, 0.15), rand(-0.3, 0.3), rand(1, 2.2), rand(-0.3, 0.3), { life: rand(0.3, 0.6), size: [0.25, 0.7], color: [7, 2.8, 0.7], cell: 6 + ((Math.random() * 2) | 0), glow: 0.95, spin: rand(-3, 3) });
        this.fx.puff(b.x, 1.3, b.z, rand(-0.2, 0.2), 1.6, rand(-0.2, 0.2), { life: 1.3, size: [0.3, 1.4], color: [0.12, 0.11, 0.1], alpha: 0.5, cell: (Math.random() * 4) | 0, spin: rand(-1, 1) });
        this.fx.flash(1, this.a.set(b.x, 1.4, b.z), 16);
      }
      if (b.fuse > 0) continue;
      this.world.spend(b);
      this.blast(new THREE.Vector3(b.x, 0.45, b.z), { radius: 6.6, damage: 260, how: "barrel", mine: this.credit.delete(b), size: 1.15, walls: true });
      this.world.refreshShadows();
    }
  }

  private toss(from: THREE.Vector3, v: THREE.Vector3, fuse: number, hostile: boolean) {
    const n = this.nades.find((q) => !q.live);
    if (!n) return;
    n.live = true;
    n.hostile = hostile;
    n.fuse = fuse;
    n.v.copy(v);
    n.spin = rand(6, 12);
    n.mesh.position.copy(from);
    n.mesh.visible = true;
  }

  private retire(n: Nade) {
    n.live = false;
    n.mesh.visible = false;
  }

  private fly(dt: number) {
    const { phys } = this.world;
    for (const n of this.nades) {
      if (!n.live) continue;
      const p = n.mesh.position;
      n.fuse -= dt;
      n.v.y -= 9.8 * dt;
      const sp = n.v.length();
      if (sp > 0.02) {
        const d = this.a.copy(n.v).divideScalar(sp);
        const h = phys.cast(p.x, p.y, p.z, d.x, d.y, d.z, sp * dt + 0.045);
        if (h) {
          p.addScaledVector(d, Math.max(0, h.t - 0.045));
          const into = n.v.x * h.nx + n.v.y * h.ny + n.v.z * h.nz;
          n.v.x -= h.nx * into * 1.42;
          n.v.y -= h.ny * into * 1.42;
          n.v.z -= h.nz * into * 1.42;
          n.v.multiplyScalar(h.ny > 0.5 ? 0.7 : 0.82);
          if (into < -1) this.audio.play("bounce", { at: p, gain: clamp(-into * 0.12, 0.15, 0.8) });
          if (h.ny > 0.5 && Math.abs(into) < 0.8) n.v.y = 0;
          n.spin *= 0.6;
        } else p.addScaledVector(n.v, dt);
      }
      p.y = Math.max(p.y, 0.032);
      n.mesh.rotation.x += n.spin * dt * Math.min(1, sp * 0.3);
      n.mesh.rotation.z += n.spin * 0.6 * dt * Math.min(1, sp * 0.3);
      if (n.fuse <= 0) {
        this.retire(n);
        this.blast(p.clone(), { radius: 6.4, damage: n.hostile ? 130 : 230, how: "frag", mine: !n.hostile, size: 1, walls: true });
      }
    }
  }

  /** Marks the aimed spot for a bombing run. */
  private call() {
    if (this.streak < this.need) {
      this.audio.play("dry", { gain: 0.4 });
      this.emit({ type: "toast", text: `Air strike in ${this.need - this.streak} more ${this.need - this.streak === 1 ? "kill" : "kills"}`, tone: "plain" });
      return;
    }
    this.streak = 0;
    this.cam.getWorldDirection(this.dir);
    const d = this.dir;
    const h = this.world.phys.cast(this.eye.x, this.eye.y, this.eye.z, d.x, d.y, d.z, 60);
    const flat = Math.hypot(d.x, d.z) || 1;
    // never closer than 11 m, so it cannot land on the caller
    const reach = clamp((h ? h.t : 34) * flat, 11, 44) / flat;
    const yaw = this.player.yaw;
    this.sorties.push({ t: 0, x: this.eye.x + d.x * reach, z: this.eye.z + d.z * reach, dx: Math.cos(yaw), dz: -Math.sin(yaw), sent: 0 });
    this.audio.play("radio", { gain: 0.7, bus: "ui" });
    this.audio.play("jet", { gain: 0.95, delay: 0.25 });
    this.emit({ type: "toast", text: "Air strike inbound", tone: "good" });
  }

  private sortie(dt: number) {
    const DROP = 2.05;
    for (let i = this.sorties.length - 1; i >= 0; i--) {
      const s = this.sorties[i];
      s.t += dt;
      const run = (s.t - DROP) * 210;
      this.jet.visible = Math.abs(run) < 420;
      this.jet.position.set(s.x + s.dx * run, 52, s.z + s.dz * run);
      this.jet.rotation.set(0, Math.atan2(-s.dx, -s.dz), 0);
      if (this.jet.visible)
        this.fx.puff(this.jet.position.x - s.dx * 7.5, 52, this.jet.position.z - s.dz * 7.5, 0, 0, 0, { life: 0.09, size: [2.6, 0.6], color: [9, 4.6, 1.8], cell: 5, glow: 1 });
      // target smoke, so it is clear where to not be
      if (s.t < DROP + 0.4 && Math.random() < dt * 30)
        this.fx.puff(s.x + rand(-0.2, 0.2), 0.2, s.z + rand(-0.2, 0.2), rand(-0.3, 0.3), rand(1, 2.4), rand(-0.3, 0.3), { life: 1.8, size: [0.4, 2.2], color: [0.85, 0.16, 0.08], alpha: 0.7, cell: (Math.random() * 4) | 0, drag: 0.6, spin: rand(-1, 1) });
      while (s.sent < 7 && s.t > DROP + s.sent * 0.12) {
        const k = (s.sent - 3) * 3.7;
        const x = s.x + s.dx * k + rand(-0.8, 0.8);
        const z = s.z + s.dz * k + rand(-0.8, 0.8);
        const y = Math.min(6, this.world.phys.floor(x, z, 0.2, 9));
        s.sent++;
        this.blast(new THREE.Vector3(x, y + 0.2, z), { radius: 6.4, damage: 520, how: "strike", mine: true, size: 1.25, walls: false });
      }
      if (s.t > DROP + 2.2) {
        this.sorties.splice(i, 1);
        this.jet.visible = false;
      }
    }
  }

  /* -------------------------------------------------------------- odds and ends */

  /** Loadout currently carried in a slot. */
  private loadout(slot: number): CarbineLoadout | PistolLoadout | EagleLoadout {
    return slot === 0 ? this.carbine : slot === 1 ? this.pistol : this.eagle;
  }

  /** Drop one weapon with its current ammunition and complete attachment set. */
  private dropWeapon(slot: number, at: THREE.Vector3, ammo = this.ammo[slot], loadout = this.loadout(slot), build?: GunBuilds[keyof GunBuilds]) {
    const gun = slot === 0 ? "k4" : slot === 1 ? "p2" : "eagle";
    const extras = build ? visualsFor(gun, build) : {};
    const weapon = slot === 0 ? buildCarbine(loadout as CarbineLoadout, extras) : slot === 1 ? buildPistol(loadout as PistolLoadout, extras) : buildEagle(loadout as EagleLoadout, extras);
    const root = weapon.root;
    root.rotation.set(0, Math.random() * TAU, Math.PI / 2);
    root.position.copy(at);
    root.position.y += 0.04;
    this.scene.add(root);
    const item = { root, slot, loadout, ...(build ? { build } : {}), mag: ammo.mag, reserve: ammo.reserve };
    this.dropped.push(item);
    return item;
  }

  private dropEnemyWeapon(e: Enemy) {
    // Match the NPC's currently visible weapon (officer sidearm or downed
    // last-stand sidearm included), keeping its actual attachments and ammo.
    const slot = e.equippedSlot;
    const loadout = slot === 0 ? e.carbine : slot === 1 ? e.pistol : e.eagle;
    this.dropWeapon(slot, e.pos, { ...e.equippedAmmo }, loadout);
  }

  private clearDropped() {
    for (const d of this.dropped) this.scene.remove(d.root);
    this.dropped.length = 0;
  }

  private weaponName(slot: number, loadout = this.loadout(slot)) {
    return slot === 0 ? carbineLabel(loadout as CarbineLoadout) : slot === 1 ? pistolLabel(loadout as PistolLoadout) : loadoutLabel(loadout as EagleLoadout);
  }

  private weaponShortName(slot: number) {
    return slot === 0 ? "Kessary K4" : slot === 1 ? "Kessary P2" : "Desert Eagle";
  }

  private attachmentDetail(slot: number, loadout: CarbineLoadout | PistolLoadout | EagleLoadout) {
    const label = this.weaponName(slot, loadout);
    const split = label.indexOf(" · ");
    return split < 0 ? "" : label.slice(split + 3);
  }

  private nearestDrop() {
    const p = this.player.pos;
    let nearest: (typeof this.dropped)[number] | null = null;
    let distance = 2.1;
    for (const d of this.dropped) {
      const n = Math.hypot(d.root.position.x - p.x, d.root.position.z - p.z);
      if (n < distance) { nearest = d; distance = n; }
    }
    return nearest;
  }

  private tryPickup() {
    const d = this.nearestDrop();
    if (!d) return;
    const oldSlot = this.slot;
    const replacingHeld = d.slot === oldSlot;
    const replacingStored = !replacingHeld && this.owned(d.slot);
    const oldLoadout = this.loadout(d.slot);
    const oldName = this.weaponName(d.slot, oldLoadout);
    const pickedName = this.weaponName(d.slot, d.loadout);
    const yaw = this.player.yaw;
    const at = this.player.pos.clone();
    at.x += Math.sin(yaw) * 0.7;
    at.z += Math.cos(yaw) * 0.7;

    // Fill an empty weapon slot without sacrificing the gun in the player's hands.
    // If the picked class is already carried, replace that exact copy; only drop
    // the held weapon when the pickup is a duplicate of the weapon currently held.
    if (replacingHeld) {
      this.dropWeapon(oldSlot, at, { ...this.ammo[oldSlot] }, this.loadout(oldSlot), this.gunBuilds[oldSlot === 0 ? "k4" : oldSlot === 1 ? "p2" : "eagle"]);
    } else if (replacingStored) {
      const atDrop = d.root.position.clone();
      atDrop.x += 0.18;
      this.dropWeapon(d.slot, atDrop, { ...this.ammo[d.slot] }, oldLoadout, this.gunBuilds[d.slot === 0 ? "k4" : d.slot === 1 ? "p2" : "eagle"]);
    }

    this.scene.remove(d.root);
    this.dropped.splice(this.dropped.indexOf(d), 1);
    this.setOwned(d.slot, true);
    this.ammo[d.slot] = { mag: d.mag, reserve: d.reserve };
    if (d.slot === 0) {
      this.carbine = d.loadout as CarbineLoadout;
      this.gunBuilds = { ...this.gunBuilds, k4: { ...(d.build ?? {}) } };
      this.vm.setCarbine(this.carbine, d.build ? visualsFor("k4", d.build) : {});
    } else if (d.slot === 1) {
      this.pistol = d.loadout as PistolLoadout;
      this.gunBuilds = { ...this.gunBuilds, p2: { ...(d.build ?? {}) } };
      this.vm.setPistol(this.pistol, d.build ? visualsFor("p2", d.build) : {});
    } else {
      this.eagle = d.loadout as EagleLoadout;
      this.gunBuilds = { ...this.gunBuilds, eagle: { ...(d.build ?? {}) } };
      this.vm.setEagle(this.eagle, d.build ? visualsFor("eagle", d.build) : {});
    }
    this.slot = d.slot;
    if (!this.vm.swap(d.slot)) this.vm.reset(d.slot);
    this.cool = 0.34;
    this.bloom = 0;
    this.audio.play("pickup", { gain: 0.6, bus: "ui" });
    const toast = replacingHeld ? `${pickedName} picked up — ${oldName} dropped` : replacingStored ? `${pickedName} picked up — ${oldName} replaced` : `${pickedName} added to your loadout`;
    this.emit({ type: "toast", text: toast, tone: "plain" });
  }

  /** Walking over the fallen refills the carbine. */
  private scavenge() {
    const p = this.player.pos;
    for (const e of this.squad.enemies) {
      if (e.alive || !e.visible || e.deadFor < 0.35) continue;
      if (!e.weaponDropped) {
        e.weaponDropped = true;
        this.dropEnemyWeapon(e);
      }
      if (!e.loot) continue;
      const c = e.chest;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 1.7 || Math.abs(c.y - p.y) > 1.4) continue;
      e.loot = false;
      const a = this.ammo[0];
      const n = Math.min(SPECS[0].cap - a.reserve, e.kind === "heavy" ? 60 : 24);
      const frag = Math.random() < 0.16 && this.frags < 4 + this.has("frags") * 2;
      if (n <= 0 && !frag) continue;
      a.reserve += n;
      if (frag) this.frags++;
      this.audio.play("pickup", { gain: 0.55, bus: "ui" });
      this.emit({ type: "toast", text: [n > 0 ? `${n} rounds` : "", frag ? "1 frag" : ""].filter(Boolean).join(", "), tone: "plain" });
    }
  }

  private beam(o: THREE.Vector3, d: THREE.Vector3, c: [number, number, number], w = 0.007) {
    const h = this.world.phys.cast(o.x, o.y, o.z, d.x, d.y, d.z, 70);
    const end = this.b.copy(o).addScaledVector(d, h ? h.t : 70);
    this.fx.laser(o, end, c, w);
    if (h) this.fx.puff(end.x - d.x * 0.03, end.y - d.y * 0.03, end.z - d.z * 0.03, 0, 0, 0, { life: 0.03, size: [0.09, 0.09], color: [c[0] * 2, c[1] * 2, c[2] * 2], cell: 4, glow: 1 });
  }

  /** Infrared from their rifles through the goggles, and the marksman's red dot settling on you. */
  private lasers() {
    for (const e of this.squad.enemies) {
      if (!e.alive) continue;
      const { muzzle, aimDir } = e;
      if (e.kind === "marksman" && e.settling) {
        const to = this.a.copy(this.eye).addScaledVector(aimDir, -0.6);
        to.y -= 0.22;
        this.fx.laser(muzzle, to, [5, 0.35, 0.18], 0.008);
        const k = 0.5 + Math.random() * 0.7;
        this.fx.puff(muzzle.x - aimDir.x * 0.4, muzzle.y + 0.08, muzzle.z - aimDir.z * 0.4, 0, 0, 0, { life: 0.03, size: [0.9 * k, 0.9 * k], color: [7, 6.4, 5.4], cell: 5, glow: 1 });
        this.fx.puff(muzzle.x - aimDir.x * 0.4, muzzle.y + 0.08, muzzle.z - aimDir.z * 0.4, 0, 0, 0, { life: 0.03, size: [3.4 * k, 3.4 * k], color: [3, 2.6, 2], cell: 13, glow: 1 });
      } else if (this.nvg && this.level.dark && e.kind !== "rusher") this.beam(muzzle, aimDir, [0.35, 4.5, 1.2]);
    }
  }

  /** The player's own infrared pointer. */
  private pointerBeam() {
    const o = this.vm.spot("laser", new THREE.Vector3());
    this.cam.getWorldDirection(this.dir);
    const h = this.world.phys.cast(this.eye.x, this.eye.y, this.eye.z, this.dir.x, this.dir.y, this.dir.z, 80);
    const t = h ? h.t : 80;
    const hit = this.squad.hit(this.eye, this.dir, t);
    const end = this.b.copy(this.eye).addScaledVector(this.dir, hit ? hit.t : t);
    this.fx.laser(o, end, [0.25, 3.2, 0.9], 0.0022);
    this.fx.puff(end.x - this.dir.x * 0.04, end.y - this.dir.y * 0.04, end.z - this.dir.z * 0.04, 0, 0, 0, { life: 0.03, size: [0.13, 0.13], color: [1.4, 11, 4], cell: 4, glow: 1 });
  }

  /** Publishes the numbers the heads-up display draws. */
  private report(dt: number, s: Spec, reloading: boolean) {
    const v = this.view;
    const p = this.player;
    const a = this.ammo[this.slot];
    const h = this.host.clientHeight || window.innerHeight;
    v.hp = p.hp;
    v.maxHp = this.maxHp;
    v.weapon = this.weaponName(this.slot);
    v.mag = a.mag;
    v.size = this.spec().size;
    v.reserve = a.reserve;
    v.frags = this.frags;
    v.kills = Math.min(this.streak, this.need);
    v.need = this.need;
    v.ready = this.streak >= this.need;
    v.left = this.waiting + this.squad.alive;
    v.stationNear = this.training && Math.hypot(p.pos.x - this.stationPosition.x, p.pos.z - this.stationPosition.z) <= 2.35;
    v.score = this.score;
    v.yaw = p.yaw;
    v.ads = p.ads;
    v.aiming = this.input.aim;
    v.nvg = this.nvg;
    v.gap = (Math.tan(this.spread(s)) / Math.tan((this.cam.fov * DEG) / 2)) * (h / 2) + 3;
    const off = p.sprinting || this.ended === "lost" || (this.vm.busy && this.vm.clipName !== "melee");
    v.cross = damp(v.cross, off ? 0 : 1 - smooth(0.15, 0.6, p.ads), 16, dt);
    v.reload = reloading ? this.vm.progress : -1;
    const captured = this.input.locked || this.input.free || this.input.touch || this.input.keyLook;
    const d = this.nearestDrop();
    const pickupMode = d ? d.slot === this.slot ? "swap" : this.owned(d.slot) ? "replace" : "add" : "add";
    v.pickup = d ? {
      weaponType: d.slot === 0 ? "rifle" : d.slot === 1 ? "pistol" : "eagle",
      name: this.weaponShortName(d.slot),
      detail: this.attachmentDetail(d.slot, d.loadout),
      mag: d.mag,
      reserve: d.reserve,
      drop: pickupMode === "add" ? "" : this.weaponShortName(d.slot),
      mode: pickupMode,
    } : null;
    v.hint = this.ended ? "" : !captured ? "click" : this.slot === 0 && a.mag === 0 && a.reserve === 0 ? "swap" : !reloading && a.mag <= v.size * 0.25 && a.reserve > 0 ? "reload" : "";
    for (let i = v.arcs.length - 1; i >= 0; i--) if ((v.arcs[i].life -= dt * 0.75) <= 0) v.arcs.splice(i, 1);
    v.threats.length = 0;
    for (const n of this.nades) {
      if (!n.live) continue;
      const q = n.mesh.position;
      const d = q.distanceTo(p.pos);
      if (d < 8.5 && (n.hostile || d < 5)) v.threats.push({ x: q.x, y: q.y, z: q.z, d });
    }
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    document.removeEventListener("visibilitychange", this.hidden);
    window.removeEventListener("pointermove", this.pointer);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.input.dispose();
    this.audio.dispose();
    for (const root of [this.trainingRoot, this.stationRoot]) {
      if (!root) continue;
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose();
          material.dispose();
        }
      });
      root.removeFromParent();
    }
    this.armorer?.soldier.body.removeFromParent();
    this.armorer?.soldier.gun.removeFromParent();
    this.armorer?.soldier.shield.removeFromParent();
    this.trainingBot?.soldier.body.removeFromParent();
    this.trainingBot?.soldier.gun.removeFromParent();
    this.trainingBot?.soldier.shield.removeFromParent();
    this.vm?.dispose();
    for (const cast of this.cast) cast.model.dispose();
    this.cast.length = 0;
    this.fx?.dispose();
    this.squad?.dispose();
    this.world?.dispose();
    this.post?.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
    this.canvas.remove();
    this.subs.clear();
    this.ears.clear();
    this.painters.clear();
  }
}

import * as THREE from "three";
import type { Audio } from "./audio";
import { BASE_EAGLE, eagleSpec, type EagleLoadout } from "./eagle";
import { carbineMods, pistolMods, type CarbineLoadout, type PistolLoadout } from "./gun-loadouts";
import type { Fx } from "./fx";
import type { EnemyKind, Level } from "./levels";
import { clamp, damp, lerp, pick, rand, Spring, wrapAngle } from "./math";
import type { Player } from "./player";
import { Soldier, type HitZone, type Motion, type Wardrobe } from "./soldier";
import type { World } from "./world";

const ENEMY_CARBINE: CarbineLoadout = { optic: "irons", barrel: "standard", mag: "standard", underbarrel: "none" };
const ENEMY_PISTOL: PistolLoadout = { optic: "irons", barrel: "standard", mag: "standard", grip: "standard" };

interface Traits {
  health: number;
  walk: number;
  run: number;
  /** preferred distance from the player */
  range: [number, number];
  burst: [number, number];
  gap: number;
  rest: [number, number];
  aim: number;
  damage: number;
  points: number;
}

export const TRAITS: Record<EnemyKind, Traits> = {
  rifle: { health: 1, walk: 1.9, run: 4.1, range: [9, 23], burst: [3, 6], gap: 0.108, rest: [0.75, 1.7], aim: 1, damage: 1, points: 100 },
  rusher: { health: 0.85, walk: 2.6, run: 5.3, range: [0, 5], burst: [1, 1], gap: 0.4, rest: [0.75, 1.05], aim: 1.7, damage: 3.6, points: 120 },
  marksman: { health: 0.8, walk: 1.7, run: 3.7, range: [22, 46], burst: [1, 1], gap: 0.3, rest: [2.4, 3.6], aim: 2.2, damage: 3.7, points: 150 },
  heavy: { health: 3.7, walk: 1.45, run: 2.1, range: [6, 16], burst: [12, 20], gap: 0.084, rest: [1.3, 2.3], aim: 0.72, damage: 0.95, points: 300 },
  // walks the player down behind a riot shield; frontal rounds spark off it
  shield: { health: 1.7, walk: 1.7, run: 2.7, range: [5, 12], burst: [3, 5], gap: 0.09, rest: [0.9, 1.6], aim: 0.85, damage: 1.1, points: 220 },
  // keeps distance and lobs frags at the player's position
  grenadier: { health: 1.05, walk: 1.8, run: 3.4, range: [14, 28], burst: [2, 3], gap: 0.16, rest: [1.2, 2.2], aim: 0.9, damage: 1, points: 180 },
  // elite duelist: best aim in the squad, dodges aside and relocates when shot
  officer: { health: 1.15, walk: 2.6, run: 4.6, range: [7, 16], burst: [4, 7], gap: 0.07, rest: [0.7, 1.2], aim: 1.55, damage: 1.15, points: 260 },
  // SMG sprayer who fires on the move at close range
  pointman: { health: 0.9, walk: 2.9, run: 4.8, range: [5, 12], burst: [5, 9], gap: 0.055, rest: [0.6, 1.1], aim: 0.8, damage: 0.75, points: 140 },
};

export class Enemy {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  kind: EnemyKind = "rifle";
  alive = false;
  hp = 0;
  max = 1;
  yaw = 0;
  /** seconds since this one last gave itself away by firing */
  quiet = 99;
  deadFor = 0;
  sees = false;
  /** still carrying ammunition the player can take */
  loot = false;
  /** Weapon loadouts carried by this enemy; the selected one follows its visible weapon. */
  carbine: CarbineLoadout = ENEMY_CARBINE;
  pistol: PistolLoadout = ENEMY_PISTOL;
  /** Knocked-down enemies lock one sidearm for their last stand and drop that same pistol. */
  eagle: EagleLoadout = BASE_EAGLE;
  private downedSlot: 1 | 2 = 2;
  /** Whether the equipped weapon has already been laid on the ground. */
  weaponDropped = false;
  private carbineAmmo = { mag: 30, reserve: 90 };
  private pistolAmmo = { mag: 15, reserve: 45 };
  private eagleAmmo = { mag: 7, reserve: 21 };
  private reloadT = 0;
  /** legged and fighting from the ground with a sidearm (last stand) */
  downed = false;
  private downedT = 0;
  /** preferred flank side relative to the player's facing (-1 left, 0 frontal, 1 right) */
  flank = 1;
  /** current burst is suppression: tight near-misses meant to pin the player down */
  private suppress = false;
  private walked = 0;
  private headOnly = false;
  private seen = 0;
  private unseen = 9;
  private pitch = 0;
  private crouch = 0;
  private aim = 0;
  private kick = 0;
  private path: number[] | null = null;
  private wp = 0;
  private goal = new THREE.Vector3();
  private hold = 0;
  private low = false;
  private think = Math.random() * 0.2;
  private burst = 0;
  private shotT = 0;
  private rest = 1;
  private charge = 0;
  private stuck = 0;
  private repath = 0;
  private fragT = rand(5, 9);
  /** grenadier's own lob cadence */
  private lobT = rand(4.5, 8);
  private jx = new Spring(170, 15);
  private jz = new Spring(170, 15);
  private m: Motion;

  constructor(readonly body: Soldier) {
    this.m = { pos: this.pos, vel: this.vel, yaw: 0, pitch: 0, crouch: 0, downed: 0, aim: 0, kick: 0, jolt: new THREE.Vector3() };
  }

  get equippedSlot() { return this.downed ? this.downedSlot : this.kind === "officer" ? 1 : 0; }
  get equippedAmmo() { return this.equippedSlot === 2 ? this.eagleAmmo : this.equippedSlot === 1 ? this.pistolAmmo : this.carbineAmmo; }

  spawn(kind: EnemyKind, x: number, y: number, z: number, yaw: number, health: number, carbine: CarbineLoadout, pistol: PistolLoadout) {
    this.kind = kind;
    this.carbine = carbine;
    this.pistol = pistol;
    const carbineSize = Math.round(30 + (carbineMods(carbine).size ?? 0));
    const pistolSize = Math.round(15 + (pistolMods(pistol).size ?? 0));
    this.carbineAmmo = { mag: Math.max(1, Math.round(rand(carbineSize * 0.45, carbineSize))), reserve: Math.round(rand(carbineSize, carbineSize * 3)) };
    this.pistolAmmo = { mag: Math.max(1, Math.round(rand(pistolSize * 0.45, pistolSize))), reserve: Math.round(rand(pistolSize, pistolSize * 3)) };
    this.eagle = BASE_EAGLE;
    const eagleSize = eagleSpec(this.eagle).size;
    this.eagleAmmo = { mag: Math.max(1, Math.round(rand(eagleSize * 0.45, eagleSize))), reserve: Math.round(rand(eagleSize, eagleSize * 3)) };
    this.reloadT = 0;
    this.weaponDropped = false;
    this.body.outfit(kind);
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.hp = this.max = health * TRAITS[kind].health;
    this.alive = true;
    this.loot = true;
    this.quiet = 99;
    this.deadFor = 0;
    this.sees = false;
    this.seen = 0;
    this.unseen = 9;
    this.crouch = this.aim = this.kick = this.charge = this.burst = 0;
    this.downed = false;
    this.downedT = 0;
    this.body.armPistol(false);
    this.flank = kind === "shield" ? 0 : Math.random() < 0.5 ? -1 : 1;
    this.suppress = false;
    this.path = null;
    this.hold = 0;
    this.lobT = rand(4.5, 8);
    this.rest = rand(0.2, 0.8);
    this.jx.reset();
    this.jz.reset();
    this.body.pose(this.m, 0.001);
  }

  get firing() {
    return this.burst > 0 || this.charge > 0;
  }

  hearShot(silenced: boolean) {
    if (!this.alive || this.sees) return;
    // A can keeps distant patrols from snapping to the shooter's position as quickly.
    this.unseen = Math.min(this.unseen, silenced ? 2.8 : 0.75);
    if (!silenced) this.rest = Math.min(this.rest, 0.2);
  }

  jolt(d: THREE.Vector3, k: number) {
    // whoever fired is no longer a secret
    this.unseen = Math.min(this.unseen, 0.8);
    this.jx.kick(d.x * k);
    this.jz.kick(d.z * k);
    // being shot spoils the aim
    this.rest = Math.max(this.rest, 0.18);
    if (this.kind !== "heavy" && this.kind !== "shield") {
      this.burst = 0;
      this.charge *= 0.5;
    }
    // officers always duck and relocate when shot
    if (this.kind === "officer") {
      this.low = true;
      this.hold = Math.min(this.hold, rand(0.1, 0.5));
    }
    if (Math.random() < 0.3) this.hold = Math.min(this.hold, 0.2);
    // under fire: get low and find better cover soon rather than standing in the open
    if (Math.random() < 0.5) this.low = true;
    this.hold = Math.min(this.hold, rand(0.3, 1.1));
  }

  /** Legged: draw one random sidearm for the last stand and retain it for the eventual drop. */
  enterDowned() {
    if (this.downed || !this.alive) return;
    this.downed = true;
    this.downedSlot = pick([1, 2] as const);
    this.hp = Math.max(this.hp, Math.round(this.max * 0.25));
    this.path = null;
    this.burst = 0;
    this.charge = 0;
    this.rest = rand(0.5, 0.9);
    if (this.downedSlot === 2) this.body.armEagle();
    else this.body.armPistol(true);
  }

  update(dt: number, w: Squad) {
    const t = TRAITS[this.kind];
    const { player, world, level } = w;
    const px = player.pos.x - this.pos.x;
    const pz = player.pos.z - this.pos.z;
    const dist = Math.hypot(px, pz);
    this.quiet += dt;
    this.rest -= dt;
    this.fragT -= dt;

    this.think -= dt;
    if (this.think <= 0) {
      this.think = rand(0.1, 0.18);
      const ey = this.pos.y + lerp(1.62, 1.08, this.crouch);
      const e = w.eye;
      const head = world.phys.sees(this.pos.x, ey, this.pos.z, e.x, e.y, e.z);
      const chest = world.phys.sees(this.pos.x, ey, this.pos.z, e.x, player.pos.y + (e.y - player.pos.y) * 0.62, e.z);
      this.sees = w.engaged && (head || chest);
      this.headOnly = head && !chest;
    }
    if (this.sees) {
      this.seen += dt;
      this.unseen = 0;
    } else {
      this.unseen += dt;
      if (this.unseen > 0.7) this.seen = Math.max(0, this.seen - dt * 2);
    }

    this.steer(dt, w, dist, t);

    // facing
    const alert = this.unseen < 1.6;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const want = alert || speed < 0.4 ? Math.atan2(-px, -pz) : Math.atan2(-this.vel.x, -this.vel.z);
    const turn = wrapAngle(want - this.yaw);
    this.yaw = wrapAngle(this.yaw + clamp(turn, -dt * 7.5, dt * 7.5));
    const run = speed > 3.2;
    const ready = (alert && !(run && this.kind !== "rusher" && this.kind !== "pointman")) || (this.hold > 0 && dist < 30);
    this.aim = damp(this.aim, ready ? 1 : 0, 8, dt);
    const ty = w.eye.y - 0.32 - (this.pos.y + lerp(1.45, 0.95, this.crouch));
    this.pitch = damp(this.pitch, alert ? Math.atan2(ty, Math.max(1, dist)) : 0, 9, dt);
    const wantCrouch = !this.downed && (this.low || (this.kind === "shield" && this.burst > 0));
    this.crouch = damp(this.crouch, wantCrouch && speed < 0.5 && !(alert && this.headOnly && this.kind !== "heavy") ? 1 : 0, 6, dt);
    this.kick = Math.max(0, this.kick - dt * 11);
    this.downedT = damp(this.downedT, this.downed ? 1 : 0, 7, dt);

    this.shoot(dt, w, dist, Math.abs(turn), t);

    // grenadiers lob on their own cadence, from working range
    if (this.kind === "grenadier" && !this.downed) {
      this.lobT -= dt;
      if (this.lobT <= 0) {
        this.lobT = rand(4.5, 8);
        if (this.sees && dist >= 9 && dist <= 36 && Math.random() < Math.max(0.65, level.frag)) w.lob(this);
      }
    }

    if (level.frag > 0 && this.fragT <= 0 && this.kind !== "rusher" && this.kind !== "grenadier" && !this.downed) {
      this.fragT = rand(6, 12);
      if (w.camped > 4 && dist > 8 && dist < 26 && Math.random() < level.frag) w.lob(this);
    }

    const m = this.m;
    m.yaw = this.yaw;
    m.pitch = this.pitch;
    m.crouch = this.crouch;
    m.downed = this.downedT;
    m.aim = this.aim;
    m.kick = this.kick;
    m.jolt.set(this.jx.step(dt), 0, this.jz.step(dt));
    this.body.detail(dist * (w.zoom ?? 1));
    this.body.pose(m, dt);
  }

  private steer(dt: number, w: Squad, dist: number, t: Traits) {
    const { world, player } = w;
    const nav = world.nav;
    this.repath -= dt;
    const rush = this.kind === "rusher" || (w.last && (this.kind !== "marksman" || dist > 24));
    // the last ones standing are marked, so nobody has to search the yard for them
    if (w.last) this.quiet = Math.min(this.quiet, 0.6);
    // shield bearers walk the player down frontally, then plant behind the shield
    const advance = this.kind === "shield" && dist > 8.5 && this.sees;
    if (this.downed) {
      this.path = null; // legged: going nowhere, fighting from the ground
    } else if (rush || advance) {
      if (this.repath <= 0 && (dist > 3 || !this.sees)) {
        this.repath = rand(0.35, 0.65);
        this.go(w, player.pos.x, player.pos.z);
      }
      if ((dist < 4.2 && this.sees) || (advance && dist < 9.5)) this.path = null;
    } else if (this.kind === "shield" && dist < 9 && this.sees) {
      this.path = null; // planted behind the shield at working range
    } else if (!this.path) {
      this.hold -= dt;
      // move on when idle, blind for a while, or crowded out of range
      if (this.hold <= 0 || (this.unseen > 2.5 && this.hold < 5) || dist < t.range[0] * 0.55) {
        const spot = w.spot(this, t.range);
        if (spot) this.go(w, spot[0], spot[1]);
        this.hold = this.kind === "officer" || this.kind === "pointman" ? rand(0.8, 1.9) : rand(2.2, 5.2);
        this.low = this.kind !== "heavy" && Math.random() < 0.55;
      }
    }

    let vx = 0;
    let vz = 0;
    if (this.path) {
      const x = this.path[this.wp * 2];
      const z = this.path[this.wp * 2 + 1];
      const dx = x - this.pos.x;
      const dz = z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.42) {
        this.wp++;
        if (this.wp * 2 >= this.path.length) this.path = null;
      } else {
        // pointmen spray on the move, so they keep their run speed in a fight
        const fighting = this.sees && this.seen > 0.35 && dist < 24 && this.kind !== "rusher" && this.kind !== "pointman";
        const s = (fighting ? t.walk : t.run) * w.level.speed;
        vx = (dx / d) * s;
        vz = (dz / d) * s;
      }
    }
    for (const o of w.enemies) {
      if (o === this || !o.alive || this.downed) continue;
      const dx = this.pos.x - o.pos.x;
      const dz = this.pos.z - o.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.15 && d > 1e-3) {
        vx += (dx / d) * (1.15 - d) * 3.4;
        vz += (dz / d) * (1.15 - d) * 3.4;
      }
    }
    this.vel.x = damp(this.vel.x, vx, 8, dt);
    this.vel.z = damp(this.vel.z, vz, 8, dt);
    const ox = this.pos.x;
    const oz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    world.phys.resolve(this.pos, 0.32, 1.75, 0.44);
    const f = world.phys.floor(this.pos.x, this.pos.z, 0.2, this.pos.y + 0.46);
    this.pos.y = f > this.pos.y ? damp(this.pos.y, f, 16, dt) : Math.max(f, this.pos.y - 6 * dt);
    this.walked += Math.hypot(this.vel.x, this.vel.z) * dt;
    if (this.walked > 1.15) {
      this.walked = 0;
      w.footstep(this, dist);
    }
    if (this.path) {
      const went = Math.hypot(this.pos.x - ox, this.pos.z - oz);
      this.stuck = went < dt * 0.5 ? this.stuck + dt : 0;
      if (this.stuck > 0.8) {
        this.stuck = 0;
        this.path = null;
        this.hold = 0;
        const k = nav.nearest(this.pos.x + rand(-0.6, 0.6), this.pos.z + rand(-0.6, 0.6));
        if (k >= 0 && !nav.ok[nav.at(this.pos.x, this.pos.z)]) {
          this.pos.x = nav.x(k);
          this.pos.z = nav.z(k);
        }
      }
    }
  }

  private go(w: Squad, x: number, z: number) {
    if (w.paths <= 0) return;
    w.paths--;
    this.goal.set(x, 0, z);
    this.path = w.world.nav.path(this.pos.x, this.pos.z, x, z);
    this.wp = 0;
  }

  get target() {
    return this.goal;
  }

  private shoot(dt: number, w: Squad, dist: number, off: number, t: Traits) {
    const reach = this.downed ? 26 : this.kind === "rusher" ? 10.5 : 70;
    const ammo = this.equippedAmmo;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const size = this.equippedSlot === 2 ? eagleSpec(this.eagle).size : this.equippedSlot === 1 ? Math.round(15 + (pistolMods(this.pistol).size ?? 0)) : Math.round(30 + (carbineMods(this.carbine).size ?? 0));
        const loaded = Math.min(size - ammo.mag, ammo.reserve);
        ammo.mag += loaded;
        ammo.reserve -= loaded;
      }
      return;
    }
    if (ammo.mag <= 0) {
      this.burst = 0;
      this.charge = 0;
      if (ammo.reserve > 0) this.reloadT = 1.35;
      return;
    }
    if (this.charge > 0) {
      // marksman: the laser settles, then the shot
      this.charge -= dt;
      const lost = !this.sees && this.unseen > 0.35;
      if (lost) {
        this.charge = 0;
        this.rest = rand(0.8, 1.4);
      } else if (this.charge <= 0) {
        this.fire(w, dist, t);
        this.rest = rand(t.rest[0], t.rest[1]);
      }
      return;
    }
    if (this.burst > 0) {
      this.shotT -= dt;
      if (this.shotT <= 0) {
        this.shotT += t.gap;
        this.burst--;
        this.fire(w, dist, t);
        if (this.burst === 0) this.rest = rand(t.rest[0], t.rest[1]) * w.tempo;
      }
      if (this.unseen > 0.5) this.burst = 0;
      return;
    }
    if (!this.sees || this.rest > 0 || this.seen < w.level.react || this.aim < 0.82 || off > 0.24 || dist > reach) return;
    if (!w.engaged || w.enemies.filter((e) => e.alive && e.firing).length >= w.level.shooters) return;
    if (this.kind === "marksman" && !this.downed) {
      this.charge = lerp(1.35, 0.85, clamp((w.level.n - 4) / 8, 0, 1));
      return;
    }
    if (this.downed) {
      // last stand: short pistol bursts from the ground, no suppression games
      this.suppress = false;
      this.burst = Math.round(rand(2, 4));
      this.shotT = 0;
      return;
    }
    // pinned target (only a head showing over cover, camping one spot, or
    // static at range): part of the time, lay down suppressive fire instead —
    // a longer burst spent cracking past the player's cover to force movement
    const pinned = this.headOnly || w.camped > 3 || (dist > 24 && w.player.speed < 1);
    this.suppress =
      pinned && this.kind !== "rusher" && this.kind !== "heavy" && this.kind !== "shield" && this.kind !== "officer" && Math.random() < 0.45;
    this.burst = Math.round(rand(t.burst[0], t.burst[1])) + (this.suppress ? Math.round(rand(3, 6)) : 0);
    this.shotT = 0;
  }

  private fire(w: Squad, dist: number, t: Traits) {
    const ammo = this.equippedAmmo;
    if (ammo.mag <= 0) return;
    ammo.mag--;
    this.quiet = 0;
    this.kick = 1;
    const p = w.player;
    let hit = w.level.aim * t.aim * clamp(1.28 - dist / (this.kind === "marksman" ? 160 : 36), 0.2, 1.15);
    hit *= p.slide > 0 ? 0.4 : p.speed > 5 ? 0.55 : p.speed > 2 ? 0.8 : 1;
    if (p.crouched) hit *= 0.82;
    if (this.headOnly) hit *= 0.6;
    hit *= clamp(this.seen / (w.level.react + 1.3), 0.25, 1);
    if (this.kind === "rusher") hit *= clamp(1.25 - dist / 11, 0.1, 1);
    if (this.kind === "pointman") hit *= clamp(1.15 - dist / 16, 0.25, 1);
    if (this.downed) hit *= 0.72; // seated and unsteady
    if (this.suppress) hit *= 0.22; // aimed at the cover, not the player — mostly near misses
    const landed = Math.random() < hit;
    const dmg = w.level.damage * t.damage * (this.kind === "rusher" ? clamp(1.3 - dist / 10, 0.3, 1) : 1) * (this.downed ? 0.8 : 1);
    w.shot(this, landed, this.suppress ? dmg * 0.7 : dmg, this.suppress);
  }

  /** Marksmen show a laser while they settle. */
  get settling() {
    return this.charge > 0;
  }
}

export interface SquadHooks {
  /** a round reached the player */
  hurt: (damage: number, from: THREE.Vector3, by: EnemyKind) => void;
  /** a round went past; strike whatever is behind */
  stray: (from: THREE.Vector3, dir: THREE.Vector3) => void;
  lob: (from: THREE.Vector3, vel: THREE.Vector3) => void;
}

/** Everyone hostile, plus what they know about the player. */
export class Squad {
  readonly enemies: Enemy[] = [];
  level!: Level;
  readonly eye = new THREE.Vector3();
  /** false during the opening seconds and once the player is down */
  engaged = false;
  /** seconds the player has stayed in one spot */
  camped = 0;
  /** few left: they stop hiding */
  last = false;
  /** burst spacing, shrinks as levels climb */
  tempo = 1;
  /** path searches allowed this frame */
  paths = 2;
  zoom = 1;
  private anchor = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(
    readonly scene: THREE.Scene,
    readonly world: World,
    readonly player: Player,
    private fx: Fx,
    private audio: Audio,
    private wardrobe: Wardrobe,
    private hooks: SquadHooks,
  ) {}

  get alive() {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  begin(level: Level) {
    this.level = level;
    this.tempo = clamp(1.12 - level.n * 0.05, 0.55, 1);
    this.clear();
  }

  clear() {
    for (const e of this.enemies) {
      e.alive = false;
      e.body.show(false);
      e.deadFor = 0;
    }
    this.camped = 0;
  }

  /** Fills a slot with a new hostile somewhere the player cannot see. */
  spawn(kind: EnemyKind) {
    let e = this.enemies.find((q) => !q.alive && !q.body.body.visible);
    if (!e && this.enemies.length >= 18) {
      // recycle the oldest body
      e = this.enemies.filter((q) => !q.alive).sort((a, b) => b.deadFor - a.deadFor)[0];
    }
    if (!e) {
      const s = new Soldier(this.wardrobe);
      this.scene.add(s.body, s.gun, s.shield);
      e = new Enemy(s);
      this.enemies.push(e);
    }
    const { phys, nav, spawns } = this.world;
    let best: [number, number] = spawns[0];
    let top = -Infinity;
    for (const s of spawns) {
      const d = Math.hypot(s[0] - this.eye.x, s[1] - this.eye.z);
      const visible = phys.sees(this.eye.x, this.eye.y, this.eye.z, s[0], 1.5, s[1]);
      let q = Math.random() * 16 - (visible ? 30 : 0) - (d < 15 ? 40 : 0) - Math.max(0, d - 34) * 0.5;
      for (const o of this.enemies) if (o.alive && Math.hypot(o.pos.x - s[0], o.pos.z - s[1]) < 3) q -= 6;
      if (q > top) {
        top = q;
        best = s;
      }
    }
    const k = nav.nearest(best[0] + rand(-1.2, 1.2), best[1] + rand(-1.2, 1.2));
    const x = nav.x(k);
    const z = nav.z(k);
    // Enemy weapons stay at their faction/model defaults; Gunsmith builds are player-only.
    e.spawn(kind, x, nav.y[k], z, Math.atan2(x - this.player.pos.x, z - this.player.pos.z), this.level.health, ENEMY_CARBINE, ENEMY_PISTOL);
    return e;
  }

  /** Scores a handful of random cells and returns the best firing position. */
  spot(e: Enemy, range: [number, number]): [number, number] | null {
    const { nav, phys, bounds } = this.world;
    const P = this.player.pos;
    let best: [number, number] | null = null;
    let top = -Infinity;
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * 6.283;
      const r = rand(range[0], range[1]);
      const x = clamp(P.x + Math.cos(a) * r, bounds.x0 + 0.6, bounds.x1 - 0.6);
      const z = clamp(P.z + Math.sin(a) * r, bounds.z0 + 0.6, bounds.z1 - 0.6);
      const k = nav.at(x, z);
      if (!nav.ok[k]) continue;
      const cx = nav.x(k);
      const cz = nav.z(k);
      const d = Math.hypot(cx - P.x, cz - P.z);
      if (d < range[0] * 0.8) continue;
      const clear = phys.sees(cx, nav.y[k] + 1.5, cz, this.eye.x, this.eye.y, this.eye.z);
      let q = Math.random() + (clear ? 3 : 0) + Math.min(nav.cover(k), 3) * 0.8 - Math.hypot(cx - e.pos.x, cz - e.pos.z) / 13;
      // flanks are welcome, the player's back is not
      const ahead = (-(cx - P.x) * Math.sin(this.player.yaw) - (cz - P.z) * Math.cos(this.player.yaw)) / (d || 1);
      q += ahead < -0.4 ? -1.3 : ahead < 0.55 ? 0.5 : 0;
      // each soldier works an assigned side, so pairs close into a pincer
      if (e.flank !== 0 && d > 1) {
        const ux = (cx - P.x) / d;
        const uz = (cz - P.z) / d;
        const sideDot = ux * Math.cos(this.player.yaw) - uz * Math.sin(this.player.yaw);
        q += e.flank * sideDot * 1.15;
      }
      for (const o of this.enemies) if (o !== e && o.alive && Math.hypot(o.target.x - cx, o.target.z - cz) < 3) q -= 2;
      if (q > top) {
        top = q;
        best = [cx, cz];
      }
    }
    return best;
  }

  shot(e: Enemy, landed: boolean, damage: number, supp = false) {
    const b = e.body;
    const from = b.muzzle;
    const dir = this.dir.subVectors(this.eye, from);
    const d = dir.length();
    dir.divideScalar(d);
    const muffled = e.sees ? 0 : 0.6;
    this.audio.play(e.equippedSlot === 2 ? "eagle" : e.kind === "rusher" ? "enemyShotgun" : e.kind === "marksman" ? "enemyLong" : "enemy", { at: from, gain: e.equippedSlot === 2 ? 0.82 : e.kind === "marksman" ? 1.3 : 0.95, rate: rand(0.95, 1.05) * (e.kind === "heavy" ? 0.88 : 1) * (e.downed ? 1.18 : 1) * (e.kind === "officer" ? 1.18 : e.kind === "grenadier" ? 0.92 : e.kind === "pointman" ? 1.12 : 1), echo: 0.4, muffled });
    this.fx.muzzle(from, b.aimDir, e.kind === "marksman" ? 1.4 : e.kind === "rusher" ? 1.25 : 1);
    if (landed) {
      const to = this.tmp.copy(this.eye).addScaledVector(dir, -0.4);
      to.y -= 0.3;
      this.fx.tracer(from, to, true);
      this.hooks.hurt(damage, e.pos, e.kind);
      return;
    }
    // pass close enough to be felt; suppression spends its rounds right at the cover
    const side = rand(supp ? 0.12 : 0.32, supp ? 0.5 : 1.25) * (Math.random() < 0.5 ? -1 : 1);
    const aim = this.tmp.copy(this.eye);
    aim.x += -dir.z * side;
    aim.z += dir.x * side;
    aim.y += rand(supp ? -0.28 : -0.5, supp ? 0.3 : 0.45);
    const near = aim.clone();
    if (supp) this.fx.tracer(from, near, true);
    aim.sub(from).normalize();
    this.audio.play("whizz", { at: near, gain: supp ? 0.95 : 0.55, rate: rand(0.85, 1.25) });
    this.hooks.stray(from, aim);
    if (e.kind === "rusher") {
      for (let i = 0; i < 3; i++) this.hooks.stray(from, aim.clone().add(new THREE.Vector3(rand(-0.06, 0.06), rand(-0.05, 0.05), rand(-0.06, 0.06))).normalize());
    }
  }

  footstep(e: Enemy, dist: number) {
    if (dist > 17) return;
    const s = this.world.phys.floorSurface;
    this.audio.play(s === "metal" ? "stepMetal" : s === "wood" ? "stepWood" : "stepStone", {
      at: e.pos,
      gain: e.kind === "heavy" ? 0.85 : 0.5,
      rate: e.kind === "heavy" ? 0.74 : rand(0.92, 1.08),
      muffled: e.sees ? 0 : 0.5,
    });
  }

  lob(e: Enemy) {
    const from = e.pos.clone();
    from.y += 1.7;
    const t = 1.15;
    const to = this.player.pos;
    const vel = new THREE.Vector3((to.x + rand(-1.5, 1.5) - from.x) / t, (to.y - from.y) / t + 0.5 * 9.8 * t, (to.z + rand(-1.5, 1.5) - from.z) / t);
    this.hooks.lob(from, vel);
    this.camped = 0;
  }

  /** Closest body along a ray. Frontal hits on a shield bearer's plate spark off instead. */
  hit(o: THREE.Vector3, d: THREE.Vector3, max: number): { e: Enemy; t: number; zone: HitZone; joint: number; blocked?: boolean } | null {
    let best: { e: Enemy; t: number; zone: HitZone; joint: number; blocked?: boolean } | null = null;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const limit = best ? best.t : max;
      const h = e.body.hit(o, d, limit);
      if (e.kind === "shield" && !e.downed) {  // a legged bearer has dropped the plate
        const fx = -Math.sin(e.yaw);
        const fz = -Math.cos(e.yaw);
        // plate sits ahead of the bearer's chest and hands, nudged to his left
        const cx = e.pos.x + fx * 0.55 + fz * 0.06;
        const cz = e.pos.z + fz * 0.55 - fx * 0.06;
        const denom = d.x * fx + d.z * fz;
        if (Math.abs(denom) > 1e-4) {
          const t = ((cx - o.x) * fx + (cz - o.z) * fz) / denom;
          if (t > 0 && t < limit && (!h || t < h.t + 0.08)) {
            const px = o.x + d.x * t - cx;
            const pz = o.z + d.z * t - cz;
            const lat = px * -fz + pz * fx;
            const vert = o.y + d.y * t - (e.pos.y + 0.82);
            if (Math.abs(lat) <= 0.32 && Math.abs(vert) <= 0.56) {
              best = { e, t, zone: "body", joint: 1, blocked: true };
              continue;
            }
          }
        }
      }
      if (h) best = { e, ...h };
    }
    return best;
  }

  /** Same test against the fallen, so they react to stray rounds. */
  corpse(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    let best: { e: Enemy; t: number; joint: number } | null = null;
    for (const e of this.enemies) {
      if (e.alive || !e.body.body.visible || e.deadFor > 13) continue;
      const h = e.body.hit(o, d, best ? best.t : max);
      if (h) best = { e, t: h.t, joint: h.joint };
    }
    return best;
  }

  kill(e: Enemy, joint: number, push: THREE.Vector3, wide = false) {
    e.alive = false;
    e.deadFor = 0;
    e.body.collapse(e.vel, joint, push, wide ? 1 : 0);
    this.audio.play("bodyFall", { at: e.pos, gain: 0.8, delay: 0.42, rate: e.kind === "heavy" ? 0.8 : 1 });
  }

  update(dt: number) {
    this.player.eye(this.eye);
    this.paths = 2;
    if (this.anchor.distanceToSquared(this.player.pos) > 9) {
      this.anchor.copy(this.player.pos);
      this.camped = 0;
    } else this.camped += dt;
    let bodies = 0;
    for (const e of this.enemies) if (!e.alive && e.body.body.visible) bodies++;
    for (const e of this.enemies) {
      if (e.alive) e.update(dt, this);
      else if (e.body.body.visible) {
        e.deadFor += dt * (bodies > 7 ? 3 : 1);
        if (e.deadFor > 14) {
          e.body.sink(dt * 0.4);
          if (e.deadFor > 16) e.body.show(false);
        }
        e.body.tumble(dt, this.world.phys);
      }
    }
  }

  /** Picks a kind using the level's weights. */
  draft(): EnemyKind {
    const mix = Object.entries(this.level.mix) as [EnemyKind, number][];
    let r = Math.random() * mix.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of mix) if ((r -= w) <= 0) return k;
    return pick(mix)[0];
  }
}

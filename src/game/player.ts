import * as THREE from "three";
import type { Input } from "./input";
import { clamp, damp, lerp } from "./math";
import type { Physics, Surface } from "./physics";

const RADIUS = 0.34;
const STAND = 1.8;
const LOW = 1.15;

export interface PlayerEvents {
  step: (s: Surface, loud: number) => void;
  land: (speed: number) => void;
  jump: () => void;
  slide: () => void;
}

/** Walking, sprinting, sliding, jumping and climbing for the player's body. */
export class Player {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  hp = 100;
  sinceHurt = 99;
  crouched = false;
  sprinting = false;
  grounded = true;
  slide = 0;
  /** 0 to 1, how far the sights are up */
  ads = 0;
  /** walk cycle, one unit per two steps */
  stride = 0;
  speed = 0;
  /** movement multiplier from upgrades */
  boost = 1;
  /** smoothed eye height above the feet */
  eyeH = 1.66;
  private lift = 0;
  private stepAt = 0;
  private slideDir = new THREE.Vector3();
  private slideCool = 0;

  constructor(private ev: PlayerEvents) {}

  place(x: number, z: number, yaw: number) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.hp = 100;
    this.sinceHurt = 99;
    this.crouched = this.sprinting = false;
    this.grounded = true;
    this.slide = this.ads = this.lift = 0;
    this.eyeH = 1.66;
  }

  eye(out: THREE.Vector3) {
    return out.set(this.pos.x, this.pos.y + this.eyeH + this.lift, this.pos.z);
  }

  update(dt: number, input: Input, phys: Physics, o: { wantAim: boolean; busy: boolean; ready: number; moveScale?: number }) {
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    let mx = input.moveX;
    let my = input.moveY;
    const l = Math.hypot(mx, my);
    if (l > 1) {
      mx /= l;
      my /= l;
    }
    this.slideCool -= dt;

    if (input.took("crouch")) {
      if (this.sprinting && this.grounded && this.slideCool <= 0 && this.speed > 5) {
        this.slide = 0.85;
        this.slideCool = 1.3;
        this.slideDir.set(this.vel.x, 0, this.vel.z).normalize();
        this.crouched = true;
        this.ev.slide();
      } else if (!this.crouched) this.crouched = true;
      else if (this.headroom(phys)) this.crouched = false;
    }
    const wantRun = input.sprint && my > 0.35 && !o.wantAim && !o.busy;
    if (wantRun && this.crouched && this.slide <= 0 && this.headroom(phys)) this.crouched = false;
    this.sprinting = wantRun && !this.crouched && this.grounded;

    const target = o.wantAim ? 1 : 0;
    // clamp to the target itself: clamping to [0,1] made ads==1 with aim held
    // take the ramp-down branch every other frame (1 -> ~0.9 -> 1 ...), a visible
    // zoom/gun sawtooth at any frame rate, worse the lower the fps
    this.ads =
      target > this.ads
        ? Math.min(target, this.ads + dt / o.ready)
        : Math.max(target, this.ads - dt / (o.ready * 0.8));

    let top = this.sprinting ? 6.7 : this.crouched ? 2.4 : 4.4;
    if (my < -0.1 && !this.crouched) top *= 0.84;
    top *= lerp(1, 0.6, this.ads) * this.boost * (o.moveScale ?? 1);
    const wx = (-s * my + c * mx) * top;
    const wz = (-c * my - s * mx) * top;
    if (this.slide > 0) {
      this.slide -= dt;
      const v = lerp(2.6, 9, clamp(this.slide / 0.85, 0, 1));
      this.vel.x = this.slideDir.x * v + wx * 0.12;
      this.vel.z = this.slideDir.z * v + wz * 0.12;
    } else {
      const grip = this.grounded ? (l > 0.05 ? 11 : 13) : 2.4;
      this.vel.x = damp(this.vel.x, wx, grip, dt);
      this.vel.z = damp(this.vel.z, wz, grip, dt);
    }

    if (input.took("jump")) {
      if (this.crouched && this.slide <= 0 && this.headroom(phys)) this.crouched = false;
      else if (this.grounded) {
        if (this.headroom(phys)) this.crouched = false;
        this.vel.y = 5.2;
        this.grounded = false;
        this.slide = 0;
        this.ev.jump();
      }
    }
    if (!this.grounded) this.vel.y -= 14.5 * dt;

    const h = this.crouched ? LOW : STAND;
    this.pos.addScaledVector(this.vel, dt);
    const px = this.pos.x;
    const pz = this.pos.z;
    phys.resolve(this.pos, RADIUS, h, this.grounded ? 0.48 : 0.36);
    // lose speed into walls instead of sticking to them
    const bx = this.pos.x - px;
    const bz = this.pos.z - pz;
    const bl = Math.hypot(bx, bz);
    if (bl > 1e-5) {
      const into = (this.vel.x * bx + this.vel.z * bz) / bl;
      if (into < 0) {
        this.vel.x -= (bx / bl) * into;
        this.vel.z -= (bz / bl) * into;
      }
      if (bl > 0.05) this.slide = Math.min(this.slide, 0.1);
    }

    if (this.vel.y > 0) {
      const roof = phys.ceiling(this.pos.x, this.pos.z, RADIUS * 0.7, this.pos.y + h * 0.6);
      if (this.pos.y + h > roof) {
        this.pos.y = roof - h;
        this.vel.y = 0;
      }
    }
    const f = phys.floor(this.pos.x, this.pos.z, RADIUS * 0.76, this.pos.y + (this.grounded ? 0.5 : 0.38));
    if (this.grounded) {
      if (this.pos.y - f > 0.5) {
        this.grounded = false;
        this.vel.y = 0;
      } else {
        this.lift += this.pos.y - f;
        this.pos.y = f;
        this.vel.y = 0;
      }
    } else if (this.vel.y <= 0 && this.pos.y <= f) {
      this.lift += this.pos.y - f;
      this.pos.y = f;
      this.grounded = true;
      this.ev.land(-this.vel.y);
      this.vel.y = 0;
    }
    this.lift = damp(clamp(this.lift, -0.6, 0.6), 0, 13, dt);
    this.eyeH = damp(this.eyeH, this.slide > 0 ? 0.86 : this.crouched ? 1.04 : 1.66, 12, dt);

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && this.slide <= 0) {
      const len = this.sprinting ? 1.32 : this.crouched ? 0.72 : 0.92;
      this.stride += (this.speed * dt) / (len * 2);
      this.stepAt += (this.speed * dt) / len;
      if (this.stepAt >= 1) {
        this.stepAt -= 1;
        this.ev.step(phys.floorSurface, this.sprinting ? 1 : this.crouched ? 0.25 : 0.55);
      }
      if (this.speed < 0.3) this.stepAt = 0.6;
    }
  }

  private headroom(phys: Physics) {
    return phys.ceiling(this.pos.x, this.pos.z, RADIUS * 0.8, this.pos.y + LOW * 0.8) > this.pos.y + STAND;
  }
}

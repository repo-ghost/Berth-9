import { clamp } from "./math";

export type Action =
  | "jump"
  | "crouch"
  | "reload"
  | "swap"
  | "primary"
  | "sidearm"
  | "eagle"
  | "frag"
  | "melee"
  | "nvg"
  | "strike"
  | "inspect"
  | "pickup"
  | "pause";

/** Logical action -> default KeyboardEvent.code. Settings.keys overrides these. */
export const DEFAULT_BINDS: Record<string, string> = {
  up: "KeyW",
  down: "KeyS",
  left: "KeyA",
  right: "KeyD",
  sprint: "ShiftLeft",
  jump: "Space",
  crouch: "KeyC",
  reload: "KeyR",
  swap: "KeyQ",
  primary: "Digit1",
  sidearm: "Digit2",
  eagle: "Digit3",
  frag: "KeyG",
  melee: "KeyV",
  nvg: "KeyN",
  strike: "KeyX",
  inspect: "KeyI",
  pickup: "KeyF",
  pauseAlt: "KeyP",
  fire: "",
  aimKey: "KeyE",
};

/**
 * Merges mouse, keyboard and touch into one set of intentions. The mouse is captured when the
 * page allows it. Inside frames that refuse, the pointer steers directly and turns at the edges.
 */
export class Input {
  /** strafe and forward, -1 to 1 */
  moveX = 0;
  moveY = 0;
  fire = false;
  aim = false;
  sprint = false;
  /** radians turned since last read */
  private yaw = 0;
  private pitch = 0;
  private down = new Set<string>();
  private queue = new Set<Action>();
  private mouseFire = false;
  private mouseAim = false;
  /** last buttons bitmask any mouse event reported; the physical truth for hold-aim */
  mouseButtons = 0;
  private aimToggle = false;
  private touchMove = { x: 0, y: 0, run: false };
  private touchFire = false;
  private touchAim = false;
  private edge = { x: 0, y: 0 };
  private ramp = 0;
  private promised = false;
  private lockRetry = 0;
  /** true while gameplay should receive input */
  active = false;
  locked = false;
  /** pointer lock is unavailable here */
  free = false;
  /** last used device */
  touch = false;
  keyLook = false;
  sensitivity = 1;
  invert = false;
  /** right mouse toggles aim instead of holding it (settings, off = hold) */
  adsToggle = false;
  /** logical action -> KeyboardEvent.code, from settings (see DEFAULT_BINDS) */
  bind: Record<string, string> = { ...DEFAULT_BINDS };
  onPause: (() => void) | null = null;
  /** TEMPORARY screenshot taker (F9) — remove with Game.takeShot once README shots are done. */
  onShot: (() => void) | null = null;
  private off: (() => void)[] = [];

  constructor(private el: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: Window | Document | HTMLElement, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k as string, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k as string, f as EventListener, o));
    };
    on(window, "keydown", (e: KeyboardEvent) => {
      // temporary README screenshot taker: works in the menu and mid-fight alike
      if (e.code === "F9") {
        e.preventDefault();
        if (!e.repeat) this.onShot?.();
        return;
      }
      if (!this.active || e.metaKey || e.ctrlKey || e.altKey) return;
      const a = this.actionFor(e.code);
      if (a || this.heldCode(e.code) || e.code === "Tab") e.preventDefault();
      if (e.repeat) return;
      this.touch = false;
      this.down.add(e.code);
      if (e.code === this.bind.aimKey) this.aimToggle = !this.aimToggle;
      if (a === "pause") this.onPause?.();
      else if (a) this.queue.add(a);
    });
    on(window, "keyup", (e: KeyboardEvent) => this.down.delete(e.code));
    on(window, "blur", () => this.release());
    on(document, "mousemove", (e: MouseEvent) => {
      this.mouseButtons = e.buttons;
      // self-heal a missed mouseup (release outside the window, focus quirks):
      // the buttons bitmask always reflects what is actually held, so a stuck
      // fire/aim flag clears itself within a frame or two of moving the mouse
      if ((e.buttons & 1) === 0) this.mouseFire = false;
      if ((e.buttons & 2) === 0) this.mouseAim = false;
      if (!this.adsToggle && (e.buttons & 2)) this.mouseAim = true;
      if (!this.active || (!this.locked && !this.free)) return;
      // some browsers report one wild jump when capture begins
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.keyLook = false;
      this.look(e.movementX * 0.0021, e.movementY * 0.0021);
      if (this.free) {
        const x = (e.clientX / window.innerWidth) * 2 - 1;
        const y = (e.clientY / window.innerHeight) * 2 - 1;
        this.edge.x = Math.sign(x) * clamp((Math.abs(x) - 0.82) / 0.18, 0, 1);
        this.edge.y = Math.sign(y) * clamp((Math.abs(y) - 0.86) / 0.14, 0, 1);
      }
    });
    on(this.el, "mousedown", (e: MouseEvent) => {
      this.mouseButtons = e.buttons;
      if (!this.active) return;
      e.preventDefault();
      this.touch = false;
      if (!this.locked && !this.free) this.capture();
      if (e.button === 0) this.mouseFire = true;
      if (e.button === 2) {
        if (this.adsToggle) this.aimToggle = !this.aimToggle;
        else this.mouseAim = true;
      }
    });
    on(window, "mouseup", (e: MouseEvent) => {
      this.mouseButtons = e.buttons;
      if (e.button === 0) this.mouseFire = false;
      // a mouseup whose own bitmask still shows RMB held is not a real release
      // (chorded clicks / driver quirks) — keep aim; poll() reconciles every frame
      if (e.button === 2 && !this.adsToggle && (e.buttons & 2) === 0) this.mouseAim = false;
    });
    on(window, "pointercancel", () => {
      this.mouseFire = this.mouseAim = false;
      this.mouseButtons = 0;
    });
    on(this.el, "contextmenu", (e: Event) => e.preventDefault());
    on(
      this.el,
      "wheel",
      (e: WheelEvent) => {
        if (!this.active) return;
        e.preventDefault();
        if (Math.abs(e.deltaY) > 4) this.queue.add("swap");
      },
      { passive: false },
    );
    on(document, "pointerlockchange", () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.el;
      if (this.locked) window.clearTimeout(this.lockRetry);
      if (was && !this.locked) {
        this.release();
        if (this.active) this.onPause?.();
      }
    });
    on(document, "pointerlockerror", () => {
      // newer browsers explain themselves through the promise instead
      if (!this.promised) this.free = true;
    });
  }

  /** Asks for the mouse. Falls back to free steering if the page may not have it. */
  capture() {
    if (this.touch || this.locked) return;
    if (!this.el.requestPointerLock) {
      this.free = true;
      return;
    }
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      this.promised = !!p;
      p?.catch?.((e: DOMException) => {
        // too soon after leaving is temporary; a refusal is not
        const soon = /exited the lock|too soon|pending/i.test(e?.message ?? "") || e?.name === "InvalidStateError";
        if (!soon) this.free = true;
        else if (this.active && !this.locked && !this.free && !this.touch) {
          // browsers refuse a relock for ~1.25s after leaving; retry once acceptable
          window.clearTimeout(this.lockRetry);
          this.lockRetry = window.setTimeout(() => {
            if (this.active && !this.locked && !this.free) this.capture();
          }, 1350);
        }
      });
    } catch {
      this.free = true;
    }
  }

  uncapture() {
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  release() {
    this.down.clear();
    this.queue.clear();
    this.mouseFire = this.mouseAim = this.touchFire = this.touchAim = this.aimToggle = false;
    this.mouseButtons = 0;
    this.touchMove = { x: 0, y: 0, run: false };
    this.edge.x = this.edge.y = 0;
    this.fire = this.aim = this.sprint = false;
  }

  /** Drops queued one-shot edges (jump/crouch/fire) without touching held keys. */
  dropEdges() {
    this.queue.clear();
  }

  look(dx: number, dy: number) {
    this.yaw -= dx * this.sensitivity;
    this.pitch -= dy * this.sensitivity * (this.invert ? -1 : 1);
  }

  /* touch surface, called by the on-screen controls */
  stick(x: number, y: number, run: boolean) {
    this.touch = true;
    this.touchMove = { x, y, run };
  }
  holdFire(on: boolean) {
    this.touch = true;
    this.touchFire = on;
  }
  toggleAim() {
    this.touch = true;
    this.touchAim = !this.touchAim;
    return this.touchAim;
  }
  dropAim() {
    this.touchAim = this.aimToggle = false;
  }
  /** right mouse button physically down right now (hold-aim mode) */
  get rmbHeld() {
    return !this.adsToggle && (this.mouseButtons & 2) !== 0;
  }
  tap(a: Action) {
    this.touch = true;
    if (a === "pause") this.onPause?.();
    else this.queue.add(a);
  }

  /** Reads and clears one-shot presses. */
  took(a: Action) {
    return this.queue.delete(a);
  }

  /** One-shot action bound to a key code (remappable), or null. Escape always pauses. */
  private actionFor(code: string): Action | null {
    if (code === "Escape") return "pause";
    const b = this.bind;
    if (code === b.pauseAlt) return "pause";
    if (code === b.jump) return "jump";
    if (code === b.crouch) return "crouch";
    if (code === b.reload) return "reload";
    if (code === b.swap) return "swap";
    if (code === b.primary) return "primary";
    if (code === b.sidearm) return "sidearm";
    if (code === b.frag) return "frag";
    if (code === b.melee) return "melee";
    if (code === b.nvg) return "nvg";
    if (code === b.strike) return "strike";
    if (code === b.inspect) return "inspect";
    if (code === b.eagle) return "eagle";
    if (code === b.pickup) return "pickup";
    return null;
  }

  /** Held-key roles (movement/sprint/fire) plus fixed arrow/Enter fallbacks, for preventDefault. */
  private heldCode(code: string) {
    const b = this.bind;
    return (
      code === b.up || code === b.down || code === b.left || code === b.right ||
      code === b.sprint || code === b.fire ||
      code === "ShiftLeft" || code === "ShiftRight" || code === "Enter" ||
      code === "ArrowUp" || code === "ArrowDown" || code === "ArrowLeft" || code === "ArrowRight"
    );
  }

  /** Called once per frame before the player moves. */
  poll(dt: number) {
    const k = this.down;
    const b = this.bind;
    const x = (k.has(b.right) ? 1 : 0) - (k.has(b.left) ? 1 : 0);
    const y = (k.has(b.up) ? 1 : 0) - (k.has(b.down) ? 1 : 0);
    this.moveX = x || this.touchMove.x;
    this.moveY = y || this.touchMove.y;
    const shiftFamily = b.sprint === "ShiftLeft" || b.sprint === "ShiftRight";
    this.sprint = k.has(b.sprint) || (shiftFamily && (k.has("ShiftLeft") || k.has("ShiftRight"))) || this.touchMove.run;
    const keyboardFire = !!b.fire && b.fire !== b.pickup && k.has(b.fire);
    this.fire = this.mouseFire || this.touchFire || keyboardFire || k.has("Enter");
    // hold-aim follows the physical bitmask, re-checked every frame: a single
    // stray/missed/chorded mouseup event can no longer drop aim on its own
    if (!this.adsToggle && this.active && (this.locked || this.free)) this.mouseAim = (this.mouseButtons & 2) !== 0;
    this.aim = this.mouseAim || this.touchAim || this.aimToggle;
    const lx = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0);
    const ly = (k.has("ArrowDown") ? 1 : 0) - (k.has("ArrowUp") ? 1 : 0);
    if (lx || ly) {
      this.keyLook = true;
      this.ramp = Math.min(1, this.ramp + dt * 3.4);
      const s = (0.55 + this.ramp * 1.75) * (this.aim ? 0.5 : 1);
      this.look(lx * s * dt, ly * s * 0.62 * dt);
    } else this.ramp = 0;
    if (this.free && !this.touch) this.look(this.edge.x * 2.6 * dt, this.edge.y * 1.3 * dt);
  }

  takeLook(): [number, number] {
    const r: [number, number] = [this.yaw, this.pitch];
    this.yaw = this.pitch = 0;
    return r;
  }

  dispose() {
    window.clearTimeout(this.lockRetry);
    this.uncapture();
    this.off.forEach((f) => f());
  }
}

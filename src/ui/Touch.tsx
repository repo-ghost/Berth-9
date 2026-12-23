import { useEffect, useRef, useState, type PointerEvent as Press, type ReactNode } from "react";
import type { Game } from "../game/game";
import type { Action } from "../game/input";
import { cn } from "../utils/cn";
import { Icon, type IconName } from "./bits";

const REACH = 58;
/** radians per pixel of thumb travel */
const TURN = 0.0052;

interface PadProps {
  name: IconName;
  label: string;
  className: string;
  onDown: () => void;
  onUp?: () => void;
  lit?: boolean;
  children?: ReactNode;
}

/** Round on-screen button, mobile-shooter style: translucent disc, amber flash while held. Acts on touch-down, and a thumb that slides off it keeps turning the view. */
function Pad({ game, name, label, className, onDown, onUp, lit, children }: PadProps & { game: Game }) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const [held, setHeld] = useState(false);
  const end = () => {
    if (!from.current) return;
    from.current = null;
    setHeld(false);
    onUp?.();
  };
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, y: e.clientY };
        setHeld(true);
        onDown();
      }}
      onPointerMove={(e) => {
        const p = from.current;
        if (!p) return;
        game.input.look((e.clientX - p.x) * TURN, (e.clientY - p.y) * TURN);
        p.x = e.clientX;
        p.y = e.clientY;
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "pointer-events-auto absolute flex touch-none items-center justify-center rounded-full border border-bone/45 bg-ink/40 text-bone shadow-[0_4px_14px_rgba(0,0,0,0.35)] backdrop-blur-[3px] transition-[background-color,border-color,color,transform] duration-100",
        held && "scale-90 border-paint bg-paint text-ink shadow-[0_0_20px_rgba(232,168,47,0.5)]",
        lit && "border-paint bg-paint text-ink shadow-[0_0_18px_rgba(232,168,47,0.45)]",
        className,
      )}
    >
      <Icon name={name} />
      {children}
    </button>
  );
}

/** Thumb controls: a FIXED stick bottom-left (it never relocates to the tap point), drag to look on the right. */
export function Touch({ game }: { game: Game }) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const stick = useRef<{ id: number; x: number; y: number } | null>(null);
  const gaze = useRef<{ id: number; x: number; y: number } | null>(null);
  const [state, setState] = useState({ aim: false, nvg: false, ready: false, dark: false, frags: 2, stationNear: false });

  useEffect(() => {
    let old = "";
    return game.onFrame(() => {
      const v = game.view;
      const next = { aim: v.aiming, nvg: v.nvg, ready: v.ready, dark: game.shown.level.dark, frags: v.frags, stationNear: v.stationNear };
      const key = JSON.stringify(next);
      if (key === old) return;
      old = key;
      setState(next);
    });
  }, [game]);

  const steer = (e: Press<HTMLDivElement>) => {
    const s = stick.current;
    if (!s || s.id !== e.pointerId) return;
    let dx = e.clientX - s.x;
    let dy = e.clientY - s.y;
    const d = Math.hypot(dx, dy);
    if (d > REACH) {
      dx *= REACH / d;
      dy *= REACH / d;
    }
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
    const k = Math.min(1, d / REACH);
    // a small dead zone, and full tilt forward breaks into a run
    const live = k < 0.14 ? 0 : 1;
    game.input.stick((dx / REACH) * live, (-dy / REACH) * live, d > REACH * 1.12 && -dy > REACH * 0.7);
  };
  const drop = (e: Press<HTMLDivElement>) => {
    if (stick.current?.id !== e.pointerId) return;
    stick.current = null;
    game.input.stick(0, 0, false);
    if (knob.current) knob.current.style.transform = "";
    if (base.current) base.current.style.opacity = "";
  };
  const press = (a: Action) => () => game.input.tap(a);
  const pad = { game };

  return (
    <div className="absolute inset-0 touch-none overflow-hidden select-none" onContextMenu={(e) => e.preventDefault()}>
      <div
        className="absolute bottom-0 left-0 h-[220px] w-[220px] touch-none"
        onPointerDown={(e) => {
          if (stick.current) return;
          // Locked stick: the base never moves to the tap. Only thumbs that
          // land on/near the fixed base engage it; input is measured from
          // the base centre, not from wherever the thumb first touched.
          const r = base.current?.getBoundingClientRect();
          const cx = r ? r.left : 104;
          const cy = r ? r.top : window.innerHeight - 104;
          if (Math.hypot(e.clientX - cx, e.clientY - cy) > 96) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          stick.current = { id: e.pointerId, x: cx, y: cy };
          if (base.current) base.current.style.opacity = "1";
          steer(e);
        }}
        onPointerMove={steer}
        onPointerUp={drop}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
      />
      <div
        className="absolute inset-y-0 right-0 w-[56%] touch-none"
        onPointerDown={(e) => {
          if (gaze.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          gaze.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const p = gaze.current;
          if (!p || p.id !== e.pointerId) return;
          game.input.look((e.clientX - p.x) * TURN, (e.clientY - p.y) * TURN);
          p.x = e.clientX;
          p.y = e.clientY;
        }}
        onPointerUp={(e) => gaze.current?.id === e.pointerId && (gaze.current = null)}
        onPointerCancel={() => (gaze.current = null)}
        onLostPointerCapture={() => (gaze.current = null)}
      />

      <div ref={base} className="pointer-events-none absolute bottom-[104px] left-[104px] size-0 opacity-60 transition-opacity">
        <div className="absolute size-[124px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-bone/45 bg-ink/25 shadow-[0_4px_14px_rgba(0,0,0,0.3)] backdrop-blur-[2px]">
          <span className="absolute top-[7px] left-1/2 h-[9px] w-[3px] -translate-x-1/2 rounded-full bg-bone/60" />
          <span className="absolute bottom-[7px] left-1/2 h-[9px] w-[3px] -translate-x-1/2 rounded-full bg-bone/60" />
          <span className="absolute top-1/2 left-[7px] h-[3px] w-[9px] -translate-y-1/2 rounded-full bg-bone/60" />
          <span className="absolute top-1/2 right-[7px] h-[3px] w-[9px] -translate-y-1/2 rounded-full bg-bone/60" />
        </div>
        <div className="absolute size-[76px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-bone/25" />
        <div ref={knob} className="absolute -top-[27px] -left-[27px] flex size-[54px] items-center justify-center rounded-full border border-bone/60 bg-bone/50 shadow-[0_3px_10px_rgba(0,0,0,0.35)]">
          <div className="grid gap-[5px]">
            <span className="size-[5px] rounded-full bg-ink/50" />
            <span className="size-[5px] rounded-full bg-ink/50" />
            <span className="size-[5px] rounded-full bg-ink/50" />
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-0 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)]">
        <div className="relative h-full w-full">
          <Pad {...pad} name="fire" label="Fire" className="right-6 bottom-[88px] size-[84px] border-bone/60 bg-ink/55 shadow-[0_0_0_2px_rgba(228,232,223,0.10),0_4px_14px_rgba(0,0,0,0.35)] [&_svg]:size-10" onDown={() => game.input.holdFire(true)} onUp={() => game.input.holdFire(false)} />
          <Pad {...pad} name="aim" label="Aim" lit={state.aim} className="right-[122px] bottom-[62px] size-16 [&_svg]:size-7" onDown={() => game.input.toggleAim()} />
          <Pad {...pad} name="crouch" label="Crouch or slide" className="right-[52px] bottom-5 size-13" onDown={press("crouch")} />
          <Pad {...pad} name="reload" label="Reload" className="right-[118px] bottom-[140px] size-13" onDown={press("reload")} />
          <Pad {...pad} name="jump" label="Jump" className="right-[42px] bottom-[186px] size-13" onDown={press("jump")} />
          <Pad {...pad} name="swap" label="Change weapon" className="right-[196px] bottom-[96px] size-12" onDown={press("swap")} />
          <Pad {...pad} name="pickup" label={state.stationNear ? "Use training armory" : "Pick up weapon"} className="right-[248px] bottom-[45px] size-12" onDown={press("pickup")} />
          <Pad {...pad} name="melee" label="Melee" className="right-[122px] bottom-2 size-12" onDown={press("melee")} />
          <Pad {...pad} name="frag" label="Throw frag" className="right-[180px] bottom-[158px] size-12" onDown={press("frag")}>
            <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-bone text-xs font-bold text-ink">{state.frags}</span>
          </Pad>
          <Pad {...pad} name="pause" label="Pause" className="top-2.5 right-3 size-11" onDown={press("pause")} />
          {state.dark && <Pad {...pad} name="nvg" label="Night vision" lit={state.nvg} className="top-[62px] right-3 size-11" onDown={press("nvg")} />}
          {state.ready && <Pad {...pad} name="strike" label="Call air strike" lit className="top-[62px] right-[66px] size-13 animate-ready" onDown={press("strike")} />}
        </div>
      </div>
    </div>
  );
}

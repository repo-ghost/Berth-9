import { useEffect, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { Game } from "../game/game";
import { cn } from "../utils/cn";

export const useGame = (game: Game) => useSyncExternalStore(game.subscribe, game.snapshot);

export const number = (n: number) => Math.round(n).toLocaleString("en-US");

export const minutes = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  game: Game;
  look?: "solid" | "plain";
}

/** Menu button. Ticks quietly on hover and clacks when pressed. */
export function Button({ game, look = "plain", className, onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      onPointerEnter={(e) => e.pointerType === "mouse" && game.sound("hover")}
      onClick={(e) => {
        game.wake();
        game.sound("click");
        onClick?.(e);
      }}
      className={cn(
        "min-h-11 rounded-xs px-5 text-left text-lg font-semibold transition-colors duration-150 font-stretch-semi-condensed",
        look === "solid" ? "bg-paint text-ink hover:bg-bone" : "bg-ink/55 text-bone hover:bg-bone hover:text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Modal sheet. The native dialog keeps focus inside and closes on Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto max-h-[92dvh] w-[min(560px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-xs bg-[#14181a] text-bone"
    >
      <div className="p-5 sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-3xl font-bold font-stretch-semi-expanded">{title}</h2>
          <button type="button" onClick={() => ref.current?.close()} className="-mr-2 min-h-11 rounded-xs px-3 font-semibold text-ash hover:text-bone">
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-7 items-center justify-center rounded-xs bg-bone/14 px-1.5 py-0.5 font-sans text-sm font-semibold text-bone font-stretch-condensed">
      {children}
    </kbd>
  );
}

/** Human label for a KeyboardEvent.code: "KeyW" -> "W", "ShiftLeft" -> "Shift", "" -> unbound dash. */
export function keyLabel(code: string): string {
  if (!code) return "—";
  const named: Record<string, string> = {
    Space: "Space",
    ShiftLeft: "Shift",
    ShiftRight: "Shift",
    ControlLeft: "Ctrl",
    ControlRight: "Ctrl",
    AltLeft: "Alt",
    AltRight: "Alt",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Escape: "Esc",
    Backspace: "⌫",
    Enter: "Enter",
    Tab: "Tab",
    CapsLock: "Caps",
    Comma: ",",
    Period: ".",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Semicolon: ";",
    Quote: "'",
    Slash: "/",
    Backquote: "`",
  };
  if (named[code]) return named[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Num " + code.slice(6);
  return code;
}

/* ------------------------------------------------------------------ icons, one 24 px grid */
/* Touch-button glyphs drawn after modern mobile shooters: bold filled
   accents inside a clean stroke, readable at a glance mid-fight. */

export type IconName =
  | "fire" | "aim" | "reload" | "jump" | "crouch" | "swap"
  | "frag" | "melee" | "nvg" | "strike" | "pause" | "rotate" | "pickup" | "weapon";

const GLYPHS: Record<IconName, ReactNode> = {
  // reticle ring with a bullet at its heart
  fire: (
    <>
      <path d="M12 2.4v3.2M12 18.4v3.2M2.4 12h3.2M18.4 12h3.2" />
      <circle cx="12" cy="12" r="6.3" />
      <path d="M12 8.7c1 1.3 1.5 2.4 1.5 3.7 0 1-.6 1.6-1.5 1.6s-1.5-.6-1.5-1.6c0-1.3.5-2.4 1.5-3.7Z" fill="currentColor" stroke="none" />
      <path d="M9.9 16.4h4.2" />
    </>
  ),
  // scope: corner brackets, ring, cross ticks, hot centre
  aim: (
    <>
      <path d="M4 8.6V4h4.6M15.4 4H20v4.6M20 15.4V20h-4.6M8.6 20H4v-4.6" />
      <circle cx="12" cy="12" r="4.4" />
      <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
    </>
  ),
  // circular reload arrow over a bullet
  reload: (
    <>
      <path d="M19.7 12a7.7 7.7 0 1 1-2.3-5.4" />
      <path d="M17.8 2.8v4.1h-4.1" />
      <path d="M12 9.5c.7.9 1.1 1.7 1.1 2.6 0 .7-.4 1.1-1.1 1.1s-1.1-.4-1.1-1.1c0-.9.4-1.7 1.1-2.6Z" fill="currentColor" stroke="none" />
      <path d="M10.4 15.2h3.2" />
    </>
  ),
  jump: (
    <>
      <path d="M5 12.8 12 6.8l7 6" strokeWidth={2.3} />
      <path d="M5 18.8 12 12.8l7 6" strokeWidth={2.3} />
    </>
  ),
  crouch: (
    <>
      <path d="M12 4v8.2" />
      <path d="M6.8 8.8 12 14l5.2-5.2" />
      <path d="M4.5 19.8h15" />
    </>
  ),
  swap: (
    <>
      <path d="M4 8h12.6" />
      <path d="M13.2 4.6 16.8 8l-3.6 3.4" />
      <path d="M20 16H7.4" />
      <path d="M10.8 12.6 7.2 16l3.6 3.4" />
    </>
  ),
  // grenade body, neck, lever and pull-ring
  frag: (
    <>
      <path d="M12 10.4c2.9 0 5.2 2.3 5.2 5 0 3.1-2.3 5.6-5.2 5.6s-5.2-2.5-5.2-5.6c0-2.7 2.3-5 5.2-5Z" />
      <path d="M9.9 10.5V7.8h4.2v2.7" />
      <path d="M10.6 7.8V5.6h2.8v2.2" />
      <path d="M14.1 5.8c2.1.5 3.4 1.7 3.9 4" />
      <circle cx="18.3" cy="11.3" r="1.5" />
    </>
  ),
  // combat knife, blade up-right
  melee: (
    <>
      <path d="M14.2 9.8C16.9 7.1 18.6 4.9 19.8 3c.5 3.7-.9 7.1-3.9 9.7l-2.7 2.5-2-2 3-3.4Z" />
      <path d="M11.2 13.4 5.4 19.2" strokeWidth={2.6} />
      <path d="M9.3 10.7l3.1 3.1" />
    </>
  ),
  // twin-lens goggles with mount and lens shine
  nvg: (
    <>
      <circle cx="7.9" cy="13" r="3.7" />
      <circle cx="16.1" cy="13" r="3.7" />
      <path d="M11.6 12.4c.3-.4.5-.4.8 0" />
      <path d="M9.3 6.6 12 4.6l2.7 2" />
      <path d="M12 4.6V8" />
      <path d="M6.5 11.7l1.5-1.7M14.7 11.7l1.5-1.7" />
    </>
  ),
  // jet silhouette, top-down
  strike: (
    <path d="M12 2.4l1.7 6.7 7.1 4.9v2l-7-2.1-.6 4.3 2.2 1.8v1.5L12 20.4l-3.4 1.1V20l2.2-1.8-.6-4.3-7 2.1v-2l7.1-4.9L12 2.4Z" fill="currentColor" stroke="none" />
  ),
  pause: (
    <>
      <rect x="6.7" y="5" width="3.7" height="14" rx="1.3" fill="currentColor" stroke="none" />
      <rect x="13.6" y="5" width="3.7" height="14" rx="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  pickup: (
    <>
      <path d="M5 7.5h14l1 13H4l1-13Z" />
      <path d="M8.5 8V6a3.5 3.5 0 0 1 7 0v2M12 11v5m-2-2 2 2 2-2" />
    </>
  ),
  // Original compact pistol silhouette for the ground-weapon prompt.
  weapon: (
    <>
      <path d="M3 7.5h11.7l2 2.2h3.8v3.1h-8.1l-2.2-1.6H8.8l-1.2 1.6H4.8V9.5H3z" />
      <path d="M9.4 12.8h4.3l-1.1 5.6h-3.1zM18.4 12.8h2.2v2.1h-2.2" />
      <path d="M4 6h10.5" />
    </>
  ),
  // rotate-the-phone hint: circular arrow around a phone
  rotate: (
    <>
      <path d="M19.4 12a7.4 7.4 0 1 1-2.1-5.2" />
      <path d="M17.6 2.9v4.1h-4.1" />
      <rect x="9.3" y="7.8" width="5.4" height="8.6" rx="1.3" />
    </>
  ),
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn("size-6", className)}>
      {GLYPHS[name]}
    </svg>
  );
}

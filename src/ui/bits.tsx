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

/* ------------------------------------------------------------------ icons, one 24 px grid and stroke */

const PATHS = {
  fire: "M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5M12 11.4v1.2M11.4 12h1.2",
  aim: "M5 5.5h14v13H5zM12 9.5v5M9.5 12h5",
  reload: "M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.8 3.4v4.2h-4.2",
  jump: "M6 13.5l6-6 6 6M6 18.5l6-6 6 6",
  crouch: "M6 6.5l6 6 6-6M5 18h14",
  swap: "M4 8.5h14.5M15 5l3.5 3.5L15 12M20 15.5H5.5M9 12l-3.5 3.5L9 19",
  frag: "M12 9.2a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6zM9.8 9.4V5.5h4.4v3.9M14.2 5.8l4 1.2 1 5.2",
  melee: "M4 20l4.2-4.2M6.4 14l3.6 3.6M8.8 15.2L19.5 4.5c.4 4.2-1.8 8.6-8.3 13",
  nvg: "M7.4 9.2a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM16.6 9.2a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM11.4 13.2h1.2M9 6h6",
  strike: "M12 2.5l1.7 6.8 7.3 5v2l-7.3-2.2-.5 4.4 2.3 1.8v1.4L12 20.8l-3.5.9v-1.4l2.3-1.8-.5-4.4L3 16.3v-2l7.3-5z",
  pause: "M8.5 5v14M15.5 5v14",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" className={cn("size-6", className)}>
      <path d={PATHS[name]} />
    </svg>
  );
}

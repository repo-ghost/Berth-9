import { useEffect, type KeyboardEvent as Press } from "react";
import type { Game } from "../game/game";
import { LEVELS } from "../game/levels";
import { cn } from "../utils/cn";
import { Button, number, useGame } from "./bits";
import { lockPhoneLandscape } from "./phone";

/** Length of the night shown on the timeline, hours from 18:00. */
const NIGHT = 12.5;

/** Title screen. The levels sit on one night's timeline, and choosing one relights the port behind it. */
export function Menu({ game, busy, onSheet }: { game: Game; busy: boolean; onSheet: (s: "settings" | "controls" | "gunsmith") => void }) {
  const { picked, best } = useGame(game);
  const level = LEVELS[picked - 1];

  useEffect(() => {
    if (busy) return;
    const key = (e: KeyboardEvent) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      const n = picked + step;
      if (step && LEVELS[n - 1]) {
        e.preventDefault();
        game.pick(n);
        // keep focus and choice together when the timeline has focus
        if (document.activeElement?.getAttribute("role") === "radio") document.getElementById(`hour-${n}`)?.focus();
      } else if (e.key === "Enter" && document.activeElement === document.body) {
        void lockPhoneLandscape(true);
        game.begin(picked);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [game, picked, busy]);

  const swallow = (e: Press) => (e.key === " " || e.key === "Enter") && e.stopPropagation();

  return (
    <main className="absolute inset-0 overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-ink/95 via-ink/65 via-30% to-transparent to-65% portrait:bg-linear-to-t portrait:from-ink/90 portrait:via-ink/35 portrait:via-60%" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-ink/90 to-transparent" />

      <div className="absolute inset-0 flex flex-col justify-between pt-[max(20px,env(safe-area-inset-top))] pr-[max(20px,env(safe-area-inset-right))] pb-[max(16px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))] sm:px-10 lg:px-16 lg:pt-10 lg:pb-9">
        <p className="over-scene h-7 text-right text-lg font-semibold tabular-nums">{best > 0 && `Best score ${number(best)}`}</p>

        <div className="over-scene flex min-h-0 flex-1 flex-col justify-center portrait:justify-end portrait:pb-10">
          <img src="logo.svg" alt="Berth 9" className="w-[min(560px,78vw)] max-w-full drop-shadow-[0_4px_18px_rgba(0,0,0,0.55)]" />
          <p className="mt-[min(20px,3vh)] max-w-md text-xl leading-snug font-medium text-balance [@media(max-height:480px)]:text-base">Hold the container terminal from dusk to dawn. Every hour, more of them come.</p>
          <div className="mt-[min(32px,5vh)] flex flex-wrap gap-1.5">
            <Button game={game} look="solid" className="min-h-14 px-8 text-2xl font-bold [text-shadow:none]" onClick={() => { void lockPhoneLandscape(true); game.begin(picked); }}>
              Start level {picked}
            </Button>
            <Button game={game} className="min-h-14 px-6 text-xl" onClick={() => { void lockPhoneLandscape(true); game.beginTraining(); }}>
              Training ground
            </Button>
            <Button game={game} className="min-h-14 px-6 text-xl" onClick={() => onSheet("gunsmith")}>
              Loadout · Gunsmith
            </Button>
            <Button game={game} className="min-h-14 px-6 text-xl" onClick={() => onSheet("controls")}>
              Controls
            </Button>
            <Button game={game} className="min-h-14 px-6 text-xl" onClick={() => onSheet("settings")}>
              Settings
            </Button>
          </div>
        </div>

        <div className="over-scene">
          <p className="min-h-[3.2em] max-w-2xl text-lg leading-snug sm:min-h-0 [@media(max-height:480px)]:text-base">
            <span className="mr-2 font-bold">{level.name}.</span>
            {level.brief}
          </p>
          <div role="radiogroup" aria-label="Level" className="relative mt-3 h-[76px] sm:mt-5" onKeyDown={swallow}>
            <div className="absolute inset-x-0 top-[13px] h-0.5 bg-bone/35" />
            <div className="absolute top-[13px] left-0 h-0.5 bg-paint transition-[width] duration-700" style={{ width: `${(level.hour / NIGHT) * 100}%` }} />
            {LEVELS.map((l) => {
              const on = l.n === picked;
              return (
                <button
                  key={l.n}
                  id={`hour-${l.n}`}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`Level ${l.n}, ${l.name}, ${l.clock}`}
                  tabIndex={on ? 0 : -1}
                  onClick={() => {
                    game.wake();
                    game.pick(l.n);
                  }}
                  style={{ left: `${(l.hour / NIGHT) * 100}%` }}
                  className={cn("group absolute top-0 flex w-[19vw] max-w-40 -translate-x-1/2 flex-col items-center pb-2 whitespace-nowrap", on ? "text-paint" : "text-bone")}
                >
                  <span className={cn("block w-[3px] transition-[height,margin] duration-200 group-hover:h-7 group-hover:mt-0", on ? "mt-0 h-7 bg-paint" : "mt-1.5 h-4 bg-bone")} />
                  <span className="mt-1.5 text-xl leading-none font-bold tabular-nums font-stretch-semi-condensed">{l.clock}</span>
                  <span className="mt-1 hidden text-base leading-none font-medium sm:block">{l.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}

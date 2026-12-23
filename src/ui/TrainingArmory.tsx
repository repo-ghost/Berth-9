import { useEffect } from "react";
import type { Game } from "../game/game";
import { cn } from "../utils/cn";
import { useGame } from "./bits";

const LOADOUTS = [
  { slot: 0 as const, short: "K4", name: "Kessary K4", role: "CARBINE" },
  { slot: 1 as const, short: "P2", name: "Kessary P2", role: "SIDEARM" },
  { slot: 2 as const, short: "50 GS", name: "Desert Eagle", role: "HEAVY PISTOL" },
];

function Toggle({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-14 w-full items-center justify-between gap-4 border-b border-bone/10 py-2 text-left">
      <span>
        <span className="block font-bold">{label}</span>
        <span className="block text-xs text-ash">{detail}</span>
      </span>
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors", checked ? "border-paint bg-paint/80" : "border-bone/25 bg-ink")}>
        <span className={cn("absolute top-0.5 size-[18px] rounded-full bg-bone transition-transform", checked ? "translate-x-[20px]" : "translate-x-0.5")} />
      </span>
    </button>
  );
}

function Range({ label, value, min, max, step, suffix, onChange }: { label: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (value: number) => void }) {
  return (
    <label className="block border-b border-bone/10 py-3">
      <span className="flex items-center justify-between gap-3 text-sm font-semibold">
        <span>{label}</span><span className="text-paint tabular-nums">{value.toFixed(step < 1 ? 1 : 0)}{suffix}</span>
      </span>
      <input className="fader mt-3 w-full" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.currentTarget.value))} />
    </label>
  );
}

/** In-world armory/laptop menu for the safe firing range. */
export function TrainingArmory({ game, onGunsmith }: { game: Game; onGunsmith: () => void }) {
  useGame(game);
  const bot = game.trainingBotSettings;
  const equipped = game.trainingWeaponSlot;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      game.closeTrainingArmory();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game]);

  return (
    <section aria-label="Training ground armory" className="absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#05080a]/85 p-3 backdrop-blur-sm sm:p-6">
      <div className="my-auto w-full max-w-5xl border border-bone/15 bg-[#111517] text-bone shadow-[0_24px_90px_rgba(0,0,0,0.7)]">
        <header className="flex items-center justify-between gap-4 border-b border-bone/10 px-4 py-4 sm:px-6">
          <div>
            <p className="text-[10px] font-extrabold tracking-[0.22em] text-paint">FIELD LAPTOP · TRAINING RANGE</p>
            <h2 className="mt-1 text-2xl font-extrabold font-stretch-semi-expanded sm:text-3xl">Armory & bot control</h2>
          </div>
          <button type="button" onClick={() => game.closeTrainingArmory()} className="min-h-11 border border-bone/20 px-4 text-sm font-bold hover:border-paint hover:text-paint">
            Back to range <span className="ml-2 text-ash">Esc</span>
          </button>
        </header>

        <div className="grid max-h-[calc(100dvh-130px)] gap-px overflow-y-auto bg-bone/10 md:grid-cols-[1.05fr_0.9fr_1fr]">
          <section className="bg-[#111517] p-4 sm:p-5">
            <p className="text-[10px] font-extrabold tracking-[0.18em] text-ash">AVAILABLE WEAPONS</p>
            <div className="mt-3 grid gap-2">
              {LOADOUTS.map((weapon) => {
                const active = equipped === weapon.slot;
                return (
                  <article key={weapon.slot} className={cn("flex min-h-[76px] items-center gap-3 border p-3", active ? "border-paint/60 bg-paint/[0.07]" : "border-bone/10 bg-black/15")}>
                    <div className="flex h-12 w-14 shrink-0 items-center justify-center border border-bone/10 bg-bone/[0.04] text-paint">
                      <span className="text-sm font-black tracking-widest">{weapon.short}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{weapon.name}</p>
                      <p className="text-[9px] font-extrabold tracking-[0.15em] text-ash">{weapon.role}</p>
                    </div>
                    <button type="button" onClick={() => game.equipTrainingWeapon(weapon.slot)} className={cn("min-h-9 shrink-0 px-3 text-xs font-extrabold tracking-widest", active ? "bg-paint text-ink" : "border border-bone/20 hover:border-paint hover:text-paint")}>
                      {active ? "EQUIPPED" : "EQUIP"}
                    </button>
                  </article>
                );
              })}
            </div>
            <button type="button" onClick={onGunsmith} className="mt-3 min-h-11 w-full border border-paint/50 px-3 text-left text-sm font-bold text-paint hover:bg-paint/10">
              Configure attachments in Gunsmith <span className="float-right">↗</span>
            </button>
          </section>

          <section className="bg-[#111517] p-4 sm:p-5">
            <p className="text-[10px] font-extrabold tracking-[0.18em] text-ash">SUPPLIES</p>
            <p className="mt-3 text-sm leading-relaxed text-bone/65">Practice without running dry. Restock is free in the training ground.</p>
            <button type="button" onClick={() => game.refillTrainingSupplies()} className="mt-4 min-h-12 w-full bg-paint px-4 text-left font-extrabold text-ink hover:bg-bone">
              Refill ammo, grenades & health
              <span className="mt-0.5 block text-xs font-semibold text-ink/70">Ammo reserve stays unlimited · frag count refills</span>
            </button>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="border border-bone/10 bg-black/15 p-2"><span className="block text-[9px] font-bold tracking-widest text-ash">MAG</span><span className="font-bold tabular-nums">{game.view.mag}</span></div>
              <div className="border border-bone/10 bg-black/15 p-2"><span className="block text-[9px] font-bold tracking-widest text-ash">FRAGS</span><span className="font-bold tabular-nums">{game.view.frags}</span></div>
              <div className="border border-bone/10 bg-black/15 p-2"><span className="block text-[9px] font-bold tracking-widest text-ash">HEALTH</span><span className="font-bold tabular-nums">{Math.ceil(game.view.hp)}%</span></div>
            </div>
            <p className="mt-4 border-l-2 border-paint/60 pl-3 text-xs leading-relaxed text-ash">Use 1 / 2 / 3 or your weapon-cycle control at any time to switch guns.</p>
          </section>

          <section className="bg-[#111517] p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-extrabold tracking-[0.18em] text-ash">MOVING TARGET</p>
                <h3 className="mt-1 text-lg font-extrabold">Bot settings</h3>
              </div>
              <span className="border border-bone/10 px-2 py-1 text-[9px] font-extrabold tracking-widest text-paint">NON-HOSTILE</span>
            </div>
            <Toggle label="Spawn practice bot" detail="Human-sized hit target" checked={bot.enabled} onChange={(value) => game.setTrainingBotEnabled(value)} />
            <Toggle label="Movement" detail="Strafe side-to-side in a lane" checked={bot.moving} onChange={(value) => game.setTrainingBotMoving(value)} />
            <Range label="Movement speed" value={bot.speed} min={0.2} max={5} step={0.1} suffix=" m/s" onChange={(value) => game.setTrainingBotSpeed(value)} />
            <Range label="Lane width" value={bot.laneWidth} min={1} max={10} step={0.5} suffix=" m" onChange={(value) => game.setTrainingBotLaneWidth(value)} />
            <p className="mt-3 text-xs leading-relaxed text-ash">The bot does not fire back. Hits register on its head and body, and it keeps moving so you can practise tracking.</p>
          </section>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-bone/10 px-4 py-3 text-[10px] font-bold tracking-widest text-ash sm:px-6">
          <span>SELECT · RESTOCK · ADJUST SPEED — ALL FREE</span>
          <button type="button" onClick={() => game.closeTrainingArmory()} className="text-paint hover:text-bone">RETURN TO TRAINING</button>
        </footer>
      </div>
    </section>
  );
}

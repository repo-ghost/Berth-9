import { useEffect, useState, type ReactNode } from "react";
import type { Game, Report } from "../game/game";
import type { Settings } from "../game/save";
import { cn } from "../utils/cn";
import { Button, Key, keyLabel, minutes, number, Sheet } from "./bits";

/* ------------------------------------------------------------------ settings */

interface FaderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  text: string;
  onChange: (v: number) => void;
}

function Fader({ label, value, min, max, text, onChange }: FaderProps) {
  return (
    <label className="block">
      <span className="flex justify-between text-lg font-semibold">
        {label}
        <span className="text-ash tabular-nums">{text}</span>
      </span>
      <input
        type="range"
        className="fader"
        min={min}
        max={max}
        step={(max - min) / 50}
        value={value}
        style={{ "--at": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

const QUALITY: [Settings["quality"], string][] = [
  ["auto", "Auto"],
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
];

const COLORBLIND: [Settings["colorblind"], string][] = [
  ["off", "Off"],
  ["deuteranopia", "Deutan"],
  ["protanopia", "Protan"],
  ["tritanopia", "Tritan"],
];

export function SettingsSheet({ settings, onChange, onClose, inRun }: { settings: Settings; onChange: (s: Settings) => void; onClose: () => void; inRun: boolean }) {
  const put = (p: Partial<Settings>) => onChange({ ...settings, ...p });
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="space-y-4">
        <Fader label="Look speed" value={settings.sensitivity} min={0.2} max={2.6} text={settings.sensitivity.toFixed(1)} onChange={(sensitivity) => put({ sensitivity })} />
        <Fader label="Field of view" value={settings.fov} min={55} max={95} text={String(Math.round(settings.fov))} onChange={(fov) => put({ fov: Math.round(fov) })} />
        <Fader label="Volume" value={settings.volume} min={0} max={1} text={`${Math.round(settings.volume * 100)}%`} onChange={(volume) => put({ volume })} />
        <Fader label="Music" value={settings.music} min={0} max={1} text={`${Math.round(settings.music * 100)}%`} onChange={(music) => put({ music })} />
        <label className="flex min-h-11 items-center justify-between text-lg font-semibold">
          Invert vertical look
          <input type="checkbox" className="size-6 accent-paint" checked={settings.invert} onChange={(e) => put({ invert: e.target.checked })} />
        </label>
        <label className="flex min-h-11 items-center justify-between text-lg font-semibold">
          Toggle aim
          <input type="checkbox" className="size-6 accent-paint" checked={settings.adsToggle} onChange={(e) => put({ adsToggle: e.target.checked })} />
        </label>
        <p className="-mt-2 text-ash">Click right mouse to aim in and out, instead of holding it. Off is the classic hold.</p>
        <fieldset>
          <legend className="text-lg font-semibold">Colorblind mode</legend>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {COLORBLIND.map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={settings.colorblind === id}
                onClick={() => put({ colorblind: id })}
                className={cn(
                  "min-h-11 rounded-xs px-1 text-sm font-semibold transition-colors",
                  settings.colorblind === id ? "bg-paint text-ink" : "bg-bone/10 enabled:hover:bg-bone/25",
                )}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-ash">Shifts the 3D view colors for red-green and blue-yellow color blindness.</p>
        </fieldset>
        <fieldset disabled={inRun}>
          <legend className="text-lg font-semibold">Graphics</legend>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {QUALITY.map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={settings.quality === id}
                onClick={() => put({ quality: id })}
                className={cn(
                  "min-h-11 rounded-xs font-semibold transition-colors",
                  settings.quality === id ? "bg-paint text-ink" : "bg-bone/10 enabled:hover:bg-bone/25",
                  inRun && "cursor-not-allowed opacity-50",
                )}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-ash">{inRun ? "Graphics can be changed from the main menu." : "Changing this rebuilds the port, which takes a few seconds."}</p>
        </fieldset>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ controls */

interface BindRow {
  label: string;
  ids: string[];
  fixed?: string[];
}

const MOUSE: BindRow[] = [
  { label: "Move", ids: ["up", "left", "down", "right"] },
  { label: "Look", ids: [], fixed: ["Mouse"] },
  { label: "Fire", ids: ["fire"], fixed: ["Left click"] },
  { label: "Aim", ids: [], fixed: ["Right click"] },
  { label: "Aim toggle key", ids: ["aimKey"] },
  { label: "Sprint", ids: ["sprint"] },
  { label: "Jump or climb", ids: ["jump"] },
  { label: "Crouch, or slide while sprinting", ids: ["crouch"] },
  { label: "Reload", ids: ["reload"] },
  { label: "Change weapon", ids: ["swap", "primary", "sidearm", "eagle"] },
  { label: "Pick up weapon", ids: ["pickup"] },
  { label: "Throw frag", ids: ["frag"] },
  { label: "Melee", ids: ["melee"] },
  { label: "Air strike, when ready", ids: ["strike"] },
  { label: "Night vision", ids: ["nvg"] },
  { label: "Inspect", ids: ["inspect"] },
  { label: "Pause", ids: [], fixed: ["Esc", "P"] },
  { label: "Screenshot", ids: [], fixed: ["F9"] },
];

function Rows({ list }: { list: [string, string[]][] }) {
  return (
    <dl className="divide-y divide-bone/10">
      {list.map(([what, keys]) => (
        <div key={what} className="flex min-h-10 items-center justify-between gap-4 py-1.5">
          <dt className="font-medium">{what}</dt>
          <dd className="flex shrink-0 gap-1">
            {keys.map((k) => (
              <Key key={k}>{k}</Key>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Remappable bindings: click a chip, then press a key (Esc cancels, Backspace unbinds). */
function BindRows({
  settings,
  touch,
  listening,
  onPress,
}: {
  settings: Settings;
  touch: boolean;
  listening: string | null;
  onPress: (id: string) => void;
}) {
  const chip = (id: string) => {
    const label = keyLabel(settings.keys[id] ?? "");
    if (touch) return <Key key={id}>{label}</Key>;
    const active = listening === id;
    return (
      <button
        key={id}
        type="button"
        aria-pressed={active}
        onClick={() => onPress(id)}
        className={cn(
          "inline-flex min-h-7 min-w-7 items-center justify-center rounded-xs px-1.5 py-0.5 font-sans text-sm font-semibold transition-colors",
          active ? "animate-pulse bg-paint text-ink" : "bg-bone/14 hover:bg-bone/30",
        )}
      >
        {active ? "press a key…" : label}
      </button>
    );
  };
  return (
    <dl className="divide-y divide-bone/10">
      {MOUSE.map((row) => (
        <div key={row.label} className="flex min-h-10 items-center justify-between gap-4 py-1.5">
          <dt className="font-medium">{row.label}</dt>
          <dd className="flex shrink-0 flex-wrap justify-end gap-1">
            {row.ids.map(chip)}
            {row.fixed?.map((k) => (
              <Key key={k}>{k}</Key>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ControlsSheet({
  touch,
  settings,
  onChange,
  onClose,
}: {
  touch: boolean;
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  const [listening, setListening] = useState<string | null>(null);

  // while listening, the next keydown becomes the binding (Esc cancels, Backspace unbinds)
  useEffect(() => {
    if (!listening) return;
    const grab = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setListening(null);
        return;
      }
      const code = e.code === "Backspace" ? "" : e.code;
      const keys = { ...settings.keys };
      if (code)
        for (const id of Object.keys(keys))
          if (keys[id] === code) keys[id] = "";
      keys[listening] = code;
      onChange({ ...settings, keys });
      setListening(null);
    };
    window.addEventListener("keydown", grab, { capture: true });
    return () => window.removeEventListener("keydown", grab, { capture: true });
  }, [listening, settings, onChange]);

  const bare: [string, string[]][] = [
    ["Look", ["←", "↑", "→", "↓"]],
    ["Fire", [keyLabel(settings.keys.fire ?? ""), "Enter"]],
    ["Aim on or off", [keyLabel(settings.keys.aimKey ?? "")]],
  ];

  return (
    <Sheet title="Controls" onClose={onClose}>
      <div className="flex flex-col gap-7">
        <section className={touch ? "order-2" : ""}>
          <h3 className="mb-1 text-xl font-bold text-paint">Mouse and keyboard</h3>
          <BindRows settings={settings} touch={touch} listening={listening} onPress={(id) => setListening(id)} />
          {!touch && <p className="mt-2 text-ash">Click a binding, then press a key. Backspace unbinds, Esc cancels. Mouse buttons stay fixed.</p>}
          <h3 className="mt-6 mb-1 text-xl font-bold text-paint">Keyboard only</h3>
          <Rows list={bare} />
          <p className="mt-2 text-ash">Everything else stays the same. Aiming gets a little help without a mouse.</p>
        </section>
        <section>
          <h3 className="mb-1 text-xl font-bold text-paint">Touch</h3>
          <p className="text-pretty">Put your left thumb anywhere on the left side to move, and push it all the way up to sprint. Drag on the right side to look. You can keep turning while you hold the fire button.</p>
        </section>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ full-screen states */

function Shade({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="absolute inset-0 overflow-y-auto bg-linear-to-r from-ink/95 via-ink/80 to-ink/45">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col justify-center px-[max(24px,env(safe-area-inset-left))] py-8 sm:px-10">{children}</div>
    </section>
  );
}

export function Pause({ game, onSheet }: { game: Game; onSheet: (s: "settings" | "controls" | "gunsmith") => void }) {
  const { level, training } = game.shown;
  return (
    <Shade label="Paused">
      <h2 className="text-5xl font-extrabold font-stretch-expanded sm:text-7xl">Paused</h2>
      <p className="mt-2 text-xl text-ash">
        {training ? "Training Ground" : `Level ${level.n}, ${level.name}`}
      </p>
      <div className="mt-8 flex w-full max-w-xs flex-col gap-1.5">
        <Button game={game} look="solid" autoFocus onClick={() => game.resume()}>
          Resume
        </Button>
        <Button game={game} onClick={() => game.retry()}>
          Restart level
        </Button>
        <Button game={game} onClick={() => onSheet("gunsmith")}>
          Loadout · Gunsmith
        </Button>
        <Button game={game} onClick={() => onSheet("settings")}>
          Settings
        </Button>
        <Button game={game} onClick={() => onSheet("controls")}>
          Controls
        </Button>
        {/* TEMPORARY screenshot taker (F9 key) — remove once README shots are taken */}
        <Button game={game} onClick={() => game.takeShot()}>
          Take screenshot
        </Button>
        <Button game={game} onClick={() => game.toMenu()}>
          Main menu
        </Button>
      </div>
    </Shade>
  );
}

function Tally({ r }: { r: Report }) {
  const rows: [string, string][] = [
    ["Kills", String(r.kills)],
    ["Headshots", String(r.heads)],
    ["Accuracy", `${Math.round(r.accuracy * 100)}%`],
    ["Time", minutes(r.seconds)],
  ];
  return (
    <div className="w-full max-w-sm text-lg tabular-nums">
      <dl className="grid grid-cols-2 gap-x-8 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <dt className="text-ash">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      {r.bonus.length > 0 && (
        <ul className="mt-4 space-y-1 border-t border-bone/20 pt-4">
          {r.bonus.map((b) => (
            <li key={b.text} className="flex justify-between">
              <span>{b.text}</span>
              <span className="font-semibold text-paint">+{number(b.points)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 flex items-baseline justify-between border-t border-bone/20 pt-3">
        <span>Score</span>
        <span className="text-5xl font-bold font-stretch-semi-condensed">{number(r.score)}</span>
      </p>
      <p className="mt-1 text-right text-ash">{r.record ? <span className="font-semibold text-paint">New best</span> : `Best ${number(r.best)}`}</p>
    </div>
  );
}

export function Cleared({ game, report: r }: { game: Game; report: Report }) {
  const [open, setOpen] = useState(false);
  // a moment's pause so a held trigger does not choose for you
  useEffect(() => {
    const t = window.setTimeout(() => setOpen(true), 650);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      const u = r.choices[Number(e.key) - 1];
      if (u) game.advance(u.id);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [game, r, open]);
  const dawn = r.level.n === 5;
  return (
    <Shade label="Level cleared">
      <div className="grid items-end gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-20">
        <div className="animate-rise">
          <p className="text-xl font-semibold text-paint">
            Level {r.level.n}, {r.level.name}
          </p>
          <h2 className="mb-7 text-5xl leading-none font-extrabold font-stretch-expanded sm:text-7xl">{dawn ? "You held till dawn" : "Cleared"}</h2>
          <Tally r={r} />
        </div>
        {r.next && (
          <div className="animate-rise [animation-delay:0.12s]">
            <h3 className="text-2xl font-bold font-stretch-semi-expanded">
              Next: {r.next.name}, {r.next.clock}
            </h3>
            <p className="mt-1 max-w-prose text-lg text-pretty">{dawn ? "The night is yours. Reinforcements keep landing for as long as you can stand." : r.next.brief}</p>
            {r.choices.length > 0 ? (
              <>
                <p className="mt-7 mb-2 text-lg text-ash">Take one upgrade to move out</p>
                <div className="flex flex-col gap-1.5">
                  {r.choices.map((u, i) => (
                    <Button key={u.id} game={game} disabled={!open} onClick={() => game.advance(u.id)} className="group flex items-center gap-4 bg-bone/12 py-3 disabled:cursor-default">
                      <span className="w-5 shrink-0 text-center text-2xl font-bold text-paint group-hover:text-ink">{i + 1}</span>
                      <span>
                        <span className="block text-xl font-bold">{u.name}</span>
                        <span className="block font-medium text-ash group-hover:text-ink">{u.text}</span>
                      </span>
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <Button game={game} look="solid" disabled={!open} className="mt-7 w-full max-w-xs" onClick={() => game.advance(null)}>
                Start level {r.next.n}
              </Button>
            )}
            <button type="button" onClick={() => game.toMenu()} className="mt-4 min-h-11 px-1 text-lg font-semibold text-ash hover:text-bone">
              Main menu
            </button>
          </div>
        )}
      </div>
    </Shade>
  );
}

export function Down({ game, report: r }: { game: Game; report: Report }) {
  return (
    <Shade label="Level failed">
      <div className="animate-rise">
        <p className="text-xl font-semibold text-flare">
          Level {r.level.n}, {r.level.name}
        </p>
        <h2 className="mb-7 text-5xl leading-none font-extrabold font-stretch-expanded sm:text-7xl">You went down</h2>
        <Tally r={r} />
        <div className="mt-8 flex w-full max-w-sm flex-col gap-1.5">
          <Button game={game} look="solid" autoFocus onClick={() => game.retry()}>
            Try level {r.level.n} again
          </Button>
          <Button game={game} onClick={() => game.toMenu()}>
            Main menu
          </Button>
        </div>
      </div>
    </Shade>
  );
}

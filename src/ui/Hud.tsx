import { useEffect, useRef, useState } from "react";
import type { Game, PickupInfo } from "../game/game";
import type { Level } from "../game/levels";
import { cn } from "../utils/cn";
import { Icon, Key, keyLabel, number, useGame } from "./bits";
import { centre, chart, compass, minimap, type Marks } from "./hud-canvas";

interface Feed {
  id: number;
  at: number;
  total: number;
  lines: { text: string; points: number }[];
}

function PickupWeaponIcon({ type }: { type: PickupInfo["weaponType"] }) {
  return (
    <svg viewBox="0 0 96 40" fill="currentColor" aria-hidden="true" className="h-8 w-[58px] drop-shadow-[0_2px_2px_rgba(0,0,0,0.7)]">
      {type === "rifle" ? (
        <>
          <path d="M5 16h10l8 3h8v-4h26l7 2h21v4H64l-5 3H39l-3 10h-8l1-10h-7l-5-4H5z" />
          <path d="M31 12h30v3H31zM38 7h15v5H38zM43 23h8l4 10h-8zM64 14h7v2h-7z" />
          <path d="M76 17h14v3H76z" />
        </>
      ) : type === "pistol" ? (
        <>
          <path d="M11 11h52l7 5h13v5H64l-5 3H38l-3 12h-9l1-12h-7l-5-5h-4z" />
          <path d="M17 8h43v3H17zM39 24h8l4 12h-9zM65 13h8v3h-8z" />
        </>
      ) : (
        <>
          <path d="M7 9h58l8 6h13v7H69l-6 4H38l-3 12h-9l1-12h-8l-7-6H7z" />
          <path d="M13 6h48v3H13zM25 12h5v10h-5zM43 26h10l4 11H45zM72 13h8v3h-8z" />
        </>
      )}
      <path d="M8 5h20" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.55" />
    </svg>
  );
}

/** Heads-up display. Text that changes every frame is written straight to the page, not through React. */
export function Hud({ game, touch }: { game: Game; touch: boolean }) {
  const map = useRef<HTMLCanvasElement>(null);
  const strip = useRef<HTMLCanvasElement>(null);
  const mid = useRef<HTMLCanvasElement>(null);
  const score = useRef<HTMLSpanElement>(null);
  const left = useRef<HTMLSpanElement>(null);
  const mag = useRef<HTMLSpanElement>(null);
  const reserve = useRef<HTMLSpanElement>(null);
  const weapon = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const health = useRef<HTMLSpanElement>(null);
  const reload = useRef<HTMLDivElement>(null);
  const reloadBar = useRef<HTMLDivElement>(null);
  const frags = useRef<HTMLSpanElement>(null);
  const marks = useRef<Marks>({ hit: 0, kill: false, head: false });
  const [feed, setFeed] = useState<Feed | null>(null);
  const [note, setNote] = useState<{ id: number; text: string; good: boolean } | null>(null);
  // the first level begins before this display exists, so start with its card already up
  const [intro, setIntro] = useState<{ id: number; level: Level } | null>(() => ({ id: 0, level: game.shown.level }));
  const [strike, setStrike] = useState({ kills: 0, need: 7 });
  const [hint, setHint] = useState("");
  const [pickup, setPickup] = useState<PickupInfo | null>(null);
  const [stationNear, setStationNear] = useState(false);

  useEffect(() => {
    let n = 0;
    return game.on((e) => {
      n++;
      if (e.type === "hit") {
        const m = marks.current;
        // a kill marker is never cut short by the next plain hit
        if (m.kill && m.hit > 0.12 && !e.kill) return;
        m.hit = e.kill ? 0.42 : 0.24;
        m.kill = e.kill;
        m.head = e.head;
      } else if (e.type === "score") {
        const now = performance.now();
        const sum = e.lines.reduce((s, l) => s + l.points, 0);
        setFeed((f) => {
          const join = f && now - f.at < 1500;
          return { id: n, at: now, total: (join ? f.total : 0) + sum, lines: [...(join ? f.lines : []), ...e.lines].slice(-4) };
        });
      } else if (e.type === "toast") setNote({ id: n, text: e.text, good: e.tone === "good" });
      else {
        setIntro({ id: n, level: e.level });
        setFeed(null);
        setNote(null);
      }
    });
  }, [game]);

  useEffect(() => {
    const plan = chart(game.world);
    const old: Record<string, string | number> = {};
    // only touch the page when a value really changes
    const put = (k: string, v: string | number, f: () => void) => {
      if (old[k] === v) return;
      old[k] = v;
      f();
    };
    let shown = game.view.score;
    return game.onFrame((dt) => {
      const v = game.view;
      if (map.current) minimap(map.current, plan, game);
      if (strip.current) compass(strip.current, game);
      marks.current.hit = Math.max(0, marks.current.hit - dt);
      if (mid.current) centre(mid.current, game, marks.current);

      shown = v.score < shown ? v.score : Math.min(v.score, shown + Math.max(4, (v.score - shown) * 9 * dt));
      put("score", Math.round(shown), () => score.current && (score.current.textContent = number(shown)));
      const training = game.shown.training;
      put("left", `${v.left}:${training}`, () => left.current && (left.current.textContent = training ? "4 targets · ∞ ammo" : v.left === 1 ? "1 hostile left" : `${v.left} hostiles left`));
      const low = v.mag <= v.size * 0.25;
      put("mag", v.mag, () => mag.current && (mag.current.textContent = String(v.mag)));
      put("low", low ? 1 : 0, () => mag.current?.classList.toggle("text-flare", low));
      put("reserve", v.reserve, () => reserve.current && (reserve.current.textContent = Number.isFinite(v.reserve) ? String(v.reserve) : "∞"));
      put("weapon", v.weapon, () => weapon.current && (weapon.current.textContent = v.weapon));
      put("frags", v.frags, () => frags.current && (frags.current.textContent = String(v.frags)));
      const hp = Math.max(0, Math.ceil(v.hp));
      put("hp", hp, () => {
        if (health.current) health.current.textContent = String(hp);
        if (bar.current) {
          bar.current.style.transform = `scaleX(${Math.max(0, v.hp / v.maxHp)})`;
          bar.current.classList.toggle("bg-flare", v.hp < v.maxHp * 0.35);
          bar.current.classList.toggle("bg-bone", v.hp >= v.maxHp * 0.35);
        }
      });
      if (reload.current && reloadBar.current) {
        put("reloading", v.reload >= 0 ? 1 : 0, () => (reload.current!.style.opacity = v.reload >= 0 ? "1" : "0"));
        if (v.reload >= 0) reloadBar.current.style.transform = `scaleX(${v.reload})`;
      }
      put("strike", `${v.kills}/${v.need}`, () => setStrike({ kills: v.kills, need: v.need }));
      put("hint", v.hint, () => setHint(v.hint));
      const prompt = v.pickup ? JSON.stringify(v.pickup) : "";
      put("pickup", prompt, () => setPickup(v.pickup ? { ...v.pickup } : null));
      put("stationNear", v.stationNear ? 1 : 0, () => setStationNear(v.stationNear));
    });
  }, [game]);

  const b = game.input.bind;
  const HELP: [string[], string][] = [
    [[keyLabel(b.up), keyLabel(b.left), keyLabel(b.down), keyLabel(b.right)], "Move"],
    [[keyLabel(b.sprint)], "Sprint"],
    [["Left click"], "Fire"],
    [["Right click"], "Aim"],
    [[keyLabel(b.reload)], "Reload"],
    [[keyLabel(b.pickup)], "Pick up"],
    [[keyLabel(b.frag)], "Frag"],
    [[keyLabel(b.melee)], "Melee"],
  ];

  const { level, paused, training } = useGame(game);
  const ready = strike.kills >= strike.need;
  return (
    <div className="over-scene pointer-events-none absolute inset-0 overflow-hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] tabular-nums">
      <div className="relative h-full w-full">
        <canvas ref={mid} className="absolute top-1/2 left-1/2 size-[380px] -translate-x-1/2 -translate-y-1/2" aria-hidden="true" />

        {pickup && !paused && (
          <div className={cn("absolute left-1/2 z-10 w-[min(92vw,390px)] -translate-x-1/2", touch ? "bottom-[21%]" : "bottom-[18%]")}>
            <div className="relative flex min-h-[78px] items-stretch border border-bone/20 bg-[#111517]/95 text-left shadow-[0_10px_32px_rgba(0,0,0,0.55)] backdrop-blur-md">
              <div className="w-[3px] shrink-0 bg-paint" />
              <div className="flex w-[76px] shrink-0 flex-col items-center justify-center gap-1 border-r border-bone/10 bg-bone/[0.04] text-bone/85">
                <PickupWeaponIcon type={pickup.weaponType} />
                <span className="text-[8px] font-extrabold tracking-[0.16em] text-bone/55">{pickup.weaponType === "rifle" ? "K4 CARBINE" : pickup.weaponType === "pistol" ? "P2 SIDEARM" : "50 GS"}</span>
              </div>
              <div className="min-w-0 flex-1 px-3 py-2">
                <div className="flex items-center justify-between gap-2 text-[9px] font-bold tracking-[0.18em] text-paint">
                  <span>GROUND WEAPON</span><span className="text-bone/55">{pickup.mode === "add" ? "ADD" : pickup.mode === "replace" ? "REPLACE" : "SWAP"}</span>
                </div>
                <p className="mt-0.5 truncate text-[17px] leading-tight font-bold font-stretch-semi-expanded">{pickup.name}</p>
                <p className="truncate text-[10px] font-medium tracking-wide text-bone/65">{pickup.detail || "STANDARD CONFIGURATION"}</p>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-[9px] font-bold tracking-wide text-ash">
                  <span className="shrink-0">{pickup.mag} / {pickup.reserve} ROUNDS</span>
                  <span className="truncate text-bone/65">{pickup.drop ? `${pickup.mode === "replace" ? "REPLACES" : "DROPS"} ${pickup.drop}` : "ADDS TO LOADOUT"}</span>
                </div>
              </div>
              <div className="flex w-[66px] shrink-0 flex-col items-center justify-center gap-1 border-l border-bone/10 bg-black/20 px-1.5">
                {!touch ? <Key>{keyLabel(game.input.bind.pickup)}</Key> : <span className="rounded-xs border border-paint/60 px-2 py-0.5 text-[10px] font-bold tracking-widest text-paint">TAP</span>}
                <span className="text-center text-[8px] font-extrabold tracking-[0.14em] text-bone">PICK UP</span>
              </div>
            </div>
            <div className="flex h-[3px] justify-end bg-bone/10"><div className="w-[26%] bg-paint" /></div>
          </div>
        )}

        {stationNear && !paused && (
          <div className={cn("absolute left-1/2 z-10 w-[min(92vw,350px)] -translate-x-1/2", touch ? "bottom-[21%]" : "bottom-[18%]")}>
            <div className="flex min-h-14 items-center gap-3 border border-paint/55 bg-[#111517]/95 px-3 py-2 shadow-[0_10px_32px_rgba(0,0,0,0.55)] backdrop-blur-md">
              <span className="flex size-9 shrink-0 items-center justify-center border border-bone/15 bg-bone/[0.05] text-paint">
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="13" rx="1.5" /><path d="M2 20h20M8 17l-1 3m9-3 1 3M7 8h10M7 11h6" />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[9px] font-bold tracking-[0.18em] text-paint">RANGE ARMORY</span>
                <span className="block truncate text-sm font-bold text-bone">Open laptop · guns, grenades & bot setup</span>
              </span>
              {!touch ? <Key>{keyLabel(game.input.bind.pickup)}</Key> : <span className="text-[9px] font-extrabold tracking-widest text-paint">USE BUTTON</span>}
            </div>
          </div>
        )}

        {/* where you are */}
        <div className={cn("absolute", touch ? "top-3 left-3" : "top-6 left-6")}>
          <canvas ref={map} className={cn("block rounded-xs bg-ink/55", touch ? "size-[104px]" : "size-[176px]")} aria-hidden="true" />
          <span ref={left} className={cn("mt-2 block font-semibold font-stretch-semi-condensed", touch ? "text-sm" : "text-lg")} />
        </div>
        <canvas ref={strip} className={cn("absolute left-1/2 h-10 -translate-x-1/2", touch ? "top-3 w-[min(38vw,340px)] portrait:hidden" : "top-6 w-[min(42vw,480px)]")} aria-hidden="true" />

        {/* score */}
        <div className={cn("absolute text-right", touch ? "top-2.5 right-[74px]" : "top-5 right-7")}>
          <span className="sr-only">Score</span>
          <span ref={score} className={cn("block leading-none font-bold font-stretch-semi-condensed", touch ? "text-3xl" : "text-5xl")}>
            0
          </span>
          <span className={cn("mt-1.5 block font-semibold font-stretch-semi-condensed", touch ? "text-sm" : "text-lg")}>{training ? "Training Ground" : `Level ${level.n}, ${level.name}`}</span>
        </div>

        {/* what the last kill was worth */}
        {feed && (
          <div key={feed.id} className={cn("absolute animate-feed", touch ? "top-[56%] left-[calc(50%+44px)]" : "top-[calc(50%+18px)] left-[calc(50%+78px)]")}>
            <p className={cn("origin-left animate-stamp leading-none font-bold text-paint font-stretch-semi-condensed", touch ? "text-2xl" : "text-4xl")}>+{feed.total}</p>
            <ul className={cn("mt-1.5 leading-snug font-semibold whitespace-nowrap font-stretch-semi-condensed", touch ? "text-sm" : "text-base")}>
              {feed.lines.map((l, i) => (
                <li key={i}>{l.text}</li>
              ))}
            </ul>
          </div>
        )}

        {/* one message at a time, above the fight */}
        {note && (
          <p
            key={note.id}
            role="status"
            className={cn(
              "absolute left-1/2 -translate-x-1/2 animate-note rounded-xs bg-ink/60 px-4 py-1.5 font-semibold whitespace-nowrap font-stretch-semi-condensed",
              touch ? "top-[17%] text-base portrait:top-[23%]" : "top-[13%] text-xl",
              note.good && "text-paint",
            )}
          >
            {note.text}
            {note.good && ready && !touch && (
              <span className="ml-3">
                <Key>X</Key>
              </span>
            )}
          </p>
        )}

        {/* prompts */}
        <div className={cn("absolute left-1/2 -translate-x-1/2 text-center", touch ? "bottom-[31%]" : "bottom-[27%]")}>
          <div ref={reload} className="mx-auto h-1 w-36 overflow-hidden bg-bone/25 opacity-0 transition-opacity">
            <div ref={reloadBar} className="h-full origin-left bg-bone" />
          </div>
          {hint && (
            <p className="mt-3 rounded-xs bg-ink/60 px-3 py-1.5 text-lg font-semibold whitespace-nowrap font-stretch-semi-condensed">
              {hint === "click" ? (
                "Click to look around with the mouse"
              ) : hint === "swap" ? (
                <>Out of rifle rounds {!touch && <Key>{keyLabel(game.input.bind.swap)}</Key>} for the sidearm</>
              ) : (
                <>Reload {!touch && <Key>{keyLabel(game.input.bind.reload)}</Key>}</>
              )}
            </p>
          )}
        </div>

        {/* health */}
        <div className={cn("absolute", touch ? "bottom-3 left-1/2 w-40 -translate-x-1/2" : "bottom-8 left-7 w-60")}>
          <div className="flex items-end gap-3">
            <div className="mb-1.5 h-1.5 flex-1 overflow-hidden bg-ink/55">
              <div ref={bar} className="h-full origin-left bg-bone transition-transform duration-150" />
            </div>
            <span ref={health} className={cn("w-11 leading-none font-bold font-stretch-semi-condensed", touch ? "text-lg" : "text-2xl")} />
            <span className="sr-only">health</span>
          </div>
        </div>

        {/* weapon */}
        <div className={cn("absolute", touch ? "bottom-8 left-1/2 -translate-x-1/2 text-center" : "right-7 bottom-7 text-right")}>
          {!touch && (
            <div className="mb-3 flex items-center justify-end gap-3">
              <span className="flex gap-[3px]" role="img" aria-label={`Air strike: ${strike.kills} of ${strike.need} kills`}>
                {Array.from({ length: strike.need }, (_, i) => (
                  <i key={i} className={cn("block h-3.5 w-1.5", i < strike.kills ? "bg-paint" : "bg-bone/25")} />
                ))}
              </span>
              <Icon name="strike" className={cn("size-7", ready ? "text-paint" : "text-bone/60")} />
            </div>
          )}
          <div className={cn("flex items-baseline gap-2 leading-none font-stretch-condensed", touch ? "justify-center" : "justify-end")}>
            <span ref={mag} className={cn("font-bold", touch ? "text-4xl" : "text-7xl")} />
            <span ref={reserve} className={cn("font-semibold text-bone/80", touch ? "text-xl" : "text-3xl")} />
          </div>
          <div className={cn("mt-1.5 flex items-center gap-3 font-semibold font-stretch-semi-condensed", touch ? "hidden" : "justify-end text-lg")}>
            <span ref={weapon} />
            <span className="flex items-center gap-1">
              <Icon name="frag" className="size-5" />
              <span ref={frags} />
            </span>
          </div>
        </div>

        {/* arrival card */}
        {intro && (
          <div key={intro.id} className={cn("absolute animate-intro", touch ? "bottom-[36%] left-4 max-w-[62vw]" : "bottom-[19%] left-7 max-w-[34rem]")} onAnimationEnd={() => setIntro(null)}>
            <p className={cn("font-semibold text-paint", touch ? "text-base" : "text-xl")}>
              {intro.level.clock}, level {intro.level.n}
            </p>
            <p className={cn("leading-none font-extrabold font-stretch-expanded", touch ? "text-3xl" : "text-6xl")}>{intro.level.name}</p>
            <p className={cn("mt-2 leading-snug font-medium", touch ? "text-sm" : "text-lg")}>{intro.level.brief}</p>
          </div>
        )}

        {/* first minute only */}
        {!touch && intro?.level.n === 1 && (
          <dl key={`h${intro.id}`} className="absolute bottom-9 left-1/2 hidden -translate-x-1/2 animate-help items-center gap-6 rounded-xs bg-ink/60 px-5 py-2.5 lg:flex">
            {HELP.map(([keys, text]) => (
              <div key={text} className="flex items-center gap-2 text-base font-semibold whitespace-nowrap font-stretch-semi-condensed">
                <dt className="flex gap-1">
                  {keys.map((k) => (
                    <Key key={k}>{k}</Key>
                  ))}
                </dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}

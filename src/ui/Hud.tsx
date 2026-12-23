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
      put("left", v.left, () => left.current && (left.current.textContent = v.left === 1 ? "1 hostile left" : `${v.left} hostiles left`));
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

  const { level } = useGame(game);
  const ready = strike.kills >= strike.need;
  return (
    <div className="over-scene pointer-events-none absolute inset-0 overflow-hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] tabular-nums">
      <div className="relative h-full w-full">
        <canvas ref={mid} className="absolute top-1/2 left-1/2 size-[380px] -translate-x-1/2 -translate-y-1/2" aria-hidden="true" />

        {pickup && (
          <div className={cn("absolute left-1/2 -translate-x-1/2 rounded-sm border border-bone/20 bg-ink/85 px-5 py-3 text-center shadow-xl", touch ? "top-[58%] w-[min(82vw,360px)]" : "top-[57%] w-[min(360px,40vw)]")}>
            <p className="text-xs font-bold tracking-[0.2em] text-paint">WEAPON PICKUP</p>
            <p className="mt-1 text-xl font-bold font-stretch-semi-expanded">{pickup.name}</p>
            <p className="text-sm text-bone/75">{pickup.detail || "Standard configuration"}</p>
            <p className="mt-1 text-sm font-semibold">{pickup.mag} / {pickup.reserve} rounds</p>
            <p className="mt-1 text-xs text-ash">Drop: {pickup.drop}</p>
            {!touch && <p className="mt-2 text-sm font-bold text-paint"><Key>{keyLabel(game.input.bind.pickup)}</Key> Pick up</p>}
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
          <span className={cn("mt-1.5 block font-semibold font-stretch-semi-condensed", touch ? "text-sm" : "text-lg")}>{`Level ${level.n}, ${level.name}`}</span>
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

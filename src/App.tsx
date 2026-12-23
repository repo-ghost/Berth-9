import { useEffect, useRef, useState } from "react";
import { Game } from "./game/game";
import { load, store, type Settings } from "./game/save";
import { useGame } from "./ui/bits";
import { lockPhoneLandscape } from "./ui/phone";
import { Hud } from "./ui/Hud";
import { Menu } from "./ui/Menu";
import { Cleared, ControlsSheet, Down, Pause, SettingsSheet } from "./ui/Panels";
import { Touch } from "./ui/Touch";
import { Gunsmith } from "./ui/Gunsmith";
import { TrainingArmory } from "./ui/TrainingArmory";

type SheetName = "settings" | "controls" | "gunsmith" | null;

function Loading({ progress, text }: { progress: number; text: string }) {
  return (
    <div className="absolute inset-0 flex flex-col justify-end bg-ink px-6 pb-[max(40px,env(safe-area-inset-bottom))] sm:px-10 lg:px-16" role="status">
      <img src="logo.svg" alt="Berth 9" className="w-[min(560px,82vw)] max-w-full drop-shadow-[0_4px_18px_rgba(0,0,0,0.55)]" />
      <div className="mt-8 h-0.5 bg-bone/20">
        <div className="h-full origin-left bg-paint transition-transform duration-300" style={{ transform: `scaleX(${progress})` }} />
      </div>
      <p className="mt-3 text-lg font-medium text-ash">Building the port: {text.toLowerCase()}</p>
    </div>
  );
}

function Trouble({ text }: { text: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-start justify-center gap-5 bg-ink px-6 sm:px-16" role="alert">
      <p className="max-w-lg text-2xl font-semibold text-balance">{text}</p>
      <button type="button" className="min-h-12 rounded-xs bg-paint px-6 text-lg font-semibold text-ink hover:bg-bone" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}

function Screens({ game, settings, onSettings }: { game: Game; settings: Settings; onSettings: (s: Settings) => void }) {
  const s = useGame(game);
  const [sheet, setSheet] = useState<SheetName>(null);

  // browsers only allow sound after a real press, so take the first one going
  useEffect(() => {
    const wake = () => game.wake();
    const kinds = ["pointerup", "keydown", "click"] as const;
    for (const k of kinds) window.addEventListener(k, wake);
    return () => {
      for (const k of kinds) window.removeEventListener(k, wake);
    };
  }, [game]);

  if (s.error) return <Trouble text={s.error} />;
  if (s.phase === "load") return <Loading progress={s.loading} text={s.loadingText} />;
  const run = s.phase === "play";
  return (
    <>
      {run && <Hud game={game} touch={s.touch} />}
      {run && s.touch && !s.paused && <Touch game={game} />}
      {s.phase === "menu" && <Menu game={game} busy={sheet !== null} onSheet={setSheet} />}
      {run && s.paused && !s.armory && <Pause game={game} onSheet={setSheet} />}
      {run && s.armory && <TrainingArmory game={game} onGunsmith={() => { game.closeTrainingArmory(); setSheet("gunsmith"); }} />}
      {s.phase === "clear" && s.report && <Cleared game={game} report={s.report} />}
      {s.phase === "over" && s.report && <Down game={game} report={s.report} />}
      {sheet === "settings" && <SettingsSheet settings={settings} onChange={onSettings} onClose={() => setSheet(null)} inRun={run} />}
      {sheet === "controls" && <ControlsSheet touch={s.touch} settings={settings} onChange={onSettings} onClose={() => setSheet(null)} />}
      {sheet === "gunsmith" && <Gunsmith builds={settings.gunsmith} onBuildChange={(gunsmith) => onSettings({ ...settings, gunsmith })} onClose={() => setSheet(null)} />}
    </>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState<Settings>(() => load().settings);
  const [game, setGame] = useState<Game | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(settings);
  latest.current = settings;

  // graphics quality is baked into textures and buffers, so changing it builds a new game
  useEffect(() => {
    let g: Game;
    try {
      g = new Game(host.current!, latest.current);
    } catch (e) {
      console.error(e);
      setFailed(true);
      return;
    }
    if (import.meta.env.DEV) (window as unknown as { game: Game }).game = g;
    setGame(g);
    return () => {
      g.dispose();
      setGame(null);
    };
  }, [settings.quality]);

  const change = (s: Settings) => {
    setSettings(s);
    store({ settings: s });
    game?.tune(s);
  };

  // Right mouse is aim, so the browser menu never belongs here — block it
  // on the whole site (menus and sheets included), not just the canvas.
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    document.addEventListener("contextmenu", block);
    return () => document.removeEventListener("contextmenu", block);
  }, []);

  // Phones: the first tap anywhere is our one browser-allowed moment to go
  // fullscreen + landscape (the Play button re-arms it). No-op on desktop.
  useEffect(() => {
    const go = () => void lockPhoneLandscape();
    window.addEventListener("pointerdown", go, { once: true });
    return () => window.removeEventListener("pointerdown", go);
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-ink">
      <div ref={host} className="absolute inset-0 touch-none" />
      {failed ? (
        <Trouble text="This game needs WebGL 2, and this browser has it switched off or does not support it. Try a current version of Chrome, Edge, Firefox or Safari." />
      ) : game ? (
        <Screens game={game} settings={settings} onSettings={change} />
      ) : (
        <Loading progress={0} text="starting" />
      )}
    </div>
  );
}

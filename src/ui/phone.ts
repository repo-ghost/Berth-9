/**
 * Phone detection + one-shot fullscreen/landscape lock.
 *
 * Browsers only allow fullscreen and orientation lock from a real user
 * gesture (a tap), and iOS Safari on iPhone exposes neither API - so every
 * call here fails silently and the portrait "rotate" hint covers that case.
 * Tablets (coarse pointer, big short edge) deliberately do not count as
 * phones and are never forced fullscreen.
 */
export function isPhone(): boolean {
  if (typeof window === "undefined") return false;
  if (!window.matchMedia("(pointer: coarse)").matches) return false;
  if (navigator.maxTouchPoints === 0) return false;
  const shortEdge = Math.min(window.screen.width, window.screen.height);
  const phoneUA = /Android.*Mobile|iPhone|iPod|Windows Phone/i.test(navigator.userAgent);
  return shortEdge <= 520 || phoneUA;
}

let attempted = false;

/** Orientation lock is missing from some browsers' TS DOM types; call it safely. */
async function lockOrientation(): Promise<boolean> {
  const o = screen.orientation as ScreenOrientation & { lock?: (a: string) => Promise<void> };
  if (!o.lock) return false;
  try {
    await o.lock("landscape");
    return true;
  } catch {
    return false;
  }
}

/**
 * Best-effort: go fullscreen, then lock landscape. Call from a tap/click
 * handler. `force` re-arms after the user deliberately exits fullscreen
 * (the Play button uses it; joining the site only tries once).
 */
export async function lockPhoneLandscape(force = false): Promise<void> {
  if (!isPhone()) return;
  if (await lockOrientation()) return; // already fullscreen + locked
  if (attempted && !force) return;
  attempted = true;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return;
  } catch {
    try {
      await el.requestFullscreen?.();
    } catch {
      return;
    }
  }
  await lockOrientation(); // desktop-grade browsers / iOS: the rotate hint covers portrait
}

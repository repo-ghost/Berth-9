/**
 * Phone detection + fullscreen/landscape lock.
 *
 * Browsers only allow fullscreen from a real user gesture (a tap), and
 * iPhone Safari exposes no fullscreen/orientation-lock API at all - there
 * every site is blocked, so we simply do nothing there. Android Chrome
 * honours both. Tablets (coarse pointer, big short edge) deliberately do
 * not count as phones and are never forced fullscreen.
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
 *
 * The fullscreen request is issued synchronously, before any await:
 * some mobile browsers only honour it inside the gesture's own call stack.
 */
export async function lockPhoneLandscape(force = false): Promise<void> {
  if (!isPhone()) return;
  if (document.fullscreenElement) {
    void lockOrientation();
    return;
  }
  if (attempted && !force) return;
  attempted = true;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  let pending: Promise<void> | void;
  try {
    pending = el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.();
  } catch {
    try {
      pending = el.requestFullscreen?.();
    } catch {
      return;
    }
  }
  try {
    await pending;
  } catch {
    return;
  }
  await lockOrientation();
}

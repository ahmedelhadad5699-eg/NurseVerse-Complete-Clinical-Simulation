/**
 * Fullscreen mode for the simulation.
 *
 * Browsers only allow fullscreen from a real tap, so nothing here runs on load:
 * the student asks for it and can leave it again from a control inside the page.
 * When the browser refuses - or the student swipes back out of it - the
 * simulation carries on in the ordinary page, because fullscreen is a mode and
 * not the only way to work.
 */

const doc = typeof document !== 'undefined' ? document : null;

export function isFullscreen() {
  if (!doc) return false;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function canFullscreen() {
  if (!doc || !doc.documentElement) return false;
  const el = doc.documentElement;
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
}

export async function enterFullscreen(el) {
  if (!doc) return false;
  const target = el || doc.documentElement;
  const request = target.requestFullscreen || target.webkitRequestFullscreen;
  if (!request) return false;
  try {
    // navigationUI hides the browser's own chrome where the browser supports it.
    await request.call(target, { navigationUI: 'hide' });
    return true;
  } catch (err) {
    return false;
  }
}

export async function exitFullscreen() {
  if (!doc) return false;
  const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
  if (!exit) return false;
  try {
    await exit.call(doc);
    return true;
  } catch (err) {
    return false;
  }
}

/** Keep the layout class in step with whatever the browser thinks the mode is. */
export function syncFullscreenClass() {
  if (!doc || !doc.body) return false;
  const on = isFullscreen();
  doc.body.classList.toggle('is-fullscreen', on);
  return on;
}

export function watchFullscreen(fn) {
  if (!doc) return;
  const handler = () => fn(syncFullscreenClass());
  doc.addEventListener('fullscreenchange', handler);
  doc.addEventListener('webkitfullscreenchange', handler);
  if (doc.body) syncFullscreenClass();
}

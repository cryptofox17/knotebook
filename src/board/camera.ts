import { unionRect } from '../shared/geometry';
import type { Rect } from '../shared/model';
import { type MatColor, matFill, matIsDark, toolTones } from '../shared/style';
import { type Camera, get, set, visibleIds } from './store';

/** Everything around a board takes the colour it lies on, and what is written straight on it stays readable. */
export function lieOn(mat: MatColor | null) {
  const el = document.documentElement;
  if (mat) { el.dataset.mat = matIsDark(mat) ? 'dark' : 'light'; el.style.setProperty('--mat', matFill(mat)); }
  else { delete el.dataset.mat; el.style.removeProperty('--mat'); }
  // Without a colour it is paper, and that is only ever dark.
  const tones = Object.entries(toolTones(mat ? matFill(mat) : '#1c1a33'));
  for (const [name, hex] of tones) el.style.setProperty(name, hex);
  return () => { delete el.dataset.mat; el.style.removeProperty('--mat'); for (const [name] of tones) el.style.removeProperty(name); };
}

export const MIN_ZOOM = 0.03;
export const MAX_ZOOM = 3;
const viewSize = () => ({ w: window.innerWidth, h: window.innerHeight });

export const toWorld = (sx: number, sy: number, c: Camera = get().camera) => ({ x: (sx - c.x) / c.z, y: (sy - c.y) / c.z });

export function pan(dx: number, dy: number) {
  stopGlide();
  const c = get().camera;
  set({ camera: { ...c, x: c.x + dx, y: c.y + dy } });
}

export function zoomAt(sx: number, sy: number, factor: number) {
  stopGlide();
  const c = get().camera;
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.z * factor));
  const p = toWorld(sx, sy, c);
  set({ camera: { z, x: sx - p.x * z, y: sy - p.y * z } });
}

export const zoomBy = (factor: number) => zoomAt(viewSize().w / 2, viewSize().h / 2, factor);

let glide = 0;
const stopGlide = () => cancelAnimationFrame(glide);
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function glideTo(to: Camera, ms = 260) {
  stopGlide();
  if (calm()) return set({ camera: to });
  const from = get().camera;
  const began = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - began) / ms);
    const e = 1 - (1 - t) ** 3;
    set({ camera: { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z + (to.z - from.z) * e } });
    if (t < 1) glide = requestAnimationFrame(step);
  };
  glide = requestAnimationFrame(step);
}

function fit(box: Rect, maxZoom: number): Camera {
  const { w, h } = viewSize();
  const z = Math.max(MIN_ZOOM, Math.min(maxZoom, (w - 120) / box.w, (h - 200) / box.h));
  return { z, x: w / 2 - (box.x + box.w / 2) * z, y: h / 2 - (box.y + box.h / 2) * z };
}

export function fitBoard(smooth = false) {
  const { doc } = get();
  const box = unionRect(visibleIds(doc).map((id) => doc.nodes[id]));
  const to = fit(box ?? { x: -1, y: -1, w: 2, h: 2 }, 1);
  if (smooth) glideTo(to);
  else set({ camera: to });
}

/** Brings these nodes into view, all of them at once. */
export function show(ids: string[]) {
  const { doc } = get();
  const box = unionRect(ids.map((id) => doc.nodes[id]).filter(Boolean));
  if (box) glideTo(fit(box, 1));
}

/** Moves the view just enough to show a node, so typing never runs off screen. */
export function reveal(id: string) {
  const n = get().doc.nodes[id];
  if (n) revealRect(n);
}

export function revealRect(n: Rect) {
  const c = get().camera;
  const { w, h } = viewSize();
  const m = { x: 60, top: 80, bottom: 150 };
  const [left, top] = [n.x * c.z + c.x, n.y * c.z + c.y];
  const [right, bottom] = [left + n.w * c.z, top + n.h * c.z];
  const dx = left < m.x ? m.x - left : right > w - m.x ? Math.max(w - m.x - right, m.x - left) : 0;
  const dy = top < m.top ? m.top - top : bottom > h - m.bottom ? Math.max(h - m.bottom - bottom, m.top - top) : 0;
  if (dx || dy) glideTo({ ...c, x: c.x + dx, y: c.y + dy }, 180);
}

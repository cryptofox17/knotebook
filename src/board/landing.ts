import { inMindMap, sizeHint } from '../shared/doc';
import { contains, distance } from '../shared/geometry';
import type { BoardNode, Kind, Rect } from '../shared/model';
import { toWorld } from './camera';
import { get, visibleIds } from './store';

/** Where the mouse is, on screen. */
export const pointer = { x: innerWidth / 2, y: innerHeight / 2 };
let used = false;
/** Where the mouse was at the last click, drop or arrow key. Until it moves again, it is not pointing anywhere new. */
let parked: { x: number; y: number } | null = null;

export function track(e: PointerEvent) {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  used = true;
}
export const park = () => { parked = { ...pointer }; };

/** Moved on purpose since then, not just nudged by a hand on the desk. */
export const moved = () => used && (!parked || Math.hypot(pointer.x - parked.x, pointer.y - parked.y) > 10);
const pointing = () =>
  moved() && !!document.elementFromPoint(pointer.x, pointer.y)?.closest('.board');

/**
 * Where something new goes, as the middle of it. Exactly under the mouse if that was just moved there,
 * whatever else is in that place. Otherwise next to what is selected, so the mouse is never needed.
 */
export function landing(kind: Kind): { x: number; y: number; exact: boolean } {
  const { doc, selection } = get();
  const p = toWorld(pointer.x, pointer.y);
  const last = doc.nodes[[...selection].at(-1) ?? ''];
  if (pointing()) return { ...p, exact: true };
  const size = sizeHint(kind);
  if (last) return { ...nextTo(last, size), exact: false };
  const middle = toWorld(innerWidth / 2, innerHeight / 2);
  const there = visibleIds(doc).map((id) => doc.nodes[id]).find((n) => n.kind !== 'section' && contains(n, middle.x, middle.y));
  return { ...(there ? nextTo(there, size) : middle), exact: false };
}

const GAP = 24;
function nextTo(n: BoardNode, size: { w: number; h: number }) {
  const { doc } = get();
  const others = Object.values(doc.nodes).filter((o) => o.kind !== 'section');
  // Inside a selected section: the first free place in its top row.
  const box: Rect = n.kind === 'section' ? { x: n.x + GAP, y: n.y + GAP, ...size } : { x: n.x + n.w + GAP, y: n.y, ...size };
  // Beside a mind map, not in between its branches.
  if (n.kind !== 'section' && inMindMap(doc, n.id)) box.y = n.y + n.h / 2 - size.h / 2;
  for (;;) {
    const hit = others.find((o) => distance(o, box) < 8);
    if (!hit) return { x: box.x + size.w / 2, y: box.y + size.h / 2 };
    box.x = hit.x + hit.w + GAP;
  }
}

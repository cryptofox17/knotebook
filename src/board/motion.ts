import { branchCurve, curvePath, curvePoint, linkCurve } from '../shared/geometry';
import type { BoardDoc, BoardNode, Rect } from '../shared/model';
import { calm } from './camera';

/**
 * Where things are on screen right now. Moving nodes and lines happens here, outside React,
 * so dragging and layout animations cost a few style writes per frame however big the board is.
 */
export interface LinkView { id: string; from: string; to: string; branch: boolean }
interface LinkEls { line: SVGPathElement; hit: SVGPathElement | null; label: HTMLElement | null }

const at = new Map<string, { x: number; y: number }>();
const tweens = new Map<string, { fx: number; fy: number; tx: number; ty: number; began: number }>();
const nodeEls = new Map<string, HTMLElement>();
const linkEls = new Map<string, LinkEls>();
let nodes: Record<string, BoardNode> = {};
let links: LinkView[] = [];
let frame = 0;
const DURATION = 200;

export function registerNode(id: string, el: HTMLElement | null) {
  if (!el) return void nodeEls.delete(id);
  nodeEls.set(id, el);
  paintNode(id);
}

export function registerLink(id: string, part: keyof LinkEls, el: Element | null) {
  const els = linkEls.get(id) ?? ({ line: null, hit: null, label: null } as unknown as LinkEls);
  (els as unknown as Record<string, Element | null>)[part] = el;
  if (!els.line && !els.hit && !els.label) linkEls.delete(id);
  else linkEls.set(id, els);
  if (el) fresh.add(id);
}
/** Lines that came onto the page since the last time, and have no shape yet. */
const fresh = new Set<string>();
export function drawFresh() {
  if (!fresh.size) return;
  paintLinks(undefined, fresh);
  fresh.clear();
}

export function rectOf(id: string): Rect | null {
  const n = nodes[id];
  const p = at.get(id);
  return n && p ? { x: p.x, y: p.y, w: n.w, h: n.h } : null;
}

function paintNode(id: string) {
  const p = at.get(id);
  const el = nodeEls.get(id);
  if (p && el) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
}

function paintLinks(touching?: (id: string) => boolean, only?: ReadonlySet<string>) {
  for (const l of links) {
    if (only && !only.has(l.id)) continue;
    if (touching && !touching(l.from) && !touching(l.to)) continue;
    // On a big board most lines are out of sight, and not on the page at all.
    const els = linkEls.get(l.id);
    if (!els) continue;
    const a = rectOf(l.from);
    const b = rectOf(l.to);
    if (!a || !b) continue;
    const p = l.branch ? branchCurve(a, b) : linkCurve(a, b);
    const d = curvePath(p);
    els.line?.setAttribute('d', d);
    els.hit?.setAttribute('d', d);
    if (els.label) {
      const m = curvePoint(p, 0.5);
      els.label.style.transform = `translate(${m.x}px, ${m.y}px) translate(-50%, -50%)`;
    }
  }
  watchers.forEach((w) => w());
}

/** For things that lie over the board and have to keep up with a node. */
const watchers = new Set<() => void>();
export function onMotion(fn: () => void) {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
}

/** Takes in a new document: things glide to their new places, new branches grow out of their parent. */
export function sync(doc: BoardDoc, visible: string[], linkViews: LinkView[], instant: string | null, jump: boolean) {
  nodes = doc.nodes;
  links = linkViews;
  const now = performance.now();
  const shown = new Set(visible);
  for (const id of at.keys()) {
    if (shown.has(id)) continue;
    at.delete(id);
    tweens.delete(id);
  }
  const still = jump || calm();
  for (const id of visible) {
    const n = nodes[id];
    let p = at.get(id);
    if (!p) {
      const from = !still && id !== instant && n.parent ? rectOf(n.parent) : null;
      p = from ? { x: from.x + from.w / 2 - n.w / 2, y: from.y + from.h / 2 - n.h / 2 } : { x: n.x, y: n.y };
      at.set(id, p);
    }
    const running = tweens.get(id);
    if (running && running.tx === n.x && running.ty === n.y) continue;
    tweens.delete(id);
    if (p.x !== n.x || p.y !== n.y) {
      if (still || id === instant) at.set(id, { x: n.x, y: n.y });
      else tweens.set(id, { fx: p.x, fy: p.y, tx: n.x, ty: n.y, began: now });
    }
    paintNode(id);
  }
  paintLinks();
  fresh.clear();
  cancelAnimationFrame(frame);
  if (tweens.size) frame = requestAnimationFrame(step);
}

function step(now: number) {
  const moved = new Set(tweens.keys());
  for (const [id, t] of tweens) {
    const k = Math.min(1, Math.max(0, (now - t.began) / DURATION));
    const e = 1 - (1 - k) ** 3;
    at.set(id, { x: t.fx + (t.tx - t.fx) * e, y: t.fy + (t.ty - t.fy) * e });
    if (k === 1) tweens.delete(id);
    paintNode(id);
  }
  paintLinks((id) => moved.has(id));
  if (tweens.size) frame = requestAnimationFrame(step);
}

/** Puts dragged nodes under the pointer. The document only changes when they are dropped. */
export function hold(ids: ReadonlySet<string>, dx: number, dy: number) {
  for (const id of ids) {
    const n = nodes[id];
    if (!n || !at.has(id)) continue;
    tweens.delete(id);
    at.set(id, { x: n.x + dx, y: n.y + dy });
    paintNode(id);
  }
  paintLinks((id) => ids.has(id));
}

export function resetMotion() {
  at.clear();
  tweens.clear();
}

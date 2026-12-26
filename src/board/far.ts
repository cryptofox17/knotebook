import { colorOf, inkInside, isNameless, isWaiting, lookOf, promptOf, shownText, sketchSize, thumbHeight, tonesOf } from '../shared/doc';
import { branchCurve, contains, curvePoint, linkCurve, overlaps, penPath } from '../shared/geometry';
import { type BoardDoc, type BoardNode, isSilent, isWidget, type Rect } from '../shared/model';
import { STICKERS, type StickerName } from '../shared/stickers';
import { boldOf, FREE_LINK, LINE_HEIGHT } from '../shared/style';
import { family, wrap } from './measure';
import { type LinkView, rectOf } from './motion';
import { get } from './store';

/**
 * Big boards. Up close only what is in sight exists on the page. From far away, when hundreds of things are in sight
 * at once, they are painted as one picture instead, which costs the same however many there are. Small boards never
 * get here: up to `MANY` things everything is simply there.
 */
export const MANY = 200;
const BACK = 150;

export interface View { far: boolean; area: Rect; z: number }

export function sight(): Rect {
  const c = get().camera;
  return { x: -c.x / c.z, y: -c.y / c.z, w: innerWidth / c.z, h: innerHeight / c.z };
}
const grown = (r: Rect, by: number): Rect => ({ x: r.x - r.w * by, y: r.y - r.h * by, w: r.w * (1 + by * 2), h: r.h * (1 + by * 2) });
const inside = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
/** Where it is now, which while dragging is not yet where the board says. */
export const near = (n: BoardNode, area: Rect) => overlaps(rectOf(n.id) ?? n, area) || overlaps(n, area);

/** What has to be on the page for where we are looking. The same object as before when nothing needs to change. */
export function look(ids: string[], doc: BoardDoc, before: View | null): View | null {
  if (ids.length <= MANY) return null;
  const view = sight();
  let count = 0;
  for (const id of ids) if (doc.nodes[id].kind !== 'section' && overlaps(doc.nodes[id], view)) count++;
  const far = count > (before?.far ? BACK : MANY);
  if (far) return before?.far ? before : { far, area: view, z: get().camera.z };
  if (before && !before.far && inside(view, before.area) && before.area.w < view.w * 3) return before;
  return { far, area: grown(view, count > 100 ? 0.15 : 0.4), z: get().camera.z };
}

// ---- painting ------------------------------------------------------------

interface Kit { l: ReturnType<typeof lookOf>; line: string; plain: boolean; lines: string[] | null; key: string }
const kits = new WeakMap<BoardNode, Kit>();
/** How something looks, worked out once for as long as nothing about it changes. */
function kitOf(doc: BoardDoc, n: BoardNode): Kit {
  const parent = n.parent ? tonesOf(doc, n.id).fill : '';
  const key = `${doc.font} ${doc.hand} ${doc.align} ${parent} ${n.parent && doc.nodes[n.parent]?.parent}`;
  const known = kits.get(n);
  if (known?.key === key) return known;
  const kit: Kit = { l: lookOf(doc, n.id), line: tonesOf(doc, n.id).line, plain: !n.tint && colorOf(doc, n.id) === 'grey', lines: null, key };
  kits.set(n, kit);
  return kit;
}
const linesOf = (n: BoardNode, kit: Kit) => (kit.lines ??= !isSilent(n.kind) ? wrap(isWaiting(n, kit.l) ? `${n.text}${n.tip}` : shownText(n) || promptOf(n), kit.l.size, kit.l.bold, n.w - kit.l.padX * 2, kit.l.font) : []);

const strokes = new WeakMap<BoardNode, Path2D[]>();
const strokesOf = (n: BoardNode) => { let p = strokes.get(n); if (!p) strokes.set(n, (p = (n.strokes ?? []).map((s) => new Path2D(penPath(s.p))))); return p; };
const stickers = new Map<StickerName, { path: Path2D; fill?: string; stroke?: string; width?: number }[]>();
const stickerOf = (name: StickerName) => { let s = stickers.get(name); if (!s) stickers.set(name, (s = STICKERS[name].parts.map((p) => ({ path: new Path2D(p.d), fill: p.fill, stroke: p.stroke, width: p.width })))); return s; };

/** Pictures, kept small: from this far nobody sees the difference, and full size ones would fill the memory. */
const prints = new Map<string, ImageBitmap | null>();
function printOf(src: string | undefined, again: () => void): ImageBitmap | null {
  const url = src && get().pixels[src];
  if (!url || url === 'missing') return null;
  const known = prints.get(url);
  if (known !== undefined) return known;
  prints.set(url, null);
  const img = new Image();
  if (!url.startsWith('blob:')) img.crossOrigin = 'anonymous';
  img.src = url;
  img.decode().then(async () => {
    const by = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight, 1));
    prints.set(url, await createImageBitmap(img, { resizeWidth: Math.max(1, Math.round(img.naturalWidth * by)), resizeHeight: Math.max(1, Math.round(img.naturalHeight * by)), resizeQuality: 'medium' }));
    again();
  }).catch(() => { /* it stays a grey box */ });
  return null;
}

export interface Scene {
  doc: BoardDoc;
  /** Bottom first: sections, then lines, then the rest. */
  sections: string[];
  others: string[];
  links: LinkView[];
  /** These are really on the page, so they are not painted. */
  real: ReadonlySet<string>;
  selection: ReadonlySet<string>;
  edge: string | null;
  marked: ReadonlySet<string>;
  /** While searching: what was found. Everything else steps back. */
  found: ReadonlySet<string> | null;
}
interface Inks { ink: string; section: string; accent: string; soft: string }

function box(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, z: number) {
  // Corners smaller than a pixel are not worth drawing.
  if (radius * z < 1.5) return c.rect(x, y, w, h);
  c.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2));
}

export function paint(canvas: HTMLCanvasElement, s: Scene, again: () => void) {
  const c = canvas.getContext('2d')!;
  const ratio = Math.min(2, devicePixelRatio || 1);
  const [w, h] = [Math.round(innerWidth * ratio), Math.round(innerHeight * ratio)];
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const { x: cx, y: cy, z } = get().camera;
  const view = sight();
  const css = getComputedStyle(canvas);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const inks: Inks = { ink: v('--canvas-ink'), section: v('--section'), accent: v('--accent'), soft: v('--accent-soft') };
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  c.setTransform(z * ratio, 0, 0, z * ratio, cx * ratio, cy * ratio);
  c.lineCap = c.lineJoin = 'round';
  c.textBaseline = 'middle';
  const dim = (id: string) => { c.globalAlpha = s.found && !s.found.has(id) ? 0.2 : 1; };

  for (const id of s.sections) {
    const [n, r] = [s.doc.nodes[id], rectOf(id)];
    if (!n || !r || !overlaps({ ...r, y: r.y - 80, h: r.h + 80 }, view)) continue;
    const kit = kitOf(s.doc, n);
    c.globalAlpha = 1;
    c.fillStyle = kit.plain ? inks.section : (kit.l.fill ?? inks.section);
    c.beginPath();
    box(c, r.x, r.y, r.w, r.h, kit.l.radius, z);
    c.fill();
    if (kit.l.stroke) { c.strokeStyle = kit.l.stroke; c.lineWidth = 1.5; c.stroke(); }
    if (s.real.has(id)) continue;
    const size = kit.l.size * Math.max(1, Math.min(2.6, 1 / z));
    if (size * z >= 5) {
      dim(id);
      if (!n.text) c.globalAlpha *= 0.55;
      c.font = `${boldOf(kit.l.font)} ${size}px ${family(kit.l.font)}`;
      c.fillStyle = inkInside(s.doc, id) ?? inks.ink;
      c.textAlign = 'left';
      c.fillText(n.text || promptOf(n), r.x + 2, r.y - 5 - size * 0.65);
    }
  }

  c.globalAlpha = s.found ? 0.2 : 1;
  for (const l of s.links) {
    const [a, b] = [rectOf(l.from), rectOf(l.to)];
    if (!a || !b) continue;
    if (Math.max(a.x + a.w, b.x + b.w) < view.x || Math.min(a.x, b.x) > view.x + view.w || Math.max(a.y + a.h, b.y + b.h) < view.y || Math.min(a.y, b.y) > view.y + view.h) continue;
    const p = l.branch ? branchCurve(a, b) : linkCurve(a, b);
    const on = !l.branch && s.edge === l.id;
    c.strokeStyle = c.fillStyle = on ? inks.accent : l.branch ? kitOf(s.doc, s.doc.nodes[l.to]).line : FREE_LINK;
    c.lineWidth = l.branch && !s.doc.nodes[l.from].parent ? 2.5 : 1.75;
    c.beginPath();
    c.moveTo(p[0], p[1]);
    c.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7]);
    c.stroke();
    if (l.branch) continue;
    const angle = Math.atan2(p[7] - p[5], p[6] - p[4]);
    c.beginPath();
    c.moveTo(p[6] + Math.cos(angle) * 4, p[7] + Math.sin(angle) * 4);
    for (const side of [2.6, -2.6]) c.lineTo(p[6] + Math.cos(angle + side) * 9, p[7] + Math.sin(angle + side) * 9);
    c.fill();
    const label = s.doc.edges[l.id]?.label;
    if (label && 14 * z >= 5) {
      const m = curvePoint(p, 0.5);
      c.font = `400 14px 'Instrument Sans', sans-serif`;
      const wide = Math.min(260, c.measureText(label).width + 16);
      c.fillStyle = '#fff';
      c.beginPath(); c.roundRect(m.x - wide / 2, m.y - 12, wide, 24, 7); c.fill();
      c.fillStyle = '#1f2328'; c.textAlign = 'center';
      c.fillText(label, m.x, m.y, wide - 12);
    }
  }

  for (const id of s.others) {
    if (s.real.has(id)) continue;
    const [n, r] = [s.doc.nodes[id], rectOf(id)];
    if (!n || !r || !overlaps(r, view)) continue;
    dim(id);
    if (n.kind === 'sticker') {
      c.save();
      c.translate(r.x, r.y);
      c.scale(r.w / 64, r.h / 64);
      for (const p of stickerOf(n.sticker ?? 'star')) {
        if (p.fill) { c.fillStyle = p.fill; c.fill(p.path); }
        if (p.stroke) { c.strokeStyle = p.stroke; c.lineWidth = p.width!; c.stroke(p.path); }
      }
      c.restore();
      continue;
    }
    if (n.kind === 'sketch') {
      const size = sketchSize(n.strokes ?? []);
      const [sx, sy] = [r.w / size.w, r.h / size.h];
      c.save();
      c.translate(r.x, r.y);
      c.scale(sx, sy);
      strokesOf(n).forEach((path, i) => {
        const q = n.strokes![i];
        c.strokeStyle = q.color === 'ink' ? inks.ink : q.color.startsWith('#') ? q.color : tonesOf({ ...s.doc, nodes: { x: { ...n, color: q.color as BoardNode['color'], tint: undefined } } }, 'x').line;
        c.lineWidth = q.width / Math.max(0.01, (sx + sy) / 2);
        c.stroke(path);
      });
      c.restore();
      continue;
    }
    const kit = kitOf(s.doc, n);
    const { l } = kit;
    c.beginPath();
    if (l.shape === 'ellipse') c.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
    else if (l.shape === 'diamond') { c.moveTo(r.x + r.w / 2, r.y); c.lineTo(r.x + r.w, r.y + r.h / 2); c.lineTo(r.x + r.w / 2, r.y + r.h); c.lineTo(r.x, r.y + r.h / 2); c.closePath(); }
    else box(c, r.x, r.y, r.w, r.h, n.kind === 'image' ? 8 : l.radius, z);
    const top = thumbHeight(n);
    if (n.kind === 'image') {
      const print = printOf(n.src, again);
      if (print) cover(c, print, r.x, r.y, r.w, r.h);
      else { c.fillStyle = inks.section; c.fill(); }
      continue;
    }
    if (l.fill) { c.fillStyle = l.fill; c.fill(); }
    if (l.stroke) { c.strokeStyle = l.stroke; c.lineWidth = 1.5; c.stroke(); }
    if (top) {
      const print = printOf(n.src, again);
      if (print) cover(c, print, r.x, r.y, r.w, top);
      else { c.fillStyle = '#dde1e6'; c.fillRect(r.x, r.y, r.w, top); }
    }
    words(c, n, kit, r, top, z, n.kind === 'text' && !n.tint ? (inkInside(s.doc, id) ?? inks.ink) : l.ink);
  }

  c.globalAlpha = 1;
  c.lineWidth = 2 / z;
  c.strokeStyle = inks.accent;
  const ring = (id: string, filled: boolean) => {
    const r = rectOf(id);
    if (!r || s.real.has(id) || !overlaps(r, view)) return;
    c.beginPath();
    c.roundRect(r.x - 2 / z, r.y - 2 / z, r.w + 4 / z, r.h + 4 / z, 7 / z);
    if (filled) { c.fillStyle = inks.soft; c.fill(); }
    c.stroke();
  };
  s.selection.forEach((id) => ring(id, false));
  s.marked.forEach((id) => ring(id, true));
}

function cover(c: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number) {
  const by = Math.max(w / img.width, h / img.height);
  const [sw, sh] = [w / by, h / by];
  c.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

/** The words themselves while they can be read, and a hint of lines when they are too small for that. */
function words(c: CanvasRenderingContext2D, n: BoardNode, kit: Kit, r: Rect, top: number, z: number, ink: string) {
  const { l } = kit;
  const lines = linesOf(n, kit);
  if (!lines.length || l.size * z < 1.2) return;
  const step = l.size * LINE_HEIGHT;
  const tall = lines.length * step;
  let y = r.y + top + (l.top ? l.padY : l.bottom ? r.h - top - l.padY - tall : (r.h - top - tall) / 2) + step / 2;
  const align = n.align ?? l.align;
  const x = align === 'center' ? r.x + r.w / 2 : align === 'right' ? r.x + r.w - l.padX : r.x + l.padX;
  c.fillStyle = ink;
  const waiting = isWaiting(n, l);
  const full = c.globalAlpha;
  /** Placeholders are lighter than what someone wrote. */
  const light = (i: number) => { c.globalAlpha = full * (!shownText(n) || (waiting && i) ? 0.55 : 1); };
  if (l.size * z < 5) {
    const alpha = c.globalAlpha;
    c.globalAlpha = alpha * 0.32;
    for (const line of lines) {
      const wide = Math.min(r.w - l.padX * 2, line.trimEnd().length * l.size * 0.5);
      if (wide > 0) c.fillRect(align === 'center' ? x - wide / 2 : align === 'right' ? x - wide : x, y - l.size * 0.22, wide, l.size * 0.44);
      y += step;
    }
    c.globalAlpha = alpha;
    return;
  }
  c.textAlign = align;
  lines.forEach((line, i) => {
    light(i);
    c.font = `${l.bold || (l.title && lines.length > 1 && !i) ? boldOf(l.font) : 400} ${l.size}px ${family(l.font)}`;
    c.fillText(line.trimEnd(), x, y);
    y += step;
  });
  c.globalAlpha = full;
}

// ---- pointing ------------------------------------------------------------

const pen = document.createElement('canvas').getContext('2d')!;
/** The pencil line under a point: which sketch, and which of its lines. */
export function strokeAt(ids: readonly string[], doc: BoardDoc, x: number, y: number): { id: string; index: number } | null {
  const slack = 16 / get().camera.z;
  for (const id of [...ids].reverse()) {
    const [n, r] = [doc.nodes[id], rectOf(id)];
    if (n?.kind !== 'sketch' || !r || !contains({ x: r.x - slack, y: r.y - slack, w: r.w + slack * 2, h: r.h + slack * 2 }, x, y)) continue;
    const size = sketchSize(n.strokes ?? []);
    const [sx, sy] = [r.w / size.w, r.h / size.h];
    pen.lineWidth = slack / Math.max(0.01, (sx + sy) / 2);
    const index = strokesOf(n).findLastIndex((p) => pen.isPointInStroke(p, (x - r.x) / sx, (y - r.y) / sy));
    if (index >= 0) return { id, index };
  }
  return null;
}

/** What is under a point of the painted board, the way the page itself would tell it. */
export function under(s: Pick<Scene, 'doc' | 'sections' | 'others' | 'links'>, x: number, y: number): { node?: string; edge?: string } {
  const { doc } = s;
  const at = (id: string) => { const r = rectOf(id); return !!r && contains(r, x, y); };
  const sketch = strokeAt(s.others, doc, x, y);
  const node = s.others.findLast((id) => (doc.nodes[id]?.kind === 'sketch' ? sketch?.id === id : at(id)));
  if (node) return { node };
  const z = get().camera.z;
  for (const l of s.links) {
    const [a, b] = [rectOf(l.from), rectOf(l.to)];
    if (l.branch || !a || !b) continue;
    const p = linkCurve(a, b);
    if (x < Math.min(p[0], p[2], p[4], p[6]) - 8 / z || x > Math.max(p[0], p[2], p[4], p[6]) + 8 / z || y < Math.min(p[1], p[3], p[5], p[7]) - 8 / z || y > Math.max(p[1], p[3], p[5], p[7]) + 8 / z) continue;
    for (let i = 0; i <= 40; i++) { const q = curvePoint(p, i / 40); if (Math.hypot(q.x - x, q.y - y) < 8 / z) return { edge: l.id }; }
  }
  // A section by its area, or by its name above it.
  const section = s.sections.findLast((id) => { const r = rectOf(id); const name = doc.nodes[id] && isNameless(doc.nodes[id]) ? 0 : (doc.nodes[id]?.size ?? 17) * Math.max(1, Math.min(2.6, 1 / z)) * 1.3 + 5; return !!r && contains({ x: r.x, y: r.y - name, w: r.w, h: r.h + name }, x, y); });
  return section ? { node: section } : {};
}

export const alwaysReal = (n: BoardNode) => isWidget(n.kind);

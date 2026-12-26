import { branchCurve, contains, curvePoint, distance, linkCurve, overlaps, unionRect } from './geometry';
import { inkOn, isPale, type NamedColor, rewriteColor, toned, writtenColor } from './color';
import { hostOf } from './links';
import { linesOf, remark, toggleAll, type Style } from './format';
import type { Align, BoardDoc, BoardEdge, BoardNode, ColorKey, Kind, Mark, PenStroke, Rect, Scene, SceneLink, SceneNode } from './model';
import { isMark, isSilent, isWidget } from './model';
import { BRANCH_COLORS, DEFAULT_COLOR, DARK_INK, DEFAULT_FONT, FREE_LINK, HAND_FONT, INK, LINE_HEIGHT, look, PALETTE, SECTION_HEAD, headOf, type Ground, type Look, type Tones } from './style';

/** Size of a block of text wrapped at `maxWidth`. The board supplies a real one. */
export type Measure = (text: string, size: number, bold: boolean, maxWidth: number, font: string, runs?: Mark[]) => { w: number; h: number };

let measure: Measure = (text, size, _bold, maxWidth) => {
  let w = 0;
  let lines = 0;
  for (const line of text.split('\n')) {
    const full = line.length * size * 0.5;
    w = Math.max(w, Math.min(full, maxWidth));
    lines += Math.max(1, Math.ceil(full / maxWidth));
  }
  return { w, h: lines * size * LINE_HEIGHT };
};
export const setMeasure = (fn: Measure) => { measure = fn; measured++; };
/** Counts up whenever the same text may turn out another size, such as after a font has loaded. */
let measured = 0;
export const measureAgain = () => { measured++; };

/** Tells one version of a board from another without keeping it. */
export function fingerprint(doc: string): string {
  let h = 5381;
  for (let i = 0; i < doc.length; i++) h = ((h * 33) ^ doc.charCodeAt(i)) >>> 0;
  return `${doc.length}.${h.toString(36)}`;
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
export const emptyDoc = (name: string): BoardDoc => ({ v: 3, name, rev: 0, nodes: {}, edges: {} });

const HGAP = 56;
const VGAP = 14;

const SIZES: Record<Kind, { w: number; h: number; maxText: number }> = {
  topic: { w: 52, h: 0, maxText: 260 },
  note: { w: 176, h: 176, maxText: 0 },
  card: { w: 260, h: 56, maxText: 0 },
  rect: { w: 168, h: 76, maxText: 0 },
  ellipse: { w: 176, h: 96, maxText: 0 },
  diamond: { w: 190, h: 130, maxText: 0 },
  text: { w: 24, h: 0, maxText: 420 },
  section: { w: 420, h: 280, maxText: 0 },
  sketch: { w: 40, h: 40, maxText: 0 },
  color: { w: 132, h: 132, maxText: 0 },
  image: { w: 280, h: 200, maxText: 0 },
  web: { w: 280, h: 0, maxText: 0 },
  sticker: { w: 52, h: 52, maxText: 0 },
  timer: { w: 184, h: 184, maxText: 0 },
  dice: { w: 176, h: 176, maxText: 0 },
};
/** Link cards say where they lead, under their title. */
export const shownText = (n: BoardNode) => (n.kind === 'web' && n.url ? `${n.text.replace(/\s*\n\s*/g, ' ').trim() || 'Link'}\n${hostOf(n.url)}` : n.text);
/** The picture on top of a link card is as wide as the card and shaped like a video. */
export const thumbHeight = (n: BoardNode) => (n.kind === 'web' && n.src ? Math.round(((n.bw ?? SIZES.web.w) * 9) / 16) : 0);
/** Roughly how big a new one is, for finding it a place. */
export const sizeHint = (kind: Kind) => ({ w: Math.max(80, SIZES[kind].w), h: SIZES[kind].h || 54 });
const SECTION_PAD = 24;
/** In a section that lines things up: around them and between them. */
const FLOW_GAP = 16;
/** A member pulled this far outside its section leaves it. */
const LEAVE_DISTANCE = 60;

// ---- reading -------------------------------------------------------------

export function childrenOf(doc: BoardDoc, id: string): BoardNode[] {
  return Object.values(doc.nodes).filter((n) => n.parent === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** Children of every node in one pass, for code that walks whole trees. */
const childMaps = new WeakMap<BoardDoc['nodes'], Map<string, BoardNode[]>>();
export function childMap(doc: BoardDoc): ReadonlyMap<string, readonly BoardNode[]> {
  const known = childMaps.get(doc.nodes);
  if (known) return known;
  const map = new Map<string, BoardNode[]>();
  for (const n of Object.values(doc.nodes)) {
    if (!n.parent) continue;
    const list = map.get(n.parent);
    if (list) list.push(n);
    else map.set(n.parent, [n]);
  }
  for (const list of map.values()) list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  childMaps.set(doc.nodes, map);
  return map;
}

export function subtree(doc: BoardDoc, id: string, kids = childMap(doc)): string[] {
  return [id, ...(kids.get(id) ?? []).flatMap((c) => subtree(doc, c.id, kids))];
}

export function ancestors(doc: BoardDoc, id: string): BoardNode[] {
  const out: BoardNode[] = [];
  let n = doc.nodes[id];
  while (n?.parent && doc.nodes[n.parent]) out.push((n = doc.nodes[n.parent]));
  return out;
}

export const depthOf = (doc: BoardDoc, id: string) => ancestors(doc, id).length;
/** What a sticker is on, as long as that is there. */
export const hostOfSticker = (doc: BoardDoc, n: BoardNode): BoardNode | undefined => (n.kind === 'sticker' && n.on ? doc.nodes[n.on] : undefined);
export const isHidden = (doc: BoardDoc, id: string) => ancestors(doc, hostOfSticker(doc, doc.nodes[id])?.id ?? id).some((a) => a.collapsed);

export function colorOf(doc: BoardDoc, id: string): ColorKey {
  const n = doc.nodes[id];
  if (n.color) return n.color;
  const above = ancestors(doc, id);
  // The root's own colour is not inherited; main branches carry the colours.
  for (const a of above.slice(0, -1)) if (a.color) return a.color;
  return DEFAULT_COLOR[n.kind];
}

/** The tones something is drawn in: a preset, or ones made from a colour of someone's own.
    What it was given to is exactly that colour. Branches further on get a softer version, like with the presets. */
export function tonesOf(doc: BoardDoc, id: string): Tones & { own: boolean } {
  const n = doc.nodes[id];
  if (n.tint) return { note: n.tint, fill: n.tint, tint: n.tint, line: toned(n.tint, -0.28), deep: n.tint, own: true };
  if (!n.color) {
    const from = ancestors(doc, id).slice(0, -1).find((a) => a.tint || a.color);
    if (from?.tint) return { note: from.tint, fill: toned(from.tint, 0.5), tint: toned(from.tint, 0.8), line: toned(from.tint, -0.28), deep: from.tint, own: true };
  }
  return { ...PALETTE[colorOf(doc, id)], own: false };
}
/** Stickers and pencil lines lie on top of other things, so they never take a place in a line. */
const canLineUp = (n: BoardNode) => n.kind !== 'sticker' && n.kind !== 'sketch';
/** These can have an outline, or go without. */
export const canLine = (n: BoardNode) => ['note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'section'].includes(n.kind);

export const lookOf = (doc: BoardDoc, id: string): Look & { font: string } => ({
  ...withOwn(usualLook(doc, id), doc.nodes[id]),
  font: doc.hand && doc.nodes[id].kind === 'note' ? HAND_FONT : (doc.font ?? DEFAULT_FONT),
});

/** Grey sections let the background through. The others have a colour of their own. */
const isClear = (doc: BoardDoc, n: BoardNode) => n.kind === 'section' && !n.tint && colorOf(doc, n.id) === 'grey';
/** The ink for words without a colour of their own that are in a coloured section. Null when they are straight on the board. */
export function inkInside(doc: BoardDoc, id: string): string | null {
  const n = ancestors(doc, id).at(-1) ?? doc.nodes[id];
  for (let s = doc.nodes[n.group ?? '']; s; s = doc.nodes[s.group ?? '']) {
    if (!isClear(doc, s)) return inkOn(lookOf(doc, s.id).fill!) === '#FFFFFF' ? '#FFFFFF' : DARK_INK;
  }
  return null;
}

/** How a node looks before anyone formats it: its type, its place in a mind map, and the board's alignment. */
export function usualLook(doc: BoardDoc, id: string): Look {
  const { kind } = doc.nodes[id];
  const tones = tonesOf(doc, id);
  const made = look(kind, colorOf(doc, id), depthOf(doc, id), tones.own ? tones : undefined);
  const { hex, tint, line } = doc.nodes[id];
  const l: Look = {
    ...made,
    // Whatever the colour, the words on it can be read. Loose words take the colour themselves.
    ...(tones.own && made.fill && kind !== 'section' && { ink: inkOn(made.fill) }),
    ...(kind === 'text' && tint && { ink: tint }),
    ...(line !== undefined && canLine(doc.nodes[id]) && { stroke: line ? (made.stroke ?? tones.line) : null }),
  };
  if (kind === 'color' && hex) return { ...l, fill: hex, ink: inkOn(hex), stroke: isPale(hex) ? '#D5DCDC' : null };
  return doc.align && ['note', 'card', 'text'].includes(kind) ? { ...l, align: doc.align } : l;
}

const withOwn = (l: Look, n: BoardNode): Look => ({ ...l, size: n.size ?? l.size, bold: n.bold ?? l.bold, align: n.align ?? l.align, title: l.title && n.bold !== false });

/** Which way a node's branches grow. */
export function sideOf(doc: BoardDoc, id: string): 1 | -1 {
  return [doc.nodes[id], ...ancestors(doc, id)].find((n) => n.side)?.side ?? 1;
}


/** These nodes with their branches and, for sections, their contents. They move, copy and disappear together. */
export function movingSet(doc: BoardDoc, ids: Iterable<string>): Set<string> {
  const kids = childMap(doc);
  // What sits on or in each thing, gathered once, so a big board does not go through everything for every node.
  const held = new Map<string, string[]>();
  const hold = (by: string, id: string) => { const list = held.get(by); if (list) list.push(id); else held.set(by, [id]); };
  for (const n of Object.values(doc.nodes)) {
    if (hostOfSticker(doc, n)) hold(n.on!, n.id);
    if (n.group && !n.parent && doc.nodes[n.group]?.kind === 'section') hold(n.group, n.id);
  }
  const out = new Set<string>();
  const visit = (id: string) => {
    if (out.has(id) || !doc.nodes[id]) return;
    out.add(id);
    kids.get(id)?.forEach((c) => visit(c.id));
    held.get(id)?.forEach(visit);
  };
  for (const id of ids) visit(id);
  return out;
}

// ---- size and layout -----------------------------------------------------

/** Its name is hidden, so nothing stands above it. */
export const isNameless = (n: BoardNode) => n.kind === 'section' && !!n.bare;
/** What stands in something empty until it is written in. */
export const promptOf = (n: BoardNode) => n.tip || (n.kind === 'section' ? 'Untitled section' : n.kind === 'topic' ? 'Idea' : 'Write here');

/** A card with a title, whose placeholder still stands under it. */
export const isWaiting = (n: BoardNode, l: Look) => !!n.tip && l.title && n.text.includes('\n') && !n.text.slice(n.text.indexOf('\n')).trim();
/** These can have a placeholder of someone's own. */
export const canPrompt = (n: BoardNode) => ['note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'text'].includes(n.kind);
/** Makes what is written the placeholder. A card keeps its title, and what is under it becomes the placeholder. */
export function toPrompt(doc: BoardDoc, id: string): BoardDoc {
  const n = doc.nodes[id];
  if (!n || !canPrompt(n)) return doc;
  const cut = lookOf(doc, id).title ? n.text.indexOf('\n') : -1;
  const [title, rest] = cut >= 0 && n.text.slice(cut).trim() ? [n.text.slice(0, cut + 1), n.text.slice(cut + 1)] : ['', n.text];
  return update(doc, id, { text: title, tip: rest.trim() || undefined, aligns: undefined });
}
/** The other way round: the placeholder as ordinary text. */
export const fromPrompt = (doc: BoardDoc, id: string): BoardDoc => {
  const n = doc.nodes[id];
  return n?.tip ? update(doc, id, { text: n.text + n.tip, tip: undefined }) : doc;
};
/** These have text, so its size can be chosen. */
export const canSize = (n: BoardNode) => !isSilent(n.kind);

function textSize(n: BoardNode, l: Look & { font: string }, maxWidth: number) {
  // Something empty has room for what stands in for its text.
  const written = shownText(n);
  if (!written) return measure(promptOf(n), l.size, l.bold, maxWidth, l.font);
  const text = isWaiting(n, l) ? `${n.text.split('\n')[0]}\n${n.tip}` : written;
  if (!n.marks && !(l.title && text.includes('\n'))) return measure(text, l.size, l.bold, maxWidth, l.font);
  // Bold letters are wider, so formatted text is measured line by line.
  return linesOf(text, n, l.align, l.title).reduce((sum, line) => {
    const t = measure(line.text, l.size, l.bold, maxWidth, l.font, line.runs);
    return { w: Math.max(sum.w, t.w), h: sum.h + t.h };
  }, { w: 0, h: 0 });
}

/** Nodes are never changed, only replaced, so a size once measured holds as long as what it depends on. */
const sizes = new WeakMap<BoardNode, { key: string; size: { w: number; h: number } }>();
function sizeOf(doc: BoardDoc, n: BoardNode): { w: number; h: number } {
  // Its place in a mind map counts, but a main branch looks no different from the ones further on than its level says.
  const key = `${measured} ${doc.font} ${doc.hand} ${doc.align} ${n.parent ? Math.min(3, depthOf(doc, n.id)) : 0}`;
  const known = sizes.get(n);
  if (known?.key === key) return known.size;
  const size = measureNode(doc, n);
  sizes.set(n, { key, size });
  return size;
}
function measureNode(doc: BoardDoc, n: BoardNode): { w: number; h: number } {
  if (n.kind === 'image') return { w: n.bw ?? SIZES.image.w, h: n.bh ?? SIZES.image.h };
  if (n.kind === 'sketch' || n.kind === 'sticker' || isWidget(n.kind)) return { w: n.bw ?? SIZES[n.kind].w, h: n.bh ?? SIZES[n.kind].h };
  const min = SIZES[n.kind];
  const l = lookOf(doc, n.id);
  if (min.maxText) {
    const t = textSize(n, l, min.maxText);
    return { w: Math.max(min.w, Math.ceil(t.w) + l.padX * 2 + 2), h: Math.ceil(t.h) + l.padY * 2 };
  }
  const w = n.bw ?? min.w;
  const t = textSize(n, l, w - l.padX * 2);
  if (n.kind === 'web') return { w, h: thumbHeight(n) + Math.ceil(t.h) + l.padY * 2 };
  return { w, h: Math.max(n.bh ?? min.h, Math.ceil(t.h) + l.padY * 2) };
}

/** The space something takes up, counting a section's name above it. */
export const withName = (n: BoardNode): Rect => {
  if (n.kind !== 'section' || isNameless(n)) return n;
  const head = headOf(n.size ?? 17);
  return { x: n.x, y: n.y - head, w: n.w, h: n.h + head };
};

/** Lines up what is in the sections that ask for it, and fits every section around what it holds. Inner sections first. */
function hugSections(all: BoardNode[], at: (id: string) => BoardNode, change: (n: BoardNode) => void, kids: ReadonlyMap<string, readonly BoardNode[]>) {
  const members = new Map<string, string[]>();
  for (const n of all) {
    // A sticker belongs to what it is on, and goes there afterwards.
    if (!n.group || n.parent || !at(n.group) || (n.kind === 'sticker' && n.on && at(n.on))) continue;
    const list = members.get(n.group);
    if (list) list.push(n.id);
    else members.set(n.group, [n.id]);
  }
  const done = new Set<string>();
  const family = (id: string, out: Rect[] = []): Rect[] => {
    const n = at(id);
    out.push(withName(n));
    if (!n.collapsed) kids.get(id)?.forEach((c) => family(c.id, out));
    return out;
  };
  const move = (id: string, dx: number, dy: number) => {
    change(shift(at(id), dx, dy));
    kids.get(id)?.forEach((c) => move(c.id, dx, dy));
    members.get(id)?.forEach((m) => move(m, dx, dy));
  };
  /** In the order they are in now, by their middles, so something let go between two others ends up between them. */
  const line = (s: BoardNode, inside: string[]) => {
    const along = s.flow === 'row' ? 'x' : 'y';
    const items = inside.filter((m) => canLineUp(at(m))).map((m) => ({ id: m, box: unionRect(family(m))! }));
    const middle = (b: Rect) => (along === 'x' ? b.x + b.w / 2 : b.y + b.h / 2);
    let [x, y] = [(s.bx ?? s.x) + FLOW_GAP, (s.by ?? s.y) + FLOW_GAP];
    for (const { id, box } of items.sort((a, b) => middle(a.box) - middle(b.box))) {
      const [dx, dy] = [Math.round(x - box.x), Math.round(y - box.y)];
      if (dx || dy) move(id, dx, dy);
      if (along === 'x') x += box.w + FLOW_GAP;
      else y += box.h + FLOW_GAP;
    }
  };
  const fit = (id: string) => {
    if (done.has(id)) return;
    done.add(id);
    const inside = members.get(id) ?? [];
    inside.filter((m) => at(m).kind === 'section').forEach(fit);
    // Where a line or a size given by hand starts is kept, or something loose at the edge would pull it along.
    const was = at(id);
    if (was.bx === undefined && (was.flow || (was.bw && was.bh))) change({ ...was, bx: was.x, by: was.y });
    if (at(id).flow) line(at(id), inside);
    const s = at(id);
    const around = unionRect(inside.flatMap((m) => family(m)));
    const areas: Rect[] = [];
    if (around) {
      const pad = s.flow ? FLOW_GAP : SECTION_PAD;
      areas.push({ x: around.x - pad, y: around.y - pad, w: around.w + pad * 2, h: around.h + pad * 2 });
    }
    if (s.bw && s.bh) areas.push({ x: s.bx ?? s.x, y: s.by ?? s.y, w: s.bw, h: s.bh });
    else if (!around) areas.push({ x: s.x, y: s.y, w: SIZES.section.w, h: SIZES.section.h });
    const r = unionRect(areas)!;
    if (r.x !== s.x || r.y !== s.y || r.w !== s.w || r.h !== s.h) change({ ...s, ...r });
  };
  all.forEach((n) => { if (n.kind === 'section') fit(n.id); });
}

/** Sizes every node to its text and places every mind map around its root. */
export function relayout(doc: BoardDoc): BoardDoc {
  const kids = childMap(doc);
  const all = Object.values(doc.nodes);
  // Copied only once something turns out different. Most of the time nothing does, and copying is the slow part.
  let nodes = doc.nodes;
  const change = (n: BoardNode) => {
    if (nodes === doc.nodes) nodes = { ...doc.nodes };
    nodes[n.id] = n;
  };
  for (const n of all) {
    if (n.kind === 'section') continue;
    const s = sizeOf(doc, n);
    if (s.w !== n.w || s.h !== n.h) change({ ...n, ...s });
  }

  const heights = new Map<string, number>();
  const heightOf = (id: string): number => {
    const known = heights.get(id);
    if (known !== undefined) return known;
    const list = nodes[id].collapsed ? [] : (kids.get(id) ?? []);
    const h = Math.max(nodes[id].h, stack(list));
    heights.set(id, h);
    return h;
  };
  const stack = (list: readonly BoardNode[]) => list.reduce((sum, c) => sum + heightOf(c.id) + VGAP, list.length ? -VGAP : 0);

  const place = (id: string, x: number, y: number) => {
    const n = nodes[id];
    const nx = Math.round(x);
    const ny = Math.round(y);
    if (n.x !== nx || n.y !== ny) change({ ...n, x: nx, y: ny });
  };
  const arrange = (parent: string, list: readonly BoardNode[], side: 1 | -1) => {
    const p = nodes[parent];
    let y = p.y + p.h / 2 - stack(list) / 2;
    for (const c of list) {
      const h = heightOf(c.id);
      const n = nodes[c.id];
      const [ox, oy] = c.off ?? [0, 0];
      place(c.id, (side === 1 ? p.x + p.w + HGAP : p.x - HGAP - n.w) + ox, y + h / 2 - n.h / 2 + oy);
      arrange(c.id, kids.get(c.id) ?? [], c.side ?? side);
      y += h + VGAP;
    }
  };
  for (const n of all) {
    const list = n.parent ? undefined : kids.get(n.id);
    if (!list) continue;
    arrange(n.id, list.filter((c) => c.side !== -1), 1);
    arrange(n.id, list.filter((c) => c.side === -1), -1);
  }
  if (all.some((n) => n.kind === 'section')) hugSections(all, (id) => nodes[id], change, kids);
  // Stickers go where the thing they are on went.
  for (const { id, kind } of all) {
    if (kind !== 'sticker') continue;
    const n = nodes[id];
    const host = n.on && n.at ? nodes[n.on] : undefined;
    if (host) place(n.id, host.x + host.w * n.at![0] - n.w / 2, host.y + host.h * n.at![1] - n.h / 2);
  }
  return { ...doc, nodes };
}

// ---- editing (every function returns a new, laid out document) -----------

const put = (doc: BoardDoc, ...list: BoardNode[]): BoardDoc => {
  const nodes = { ...doc.nodes };
  for (const n of list) nodes[n.id] = n;
  return { ...doc, nodes };
};

export function addNode(doc: BoardDoc, kind: Kind, x: number, y: number, extra: Partial<BoardNode> = {}) {
  const id = extra.id ?? uid();
  const next = relayout(put(doc, { id, kind, x: Math.round(x), y: Math.round(y), w: 0, h: 0, text: '', ...extra }));
  return { doc: next, id };
}

const shift = (n: BoardNode, dx: number, dy: number): BoardNode => ({
  ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy),
  ...(n.bx !== undefined && { bx: Math.round(n.bx + dx), by: Math.round(n.by! + dy) }),
});

/** Stickers hold on to whatever is under their middle, or come off when that is nothing. */
export function stick(doc: BoardDoc, ids: string[]): BoardDoc {
  const list = ids.map((id) => doc.nodes[id]).filter((n) => n?.kind === 'sticker');
  if (!list.length) return doc;
  return put(doc, ...list.map((n) => {
    const [cx, cy] = [n.x + n.w / 2, n.y + n.h / 2];
    const host = Object.values(doc.nodes).findLast((o) => !isMark(o.kind) && o.kind !== 'section' && !isHidden(doc, o.id) && contains(o, cx, cy));
    const { on: _on, at: _at, ...free } = n;
    return host ? { ...free, on: host.id, at: [(cx - host.x) / host.w, (cy - host.y) / host.h] as [number, number], group: undefined } : free;
  }));
}

/** Puts loose nodes into the section they were left on, or takes them out of the one they left. */
export function settle(unstuck: BoardDoc, ids: string[], before = unstuck): BoardDoc {
  const doc = stick(unstuck, ids);
  const loose = ids.filter((id) => doc.nodes[id] && !doc.nodes[id].parent && !hostOfSticker(doc, doc.nodes[id]));
  if (!loose.length || !Object.values(doc.nodes).some((n) => n.kind === 'section')) return relayout(doc);
  // A new section is judged by where it would be without these nodes. Their own is judged by where
  // it was, so moving a note around inside it, or a little past its edge, stretches it instead.
  const without = relayout(put(doc, ...loose.map((id) => ({ ...doc.nodes[id], group: undefined }))));
  const sections = Object.values(without.nodes).filter((n) => n.kind === 'section');
  return relayout(put(doc, ...loose.map((id) => {
    const n = doc.nodes[id];
    const own = movingSet(doc, [id]);
    const [cx, cy] = [n.x + n.w / 2, n.y + n.h / 2];
    const grown = (s: Rect, by: number) => ({ x: s.x - by, y: s.y - by, w: s.w + by * 2, h: s.h + by * 2 });
    // A lined up section closes the gap a thing leaves behind. What counts is where everything was when it was let go.
    const seen = (q: BoardNode): BoardNode => {
      for (let up: BoardNode | undefined = q; up; up = doc.nodes[up.group ?? '']) if (up.flow) return before.nodes[q.id] ?? q;
      return q;
    };
    const homes = sections
      // A section only goes inside a bigger one.
      .filter((s) => !own.has(s.id) && (n.kind !== 'section' || s.id === n.group || s.w * s.h > n.w * n.h))
      .sort((a, b) => a.w * a.h - b.w * b.h);
    const around = new Set<string>();
    for (let up = n.group; up && doc.nodes[up] && !around.has(up); up = doc.nodes[up].group) around.add(up);
    const right = homes.find((s) => contains(seen(s), cx, cy));
    // A little past the edge still counts as inside, unless that is where the next section begins.
    // Sections in a line change places. One does not end up in the other.
    const line = n.kind === 'section' && !!doc.nodes[n.group ?? '']?.flow;
    const home = (line || !right || around.has(right.id)) && n.group && doc.nodes[n.group] && !own.has(n.group) && contains(grown(before.nodes[n.group] ?? doc.nodes[n.group], LEAVE_DISTANCE), cx, cy) ? doc.nodes[n.group] : right;
    return { ...n, group: home && n.kind !== 'section' ? nearest(doc, home, cx, cy) : home?.id };
  })));
}

/** Between sections that are lined up means in the closest one. */
function nearest(doc: BoardDoc, home: BoardNode, x: number, y: number): string {
  const inside = home.flow ? Object.values(doc.nodes).filter((n) => n.group === home.id && canLineUp(n)) : [];
  if (!inside.length || inside.some((n) => n.kind !== 'section')) return home.id;
  const away = (s: BoardNode) => Math.hypot(Math.max(s.x - x, 0, x - s.x - s.w), Math.max(s.y - y, 0, y - s.y - s.h));
  return nearest(doc, inside.reduce((best, s) => (away(s) < away(best) ? s : best)), x, y);
}

/** Lines up what is in a section, or lets everything stay where it is. */
export function setFlow(doc: BoardDoc, id: string, flow: BoardNode['flow']): BoardDoc {
  const s = doc.nodes[id];
  if (s?.kind !== 'section' || s.flow === flow) return doc;
  const items = Object.values(doc.nodes).filter((n) => n.group === id && !n.parent && canLineUp(n));
  if (!flow || !items.length) return relayout(put(doc, { ...s, flow }));
  // The order someone would read them in, whatever way they were laid out before.
  const spread = Math.max(...items.map((n) => Math.max(n.w, n.h))) * 2;
  const lines: BoardNode[][] = [];
  for (const n of items.sort((a, b) => a.y - b.y)) {
    const top = lines.at(-1)?.[0];
    if (top && n.y < top.y + top.h / 2) lines.at(-1)!.push(n);
    else lines.push([n]);
  }
  const moved = lines.flatMap((l) => l.sort((a, b) => a.x - b.x)).flatMap((n, i) => {
    const [dx, dy] = [s.x + i * spread - n.x - n.w / 2, s.y + i * spread - n.y - n.h / 2];
    return [...movingSet(doc, [n.id])].filter((q) => !hostOfSticker(doc, doc.nodes[q])).map((q) => shift(doc.nodes[q], dx, dy));
  });
  // A size it was given by hand was meant for the way things lay before.
  return relayout(put(doc, ...moved, { ...s, flow, bx: s.x, by: s.y, bw: undefined, bh: undefined }));
}
/** The line something is in, when its section keeps one. */
const lineOf = (doc: BoardDoc, id: string) => { const n = doc.nodes[id]; return n && !n.parent && canLineUp(n) ? doc.nodes[n.group ?? '']?.flow : undefined; };

/** One place further in its line, for the keyboard. Null when it is not in one, or not in that direction. */
export function swap(doc: BoardDoc, id: string, dx: number, dy: number): BoardDoc | null {
  const flow = lineOf(doc, id);
  const by = flow === 'row' ? dx : dy;
  if (!flow || !by) return null;
  const n = doc.nodes[id];
  const middle = (q: BoardNode) => (flow === 'row' ? q.x + q.w / 2 : q.y + q.h / 2);
  const line = Object.values(doc.nodes).filter((q) => q.group === n.group && !q.parent && canLineUp(q)).sort((a, b) => middle(a) - middle(b));
  const other = line[line.findIndex((q) => q.id === id) + Math.sign(by)];
  if (!other) return doc;
  const far = middle(other) - middle(n) + Math.sign(by);
  return relayout(put(doc, ...[...movingSet(doc, [id])].map((q) => shift(doc.nodes[q], flow === 'row' ? far : 0, flow === 'row' ? 0 : far))));
}

/** What a section would pick up if it was let go here: the loose things whose middle it covers. */
export function covered(doc: BoardDoc, id: string, at: Rect): string[] {
  const own = movingSet(doc, [id]);
  const around = new Set<string>();
  for (let g = doc.nodes[id]?.group; g && doc.nodes[g]; g = doc.nodes[g].group) around.add(g);
  return Object.values(doc.nodes)
    .filter((n) => !n.parent && !hostOfSticker(doc, n) && !own.has(n.id) && !around.has(n.id) && contains(at, n.x + n.w / 2, n.y + n.h / 2))
    // Things in another section stay there, unless that section is picked up as a whole.
    .filter((n) => !n.group || !doc.nodes[n.group] || (around.has(n.group) && !doc.nodes[n.group].flow))
    .filter((n) => n.kind !== 'section' || n.w * n.h < at.w * at.h)
    .map((n) => n.id);
}

export function pickUp(doc: BoardDoc, id: string): BoardDoc {
  const found = covered(doc, id, doc.nodes[id]);
  return found.length ? relayout(put(doc, ...found.map((f) => ({ ...doc.nodes[f], group: id })))) : doc;
}

/** Same, but `x`,`y` is where the middle of the node goes. */
export const TEXT_START = 12;
export function addNodeAt(doc: BoardDoc, kind: Kind, x: number, y: number, extra: Partial<BoardNode> = {}) {
  const made = addNode(doc, kind, x, y, extra);
  const n = made.doc.nodes[made.id];
  // Loose words start where you click, like writing on paper.
  let placed = settle(put(made.doc, shift(n, kind === 'text' && !n.text ? -TEXT_START : -n.w / 2, -n.h / 2)), [made.id]);
  // In a line of smaller things a new note is as small as they are.
  const flow = kind === 'note' && !extra.bw ? lineOf(placed, made.id) : undefined;
  const first = flow && Object.values(placed.nodes).find((q) => q.id !== made.id && q.group === placed.nodes[made.id].group && !q.parent && canLineUp(q) && q.kind !== 'section');
  const side = first ? (flow === 'row' ? first.h : first.w) : 0;
  if (side >= 100 && side < n.w) placed = update(placed, made.id, { bw: side, bh: side });
  return { doc: kind === 'section' ? pickUp(placed, made.id) : placed, id: made.id };
}

// ---- branches where someone put them ---------------------------------------

/** Lays out, and then puts these branches back exactly where they are asked to be. */
function hold(doc: BoardDoc, places: Map<string, { x: number; y: number }>): BoardDoc {
  const laid = relayout(doc);
  return relayout(put(laid, ...[...places].filter(([id]) => laid.nodes[id]?.parent).map(([id, at]) => {
    const n = laid.nodes[id];
    const off: [number, number] = [Math.round((n.off?.[0] ?? 0) + at.x - n.x), Math.round((n.off?.[1] ?? 0) + at.y - n.y)];
    return { ...n, off: off[0] || off[1] ? off : undefined };
  })));
}
const placesOf = (list: BoardNode[]) => new Map(list.map((n) => [n.id, { x: n.x, y: n.y }]));

/** Gives a new branch a place. Next to branches that were moved by hand nothing else makes room: it goes to the first free spot under them. */
function joinIn(before: BoardDoc, doc: BoardDoc, id: string): BoardDoc {
  const { parent } = doc.nodes[id];
  const peers = childrenOf(before, parent!).filter((n) => n.id !== id);
  if (!peers.some((n) => n.off)) return relayout(doc);
  const laid = hold(doc, placesOf(peers));
  const n = laid.nodes[id];
  const near = childrenOf(laid, parent!).filter((q) => q.id !== id && sideOf(laid, q.id) === sideOf(laid, id));
  const last = near.filter((q) => (q.order ?? 0) < (n.order ?? 0)).at(-1) ?? near[0];
  if (!last) return laid;
  const at = { x: sideOf(laid, id) === 1 ? last.x : last.x + last.w - n.w, y: last.y + last.h + VGAP, w: n.w, h: n.h };
  const own = new Set(subtree(laid, id));
  const others = Object.values(laid.nodes).filter((q) => q.kind !== 'section' && !isMark(q.kind) && !own.has(q.id) && !isHidden(laid, q.id));
  for (let hit; (hit = others.find((q) => distance(q, at) < VGAP - 2));) at.y = hit.y + hit.h + VGAP;
  return hold(laid, new Map([[id, at]]));
}

/** Leaves a branch where it was let go. Nothing around it moves. */
function moveBranch(doc: BoardDoc, id: string, to: { x: number; y: number }): BoardDoc {
  const n = doc.nodes[id];
  const parent = doc.nodes[n.parent!];
  const places = placesOf(childrenOf(doc, parent.id));
  places.set(id, to);
  const next = reorder(put(doc, { ...n, ...to }), id);
  const side = to.x + n.w / 2 < parent.x + parent.w / 2 ? -1 : 1;
  // Further out, its own branches turn around with it when it crosses to the other side.
  const turned = !parent.parent || side === sideOf(doc, parent.id) ? next : put(next, { ...next.nodes[id], side });
  const plain = parent.parent && side === sideOf(doc, parent.id) ? put(turned, { ...turned.nodes[id], side: undefined }) : turned;
  return hold(plain, places);
}

const treeOf = (doc: BoardDoc, id: string) => subtree(doc, ancestors(doc, id).at(-1)?.id ?? id);
export const isMoved = (doc: BoardDoc, id: string) => !!doc.nodes[id] && treeOf(doc, id).some((q) => doc.nodes[q].off);
/** Puts a mind map back in neat rows. */
export const tidy = (doc: BoardDoc, id: string) =>
  relayout(put(doc, ...treeOf(doc, id).map((q) => ({ ...doc.nodes[q], off: undefined, ...(doc.nodes[doc.nodes[q].parent ?? '']?.parent && { side: undefined }) }))));

/** Moves one branch by hand to where its middle is `x`,`y`. */
export function placeBranch(doc: BoardDoc, id: string, x: number, y: number): BoardDoc {
  const n = doc.nodes[id];
  return n?.parent ? moveBranch(doc, id, { x: Math.round(x - n.w / 2), y: Math.round(y - n.h / 2) }) : doc;
}

function nextBranchColor(doc: BoardDoc, root: string): ColorKey {
  const used = childrenOf(doc, root).map((c) => c.color);
  const count = (c: ColorKey) => used.filter((u) => u === c).length;
  return BRANCH_COLORS.reduce((best, c) => (count(c) < count(best) ? c : best));
}

function lighterSide(doc: BoardDoc, root: string): 1 | -1 {
  const kids = childMap(doc);
  const load = (side: number) =>
    (kids.get(root) ?? []).filter((c) => (c.side ?? 1) === side).reduce((s, c) => s + subtree(doc, c.id, kids).length, 0);
  return load(1) <= load(-1) ? 1 : -1;
}

export function addChild(doc: BoardDoc, parentId: string, opts: { text?: string; after?: string; before?: string; side?: 1 | -1 } = {}) {
  const parent = doc.nodes[parentId];
  const list = childrenOf(doc, parentId);
  const main = !parent.parent;
  const peer = opts.after ?? opts.before;
  const at = peer ? list.findIndex((c) => c.id === peer) - (opts.before ? 1 : 0) : list.length - 1;
  const following = list[at + 1]?.order ?? (list[at]?.order ?? -1) + 2;
  const before = list[at]?.order ?? following - 2;
  const node: BoardNode = {
    id: uid(),
    kind: 'topic',
    x: parent.x, y: parent.y, w: 0, h: 0,
    text: opts.text ?? '',
    parent: parentId,
    order: (before + following) / 2,
    ...(main && { side: opts.side ?? (peer ? doc.nodes[peer].side : lighterSide(doc, parentId)), color: nextBranchColor(doc, parentId) }),
  };
  return { doc: joinIn(doc, put(doc, { ...parent, collapsed: false }, node), node.id), id: node.id };
}

/** Enter: another idea next to this one. */
export function addBeside(doc: BoardDoc, id: string) {
  const n = doc.nodes[id];
  if (n.parent) return addChild(doc, n.parent, { after: id });
  if (n.kind === 'topic' || childrenOf(doc, id).length) return addChild(doc, id);
  let x = n.x + n.w + 24;
  const taken = (q: Rect) => Object.values(doc.nodes).some((o) => o.kind !== 'section' && distance(o, q) < 8);
  while (taken({ x, y: n.y, w: n.w, h: n.h })) x += n.w + 24;
  if (n.kind === 'image' || n.kind === 'web' || n.kind === 'color' || n.kind === 'sticker') return addToward(doc, id, 1, 0);
  // In a line it comes right after this one, and the rest makes room.
  const flow = lineOf(doc, id);
  if (flow) return addNode(doc, n.kind, flow === 'row' ? n.x + n.w + 1 : n.x, flow === 'row' ? n.y : n.y + n.h + 1, { color: n.color, bw: n.bw, bh: n.bh, group: n.group });
  return addNode(doc, n.kind, x, n.y, { color: n.color, bw: n.bw, bh: n.bh, group: n.group });
}

/** Swatches side by side, in a section of their own when there are several. */
export function addSwatches(doc: BoardDoc, colors: NamedColor[], x: number, y: number, title?: string) {
  const { w } = SIZES.color;
  let next = doc;
  const ids = colors.map((c, i) => {
    const made = addNode(next, 'color', x + i * (w + 12), y, { hex: c.hex, text: c.name ? `${c.name}\n${c.hex}` : c.hex });
    next = made.doc;
    return made.id;
  });
  if (ids.length < 2) return { doc: settle(next, ids), ids, section: null };
  const g = group(next, ids);
  return { doc: settle(update(g.doc, g.id, { text: title ?? 'Palette' }), [g.id]), ids, section: g.id };
}

/** Link cards, side by side. */
export function addLinks(doc: BoardDoc, links: { url: string; title: string; src?: string }[], x: number, y: number) {
  let next = doc;
  const ids = links.map(({ url, title, src }, i) => {
    const made = addNode(next, 'web', x + i * (SIZES.web.w + 24), y, { url, text: title, src });
    next = made.doc;
    return made.id;
  });
  return { doc: settle(next, ids), ids };
}

/** A title changed on the Penpot page, where the site stands under it as part of the text. */
export const titleFrom = (n: BoardNode, text: string) => {
  const lines = text.split('\n');
  return n.kind === 'web' && n.url && lines.at(-1)?.trim() === hostOf(n.url) ? lines.slice(0, -1).join(' ') : text;
};

/** A place under something for a row of swatches, below whatever is there already. */
export function clearBelow(doc: BoardDoc, id: string, count: number): { x: number; y: number } {
  const n = doc.nodes[id];
  const { w, h } = SIZES.color;
  // The row gets a section around it, with a name on top.
  const box = { x: n.x - SECTION_PAD, y: n.y + n.h + 24, w: count * (w + 12) - 12 + SECTION_PAD * 2, h: h + SECTION_PAD * 2 + SECTION_HEAD };
  for (;;) {
    const hit = Object.values(doc.nodes).find((o) => o.id !== n.group && overlaps(withName(o), box));
    if (!hit) return { x: n.x, y: box.y + SECTION_HEAD + SECTION_PAD };
    box.y = hit.y + hit.h + 24;
  }
}

export const setHex = (doc: BoardDoc, id: string, hex: string) =>
  (doc.nodes[id]?.kind === 'color' ? relayout(put(doc, { ...doc.nodes[id], hex, text: rewriteColor(doc.nodes[id].text, hex) })) : doc);

/** What a swatch is called: the text on it without the code. */
export const swatchName = (n: BoardNode) => n.text.split('\n').map((l) => l.trim()).find((l) => l && !writtenColor(l)) ?? n.hex ?? '';

/** Another one like it on the given side. Boxes, ovals and decisions are joined up, since those make flows. */
export function addToward(doc: BoardDoc, id: string, vx: number, vy: number) {
  const from = doc.nodes[id];
  // Next to a picture or a link comes a note about it, not another copy.
  const n = from.kind === 'image' || from.kind === 'web' || from.kind === 'sticker' ? { ...from, kind: 'note' as const, w: SIZES.note.w, h: SIZES.note.h, bw: undefined, bh: undefined, color: undefined } : from;
  const flow = ['rect', 'ellipse', 'diamond'].includes(n.kind);
  const gap = flow ? 72 : 24;
  const at = { x: n.x, y: n.y, w: n.w, h: n.h };
  if (vx > 0) at.x = from.x + from.w - n.w;
  if (vy > 0) at.y = from.y + from.h - n.h;
  const others = Object.values(doc.nodes).filter((o) => o.kind !== 'section');
  // In a line it comes right beside this one, and the rest makes room.
  if (lineOf(doc, id) === (vx ? 'row' : 'column')) {
    at.x = vx ? n.x + vx * (vx > 0 ? from.w + 1 : n.w + 1) : n.x;
    at.y = vy ? n.y + vy * (vy > 0 ? from.h + 1 : n.h + 1) : n.y;
  } else do {
    at.x += vx * (n.w + gap);
    at.y += vy * (n.h + gap);
  } while (others.some((o) => distance(o, at) < 8));
  const made = addNode(doc, n.kind, at.x, at.y, { color: n.color, bw: n.bw, bh: n.bh, group: n.group, size: n.size, ...(n.hex && { hex: n.hex, text: n.hex }) });
  return { doc: flow ? connect(made.doc, id, made.id).doc : made.doc, id: made.id };
}

/** Changes the type in place: the middle stays where it is. */
export function turnInto(doc: BoardDoc, id: string, kind: Kind): BoardDoc {
  const n = doc.nodes[id];
  const next = update(doc, id, { kind, bw: undefined, bh: undefined });
  const m = next.nodes[id];
  return settle(put(next, shift(m, n.x + n.w / 2 - m.x - m.w / 2, n.y + n.h / 2 - m.y - m.h / 2)), [id]);
}

export function removeNodes(doc: BoardDoc, ids: Iterable<string>): BoardDoc {
  const gone = movingSet(doc, ids);
  // Around branches that were placed by hand, a gap may stay a gap.
  const left = [...new Set([...gone].map((id) => doc.nodes[id].parent).filter((p): p is string => !!p && !gone.has(p)))]
    .map((p) => childrenOf(doc, p).filter((n) => !gone.has(n.id))).filter((list) => list.some((n) => n.off)).flat();
  return hold({
    ...doc,
    nodes: Object.fromEntries(Object.entries(doc.nodes).filter(([id]) => !gone.has(id))),
    edges: Object.fromEntries(Object.entries(doc.edges).filter(([id, e]) => !gone.has(id) && !gone.has(e.from) && !gone.has(e.to))),
  }, placesOf(left));
}

export function update(doc: BoardDoc, id: string, patch: Partial<BoardNode>): BoardDoc {
  const n = doc.nodes[id];
  if (!n) return doc;
  const kept = patch.text !== undefined && !('marks' in patch) ? remark(n, patch.text) : {};
  // The colour is what the swatch says it is, so typing another code changes it.
  const hex = n.kind === 'color' && patch.text !== undefined ? (writtenColor(patch.text) ?? n.hex) : undefined;
  return relayout(put(doc, { ...n, ...kept, ...(hex && { hex }), ...patch }));
}

const written = (doc: BoardDoc, id: string) => !!doc.nodes[id] && doc.nodes[id].kind !== 'section' && !isSilent(doc.nodes[id].kind);

/** Bold, italic, underline or strikethrough on whole notes. */
export const format = (doc: BoardDoc, id: string, style: Style) =>
  (written(doc, id) ? update(doc, id, toggleAll(doc.nodes[id], style, usualLook(doc, id).bold)) : doc);
export const alignText = (doc: BoardDoc, id: string, align: Align) =>
  (written(doc, id) ? update(doc, id, { align: align === usualLook(doc, id).align ? undefined : align, aligns: undefined }) : doc);


export function connect(doc: BoardDoc, from: string, to: string): { doc: BoardDoc; id: string | null } {
  const same = Object.values(doc.edges).some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from));
  const branch = doc.nodes[from]?.parent === to || doc.nodes[to]?.parent === from;
  if (from === to || same || branch || !doc.nodes[from] || !doc.nodes[to]) return { doc, id: null };
  const edge: BoardEdge = { id: uid(), from, to };
  return { doc: { ...doc, edges: { ...doc.edges, [edge.id]: edge } }, id: edge.id };
}

export function setLabel(doc: BoardDoc, id: string, label: string): BoardDoc {
  return doc.edges[id] ? { ...doc, edges: { ...doc.edges, [id]: { ...doc.edges[id], label } } } : doc;
}

const canAdopt = (doc: BoardDoc, parent: string, child: string) =>
  parent !== child && ![parent, child].some((q) => doc.nodes[q]?.kind === 'section' || isMark(doc.nodes[q]?.kind)) && !subtree(doc, child).includes(parent);

/** Hangs `id` (with its branches) under `parentId`. */
export function adopt(doc: BoardDoc, id: string, parentId: string): BoardDoc {
  if (!canAdopt(doc, parentId, id) || doc.nodes[id].parent === parentId) return relayout(doc);
  const parent = doc.nodes[parentId];
  const n = doc.nodes[id];
  const last = childrenOf(doc, parentId).at(-1)?.order ?? -1;
  const main = !parent.parent;
  const side = n.x + n.w / 2 < parent.x + parent.w / 2 ? -1 : 1;
  // A topic takes the colour of its new branch; notes and shapes keep theirs.
  const color = n.kind !== 'topic' ? n.color : main ? nextBranchColor(doc, parentId) : undefined;
  const edges = Object.fromEntries(
    Object.entries(doc.edges).filter(([, e]) => !((e.from === id && e.to === parentId) || (e.to === id && e.from === parentId))),
  );
  return joinIn(doc, put({ ...doc, edges }, { ...parent, collapsed: false }, { ...n, parent: parentId, group: undefined, order: last + 1, side: main ? side : undefined, color, off: undefined }), id);
}

/** Shift+Tab: one level up, right after its old parent. */
export function outdent(doc: BoardDoc, id: string): BoardDoc {
  const parent = doc.nodes[doc.nodes[id]?.parent ?? ''];
  if (!parent?.parent) return doc;
  const next = adopt(doc, id, parent.parent);
  const main = !next.nodes[parent.parent].parent;
  return relayout(put(next, { ...next.nodes[id], order: (parent.order ?? 0) + 0.5, side: main ? parent.side : undefined }));
}

export function detach(doc: BoardDoc, id: string): BoardDoc {
  const { parent: _p, side: _s, order: _o, off: _f, ...rest } = doc.nodes[id];
  const tones = tonesOf(doc, id);
  return relayout(put(doc, { ...rest, color: colorOf(doc, id), ...(tones.own && { tint: tones.note }) }));
}

/** Part of a mind map, or ready to become one. Loose notes can be stacked without joining up. */
export const inMindMap = (doc: BoardDoc, id: string) =>
  !!doc.nodes[id] && (doc.nodes[id].kind === 'topic' || !!doc.nodes[id].parent || Object.values(doc.nodes).some((n) => n.parent === id));

/** What letting go of a dragged node here would do. Also drives the hint shown while dragging. */
export function dropIntent(doc: BoardDoc, id: string, over: string | null): 'adopt' | 'move' | 'free' {
  if (over && inMindMap(doc, over) && canAdopt(doc, over, id) && doc.nodes[id].parent !== over) return 'adopt';
  return doc.nodes[doc.nodes[id].parent ?? ''] ? 'move' : 'free';
}

/** Ends a drag: `ids` were grabbed and moved by dx,dy, the pointer is over `over`. */
export function drop(doc: BoardDoc, ids: string[], dx: number, dy: number, over: string | null): BoardDoc {
  const moving = movingSet(doc, ids);
  const heads = ids.filter((id) => doc.nodes[id] && !ancestors(doc, id).some((a) => ids.includes(a.id)));
  const intents = heads.map((id) => {
    return [id, dropIntent(doc, id, over && moving.has(over) ? null : over)] as const;
  });
  // Branches move from where they hang, so they and what is under them are not shifted here.
  const hanging = movingSet(doc, intents.filter(([, i]) => i === 'move').map(([id]) => id));
  let next = put(doc, ...[...moving].filter((id) => !hanging.has(id)).map((id) => shift(doc.nodes[id], dx, dy)));
  for (const [id, intent] of intents) {
    if (intent === 'adopt') next = adopt(next, id, over!);
    else if (intent === 'move') next = moveBranch(next, id, { x: doc.nodes[id].x + dx, y: doc.nodes[id].y + dy });
  }
  // Contents of a dragged section stay in it; only what was grabbed can change section.
  next = settle(next, heads.filter((id) => !moving.has(doc.nodes[id].group ?? '')), doc);
  // A section let go over loose notes takes them in.
  return heads.filter((id) => next.nodes[id].kind === 'section').reduce(pickUp, next);
}

function reorder(doc: BoardDoc, id: string): BoardDoc {
  const n = doc.nodes[id];
  const parent = doc.nodes[n.parent!];
  const side: 1 | -1 | undefined = parent.parent ? undefined : n.x + n.w / 2 < parent.x + parent.w / 2 ? -1 : 1;
  const mid = (q: BoardNode) => q.y + q.h / 2;
  const peers = childrenOf(doc, parent.id).filter((c) => c.id !== id);
  const near = peers.filter((c) => !side || (c.side ?? 1) === side);
  const above = near.filter((c) => mid(c) < mid(n)).sort((a, b) => mid(a) - mid(b)).at(-1);
  const list = above ? peers.toSpliced(peers.indexOf(above) + 1, 0, n) : near[0] ? peers.toSpliced(peers.indexOf(near[0]), 0, n) : [...peers, n];
  return put(doc, ...list.map((c, i) => ({ ...c, order: i, ...(c.id === id && { side }) })));
}

/** Gathers loose thoughts under a new central topic. */
export function gather(doc: BoardDoc, ids: string[]) {
  const heads = ids.filter((id) => doc.nodes[id] && doc.nodes[id].kind !== 'section' && !doc.nodes[id].parent);
  const list = heads.map((id) => doc.nodes[id]);
  const cx = list.reduce((s, n) => s + n.x + n.w / 2, 0) / list.length;
  const cy = list.reduce((s, n) => s + n.y + n.h / 2, 0) / list.length;
  const made = addNodeAt(doc, 'topic', cx, cy, { text: 'Main idea' });
  const ordered = [...list].sort((a, b) => a.y - b.y);
  return { doc: ordered.reduce((d, n) => adopt(d, n.id, made.id), made.doc), id: made.id };
}

/** Draws a section around these nodes. */
export function group(doc: BoardDoc, ids: Iterable<string>) {
  const tops = [...new Set([...ids].filter((id) => doc.nodes[id]).map((id) => ancestors(doc, id).at(-1)?.id ?? id))];
  const heads = tops.filter((id) => !tops.includes(doc.nodes[id].group ?? ''));
  const outer = new Set(heads.map((id) => doc.nodes[id].group));
  const id = uid();
  const section: BoardNode = { id, kind: 'section', x: 0, y: 0, w: 0, h: 0, text: '', group: outer.size === 1 ? [...outer][0] : undefined };
  return { doc: relayout(put(doc, section, ...heads.map((h) => ({ ...doc.nodes[h], group: id })))), id };
}

/** Removes sections but keeps what was in them. */
export function ungroup(doc: BoardDoc, ids: Iterable<string>): BoardDoc {
  const gone = new Set([...ids].filter((id) => doc.nodes[id]?.kind === 'section'));
  // Out of several inside each other, it ends up in the first one that stays.
  const keeps = (id: string | undefined): string | undefined => (id && gone.has(id) ? keeps(doc.nodes[id].group) : id);
  const nodes = Object.fromEntries(Object.entries(doc.nodes).filter(([id]) => !gone.has(id)).map(([id, n]) => [
    id, n.group && gone.has(n.group) ? { ...n, group: keeps(n.group) } : n,
  ]));
  const edges = Object.fromEntries(Object.entries(doc.edges).filter(([, e]) => nodes[e.from] && nodes[e.to]));
  return relayout({ ...doc, nodes, edges });
}

export function duplicate(doc: BoardDoc, ids: Iterable<string>, dx = 32, dy = 32) {
  const all = movingSet(doc, ids);
  const map = new Map([...all].map((id) => [id, uid()]));
  const copies = [...all].map((id) => {
    const n = doc.nodes[id];
    const parent = n.parent && (map.get(n.parent) ?? n.parent);
    return { ...shift(n, dx, dy), id: map.get(id)!, group: n.group && (map.get(n.group) ?? n.group), ...(n.on && { on: map.get(n.on) }), ...(parent && { parent, order: (n.order ?? 0) + (map.has(n.parent!) ? 0 : 0.5) }) };
  });
  const edges = Object.values(doc.edges)
    .filter((e) => map.has(e.from) && map.has(e.to))
    .map((e) => ({ ...e, id: uid(), from: map.get(e.from)!, to: map.get(e.to)! }));
  const next = put({ ...doc, edges: { ...doc.edges, ...Object.fromEntries(edges.map((e) => [e.id, e])) } }, ...copies);
  const made = [...ids].map((id) => map.get(id)!).filter(Boolean);
  // A sticker copied by itself holds on to whatever it lands on.
  return { doc: relayout(stick(next, made.filter((id) => !next.nodes[id].on))), ids: made };
}

export interface Clip { nodes: BoardNode[]; edges: BoardEdge[]; heads: string[]; media?: BoardDoc['media'] }

export function clip(doc: BoardDoc, ids: Iterable<string>): Clip {
  const chosen = [...ids].filter((id) => doc.nodes[id]);
  const all = movingSet(doc, chosen);
  return {
    nodes: [...all].map((id) => ({ ...doc.nodes[id], color: colorOf(doc, id) })),
    edges: Object.values(doc.edges).filter((e) => all.has(e.from) && all.has(e.to)),
    media: doc.media,
    heads: chosen.filter((id) => !ancestors(doc, id).some((a) => all.has(a.id)) && !all.has(doc.nodes[id].group ?? '')),
  };
}

/** Pastes a clip centred on a point, or as branches of `parentId`. */
export function paste(doc: BoardDoc, c: Clip, x: number, y: number, parentId: string | null) {
  const map = new Map(c.nodes.map((n) => [n.id, uid()]));
  const heads = new Set(c.heads);
  const tops = c.nodes.filter((n) => heads.has(n.id));
  const cx = tops.reduce((s, n) => s + n.x + n.w / 2, 0) / tops.length;
  const cy = tops.reduce((s, n) => s + n.y + n.h / 2, 0) / tops.length;
  const copies = c.nodes.map((n) => {
    const copy = { ...shift(n, x - cx, y - cy), id: map.get(n.id)!, group: map.get(n.group ?? ''), ...(n.on && { on: map.get(n.on) }) };
    if (!heads.has(n.id)) return { ...copy, parent: map.get(n.parent ?? '') };
    const { parent: _p, side: _s, order: _o, off: _f, ...free } = copy;
    return free;
  });
  const edges = c.edges.map((e) => ({ ...e, id: uid(), from: map.get(e.from)!, to: map.get(e.to)! }));
  const pictures = Object.fromEntries(copies.flatMap((n) => (n.src && c.media?.[n.src] ? [[n.src, c.media[n.src]]] : [])));
  const media = Object.keys(pictures).length ? { ...doc.media, ...pictures } : doc.media;
  let next = relayout(put({ ...doc, media, edges: { ...doc.edges, ...Object.fromEntries(edges.map((e) => [e.id, e])) } }, ...copies));
  const ids = c.heads.map((id) => map.get(id)!);
  if (parentId) for (const id of ids) next = adopt(next, id, parentId);
  else next = settle(next, ids);
  return { doc: next, ids };
}

// ---- outlines ------------------------------------------------------------

interface OutlineItem { depth: number; text: string }

export function parseOutline(text: string): OutlineItem[] {
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    const heading = /^(#{1,6})\s+(.*)$/.exec(l);
    const indent = heading ? (heading[1].length - 1) * 2 - 100 : l.match(/^\s*/)![0].replace(/\t/g, '    ').length;
    return { indent, text: (heading ? heading[2] : l).trim().replace(/^([-*+•]|\d+[.)])\s+/, '') };
  });
  const open: number[] = [];
  return rows.map((row) => {
    while (open.length && open.at(-1)! >= row.indent) open.pop();
    open.push(row.indent);
    return { depth: open.length - 1, text: row.text };
  });
}

/** Adds an outline under `parentId`, or as a new mind map / loose notes at a point. */
export function addOutline(doc: BoardDoc, items: OutlineItem[], parentId: string | null, x: number, y: number) {
  const made: string[] = [];
  const path: string[] = [];
  let next = doc;
  const nested = items.some((i) => i.depth > 0);
  items.forEach((item, i) => {
    const parent = item.depth ? path[item.depth - 1] : parentId;
    const r = parent
      ? addChild(next, parent, { text: item.text })
      : nested
        ? addNodeAt(next, 'topic', x, y + i * 60, { text: item.text })
        : addNode(next, 'note', x + (i % 5) * 184, y + Math.floor(i / 5) * 184, { text: item.text });
    next = r.doc;
    path.length = item.depth;
    path[item.depth] = r.id;
    if (!item.depth) made.push(r.id);
  });
  return { doc: next, ids: made };
}

export function toOutline(doc: BoardDoc, ids: Iterable<string>): string {
  const chosen = new Set(ids);
  const line = (id: string, depth: number): string[] => [
    '  '.repeat(depth) + (doc.nodes[id].text.replace(/\n/g, ' ') || '…'),
    ...childrenOf(doc, id).flatMap((c) => line(c.id, depth + 1)),
  ];
  return [...chosen]
    .filter((id) => doc.nodes[id] && doc.nodes[id].kind !== 'sticker' && !ancestors(doc, id).some((a) => chosen.has(a.id)))
    .sort((a, b) => doc.nodes[a].y - doc.nodes[b].y || doc.nodes[a].x - doc.nodes[b].x)
    .flatMap((id) => line(id, 0))
    .join('\n');
}

// ---- starting points -----------------------------------------------------

export interface Starter { doc: BoardDoc; focus?: string }

/** Adds a template to a board that already has things on it, beside them if it would cover any. */
export function insertStarter(doc: BoardDoc, starter: Starter, x: number, y: number) {
  const box = unionRect(Object.values(starter.doc.nodes))!;
  const there = unionRect(Object.values(doc.nodes));
  const covers = (n: Rect) => overlaps(n, { x: x - box.w / 2 - 40, y: y - box.h / 2 - 40, w: box.w + 80, h: box.h + 80 });
  if (there && Object.values(doc.nodes).some(covers)) x = there.x + there.w + 120 + box.w / 2;
  const heads = Object.values(starter.doc.nodes).filter((n) => !n.parent && !n.group);
  const middle = { x: heads.reduce((t, n) => t + n.x + n.w / 2, 0) / heads.length, y: heads.reduce((t, n) => t + n.y + n.h / 2, 0) / heads.length };
  return paste(doc, clip(starter.doc, heads.map((n) => n.id)), x + middle.x - (box.x + box.w / 2), y + middle.y - (box.y + box.h / 2), null);
}

/** Brings boards from earlier versions up to date without anything moving. */
export function migrate(doc: BoardDoc): BoardDoc {
  if (doc.v === 3) {
    // Tier lists had rows of their own kind, before every section could line things up.
    const old = Object.values(doc.nodes).filter((n) => 'row' in n);
    return relayout(old.length ? put(doc, ...old.map((n) => { const { row: _row, ...rest } = n as BoardNode & { row?: boolean }; return { ...rest, flow: 'row' as const, bare: !n.text || undefined }; })) : doc);
  }
  if (doc.v === 2) {
    // A section's name used to be inside it, at the top. The area now starts below the name.
    const nodes = Object.fromEntries(Object.values(doc.nodes).map((n) => [n.id, n.kind !== 'section' ? n : {
      ...n, y: n.y + SECTION_HEAD, ...(n.bw && n.bh && { by: (n.by ?? n.y) + SECTION_HEAD, bh: Math.max(60, n.bh - SECTION_HEAD) }),
    }]));
    return relayout({ ...doc, v: 3, nodes });
  }
  // The first version had fixed sections that held whatever lay on top of them.
  const nodes = { ...doc.nodes };
  const sections = Object.values(nodes).filter((n) => n.kind === 'section');
  for (const n of Object.values(nodes)) {
    if (n.parent || n.kind === 'section') continue;
    const home = sections.find((s) => contains(s, n.x + n.w / 2, n.y + n.h / 2));
    if (home) nodes[n.id] = { ...n, group: home.id };
  }
  for (const s of sections) {
    const area = { x: s.x, y: s.y, w: s.w, h: s.h };
    nodes[s.id] = { ...s, ...area, bx: area.x, by: area.y, bw: area.w, bh: area.h };
  }
  return migrate({ ...doc, v: 2, nodes });
}

// ---- sketches ------------------------------------------------------------

/** What a pencil line is drawn in. The ink depends on the paper, so that is left to who draws it. */
export const penLine = (c: PenStroke['color']): string | null => (c === 'ink' ? null : c.startsWith('#') ? c : PALETTE[c as ColorKey].line);

/** Pencil lines at the size the sketch has now. */
function strokesOf(n: BoardNode, ink = INK) {
  if (n.kind !== 'sketch' || !n.strokes) return null;
  const from = sketchSize(n.strokes);
  const [sx, sy] = [n.w / from.w, n.h / from.h];
  return n.strokes.map((s) => ({
    p: s.p.map((v, i) => Math.round(v * (i % 2 ? sy : sx) * 10) / 10),
    color: penLine(s.color) ?? ink,
    width: s.width,
  }));
}

const SKETCH_PAD = 6;
/** The size a sketch was drawn at. Its strokes keep these coordinates when it is resized. */
export function sketchSize(strokes: PenStroke[]): { w: number; h: number } {
  let [w, h] = [1, 1];
  for (const s of strokes) for (let i = 0; i < s.p.length; i += 2) { w = Math.max(w, s.p[i]); h = Math.max(h, s.p[i + 1]); }
  return { w: Math.ceil(w + SKETCH_PAD), h: Math.ceil(h + SKETCH_PAD) };
}

/** Adds a line, given in board coordinates, to a sketch or as a new one. */
export function addStroke(doc: BoardDoc, stroke: PenStroke, to: string | null): { doc: BoardDoc; id: string } {
  const old = to ? doc.nodes[to] : undefined;
  const scaled = old?.strokes ? { ...old, strokes: strokesOf(old)!.map((s, i) => ({ ...old.strokes![i], p: s.p })) } : undefined;
  const all = [...(scaled?.strokes.map((s) => ({ ...s, p: s.p.map((v, i) => v + (i % 2 ? scaled.y : scaled.x)) })) ?? []), stroke];
  const xs = all.flatMap((s) => s.p.filter((_, i) => i % 2 === 0));
  const ys = all.flatMap((s) => s.p.filter((_, i) => i % 2 === 1));
  const x = Math.floor(Math.min(...xs) - SKETCH_PAD);
  const y = Math.floor(Math.min(...ys) - SKETCH_PAD);
  const strokes = all.map((s) => ({ ...s, p: s.p.map((v, i) => Math.round((v - (i % 2 ? y : x)) * 10) / 10) }));
  const size = sketchSize(strokes);
  const id = scaled?.id ?? uid();
  const node: BoardNode = { ...(scaled ?? { id, kind: 'sketch', text: '' }), x, y, ...size, bw: size.w, bh: size.h, strokes } as BoardNode;
  const next = put(doc, node);
  return { doc: scaled ? relayout(next) : settle(next, [id]), id };
}

/** Rubs out one line, and the sketch with it when it was the last. */
export function removeStroke(doc: BoardDoc, id: string, index: number): BoardDoc {
  const n = doc.nodes[id];
  if (!n?.strokes) return doc;
  const rest = n.strokes.filter((_, i) => i !== index);
  if (!rest.length) return removeNodes(doc, [id]);
  // Keep the corner and size: the remaining lines must not jump.
  const from = sketchSize(n.strokes);
  const to = sketchSize(rest);
  return relayout(put(doc, { ...n, strokes: rest, bw: Math.round((n.w * to.w) / from.w), bh: Math.round((n.h * to.h) / from.h) }));
}

// ---- drawing instructions for the Penpot page ----------------------------

const labelSize = (label: string, font: string) => {
  const t = measure(label, 14, false, 200, font);
  return { w: Math.ceil(t.w) + 14, h: Math.ceil(t.h) + 6 };
};

const clipTo = (runs: Mark[], length: number) => runs.filter((m) => m.from < length).map((m) => ({ ...m, to: Math.min(length, m.to) }));

/** Penpot aligns whole texts, not lines, so lines that are aligned alike are drawn as one text each. */
function blocksOf(n: BoardNode, l: Look): SceneNode['blocks'] {
  const whole = shownText(n);
  const text = whole.trimEnd();
  // The title style looks at the untrimmed text: a card with only its title filled in still has one.
  const lines = linesOf(whole, n, l.align, l.title).slice(0, text.split('\n').length);
  const blocks: SceneNode['blocks'] = [];
  lines.forEach((line, i) => {
    const t = i === lines.length - 1 ? line.text.trimEnd() : line.text;
    const last = blocks.at(-1);
    if (!last || (t.trim() && last.text.trim() && last.align !== line.align)) {
      blocks.push({ text: t, align: line.align, runs: clipTo(line.runs, t.length) });
      return;
    }
    if (!last.text.trim()) last.align = line.align;
    const at = last.text.length + 1;
    last.text += `\n${t}`;
    last.runs.push(...clipTo(line.runs, t.length).map((m) => ({ ...m, from: m.from + at, to: m.to + at })));
  });
  return blocks;
}

/** With `ground` everything that is straight on the background goes with it, as on the board. */
export function toScene(doc: BoardDoc, ground?: Ground): Scene {
  const nodes: SceneNode[] = [];
  const links: SceneLink[] = [];
  // Sections go first, outer ones before the ones inside them.
  const rank = (n: BoardNode): number => (n.kind !== 'section' ? (n.kind === 'sticker' ? 101 : n.kind === 'sketch' ? 100 : 99) : n.group && doc.nodes[n.group] ? 1 + rank(doc.nodes[n.group]) : 0);
  const ordered = Object.values(doc.nodes).filter((n) => !isWidget(n.kind)).sort((a, b) => rank(a) - rank(b));
  const holder = (n: BoardNode) => {
    const held = hostOfSticker(doc, n) ?? n;
    const root = ancestors(doc, held.id).at(-1) ?? held;
    return root.group && doc.nodes[root.group] ? root.group : null;
  };
  for (const n of ordered) {
    const hidden = isHidden(doc, n.id);
    const l = lookOf(doc, n.id);
    const onGround = ground && {
      ...((n.kind === 'section' || (n.kind === 'text' && !n.tint)) && { ink: inkInside(doc, n.id) ?? ground.ink }),
      ...(isClear(doc, n) && { fill: ground.section, veil: ground.veil }),
    };
    nodes.push({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, text: shownText(n).trimEnd(), hidden, inside: holder(n), strokes: strokesOf(n, ground?.ink), sticker: n.sticker ?? null, image: (n.src && doc.media?.[n.src]) || null, thumb: thumbHeight(n), url: n.url ?? null, ...l, ...onGround, blocks: blocksOf(n, l) });
    const parent = n.parent && doc.nodes[n.parent];
    if (parent) {
      links.push({ id: `b.${n.id}`, inside: holder(n), p: branchCurve(parent, n), color: tonesOf(doc, n.id).line, width: depthOf(doc, n.id) === 1 ? 3 : 2, arrow: false, hidden });
    }
  }
  for (const e of Object.values(doc.edges)) {
    const a = doc.nodes[e.from];
    const b = doc.nodes[e.to];
    if (!a || !b) continue;
    const hidden = isHidden(doc, a.id) || isHidden(doc, b.id);
    const p = linkCurve(a, b);
    const inside = holder(a) === holder(b) ? holder(a) : null;
    links.push({ id: `e.${e.id}`, inside, p, color: FREE_LINK, width: 2, arrow: true, hidden });
    if (e.label) {
      const s = labelSize(e.label, doc.font ?? DEFAULT_FONT);
      const m = curvePoint(p, 0.5);
      nodes.push({
        id: `l.${e.id}`, x: Math.round(m.x - s.w / 2), y: Math.round(m.y - s.h / 2), ...s, text: e.label, hidden,
        shape: 'rect', radius: 6, fill: '#FFFFFF', stroke: null, ink: INK, size: 14, bold: false, align: 'center', top: false, padX: 6, padY: 3,
        section: false, inside, strokes: null, sticker: null, image: null, thumb: 0, url: null, bottom: false, paper: false, blocks: [{ text: e.label, align: 'center', runs: [] }], font: doc.font ?? DEFAULT_FONT,
      });
    }
  }
  return { ...(ground && { ground: ground.fill }), nodes, links };
}

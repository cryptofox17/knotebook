import { emptyDoc, migrate, uid } from './doc';
import { youtube } from './links';
import { type Align, type BoardDoc, type BoardEdge, type BoardNode, type ColorKey, isMark, type Kind, type Mark, type Mat, type Paper, type PenStroke } from './model';
import { STICKER_NAMES, type StickerName } from './stickers';
import { COLORS, FONTS, MATS, MOST_LINES } from './style';

/**
 * Templates as files, to send to someone else. A file can come from anywhere, so nothing in it is believed: a board is
 * built again from only what is known and makes sense.
 */
export const FORMAT = 'board-template';
const KINDS: Kind[] = ['topic', 'note', 'card', 'rect', 'ellipse', 'diamond', 'text', 'section', 'sketch', 'color', 'image', 'web', 'sticker', 'timer', 'dice'];
const PAPERS: Paper[] = ['mat', 'grid', 'dots', 'lines', 'plain'];
const ALIGNS: Align[] = ['left', 'center', 'right'];
const MOST = 50000;
const FAR = 1e6;

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, min = -FAR, max = FAR) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined);
const str = (v: unknown, long = 20000) => (typeof v === 'string' ? v.slice(0, long) : undefined);
const one = <T>(v: unknown, of: readonly T[]) => (of.includes(v as T) ? (v as T) : undefined);
const yes = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
const pair = (v: unknown): [number, number] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const [a, b] = [num(v[0]), num(v[1])];
  return a === undefined || b === undefined ? undefined : [a, b];
};
const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, MOST) : []);
const web = (v: unknown) => {
  try { return typeof v === 'string' && /^https?:$/.test(new URL(v).protocol) ? v : undefined; } catch { return undefined; }
};
/** Leaves out everything that is not there, so a board stays small and compares well. */
const only = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const marksOf = (v: unknown, long: number): Mark[] | undefined => {
  const marks = list(v).filter(isRaw).flatMap((m) => {
    const [from, to] = [num(m.from, 0, long), num(m.to, 0, long)];
    return from === undefined || to === undefined || to <= from ? [] : [only({ from, to, b: yes(m.b), i: yes(m.i), u: yes(m.u), s: yes(m.s) }) as Mark];
  });
  return marks.length ? marks : undefined;
};
const strokesOf = (v: unknown): PenStroke[] | undefined => {
  const strokes = list(v).filter(isRaw).flatMap((s) => {
    const p = Array.isArray(s.p) ? s.p.slice(0, 40000).map((q) => num(q)) : [];
    // A start, and then three points for every piece.
    if (p.length < 8 || (p.length - 2) % 6 || p.includes(undefined)) return [];
    return [{ p: p as number[], color: one(s.color, COLORS as ColorKey[]) ?? (hex(s.color) as `#${string}` | undefined) ?? 'ink', width: num(s.width, 1, 40) ?? 3 } as PenStroke];
  });
  return strokes.length ? strokes : undefined;
};

/** Whether following this leads around in a circle. */
const circles = (nodes: Map<string, BoardNode>, id: string, up: 'parent' | 'group') => {
  const seen = new Set<string>();
  for (let at: string | undefined = id; at; at = nodes.get(at)?.[up]) {
    if (seen.has(at)) return true;
    seen.add(at);
  }
  return false;
};

/**
 * A new board from a stored or received one: new names for everything, and nothing in it that could not have been
 * made here. `src` says what every picture is called now. Null when there is nothing usable.
 */
export function freshDoc(raw: unknown, pictures: ReadonlySet<string>): { doc: BoardDoc; src: Map<string, string> } | null {
  if (!isRaw(raw) || !isRaw(raw.nodes) || ![1, 2, 3].includes(raw.v as number)) return null;
  const src = new Map<string, string>();
  const rows = Object.entries(raw.nodes).slice(0, MOST).filter((e): e is [string, Raw] => isRaw(e[1]) && KINDS.includes(e[1].kind as Kind));
  const ids = new Map(rows.map(([id]) => [id, uid()]));
  const nodes = new Map<string, BoardNode>();
  for (const [old, n] of rows) {
    const [kind, id, x, y] = [n.kind as Kind, ids.get(old)!, num(n.x), num(n.y)];
    if (x === undefined || y === undefined) continue;
    const text = str(n.text) ?? '';
    const url = web(n.url);
    const picture = str(n.src, 200);
    if (kind === 'web' && !url) continue;
    if (kind === 'image' && !(picture && pictures.has(picture))) continue;
    // A card of a video finds its picture again by itself.
    if (picture && (kind === 'image' || kind === 'web') && (pictures.has(picture) || youtube(url)) && !src.has(picture)) src.set(picture, uid());
    const strokes = kind === 'sketch' ? strokesOf(n.strokes) : undefined;
    if (kind === 'sketch' && !strokes) continue;
    if (kind === 'color' && !hex(n.hex)) continue;
    nodes.set(id, only<BoardNode>({
      id, kind, x, y, text, url, strokes,
      w: num(n.w, 1, 20000) ?? 160, h: num(n.h, 1, 20000) ?? 160,
      bold: yes(n.bold), marks: marksOf(n.marks, text.length), align: one(n.align, ALIGNS),
      aligns: Array.isArray(n.aligns) && n.aligns.length && n.aligns.every((a) => ALIGNS.includes(a as Align)) ? (n.aligns as Align[]) : undefined,
      color: one(n.color, COLORS as ColorKey[]), tint: hex(n.tint), line: yes(n.line), mins: num(n.mins, 1, 999), size: num(n.size, 8, 120), tip: str(n.tip, 2000),
      parent: ids.get(n.parent as string), off: pair(n.off), order: num(n.order), side: one(n.side, [1, -1] as const), collapsed: yes(n.collapsed),
      bw: num(n.bw, 1, 20000), bh: num(n.bh, 1, 20000), bx: num(n.bx), by: num(n.by), ...(kind === 'section' && { flow: one(n.flow, ['row', 'column'] as const), bare: yes(n.bare) }),
      hex: hex(n.hex), src: picture && src.get(picture), sticker: kind === 'sticker' ? one(n.sticker, STICKER_NAMES) ?? ('star' as StickerName) : undefined,
      on: kind === 'sticker' ? ids.get(n.on as string) : undefined, at: pair(n.at), group: ids.get(n.group as string),
    }));
  }
  if (!nodes.size) return null;
  for (const [id, n] of nodes) {
    const [parent, group, on] = [nodes.get(n.parent ?? ''), nodes.get(n.group ?? ''), nodes.get(n.on ?? '')];
    if (!parent || parent.kind === 'section' || isMark(parent.kind) || isMark(n.kind) || n.kind === 'section' || circles(nodes, id, 'parent')) delete n.parent;
    if (group?.kind !== 'section' || circles(nodes, id, 'group')) delete n.group;
    if (!on || on.kind === 'sticker') { delete n.on; delete n.at; }
  }
  const edges: BoardEdge[] = Object.values(isRaw(raw.edges) ? raw.edges : {}).slice(0, MOST).filter(isRaw).flatMap((e) => {
    const [from, to] = [ids.get(e.from as string), ids.get(e.to as string)];
    return from && to && from !== to && nodes.has(from) && nodes.has(to) ? [only({ id: uid(), from, to, label: str(e.label, 500) })] : [];
  });
  const doc = only<BoardDoc>({
    ...emptyDoc((str(raw.name, 200) ?? '').trim() || 'Board'),
    v: raw.v as BoardDoc['v'],
    font: one(raw.font, FONTS.map((f) => f.name)), hand: yes(raw.hand), paper: one(raw.paper, PAPERS), lines: num(raw.lines, 0, MOST_LINES), align: one(raw.align, ALIGNS),
    mat: one(raw.mat, [...(Object.keys(MATS) as Mat[]), 'paper']) ?? (hex(raw.mat) as Mat | undefined),
    nodes: Object.fromEntries(nodes), edges: Object.fromEntries(edges.map((e) => [e.id, e])),
  });
  return { doc: migrate(doc), src };
}

/** What is in a file. Pictures are `data:` addresses. */
export interface Shared { id: string; name: string; doc: BoardDoc; pictures: Record<string, string> }

export function toFile({ id, name, doc, pictures }: Shared): string {
  const { media: _, ...rest } = doc;
  return JSON.stringify({ format: FORMAT, version: 1, id, name, doc: { ...rest, rev: 0 }, pictures });
}

/** Reads a file. Null when it is not a template. */
export function fromFile(text: string): Shared | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isRaw(raw) || raw.format !== FORMAT) return null;
  const all = new Map(Object.entries(isRaw(raw.pictures) ? raw.pictures : {}).filter((e): e is [string, string] => typeof e[1] === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(e[1])));
  const made = freshDoc(raw.doc, new Set(all.keys()));
  if (!made) return null;
  return {
    id: str(raw.id, 60)?.replace(/[^\w-]/g, '') || uid(),
    name: (str(raw.name, 80) ?? '').trim() || made.doc.name,
    doc: made.doc,
    pictures: Object.fromEntries([...made.src].flatMap(([old, now]) => (all.has(old) ? [[now, all.get(old)!]] : []))),
  };
}

/** A name every computer accepts for a file. */
export const fileName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 60) || 'Template'}.template.json`;

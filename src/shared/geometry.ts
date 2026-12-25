import type { Rect } from './model';

const r = Math.round;

/** Mind map branch: leaves the parent sideways and arrives at the child's facing edge. */
export function branchCurve(parent: Rect, child: Rect): number[] {
  // Above or below its parent: down from the middle instead of around the side.
  const beside = child.x >= parent.x + parent.w || child.x + child.w <= parent.x;
  if (!beside && (child.y >= parent.y + parent.h || child.y + child.h <= parent.y)) {
    const below = child.y >= parent.y + parent.h;
    const [px, py] = [parent.x + parent.w / 2, below ? parent.y + parent.h : parent.y];
    const [cx, cy] = [child.x + child.w / 2, below ? child.y : child.y + child.h];
    const half = (py + cy) / 2;
    return [px, py, px, half, cx, half, cx, cy].map(r);
  }
  const right = child.x + child.w / 2 >= parent.x + parent.w / 2;
  const x1 = right ? parent.x + parent.w : parent.x;
  const y1 = parent.y + parent.h / 2;
  const x2 = right ? child.x : child.x + child.w;
  const y2 = child.y + child.h / 2;
  const mid = (x1 + x2) / 2;
  return [x1, y1, mid, y1, mid, y2, x2, y2].map(r);
}

const GAP = 5;

/** Free connection: joins the two facing sides, leaving a little air for the arrow. */
export function linkCurve(a: Rect, b: Rect): number[] {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  const horizontal = Math.abs(dx) / (a.w + b.w) >= Math.abs(dy) / (a.h + b.h);
  if (horizontal) {
    const s = dx >= 0 ? 1 : -1;
    const x1 = a.x + a.w / 2 + (s * a.w) / 2;
    const x2 = b.x + b.w / 2 - s * (b.w / 2 + GAP);
    const y1 = a.y + a.h / 2;
    const y2 = b.y + b.h / 2;
    const pull = Math.max(24, Math.abs(x2 - x1) / 2) * s;
    return [x1, y1, x1 + pull, y1, x2 - pull, y2, x2, y2].map(r);
  }
  const s = dy >= 0 ? 1 : -1;
  const y1 = a.y + a.h / 2 + (s * a.h) / 2;
  const y2 = b.y + b.h / 2 - s * (b.h / 2 + GAP);
  const x1 = a.x + a.w / 2;
  const x2 = b.x + b.w / 2;
  const pull = Math.max(24, Math.abs(y2 - y1) / 2) * s;
  return [x1, y1, x1, y1 + pull, x2, y2 - pull, x2, y2].map(r);
}

export function curvePath(p: number[], ox = 0, oy = 0): string {
  const at = (i: number) => `${p[i] + ox},${p[i + 1] + oy}`;
  return `M${at(0)} C${at(2)} ${at(4)} ${at(6)}`;
}

export function curvePoint(p: number[], t: number): { x: number; y: number } {
  const u = 1 - t;
  const f = (i: number) => u * u * u * p[i] + 3 * u * u * t * p[i + 2] + 3 * u * t * t * p[i + 4] + t * t * t * p[i + 6];
  return { x: f(0), y: f(1) };
}

export function curveBounds(p: number[]): Rect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i <= 32; i++) {
    const q = curvePoint(p, i / 32);
    x1 = Math.min(x1, q.x); y1 = Math.min(y1, q.y);
    x2 = Math.max(x2, q.x); y2 = Math.max(y2, q.y);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let [x, y, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const q of rects) {
    if (q.x < x) x = q.x;
    if (q.y < y) y = q.y;
    if (q.x + q.w > right) right = q.x + q.w;
    if (q.y + q.h > bottom) bottom = q.y + q.h;
  }
  return { x, y, w: right - x, h: bottom - y };
}

export const contains = (q: Rect, x: number, y: number) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h;
export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Empty space between two boxes; 0 when they touch. */
export function distance(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.hypot(dx, dy);
}

/** SVG path of a pencil line stored as a start point and three points for every curve piece. */
export function penPath(p: number[], ox = 0, oy = 0): string {
  const at = (i: number) => `${round1(p[i] + ox)},${round1(p[i + 1] + oy)}`;
  let d = `M${at(0)}`;
  for (let i = 2; i + 5 < p.length; i += 6) d += ` C${at(i)} ${at(i + 2)} ${at(i + 4)}`;
  return d;
}
const round1 = (v: number) => Math.round(v * 10) / 10;

export function penBounds(p: number[]): Rect {
  const boxes: Rect[] = [];
  for (let i = 0; i + 7 < p.length; i += 6) boxes.push(curveBounds(p.slice(i, i + 8)));
  return unionRect(boxes)!;
}

/** Turns raw pointer positions into a smooth line: drops points that add nothing, then rounds the corners. */
export function smoothLine(raw: { x: number; y: number }[], tolerance: number): number[] {
  const q = simplify(raw, tolerance);
  if (q.length === 1) q.push({ x: q[0].x + 0.5, y: q[0].y + 0.5 });
  const out = [q[0].x, q[0].y];
  for (let i = 0; i < q.length - 1; i++) {
    const [a, b, c, d] = [q[i - 1] ?? q[i], q[i], q[i + 1], q[i + 2] ?? q[i + 1]];
    out.push(b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6, c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6, c.x, c.y);
  }
  return out.map(round1);
}

function simplify(p: { x: number; y: number }[], tolerance: number): { x: number; y: number }[] {
  const keep = new Set([0, p.length - 1]);
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = 0;
    let at = -1;
    const [dx, dy] = [p[b].x - p[a].x, p[b].y - p[a].y];
    const len = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const off = len ? Math.abs(dy * (p[i].x - p[a].x) - dx * (p[i].y - p[a].y)) / len : Math.hypot(p[i].x - p[a].x, p[i].y - p[a].y);
      if (off > far) [far, at] = [off, i];
    }
    if (far > tolerance) {
      keep.add(at);
      stack.push([a, at], [at, b]);
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => p[i]);
}

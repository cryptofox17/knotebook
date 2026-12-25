import type { Rect } from './model';

interface Point { x: number; y: number }
export type Guess =
  | { kind: 'rect' | 'ellipse' | 'diamond'; box: Rect }
  | { kind: 'line'; from: Point; to: Point; straight: number };

/** How far off a rough shape may be on average, compared to its size. */
const TOLERANCE = 0.055;

/** What a rough pencil line was probably meant to be, or null when it is just a drawing. */
export function recognize(raw: Point[]): Guess | null {
  if (raw.length < 2) return null;
  const p = evenly(raw, 64);
  const x = Math.min(...p.map((q) => q.x));
  const y = Math.min(...p.map((q) => q.y));
  const w = Math.max(...p.map((q) => q.x)) - x;
  const h = Math.max(...p.map((q) => q.y)) - y;
  const size = Math.hypot(w, h);
  const length = p.reduce((sum, q, i) => (i ? sum + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
  const gap = Math.hypot(p[0].x - p[63].x, p[0].y - p[63].y);
  if (size < 24) return null;

  if (gap > Math.max(0.3 * size, 0.12 * length)) return { kind: 'line', from: raw[0], to: raw.at(-1)!, straight: gap / length };
  // Too flat to be a shape, or drawn over and over: a scribble.
  if (Math.min(w, h) < 0.12 * Math.max(w, h) || length > 3 * (w + h)) return null;

  // A single wobble outwards stretches the box around the line, so slightly smaller fits are tried too.
  let best = { kind: 'rect' as 'rect' | 'ellipse' | 'diamond', error: Infinity, fit: 1 };
  for (const fit of [1, 0.96, 0.92, 0.88]) {
    const [a, b] = [(w / 2) * fit, (h / 2) * fit];
    const off = { rect: 0, ellipse: 0, diamond: 0 };
    for (const q of p) {
      const u = Math.abs(q.x - x - w / 2);
      const v = Math.abs(q.y - y - h / 2);
      off.rect += u <= a && v <= b ? Math.min(a - u, b - v) : Math.hypot(Math.max(0, u - a), Math.max(0, v - b));
      off.ellipse += Math.abs(Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
      off.diamond += (Math.abs(u / a + v / b - 1) * a * b) / Math.hypot(a, b);
    }
    for (const kind of ['rect', 'ellipse', 'diamond'] as const) if (off[kind] < best.error) best = { kind, error: off[kind], fit };
  }
  if (best.error / p.length / size >= TOLERANCE) return null;
  const inset = (1 - best.fit) / 2;
  return { kind: best.kind, box: { x: x + w * inset, y: y + h * inset, w: w * best.fit, h: h * best.fit } };
}

/** The same line as evenly spaced points, so slow and fast parts count alike. */
function evenly(p: Point[], count: number): Point[] {
  const at = [0];
  for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  const total = at.at(-1)!;
  let k = 0;
  return Array.from({ length: count }, (_, i) => {
    const d = (total * i) / (count - 1);
    while (k < p.length - 2 && at[k + 1] < d) k++;
    const span = at[k + 1] - at[k] || 1;
    const t = Math.min(1, Math.max(0, (d - at[k]) / span));
    return { x: p[k].x + (p[k + 1].x - p[k].x) * t, y: p[k].y + (p[k + 1].y - p[k].y) * t };
  });
}

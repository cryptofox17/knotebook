import { expect, test } from 'vitest';
import { recognize } from '../src/shared/recognize';

/** Repeatable wobble, so a failure can be looked at again. */
function hand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
}
type P = { x: number; y: number };
/** Draws through corners the way a person does: wobbly, corners cut a little, ends not quite meeting. */
function sketch(corners: P[], wobble: number, seed: number, gap = 0.04): P[] {
  const r = hand(seed);
  const out: P[] = [];
  const drift = { x: 0, y: 0 };
  corners.slice(1).forEach((b, i) => {
    const a = corners[i];
    for (let k = 0; k < 24; k++) {
      drift.x = drift.x * 0.8 + r() * wobble * 0.5;
      drift.y = drift.y * 0.8 + r() * wobble * 0.5;
      out.push({ x: a.x + ((b.x - a.x) * k) / 24 + drift.x, y: a.y + ((b.y - a.y) * k) / 24 + drift.y });
    }
  });
  return out.slice(0, Math.round(out.length * (1 - gap)));
}
const round = (w: number, h: number, seed: number) => sketch(Array.from({ length: 13 }, (_, i) => ({ x: Math.cos((i / 12) * Math.PI * 2 + seed) * w, y: Math.sin((i / 12) * Math.PI * 2 + seed) * h })), Math.min(w, h) * 0.06, seed);
const box = (w: number, h: number) => [[0, 0], [w, 0], [w, h], [0, h], [0, 0]].map(([x, y]) => ({ x, y }));
const diamond = (w: number, h: number) => [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2], [w / 2, 0]].map(([x, y]) => ({ x, y }));
const kindOf = (p: P[]) => recognize(p)?.kind ?? null;

test('rough boxes, circles and diamonds are told apart', () => {
  const sizes = [[120, 80], [200, 200], [320, 140], [90, 160]];
  const tally: Record<string, number> = {};
  for (let seed = 1; seed <= 50; seed++) {
    for (const [w, h] of sizes) {
      const small = Math.min(w, h);
      const got = { rect: kindOf(sketch(box(w, h), small * 0.08, seed)), ellipse: kindOf(round(w / 2, h / 2, seed)), diamond: kindOf(sketch(diamond(w, h), small * 0.06, seed)) };
      for (const [want, is] of Object.entries(got)) tally[want === is ? `${want} ok` : `${want} as ${is}`] = (tally[want === is ? `${want} ok` : `${want} as ${is}`] ?? 0) + 1;
    }
  }
  expect(tally).toEqual({ 'rect ok': 200, 'ellipse ok': 200, 'diamond ok': 200 });
});

test('direction and starting point do not matter', () => {
  const p = box(200, 100);
  expect(kindOf(sketch([...p].reverse(), 6, 3))).toBe('rect');
  expect(kindOf(sketch([p[2], p[3], p[0], p[1], p[2]], 6, 4))).toBe('rect');
});

test('lines know how straight they are', () => {
  expect(recognize(sketch([{ x: 0, y: 0 }, { x: 300, y: 40 }], 5, 1))).toMatchObject({ kind: 'line' });
  const wave = Array.from({ length: 60 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 3) * 60 }));
  const g = recognize(wave);
  expect(g?.kind === 'line' && g.straight).toBeLessThan(0.6);
});

test('drawings stay drawings', () => {
  const scribble = Array.from({ length: 300 }, (_, i) => ({ x: Math.sin(i / 4) * 80 + Math.sin(i / 31) * 20, y: Math.cos(i / 5.3) * 60 }));
  const star = Array.from({ length: 6 }, (_, i) => ({ x: Math.cos((i * 4 * Math.PI) / 5) * 100, y: Math.sin((i * 4 * Math.PI) / 5) * 100 }));
  const triangle = [{ x: 0, y: 100 }, { x: 60, y: 0 }, { x: 120, y: 100 }, { x: 0, y: 100 }];
  const letterC = Array.from({ length: 40 }, (_, i) => ({ x: Math.cos(0.9 + (i / 39) * 4.4) * 50, y: Math.sin(0.9 + (i / 39) * 4.4) * 50 }));
  for (const p of [scribble, sketch(star, 4, 1), sketch(triangle, 4, 2)]) expect(kindOf(p)).toBe(null);
  expect(['line', null]).toContain(kindOf(letterC));
  expect(kindOf([{ x: 5, y: 5 }, { x: 6, y: 6 }])).toBe(null);
});

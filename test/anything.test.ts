import { beforeEach, expect, test, vi } from 'vitest';
import * as ops from '../src/shared/doc';
import type { BoardDoc, Kind, PagePatch } from '../src/shared/model';
import { freshDoc } from '../src/shared/share';
import { TEMPLATES } from '../src/shared/templates';
import { Mirror } from '../src/plugin/mirror';
import { fakePenpot, type FakeShape } from './fakePenpot';

/**
 * Someone who does whatever comes to mind, hundreds of times over. Whatever they do, the board has to stay in one
 * piece. The same number always does the same things, so a failure can be looked at again.
 */
const KINDS: Kind[] = ['note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'text', 'section', 'color', 'sticker', 'timer', 'dice'];

function person(seed: number) {
  let s = seed * 7919 + 13;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const int = (n: number) => Math.floor(rnd() * n);
  const one = <T,>(list: readonly T[]): T => list[int(list.length)];
  let doc = seed % 3 ? ops.emptyDoc('t') : TEMPLATES[seed % TEMPLATES.length].make().doc;
  const place = () => [int(1600) - 200, int(1200) - 200] as const;
  const step = (): string => {
    const ids = Object.keys(doc.nodes);
    const id = ids.length ? one(ids) : '';
    const some = ids.filter(() => rnd() < 3 / Math.max(3, ids.length));
    const sections = ids.filter((q) => doc.nodes[q].kind === 'section');
    const [x, y] = place();
    const add = () => { const kind = one(KINDS); doc = ops.addNodeAt(doc, kind, x, y, { text: kind === 'section' ? 'S' : 'word '.repeat(int(12)), ...(kind === 'color' && { hex: '#AA3355' }), ...(kind === 'sticker' && { sticker: 'star' }) }).doc; return `add ${kind}`; };
    if (ids.length < 5) return add();
    const things: [string, () => unknown][] = [
      ['drag', () => { doc = ops.drop(doc, some.length ? some : [id], int(900) - 450, int(700) - 350, rnd() < 0.3 ? one(ids) : null); }],
      ['drag', () => { doc = ops.drop(doc, [id], int(400) - 200, int(300) - 150, null); }],
      ['line up', () => { if (sections.length) doc = ops.setFlow(doc, one(sections), one(['row', 'column', undefined] as const)); }],
      ['line up', () => { if (sections.length) doc = ops.setFlow(doc, one(sections), one(['row', 'column'] as const)); }],
      ['swap', () => { const [dx, dy] = one([[20, 0], [-20, 0], [0, 20], [0, -20]]); doc = ops.swap(doc, id, dx, dy) ?? ops.drop(doc, [id], dx, dy, null); }],
      ['group', () => { if (some.length) doc = ops.group(doc, some).doc; }],
      ['ungroup', () => { if (sections.length) doc = ops.ungroup(doc, [one(sections)]); }],
      ['hide name', () => { if (sections.length) doc = ops.update(doc, one(sections), { bare: rnd() < 0.5 || undefined }); }],
      ['write', () => { doc = ops.update(doc, id, { text: 'more words '.repeat(int(15)) }); }],
      ['resize', () => { const n = doc.nodes[id]; doc = ops.update(doc, id, { bw: 80 + int(500), bh: 40 + int(400), ...(n.kind === 'section' && { bx: n.x, by: n.y }) }); if (n.kind === 'section') doc = ops.pickUp(doc, id); }],
      ['branch', () => { if (!['section', 'sticker', 'timer', 'dice', 'color'].includes(doc.nodes[id].kind)) doc = ops.addChild(doc, id).doc; }],
      ['beside', () => { doc = ops.addBeside(doc, id).doc; }],
      ['toward', () => { const [dx, dy] = one([[1, 0], [-1, 0], [0, 1], [0, -1]]); doc = ops.addToward(doc, id, dx, dy).doc; }],
      ['remove', () => { if (ids.length > 12) doc = ops.removeNodes(doc, some.slice(0, 2)); }],
      ['copy', () => { if (ids.length < 90) doc = ops.duplicate(doc, some.length ? some : [id]).doc; }],
      ['paste', () => { if (ids.length < 90) doc = ops.paste(doc, ops.clip(doc, some.length ? some : [id]), x, y, null).doc; }],
      ['fold', () => { doc = ops.update(doc, id, { collapsed: !doc.nodes[id].collapsed || undefined }); }],
      ['connect', () => { doc = ops.connect(doc, id, one(ids)).doc; }],
      ['outdent', () => { doc = ops.outdent(doc, id); }],
      ['turn into', () => { if (!['section', 'sticker', 'timer', 'dice', 'color'].includes(doc.nodes[id].kind)) doc = ops.turnInto(doc, id, one(['note', 'card', 'topic', 'rect', 'text'] as const)); }],
      ['template', () => { if (ids.length < 40) doc = ops.insertStarter(doc, one(TEMPLATES).make(), x, y).doc; }],
    ];
    if (rnd() < 0.2) return add();
    const [name, run] = one(things);
    run();
    return name;
  };
  return { step, get doc() { return doc; } };
}

function wrong(doc: BoardDoc): string | null {
  const all = Object.values(doc.nodes);
  for (const n of all) {
    for (const k of ['x', 'y', 'w', 'h'] as const) if (!Number.isFinite(n[k])) return `${n.kind} has no ${k}`;
    if (n.w <= 0 || n.h <= 0) return `${n.kind} has no size`;
    for (const by of ['group', 'parent'] as const) {
      const seen = new Set([n.id]);
      for (let up = n[by]; up; up = doc.nodes[up]?.[by]) { if (seen.has(up)) return `${n.kind} is inside itself by ${by}`; seen.add(up); }
    }
    if (n.parent && !doc.nodes[n.parent]) return 'a branch hangs from nothing';
    const s = n.group && !n.parent && !ops.hostOfSticker(doc, n) ? doc.nodes[n.group] : undefined;
    if (s && (n.x < s.x || n.y < s.y || n.x + n.w > s.x + s.w || n.y + n.h > s.y + s.h)) return `${n.kind} sticks out of its section`;
  }
  for (const e of Object.values(doc.edges)) if (!doc.nodes[e.from] || !doc.nodes[e.to]) return 'a line goes nowhere';
  for (const s of all.filter((n) => n.flow)) {
    const [a, size] = s.flow === 'row' ? (['x', 'w'] as const) : (['y', 'h'] as const);
    const line = all.filter((n) => n.group === s.id && !n.parent && n.kind !== 'sticker').sort((p, q) => p[a] - q[a]);
    for (const [i, n] of line.slice(1).entries()) if (n[a] < line[i][a] + line[i][size] + 16) return `two in a ${s.flow} are too close`;
  }
  const again = ops.relayout(doc);
  const moved = all.find((n) => { const m = again.nodes[n.id]; return m.x !== n.x || m.y !== n.y || m.w !== n.w || m.h !== n.h; });
  if (moved) { const m = again.nodes[moved.id]; return `${moved.kind}${moved.flow ? ` (${moved.flow})` : ''} moves by itself: ${[m.x - moved.x, m.y - moved.y, m.w - moved.w, m.h - moved.h]}`; }
  return null;
}

test('whatever someone does, the board stays in one piece', () => {
  const problems: string[] = [];
  for (let seed = 1; seed <= 150; seed++) {
    const p = person(seed);
    const did: string[] = [];
    for (let i = 0; i < 120; i++) {
      did.push(p.step());
      const bad = wrong(p.doc);
      if (bad) { problems.push(`${seed}/${i} after ${did.slice(-2).join(', ')}: ${bad}`); break; }
    }
  }
  expect(problems).toEqual([]);
}, 60_000);

test('every board someone ends up with can be sent as a template and comes back the same', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const p = person(seed);
    for (let i = 0; i < 80; i++) p.step();
    const back = freshDoc(JSON.parse(JSON.stringify(p.doc)), new Set())!.doc;
    const shape = (d: BoardDoc) => Object.values(ops.migrate(d).nodes).map((n) => [n.kind, n.x, n.y, n.w, n.h, n.flow, n.bare, n.text].join(' ')).sort();
    expect(shape(back), `person ${seed}`).toEqual(shape(p.doc));
  }
}, 60_000);

let host: ReturnType<typeof fakePenpot>;
beforeEach(() => {
  vi.useFakeTimers();
  host = fakePenpot();
  host.api.flags.naturalChildOrdering = true;
  vi.stubGlobal('penpot', host.api);
});

test('the Penpot page follows everything, and never takes its own drawing for an edit', () => {
  const every = (s: FakeShape): FakeShape[] => s.children.flatMap((c) => [c, ...every(c)]);
  for (let seed = 1; seed <= 12; seed++) {
    const p = person(seed);
    for (let i = 0; i < 10; i++) p.step();
    const patches: PagePatch[] = [];
    const deleted: string[] = [];
    const board = Mirror.create('t') as unknown as FakeShape;
    const mirror = new Mirror(board as never, (_s, q) => { patches.push(...q); }, (ids) => deleted.push(...ids), (e) => { throw e; });
    for (let round = 0; round < 12; round++) {
      const done = vi.fn();
      mirror.push(JSON.stringify(p.doc), ops.toScene(p.doc), 't', 0, done);
      vi.runAllTimers();
      expect(done).toHaveBeenCalledOnce();
      mirror.pull();
      expect([patches, deleted], `person ${seed}, round ${round}`).toEqual([[], []]);
      const drawn = new Map(every(board).map((c) => [c.getSharedPluginData('thoughtboard', 'id'), c]));
      const scene = ops.toScene(p.doc).nodes;
      const [first] = scene;
      const f = first && drawn.get(first.id)!;
      for (const n of scene) {
        const s = drawn.get(n.id);
        expect(s, `${n.shape} is on the page`).toBeTruthy();
        expect([s!.x - f.x, s!.y - f.y].map(Math.round), `person ${seed}, round ${round}: ${n.shape}`).toEqual([n.x - first.x, n.y - first.y]);
      }
      for (let i = 0; i < 4; i++) p.step();
    }
    mirror.stop();
  }
}, 60_000);

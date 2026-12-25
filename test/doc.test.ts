import { expect, test } from 'vitest';
import * as ops from '../src/shared/doc';
import type { BoardDoc, BoardNode } from '../src/shared/model';
import { fromLines, linesOf, remark } from '../src/shared/format';
import { TEMPLATES } from '../src/shared/templates';
import { freshDoc } from '../src/shared/share';
import { distance, overlaps, penBounds, smoothLine } from '../src/shared/geometry';

const map = () => {
  const root = ops.addNodeAt(ops.emptyDoc('t'), 'topic', 0, 0, { text: 'Root' });
  const a = ops.addChild(root.doc, root.id, { text: 'A', side: 1 });
  const b = ops.addChild(a.doc, root.id, { text: 'B', side: 1 });
  const a1 = ops.addChild(b.doc, a.id, { text: 'A1' });
  return { doc: a1.doc, root: root.id, a: a.id, b: b.id, a1: a1.id };
};
const names = (doc: BoardDoc, id: string) => ops.childrenOf(doc, id).map((n) => n.text);

test('a mind map never overlaps itself', () => {
  let { doc, root } = map();
  for (let i = 0; i < 40; i++) {
    const ids = Object.keys(doc.nodes);
    doc = ops.addChild(doc, i % 5 ? ids[(i * 7) % ids.length] : root, { text: 'word '.repeat((i % 9) + 1) }).doc;
  }
  const all = Object.values(doc.nodes);
  for (const p of all) for (const q of all) if (p !== q) expect(overlaps(p, q)).toBe(false);
});

test('the root stays put while branches are added', () => {
  const { doc, root } = map();
  const { x, y } = doc.nodes[root];
  expect(ops.addChild(doc, root).doc.nodes[root]).toMatchObject({ x, y });
});

test('Enter puts the new branch right after the current one, on the same side', () => {
  const { doc, root, a } = map();
  const made = ops.addBeside(doc, a);
  expect(ops.childrenOf(made.doc, root).map((n) => n.id).indexOf(made.id)).toBe(1);
  expect(made.doc.nodes[made.id].side).toBe(1);
});

test('Enter on a loose note finds a free spot of the same kind', () => {
  let r = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0);
  const first = r.id;
  r = ops.addBeside(r.doc, first);
  r = ops.addBeside(r.doc, first);
  const all = Object.values(r.doc.nodes);
  expect(all).toHaveLength(3);
  for (const p of all) for (const q of all) if (p !== q) expect(distance(p, q)).toBeGreaterThan(0);
});

test('dropping a branch on another moves it there with its children', () => {
  const { doc, a, b, a1 } = map();
  const next = ops.drop(doc, [a], 10, 10, b);
  expect(next.nodes[a].parent).toBe(b);
  expect(next.nodes[a1].parent).toBe(a);
});

test('a branch cannot be dropped into itself', () => {
  const { doc, root, a, a1 } = map();
  expect(ops.adopt(doc, a, a1).nodes[a].parent).toBe(root);
});

const at = (doc: BoardDoc, id: string) => [doc.nodes[id].x, doc.nodes[id].y];

test('a branch stays exactly where it is dropped, near or far, and nothing else moves', () => {
  const { doc, root, a, b, a1 } = map();
  for (const [dx, dy] of [[0, 120], [35, -8], [900, 700], [-20, 260]]) {
    const next = ops.drop(doc, [a], dx, dy, null);
    expect(at(next, a)).toEqual([doc.nodes[a].x + dx, doc.nodes[a].y + dy]);
    expect(at(next, a1)).toEqual([doc.nodes[a1].x + dx, doc.nodes[a1].y + dy]);
    expect(at(next, b)).toEqual(at(doc, b));
    expect(at(next, root)).toEqual(at(doc, root));
    expect(next.nodes[a].parent).toBe(root);
    expect(ops.relayout(next)).toEqual(next);
  }
  expect(names(ops.drop(doc, [a], 0, 120, null), root)).toEqual(['B', 'A']);
});

test('placed branches keep their place while the mind map goes on', () => {
  const { doc, root, a, b } = map();
  const moved = ops.drop(ops.drop(doc, [a], 60, -140, null), [b], 30, 90, null);
  const made = ops.addChild(moved, root, { text: 'C', side: 1 });
  expect([at(made.doc, a), at(made.doc, b)]).toEqual([at(moved, a), at(moved, b)]);
  const c = made.doc.nodes[made.id];
  for (const n of Object.values(made.doc.nodes)) if (n.id !== c.id) expect(overlaps(n, c)).toBe(false);
  const less = ops.removeNodes(made.doc, [a]);
  expect([at(less, b), at(less, made.id)]).toEqual([at(made.doc, b), at(made.doc, made.id)]);
  // With the root everything goes along, and tidying brings back the rows.
  const along = ops.drop(moved, [root], 200, 100, null);
  expect(at(along, a)).toEqual([moved.nodes[a].x + 200, moved.nodes[a].y + 100]);
  const neat = ops.tidy(moved, a);
  expect(ops.isMoved(moved, b)).toBe(true);
  expect(ops.isMoved(neat, b)).toBe(false);
  expect(at(neat, a)).toEqual(at(doc, a));
});

test('two branches can be moved together', () => {
  const { doc, a, b } = map();
  const next = ops.drop(doc, [a, b], 80, 200, null);
  expect(at(next, a)).toEqual([doc.nodes[a].x + 80, doc.nodes[a].y + 200]);
  expect(at(next, b)).toEqual([doc.nodes[b].x + 80, doc.nodes[b].y + 200]);
});

test('a colour of your own is used exactly, stays readable and reaches the branches', () => {
  const { doc, a, a1 } = map();
  const next = ops.update(doc, a, { tint: '#123456' });
  expect(ops.lookOf(next, a)).toMatchObject({ fill: '#123456', ink: '#FFFFFF' });
  expect(ops.lookOf(next, a1).fill).not.toBe(ops.lookOf(doc, a1).fill);
  const note = ops.addNode(next, 'note', 900, 0, { tint: '#FFEEAA' });
  expect(ops.lookOf(note.doc, note.id)).toMatchObject({ fill: '#FFEEAA', stroke: null });
});

test('an outline can be switched on and off', () => {
  const box = ops.addNode(ops.emptyDoc('t'), 'rect', 0, 0);
  expect(ops.lookOf(box.doc, box.id).stroke).toBeTruthy();
  expect(ops.lookOf(ops.update(box.doc, box.id, { line: false }), box.id).stroke).toBeNull();
  const note = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0, { line: true });
  expect(ops.lookOf(note.doc, note.id).stroke).toBeTruthy();
});

test('a timer and a dice are on the board, never in the drawing', () => {
  const t = ops.addNode(ops.emptyDoc('t'), 'timer', 0, 0, { mins: 5 });
  const d = ops.addNode(t.doc, 'dice', 300, 0);
  expect(ops.toScene(d.doc).nodes).toEqual([]);
  expect(ops.connect(d.doc, t.id, d.id).doc.nodes[d.id].w).toBeGreaterThan(100);
});

test('dragging across the root switches sides', () => {
  const { doc, root, a } = map();
  const next = ops.drop(doc, [a], -300, 0, null);
  expect(next.nodes[a].side).toBe(-1);
  expect(next.nodes[a].x).toBeLessThan(next.nodes[root].x);
});

test('loose notes can be stacked without joining', () => {
  const a = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0);
  const b = ops.addNode(a.doc, 'note', 400, 0);
  expect(ops.drop(b.doc, [b.id], -390, 5, a.id).nodes[b.id].parent).toBeUndefined();
});

const sectioned = () => {
  const a = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0);
  const b = ops.addNode(a.doc, 'note', 300, 0);
  const g = ops.group(b.doc, [a.id, b.id]);
  return { doc: g.doc, s: g.id, a: a.id, b: b.id };
};

test('a section hugs its notes and follows them', () => {
  const { doc, s, a, b } = sectioned();
  for (const id of [a, b]) expect(overlaps(doc.nodes[s], doc.nodes[id])).toBe(true);
  const wider = ops.drop(doc, [b], 50, 40, null);
  expect(wider.nodes[b].group).toBe(s);
  expect(wider.nodes[s].w).toBe(doc.nodes[s].w + 50);
  const out = ops.drop(doc, [b], 900, 0, null);
  expect(out.nodes[b].group).toBeUndefined();
  expect(out.nodes[s].w).toBeLessThan(doc.nodes[s].w);
});

test('a section carries its contents, and laying it out twice changes nothing', () => {
  const { doc, s, a } = sectioned();
  const moved = ops.drop(doc, [s], 100, 50, null);
  expect(moved.nodes[a]).toMatchObject({ x: 100, y: 50, group: s });
  expect(ops.relayout(moved)).toEqual(moved);
});

test('a note dropped on a section joins it; ungrouping keeps the notes', () => {
  const { doc, s, a } = sectioned();
  const n = ops.addNode(doc, 'note', 2000, 0);
  const joined = ops.drop(n.doc, [n.id], -1850, 30, null);
  expect(joined.nodes[n.id].group).toBe(s);
  const free = ops.ungroup(joined, [s]);
  expect(free.nodes[s]).toBeUndefined();
  expect(free.nodes[a].group).toBeUndefined();
  expect(Object.keys(ops.removeNodes(joined, [s]).nodes)).toHaveLength(0);
});

test('a section dragged onto its own contents stays whole', () => {
  const { doc, s, a, b } = sectioned();
  const outer = ops.group(doc, [s]);
  expect(outer.doc.nodes[s].group).toBe(outer.id);
  const moved = ops.drop(outer.doc, [outer.id], 500, 500, null);
  expect(moved.nodes[a].group).toBe(s);
  expect(moved.nodes[b].x).toBe(800);
});

test('first version boards keep their sections and contents', () => {
  const old = { v: 1, name: 'Old', rev: 3, edges: {}, nodes: {
    s: { id: 's', kind: 'section', x: 0, y: 110, w: 1170, h: 190, text: 'Doing', bw: 1170, bh: 190 },
    n: { id: 'n', kind: 'note', x: 160, y: 125, w: 160, h: 160, text: 'x' },
  } } as unknown as BoardDoc;
  const doc = ops.migrate(old);
  expect(doc.nodes.n).toMatchObject({ group: 's', x: 160, y: 125 });
  expect(doc.nodes.s).toMatchObject({ x: 0, w: 1170 });
});

test('templates can be added to a board in use', () => {
  const { doc } = sectioned();
  for (const { make } of TEMPLATES) {
    const t = make();
    const made = ops.insertStarter(doc, t, 5000, 5000);
    expect(Object.keys(made.doc.nodes)).toHaveLength(3 + Object.keys(t.doc.nodes).length);
    expect(Object.values(made.doc.nodes).filter((n) => n.group && !made.doc.nodes[n.group])).toHaveLength(0);
  }
});

test('Shift+Tab moves a branch up a level', () => {
  const { doc, root, a, a1 } = map();
  const next = ops.outdent(doc, a1);
  expect(next.nodes[a1].parent).toBe(root);
  expect(names(next, root)).toEqual(['A', 'A1', 'B']);
  expect(ops.outdent(doc, a)).toBe(doc);
});

test('gathering loose notes makes a mind map', () => {
  const a = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0, { text: 'a' });
  const b = ops.addNode(a.doc, 'note', 500, 0, { text: 'b' });
  const g = ops.gather(b.doc, [a.id, b.id]);
  expect(names(g.doc, g.id).sort()).toEqual(['a', 'b']);
});

test('deleting removes the branch and every connection to it', () => {
  const { doc, a, a1, b } = map();
  const next = ops.removeNodes(ops.connect(doc, a1, b).doc, [a]);
  expect(next.nodes[a1]).toBeUndefined();
  expect(Object.keys(next.edges)).toHaveLength(0);
});

test('outlines survive a round trip', () => {
  const text = 'Root\n  One\n    Deep\n  Two';
  const made = ops.addOutline(ops.emptyDoc('t'), ops.parseOutline(text), null, 0, 0);
  expect(ops.toOutline(made.doc, made.ids)).toBe(text);
});

test('markdown headings and bullets become branches', () => {
  expect(ops.parseOutline('# Plan\n## Now\n- ship\n  - test\n## Later')).toEqual([
    { depth: 0, text: 'Plan' }, { depth: 1, text: 'Now' }, { depth: 2, text: 'ship' }, { depth: 3, text: 'test' }, { depth: 1, text: 'Later' },
  ]);
});

test('copy, delete, paste brings a branch back with its children', () => {
  const { doc, a } = map();
  const c = ops.clip(doc, [a]);
  const made = ops.paste(ops.removeNodes(doc, [a]), c, 1000, 0, null);
  expect(names(made.doc, made.ids[0])).toEqual(['A1']);
});

test('collapsed branches are hidden in the drawing and take no space', () => {
  const { doc, a, a1 } = map();
  const scene = ops.toScene(ops.update(doc, a, { collapsed: true }));
  expect(scene.nodes.find((n) => n.id === a1)!.hidden).toBe(true);
  expect(scene.links.find((l) => l.id === `b.${a1}`)!.hidden).toBe(true);
});

test('every template is tidy: nothing overlaps, everything stays in its section', () => {
  for (const { name, make } of TEMPLATES) {
    const { doc, focus } = make();
    expect(doc.nodes[focus!], name).toBeDefined();
    expect(ops.relayout(doc).nodes, name).toEqual(doc.nodes);
    const solid = Object.values(doc.nodes).filter((n) => n.kind !== 'section');
    for (const p of solid) {
      for (const q of solid) if (p !== q) expect(overlaps(p, q), `${name}: ${p.text || p.tip} / ${q.text || q.tip}`).toBe(false);
      const s = doc.nodes[p.group ?? ''];
      if (s) expect(p.x >= s.x && p.y >= s.y && p.x + p.w <= s.x + s.w && p.y + p.h <= s.y + s.h, `${name}: ${p.text}`).toBe(true);
    }
    const within = (n: BoardNode, s: BoardNode): boolean => !!n.group && (n.group === s.id || within(doc.nodes[n.group], s));
    const sections = Object.values(doc.nodes).filter((n) => n.kind === 'section');
    for (const p of sections) for (const q of [...sections, ...solid]) if (p !== q && !within(q, p) && !within(p, q)) expect(overlaps(p, q), `${name}: ${p.text} / ${q.text || q.tip}`).toBe(false);
  }
});

const filled = (flow?: 'row' | 'column') => {
  let doc = ops.emptyDoc('t');
  const ids = [[500, 260], [30, 40], [260, 60], [40, 250]].map(([x, y], i) => { const m = ops.addNode(doc, 'note', x, y, { text: 'dabc'[i] }); doc = m.doc; return m.id; });
  const g = ops.group(doc, ids);
  return { doc: flow ? ops.setFlow(g.doc, g.id, flow) : g.doc, id: g.id };
};
const order = (doc: ReturnType<typeof filled>['doc'], id: string, by: 'x' | 'y') => Object.values(doc.nodes).filter((n) => n.group === id).sort((p, q) => p[by] - q[by]).map((n) => n.text).join('');

test('any section can line up what is in it, in the order it was read, and let it go again', () => {
  const { doc, id } = filled();
  const row = ops.setFlow(doc, id, 'row');
  expect(order(row, id, 'x')).toBe('abcd');
  const inside = Object.values(row.nodes).filter((n) => n.group === id).sort((p, q) => p.x - q.x);
  expect(new Set(inside.map((n) => n.y)).size).toBe(1);
  inside.slice(1).forEach((n, i) => expect(n.x - inside[i].x - inside[i].w).toBe(16));
  expect(row.nodes[id]).toMatchObject({ x: doc.nodes[id].x, y: doc.nodes[id].y, w: 4 * 176 + 5 * 16, h: 176 + 32 });
  const column = ops.setFlow(row, id, 'column');
  expect(order(column, id, 'y')).toBe('abcd');
  // Laid out again nothing moves, and without a line everything stays where it is.
  expect(ops.relayout(column).nodes).toEqual(column.nodes);
  const free = ops.setFlow(column, id, undefined);
  for (const n of Object.values(column.nodes).filter((q) => q.group)) expect(free.nodes[n.id]).toMatchObject({ x: n.x, y: n.y });
  expect(freshDoc(JSON.parse(JSON.stringify(row)), new Set())!.doc.nodes).toSatisfy((q: typeof row.nodes) => Object.values(q).some((n) => n.flow === 'row'));
});

test('in a line things change places, by mouse and by keyboard, and new ones come right after', () => {
  const { doc, id } = filled('row');
  const of = (d: typeof doc, t: string) => Object.values(d.nodes).find((n) => n.text === t)!;
  expect(order(ops.drop(doc, [of(doc, 'a').id], 420, 30, null), id, 'x')).toBe('bcad');
  expect(order(ops.swap(doc, of(doc, 'b').id, 20, 0)!, id, 'x')).toBe('acbd');
  expect(order(ops.swap(doc, of(doc, 'a').id, -20, 0)!, id, 'x')).toBe('abcd');
  expect(ops.swap(doc, of(doc, 'a').id, 0, 20)).toBeNull();
  const next = ops.addBeside(doc, of(doc, 'b').id);
  expect(order(ops.update(next.doc, next.id, { text: 'N' }), id, 'x')).toBe('abNcd');
  const before = ops.addToward(doc, of(doc, 'b').id, -1, 0);
  expect(order(ops.update(before.doc, before.id, { text: 'N' }), id, 'x')).toBe('aNbcd');
  // Taken out it keeps its size, and the gap closes.
  const out = ops.drop(doc, [of(doc, 'b').id], 0, 900, null);
  expect(of(out, 'b')).toMatchObject({ group: undefined, w: 176, h: 176 });
  expect(order(out, id, 'x')).toBe('acd');
});

test('the tier list is made of ordinary sections', () => {
  const { doc } = TEMPLATES.find((t) => t.name === 'Tier list')!.make();
  const all = (d = doc) => Object.values(d.nodes);
  const rows = all().filter((n) => n.flow === 'row').sort((a, b) => a.y - b.y);
  const [s, a, b] = rows;
  const tray = rows.at(-1)!;
  const inside = (d: typeof doc, id: string) => all(d).filter((n) => n.group === id).sort((p, q) => p.x - q.x);
  expect(all().filter((n) => n.kind === 'rect').map((n) => n.text).join('')).toBe('SABCDEF');
  const [one, two] = inside(doc, tray.id);
  let d = ops.drop(doc, [one.id], s.x + 700 - one.x, s.y + 5 - one.y, null);
  expect(d.nodes[one.id]).toMatchObject({ group: s.id, x: s.x + 160, y: s.y + 16 });
  expect(d.nodes[two.id].x).toBe(one.x);
  // Between two rows means the closest one.
  d = ops.drop(d, [two.id], s.x + 900 - two.x, a.y - 4 - 64 - two.y, null);
  expect(d.nodes[two.id].group).toBe(a.id);
  d = ops.drop(d, [one.id], 0, a.y - d.nodes[one.id].y, null);
  expect(d.nodes[one.id].group).toBe(a.id);
  const made = ops.addNodeAt(d, 'note', a.x + 900, a.y + 70);
  expect(made.doc.nodes[made.id]).toMatchObject({ group: a.id, w: 128, h: 128 });
  // Something large makes its row higher, the ones under it make room, and it keeps its size when it leaves.
  const big = ops.addNodeAt(made.doc, 'note', s.x + 600, s.y + 70, { bw: 400, bh: 400 });
  expect(big.doc.nodes[big.id]).toMatchObject({ group: s.id, w: 400, h: 400 });
  expect(big.doc.nodes[a.id].y - a.y).toBe(400 - 128);
  const down = ops.drop(big.doc, [big.id], 0, b.y + 272 + 80 - s.y - 216, null);
  expect(down.nodes[big.id]).toMatchObject({ group: b.id, w: 400, h: 400 });
  expect(down.nodes[a.id].y).toBe(a.y);
  // A row moves with its letter and everything in it, and never swallows another.
  const turned = ops.drop(big.doc, [s.id], 0, 400, null);
  const letters = all(turned).filter((n) => n.kind === 'rect').sort((p, q) => p.y - q.y).map((n) => n.text).join('');
  expect(letters).toBe('ASBCDEF');
  expect(turned.nodes[big.id].group).toBe(s.id);
  for (const r of rows.slice(0, -1)) expect(turned.nodes[r.id].group).toBe(s.group);
});

test('taking sections away leaves no loose ends', () => {
  const { doc, id } = filled();
  const outer = ops.group(doc, [id]);
  const note = ops.addNode(outer.doc, 'note', 2000, 0);
  const joined = ops.connect(ops.connect(note.doc, id, note.id).doc, outer.id, note.id).doc;
  const both = ops.ungroup(joined, [id, outer.id]);
  expect(both.edges).toEqual({});
  for (const n of Object.values(both.nodes)) expect(n.group).toBeUndefined();
  // Only the inner one: what was in it is now in the outer one.
  const inner = ops.ungroup(joined, [id]);
  expect(Object.values(inner.nodes).filter((n) => n.group === outer.id)).toHaveLength(4);
  expect(Object.keys(inner.edges)).toHaveLength(1);
});

test('tier lists from before get ordinary rows', () => {
  const old = { ...ops.emptyDoc('t'), nodes: { r: { id: 'r', kind: 'section', x: 0, y: 0, w: 900, h: 156, bx: 0, by: 0, bw: 900, bh: 156, text: '', row: true } } } as unknown as Parameters<typeof ops.migrate>[0];
  expect(ops.migrate(old).nodes.r).toMatchObject({ flow: 'row', bare: true });
  expect('row' in ops.migrate(old).nodes.r).toBe(false);
});

test('nearby pencil lines join one sketch and keep their place', () => {
  const a = ops.addStroke(ops.emptyDoc('t'), { p: [100, 100, 110, 100, 120, 100, 130, 100], color: 'ink', width: 3 }, null);
  const b = ops.addStroke(a.doc, { p: [80, 150, 90, 150, 95, 150, 100, 150], color: 'blue', width: 2 }, a.id);
  const n = b.doc.nodes[a.id];
  expect(Object.keys(b.doc.nodes)).toHaveLength(1);
  expect([n.strokes![0].p[0] + n.x, n.strokes![0].p[1] + n.y]).toEqual([100, 100]);
  expect([n.strokes![1].p[0] + n.x, n.strokes![1].p[1] + n.y]).toEqual([80, 150]);
  const c = ops.removeStroke(b.doc, a.id, 1);
  expect([c.nodes[a.id].strokes![0].p[0] + c.nodes[a.id].x]).toEqual([100]);
  expect(ops.removeStroke(c, a.id, 0).nodes).toEqual({});
});

test('a smoothed line starts and ends where it was drawn', () => {
  const raw = Array.from({ length: 80 }, (_, i) => ({ x: i * 2, y: Math.sin(i / 8) * 40 }));
  const p = smoothLine(raw, 0.8);
  expect(p.length).toBeLessThan(raw.length * 2);
  expect(p.slice(0, 2)).toEqual([0, 0]);
  expect(p.at(-2)).toBe(158);
  const box = penBounds(p);
  expect(box.h).toBeGreaterThan(76);
  expect(box.h).toBeLessThan(84);
});

test('dropping a section on loose notes takes them in, and leaves others alone', () => {
  const a = ops.addNode(ops.emptyDoc('t'), 'note', 1000, 60, { text: 'in' });
  const b = ops.addNode(a.doc, 'note', 3000, 60, { text: 'out' });
  const s = ops.addNode(b.doc, 'section', 0, 0);
  expect(ops.covered(s.doc, s.id, { ...s.doc.nodes[s.id], x: 950 })).toEqual([a.id]);
  const next = ops.drop(s.doc, [s.id], 950, 0, null);
  expect(next.nodes[a.id].group).toBe(s.id);
  expect(next.nodes[a.id]).toMatchObject({ x: 1000, y: 60 });
  expect(next.nodes[b.id].group).toBeUndefined();
  expect(ops.relayout(next)).toEqual(next);
});

test('a section takes in a whole mind map and smaller sections, but never steals from another', () => {
  const m = map();
  const g = ops.group(ops.addNode(m.doc, 'note', 0, 400).doc, []);
  const note = Object.values(g.doc.nodes).find((n) => n.kind === 'note')!.id;
  const small = ops.group(ops.removeNodes(g.doc, [g.id]), [note]);
  const big = ops.addNode(small.doc, 'section', 5000, 0, { bx: 5000, by: 0, bw: 1200, bh: 1200 });
  const over = ops.drop(big.doc, [big.id], -5300, -300, null);
  expect(over.nodes[m.root].group).toBe(big.id);
  expect(over.nodes[small.id].group).toBe(big.id);
  expect(over.nodes[note].group).toBe(small.id);
  const other = ops.addNode(over, 'section', 5000, 0);
  const thief = ops.drop(other.doc, [other.id], -5000 + over.nodes[note].x - 100, over.nodes[note].y - 60, null);
  expect(thief.nodes[note].group).toBe(small.id);
});

test('placing a section over notes takes them in', () => {
  const a = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0);
  const s = ops.addNodeAt(a.doc, 'section', 88, 88);
  expect(s.doc.nodes[a.id].group).toBe(s.id);
});

const styled = (text: string, extra: object = {}) => {
  const r = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0, { text, ...extra });
  return { doc: r.doc, id: r.id, n: r.doc.nodes[r.id] };
};

test('formatting stays on its words when the text changes elsewhere', () => {
  const { n, doc, id } = styled('one two three', { marks: [{ from: 4, to: 7, b: true }] });
  expect(remark(n, 'zero one two three').marks).toEqual([{ from: 9, to: 12, b: true }]);
  expect(ops.update(doc, id, { text: 'one three' }).nodes[id].marks).toBeUndefined();
  expect(remark(n, 'one twos three').marks).toEqual([{ from: 4, to: 8, b: true }]);
});

test('whole notes toggle on and off cleanly', () => {
  const { doc, id } = styled('hello world', { marks: [{ from: 0, to: 5, i: true }] });
  const bold = ops.format(doc, id, 'b');
  expect(bold.nodes[id]).toMatchObject({ bold: true, marks: [{ from: 0, to: 5, i: true }] });
  const all = ops.format(bold, id, 'i');
  expect(all.nodes[id].marks).toEqual([{ from: 0, to: 11, i: true }]);
  expect(ops.format(all, id, 'i').nodes[id].marks).toBeUndefined();
  expect(ops.format(ops.format(doc, id, 'u'), id, 's').nodes[id].marks!.some((m) => m.u && m.s)).toBe(false);
  expect(ops.alignText(doc, id, 'center').nodes[id].align).toBe('center');
  expect(ops.alignText(ops.alignText(doc, id, 'center'), id, 'left').nodes[id].align).toBeUndefined();
});

test('an edit is read back as the smallest description of the note', () => {
  const { n } = styled('');
  const line = (text: string, align: 'left' | 'center', runs: object[] = []) => ({ text, align, runs: runs as never });
  expect(fromLines([line('all bold', 'left', [{ from: 0, to: 8, b: true }])], false, 'left', n)).toMatchObject({ bold: true, marks: undefined, align: undefined });
  expect(fromLines([line('a b', 'center', [{ from: 0, to: 1, b: true }])], true, 'left', n)).toMatchObject({ bold: false, marks: [{ from: 0, to: 1, b: true }], align: 'center' });
  const mixed = fromLines([line('top', 'center'), line('body', 'left', [{ from: 1, to: 3, i: true }])], false, 'left', n);
  expect(mixed).toMatchObject({ text: 'top\nbody', aligns: ['center', 'left'], marks: [{ from: 5, to: 7, i: true }] });
  expect(linesOf('top\nbody', mixed, 'left', false)[1].runs).toEqual([{ from: 1, to: 3, i: true }]);
});

test('lines aligned differently become separate texts, with formatting on the right letters', () => {
  const { doc, id } = styled('Title\nfirst\nsecond', { aligns: ['center', 'left', 'left'], marks: [{ from: 12, to: 18, b: true }] });
  expect(ops.toScene(doc).nodes[0].blocks).toEqual([
    { text: 'Title', align: 'center', runs: [] },
    { text: 'first\nsecond', align: 'left', runs: [{ from: 6, to: 12, b: true }] },
  ]);
  expect(doc.nodes[id].text).toBe('Title\nfirst\nsecond');
});

test('boards with names inside their sections upgrade without anything moving', () => {
  const old = { v: 2, name: 'Old', rev: 3, edges: {}, nodes: {
    fixed: { id: 'fixed', kind: 'section', x: 0, y: 0, w: 900, h: 254, text: 'Lane', bx: 0, by: 0, bw: 900, bh: 254 },
    a: { id: 'a', kind: 'note', x: 24, y: 54, w: 176, h: 176, text: 'a', group: 'fixed' },
    hug: { id: 'hug', kind: 'section', x: 1000, y: 0, w: 224, h: 254, text: 'Hug' },
    b: { id: 'b', kind: 'note', x: 1024, y: 54, w: 176, h: 176, text: 'b', group: 'hug' },
  } } as unknown as BoardDoc;
  const doc = ops.migrate(old);
  // The name now fills the space above, and the bottom edge stays where it was.
  expect(doc.nodes.fixed).toMatchObject({ x: 0, y: 30, w: 900, h: 224 });
  expect(doc.nodes.hug).toMatchObject({ x: 1000, y: 30, w: 224, h: 224 });
  expect([doc.nodes.a.y, doc.nodes.b.y]).toEqual([54, 54]);
  expect(ops.migrate(doc)).toEqual(doc);
});

test('a section makes room for the name of a section inside it', () => {
  const { doc, s } = sectioned();
  const outer = ops.group(doc, [s]);
  expect(outer.doc.nodes[s].y - outer.doc.nodes[outer.id].y).toBe(24 + 30);
});

test('the board alignment applies to notes that have none of their own', () => {
  const a = ops.addNode({ ...ops.emptyDoc('t'), align: 'center' }, 'note', 0, 0, { text: 'a' });
  expect(ops.lookOf(a.doc, a.id).align).toBe('center');
  const left = ops.alignText(a.doc, a.id, 'left');
  expect(ops.lookOf(left, a.id).align).toBe('left');
  expect(ops.lookOf(ops.addNode(a.doc, 'rect', 0, 0).doc, a.id).align).toBe('center');
});

test('growing keeps type, colour and size, joins up flows, and never lands on something', () => {
  const a = ops.addNode(ops.emptyDoc('t'), 'rect', 0, 0, { color: 'pink', bw: 200, bh: 90 });
  const b = ops.addToward(a.doc, a.id, 1, 0);
  expect(b.doc.nodes[b.id]).toMatchObject({ kind: 'rect', color: 'pink', w: 200, h: 90, x: 272, y: 0 });
  expect(Object.values(b.doc.edges)).toMatchObject([{ from: a.id, to: b.id }]);
  const c = ops.addToward(b.doc, a.id, 1, 0);
  expect(c.doc.nodes[c.id].x).toBe(544);
  const n = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0);
  const up = ops.addToward(n.doc, n.id, 0, -1);
  expect(up.doc.nodes[up.id]).toMatchObject({ x: 0, y: -200 });
  expect(Object.keys(up.doc.edges)).toHaveLength(0);
});

test('a branch can go before another, also before the first', () => {
  const { doc, root, a, b } = map();
  expect(names(ops.addChild(doc, root, { before: b, text: 'mid' }).doc, root)).toEqual(['A', 'mid', 'B']);
  expect(names(ops.addChild(doc, root, { before: a, text: 'top' }).doc, root)).toEqual(['top', 'A', 'B']);
});

test('changing type keeps the middle in place', () => {
  const a = ops.addNodeAt(ops.emptyDoc('t'), 'note', 300, 200);
  for (const kind of ['card', 'topic', 'rect', 'ellipse', 'diamond', 'text', 'note'] as const) {
    const n = ops.turnInto(a.doc, a.id, kind).nodes[a.id];
    expect([Math.abs(n.x + n.w / 2 - 300) <= 1, Math.abs(n.y + n.h / 2 - 200) <= 1, n.kind]).toEqual([true, true, kind]);
  }
});

test('swatches carry their colour, and several come as a palette', () => {
  const one = ops.addSwatches(ops.emptyDoc('t'), [{ hex: '#FF6B4A' }], 0, 0);
  expect(one.section).toBeNull();
  expect(ops.lookOf(one.doc, one.ids[0])).toMatchObject({ fill: '#FF6B4A', bottom: true });
  const typed = ops.update(one.doc, one.ids[0], { text: 'Coral\n#112233' });
  expect(typed.nodes[one.ids[0]].hex).toBe('#112233');
  expect(ops.lookOf(typed, one.ids[0]).ink).toBe('#FFFFFF');
  expect(ops.update(typed, one.ids[0], { text: 'Just a name' }).nodes[one.ids[0]].hex).toBe('#112233');
  expect(ops.setHex(typed, one.ids[0], '#ABCDEF').nodes[one.ids[0]].text).toBe('Coral\n#ABCDEF');
  const many = ops.addSwatches(ops.emptyDoc('t'), [{ name: 'Ink', hex: '#000000' }, { hex: '#FFFFFF' }], 0, 0);
  expect(many.doc.nodes[many.section!].text).toBe('Palette');
  expect(many.ids.map((id) => ops.swatchName(many.doc.nodes[id]))).toEqual(['Ink', '#FFFFFF']);
});

test('a palette is put below a picture, clear of everything', () => {
  let doc = ops.addNode(ops.emptyDoc('t'), 'image', 0, 0, { src: 'a', bw: 300, bh: 200 }).doc;
  const id = Object.keys(doc.nodes)[0];
  doc = ops.addNode(doc, 'note', 100, 260).doc;
  const at = ops.clearBelow(doc, id, 6);
  const made = ops.addSwatches(doc, Array.from({ length: 6 }, (_, i) => ({ hex: `#00000${i}` })), at.x, at.y);
  const s = made.doc.nodes[made.section!];
  for (const n of Object.values(doc.nodes)) expect(overlaps(ops.withName(s), n)).toBe(false);
});

test('pictures travel with a copy to another board, and a note goes beside one', () => {
  const media = { a: { id: 'm1', name: 'Cat', width: 10, height: 10, mtype: 'image/png' } };
  const made = ops.addNode({ ...ops.emptyDoc('t'), media }, 'image', 0, 0, { src: 'a', bw: 300, bh: 200 });
  const there = ops.paste(ops.emptyDoc('u'), ops.clip(made.doc, [made.id]), 0, 0, null);
  expect(there.doc.media).toEqual(media);
  expect(ops.toScene(there.doc).nodes[0].image?.id).toBe('m1');
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const next = ops.addToward(made.doc, made.id, x, y);
    const n = next.doc.nodes[next.id];
    expect([n.kind, distance(n, made.doc.nodes[made.id])]).toEqual(['note', 24]);
  }
});

test('a sticker holds on to what it is put on, and comes off on empty paper', () => {
  const note = ops.addNode(ops.emptyDoc('B'), 'note', 0, 0);
  const made = ops.addNodeAt(note.doc, 'sticker', 170, 10, { sticker: 'heart' });
  const at = (d: typeof made.doc) => d.nodes[made.id];
  expect(at(made.doc).on).toBe(note.id);
  // It goes along when the note is moved, and when its size changes it keeps to its corner.
  const moved = ops.drop(made.doc, [note.id], 300, 50, null);
  expect([at(moved).x - at(made.doc).x, at(moved).y - at(made.doc).y]).toEqual([300, 50]);
  const wide = ops.update(moved, note.id, { bw: 352 });
  expect(at(wide).x - at(moved).x).toBeGreaterThan(160);
  const loose = ops.drop(moved, [made.id], 900, 0, null);
  expect(at(loose).on).toBeUndefined();
  expect(ops.removeNodes(moved, [note.id]).nodes).toEqual({});
  expect(ops.removeNodes(moved, [made.id]).nodes[note.id]).toBeTruthy();
});

test('copies of a note keep their own sticker', () => {
  const note = ops.addNode(ops.emptyDoc('B'), 'note', 0, 0);
  const made = ops.addNodeAt(note.doc, 'sticker', 170, 10, { sticker: 'star' });
  const twin = ops.duplicate(made.doc, [note.id], 400, 0);
  const stickers = Object.values(twin.doc.nodes).filter((n) => n.kind === 'sticker');
  expect(stickers.map((s) => s.on).sort()).toEqual([note.id, twin.ids[0]].sort());
  const pasted = ops.paste(ops.emptyDoc('C'), ops.clip(made.doc, [note.id]), 0, 0, null);
  expect(Object.values(pasted.doc.nodes).find((n) => n.kind === 'sticker')!.on).toBe(pasted.ids[0]);
});

test('a sticker follows its idea through a mind map, and hides with it', () => {
  const root = ops.addNode(ops.emptyDoc('B'), 'topic', 0, 0, { text: 'Root' });
  const a = ops.addChild(root.doc, root.id, { text: 'First', side: 1 });
  const spot = a.doc.nodes[a.id];
  const made = ops.addNodeAt(a.doc, 'sticker', spot.x + spot.w - 4, spot.y + 4, { sticker: 'done' });
  const more = ops.addChild(made.doc, root.id, { text: 'Second', side: 1 });
  const offset = (d: typeof made.doc) => d.nodes[made.id].y - d.nodes[a.id].y;
  expect(more.doc.nodes[a.id].y).not.toBe(spot.y);
  expect(offset(more.doc)).toBeCloseTo(offset(made.doc), 0);
  expect(ops.isHidden(ops.update(more.doc, root.id, { collapsed: true }), made.id)).toBe(true);
});

test('text becomes a placeholder and back, and a card keeps its title', () => {
  const note = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0, { text: 'What did you see?' });
  const hinted = ops.toPrompt(note.doc, note.id);
  expect(hinted.nodes[note.id]).toMatchObject({ text: '', tip: 'What did you see?' });
  expect(ops.fromPrompt(hinted, note.id).nodes[note.id]).toMatchObject({ text: 'What did you see?', tip: undefined });
  const card = ops.addNode(ops.emptyDoc('t'), 'card', 0, 0, { text: 'Method\nStep by step\nand why' });
  const done = ops.toPrompt(card.doc, card.id);
  expect(done.nodes[card.id]).toMatchObject({ text: 'Method\n', tip: 'Step by step\nand why' });
  expect(done.nodes[card.id].h).toBe(card.doc.nodes[card.id].h);
  expect(ops.toPrompt(note.doc, 'nobody')).toBe(note.doc);
});

test('a size counts for the room something takes, a section name included', () => {
  for (const kind of ['note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'text'] as const) {
    const made = ops.addNode(ops.emptyDoc('t'), kind, 0, 0, { text: 'some words that go on for a while '.repeat(8) });
    expect(ops.update(made.doc, made.id, { size: 36 }).nodes[made.id].h, kind).toBeGreaterThan(made.doc.nodes[made.id].h);
  }
  const s = ops.addNode(ops.emptyDoc('t'), 'section', 0, 0, { text: 'Name' });
  expect(ops.withName(s.doc.nodes[s.id]).h - s.doc.nodes[s.id].h).toBe(30);
  expect(ops.withName({ ...s.doc.nodes[s.id], size: 36 }).h - s.doc.nodes[s.id].h).toBeGreaterThan(40);
});

test('everything empty says something, also in templates', () => {
  for (const t of TEMPLATES) for (const n of Object.values(t.make().doc.nodes)) if (ops.canPrompt(n) && !n.text.trim()) expect(ops.promptOf(n), t.name).toBeTruthy();
  expect(ops.promptOf({ ...ops.addNode(ops.emptyDoc('t'), 'note', 0, 0).doc.nodes, kind: 'note', tip: '' } as never)).toBe('Write here');
});

test('templates only use the named sizes', () => {
  for (const t of TEMPLATES) for (const n of Object.values(t.make().doc.nodes)) expect([undefined, 13, 24, 36], t.name).toContain(n.size);
});

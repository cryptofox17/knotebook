import { beforeEach, expect, test, vi } from 'vitest';
import * as ops from '../src/shared/doc';
import type { BoardDoc, PagePatch } from '../src/shared/model';
import { groundOf } from '../src/shared/style';
import { isKnotebook, Mirror, moveOldBoard } from '../src/plugin/mirror';
import { fakePenpot, type FakeShape } from './fakePenpot';

let host: ReturnType<typeof fakePenpot>;
let patches: PagePatch[];
let deleted: string[];
let seq = 0;

beforeEach(() => {
  vi.useFakeTimers();
  host = fakePenpot();
  host.api.flags.naturalChildOrdering = true;
  vi.stubGlobal('penpot', host.api);
  patches = [];
  deleted = [];
  seq = 0;
});

const watch = (board: FakeShape) =>
  new Mirror(board as never, (s, p) => { seq = s; patches.push(...p); }, (ids) => deleted.push(...ids), (e) => { throw e; });
const draw = (m: Mirror, doc: BoardDoc, ack = seq) => {
  const done = vi.fn();
  m.push(JSON.stringify(doc), ops.toScene(doc), doc.name, ack, done);
  vi.runAllTimers();
  expect(done).toHaveBeenCalledOnce();
};
const setup = () => {
  const root = ops.addNodeAt(ops.emptyDoc('Plan'), 'topic', 0, 0, { text: 'Root' });
  const a = ops.addChild(root.doc, root.id, { text: 'A', side: 1 });
  const n = ops.addNode(a.doc, 'note', 500, 300, { text: 'Loose' });
  const doc = ops.connect(n.doc, a.id, n.id).doc;
  const board = Mirror.create('Plan') as unknown as FakeShape;
  const mirror = watch(board);
  draw(mirror, doc);
  return { doc, board, mirror, root: root.id, a: a.id, n: n.id };
};
const all = (s: FakeShape): FakeShape[] => s.children.flatMap((c) => [c, ...all(c)]);
const drawn = (board: FakeShape, id: string) => all(board).find((c) => (c.getSharedPluginData('thoughtboard', 'id') || c.getPluginData('id')) === id)!;
const words = (s: FakeShape) => s.children.find((c) => c.type === 'text')!;
/** Every note is where the board says, relative to the others. */
const matches = (board: FakeShape, doc: BoardDoc) => {
  const [first, ...rest] = Object.values(doc.nodes);
  const f = drawn(board, first.id);
  for (const n of rest) {
    const s = drawn(board, n.id);
    expect([s.x - f.x, s.y - f.y, s.width, s.height]).toEqual([n.x - first.x, n.y - first.y, n.w, n.h]);
  }
};

test('draws every note and line inside the board', () => {
  const { board, doc } = setup();
  expect(board.children.filter((c) => c.type === 'board' && c.flex)).toHaveLength(3);
  expect(all(board).some((c) => c.type === 'group')).toBe(false);
  expect(board.children.filter((c) => c.type === 'path')).toHaveLength(2);
  matches(board, doc);
  for (const c of board.children) {
    expect(c.x).toBeGreaterThanOrEqual(board.x);
    expect(c.x + c.width).toBeLessThanOrEqual(board.x + board.width);
  }
});

test('its own drawing is never mistaken for a page edit', () => {
  const { mirror, doc, n } = setup();
  mirror.pull();
  draw(mirror, ops.update(doc, n, { text: 'Changed a lot '.repeat(20) }));
  mirror.pull();
  expect(patches).toEqual([]);
  expect(deleted).toEqual([]);
});

test('drawing the same thing again changes no shapes', () => {
  const { mirror, doc } = setup();
  const before = host.file.writes;
  draw(mirror, doc);
  // Only the stored document and sync state.
  expect(host.file.writes - before).toBeLessThanOrEqual(2);
});

test('growing up and left keeps everything lined up', () => {
  const { mirror, doc, board } = setup();
  const next = ops.addNode(doc, 'note', -900, -700, { text: 'Far' }).doc;
  draw(mirror, next);
  matches(board, next);
  mirror.pull();
  expect(patches).toEqual([]);
});

test('a note moved on the page is reported and not overwritten', () => {
  const { mirror, doc, board, n } = setup();
  const s = drawn(board, n);
  s.x += 70;
  s.y -= 20;
  const x = s.x;
  draw(mirror, ops.addNode(doc, 'text', 0, 400, { text: 'meanwhile' }).doc, 0);
  expect(patches).toEqual([{ id: n, dx: 70, dy: -20 }]);
  expect(drawn(board, n).x).toBe(x);
  const merged = ops.drop(doc, [n], 70, -20, null);
  draw(mirror, merged);
  matches(board, merged);
});

test('text edited on the page is reported', () => {
  const { mirror, board, n } = setup();
  words(drawn(board, n)).setChars('Edited in Penpot');
  mirror.pull();
  mirror.pull();
  expect(patches).toEqual([{ id: n, text: 'Edited in Penpot' }]);
});

test('edits made while the plugin was closed are found on reopening', () => {
  const { board, n } = setup();
  drawn(board, n).x += 40;
  words(drawn(board, n)).setChars('While closed');
  watch(board).pull();
  expect(patches).toEqual([{ id: n, dx: 40, dy: 0, text: 'While closed' }]);
});

test('moving the whole board is not an edit', () => {
  const { mirror, board, doc } = setup();
  board.x += 1000;
  mirror.pull();
  expect(patches).toEqual([]);
  draw(mirror, doc);
  matches(board, doc);
});

test('a deleted note is asked about once, then stays deleted or comes back', () => {
  const { mirror, doc, board, n } = setup();
  drawn(board, n).remove();
  mirror.pull();
  mirror.pull();
  expect(deleted).toEqual([n]);
  draw(mirror, doc);
  expect(drawn(board, n)).toBeUndefined();
  mirror.restore([n]);
  draw(mirror, doc);
  expect(drawn(board, n)).toBeDefined();
  draw(mirror, ops.removeNodes(doc, [n]));
  expect(drawn(board, n)).toBeUndefined();
  expect(deleted).toEqual([n]);
});

test('changing shape, colour and collapse updates the page', () => {
  const { mirror, doc, board, n, root, a } = setup();
  for (const kind of ['ellipse', 'diamond', 'text', 'rect', 'card'] as const) {
    draw(mirror, ops.update(doc, n, { kind }));
    const s = drawn(board, n);
    const back = s.children.find((c) => c.getSharedPluginData('thoughtboard', 'part') === 'back')?.type;
    expect([s.type, back]).toEqual({ ellipse: ['board', 'ellipse'], diamond: ['board', 'path'], text: ['text', undefined], rect: ['board', undefined], card: ['board', undefined] }[kind]);
    if (back) expect(s.children[0].type).toBe(back);
  }
  draw(mirror, ops.update(doc, root, { collapsed: true }));
  expect(drawn(board, a).hidden).toBe(true);
  draw(mirror, doc);
  expect(drawn(board, a).hidden).toBe(false);
});

test('a duplicated board is independent of the original', () => {
  const { board, doc, n } = setup();
  const copy = board.clone();
  copy.x += 3000;
  const second = watch(copy);
  second.pull();
  expect(patches).toEqual([]);
  draw(second, ops.removeNodes(doc, [n]));
  expect(drawn(copy, n)).toBeUndefined();
  expect(drawn(board, n)).toBeDefined();
});

test('a plain copy is no longer a board', () => {
  const { mirror } = setup();
  const copy = mirror.detachCopy() as unknown as FakeShape;
  expect(copy.getSharedPluginData('thoughtboard', 'doc')).toBe('');
  expect(all(copy).every((c) => !c.getSharedPluginData('thoughtboard', 'id') && !c.blocked)).toBe(true);
});

test('closing halfway through a big drawing loses nothing', () => {
  let doc = ops.emptyDoc('Big');
  for (let i = 0; i < 100; i++) doc = ops.addNode(doc, 'note', (i % 10) * 180, Math.floor(i / 10) * 180, { text: `${i}` }).doc;
  const board = Mirror.create('Big') as unknown as FakeShape;
  const first = watch(board);
  first.push(JSON.stringify(doc), ops.toScene(doc), 'Big', 0, () => {});
  first.stop();
  expect(board.children.length).toBeLessThan(100);
  const second = watch(board);
  second.pull();
  expect(deleted).toEqual([]);
  draw(second, doc);
  expect(board.children).toHaveLength(100);
  matches(board, doc);
});

test('works where Penpot ignores path data on new paths', () => {
  host.file.ignoresPathData = true;
  const { board, doc, mirror, n } = setup();
  expect(board.children.filter((c) => c.type === 'path')).toHaveLength(2);
  draw(mirror, ops.drop(doc, [n], 100, 200, null));
  expect(board.children.filter((c) => c.type === 'path')).toHaveLength(2);
  expect(host.file.current.root.children).toHaveLength(1);
});

const sectioned = () => {
  const { doc, mirror, board, n } = setup();
  const more = ops.addNode(doc, 'note', 800, 300, { text: 'Second' });
  const g = ops.group(more.doc, [n, more.id]);
  const linked = ops.connect(g.doc, n, more.id).doc;
  draw(mirror, linked);
  return { doc: linked, mirror, board, s: g.id, n, m: more.id };
};

test('notes in a section sit inside its board, with their connection', () => {
  const { board, doc, s, n, m, mirror } = sectioned();
  const section = drawn(board, s);
  for (const id of [n, m]) expect(drawn(board, id).parent).toBe(section);
  expect(section.children.filter((c) => c.type === 'path')).toHaveLength(1);
  matches(board, doc);
  mirror.pull();
  expect(patches).toEqual([]);
});

test('moving a section on the board or on the page is one move, not one per note', () => {
  const { board, doc, s, n, mirror } = sectioned();
  const moved = ops.drop(doc, [s], 140, 60, null);
  draw(mirror, moved);
  matches(board, moved);
  mirror.pull();
  expect(patches).toEqual([]);
  drawn(board, s).x += 90;
  mirror.pull();
  expect(patches).toEqual([{ id: s, dx: 90, dy: 0 }]);
  const after = ops.drop(moved, [s], 90, 0, null);
  draw(mirror, after);
  matches(board, after);
  drawn(board, n).y += 30;
  mirror.pull();
  expect(patches.at(-1)).toEqual({ id: n, dx: 0, dy: 30 });
});

test('taking a section away keeps its notes on the page', () => {
  const { board, doc, s, n, m, mirror } = sectioned();
  const shape = drawn(board, n);
  const free = ops.ungroup(doc, [s]);
  draw(mirror, free);
  expect(drawn(board, s)).toBeUndefined();
  expect(drawn(board, n)).toBe(shape);
  expect(drawn(board, m).parent).toBe(board);
  matches(board, free);
  mirror.pull();
  expect([patches, deleted]).toEqual([[], []]);
});

test('resizing a note on the page is reported', () => {
  const { mirror, board, n } = setup();
  drawn(board, n).resize(300, 220);
  mirror.pull();
  expect(patches).toEqual([{ id: n, w: 300, h: 220 }]);
});

test('sketches are drawn as lines and move as one', () => {
  const { mirror, doc, board } = setup();
  const line = { p: [100, 700, 150, 640, 200, 760, 260, 700], color: 'ink' as const, width: 3 };
  const a = ops.addStroke(doc, line, null);
  draw(mirror, a.doc);
  const s = drawn(board, a.id);
  expect(s.children.map((c) => c.type)).toEqual(['path']);
  expect(Math.abs(s.children[0].x - s.x - 6)).toBeLessThan(2);
  draw(mirror, ops.drop(a.doc, [a.id], 50, 50, null));
  matches(board, ops.drop(a.doc, [a.id], 50, 50, null));
  mirror.pull();
  expect(patches).toEqual([]);
});

test('drawings from earlier versions turn into boards without losing edits', () => {
  const { board, doc, n, mirror } = setup();
  // Rebuild one note the old way: a group with a rectangle and a text.
  const now = drawn(board, n);
  const [x, y, w, h] = [now.x, now.y, now.width, now.height];
  const rect = host.api.createRectangle(); rect.resize(w, h); rect.x = x; rect.y = y;
  const text = host.api.createText('Loose')!; text.resize(w - 40, h - 40); text.x = x + 20; text.y = y + 20;
  board.appendChild(rect); board.appendChild(text);
  const group = host.api.group([rect, text]);
  group.setSharedPluginData('thoughtboard', 'id', n);
  now.remove();
  const state = JSON.parse(board.getSharedPluginData('thoughtboard', 'sync'));
  state.nodes[n] = [group.id, state.nodes[n][1], state.nodes[n][2], state.nodes[n][3], 'old'];
  board.setSharedPluginData('thoughtboard', 'sync', JSON.stringify(state));
  text.setChars('Edited while closed');
  const next = watch(board);
  next.pull();
  expect(patches).toEqual([{ id: n, text: 'Edited while closed' }]);
  const merged = ops.update(doc, n, { text: 'Edited while closed' });
  draw(next, merged);
  expect(drawn(board, n).type).toBe('board');
  matches(board, merged);
  void mirror;
});

test('formatting and alignment reach the page, and page edits still come back', () => {
  const { mirror, doc, board, n } = setup();
  const rich = ops.update(doc, n, { text: 'Heading\nsome body', aligns: ['center', 'right'], marks: [{ from: 8, to: 12, b: true, i: true }, { from: 13, to: 17, u: true }] });
  draw(mirror, rich);
  const texts = drawn(board, n).children.filter((c) => c.type === 'text').sort((a, b) => a.getSharedPluginData('thoughtboard', 'part').localeCompare(b.getSharedPluginData('thoughtboard', 'part')));
  expect(texts.map((t) => [t.characters, t.align])).toEqual([['Heading', 'center'], ['some body', 'right']]);
  expect(texts[1].ranges).toEqual([{ from: 0, to: 4, fontWeight: '600', fontStyle: 'italic' }, { from: 5, to: 9, textDecoration: 'underline' }]);
  mirror.pull();
  expect(patches).toEqual([]);
  texts[1].setChars('some new body');
  mirror.pull();
  expect(patches).toEqual([{ id: n, text: 'Heading\nsome new body' }]);
  const merged = ops.update(rich, n, { text: 'Heading\nsome new body' });
  expect(merged.nodes[n].marks).toEqual([{ from: 8, to: 12, b: true, i: true }, { from: 17, to: 21, u: true }]);
  draw(mirror, ops.alignText(merged, n, 'center'));
  expect(drawn(board, n).children.filter((c) => c.type === 'text').map((t) => t.characters)).toEqual(['Heading\nsome new body']);
});

test('plain text with mixed alignment and back', () => {
  const { mirror, doc, board, n } = setup();
  const text = ops.update(doc, n, { kind: 'text', text: 'a\nb', aligns: ['left', 'right'] });
  draw(mirror, text);
  expect(drawn(board, n).type).toBe('board');
  draw(mirror, ops.alignText(text, n, 'right'));
  expect([drawn(board, n).type, drawn(board, n).align]).toEqual(['text', 'right']);
  mirror.pull();
  expect([patches, deleted]).toEqual([[], []]);
});

test('a section name sits above its board and moves with it', () => {
  const { board, doc, s, mirror } = sectioned();
  const named = ops.update(doc, s, { text: 'Findings' });
  draw(mirror, named);
  const name = () => drawn(board, s).children.find((c) => c.getSharedPluginData('thoughtboard', 'part') === 'text')!;
  expect([name().characters, name().x - drawn(board, s).x, name().y - drawn(board, s).y]).toEqual(['Findings', 2, -30]);
  draw(mirror, ops.drop(named, [s], 200, 100, null));
  expect(name().y - drawn(board, s).y).toBe(-30);
  expect(name().y).toBeGreaterThanOrEqual(board.y);
  name().setChars('Renamed in Penpot');
  mirror.pull();
  expect(patches).toEqual([{ id: s, text: 'Renamed in Penpot' }]);
});

test('a board opens for another person, or after installing the plugin again', () => {
  const { board, doc, n } = setup();
  host.file.installation = 'someone-else';
  expect(isKnotebook(board as never)).toBe(true);
  const theirs = watch(board);
  theirs.pull();
  expect([patches, deleted]).toEqual([[], []]);
  draw(theirs, ops.update(doc, n, { text: 'From a friend' }));
  expect(all(board).filter((c) => c.type === 'text' && c.characters === 'From a friend')).toHaveLength(1);
  expect(all(board).filter((c) => c.type === 'board' && c.flex)).toHaveLength(3);
});

/** Puts everything back the way it was stored before: private to this installation. */
const makeOld = (board: FakeShape) => {
  for (const s of [board, ...all(board)]) {
    for (const [k, v] of [...s.data]) {
      if (!k.startsWith('shared:')) continue;
      s.data.delete(k);
      if (v) s.data.set(`install-1|${k.split('|')[1]}`, v);
    }
  }
};
const problems: unknown[] = [];
const move = (board: FakeShape) => moveOldBoard(board as never, (e) => problems.push(e));

test('an old board is moved over whole, without a single visible change', () => {
  const { board, doc, n } = setup();
  makeOld(board);
  const before = all(board).map((s) => [s.type, s.x, s.y, s.width, s.height, s.characters]);
  move(board);
  vi.runAllTimers();
  expect(problems).toEqual([]);
  expect(all(board).map((s) => [s.type, s.x, s.y, s.width, s.height, s.characters])).toEqual(before);
  expect([board, ...all(board)].flatMap((s) => [...s.data]).filter(([k, v]) => !k.startsWith('shared:') && v)).toEqual([]);
  host.file.installation = 'someone-else';
  expect(isKnotebook(board as never)).toBe(true);
  expect(JSON.parse(board.getSharedPluginData('thoughtboard', 'doc'))).toEqual(JSON.parse(JSON.stringify(doc)));
  const m = watch(board);
  m.pull();
  draw(m, ops.drop(doc, [n], 40, 0, null));
  expect([patches, deleted]).toEqual([[], []]);
});

test('an old board works while it is still being moved, and picks up where it was cut off', () => {
  let doc = ops.emptyDoc('Big');
  for (let i = 0; i < 80; i++) doc = ops.addNode(doc, 'note', (i % 10) * 200, Math.floor(i / 10) * 200, { text: `${i}` }).doc;
  const board = Mirror.create('Big') as unknown as FakeShape;
  draw(watch(board), doc);
  makeOld(board);
  move(board);
  // Cut off after the first bit: the window was closed.
  vi.clearAllTimers();
  const m = watch(board);
  m.pull();
  expect([patches, deleted]).toEqual([[], []]);
  const next = ops.addNode(doc, 'note', 0, 2000, { text: 'new' }).doc;
  draw(m, next);
  matches(board, next);
  move(board);
  vi.runAllTimers();
  host.file.installation = 'someone-else';
  const again = watch(board);
  again.pull();
  draw(again, next);
  expect([patches, deleted]).toEqual([[], []]);
  expect(board.children.filter((c) => c.type === 'board')).toHaveLength(81);
});

test('an old plain copy does not turn back into a board', () => {
  const { board, mirror } = setup();
  makeOld(board);
  const copy = mirror.detachCopy() as unknown as FakeShape;
  expect(isKnotebook(copy as never)).toBe(false);
  expect(isKnotebook(board as never)).toBe(true);
});

test('swatches and pictures are drawn as native boards', () => {
  const { mirror, doc, board } = setup();
  const sw = ops.addSwatches(doc, [{ name: 'Coral', hex: '#FF6B4A' }], 900, 0);
  const pic = ops.addNode(sw.doc, 'image', 900, 300, { src: 'a', bw: 300, bh: 200 });
  draw(mirror, pic.doc);
  const s = drawn(board, sw.ids[0]);
  expect([s.fills[0], s.flex!.justifyContent, words(s).characters]).toEqual([{ fillColor: '#FF6B4A', fillOpacity: 1 }, 'end', 'Coral\n#FF6B4A']);
  expect(drawn(board, pic.id).fills).toEqual([{ fillColor: '#DDE1E6', fillOpacity: 1 }]);
  const media = { id: 'm1', name: 'Cat', width: 600, height: 400, mtype: 'image/png' };
  draw(mirror, { ...pic.doc, media: { a: media } });
  expect(drawn(board, pic.id).fills[0]).toMatchObject({ fillImage: { id: 'm1', keepAspectRatio: true } });
  expect(mirror.pictureOf('m1')?.id).toBe('m1');
  expect(mirror.pictureOf('m2')).toBeNull();
  words(s).setChars('Coral\n#123456');
  mirror.pull();
  expect(patches).toEqual([{ id: sw.ids[0], text: 'Coral\n#123456' }]);
});

test('link cards are drawn with their picture and open their page once clicked', () => {
  const { mirror, doc, board } = setup();
  const made = ops.addLinks(doc, [{ url: 'https://youtu.be/aqz-KE-bpKQ', title: 'Bunny', src: 'a' }], 900, 0);
  const media = { a: { id: 'm1', name: 'Link', width: 480, height: 360, mtype: 'image/jpeg' } };
  draw(mirror, made.doc);
  draw(mirror, { ...made.doc, media });
  const [id] = made.ids;
  const card = drawn(board, id);
  const thumb = card.children.find((c) => c.getSharedPluginData('thoughtboard', 'part') === 'thumb')!;
  expect([thumb.x - card.x, thumb.y - card.y, thumb.width, thumb.height]).toEqual([0, 0, 280, 158]);
  expect(thumb.fills[0]).toMatchObject({ fillImage: { id: 'm1' } });
  expect(mirror.pictureOf('m1')?.id).toBe('m1');
  expect(card.flex!.topPadding).toBe(158 + 12);
  expect(card.interactions).toEqual([{ trigger: 'click', action: { type: 'open-url', url: 'https://youtu.be/aqz-KE-bpKQ' } }]);
  draw(mirror, ops.update({ ...made.doc, media }, id, { url: 'https://penpot.app/', text: 'Penpot' }));
  expect(drawn(board, id).interactions.map((i) => i.action.url)).toEqual(['https://penpot.app/']);
  mirror.pull();
  expect(patches).toEqual([]);
});

const fillOf = (s: FakeShape) => s.fills[0] as { fillColor: string; fillOpacity: number };
const push = (m: Mirror, doc: BoardDoc, mat: Parameters<typeof groundOf>[0]) => { m.push(JSON.stringify(doc), ops.toScene(doc, groundOf(mat)), doc.name, seq, () => {}); vi.runAllTimers(); };

test('the page has the background of the board, and what is written on it can be read', () => {
  let doc = ops.emptyDoc('Night');
  const add = (kind: 'text' | 'section' | 'note', x: number, more: object) => { const r = ops.addNode(doc, kind, x, 0, more); doc = r.doc; return r.id; };
  const loose = add('text', 0, { text: 'Loose' });
  const own = add('text', 300, { text: 'Own', tint: '#FF8800' });
  const grey = add('section', 700, { text: 'Grey' });
  const pink = add('section', 1500, { text: 'Pink', color: 'pink' });
  const note = add('note', 2400, { text: 'Note' });
  const there = add('text', 3000, { text: 'In pink' });
  doc = { ...doc, nodes: { ...doc.nodes, [there]: { ...doc.nodes[there], group: pink } } };
  const board = Mirror.create('Night') as unknown as FakeShape;
  const m = watch(board);
  push(m, doc, 'night');
  const ink = (id: string) => { const s = drawn(board, id); return fillOf(s.type === 'text' ? s : words(s)).fillColor; };
  expect(fillOf(board).fillColor).toBe('#211E40');
  expect([ink(loose), ink(own), ink(grey), ink(pink)]).toEqual(['#FFFFFF', '#FF8800', '#FFFFFF', '#FFFFFF']);
  expect(ink(there)).toBe('#211E40');
  expect(ink(note)).toBe('#1F2328');
  expect(fillOf(drawn(board, grey))).toEqual({ fillColor: '#FFFFFF', fillOpacity: 0.12 });
  expect(fillOf(drawn(board, pink)).fillOpacity).toBe(1);

  // A light one again: everything goes along, and none of it counts as an edit.
  push(m, doc, 'butter');
  expect(fillOf(board).fillColor).toBe('#FAE7A3');
  expect([ink(loose), ink(grey), ink(there)]).toEqual(['#211E40', '#211E40', '#211E40']);
  m.pull();
  expect([patches, deleted]).toEqual([[], []]);
});

test('a background chosen in Penpot stays until the board gets another one', () => {
  const doc = ops.addNode(ops.emptyDoc('Mine'), 'note', 0, 0, { text: 'A' }).doc;
  const board = Mirror.create('Mine') as unknown as FakeShape;
  push(watch(board), doc, 'night');
  board.fills = [{ fillColor: '#123456', fillOpacity: 1 }];
  push(watch(board), doc, 'night');
  expect(fillOf(board).fillColor).toBe('#123456');
  push(watch(board), doc, 'sky');
  expect(fillOf(board).fillColor).toBe('#BED5FB');
});

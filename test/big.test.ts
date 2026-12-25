import { beforeEach, expect, test, vi } from 'vitest';
import * as ops from '../src/shared/doc';
import type { BoardDoc, ToBoard } from '../src/shared/model';
import { STICKER_NAMES } from '../src/shared/stickers';
import { big } from './big';
import { fakePenpot, type FakeShape } from './fakePenpot';

let host: ReturnType<typeof fakePenpot>;
const sent = (type: ToBoard['type']) => (host.ui.sent as ToBoard[]).filter((m) => m.type === type);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const board = () => host.file.current.root.children.find((c) => c.getSharedPluginData('thoughtboard', 'doc'))!;
const inside = (s: FakeShape): FakeShape[] => s.children.flatMap((c) => [c, ...inside(c)]);
const ids = () => inside(board()).map((s) => s.getSharedPluginData('thoughtboard', 'id')).filter(Boolean);
let seq = 0;
const start = async () => { vi.resetModules(); vi.stubGlobal('penpot', host.api); await import('../src/plugin/main'); };
const create = (doc: BoardDoc) => host.receive({ type: 'create', doc: JSON.stringify(doc), scene: ops.toScene(doc), name: doc.name });
const save = (doc: BoardDoc) => host.receive({ type: 'save', boardId: board().id, doc: JSON.stringify(doc), scene: ops.toScene(doc), name: doc.name, seq: ++seq, ack: 0 });
const zero = () => Object.assign(host.file, { writes: 0, lookups: 0, stored: 0 });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  seq = 0;
  host = fakePenpot();
  await start();
});

test('a board with many stickers and sketches is finished and saved', async () => {
  let doc = ops.emptyDoc('B');
  for (let i = 0; i < 40; i++) doc = ops.addNode(doc, 'sticker', i * 60, 0, { sticker: STICKER_NAMES[i % 8] }).doc;
  for (let i = 0; i < 20; i++) doc = ops.addStroke(doc, { p: [i * 90, 200, i * 90 + 10, 210, i * 90 + 20, 230, i * 90 + 30, 250], color: 'ink', width: 3 }, null).doc;
  create(doc);
  save(doc);
  await wait(4000);
  expect(sent('saved')).toEqual([{ type: 'saved', seq: 1 }]);
  zero();
  save(doc);
  await wait(4000);
  expect(host.file.writes).toBeLessThan(5);
});

test('the work grows with the board, not with its square, and a small change stays small', async () => {
  const doc = big(2000);
  const size = JSON.stringify(doc).length;
  create(doc);
  zero();
  save(doc);
  await wait(20000);
  expect(sent('saved')).toHaveLength(1);
  const links = ops.toScene(doc).links.length;
  expect(new Set(ids()).size).toBe(2000 + links);
  expect(host.file.lookups).toBeLessThan((2000 + links) * 20);
  expect(host.file.stored).toBeLessThan(size * 3);

  const note = Object.values(doc.nodes).find((n) => n.kind === 'note')!.id;
  host.receive({ type: 'focus', focused: true });
  zero();
  const next = ops.update(doc, note, { text: 'changed' });
  save(next);
  await wait(3000);
  expect(sent('saved')).toHaveLength(2);
  expect(host.file.lookups).toBeLessThan(6000);
  expect(host.file.writes).toBeLessThan(60);
  // Looking at the page while nothing happens.
  host.receive({ type: 'focus', focused: false });
  zero();
  await wait(500);
  expect(host.file.lookups).toBeLessThan(1500);
  expect(host.file.writes).toBe(0);
});

test('a drawing that was cut short is finished the next time, with nothing twice and nothing moved', async () => {
  const doc = big(600);
  create(doc);
  save(doc);
  await wait(12);
  const half = ids().length;
  expect(half).toBeGreaterThan(20);
  expect(half).toBeLessThan(500);
  // Closed, and opened again later.
  const id = board().id;
  vi.clearAllTimers();
  host = Object.assign(fakePenpot(host.file));
  await start();
  host.receive({ type: 'open', boardId: id });
  await wait(10);
  save(doc);
  await wait(20000);
  expect(sent('patches')).toEqual([]);
  expect(sent('deleted')).toEqual([]);
  expect(sent('saved')).toHaveLength(1);
  expect(ids()).toHaveLength(new Set(ids()).size);
  expect(new Set(ids()).size).toBe(600 + ops.toScene(doc).links.length);
});

test('changes on the page of a big board are noticed: at once when selected, and soon when not', async () => {
  const doc = big(1500);
  create(doc);
  save(doc);
  await wait(20000);
  host.receive({ type: 'focus', focused: false });
  const shape = (id: string) => inside(board()).find((s) => s.getSharedPluginData('thoughtboard', 'id') === id)!;
  const loose = Object.values(doc.nodes).filter((n) => n.kind === 'note');
  const [a, b] = [loose[loose.length - 1].id, loose[loose.length - 40].id];
  host.api.selection = [shape(a)];
  shape(a).x += 33;
  await wait(500);
  expect(sent('patches').flatMap((m) => (m.type === 'patches' ? m.patches : []))).toEqual([{ id: a, dx: 33, dy: 0 }]);
  host.ui.sent.length = 0;
  shape(b).y += 20;
  await wait(3000);
  expect(sent('patches').flatMap((m) => (m.type === 'patches' ? m.patches : []))).toEqual([{ id: b, dx: 0, dy: 20 }]);
  // A whole section takes its notes along, which is one move and not forty.
  host.ui.sent.length = 0;
  const section = Object.values(doc.nodes).find((n) => n.kind === 'section')!.id;
  shape(section).x += 50;
  await wait(3000);
  expect(sent('patches').flatMap((m) => (m.type === 'patches' ? m.patches : []))).toEqual([{ id: section, dx: 50, dy: 0 }]);
});

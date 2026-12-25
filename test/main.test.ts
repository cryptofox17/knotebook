import { beforeEach, expect, test, vi } from 'vitest';
import * as ops from '../src/shared/doc';
import type { BoardDoc, ToBoard } from '../src/shared/model';
import { fakePenpot } from './fakePenpot';

declare const process: Record<'on' | 'off', (event: 'unhandledRejection', listener: (e: unknown) => void) => void>;

let host: ReturnType<typeof fakePenpot>;
const sent = (type: ToBoard['type']) => (host.ui.sent as ToBoard[]).filter((m) => m.type === type);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let seq = 0;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  host = fakePenpot();
  vi.stubGlobal('penpot', host.api);
  seq = 0;
  await import('../src/plugin/main');
});

const create = (doc: BoardDoc) => {
  host.receive({ type: 'create', doc: JSON.stringify(doc), scene: ops.toScene(doc), name: doc.name });
  return host.file.current.root.children[0].id;
};
const save = (boardId: string, doc: BoardDoc) =>
  host.receive({ type: 'save', boardId, doc: JSON.stringify(doc), scene: ops.toScene(doc), name: doc.name, seq: ++seq, ack: 0 });
const board = () => ops.addNode(ops.emptyDoc('B'), 'note', 0, 0, { text: 'hello' }).doc;

test('"saved" waits until the server has it', async () => {
  host.file.server.delay = 3000;
  const id = create(board());
  save(id, board());
  await wait(2500);
  expect(sent('saved')).toEqual([]);
  await wait(2000);
  expect(sent('saved')).toEqual([{ type: 'saved', seq: 1 }]);
});

test('typing on does not ask the server for every letter, and the last one is confirmed', async () => {
  const asked = vi.spyOn(host.api, 'waitForSave');
  const id = create(board());
  for (let i = 0; i < 20; i++) {
    save(id, board());
    await wait(100);
  }
  await wait(3000);
  expect(asked.mock.calls.length).toBeLessThanOrEqual(4);
  expect(sent('saved').at(-1)).toEqual({ type: 'saved', seq: 20 });
});

test('a failing server is reported, and "saved" follows once it works again', async () => {
  host.file.server.fail = 'save-retrying';
  const id = create(board());
  save(id, board());
  await wait(2000);
  expect(sent('failed')).toHaveLength(1);
  expect(sent('saved')).toEqual([]);
  host.file.server.fail = null;
  await wait(8000);
  expect(sent('saved')).toEqual([{ type: 'saved', seq: 1 }]);
});

test('changes Penpot took back are drawn again', async () => {
  const first = board();
  const id = create(first);
  save(id, first);
  await wait(1500);
  const more = ops.addNode(first, 'note', 400, 0, { text: 'again' }).doc;
  host.file.server.fail = 'rolled-back';
  const shape = host.file.current.getShapeById(id)!;
  const data = new Map(shape.data);
  save(id, more);
  await wait(100);
  expect(shape.children.length).toBe(2);
  // What a rollback does: shapes and stored data go back to before.
  shape.children.pop();
  shape.data = data;
  await wait(1500);
  host.file.server.fail = null;
  await wait(8000);
  expect(host.file.current.getShapeById(id)!.children.length).toBe(2);
  expect(sent('saved').at(-1)).toEqual({ type: 'saved', seq: 2 });
});

test('older Penpot versions that cannot tell still say saved', async () => {
  delete (host.api as Partial<typeof host.api>).waitForSave;
  save(create(board()), board());
  await wait(1500);
  expect(sent('saved')).toHaveLength(1);
});

test('pictures are stored in the file and can be read back', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  host.receive({ type: 'upload', src: 'a', name: 'Cat', mime: 'image/png', bytes });
  await wait(10);
  const [up] = sent('uploaded') as Extract<ToBoard, { type: 'uploaded' }>[];
  expect(up).toMatchObject({ src: 'a', media: { name: 'Cat', mtype: 'image/png' } });
  // After opening the plugin again only the page knows it.
  const doc = { ...ops.addNode(ops.emptyDoc('B'), 'image', 0, 0, { src: 'a' }).doc, media: { a: up.media } };
  const id = create(doc);
  save(id, doc);
  await wait(1500);
  vi.resetModules();
  host = fakePenpot(host.file);
  vi.stubGlobal('penpot', host.api);
  await import('../src/plugin/main');
  host.receive({ type: 'open', boardId: id });
  await wait(10);
  host.receive({ type: 'pixels', src: 'a', media: up.media });
  await wait(10);
  expect(sent('pixels')).toEqual([{ type: 'pixels', src: 'a', mime: 'image/png', bytes }]);
  host.file.server.fail = 'too-big';
  host.receive({ type: 'upload', src: 'b', name: 'Dog', mime: 'image/png', bytes });
  await wait(10);
  expect(sent('uploadFailed')).toHaveLength(1);
});

test('colours go to the library once, and are updated when sent again', async () => {
  host.receive({ type: 'library', to: 'library', group: 'Brand / 2026', colors: [{ name: 'Coral', hex: '#FF6B4A' }, { name: '#112233', hex: '#112233' }] });
  await wait(10);
  expect(host.file.colors).toEqual([{ name: 'Coral', path: 'Brand-2026', color: '#ff6b4a', opacity: 1 }, { name: '#112233', path: 'Brand-2026', color: '#112233', opacity: 1 }]);
  host.receive({ type: 'library', to: 'library', group: 'Brand / 2026', colors: [{ name: 'Coral', hex: '#FF0000' }] });
  await wait(10);
  expect(host.file.colors).toHaveLength(2);
  expect(host.file.colors[0].color).toBe('#ff0000');
});

test('colours go to a token set of their own, and sending again updates them', async () => {
  const send = async (colors: { name: string; hex: string }[]) => {
    host.receive({ type: 'library', to: 'tokens', group: 'Coral shades', colors });
    await wait(10);
  };
  await send([{ name: 'Coral 50', hex: '#FFF0ED' }, { name: 'Coral 500', hex: '#FF6B4A' }, { name: '#1F63B0', hex: '#1F63B0' }]);
  const [set] = host.file.sets;
  expect([set.name, set.active]).toEqual(['Coral shades', true]);
  expect(set.tokens).toEqual([
    { type: 'color', name: 'coral.50', value: '#fff0ed' }, { type: 'color', name: 'coral.500', value: '#ff6b4a' }, { type: 'color', name: 'blue', value: '#1f63b0' },
  ]);
  await send([{ name: 'Coral 500', hex: '#EE0000' }, { name: 'Coral', hex: '#FF6B4A' }]);
  expect(host.file.sets).toHaveLength(1);
  expect(set.tokens.map((t) => `${t.name} ${t.value}`)).toEqual(['coral.50 #fff0ed', 'coral.500 #ee0000', 'blue #1f63b0', 'coral.base #ff6b4a']);
  expect(host.file.colors).toEqual([]);
  host.file.foreignTokens = true;
  await send([{ name: 'x', hex: '#000000' }]);
  expect((sent('notice').at(-1) as { message: string }).message).toContain('another library');
  expect(set.tokens).toHaveLength(4);
});

test('switching boards right after a change does not break the check for the next one', async () => {
  const loose: unknown[] = [];
  const catcher = (e: unknown) => loose.push(e);
  process.on('unhandledRejection', catcher);
  const first = create(board());
  save(first, board());
  await wait(200);
  host.receive({ type: 'create', doc: JSON.stringify(board()), scene: ops.toScene(board()), name: 'Second' });
  await wait(3000);
  const second = host.file.current.root.children[1].id;
  save(second, board());
  await wait(3000);
  process.off('unhandledRejection', catcher);
  expect(loose).toEqual([]);
  expect(sent('saved').at(-1)).toEqual({ type: 'saved', seq: 2 });
});

const drawnOn = (page: number) => host.file.pages[page].root.children;
const make = async (name: string, page = 0) => {
  host.file.current = host.file.pages[page];
  const doc = { ...ops.addNode(ops.emptyDoc(name), 'note', 0, 0, { text: `in ${name}` }).doc, name };
  host.receive({ type: 'create', doc: JSON.stringify(doc), scene: ops.toScene(doc), name });
  const id = drawnOn(page).at(-1)!.id;
  save(id, doc);
  await wait(1500);
  return id;
};
type Removed = Extract<ToBoard, { type: 'removed' }>;
const back = (r: Removed, open: string | null = null) =>
  host.receive({ type: 'putBack', open, boards: r.boards.map((b) => ({ ...b, scene: ops.toScene(JSON.parse(b.doc) as BoardDoc) })) });

test('several boards on different pages are deleted at once, and the rest is left alone', async () => {
  const [a, b, c] = [await make('A'), await make('B'), await make('C', 1)];
  host.file.current = host.file.pages[0];
  host.receive({ type: 'removeBoards', ids: [a, c, 'unknown'] });
  await wait(100);
  expect(drawnOn(0).map((s) => s.id)).toEqual([b]);
  expect(drawnOn(1)).toEqual([]);
  // Back on the page it started from.
  expect(host.file.current.id).toBe('page-1');
  expect((sent('removed') as Removed[])[0].boards.map((x) => x.name)).toEqual(['A', 'C']);
  expect(sent('boards').at(-1)).toMatchObject({ boards: [{ id: b, name: 'B', count: 1, words: ['in B'] }] });
});

test('deleted boards come back where they were, drawn, and the open one opens again', async () => {
  const [a, c] = [await make('A'), await make('C', 1)];
  const [before] = drawnOn(1);
  before.x = 5000;
  host.receive({ type: 'removeBoards', ids: [a, c] });
  await wait(100);
  const [gone] = sent('removed') as Removed[];
  back(gone, c);
  await wait(1000);
  expect([drawnOn(0).length, drawnOn(1).length]).toEqual([1, 1]);
  const [again] = drawnOn(1);
  expect([again.name, again.x, again.children.length]).toEqual(['C', 5000, 1]);
  expect(again.children[0].children[0].characters).toBe('in C');
  expect(sent('broughtBack')).toEqual([{ type: 'broughtBack', ids: gone.boards.map((b) => b.id) }]);
  expect(sent('loaded').at(-1)).toMatchObject({ boardId: again.id });
});

test('something drawn on a board in Penpot stays on the page when the board goes', async () => {
  const id = await make('A');
  const mine = host.api.createRectangle();
  drawnOn(0)[0].appendChild(mine);
  host.receive({ type: 'removeBoards', ids: [id] });
  await wait(100);
  expect(drawnOn(0)).toEqual([mine]);
  expect((sent('removed') as Removed[])[0].kept).toBe(1);
});

test('a read-only file deletes nothing and says so', async () => {
  const id = await make('A');
  host.file.readOnly = true;
  host.receive({ type: 'removeBoards', ids: [id] });
  await wait(100);
  expect(drawnOn(0)).toHaveLength(1);
  expect(sent('removed')).toEqual([{ type: 'removed', boards: [], kept: 0 }]);
  expect(sent('notice')).toHaveLength(1);
  host.file.readOnly = false;
  // The board is still open and still saves.
  save(id, board());
  await wait(1500);
  expect(sent('saved').at(-1)).toEqual({ type: 'saved', seq });
});

test('a late save does not bring a deleted board back', async () => {
  const id = await make('A');
  host.receive({ type: 'removeBoards', ids: [id] });
  save(id, board());
  await wait(8000);
  expect(drawnOn(0)).toEqual([]);
  expect(sent('failed')).toEqual([]);
});

test('a board that is not open can be renamed, also on another page', async () => {
  const a = await make('A', 1);
  await make('B');
  host.receive({ type: 'rename', boardId: a, name: 'Better' });
  await wait(100);
  expect(drawnOn(1)[0].name).toBe('Better');
  expect(host.file.current.id).toBe('page-1');
  host.receive({ type: 'open', boardId: a });
  await wait(100);
  expect(JSON.parse((sent('loaded').at(-1) as { doc: string }).doc).name).toBe('Better');
});

test('a board someone else changed is never overwritten', async () => {
  const id = create(board());
  save(id, board());
  await wait(3000);
  const shape = host.file.current.root.children[0];
  const theirs = JSON.stringify({ ...board(), name: 'Theirs', rev: 9 });
  shape.setSharedPluginData('thoughtboard', 'doc', theirs);
  // Told without having to do anything.
  await wait(2500);
  expect(sent('paused')).toEqual([{ type: 'paused', reason: 'changed' }]);
  save(id, ops.addNode(board(), 'note', 300, 0, { text: 'mine' }).doc);
  await wait(3000);
  expect(shape.getSharedPluginData('thoughtboard', 'doc')).toBe(theirs);
  // Opening it again takes theirs, and from then on saving works.
  host.receive({ type: 'open', boardId: id });
  await wait(100);
  expect((sent('loaded').at(-1) as { doc: string }).doc).toBe(theirs);
  save(id, board());
  await wait(3000);
  expect(shape.getSharedPluginData('thoughtboard', 'doc')).not.toBe(theirs);
});

test('an undo in Penpot is not somebody else', async () => {
  const id = create(board());
  save(id, board());
  await wait(3000);
  const shape = host.file.current.root.children[0];
  const before = shape.getSharedPluginData('thoughtboard', 'doc');
  save(id, ops.addNode(board(), 'note', 300, 0, { text: 'more' }).doc);
  await wait(3000);
  shape.setSharedPluginData('thoughtboard', 'doc', before);
  await wait(3000);
  expect(sent('paused')).toEqual([]);
});

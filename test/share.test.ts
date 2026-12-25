import { expect, test } from 'vitest';
import * as ops from '../src/shared/doc';
import type { BoardDoc } from '../src/shared/model';
import { fileName, fromFile, freshDoc, toFile } from '../src/shared/share';
import { TEMPLATES } from '../src/shared/templates';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const file = (doc: unknown, pictures: object = {}) => JSON.stringify({ format: 'board-template', version: 1, id: 'abc', name: 'T', doc, pictures });
const node = (n: object) => ({ kind: 'note', x: 0, y: 0, w: 160, h: 160, text: '', ...n });
const shape = (d: BoardDoc) => Object.values(d.nodes).map(({ id: _, parent, group, on, src, ...n }) => ({ ...n, parent: parent && d.nodes[parent].text, group: group && d.nodes[group].text, on: on && d.nodes[on].text, src: !!src }));

test('every template survives being sent as a file', () => {
  for (const t of TEMPLATES) {
    const doc = ops.migrate(t.make().doc);
    const back = fromFile(toFile({ id: 'x', name: t.name, doc, pictures: {} }))!;
    expect(shape(back.doc), t.name).toEqual(shape(doc));
    expect(Object.values(back.doc.edges).map((e) => e.label)).toEqual(Object.values(doc.edges).map((e) => e.label));
    expect(back.name).toBe(t.name);
  }
});

test('settings and pictures go along, under new names', () => {
  const made = ops.addNodeAt({ ...ops.emptyDoc('P'), font: 'Onest', mat: 'grape', paper: 'dots', hand: true }, 'image', 0, 0, { src: 'one', bw: 200, bh: 100 });
  const back = fromFile(toFile({ id: 'x', name: 'P', doc: made.doc, pictures: { one: PNG } }))!;
  expect(back.doc).toMatchObject({ font: 'Onest', mat: 'grape', paper: 'dots', hand: true });
  const [n] = Object.values(back.doc.nodes);
  expect(n.src).not.toBe('one');
  expect(back.pictures[n.src!]).toBe(PNG);
});

test('two copies of one template share nothing', () => {
  const doc = TEMPLATES[1].make().doc;
  const [a, b] = [freshDoc(doc, new Set())!.doc, freshDoc(doc, new Set())!.doc];
  expect(Object.keys(a.nodes).filter((id) => b.nodes[id])).toEqual([]);
});

test('what is not a template is turned down', () => {
  for (const text of ['', 'hello', '[]', 'null', '{}', '{"format":"board-template"}', file({ v: 3, nodes: {}, edges: {} }), file({ v: 9, nodes: { a: node({}) } }), file({ v: 3, nodes: { a: node({ kind: 'script' }) } })]) expect(fromFile(text), text).toBeNull();
});

test('a harmful file is made harmless', () => {
  const read = fromFile(file({
    v: 3, name: 'x', font: 'url(evil)', mat: 'evil', edges: { e: { from: 'a', to: 'nobody' }, f: { from: 'a', to: 'b', label: 7 } },
    nodes: {
      a: node({ text: 'a', tint: 'red;background:url(//evil)', url: 'javascript:alert(1)', bw: 1e99, extra: 'x' }),
      b: node({ kind: 'topic', text: 'b', parent: 'c' }), c: node({ kind: 'topic', text: 'c', parent: 'b' }),
      s: node({ kind: 'section', text: 's', group: 's' }), t: node({ text: 't', group: 'a' }),
      w: node({ kind: 'web', url: 'javascript:alert(1)' }), i: node({ kind: 'image', src: 'p' }), n: node({ x: 'far' }),
      ['__proto__x']: node({ text: 'p' }),
    },
  }, { p: 'https://tracker.example/pixel.png' }))!;
  const by = Object.fromEntries(Object.values(read.doc.nodes).map((n) => [n.text, n]));
  expect(Object.keys(by).sort()).toEqual(['a', 'b', 'c', 'p', 's', 't']);
  expect(by.a.tint ?? by.a.url).toBeUndefined();
  expect(by.a.bw).toBeLessThanOrEqual(20000);
  expect(by.a).not.toHaveProperty('extra');
  expect(by.b.parent && by.c.parent).toBeFalsy();
  expect(by.s.group ?? by.t.group).toBeUndefined();
  expect(read.doc.font ?? read.doc.mat).toBeUndefined();
  expect(Object.values(read.doc.edges)).toHaveLength(1);
  expect(read.pictures).toEqual({});
});

test('file names', () => {
  expect(fileName('Week 1: who/what?')).toBe('Week 1 who what.template.json');
  expect(fileName('../..')).toMatch(/^[^/.]/);
  expect(fileName('  ')).toBe('Template.template.json');
});

test('how strong the lines are comes along, within reason', () => {
  const board = ops.addNode(ops.emptyDoc('t'), 'note', 0, 0).doc;
  expect(freshDoc({ ...board, lines: 30 }, new Set())!.doc.lines).toBe(30);
  expect(freshDoc({ ...board, lines: 900 }, new Set())!.doc.lines).toBe(50);
  expect(freshDoc({ ...board, lines: 'red' }, new Set())!.doc).not.toHaveProperty('lines');
});

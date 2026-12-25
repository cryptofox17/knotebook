import { expect, test } from 'vitest';
import * as ops from '../src/shared/doc';
import { find } from '../src/shared/find';
import { guessTitle, parseLinks, youtube, youtubePlayer } from '../src/shared/links';

test('addresses are told apart from text', () => {
  expect(parseLinks('https://penpot.app')).toEqual(['https://penpot.app/']);
  expect(parseLinks('www.example.com/a b')).toBeNull();
  expect(parseLinks(' https://a.com/x \n<https://b.com/y>\nhttps://a.com/x ')).toEqual(['https://a.com/x', 'https://b.com/y']);
  for (const t of ['see https://a.com', 'penpot.app', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pw@a.com', 'http://localhost', '', 'data:text/html,hi']) expect(parseLinks(t), t).toBeNull();
});

test('every kind of YouTube address is understood, and nothing else', () => {
  const id = 'aqz-KE-bpKQ';
  for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `https://m.youtube.com/watch?v=${id}&list=x`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`]) expect(youtube(u)?.id, u).toBe(id);
  expect(youtube(`https://youtu.be/${id}?t=1m30s`)?.start).toBe(90);
  expect(youtube(`https://www.youtube.com/watch?v=${id}&t=75`)?.start).toBe(75);
  expect(youtubePlayer({ id, start: 75 })).toContain('start=75');
  for (const u of ['https://www.youtube.com/@penpot', 'https://notyoutube.com/watch?v=aqz-KE-bpKQ', 'https://www.youtube.com/watch?v="><script>', 'nonsense', undefined]) expect(youtube(u)).toBeNull();
});

test('a name is made from the address when a site will not give one', () => {
  expect(guessTitle('https://pketh.org/designing-for-thinking.html')).toBe('Designing for thinking');
  expect(guessTitle('https://www.nytimes.com/2025/03/01/technology/why-maps-matter.html')).toBe('Why maps matter');
  expect(guessTitle('https://example.com/p/8f3a9c2d1e')).toBe('Example');
  expect(guessTitle('https://github.com/')).toBe('Github');
  expect(guessTitle('https://a.com/%E0%A4%A')).toBeTruthy();
});

test('link cards show the site, and a title edited in Penpot leaves it out', () => {
  const made = ops.addLinks(ops.emptyDoc('t'), [{ url: 'https://www.penpot.app/x', title: 'Penpot' }, { url: 'https://youtu.be/aqz-KE-bpKQ', title: 'Bunny', src: 'a' }], 0, 0);
  const [plain, video] = made.ids.map((id) => made.doc.nodes[id]);
  expect(video.h - plain.h).toBe(158);
  const scene = ops.toScene(made.doc).nodes;
  expect(scene[0]).toMatchObject({ text: 'Penpot\npenpot.app', thumb: 0, url: 'https://www.penpot.app/x' });
  expect(scene[0].blocks[0].runs).toEqual([{ from: 0, to: 6, b: true }]);
  expect(scene[1].thumb).toBe(158);
  expect(ops.titleFrom(plain, 'Penpot rocks\npenpot.app')).toBe('Penpot rocks');
  expect(ops.titleFrom(plain, 'Only this')).toBe('Only this');
});

test('finding looks at words, names, links, colours and connections', () => {
  let doc = ops.emptyDoc('t');
  const put = (kind: 'note' | 'card', x: number, y: number, text: string) => { const r = ops.addNode(doc, kind, x, y, { text }); doc = r.doc; return r.id; };
  const b = put('note', 400, 0, 'Second idea about pricing');
  const a = put('note', 0, 20, 'Pricing: first idea');
  const c = put('card', 0, 600, 'Café visit');
  const sw = ops.addSwatches(doc, [{ hex: '#1F63B0' }], 800, 0);
  const web = ops.addLinks(sw.doc, [{ url: 'https://penpot.app', title: 'Design tool' }], 800, 600);
  const linked = ops.connect(web.doc, c, a);
  doc = ops.setLabel(linked.doc, linked.id!, 'leads to');
  expect(find(doc, 'pricing')).toEqual([a, b]);
  expect(find(doc, 'IDEA first')).toEqual([a]);
  expect(find(doc, 'cafe')).toEqual([c]);
  expect(find(doc, 'blue')).toEqual(sw.ids);
  expect(find(doc, '1f63')).toEqual(sw.ids);
  expect(find(doc, 'penpot.app')).toEqual(web.ids);
  expect(find(doc, 'leads')).toEqual([c]);
  expect(find(doc, '  ')).toEqual([]);
  expect(find(doc, 'nowhere')).toEqual([]);
});

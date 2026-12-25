import { nameOf } from './color';
import type { BoardDoc, BoardNode } from './model';

const plain = (t: string) => t.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Where the words of a search stand in a text, as from and to. Accents and capitals do not matter, as in the search. */
export function places(text: string, query: string): [number, number][] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  // Folding can change the length, so every folded letter remembers where it came from.
  let folded = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) for (const c of plain(text[i])) { folded += c; from.push(i); }
  const all: [number, number][] = [];
  for (const w of words) {
    for (let at = folded.indexOf(w); at >= 0; at = folded.indexOf(w, at + w.length)) all.push([from[at], from[at + w.length - 1] + 1]);
  }
  const out: [number, number][] = [];
  for (const [a, b] of all.sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Everything about a node someone might remember it by. A blue swatch is found by "blue". */
function textOf(doc: BoardDoc, n: BoardNode): string {
  return plain([n.text, n.url, n.hex && nameOf(n.hex), n.src && doc.media?.[n.src]?.name].filter(Boolean).join(' '));
}

/** What matches all the words, in reading order. Words on a connection find the thing it starts from. */
export function find(doc: BoardDoc, query: string): string[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hit = (t: string) => words.every((w) => t.includes(w));
  const ids = new Set(Object.values(doc.nodes).filter((n) => hit(textOf(doc, n))).map((n) => n.id));
  for (const e of Object.values(doc.edges)) if (e.label && doc.nodes[e.from] && hit(plain(e.label))) ids.add(e.from);
  // Rows of about one note high, each from left to right.
  const row = (n: BoardNode) => Math.round(n.y / 180);
  return [...ids].map((id) => doc.nodes[id]).sort((a, b) => row(a) - row(b) || a.x - b.x).map((n) => n.id);
}

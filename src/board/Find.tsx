import { useEffect, useLayoutEffect, useRef } from 'react';
import * as ops from '../shared/doc';
import { find, places } from '../shared/find';
import { show } from './camera';
import { I } from './items';
import { park } from './landing';
import { commit, get, select, set, useBoard } from './store';

export function openFind() {
  // Already open: start over with a new word. Selecting later than now would swallow a letter typed in between.
  if (get().find) return document.querySelector<HTMLInputElement>('.find input')?.select();
  set({ find: { query: '', hits: [], at: 0 }, pill: false, menu: null, help: false });
}
export const closeFind = () => set({ find: null });

/** Goes to one of the results. A branch that is folded away opens up. */
function go(hits: string[], at: number) {
  const id = hits[at];
  if (!id) return;
  const { doc } = get();
  const folded = ops.ancestors(doc, id).filter((a) => a.collapsed);
  if (folded.length) commit(folded.reduce((d, a) => ops.update(d, a.id, { collapsed: false }), doc));
  select([id]);
  set({ pill: false });
  park();
  show([id]);
}

function search(query: string) {
  const hits = find(get().doc, query);
  set({ find: { query, hits, at: 0 } });
  go(hits, 0);
}

function step(by: 1 | -1) {
  const s = get().find;
  if (!s?.hits.length) return;
  // Something may have been changed or deleted since.
  const hits = find(get().doc, s.query);
  const at = (s.at + by + hits.length) % (hits.length || 1);
  set({ find: { ...s, hits, at } });
  go(hits, at);
}

/** The same words over several pieces of formatted text, as ranges the browser can paint. */
function rangesIn(el: Element, query: string): Range[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const pieces: { node: Node; from: number }[] = [];
  let text = '';
  while (walker.nextNode()) {
    // Lines are separate elements. Without a gap the end of one and the start of the next would make a word.
    if (pieces.length && walker.currentNode.parentElement?.closest('div') !== pieces.at(-1)!.node.parentElement?.closest('div')) text += '\n';
    pieces.push({ node: walker.currentNode, from: text.length });
    text += walker.currentNode.nodeValue ?? '';
  }
  const spot = (at: number) => { const p = pieces.findLast((q) => q.from <= at)!; return [p.node, Math.min(at - p.from, p.node.nodeValue!.length)] as const; };
  return places(text, query).map(([a, b]) => {
    const range = new Range();
    range.setStart(...spot(a));
    const [node, at] = spot(b - 1);
    range.setEnd(node, at + 1);
    return range;
  });
}

/** Paints the words that were searched for. The browser does it over the text, so the notes themselves stay as they are. */
function paint(query: string, hits: string[], now: string | undefined) {
  if (!('highlights' in CSS)) return;
  const groups = { found: [] as Range[], 'found-now': [] as Range[] };
  if (query.trim()) {
    for (const id of hits) {
      for (const el of document.querySelectorAll(`[data-node="${CSS.escape(id)}"] :is(.words:not([contenteditable]), .site)`)) {
        if (!el.querySelector('.tip')) groups[id === now ? 'found-now' : 'found'].push(...rangesIn(el, query));
      }
    }
  }
  for (const el of document.querySelectorAll('.link-label:not(.editing)')) {
    const ranges = query.trim() ? rangesIn(el, query) : [];
    el.toggleAttribute('data-hit', ranges.length > 0);
    groups.found.push(...ranges);
  }
  for (const [name, ranges] of Object.entries(groups)) CSS.highlights.set(name, new Highlight(...ranges));
}

export function Find() {
  const open = useBoard((s) => s.find);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (open) input.current?.focus({ preventScroll: true }); }, [!!open]);
  const doc = useBoard((s) => s.doc);
  const inSight = useBoard((s) => s.inSight);
  useEffect(() => {
    if (!open) return;
    paint(open.query, open.hits, open.hits[open.at]);
    return () => paint('', [], undefined);
  }, [open, doc, inSight]);
  if (!open) return null;
  const { query, hits, at } = open;
  return (
    <div className="panel find" role="search">
      <I><circle cx="9" cy="9" r="5" /><path d="M13 13l3.500 3.500" /></I>
      <input
        ref={input}
        value={query}
        placeholder="Find on this board"
        aria-label="Find on this board"
        spellCheck={false}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
          else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            step(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1);
          } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); e.currentTarget.select(); }
          else return;
          e.stopPropagation();
        }}
      />
      <span role="status">{!query.trim() ? '' : hits.length ? `${at + 1} of ${hits.length}` : 'Nothing found'}</span>
      <button onClick={() => step(-1)} disabled={hits.length < 2} title="Previous (Shift+Enter)" aria-label="Previous"><I><path d="M6 12l4-4 4 4" /></I></button>
      <button onClick={() => step(1)} disabled={hits.length < 2} title="Next (Enter)" aria-label="Next"><I><path d="M6 8l4 4 4-4" /></I></button>
      <button onClick={closeFind} title="Close (Esc)" aria-label="Close"><I><path d="M6 6l8 8M14 6l-8 8" /></I></button>
    </div>
  );
}

import * as ops from '../src/shared/doc';
import type { BoardDoc, BoardNode } from '../src/shared/model';
/** A board like someone's year of research: sections full of notes, mind maps, stickers, connections. */
export function big(n: number): BoardDoc {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const words = 'users said that the first page feels slow and they could not find where to start when they came back later in the week'.split(' ');
  const say = (k: number) => Array.from({ length: k }, () => words[Math.floor(rnd() * words.length)]).join(' ');
  const nodes: Record<string, BoardNode> = {}; const edges: BoardDoc['edges'] = {}; const colors = ['yellow','coral','pink','violet','blue','grey'] as const;
  let i = 0; const put = (x: Partial<BoardNode>) => { const id = `n${i++}`; nodes[id] = { id, kind: 'note', x: 0, y: 0, w: 160, h: 160, text: '', ...x } as BoardNode; return id; };
  let block = 0; const side = Math.ceil(Math.sqrt(n / 40));
  while (i < n) {
    const [bx, by] = [(block % side) * 1500, Math.floor(block / side) * 1400]; block++;
    if (block % 3 === 0) { // a mind map of 40
      const root = put({ kind: 'topic', x: bx + 600, y: by + 500, text: say(3) }); const tops: string[] = [];
      for (let k = 0; k < 6 && i < n; k++) { const t = put({ kind: 'topic', parent: root, order: k, side: k % 2 ? 1 : -1, text: say(3), color: colors[k] }); tops.push(t); }
      for (let k = 0; k < 33 && i < n; k++) put({ kind: 'topic', parent: tops[k % tops.length], order: k, text: say(4) });
    } else {
      const s = put({ kind: 'section', x: bx, y: by, w: 1200, h: 1200, text: say(2) }); let prev = '';
      for (let k = 0; k < 36 && i < n; k++) { const id = put({ kind: k % 5 === 4 ? 'card' : 'note', x: bx + 30 + (k % 6) * 190, y: by + 30 + Math.floor(k / 6) * 190, text: say(6 + Math.floor(rnd() * 14)), color: colors[k % 6], group: s }); if (prev && k % 4 === 0) edges[`e${id}`] = { id: `e${id}`, from: prev, to: id }; prev = id; }
      for (let k = 0; k < 3 && i < n; k++) put({ kind: 'sticker', on: prev, at: [0.9, 0.1], sticker: 'star', w: 52, h: 52 });
    }
  }
  return ops.relayout({ ...ops.emptyDoc('Big'), nodes, edges });
}

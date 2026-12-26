import type { Board, Fill, ImageData, Path, Rectangle, Shadow, Shape, Stroke, Text, TextRange } from '@penpot/plugin-types';
import { type Key, moveOver, oldKeys, recall, store } from './data';
import { curveBounds, curvePath, penBounds, penPath, unionRect } from '../shared/geometry';
import { fingerprint } from '../shared/doc';
import type { BoardDoc, Media, PagePatch, Rect, Scene, SceneLink, SceneNode } from '../shared/model';
import { STICKERS, stickerSvg } from '../shared/stickers';
import { boldOf, LINE_HEIGHT, PAGE_FILL, headOf } from '../shared/style';

const DOC_KEY = 'doc';
const SYNC_KEY = 'sync';
const ID_KEY = 'id';
/** Marks the text and the background shape a note is made of, as opposed to notes inside a section. */
const PART_KEY = 'part';
const PADDING = 80;
/** The page board grows in steps, so typing at its edge does not resize it on every key. */
const STEP = 200;
const SLICE = 12;
/** Looking is much cheaper than drawing, but on a big board it adds up as well. */
const LOOKS = 600;
/** How many things the regular look at the page takes in at a time. */
const SWEEP = 400;
/** Set while a drawing takes more than one step. Found when opening, it means the last one was cut short. */
const BUSY_KEY = 'drawing';
const MOVED = 1;

/** Last known state of a node on the page: shape id, position in the board, text and style hashes, size. */
type Seen = [shape: string, x: number, y: number, text: string, style: string, w?: number, h?: number];
interface SyncState {
  origin: [number, number];
  /** The background it was last given. Another one, chosen in Penpot, stays until the board gets a new one. */
  ground?: string;
  nodes: Record<string, Seen>;
  links: Record<string, [shape: string, style: string]>;
}

function hash(value: string): string {
  let h = 5381;
  for (let i = 0; i < value.length; i++) h = ((h * 33) ^ value.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Drawn as a single Penpot text, without a board around it. */
const bare = (n: SceneNode) => n.shape === 'none' && n.blocks.length === 1;
const wordless = (n: SceneNode) => n.shape === 'sketch' || n.shape === 'image' || n.shape === 'sticker';
const isBoard = (s: Shape | null | undefined): s is Board => s?.type === 'board';

const part = (shape: Shape, name: 'text' | 'back' | 'thumb') =>
  ('children' in shape ? shape.children.find((c) => recall(c, PART_KEY) === name) : undefined) ?? null;

/** A note's texts from top to bottom. There is more than one when its lines are aligned differently. */
function textsOf(shape: Shape): Text[] {
  if (shape.type === 'text') return [shape];
  // Groups were used by earlier versions.
  if (shape.type === 'group') return shape.children.filter((c) => c.type === 'text') as Text[];
  if (!isBoard(shape)) return [];
  const order = (t: Shape) => Number(recall(t, PART_KEY).slice(4) || 0);
  return shape.children.filter((c) => c.type === 'text' && recall(c, PART_KEY).startsWith('text')).sort((a, b) => order(a) - order(b)) as Text[];
}
const read = (shape: Shape): string | undefined => {
  const texts = textsOf(shape);
  return texts.length ? texts.map((t) => t.characters).join('\n') : undefined;
};

const styleOf = (n: SceneNode) =>
  hash([n.shape, n.radius, n.fill, n.stroke, n.ink, n.size, n.bold, n.align, n.top, n.padX, n.padY, n.w, n.h, n.hidden, n.section, n.font, n.paper, n.bottom, n.image?.id, n.thumb, n.url, n.sticker, JSON.stringify(n.blocks.map((b) => [b.align, b.runs, b.text.length])), n.strokes && JSON.stringify(n.strokes)].join() + (n.veil ? ` ${n.veil}` : ''));
const linkStyle = (l: SceneLink) => hash([l.p, l.color, l.width, l.arrow, l.hidden].join());

export const isKnotebook = (s: Shape | null | undefined): s is Board => isBoard(s) && !!recall(s, DOC_KEY);

/**
 * Before a board is deleted: things someone drew on it in Penpot are not ours to delete, so they move out onto
 * the page. Only looks directly on the board and in its sections, because the insides of notes are ours.
 */
export function keepForeign(board: Board): number {
  const sections = new Set<string>();
  try {
    const { nodes } = JSON.parse(recall(board, DOC_KEY)) as BoardDoc;
    for (const n of Object.values(nodes)) if (n.kind === 'section') sections.add(n.id);
  } catch { /* then only the board itself is looked at */ }
  const homes: Shape[] = [board];
  walk(board, (s) => { if (sections.has(recall(s, ID_KEY))) homes.push(s); });
  const foreign = homes.flatMap((h) => ('children' in h ? h.children : [])).filter((s) => !recall(s, ID_KEY) && !recall(s, PART_KEY));
  for (const s of foreign) (penpot.root as Board).appendChild(s);
  return foreign.length;
}

const MOVE_SLICE = 40;
/**
 * Moves a board from before shared storage over to it, a little at a time. The document goes first. Stopping
 * halfway is fine: old and new are both read, and the rest follows the next time.
 */
export function moveOldBoard(board: Board, onError: (error: unknown) => void) {
  // Only looking, a few hundred at a time. Nearly always there is nothing to move.
  const queue: Shape[] = [board];
  const jobs: [Shape, Key][] = [];
  const page = penpot.currentPage?.id;
  const next = () => {
    if (penpot.currentPage?.id !== page) return;
    for (const shape of queue.splice(0, LOOKS)) {
      jobs.push(...oldKeys(shape).map((key): [Shape, Key] => [shape, key]));
      if ('children' in shape) queue.push(...shape.children);
    }
    if (!jobs.length) return void (queue.length && setTimeout(next, 0));
    const block = penpot.history.undoBlockBegin();
    try {
      for (const [shape, key] of jobs.splice(0, MOVE_SLICE)) if (penpot.currentPage!.getShapeById(shape.id)) moveOver(shape, key);
    } catch (error) {
      jobs.length = queue.length = 0;
      onError(error);
    } finally {
      penpot.history.undoBlockFinish(block);
    }
    if (jobs.length || queue.length) setTimeout(next, 0);
  };
  next();
}

/** Keeps one Penpot board looking like an Knotebook board, and notices edits made to it on the page. */
export class Mirror {
  private state: SyncState;
  private scene: Scene | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private done: (() => void) | null = null;
  /** Page edits the board has not confirmed yet. They must not be overwritten. */
  private unconfirmed = new Map<string, number>();
  private patchSeq = 0;
  private reported = new Set<string>();
  /** Which container every node was last drawn in. Unknown for those not looked at since the board was opened. */
  private drawnIn = new Map<string, string | null>();
  /** How far the drawing in progress has come. */
  private at = { step: 0, index: 0 };
  /** Where the regular look at the page goes on. */
  private swept = 0;
  /** Backgrounds at the bottom of each board, counted once per drawing. */
  private backs = new Map<string, number>();
  private images: Map<string, ImageData> | null = null;

  /** Every version of the board this window has read or written itself, by its fingerprint. */
  private versions = new Set<string>();

  constructor(
    readonly board: Board,
    private onPatches: (seq: number, patches: PagePatch[]) => void,
    private onDeleted: (ids: string[]) => void,
    private onError: (error: unknown) => void,
  ) {
    this.state = this.readState();
    this.remember(recall(board, DOC_KEY));
  }

  static create(name: string, ground = PAGE_FILL): Board {
    const board = penpot.createBoard();
    const others = (penpot.root as Board | null)?.children.filter((c) => c.id !== board.id) ?? [];
    const edge = unionRect(others.map((c) => ({ x: c.x, y: c.y, w: c.width, h: c.height })));
    board.name = name;
    board.fills = [{ fillColor: ground, fillOpacity: 1 }];
    board.resize(800, 600);
    board.x = edge ? Math.ceil(edge.x + edge.w + 200) : 0;
    board.y = edge ? Math.floor(edge.y) : 0;
    return board;
  }

  get alive(): boolean {
    return !!penpot.currentPage?.getShapeById(this.board.id);
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private remember(doc: string) { this.versions.add(fingerprint(doc)); }
  /** The board in the file is one we never saw: somebody else has it open too, or it is open in another tab. An older
      version of our own, after an undo in Penpot, does not count. */
  get foreign(): boolean {
    const doc = recall(this.board, DOC_KEY);
    return !!doc && !this.versions.has(fingerprint(doc));
  }

  /** Draws `scene`. `ack` is the last batch of page edits the scene already includes. */
  push(doc: string, scene: Scene, name: string, ack: number, done: () => void) {
    this.stop();
    for (const [id, seq] of this.unconfirmed) if (seq <= ack) this.unconfirmed.delete(id);
    // Before anything is drawn over, see whether it was changed on the page. The rest gets its turn in the sweep.
    this.pull([...scene.nodes.filter((n) => !this.isKnown(n)).map((n) => n.id), ...this.nextSweep()]);
    this.scene = scene;
    this.at = { step: 0, index: 0 };
    this.done = done;
    if (this.board.name !== name) this.board.name = name;
    // The document goes first: if the window closes halfway, the drawing catches up next time.
    store(this.board, DOC_KEY, doc);
    this.remember(doc);
    this.run();
  }

  /** A part of the board at a time, so looking at a big one costs no more than at a small one. What is selected in
      Penpot goes first: that is what is being worked on. */
  sweep() {
    const picked: string[] = [];
    for (const s of penpot.selection) for (let q: Shape | null = s; q && q.id !== this.board.id; q = q.parent) { const id = recall(q, ID_KEY); if (id) picked.push(id); }
    this.pull([...picked, ...this.nextSweep()]);
  }
  private nextSweep(): string[] {
    const ids = Object.keys(this.state.nodes);
    if (this.swept >= ids.length) this.swept = 0;
    const some = ids.slice(this.swept, this.swept + SWEEP);
    this.swept += SWEEP;
    return some;
  }

  /** Reports moves, text edits and deletions made on the page since the last look, of everything or only of some. */
  pull(some?: Iterable<string>) {
    const page = penpot.currentPage;
    if (!page || !this.alive) return;
    const all = Object.keys(this.state.nodes);
    let ids = all;
    if (some && all.length > SWEEP) {
      // With the sections around them, to tell what moved by itself from what was taken along.
      const wanted = new Set<string>();
      const homes = new Map(this.scene?.nodes.map((n) => [n.id, n.inside]));
      for (const id of some) for (let q: string | null | undefined = id; q && !wanted.has(q); q = homes.get(q)) if (this.state.nodes[q]) wanted.add(q);
      ids = [...wanted];
      const [bx, by] = [this.board.x, this.board.y];
      // Something was deleted, or a section moved with all that is in it: then the whole board counts.
      const big = ids.some((id) => {
        const seen = this.state.nodes[id];
        const shape = page.getShapeById(seen[0]);
        if (!shape) return !id.startsWith('l.') && !this.reported.has(id);
        return isBoard(shape) && this.sections.has(id) && (Math.abs(shape.x - bx - seen[1]) > MOVED || Math.abs(shape.y - by - seen[2]) > MOVED);
      });
      if (big) ids = all;
    }
    this.pullFrom(page, ids);
  }

  private get sections(): ReadonlySet<string> {
    if (this.sectionsOf?.scene !== this.scene) this.sectionsOf = { scene: this.scene, ids: new Set(this.scene?.nodes.filter((n) => n.section).map((n) => n.id)) };
    return this.sectionsOf!.ids;
  }
  private sectionsOf: { scene: Scene | null; ids: Set<string> } | null = null;

  private pullFrom(page: NonNullable<typeof penpot.currentPage>, ids: string[]) {
    const { x: bx, y: by } = this.board;
    const patches: PagePatch[] = [];
    const deleted: string[] = [];
    const inside = new Map(this.scene?.nodes.map((n) => [n.id, n.inside]));
    const moved = new Map<string, [number, number]>();
    for (const id of ids) {
      const seen = this.state.nodes[id];
      const shape = page.getShapeById(seen[0]);
      if (!shape) {
        // A connection's label is not worth asking about; it is simply drawn again.
        if (id.startsWith('l.')) delete this.state.nodes[id];
        else if (!this.reported.has(id)) deleted.push(id);
        continue;
      }
      this.reported.delete(id);
      moved.set(id, [shape.x - bx - seen[1], shape.y - by - seen[2]]);
    }
    for (const [id, [ax, ay]] of moved) {
      const seen = this.state.nodes[id];
      const shape = page.getShapeById(seen[0])!;
      const patch: PagePatch = { id };
      // Moving a section takes its notes along. Only report what a note did by itself.
      const [cx, cy] = moved.get(inside.get(id) ?? this.holderOf(shape) ?? '') ?? [0, 0];
      const dx = ax - cx;
      const dy = ay - cy;
      if (Math.abs(dx) > MOVED || Math.abs(dy) > MOVED) {
        patch.dx = Math.round(dx);
        patch.dy = Math.round(dy);
      }
      const text = read(shape);
      if (text !== undefined && hash(text) !== seen[3]) patch.text = text;
      const resized = seen[5] !== undefined && (Math.abs(shape.width - seen[5]) > MOVED || Math.abs(shape.height - seen[6]!) > MOVED);
      if (resized) {
        patch.w = Math.round(shape.width);
        patch.h = Math.round(shape.height);
      }
      if (Math.abs(ax) <= MOVED && Math.abs(ay) <= MOVED && patch.text === undefined && !resized) continue;
      if (patch.dx !== undefined || patch.text !== undefined || resized) patches.push(patch);
      this.state.nodes[id] = [seen[0], shape.x - bx, shape.y - by, text === undefined ? seen[3] : hash(text), seen[4], shape.width, shape.height];
    }
    if (patches.length) {
      this.patchSeq++;
      patches.forEach((p) => this.unconfirmed.set(p.id, this.patchSeq));
      this.saveState();
      this.onPatches(this.patchSeq, patches);
    }
    if (deleted.length) {
      deleted.forEach((id) => this.reported.add(id));
      this.onDeleted(deleted);
    }
  }

  private holderOf(shape: Shape): string | null {
    const id = (shape.parent && recall(shape.parent, ID_KEY));
    return id && id !== recall(shape, ID_KEY) ? id : null;
  }

  /** Forgets deleted shapes, so the next push draws them again. */
  restore(ids: string[]) {
    for (const id of ids) {
      delete this.state.nodes[id];
      this.reported.delete(id);
    }
    this.saveState();
  }

  /** The picture behind an image that is already on the page. */
  pictureOf(media: string): ImageData | null {
    const known = this.images?.get(media);
    if (known) return known;
    // All of them in one go, because a board that is opened asks for every picture on it.
    const images = (this.images = new Map<string, ImageData>());
    walk(this.board, (s) => {
      const image = s.type !== 'text' && Array.isArray(s.fills) ? s.fills[0]?.fillImage : null;
      if (image) images.set(image.id, image);
    });
    return images.get(media) ?? null;
  }

  detachCopy(): Shape {
    const copy = this.board.clone() as Board;
    copy.name = `${this.board.name} (copy)`;
    copy.x = this.board.x + this.board.width + 200;
    copy.y = this.board.y;
    store(copy, DOC_KEY, '');
    store(copy, SYNC_KEY, '');
    store(copy, BUSY_KEY, '');
    walk(copy, (c) => {
      store(c, ID_KEY, '');
      store(c, PART_KEY, '');
      c.blocked = false;
    });
    return copy;
  }

  // ---- drawing -----------------------------------------------------------

  private run() {
    this.timer = null;
    const scene = this.scene;
    if (!scene) return;
    try {
      if (!this.alive) return;
      const more = this.drawSlice(scene);
      if (more) {
        // Breathe between slices so Penpot stays responsive.
        this.timer = setTimeout(() => this.run(), 0);
        return;
      }
      this.done?.();
      this.done = null;
    } catch (error) {
      this.onError(error);
    }
  }

  /**
   * One undo step of work. Returns true when there is more to do. It goes on where the last step stopped, so a board
   * is gone through once however many steps the drawing takes.
   */
  private drawSlice(scene: Scene): boolean {
    const block = penpot.history.undoBlockBegin();
    let budget = SLICE;
    let looks = LOOKS;
    let more = true;
    try {
      this.fitBoard(scene);
      if (scene.ground && scene.ground !== this.state.ground) {
        this.board.fills = [{ fillColor: scene.ground, fillOpacity: 1 }];
        this.state.ground = scene.ground;
      }
      const page = penpot.currentPage!;
      const ox = this.board.x - this.state.origin[0];
      const oy = this.board.y - this.state.origin[1];
      this.backs.clear();

      if (this.at.step === 0) {
        const wanted = new Set(scene.nodes.map((n) => n.id));
        const wantedLinks = new Set(scene.links.map((l) => l.id));
        for (const [id, seen] of Object.entries(this.state.nodes)) {
          if (wanted.has(id)) continue;
          if (budget-- <= 0) return true;
          const gone = page.getShapeById(seen[0]);
          if (gone) {
            // A section can go while its notes stay.
            if (isBoard(gone)) gone.children.filter((c) => wanted.has(recall(c, ID_KEY)) || wantedLinks.has(recall(c, ID_KEY))).forEach((c) => { this.drawnIn.delete(recall(c, ID_KEY)); this.board.appendChild(c); });
            gone.remove();
          }
          delete this.state.nodes[id];
          this.drawnIn.delete(id);
          this.reported.delete(id);
        }
        for (const [id, seen] of Object.entries(this.state.links)) {
          if (wantedLinks.has(id)) continue;
          if (budget-- <= 0) return true;
          page.getShapeById(seen[0])?.remove();
          delete this.state.links[id];
          this.drawnIn.delete(id);
        }
        this.at = { step: 1, index: 0 };
      }

      if (this.at.step === 1) {
        for (; this.at.index < scene.nodes.length; this.at.index++) {
          const n = scene.nodes[this.at.index];
          if (this.unconfirmed.has(n.id) || this.reported.has(n.id) || this.isKnown(n)) continue;
          if (looks-- <= 0) return true;
          if (this.nodeIsCurrent(n, ox, oy)) { this.drawnIn.set(n.id, n.inside); continue; }
          if (budget-- <= 0) return true;
          this.drawNode(n, ox, oy);
          this.drawnIn.set(n.id, n.inside);
        }
        this.at = { step: 2, index: 0 };
      }
      for (; this.at.index < scene.links.length; this.at.index++) {
        const l = scene.links[this.at.index];
        if (this.drawnIn.get(l.id) === l.inside && this.state.links[l.id]?.[1] === linkStyle(l)) continue;
        if (looks-- <= 0) return true;
        if (this.linkIsCurrent(l, ox, oy)) { this.drawnIn.set(l.id, l.inside); continue; }
        if (budget-- <= 0) return true;
        this.drawLink(l, ox, oy);
        this.drawnIn.set(l.id, l.inside);
      }
      more = false;
      return false;
    } finally {
      // Written once at the end. All of it after every step would be more to store than the drawing itself.
      if (!more) {
        this.saveState();
        if (recall(this.board, BUSY_KEY)) store(this.board, BUSY_KEY, '');
      } else if (budget < SLICE && !recall(this.board, BUSY_KEY)) store(this.board, BUSY_KEY, '1');
      penpot.history.undoBlockFinish(block);
    }
  }

  /** Drawn like this already, as far as we know, without looking at the page. */
  private isKnown(n: SceneNode): boolean {
    const seen = this.state.nodes[n.id];
    const [ox, oy] = this.state.origin;
    return !!seen && this.drawnIn.get(n.id) === n.inside && seen[3] === hash(n.text || ' ') && seen[4] === styleOf(n) && near(seen[1], n.x - ox) && near(seen[2], n.y - oy) && near(seen[5] ?? n.w, n.w, 1) && near(seen[6] ?? n.h, n.h, 1);
  }

  private fitBoard(scene: Scene) {
    const box = unionRect([...scene.nodes.filter((n) => !n.hidden).map((n) => (n.section ? { ...n, y: n.y - headOf(n.size), h: n.h + headOf(n.size) } : n)), ...scene.links.filter((l) => !l.hidden).map((l) => curveBounds(l.p))]);
    if (!box) return;
    // Growing to the left or the top means everything has to be placed again, so a big board does it less often.
    const step = Math.max(STEP, Math.ceil(Math.max(box.w, box.h) / 4000) * STEP);
    const down = (v: number) => Math.floor((v - PADDING) / step) * step;
    const up = (v: number) => Math.ceil((v + PADDING) / step) * step;
    const [x, y] = [down(box.x), down(box.y)];
    const [w, h] = [up(box.x + box.w) - x, up(box.y + box.h) - y];
    const [ox, oy] = this.state.origin;
    const fresh = !Object.keys(this.state.nodes).length;
    const move = !fresh && (x !== ox || y !== oy);
    if (move) {
      // Where the nodes sit inside the board changes, so note the new positions right after.
      this.board.x += x - ox;
      this.board.y += y - oy;
    }
    this.state.origin = [x, y];
    if (Math.abs(this.board.width - w) > 0.5 || Math.abs(this.board.height - h) > 0.5) this.board.resize(w, h);
    if (move) {
      const page = penpot.currentPage!;
      for (const seen of Object.values(this.state.nodes)) {
        const shape = page.getShapeById(seen[0]);
        if (!shape) continue;
        seen[1] = shape.x - this.board.x;
        seen[2] = shape.y - this.board.y;
      }
    }
  }

  private nodeIsCurrent(n: SceneNode, ox: number, oy: number): boolean {
    const seen = this.state.nodes[n.id];
    const shape = seen && penpot.currentPage!.getShapeById(seen[0]);
    return !!shape && seen[3] === hash(n.text || ' ') && seen[4] === styleOf(n) && near(shape.x, n.x + ox) && near(shape.y, n.y + oy) && near(shape.width, n.w, 1) && near(shape.height, n.h, 1) && shape.parent?.id === this.container(n.inside).id;
  }

  /** The board a shape belongs in: its section's, or the whole one. */
  private container(inside: string | null): Board {
    const shape = inside && this.state.nodes[inside] ? penpot.currentPage!.getShapeById(this.state.nodes[inside][0]) : null;
    return isBoard(shape) ? shape : this.board;
  }

  private linkIsCurrent(l: SceneLink, ox: number, oy: number): boolean {
    const seen = this.state.links[l.id];
    const shape = seen && penpot.currentPage!.getShapeById(seen[0]);
    const box = curveBounds(l.p);
    return !!shape && seen[1] === linkStyle(l) && near(shape.x, box.x + ox, 2) && near(shape.y, box.y + oy, 2) && shape.parent?.id === this.container(l.inside).id;
  }

  private drawNode(n: SceneNode, ox: number, oy: number) {
    const page = penpot.currentPage!;
    const seen = this.state.nodes[n.id];
    let shape = seen ? page.getShapeById(seen[0]) : null;
    if (shape && (bare(n) ? shape.type !== 'text' : !isBoard(shape))) {
      shape.remove();
      shape = null;
    }
    const made = !shape;
    shape ??= this.makeNode(n);
    const home = this.container(n.inside);
    if (shape.parent?.id !== home.id) home.appendChild(shape);

    // What is inside a section moves and resizes with it. That is our doing, not an edit.
    const before = isBoard(shape) && n.section ? this.contents(shape) : null;
    const [x, y] = [n.x + ox, n.y + oy];
    const restyle = made || seen[4] !== styleOf(n) || !near(shape.width, n.w, 1) || !near(shape.height, n.h, 1);
    if (isBoard(shape)) {
      if (restyle) this.styleBoard(shape, n);
      if (!wordless(n)) this.write(shape, n, restyle);
      if (!near(shape.x, x)) shape.x = x;
      if (!near(shape.y, y)) shape.y = y;
      if (restyle) this.finishBoard(shape, n);
    } else {
      const text = shape as Text;
      if (text.characters !== (n.text || ' ')) text.characters = n.text || ' ';
      this.styleText(text, n, n.blocks[0]);
      text.growType = 'fixed';
      text.resize(n.w, n.h);
      if (!near(shape.x, x)) shape.x = x;
      if (!near(shape.y, y)) shape.y = y;
    }
    if (restyle) shape.hidden = n.hidden;
    shape.name = n.text.split('\n')[0].slice(0, 60) || (n.section ? 'Section' : n.sticker ? 'Sticker' : n.shape === 'sketch' ? 'Sketch' : n.shape === 'image' ? (n.image?.name.slice(0, 60) ?? 'Image') : 'Empty note');

    before?.forEach(({ id, x: fx, y: fy }) => {
      const s = page.getShapeById(this.state.nodes[id][0]);
      if (!s) return;
      this.state.nodes[id][1] += s.x - this.board.x - fx;
      this.state.nodes[id][2] += s.y - this.board.y - fy;
    });
    this.state.nodes[n.id] = [
      shape.id, shape.x - this.board.x, shape.y - this.board.y,
      // Pictures, stickers and sketches have no text to read, and are compared by the same nothing next time.
      hash(read(shape) ?? ' '), styleOf(n), shape.width, shape.height,
    ];
  }

  /** Every known node somewhere inside a section's board. */
  private contents(section: Board) {
    const list: { id: string; x: number; y: number }[] = [];
    walk(section, (s) => {
      const id = recall(s, ID_KEY);
      if (this.state.nodes[id]?.[0] === s.id) list.push({ id, x: s.x - this.board.x, y: s.y - this.board.y });
    });
    return list;
  }

  private makeNode(n: SceneNode): Shape {
    const home = this.container(n.inside);
    if (bare(n)) {
      const text = newText(n.text);
      home.appendChild(text);
      store(text, ID_KEY, n.id);
      return text;
    }
    const board = penpot.createBoard();
    // Sections are backgrounds: a new one goes behind the notes already there.
    if (n.section) {
      home.insertChild(this.sectionCount(home, n.id), board);
      this.backs.delete(home.id);
    }
    else home.appendChild(board);
    store(board, ID_KEY, n.id);
    board.clipContent = false;
    // Notes are flex boards, so text wraps and stays put when they are resized in Penpot.
    if (!n.section && !wordless(n)) board.addFlexLayout();
    return board;
  }

  private styleBoard(board: Board, n: SceneNode) {
    board.resize(n.w, n.h);
    const plain = n.shape === 'rect' || n.shape === 'image';
    // Grey until Penpot has the picture.
    board.fills = n.image && !n.thumb ? [pictureFill(n.image)] : plain && n.fill ? [{ fillColor: n.fill, fillOpacity: n.veil ?? 1 }] : [];
    board.strokes = plain && n.stroke ? [outline(n.stroke)] : [];
    board.shadows = n.paper ? PAPER_SHADOWS : [];
    board.borderRadius = plain ? n.radius : 0;
    const flex = board.flex;
    if (flex) {
      flex.dir = 'column';
      flex.justifyContent = n.top ? 'start' : n.bottom ? 'end' : 'center';
      flex.alignItems = 'center';
      flex.topPadding = n.thumb + (n.top || n.bottom ? n.padY : 0);
      flex.bottomPadding = n.top || n.bottom ? n.padY : 0;
      flex.leftPadding = n.padX;
      flex.rightPadding = n.padX;
    }
    if (n.shape === 'sketch') this.drawStrokes(board, n);
    if (n.sticker) this.drawSticker(board, n);
  }

  /** The note's text. Made again if part of it is missing, for example after it was deleted on the page. */
  private write(board: Board, n: SceneNode, restyle: boolean) {
    let texts = textsOf(board);
    const fresh = texts.length !== n.blocks.length;
    if (fresh) {
      texts.forEach((t) => t.remove());
      texts = n.blocks.map((b, i) => {
        const text = newText(b.text);
        board.appendChild(text);
        store(text, PART_KEY, i ? `text${i}` : 'text');
        text.name = 'Text';
        return text;
      });
    }
    texts.forEach((text, i) => {
      const block = n.blocks[i];
      const changed = text.characters !== (block.text || ' ');
      if (changed) text.characters = block.text || ' ';
      if (!fresh && !changed && !restyle) return;
      this.styleText(text, n, block);
      text.resize(Math.max(1, n.w - n.padX * 2), n.section ? headOf(n.size) : Math.max(1, (n.h - n.thumb - n.padY * 2) / texts.length));
      // A section's name is one line, however long, and sits outside the board's area.
      text.growType = n.section ? 'auto-width' : 'auto-height';
      if (text.layoutChild) text.layoutChild.horizontalSizing = 'fill';
      else {
        text.constraintsHorizontal = 'left';
        text.constraintsVertical = 'top';
      }
    });
  }

  /** Things that depend on where the board ended up. */
  private finishBoard(board: Board, n: SceneNode) {
    if (n.section) {
      const text = part(board, 'text');
      if (text) {
        text.x = board.x + n.padX;
        text.y = board.y - headOf(n.size);
      }
      return;
    }
    this.finishThumb(board, n);
    this.linkTo(board, n.url);
    // Ovals and decisions: a shape behind the text that stretches with the board.
    let back = part(board, 'back');
    const kind = n.shape === 'ellipse' ? 'ellipse' : n.shape === 'diamond' ? 'path' : null;
    if (back && back.type !== kind) {
      back.remove();
      back = null;
    }
    if (!kind) return;
    if (!back) {
      back = kind === 'ellipse' ? penpot.createEllipse() : makePath('M50,0 L100,50 L50,100 L0,50 Z');
      board.appendChild(back);
      store(back, PART_KEY, 'back');
      back.name = 'Shape';
      if (back.layoutChild) back.layoutChild.absolute = true;
      back.constraintsHorizontal = 'leftright';
      back.constraintsVertical = 'topbottom';
    }
    // New texts may have gone underneath it.
    back.sendToBack();
    back.resize(n.w, n.h);
    back.x = board.x;
    back.y = board.y;
    back.fills = n.fill ? [{ fillColor: n.fill, fillOpacity: 1 }] : [];
    back.strokes = n.stroke ? [outline(n.stroke)] : [];
  }

  /** The picture on top of a link card. */
  private finishThumb(board: Board, n: SceneNode) {
    let thumb = part(board, 'thumb') as Rectangle | null;
    if (!n.thumb) return thumb?.remove();
    if (!thumb) {
      thumb = penpot.createRectangle();
      board.appendChild(thumb);
      store(thumb, PART_KEY, 'thumb');
      thumb.name = 'Picture';
      if (thumb.layoutChild) thumb.layoutChild.absolute = true;
      thumb.constraintsHorizontal = 'leftright';
      thumb.constraintsVertical = 'top';
    }
    thumb.resize(n.w, n.thumb);
    thumb.x = board.x;
    thumb.y = board.y;
    thumb.borderRadiusTopLeft = n.radius;
    thumb.borderRadiusTopRight = n.radius;
    thumb.fills = [n.image ? pictureFill(n.image) : { fillColor: '#DDE1E6', fillOpacity: 1 }];
  }

  /** Lets a click in view mode open the page. Nice to have, so a Penpot that refuses it is no reason to stop. */
  private linkTo(board: Board, url: string | null) {
    try {
      const opens = board.interactions.filter((i) => i.action.type === 'open-url');
      if (opens.length === (url ? 1 : 0) && opens.every((i) => i.action.type === 'open-url' && i.action.url === url)) return;
      opens.reverse().forEach((i) => board.removeInteraction(i));
      if (url) board.addInteraction('click', { type: 'open-url', url });
    } catch (error) {
      console.warn('[Knotebook]', error);
    }
  }

  private drawSticker(board: Board, n: SceneNode) {
    board.children.forEach((c) => c.remove());
    const drawing = penpot.createShapeFromSvg(stickerSvg(n.sticker!, n.w, n.h));
    if (!drawing) throw new Error('Penpot could not draw a sticker');
    board.appendChild(drawing);
    drawing.name = STICKERS[n.sticker!].label;
    drawing.x = board.x;
    drawing.y = board.y;
    drawing.constraintsHorizontal = 'scale';
    drawing.constraintsVertical = 'scale';
  }

  private drawStrokes(board: Board, n: SceneNode) {
    board.children.forEach((c) => c.remove());
    for (const s of n.strokes ?? []) {
      const [ox, oy] = [board.x, board.y];
      const box = penBounds(s.p);
      const path = makePath(penPath(s.p, ox, oy), { x: box.x + ox, y: box.y + oy, w: box.w, h: box.h });
      board.appendChild(path);
      path.name = 'Line';
      path.fills = [];
      path.strokes = [{ strokeColor: s.color, strokeOpacity: 1, strokeWidth: s.width, strokeStyle: 'solid', strokeAlignment: 'center', strokeCapStart: 'round', strokeCapEnd: 'round' }];
      path.constraintsHorizontal = 'scale';
      path.constraintsVertical = 'scale';
    }
  }

  private styleText(text: Text, n: SceneNode, block: SceneNode['blocks'][number]) {
    text.fontSize = String(n.size);
    applyFont(text, n.font, n.bold, false);
    // Clears underlines from before. Penpot accepts 'none', which its types leave out here.
    (text as { textDecoration: string | null }).textDecoration = 'none';
    text.lineHeight = String(LINE_HEIGHT);
    text.align = block.align;
    text.verticalAlign = 'top';
    text.fills = [{ fillColor: n.ink, fillOpacity: 1 }];
    for (const m of block.runs) {
      const range = text.getRange(m.from, m.to);
      if (m.b || m.i) applyFont(range, n.font, n.bold || !!m.b, !!m.i);
      if (m.u || m.s) range.textDecoration = m.s ? 'line-through' : 'underline';
    }
  }

  /** How many backgrounds come first in a board: its title and the sections in it. */
  private sectionCount(home: Board, before?: string) {
    const known = before ? undefined : this.backs.get(home.id);
    if (known !== undefined) return known;
    const sections = this.scene!.nodes.filter((n) => n.section);
    const end = before ? sections.findIndex((n) => n.id === before) : sections.length;
    const ids = new Set(sections.slice(0, end).map((n) => this.state.nodes[n.id]?.[0]));
    const count = home.children.filter((c) => ids.has(c.id) || recall(c, PART_KEY)).length;
    if (!before) this.backs.set(home.id, count);
    return count;
  }

  private drawLink(l: SceneLink, ox: number, oy: number) {
    const seen = this.state.links[l.id];
    let path = (seen && penpot.currentPage!.getShapeById(seen[0])) as Path | null;
    const d = curvePath(l.p, ox, oy);
    const box = curveBounds(l.p);
    const want = { x: box.x + ox, y: box.y + oy, w: box.w, h: box.h };
    const home = this.container(l.inside);
    if (path && path.parent?.id !== home.id) home.insertChild(this.sectionCount(home), path);
    if (path) {
      path.d = d;
      if (!isAt(path, want)) {
        path.remove();
        path = null;
      }
    }
    if (!path) {
      path = makePath(d, want);
      // Lines sit behind the notes they join, but in front of sections.
      home.insertChild(this.sectionCount(home), path);
      if (!isAt(path, want)) {
        path.x = want.x;
        path.y = want.y;
      }
      path.name = 'Connection';
      store(path, ID_KEY, l.id);
      // Locked: lines follow the notes, so dragging one by accident would do nothing useful.
      path.blocked = true;
    }
    const stroke: Stroke = { strokeColor: l.color, strokeOpacity: 1, strokeWidth: l.width, strokeStyle: 'solid', strokeAlignment: 'center' };
    if (l.arrow) stroke.strokeCapEnd = 'triangle-arrow';
    path.fills = [];
    path.strokes = [stroke];
    path.hidden = l.hidden;
    this.state.links[l.id] = [path.id, linkStyle(l)];
  }

  // ---- stored state ------------------------------------------------------

  private saveState() {
    const now = JSON.stringify(this.state);
    if (now !== recall(this.board, SYNC_KEY)) store(this.board, SYNC_KEY, now);
  }

  private readState(): SyncState {
    let state: SyncState = { origin: [0, 0], nodes: {}, links: {} };
    try {
      state = { ...state, ...(JSON.parse(recall(this.board, SYNC_KEY) || '{}') as Partial<SyncState>) };
    } catch {
      /* start over; shapes are matched by their stored id below */
    }
    const cut = !!recall(this.board, BUSY_KEY);
    const [x, y] = cut ? [this.board.x, this.board.y] : [0, 0];
    // A duplicated board carries the ids of the original's shapes. Its own children know better.
    walk(this.board, (child) => {
      const id = recall(child, ID_KEY);
      if (!id) return;
      if (cut) {
        // What we knew is older than what is on the page. Take it as it is there, and draw it again where it differs.
        if (/^[be]\./.test(id)) state.links[id] = [child.id, ''];
        else state.nodes[id] = [child.id, child.x - x, child.y - y, hash(read(child) ?? ' '), '', child.width, child.height];
      }
      else if (state.nodes[id]) state.nodes[id][0] = child.id;
      else if (state.links[id]) state.links[id][0] = child.id;
    });
    return state;
  }
}

/** Uses the board's font when this Penpot has it, and leaves Penpot's own otherwise. */
function applyFont(target: Text | TextRange, name: string, bold: boolean, italic: boolean) {
  const weight = bold ? String(boldOf(name)) : '400';
  const font = penpot.fonts.findByName(name);
  if (font?.name.toLowerCase() !== name.toLowerCase()) {
    target.fontWeight = bold ? '700' : '400';
    if (italic) target.fontStyle = 'italic';
    return;
  }
  // Some fonts have no italic. The page then shows those words upright.
  const has = (style: string) => font.variants.find((v) => v.fontWeight === weight && v.fontStyle === style);
  const variant = (italic && has('italic')) || has('normal');
  if ('growType' in target) font.applyToText(target, variant);
  else font.applyToRange(target, variant);
}

const PAPER_SHADOWS: Shadow[] = ([[1, 1, 0, 0.18], [9, 9, -5, 0.3]] as const).map(([offsetY, blur, spread, opacity]) => ({
  style: 'drop-shadow', offsetX: 0, offsetY, blur, spread, hidden: false, color: { color: '#2b2a20', opacity },
}));
const pictureFill = (image: Media): Fill => ({ fillOpacity: 1, fillImage: { ...image, keepAspectRatio: true } as ImageData });
const outline = (color: string): Stroke => ({ strokeColor: color, strokeOpacity: 1, strokeWidth: 1.5, strokeStyle: 'solid', strokeAlignment: 'inner' });

function newText(value: string): Text {
  const text = penpot.createText(value || ' ');
  if (!text) throw new Error('Penpot could not create a text');
  return text;
}

/** Visits everything inside a board, at any depth. */
function walk(board: Shape, visit: (shape: Shape) => void) {
  if (!('children' in board)) return;
  for (const child of board.children) {
    visit(child);
    walk(child, visit);
  }
}

const near = (a: number, b: number, by = 0.6) => Math.abs(a - b) <= by;
const isAt = (s: Shape, r: Rect) => near(s.x, r.x, 2) && near(s.y, r.y, 2) && near(s.width, r.w, 2) && near(s.height, r.h, 2);

/** Some Penpot versions ignore `d` on a new path; importing a tiny SVG works everywhere. */
function makePath(d: string, want: Rect = { x: 0, y: 0, w: 100, h: 100 }): Path {
  const path = penpot.createPath();
  path.d = d;
  if (isAt(path, want)) return path;
  path.remove();
  const pad = 20;
  const view = [want.x - pad, want.y - pad, want.w + pad * 2, want.h + pad * 2];
  const group = penpot.createShapeFromSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${view[2]}" height="${view[3]}" viewBox="${view.join(' ')}"><path d="${d}" fill="none" stroke="#000"/></svg>`,
  );
  const find = (s: Shape): Path | null => (s.type === 'path' ? s : 'children' in s ? (s.children.map(find).find(Boolean) ?? null) : null);
  const drawn = group && find(group);
  if (!group || !drawn) throw new Error('Penpot could not draw a connection');
  penpot.root && (penpot.root as Board).appendChild(drawn);
  if (penpot.currentPage?.getShapeById(group.id)) group.remove();
  drawn.x = want.x;
  drawn.y = want.y;
  return drawn;
}

export { isBoard };

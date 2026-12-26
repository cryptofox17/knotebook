import type { StickerName } from './stickers';

export type Kind = 'topic' | 'note' | 'card' | 'rect' | 'ellipse' | 'diamond' | 'text' | 'section' | 'sketch' | 'color' | 'image' | 'web' | 'sticker' | 'timer' | 'dice';

/** Things to use while thinking. They live on the board only and are never drawn on the Penpot page. */
export const isWidget = (kind: Kind | undefined) => kind === 'timer' || kind === 'dice';
/** These carry no text that can be written on them. */
export const isSilent = (kind: Kind | undefined) => kind === 'sketch' || kind === 'image' || kind === 'sticker' || isWidget(kind);
/** Drawn on top of things. Nothing hangs under these or connects to them. */
export const isMark = (kind: Kind | undefined) => kind === 'sketch' || kind === 'sticker' || isWidget(kind);
/** These are what they are: they cannot be turned into another type. */
export const isFixed = (kind: Kind | undefined) => kind === 'section' || kind === 'color' || kind === 'web' || isSilent(kind);

/** A picture stored in the Penpot file. */
export interface Media {
  id: string;
  name: string;
  width: number;
  height: number;
  mtype: string;
}
export type ColorKey = 'yellow' | 'coral' | 'pink' | 'violet' | 'blue' | 'teal' | 'green' | 'grey';

export type Align = 'left' | 'center' | 'right';

/** Formatting on part of a text: bold, italic, underline, strikethrough. */
export interface Mark {
  from: number;
  to: number;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
}

/** One pencil line: a smooth curve through points, relative to the sketch's own corner. */
export interface PenStroke {
  /** Start, then three points for every curve piece: x,y,x,y… */
  p: number[];
  /** One of the presets, the ink, or a colour of someone's own as hex. */
  color: ColorKey | 'ink' | `#${string}`;
  width: number;
}

export interface BoardNode {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Whole text bold or not, when that differs from the usual look of its type. */
  bold?: boolean;
  marks?: Mark[];
  align?: Align;
  /** Alignment per line, when the lines differ. */
  aligns?: Align[];
  color?: ColorKey;
  /** A colour of someone's own, as hex. It goes before `color`. */
  tint?: string;
  /** An outline or none, when that differs from the usual look of its type. */
  line?: boolean;
  /** Letters larger or smaller than usual for its type: one of `TEXT_SIZES`. */
  size?: number;
  /** A timer's length. */
  mins?: number;
  /** A placeholder of someone's own, shown until something is written there. On a card it stands under the title. */
  tip?: string;
  /** Mind map parent. Nodes with a parent are placed by the layout. */
  parent?: string;
  /** How far a branch was moved away from the place the layout gives it. */
  off?: [number, number];
  /** Position among siblings. */
  order?: number;
  /** Which side of the root a main branch grows on. */
  side?: 1 | -1;
  collapsed?: boolean;
  /** Size chosen by the user; text can still make the node taller. */
  bw?: number;
  bh?: number;
  /** For a section given a size by hand: where that minimum area starts. */
  bx?: number;
  by?: number;
  strokes?: PenStroke[];
  /** For a colour swatch. */
  hex?: string;
  /** For a link card: where it leads. */
  url?: string;
  /** For an image or a link card: which one of the board's pictures. */
  src?: string;
  sticker?: StickerName;
  /** What a sticker is stuck to, and where: the middle of it, as a part of that thing's width and height. */
  on?: string;
  at?: [number, number];
  /** For a section: it lines up what is put in it, side by side or one under another. Without it, things stay where they are put. */
  flow?: 'row' | 'column';
  /** For a section: its name is hidden. */
  bare?: boolean;
  /** The section this belongs to. Sections grow and shrink around their members. */
  group?: string;
}

/** A free connection between any two nodes. Mind map branches use `parent` instead. */
export interface BoardEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

/** What is printed on it, whatever its colour. */
export type Paper = 'mat' | 'grid' | 'dots' | 'lines' | 'plain';
/** The colour of what a board lies on. Paper is white, or dark at night. */
export type Mat = 'night' | 'midnight' | 'graphite' | 'grape' | 'blue' | 'plum' | 'berry' | 'cocoa' | 'lilac' | 'sky' | 'pink' | 'blush' | 'peach' | 'butter' | 'sand' | 'cloud' | 'white' | 'paper' | `#${string}`;
/** Where the toolbar sticks: an edge, and the middle of it or one of its corners. */
export type Dock = `${'left' | 'right' | 'bottom'}-${'start' | 'center' | 'end'}` | 'top-center';
/** A board from far away: x, y, width, height, colour and shape (0 box, 1 oval, 2 decision, 3 section). */
export interface Mini { mat?: string; paper?: Paper; parts: [number, number, number, number, string, number][] }

export interface BoardDoc {
  v: 1 | 2 | 3;
  name: string;
  rev: number;
  font?: string;
  /** Sticky notes in handwriting, whatever the board's font. */
  hand?: boolean;
  /** What the board's paper looks like. */
  paper?: Paper;
  /** How strong its lines are, in percent. Without one they are as faint as they always were. */
  lines?: number;
  mat?: Mat;
  /** Alignment of notes, cards and text that have none of their own. */
  align?: Align;
  nodes: Record<string, BoardNode>;
  edges: Record<string, BoardEdge>;
  /** Pictures by the name the board gave them, once Penpot has stored them. */
  media?: Record<string, Media>;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the plugin draws on the Penpot page. It knows nothing about trees or layout. */
export interface SceneNode extends Rect {
  id: string;
  shape: 'rect' | 'ellipse' | 'diamond' | 'none' | 'sketch' | 'image' | 'sticker';
  sticker: StickerName | null;
  image: Media | null;
  /** For a link card with a picture on top: how high that is. */
  thumb: number;
  /** Opened by a click in Penpot's view mode. */
  url: string | null;
  radius: number;
  section: boolean;
  /** The section it sits in. On the page it goes inside that section's board. */
  inside: string | null;
  strokes: { p: number[]; color: string; width: number }[] | null;
  font: string;
  /** A sticky note, which lifts off the page a little. */
  paper: boolean;
  /** The text again, split where the alignment changes, with its formatting. */
  blocks: { text: string; align: Align; runs: Mark[] }[];
  fill: string | null;
  /** How much of the fill there is, when what lies below shines through. */
  veil?: number;
  stroke: string | null;
  text: string;
  ink: string;
  size: number;
  bold: boolean;
  align: Align;
  top: boolean;
  bottom: boolean;
  padX: number;
  padY: number;
  hidden: boolean;
}

export interface SceneLink {
  id: string;
  /** The section that holds both ends, if there is one. */
  inside: string | null;
  /** Cubic curve: start, two control points, end. */
  p: number[];
  color: string;
  width: number;
  arrow: boolean;
  hidden: boolean;
}

export interface Scene {
  /** The colour of the whole board. Without one the page keeps what it has. */
  ground?: string;
  nodes: SceneNode[];
  links: SceneLink[];
}

export interface BoardInfo {
  id: string;
  name: string;
  pageId: string;
  pageName: string;
  /** How many things are on it, and the first words of some, to tell boards with the same name apart. */
  count: number;
  words: string[];
  mini?: Mini;
}

/** A deleted board, with everything needed to put it back. */
export interface RemovedBoard {
  id: string;
  name: string;
  pageId: string;
  x: number;
  y: number;
  doc: string;
}

/** An edit made directly on the Penpot page. */
export interface PagePatch {
  id: string;
  dx?: number;
  dy?: number;
  w?: number;
  h?: number;
  text?: string;
}

/** What someone chose for themselves, used for every new board. */
export interface Prefs {
  font?: string;
  hand?: boolean;
  align?: Align;
  doubleClick?: 'note' | 'card' | 'text' | 'topic' | 'nothing';
  paper?: Paper;
  /** How strong its lines are, in percent. Without one they are as faint as they always were. */
  lines?: number;
  /** From before light and dark mode each had their own. */
  mat?: Mat;
  matLight?: Mat;
  matDark?: Mat;
  dock?: Dock;
  /** Sounds, unless switched off. */
  sound?: boolean;
}

export type ToPlugin =
  /** Only between the board's two windows; the plugin has no use for it. */
  | { type: 'prefs'; prefs: Prefs }
  | { type: 'ready'; screenWidth: number }
  | { type: 'create'; doc: string; scene: Scene; name: string }
  | { type: 'open'; boardId: string }
  | { type: 'list' }
  | { type: 'removeBoards'; ids: string[] }
  | { type: 'rename'; boardId: string; name: string }
  /** `open` is the board to go back to, if it was open when it was deleted. */
  | { type: 'putBack'; boards: (RemovedBoard & { scene: Scene })[]; open: string | null }
  | { type: 'save'; boardId: string; doc: string; scene: Scene; name: string; seq: number; ack: number }
  | { type: 'size'; width: number }
  | { type: 'window'; mode: 'full' | 'compact' }
  | { type: 'focus'; focused: boolean }
  | { type: 'restore'; ids: string[] }
  | { type: 'openOnSelect'; on: boolean }
  | { type: 'upload'; src: string; name: string; mime: string; bytes: Uint8Array }
  | { type: 'uploadUrl'; src: string; url: string }
  | { type: 'pixels'; src: string; media: Media }
  | { type: 'library'; to: 'library' | 'tokens'; group: string; colors: { name: string; hex: string }[] }
  | { type: 'detachCopy' }
  | { type: 'goToBoard' };

export type ToBoard =
  | { type: 'init'; theme: 'light' | 'dark'; boards: BoardInfo[]; open: string | null; prefs?: Prefs }
  | { type: 'boards'; boards: BoardInfo[] }
  /** The boards that really went, or came back. Always sent, also when that is none of them. */
  | { type: 'removed'; boards: RemovedBoard[]; kept: number }
  | { type: 'broughtBack'; ids: string[] }
  | { type: 'loaded'; boardId: string; doc: string }
  | { type: 'saved'; seq: number }
  | { type: 'paused'; reason: 'other-page' | 'gone' | 'changed' }
  | { type: 'failed'; message: string }
  | { type: 'patches'; seq: number; boardId: string; patches: PagePatch[] }
  | { type: 'deleted'; boardId: string; ids: string[] }
  | { type: 'selected'; boardId: string; nodeId: string | null }
  | { type: 'theme'; theme: 'light' | 'dark' }
  | { type: 'uploaded'; src: string; media: Media }
  | { type: 'uploadFailed'; src: string; message: string }
  | { type: 'pixels'; src: string; mime: string; bytes: Uint8Array | null }
  | { type: 'notice'; message: string };

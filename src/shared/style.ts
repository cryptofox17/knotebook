import { apart, contrast, inkOn } from './color';
import type { Align, ColorKey, Kind, Mat, Paper } from './model';

/** The names are from the first version and stay, because boards remember them: teal is a sky blue now, and green a periwinkle.
    note: sticky paper, fill: main branches, tint: quiet version, line: branch colour, deep: carries white text. */
export interface Tones { note: string; fill: string; tint: string; line: string; deep: string }
export const PALETTE: Record<ColorKey, Tones> = {
  yellow: { note: '#FFEC78', fill: '#FFE08A', tint: '#FFF6D9', line: '#D9A514', deep: '#8A6400' },
  coral: { note: '#FFB07F', fill: '#FFB9A8', tint: '#FFEDE8', line: '#E5684B', deep: '#B23F25' },
  pink: { note: '#FF9DC0', fill: '#F9BCD6', tint: '#FDEDF4', line: '#D6558F', deep: '#A92F68' },
  violet: { note: '#CFB8F5', fill: '#D2C7FF', tint: '#F1EDFF', line: '#7F64E3', deep: '#5B40C4' },
  blue: { note: '#90BFFF', fill: '#B3D3FF', tint: '#E8F1FF', line: '#3A78E0', deep: '#1F56B8' },
  teal: { note: '#9BE3F5', fill: '#B9E8F8', tint: '#E8F7FD', line: '#2AA3C7', deep: '#0F7391' },
  green: { note: '#AAB6FF', fill: '#C3CCFF', tint: '#EEF0FF', line: '#5468E0', deep: '#3346B8' },
  grey: { note: '#F6F4EE', fill: '#DDE1E6', tint: '#F1F3F5', line: '#7B8794', deep: '#4A5561' },
};

/** Colours to lie on, a light and a dark set. White or dark ink goes on them, whichever can be read. */
export const MATS: Record<Exclude<Mat, 'paper' | `#${string}`>, { fill: string; name: string; dark?: boolean }> = {
  night: { fill: '#211E40', name: 'Night', dark: true },
  midnight: { fill: '#101A30', name: 'Midnight', dark: true },
  graphite: { fill: '#242429', name: 'Graphite', dark: true },
  grape: { fill: '#4A24A8', name: 'Grape', dark: true },
  blue: { fill: '#2547C6', name: 'Blue', dark: true },
  plum: { fill: '#4B1D4A', name: 'Plum', dark: true },
  berry: { fill: '#8C2257', name: 'Berry', dark: true },
  cocoa: { fill: '#3B2A2C', name: 'Cocoa', dark: true },
  lilac: { fill: '#D6CAF9', name: 'Lilac' },
  sky: { fill: '#BED5FB', name: 'Sky' },
  pink: { fill: '#F5BDE6', name: 'Pink' },
  blush: { fill: '#FAD9DE', name: 'Blush' },
  peach: { fill: '#FBCFB4', name: 'Peach' },
  butter: { fill: '#FAE7A3', name: 'Butter' },
  sand: { fill: '#EFE6D7', name: 'Sand' },
  cloud: { fill: '#E2E5EE', name: 'Cloud' },
  white: { fill: '#FFFFFF', name: 'White' },
};
/** One of ours, or a colour of someone's own. */
export type MatColor = keyof typeof MATS | `#${string}`;
interface Lies { mat?: string; paper?: string; matLight?: string; matDark?: string }
const isOwn = (m: string): m is `#${string}` => /^#[0-9a-f]{6}$/i.test(m);
export const isMat = (m: string | undefined): m is MatColor => !!m && (m in MATS || isOwn(m));
export const matFill = (m: MatColor): string => (isOwn(m) ? m : MATS[m as keyof typeof MATS].fill);
export const matIsDark = (m: MatColor): boolean => (isOwn(m) ? inkOn(m) === '#FFFFFF' : !!MATS[m as keyof typeof MATS].dark);
/** The colour a board lies on, or null for paper. Light and dark mode each have their own usual one. */
export function matOf(doc: Lies, prefs: Lies, theme: 'light' | 'dark'): MatColor | null {
  if (isMat(doc.mat)) return doc.mat;
  // Before colours and patterns were separate, choosing a pattern meant paper.
  // Paper is white by day. At night it is dark, as it always was.
  const paper = theme === 'dark' ? null : 'white';
  if (doc.mat === 'paper' || (!doc.mat && doc.paper)) return paper;
  const own = theme === 'dark' ? prefs.matDark : prefs.matLight;
  // A choice from before the two were separate counts for the one it goes with, or the other could never be light.
  const usual = own ?? (isMat(prefs.mat) && matIsDark(prefs.mat) !== (theme === 'dark') ? undefined : prefs.mat);
  return isMat(usual) ? usual : usual === 'paper' ? paper : USUAL_MAT[theme];
}
/** A background and what goes straight on it: its ink, and what a plain section is made of. The board and the Penpot page
    share these, so a board looks the same in both. */
export interface Ground { fill: string; ink: string; section: string; veil: number }
export const DARK_INK = '#211E40';
export function groundOf(mat: MatColor | null): Ground {
  // The dark paper, which is only there in dark mode.
  if (!mat) return { fill: '#1C1A33', ink: '#F4F2FF', section: '#2A2749', veil: 1 };
  return matIsDark(mat) ? { fill: matFill(mat), ink: '#FFFFFF', section: '#FFFFFF', veil: 0.12 } : { fill: matFill(mat), ink: DARK_INK, section: '#3A2F70', veil: 0.1 };
}
export const USUAL_MAT = { light: 'lilac', dark: 'night' } as const;
/** What is printed on it. */
/** Lines go from not there at all to this. */
export const MOST_LINES = 50;
export const USUAL_LINES = 14;
export const gridOf = (doc: { lines?: number }, prefs: { lines?: number }): number | undefined => doc.lines ?? prefs.lines;
/** Goes on whatever has the pattern printed on it. */
export const linesLook = (lines: number | undefined) => (lines === undefined ? {} : { 'data-lines': '', style: { '--lines': lines } as Record<string, number> });
export const patternOf = (doc: Lies, prefs: Lies, mat: MatColor | null): Paper => (doc.paper ?? prefs.paper ?? (mat ? 'mat' : 'grid')) as Paper;

/** All of these exist in Penpot, so the page shows the same letters as the board. */
export const FONTS: { name: string; bold: 600 | 700 }[] = [
  { name: 'Figtree', bold: 600 },
  { name: 'Instrument Sans', bold: 600 },
  { name: 'Onest', bold: 600 },
  { name: 'Bricolage Grotesque', bold: 600 },
  { name: 'Hanken Grotesk', bold: 600 },
  { name: 'Newsreader', bold: 600 },
  { name: 'Shantell Sans', bold: 600 },
  { name: 'Kalam', bold: 700 },
];
export const DEFAULT_FONT = 'Figtree';
/** What new boards start with. The one above stays for boards from before that never chose a font. */
export const NEW_FONT = 'Instrument Sans';
export const HAND_FONT = 'Kalam';
export const boldOf = (font: string) => FONTS.find((f) => f.name === font)?.bold ?? 700;

export const COLORS = Object.keys(PALETTE) as ColorKey[];
export const BRANCH_COLORS: ColorKey[] = ['blue', 'pink', 'violet', 'coral', 'teal', 'yellow'];
export const COLOR_NAMES: Record<ColorKey, string> = { yellow: 'Yellow', coral: 'Orange', pink: 'Pink', violet: 'Violet', blue: 'Blue', teal: 'Sky', green: 'Periwinkle', grey: 'Grey' };
export const INK = '#1F2328';
export const PAGE_FILL = '#EFF3F3';
export const SECTION_FILL = '#E1E7E7';
/** Room for a section's name, which sits above it. */
export const SECTION_HEAD = 30;
/** The same, for a name in larger letters. */
export const headOf = (size: number) => Math.max(SECTION_HEAD, Math.ceil(size * 1.3) + 7);
/** The same four for everything that has text. Normal is whatever is usual for its type. */
export const TEXT_SIZES: { name: string; short: string; size?: number }[] = [{ name: 'Small', short: 'S', size: 13 }, { name: 'Normal', short: 'M' }, { name: 'Large', short: 'L', size: 24 }, { name: 'Huge', short: 'XL', size: 36 }];
export const FREE_LINK = '#7B8794';
export const LINE_HEIGHT = 1.3;

export const DEFAULT_COLOR: Record<Kind, ColorKey> = {
  topic: 'violet',
  note: 'yellow',
  card: 'grey',
  rect: 'blue',
  ellipse: 'violet',
  diamond: 'pink',
  text: 'grey',
  section: 'grey',
  sketch: 'grey',
  color: 'grey',
  image: 'grey',
  web: 'grey',
  sticker: 'grey',
  timer: 'grey',
  dice: 'grey',
};

export interface Look {
  shape: 'rect' | 'ellipse' | 'diamond' | 'none' | 'sketch' | 'image' | 'sticker';
  radius: number;
  fill: string | null;
  stroke: string | null;
  ink: string;
  size: number;
  bold: boolean;
  align: Align;
  top: boolean;
  bottom: boolean;
  padX: number;
  padY: number;
  section: boolean;
  paper: boolean;
  title: boolean;
}

const base = { ink: INK, bold: false, align: 'center', top: false, bottom: false, stroke: null, section: false, paper: false, title: false } as const;

/** `own` are the tones of a colour someone made themselves. */
export function look(kind: Kind, preset: ColorKey, depth: number, own?: Tones): Look {
  const c = own ?? PALETTE[preset];
  const color = own ? null : preset;
  switch (kind) {
    case 'topic':
      if (depth === 0) return { ...base, shape: 'rect', radius: 14, fill: c.deep, ink: '#FFFFFF', size: 20, bold: true, padX: 22, padY: 14 };
      if (depth === 1) return { ...base, shape: 'rect', radius: 10, fill: c.fill, size: 16, bold: true, padX: 14, padY: 9 };
      return { ...base, shape: 'rect', radius: 8, fill: c.tint, size: 15, padX: 11, padY: 6 };
    case 'note':
      return { ...base, shape: 'rect', radius: 3, fill: c.note, size: 17, align: 'left', top: true, paper: true, padX: 16, padY: 18 };
    case 'card':
      return { ...base, shape: 'rect', radius: 12, fill: color === 'grey' ? '#FFFFFF' : c.tint, stroke: color === 'grey' ? '#D5DCDC' : c.fill, size: 15, align: 'left', top: true, title: true, padX: 16, padY: 14 };
    case 'rect':
      return { ...base, shape: 'rect', radius: 8, fill: c.tint, stroke: c.line, size: 16, padX: 14, padY: 12 };
    case 'ellipse':
      return { ...base, shape: 'ellipse', radius: 0, fill: c.tint, stroke: c.line, size: 16, padX: 28, padY: 18 };
    case 'diamond':
      return { ...base, shape: 'diamond', radius: 0, fill: c.tint, stroke: c.line, size: 16, padX: 46, padY: 30 };
    case 'text':
      return { ...base, shape: 'none', radius: 0, fill: null, size: 18, align: 'left', padX: 4, padY: 4 };
    case 'section':
      return { ...base, shape: 'rect', radius: 16, fill: color === 'grey' ? SECTION_FILL : c.tint, size: 17, bold: true, align: 'left', top: true, section: true, padX: 2, padY: 0 };
    case 'color':
      return { ...base, shape: 'rect', radius: 12, fill: '#DDE1E6', size: 14, align: 'left', bottom: true, title: true, padX: 13, padY: 11 };
    case 'web':
      return { ...base, shape: 'rect', radius: 12, fill: '#FFFFFF', stroke: '#D5DCDC', size: 15, align: 'left', top: true, title: true, padX: 14, padY: 12 };
    case 'image':
      return { ...base, shape: 'image', radius: 8, fill: '#DDE1E6', size: 16, padX: 0, padY: 0 };
    case 'timer':
    case 'dice':
      return { ...base, shape: 'none', radius: 0, fill: null, size: 16, padX: 0, padY: 0 };
    case 'sticker':
      return { ...base, shape: 'sticker', radius: 0, fill: null, size: 16, padX: 0, padY: 0 };
    case 'sketch':
      return { ...base, shape: 'sketch', radius: 0, fill: null, size: 16, padX: 0, padY: 0 };
  }
}

/** What the tools can be made of, dearest first, and how far that has to be from the background to be seen well. */
const STUFF: Record<string, [number, ...string[]]> = {
  yellow: [0.08, '#FFDB4F', '#FFF3AE'], // how people know a sticky note, so it is always some yellow
  amber: [0.14, '#FFDB4F', '#F0A91B'],
  pink: [0.17, '#F58CC8', '#D8449A'],
  sky: [0.2, '#74AEFF', '#2F6BEA'],
  paper: [0.075, '#F6F0E2', '#DCE8FF'],
  slip: [0, '#FFFDF6'],
  tape: [0.24, '#D8345F', '#2B57D0', '#F6F0E2'],
  plastic: [0.25, '#3F7BF2', '#8CC2FF', '#F07FC4'],
  tray: [0.22, '#A98BF0', '#6C4AD6', '#F59AD0'],
  wood: [0.2, '#F6A21E', '#3F7BF2'],
  spot: [0.24, '#F07FC4', '#8C6BEA', '#FFD84D'],
};
/** The colours of the tools on this background: the usual one where it can be seen, or else the next that can. */
export function toolTones(back: string): Record<string, string> {
  const dark = inkOn(back) === '#FFFFFF';
  const out: Record<string, string> = { '--t-ink': dark ? '#F6F0E2' : '#2A2442', '--t-arrow': dark ? '#FFFFFF' : '#2A2442' };
  for (const [name, [need, ...from]] of Object.entries(STUFF)) out[`--t-${name}`] = from.find((c) => apart(c, back) >= need) ?? from.reduce((a, b) => (apart(b, back) > apart(a, back) ? b : a));
  // Pale paper on a pale background gets an outline.
  for (const name of ['yellow', 'paper', 'slip']) out[`--t-${name}-edge`] = apart(out[`--t-${name}`], back) < 0.2 ? '#1B143059' : 'transparent';
  out['--t-plastic-on'] = contrast(out['--t-plastic'], '#FFFFFF') > 2.6 ? '#FFFFFF' : '#2A2442';
  return out;
}

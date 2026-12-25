import { measureAgain, setMeasure } from '../shared/doc';
import { flagsAt } from '../shared/format';
import type { Mark } from '../shared/model';
import { boldOf, DEFAULT_FONT, HAND_FONT, LINE_HEIGHT, NEW_FONT } from '../shared/style';

export const family = (font: string) => `'${font}', sans-serif`;

const ctx = document.createElement('canvas').getContext('2d')!;
const cache = new Map<string, { w: number; h: number }>();

/** Wraps like the browser and Penpot do: at spaces, and inside a word only when it is too long. */
export function measureText(text: string, size: number, bold: boolean, maxWidth: number, font: string, runs?: Mark[]) {
  const key = `${runs?.length ? JSON.stringify(runs) : ''}|${font}|${size}|${bold}|${maxWidth}|${text}`;
  const known = cache.get(key);
  if (known) return known;
  const use = (b: boolean, i: boolean) => { ctx.font = `${i ? 'italic ' : ''}${b ? boldOf(font) : 400} ${size}px ${family(font)}`; };
  use(bold, false);
  const plain = (s: string) => ctx.measureText(s).width;
  // `at` is where `s` starts in the text. Only looked at when parts of it are formatted.
  const width = !runs?.length ? plain : (s: string, at = 0) => {
    let sum = 0;
    for (let i = 0; i < s.length;) {
      const f = flagsAt(runs, at + i);
      let k = i + 1;
      while (k < s.length && !!flagsAt(runs, at + k).b === !!f.b && !!flagsAt(runs, at + k).i === !!f.i) k++;
      use(bold || !!f.b, !!f.i);
      sum += plain(s.slice(i, k));
      i = k;
    }
    return sum;
  };
  let lines = 0;
  let widest = 0;
  let start = 0;
  for (const paragraph of text.split('\n')) {
    let line = '';
    let from = start;
    start += paragraph.length + 1;
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (width((line + word).trimEnd(), from) <= maxWidth) {
        line += word;
        continue;
      }
      if (line) {
        widest = Math.max(widest, width(line.trimEnd(), from));
        lines++;
      }
      from += line.length;
      line = '';
      for (const char of word) {
        if (line && width(line + char, from) > maxWidth) {
          widest = maxWidth;
          lines++;
          from += line.length;
          line = '';
        }
        line += char;
      }
    }
    widest = Math.max(widest, width(line.trimEnd(), from));
    lines++;
  }
  const result = { w: Math.min(widest, maxWidth), h: lines * size * LINE_HEIGHT };
  if (cache.size > 20000) cache.clear();
  cache.set(key, result);
  return result;
}

/** The same lines the text falls into, for painting it. */
export function wrap(text: string, size: number, bold: boolean, maxWidth: number, font: string): string[] {
  ctx.font = `${bold ? boldOf(font) : 400} ${size}px ${family(font)}`;
  const fits = (s: string) => ctx.measureText(s.trimEnd()).width <= maxWidth;
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (fits(line + word)) { line += word; continue; }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && !fits(line + char)) { lines.push(line); line = ''; }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Text decides the size of every note, so a font has to be loaded before it is used. */
export async function loadFont(font: string) {
  await Promise.all([400, boldOf(font)].flatMap((w) => ['', 'italic '].map((i) => document.fonts.load(`${i}${w} 16px ${family(font)}`)))).catch(() => {});
  cache.clear();
  measureAgain();
}

export async function loadFonts() {
  await Promise.all([DEFAULT_FONT, NEW_FONT, HAND_FONT].map(loadFont));
  setMeasure(measureText);
}

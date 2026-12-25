import type { Align, BoardNode, Mark } from './model';

export const STYLES = ['b', 'i', 'u', 's'] as const;
export type Style = (typeof STYLES)[number];
export interface Line { text: string; align: Align; runs: Mark[] }

/** Splits text into lines, each with its own alignment and the formatted stretches inside it. */
export function linesOf(text: string, n: Pick<BoardNode, 'marks' | 'aligns'>, align: Align, title: boolean): Line[] {
  let at = 0;
  const parts = text.split('\n');
  return parts.map((line, i) => {
    const from = at;
    at += line.length + 1;
    const runs = title && i === 0 && parts.length > 1
      ? merge(line.length, (k) => ({ ...flagsAt(n.marks, from + k), b: true }))
      : (n.marks ?? [])
        .map((m) => ({ ...m, from: Math.max(0, m.from - from), to: Math.min(line.length, m.to - from) }))
        .filter((m) => m.from < m.to);
    return { text: line, align: n.aligns?.[i] ?? align, runs };
  });
}

type Flags = Partial<Record<Style, boolean>>;
export function flagsAt(marks: Mark[] | undefined, at: number): Flags {
  const m = marks?.find((q) => q.from <= at && at < q.to);
  return m ? { b: m.b, i: m.i, u: m.u, s: m.s } : {};
}

const same = (a: Flags, b: Flags) => STYLES.every((k) => !!a[k] === !!b[k]);

/** Turns formatting per character into as few stretches as possible. */
export function merge(length: number, flags: (at: number) => Flags): Mark[] {
  const out: Mark[] = [];
  for (let i = 0; i < length; i++) {
    const f = flags(i);
    const last = out.at(-1);
    if (last && last.to === i && same(last, f)) last.to = i + 1;
    else if (STYLES.some((k) => f[k])) out.push({ from: i, to: i + 1, ...Object.fromEntries(STYLES.filter((k) => f[k]).map((k) => [k, true])) });
  }
  return out;
}

/** What a finished edit means for a note. `marks` say for every character whether it is really bold. */
export function fromLines(lines: Line[], boldByDefault: boolean, alignByDefault: Align, before: BoardNode): Partial<BoardNode> {
  const text = lines.map((l) => l.text).join('\n');
  let at = 0;
  const all: Mark[] = [];
  for (const l of lines) {
    all.push(...l.runs.map((r) => ({ ...r, from: r.from + at, to: r.to + at })));
    at += l.text.length + 1;
  }
  const letters = [...text].flatMap((c, i) => (c.trim() ? [i] : []));
  const bold = letters.filter((i) => flagsAt(all, i).b).length;
  let base = before.bold;
  if (letters.length) {
    if (bold === letters.length) base = boldByDefault ? undefined : true;
    else if (bold || boldByDefault) base = false;
    else base = before.bold === false ? false : undefined;
  }
  const drawnBold = base ?? boldByDefault;
  const marks = merge(text.length, (i) => ({ ...flagsAt(all, i), ...(drawnBold && { b: false }) }));
  const written = lines.filter((l) => l.text.trim());
  const aligns = new Set((written.length ? written : lines).map((l) => l.align));
  const one = aligns.size === 1 ? [...aligns][0] : null;
  return {
    text,
    bold: base,
    marks: marks.length ? marks : undefined,
    align: one ? (one === alignByDefault ? undefined : one) : before.align,
    aligns: one ? undefined : lines.map((l) => l.align),
  };
}

/** Keeps formatting on the right words when the text was changed somewhere else, such as on the Penpot page. */
export function remark(n: BoardNode, text: string): Partial<BoardNode> {
  if (!n.marks && !n.aligns) return {};
  const old = n.text;
  const max = Math.min(old.length, text.length);
  let head = 0;
  while (head < max && old[head] === text[head]) head++;
  let tail = 0;
  while (tail < max - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  // "one two three" to "one three" looks like "two t" or "t" was removed. Prefer whole words.
  const longer = old.length > text.length ? old : text;
  const gap = Math.abs(old.length - text.length);
  if (head + tail === max) {
    let back = 0;
    while (back < head && longer[head - 1 - back] === longer[head - 1 - back + gap] && /\S/.test(longer[head - 1 - back])) back++;
    if (back === head || /\s/.test(longer[head - 1 - back])) {
      head -= back;
      tail += back;
    }
  }
  const marks = merge(text.length, (i) => {
    if (i < head) return flagsAt(n.marks, i);
    if (i >= text.length - tail) return flagsAt(n.marks, i - text.length + old.length);
    // New letters look like the ones they were typed after.
    return head ? flagsAt(n.marks, head - 1) : {};
  });
  const [was, now] = [old.split('\n').length, text.split('\n').length];
  const line = text.slice(0, head).split('\n').length - 1;
  const aligns = n.aligns && (was === now ? n.aligns
    : Array.from({ length: now }, (_, i) => n.aligns![i <= line ? i : Math.max(line, i - now + was)] ?? n.aligns!.at(-1)!));
  return { marks: marks.length ? marks : undefined, aligns };
}

/** Switches a style on or off for the whole note. */
export function toggleAll(n: BoardNode, style: Style, boldByDefault: boolean): Partial<BoardNode> {
  if (style === 'b') {
    const now = n.bold ?? boldByDefault;
    const strip = merge(n.text.length, (i) => ({ ...flagsAt(n.marks, i), b: false }));
    return { bold: !now, marks: strip.length ? strip : undefined };
  }
  const on = !hasAll(n, style);
  // Underline and strikethrough exclude each other, because Penpot can only draw one.
  const other = style === 'u' ? 's' : style === 's' ? 'u' : null;
  const marks = merge(n.text.length, (i) => ({ ...flagsAt(n.marks, i), ...(on && other && { [other]: false }), [style]: on }));
  return { marks: marks.length ? marks : undefined };
}

export const hasAll = (n: BoardNode, style: Style) =>
  !!n.text.trim() && [...n.text].every((c, i) => !c.trim() || !!flagsAt(n.marks, i)[style]);

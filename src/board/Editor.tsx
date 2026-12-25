import { useLayoutEffect, useRef } from 'react';
import { inMindMap, lookOf, update, usualLook, promptOf } from '../shared/doc';
import { flagsAt, fromLines, linesOf, merge, type Line, type Style } from '../shared/format';
import type { Align } from '../shared/model';
import * as act from './actions';
import { openFind } from './Find';
import { commit, get, set, useBoard } from './store';

const TAGS: Record<Style, string> = { b: 'b', i: 'i', u: 'u', s: 's' };
const BLOCKS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3']);

/** The formatted text as elements: one block per line, so each can be aligned. */
export function toElements(line: Line): HTMLElement {
  const div = document.createElement('div');
  div.style.textAlign = line.align;
  let at = 0;
  const add = (text: string, wrap: Style[]) => {
    if (!text) return;
    const node = wrap.reduce<Node>((inner, k) => {
      const el = document.createElement(TAGS[k]);
      el.append(inner);
      return el;
    }, document.createTextNode(text));
    div.append(node);
  };
  for (const r of line.runs) {
    add(line.text.slice(at, r.from), []);
    add(line.text.slice(r.from, r.to), (Object.keys(TAGS) as Style[]).filter((k) => r[k]));
    at = r.to;
  }
  add(line.text.slice(at), []);
  if (!line.text) div.append(document.createElement('br'));
  return div;
}

/** Reads the editor back into lines, whatever elements the browser made while typing and pasting. */
export function readLines(root: HTMLElement): Line[] {
  const lines: { text: string; align: Align; flags: ReturnType<typeof flagsAt>[] }[] = [];
  const alignOf = (el: HTMLElement): Align => {
    const a = getComputedStyle(el).textAlign;
    return a === 'center' || a === 'right' ? a : a === 'end' ? 'right' : 'left';
  };
  let open = false;
  const start = (el: HTMLElement) => { lines.push({ text: '', align: alignOf(el), flags: [] }); open = true; };
  const walk = (el: HTMLElement) => {
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.textContent ?? '').replace(/ /g, ' ');
        if (!text) continue;
        if (!open) start(el);
        const css = getComputedStyle(el);
        const flags: ReturnType<typeof flagsAt> = { b: Number(css.fontWeight) >= 600, i: css.fontStyle === 'italic' };
        // Underlines are drawn by the element that has them, not inherited.
        for (let p: HTMLElement | null = el; p && p !== root.parentElement; p = p.parentElement) {
          const line = getComputedStyle(p).textDecorationLine;
          if (line.includes('underline')) flags.u = true;
          if (line.includes('line-through')) flags.s = true;
        }
        for (const [i, piece] of text.split('\n').entries()) {
          if (i) start(el);
          const now = lines.at(-1)!;
          now.text += piece;
          for (let k = 0; k < piece.length; k++) now.flags.push(flags);
        }
      } else if (child instanceof HTMLElement) {
        if (child.tagName === 'BR') {
          if (!open) start(el);
          // The last break in a block only holds the line open.
          if (child.nextSibling) start(el);
        } else if (BLOCKS.has(child.tagName)) {
          open = false;
          const before = lines.length;
          walk(child);
          if (lines.length === before) start(child);
          open = false;
        } else walk(child);
      }
    }
  };
  walk(root);
  if (!lines.length) start(root);
  return lines.map((l) => ({ text: l.text, align: l.align, runs: merge(l.text.length, (i) => l.flags[i]) }));
}

const oneLine = (id: string) => {
  const { doc } = get();
  return doc.nodes[id]?.kind === 'section' || (doc.nodes[id]?.kind === 'topic' && inMindMap(doc, id));
};

/** Runs a formatting command on what is selected in the open editor. */
export function command(name: 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'justifyLeft' | 'justifyCenter' | 'justifyRight') {
  // Penpot can only draw one of these two at a time.
  const other = name === 'underline' ? 'strikeThrough' : name === 'strikeThrough' ? 'underline' : null;
  if (other && document.queryCommandState(other)) document.execCommand(other);
  document.execCommand(name);
}

export function NodeEditor({ id }: { id: string }) {
  const prompt = useBoard((s) => !!s.editing?.prompt);
  const ref = useRef<HTMLDivElement>(null);
  const quiet = useRef(!!get().editing?.fresh || !!get().editing?.prompt);

  const save = () => {
    const el = ref.current!;
    const { doc } = get();
    const n = doc.nodes[id];
    if (!n) return;
    const lines = readLines(el);
    if (!lines.some((l) => l.text) && !el.querySelector('div')) reset([{ text: '', align: lines[0].align, runs: [] }]);
    el.toggleAttribute('data-empty', !lines.some((l) => l.text));
    const usual = usualLook(doc, id);
    commit(update(doc, id, fromLines(lines, usual.bold, usual.align, n)), quiet.current);
    quiet.current = true;
  };

  const reset = (lines: Line[], all = false) => {
    const el = ref.current!;
    el.replaceChildren(...lines.map(toElements));
    const range = document.createRange();
    range.selectNodeContents(all ? el : el.lastElementChild!);
    if (!all) range.collapse(!lines.at(-1)!.text);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  };

  useLayoutEffect(() => {
    const el = ref.current!;
    const { doc, editing } = get();
    const n = doc.nodes[id];
    el.focus({ preventScroll: true });
    document.execCommand('defaultParagraphSeparator', false, 'div');
    document.execCommand('styleWithCSS', false, 'false');
    // What stands there only as a start is selected, so typing replaces it.
    const all = n.text === 'Main idea' || (n.kind === 'color' && n.text === n.hex);
    reset(linesOf(n.text, n, lookOf(doc, id).align, false), all);
    el.toggleAttribute('data-empty', !n.text);
    if (editing?.seed) {
      const { seed } = editing;
      set({ editing: { ...editing, seed: undefined } });
      document.execCommand('insertText', false, (/\S$/.test(n.text) && !all ? ' ' : '') + seed);
    }
  }, []);

  return (
    <div
      ref={ref}
      className={`words${prompt ? ' as-tip' : ''}`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline
      aria-label="Text"
      spellCheck={false}
      data-placeholder={prompt ? 'Write the placeholder' : get().doc.nodes[id] && promptOf(get().doc.nodes[id])}
      onInput={save}
      onPaste={(e) => {
        // Plain text only: styles from other apps rarely fit.
        e.preventDefault();
        e.stopPropagation();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'));
      }}
      onDrop={(e) => e.preventDefault()}
      onBlur={() => { if (get().editing?.id === id && document.hasFocus()) act.finish(); }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        const mod = e.metaKey || e.ctrlKey;
        const run = mod && !e.altKey ? COMMANDS[(e.shiftKey ? 'shift+' : '') + e.key.toLowerCase()] : undefined;
        if (mod && !e.shiftKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          act.finish();
          openFind();
        } else if (run) {
          e.preventDefault();
          if (get().doc.nodes[id].kind !== 'section') command(run);
        } else if (mod && e.shiftKey && (e.key === '>' || e.key === '<' || e.key === '.' || e.key === ',')) {
          e.preventDefault();
          act.nextSize(e.key === '>' || e.key === '.' ? 1 : -1);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          if (e.shiftKey) act.outdent(id);
          else act.child(id);
        } else if (e.key === 'Enter' && mod) {
          e.preventDefault();
          if (e.shiftKey) act.extend('ArrowDown', id);
          else act.beside(id);
        } else if (mod && e.key.startsWith('Arrow') && !get().doc.nodes[id]?.text) {
          // In an empty one there is no text to move through, so a row or a flow can be laid out in one go.
          e.preventDefault();
          act.extend(e.key as 'ArrowLeft', id);
        } else if (e.key === 'Enter' && !e.shiftKey && oneLine(id)) {
          // Mind maps read like an outline: Enter is the next idea, and Enter on an empty one stops.
          e.preventDefault();
          if (get().doc.nodes[id].kind !== 'topic') act.finish();
          else if (get().doc.nodes[id].text.trim()) act.beside(id);
          else act.finish(true);
        } else if (e.key === 'Escape') act.finish(true);
      }}
    />
  );
}

export const COMMANDS: Record<string, Parameters<typeof command>[0]> = {
  b: 'bold', i: 'italic', u: 'underline', 'shift+x': 'strikeThrough', 'shift+l': 'justifyLeft', 'shift+e': 'justifyCenter', 'shift+r': 'justifyRight',
};

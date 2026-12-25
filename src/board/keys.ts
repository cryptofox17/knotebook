import type { Kind } from '../shared/model';
import { STICKER_NAMES } from '../shared/stickers';
import { COLORS } from '../shared/style';
import * as act from './actions';
import { holdSpace } from './Board';
import { pointer, track } from './landing';
import { fitBoard, glideTo, toWorld, zoomBy } from './camera';
import { parseColors } from '../shared/color';
import { parseLinks } from '../shared/links';
import { closeFind, openFind } from './Find';
import { newBlank } from './Home';
import { turnBy, turnTo } from './Notebook';
import { goBack, goHome, openSettings, setFocusMode, shrink } from './host';
import { addImages, addImageUrl, chooseImages } from './images';
import { addLinks, expandVideo, isVideo, useLink } from './links';
import { pauseOrGo, stopVideo } from './Player';
import { importFiles } from './own';
import { useWidget } from './tools';
import { isWidget } from '../shared/model';
import { freshDrop, get, notify, redo, select, set, undo, visibleIds, type Pen } from './store';

export const TOOL_KEYS: Record<string, Kind> = { n: 'note', c: 'card', m: 'topic', r: 'rect', o: 'ellipse', d: 'diamond', t: 'text', s: 'section' };
const FORMAT_KEYS: Record<string, () => void> = {
  b: () => act.format('b'), i: () => act.format('i'), u: () => act.format('u'), 'shift+x': () => act.format('s'),
  'shift+l': () => act.align('left'), 'shift+e': () => act.align('center'), 'shift+r': () => act.align('right'),
};

const typing = (e: Event) => (e.target as HTMLElement).closest?.('input, textarea, [contenteditable]');

let explained = false;
export function usePencil(change: Partial<Pen>) {
  const s = get();
  if (s.tool !== 'sketch') act.startBatch();
  select([]);
  set({ tool: 'sketch', stamp: null, pill: false, pen: { ...s.pen, ...change } });
  if (change.shapes && !explained) {
    explained = true;
    notify('Draw a rough box, circle or diamond. Draw around notes to group them, or from one to another to connect them.');
  }
}

/** Opens the menu from the keyboard, next to the selection or at the cursor. */
export function openMenu() {
  const s = get();
  const id = [...s.selection][0];
  const n = id && s.doc.nodes[id];
  const c = s.camera;
  const x = n ? (n.x + n.w) * c.z + c.x + 12 : pointer.x;
  const y = n ? n.y * c.z + c.y : pointer.y;
  act.finish();
  set({ pill: false, menu: { x, y, at: toWorld(pointer.x, pointer.y), on: s.edge ? 'edge' : n ? 'nodes' : 'board' } });
}

/** A letter key that is down, and the thing it just put on the board. */
let held: { key: string; id: string; exact: boolean; timer: number } | null = null;
/** The key that started stamping, until it comes up. Its repeats mean nothing. */
let spent = '';
const LONG_PRESS = 320;

function press(key: string, kind: Kind) {
  const made = act.put(kind);
  held = { key, ...made, timer: window.setTimeout(() => {
    if (!held) return;
    spent = held.key;
    act.holdToStamp(held.id, held.exact);
    held = null;
  }, LONG_PRESS) };
}

/** It was a tap: start typing. `seed` is a letter that came before the key was up, when typing fast. */
function tapped(seed?: string) {
  if (!held) return;
  const { id, exact, timer } = held;
  clearTimeout(timer);
  held = null;
  act.writeIn(id, !exact, seed);
}

export function listen() {
  window.addEventListener('pointerdown', () => tapped(), true);
  window.addEventListener('pointermove', track, true);
  // Where the browser has it, this one comes without waiting for the next frame, which matters mid-movement.
  window.addEventListener('pointerrawupdate', track as EventListener, true);

  // A line that was started keeps doing what it started as, so Shift only counts between lines.
  let pressed = false;
  const rub = (e: KeyboardEvent | PointerEvent) => { if (!pressed && get().rubbing !== e.shiftKey) set({ rubbing: e.shiftKey }); };
  window.addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => { pressed = false; rub(e); }, true);
  window.addEventListener('pointermove', rub, true);
  window.addEventListener('keydown', rub, true);
  window.addEventListener('keyup', rub, true);

  window.addEventListener('keydown', (e) => {
    const s = get();
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const stop = () => e.preventDefault();
    if (s.ready && !s.boardId && !mod && !typing(e)) {
      // The first page: the same key goes back, and the arrows find the boards.
      if (e.key === 'Escape' || key === 'h' || key === 'b') { stop(); if (!e.repeat) goBack(); }
      else if (key === 'n') { stop(); if (!e.repeat) newBlank(); }
      else if (/^[1-9]$/.test(e.key)) {
        turnTo(+e.key - 1);
      }
      else if (e.target === document.body && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { stop(); turnBy(e.key === 'ArrowRight' ? 1 : -1); }
      else if (e.target === document.body && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { stop(); document.querySelector<HTMLElement>('.nb-page:not([inert]) :is(.board-row[tabindex="0"], .shelf button)')?.focus({ preventScroll: true }); }
    }
    if (!s.boardId || s.mode !== 'full' || e.isComposing) return;
    if (s.help && !['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) {
      // Trying one closes the sheet and does it.
      set({ help: false });
      if (e.key === 'Escape' || e.key === '?') { stop(); return; }
    }
    if (s.settings) { if (e.key === 'Escape') { stop(); set({ settings: false }); } return; }
    if (mod && key === 'k') { stop(); if (s.menu) set({ menu: null }); else openMenu(); return; }
    if (s.theater) {
      // Watching: only what belongs to that.
      if (e.key === 'Escape' || e.key === 'Enter') { stop(); set({ theater: false }); }
      else if (e.key === ' ' && !e.repeat) { stop(); pauseOrGo(); }
      else if (!mod) stop();
      return;
    }
    if (mod && key === 'f' && !e.shiftKey) { stop(); openFind(); return; }
    if (e.repeat && (key === spent || key === held?.key)) { stop(); return; }
    if (held) {
      const letter = e.key.length === 1 && !mod;
      if (letter || e.key === 'Escape') stop();
      tapped(letter ? e.key : undefined);
      if (e.key === 'Escape') act.finish(true);
      if (letter || e.key === 'Escape' || e.key === 'Shift') return;
    }
    if (typing(e) || s.menu) return;
    if (s.stamp && !mod && !e.altKey) {
      const color = COLORS[Number(/^(?:Digit|Numpad)([1-8])$/.exec(e.code)?.[1]) - 1];
      const kind = TOOL_KEYS[key];
      const sticker = s.stamp.kind === 'sticker';
      if (key === 'x') { stop(); if (e.repeat) return; if (sticker) act.stampHere(); else { act.endBatch(); select([]); act.stickerKey(); } return; }
      if (sticker && color && !e.shiftKey) { stop(); act.stampSticker(STICKER_NAMES[COLORS.indexOf(color)]); return; }
      if (e.key === ' ') { stop(); if (!e.repeat) act.stampHere(); return; }
      if (e.key === 'Tab') { stop(); act.nextColor(e.shiftKey ? -1 : 1); return; }
      if (e.key.startsWith('Arrow')) { stop(); act.moveStamp(e.key as 'ArrowLeft', e.shiftKey); return; }
      if (e.key === 'Enter') { stop(); act.endBatch(); act.write(); return; }
      if (color && !e.shiftKey) { stop(); act.stampColor(color); return; }
      // The same letter again drops one too, another letter changes the type.
      if (kind && !e.repeat) { stop(); if (kind === s.stamp.kind) act.stampHere(); else act.holdKind(kind); return; }
    }
    if (s.gallery) { if (e.key === 'Escape') set({ gallery: null }); return; }
    const one = s.selection.size === 1 ? [...s.selection][0] : null;

    if (mod) {
      const format = !e.altKey && s.selection.size ? FORMAT_KEYS[(e.shiftKey ? 'shift+' : '') + key] : undefined;
      if (format) { stop(); format(); return; }
      if (e.shiftKey && s.selection.size && ['>', '<', '.', ','].includes(e.key)) { stop(); act.nextSize(e.key === '>' || e.key === '.' ? 1 : -1); return; }
      if (key === 'z') { stop(); if (e.shiftKey) redo(); else undo(); }
      else if (key === 'y') { stop(); redo(); }
      else if (key === 'a') { stop(); select(visibleIds(s.doc)); }
      else if (key === 'd') { stop(); act.duplicate(); }
      else if (key === 'g') { stop(); if (e.shiftKey) act.ungroup(); else act.group(); }
      else if (e.key === 'Enter') { stop(); if (one) { if (e.shiftKey) act.extend('ArrowDown', one); else act.beside(one); } }
      else if (e.key.startsWith('Arrow')) { stop(); if (one) act.extend(e.key as 'ArrowLeft', one); }
      else if (key === '/') { stop(); if (one) act.collapse(one); }
      else if (key === '0') { stop(); const p = toWorld(innerWidth / 2, innerHeight / 2); glideTo({ z: 1, x: innerWidth / 2 - p.x, y: innerHeight / 2 - p.y }); }
      else if (key === '=' || key === '+') { stop(); zoomBy(1.25); }
      else if (key === '-') { stop(); zoomBy(0.8); }
      else if (key === '.') { stop(); shrink(); }
      return;
    }
    if ((e.key === ' ' || e.key === 'Enter') && one && isWidget(s.doc.nodes[one].kind)) { stop(); if (!e.repeat) useWidget(one); return; }
    if (e.key === ' ' && one && s.doc.nodes[one].kind === 'web') { stop(); if (!e.repeat) useLink(one); return; }
    if (e.key === ' ') { stop(); if (!e.repeat) holdSpace(true); return; }
    if (e.key === 'Escape' && s.find) { closeFind(); return; }
    // First whatever is in hand or selected is put away. Only then does it stop the video.
    if (e.key === 'Escape' && s.playing && s.tool === 'select' && !s.stamp && !s.linking && !s.edge && ![...s.selection].some((id) => id !== s.playing)) { stopVideo(); return; }
    if (e.key === 'Enter' && !mod && one && isVideo(one)) { stop(); expandVideo(one); return; }
    if (s.linking && (e.key === 'Escape' || e.key === 'Enter')) {
      stop();
      if (e.key === 'Enter') act.endLink();
      else { select([s.linking]); set({ linking: null, notice: null }); }
      return;
    }
    if (e.key === 'Escape' && (s.stamp || s.tool === 'sketch')) { act.endPencil(); return; }
    if (e.key === 'Escape' && one && s.doc.nodes[one].on) { select([s.doc.nodes[one].on!]); set({ pill: false }); return; }
    if (e.key === 'Escape') { set({ tool: 'select', edge: null, help: false, pill: false }); if (s.tool === 'select') select([]); return; }
    // Buttons keep their own Enter and Tab unless something on the board is selected.
    if (!s.selection.size && !s.edge && (e.target as HTMLElement).closest?.('button') && (e.key === 'Enter' || e.key === 'Tab')) return;
    if (e.key === 'Tab' && s.selection.size && act.stickersIn(s.selection).length === s.selection.size) { stop(); act.nextSticker(e.shiftKey ? -1 : 1); return; }
    if (e.key === 'Tab' && act.rolls()) { stop(); act.roll(e.shiftKey); return; }
    if (e.key === '#' && one && s.doc.nodes[one].kind === 'color') { stop(); act.edit(one, { seed: '#' }); return; }
    // Right after dropping something, Tab decides what it is. Once it has text, Tab goes on from it.
    if (e.key === 'Tab' && freshDrop(s)) { stop(); act.turn(e.shiftKey ? -1 : 1); return; }
    if (e.key === 'Tab' && s.selection.size) { stop(); if (one) { if (e.shiftKey) act.outdent(one); else act.child(one); } return; }
    if (e.key === 'Enter' && s.edge) { stop(); act.editEdge(s.edge); return; }
    if (e.key === 'Enter' || e.key === 'F2') { stop(); act.write(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { stop(); act.remove(); return; }
    if (e.key.startsWith('Arrow')) {
      stop();
      set({ pill: false });
      const [x, y] = [e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0];
      if (e.altKey && e.shiftKey) act.stretch(x * 20, y * 20);
      else if (e.altKey) act.nudge(x * 20, y * 20);
      else act.walk(e.key as 'ArrowLeft', e.shiftKey);
      return;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (e.altKey) {
      const kind = digit && act.TURN_INTO[+digit - 1];
      if (kind && s.selection.size) { stop(); act.reshape(kind); }
      return;
    }
    if (e.shiftKey && digit === '1') { stop(); fitBoard(true); return; }
    const color = digit && COLORS[+digit - 1];
    if (color && !e.shiftKey) {
      stop();
      if (e.repeat || s.tool === 'sketch') return;
      act.toss(color);
      return;
    }
    if (e.key === '?') set({ help: !s.help });
    else if (e.key === '/') { stop(); openMenu(); }
    else if (key === 'v') { if (s.stamp || s.tool === 'sketch') act.endPencil(); else set({ tool: 'select' }); }
    else if (key === 'f') setFocusMode(!s.focus);
    else if (key === 'h' || key === 'b') { stop(); if (!e.repeat) goHome(); }
    else if (key === ',') { stop(); openSettings(); }
    else if (key === 'k') { stop(); act.newColor(); }
    else if (key === 'x') { stop(); if (!e.repeat) act.stickerKey(); }
    else if (key === 'a') { stop(); act.newWidget('timer'); }
    else if (key === 'g') { stop(); act.newWidget('dice'); }
    else if (key === 'i') { stop(); chooseImages(); }
    else if (key === 'p') usePencil({ erase: false, shapes: false });
    else if (key === 'w') usePencil({ erase: false, shapes: true });
    else if (key === 'e') usePencil({ erase: true });
    else if (key === 'l') { if (s.edge) act.flip(s.edge); else act.startLink(); }
    else if (TOOL_KEYS[key] && !e.repeat) {
      // No tool to pick first: it is there at once. Let go to type, hold on to stamp.
      stop();
      press(key, TOOL_KEYS[key]);
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') holdSpace(false);
    if (e.key.toLowerCase() === spent) spent = '';
    if (e.key.toLowerCase() === held?.key) tapped();
  });
  window.addEventListener('blur', () => {
    holdSpace(false);
    spent = '';
    tapped();
    set({ rubbing: false });
  });

  const usable = (e: Event) => !typing(e) && !!get().boardId && get().mode === 'full';
  window.addEventListener('copy', (e) => { if (usable(e) && act.copy(e.clipboardData)) e.preventDefault(); });
  window.addEventListener('cut', (e) => {
    if (!usable(e) || !act.copy(e.clipboardData)) return;
    e.preventDefault();
    act.remove();
  });
  // Whatever comes in, the board finds out what it is: a picture, colours, or text.
  const pictures = (data: DataTransfer | null | undefined) => [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  const address = (text: string) => (/^https?:\/\/\S+\.(?:png|jpe?g|webp|gif|svg|avif)(?:[?#]\S*)?$/i.test(text.trim()) ? text.trim() : null);

  window.addEventListener('paste', (e) => {
    if (!usable(e)) return;
    const files = pictures(e.clipboardData);
    if (files.length) { e.preventDefault(); void addImages(files); return; }
    const text = e.clipboardData?.getData('text/plain');
    if (!text?.trim()) return;
    e.preventDefault();
    const url = address(text);
    if (url) { void addImageUrl(url); return; }
    const p = toWorld(pointer.x, pointer.y);
    act.pasteText(text, p.x, p.y);
  });

  const over = (on: boolean) => document.body.classList.toggle('dropping', on);
  // The first page takes templates only. Without this the browser would open the file in place of the board.
  const home = () => get().ready && !get().boardId;
  window.addEventListener('dragover', (e) => { if (usable(e) || (home() && e.dataTransfer?.types.includes('Files'))) { e.preventDefault(); over(true); } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) over(false); });
  window.addEventListener('drop', (e) => {
    over(false);
    const templates = [...(e.dataTransfer?.files ?? [])].filter((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
    if (home() || (usable(e) && get().gallery)) { e.preventDefault(); if (templates.length) void importFiles(templates); return; }
    if (!usable(e)) return;
    e.preventDefault();
    if (templates.length) { const p = toWorld(e.clientX, e.clientY); return void importFiles(templates, p); }
    const at = toWorld(e.clientX, e.clientY);
    const files = pictures(e.dataTransfer);
    if (files.length) return void addImages(files, at);
    const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '';
    // A picture dragged out of a web page comes with a piece of that page.
    const inside = /<img[^>]+src=["']([^"']+)/i.exec(e.dataTransfer?.getData('text/html') ?? '')?.[1]?.replace(/&amp;/g, '&');
    const url = inside?.startsWith('http') ? inside : address(text);
    if (url) return void addImageUrl(url, at);
    const colors = parseColors(text);
    const links = parseLinks(text);
    if (colors) act.addColors(colors, at);
    else if (links) addLinks(links, at);
    else if (text.trim()) act.pasteText(text, at.x, at.y);
  });
}

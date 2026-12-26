import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { childMap, colorOf, covered, depthOf, drop, dropIntent, duplicate, inkInside, isNameless, isWaiting, lookOf, movingSet, penLine, pickUp, promptOf, setLabel, shownText, sketchSize, subtree, TEXT_START, thumbHeight, tonesOf, update } from '../shared/doc';
import { linesOf } from '../shared/format';
import { hostOf, youtube, youtubePicture } from '../shared/links';
import { contains, curvePath, linkCurve, overlaps, penPath, smoothLine, unionRect } from '../shared/geometry';
import { type BoardDoc, type BoardNode, isMark, isSilent, isWidget, type PenStroke, type Rect } from '../shared/model';
import { DiceView, TimerView } from './Widgets';
import { cameOutOf } from './Home';
import { themeOf } from './host';
import { lift, scratch } from './sound';
import { useWidget } from './tools';
import { boldOf, COLORS, DEFAULT_COLOR, FREE_LINK, gridOf, linesLook, look, matOf, PALETTE, patternOf } from '../shared/style';
import * as act from './actions';
import { calm, lieOn, pan, toWorld, zoomAt } from './camera';
import { NodeEditor } from './Editor';
import { alwaysReal, look as lookAround, MANY, near, paint, type Scene, strokeAt, under, type View } from './far';
import { Sticker } from './items';
import { moved, park } from './landing';
import { expandVideo, isVideo, openLink, useLink } from './links';
import { family } from './measure';
import { pauseOrGo, video } from './Player';
import { drawFresh, hold, onMotion, rectOf, registerLink, registerNode, resetMotion, sync, type LinkView } from './motion';
import { commit, get, select, set, useBoard, visibleIds } from './store';

const DRAG_AFTER = 4;
/** Holding still this long at the end of a pencil line turns it into the shape it looks like. */
const HOLD_TO_SNAP = 450;

type Gesture =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'marquee'; from: { x: number; y: number }; keep: ReadonlySet<string> }
  | { kind: 'press'; id: string; sx: number; sy: number; toggled: boolean; again: boolean; film: boolean }
  | { kind: 'drag'; ids: string[]; moving: ReadonlySet<string>; from: { x: number; y: number }; over: string | null; copied: boolean }
  | { kind: 'connect'; id: string; dot: string; sx: number; sy: number; moved: boolean; over: string | null }
  | { kind: 'area'; from: { x: number; y: number } }
  | { kind: 'draw'; raw: { x: number; y: number }[]; timer: number; snapped: { run: () => void; x: number; y: number } | null }
  | { kind: 'erase'; done: boolean }
  | { kind: 'resize'; id: string; from: { x: number; y: number }; w: number; h: number; before: BoardDoc };

/** Topmost node under a point. Sections only count when asked for. */
function nodeAt(x: number, y: number, skip?: (id: string) => boolean): string | null {
  const { doc } = get();
  return visibleIds(doc).findLast((id) => {
    if (skip?.(id) || doc.nodes[id].kind === 'section' || isMark(doc.nodes[id].kind)) return false;
    const r = rectOf(id);
    return !!r && contains(r, x, y);
  }) ?? null;
}

export function Board() {
  const doc = useBoard((s) => s.doc);
  const boardId = useBoard((s) => s.boardId);
  const mat = useBoard((s) => matOf(s.doc, s.prefs, themeOf(s)));
  const pattern = useBoard((s) => patternOf(s.doc, s.prefs, mat));
  const lines = useBoard((s) => gridOf(s.doc, s.prefs));
  const selection = useBoard((s) => s.selection);
  const edge = useBoard((s) => s.edge);
  const editing = useBoard((s) => s.editing);
  const tool = useBoard((s) => s.tool);

  const root = useRef<HTMLDivElement>(null);
  /** The board as it is painted from far away, to find what is under the mouse. */
  const painted = useRef<Omit<Scene, 'real' | 'selection' | 'edge' | 'marked' | 'found'> | null>(null);
  /** The thing and the line under the mouse, whether they are on the page or painted. */
  function what(el: HTMLElement, sx: number, sy: number): { id?: string; line?: string } {
    const id = el.closest<HTMLElement>('[data-node]')?.dataset.node;
    const line = el.closest<HTMLElement>('[data-edge]')?.dataset.edge;
    if (id || line || !painted.current) return { id, line };
    const p = toWorld(sx, sy);
    const hit = under(painted.current, p.x, p.y);
    return { id: hit.node, line: hit.edge };
  }
  const ink = useRef<SVGPathElement>(null);
  const pen = useBoard((s) => s.pen);
  const erasing = useBoard((s) => s.pen.erase || s.rubbing);
  const world = useRef<HTMLDivElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const lastBoard = useRef<string | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [wire, setWire] = useState<number[] | null>(null);
  const [target, nowTarget] = useState<{ id: string; kind: 'adopt' | 'link' } | null>(null);
  const setTarget = (next: typeof target) => nowTarget((was) => (was?.id === next?.id && was?.kind === next?.kind ? was : next));
  /** What the section being dragged would take in. */
  const [caught, nowCaught] = useState<ReadonlySet<string>>(new Set());
  /** Told at every step of a drag, though it rarely changes. */
  const setCaught = (next: ReadonlySet<string>) => nowCaught((was) => (was.size === next.size && [...next].every((id) => was.has(id)) ? was : next));
  const [panning, setPanning] = useState(false);

  const finding = useBoard((s) => (s.find?.query.trim() ? s.find : null));
  const linking = useBoard((s) => s.linking);
  const linkFrom = linking ? doc.nodes[linking] : undefined;
  const linkTo = linking && selection.size === 1 && !selection.has(linking) ? doc.nodes[[...selection][0]] : undefined;

  const kids = useMemo(() => childMap(doc), [doc]);
  const visible = useMemo(() => visibleIds(doc), [doc]);
  const links = useMemo<LinkView[]>(() => {
    const shown = new Set(visible);
    return [
      ...visible.filter((id) => doc.nodes[id].parent && doc.nodes[doc.nodes[id].parent!]).map((id) => ({ id: `b.${id}`, from: doc.nodes[id].parent!, to: id, branch: true })),
      ...Object.values(doc.edges).filter((e) => shown.has(e.from) && shown.has(e.to)).map((e) => ({ id: e.id, from: e.from, to: e.to, branch: false })),
    ];
  }, [doc, visible]);

  // Big boards: only what is in sight is on the page, or from far away hardly anything, and the rest is painted.
  const [seen, setSeen] = useState<View | null>(() => lookAround(visible, doc, null));
  const dragging = useBoard((s) => s.dragging);
  const playing = useBoard((s) => s.playing);
  // Another board, or things added to this one: look again before anything is drawn.
  const view = useMemo(() => lookAround(visible, doc, seen), [visible, seen]);
  const latest = useRef({ visible, doc, view });
  latest.current = { visible, doc, view };
  useEffect(() => {
    if (visible.length <= MANY) return;
    let wait = 0;
    const check = () => { wait = 0; const { visible: ids, doc: d, view: was } = latest.current; const next = lookAround(ids, d, was); if (next !== was) setSeen(next); };
    const soon = () => { wait ||= requestAnimationFrame(check); };
    // Something dragged far may bring its company into sight without the view moving.
    let timer = 0;
    if (dragging) timer = window.setInterval(() => setSeen((v) => v && { ...v }), 200);
    const stop = useBoard.subscribe((s, before) => { if (s.camera !== before.camera) soon(); });
    window.addEventListener('resize', soon);
    return () => { stop(); cancelAnimationFrame(wait); clearInterval(timer); window.removeEventListener('resize', soon); };
  }, [visible.length > MANY, dragging]);
  const far = !!view?.far;
  const alone = selection.size === 1 ? [...selection][0] : null;
  const real = useMemo(() => {
    if (!view) return null;
    const keep = new Set([editing?.id, alone, playing, linking].filter((id): id is string => !!id && !!doc.nodes[id]));
    return new Set(visible.filter((id) => {
      const n = doc.nodes[id];
      // What is stuck on something has to stay on top of it.
      return keep.has(id) || (n.on && keep.has(n.on)) || (alwaysReal(n) && near(n, view.area)) || (!view.far && near(n, view.area));
    }));
  }, [view, visible, doc, editing?.id, alone, playing, linking]);
  const shownIds = real ? visible.filter((id) => real.has(id)) : visible;
  const shownLinks = useMemo(() => {
    if (!view) return links;
    if (view.far) return links.filter((l) => l.id === editing?.id);
    // By the box around both ends, so a long line that only passes through is there too.
    return links.filter((l) => {
      const [a, b] = [rectOf(l.from) ?? doc.nodes[l.from], rectOf(l.to) ?? doc.nodes[l.to]];
      return overlaps(unionRect([a, b])!, view.area) || l.id === editing?.id;
    });
  }, [view, links, editing?.id]);
  useLayoutEffect(() => { drawFresh(); if (view) set((s) => ({ inSight: s.inSight + 1 })); }, [shownLinks, real]);

  useEffect(() => resetMotion, []);
  // The whole screen takes the colour of the mat, and what is written on it stays readable.
  useLayoutEffect(() => lieOn(mat), [mat]);
  // It grows out of the frame it was picked from.
  useLayoutEffect(() => {
    const r = cameOutOf();
    if (!r || calm()) return;
    root.current!.animate(
      [{ transform: `translate(${r.x}px, ${r.y}px) scale(${r.width / innerWidth}, ${r.height / innerHeight})`, borderRadius: '40px' }, { transform: 'none', borderRadius: '0' }],
      { duration: 340, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
    );
  }, []);
  useLayoutEffect(() => {
    const jump = lastBoard.current !== boardId;
    if (jump) resetMotion();
    lastBoard.current = boardId;
    sync(doc, visible, links, editing?.id ?? null, jump);
  }, [doc, visible, links, boardId, editing?.id]);

  // The camera moves every frame while panning, so it bypasses React.
  useLayoutEffect(() => {
    // The board is one picture that is moved around, instead of being drawn again for every step. While zooming that
    // picture is only stretched, and drawn sharp once the view rests or the difference gets too large. Its pattern does
    // the same, from one drawing to the next.
    let sharp = 0;
    let cell = 0;
    let rest = 0;
    let live: HTMLElement[] = [];
    const settle = () => {
      const { z } = get().camera;
      clearTimeout(rest);
      rest = 0;
      sharp = z;
      live.forEach((el) => el.style.removeProperty('--iz'));
      live = [];
      world.current?.style.removeProperty('will-change');
      world.current?.style.setProperty('--iz', String(1 / z));
      cell = z * (z < 0.08 ? 480 : z < 0.2 ? 192 : z < 0.4 ? 96 : z < 0.8 ? 48 : 24);
      ground.current?.style.setProperty('--step', `${cell}px`);
      lay();
    };
    /** Every pattern repeats after five steps, so it never has to move further than that. */
    const lay = () => {
      const { x, y, z } = get().camera;
      const by = z / sharp;
      const all = cell * by * 5;
      const spot = (v: number) => { const to = (((v % all) + all) % all) - all; return by === 1 ? Math.round(to * devicePixelRatio) / devicePixelRatio : to; };
      if (ground.current) ground.current.style.transform = `translate(${spot(x)}px, ${spot(y)}px) scale(${by})`;
    };
    const paint = () => {
      const { x, y, z } = get().camera;
      const el = world.current!;
      el.style.transform = `translate(${x}px, ${y}px) scale(${z})${KEEPS_PICTURE ? ' translateZ(0)' : ''}`;
      if (z === sharp && KEEPS_PICTURE) return lay();
      if (Math.abs(Math.log(z / sharp)) > 0.22) return settle();
      lay();
      // These keep their size on screen, so they are the only ones that follow every step.
      if (z !== sharp) {
        if (!rest) live = [...el.querySelectorAll<HTMLElement>('.section > .title, .node.selected, .ghost, .marquee')].slice(0, 60);
        live.forEach((q) => q.style.setProperty('--iz', String(1 / z)));
      }
      el.style.willChange = 'transform';
      clearTimeout(rest);
      rest = window.setTimeout(settle, 140);
    };
    settle();
    paint();
    // What was there when the board opened is simply there. What comes after that fades in.
    const open = setTimeout(() => root.current?.setAttribute('data-settled', ''), 500);
    const stop = useBoard.subscribe((s, before) => { if (s.camera !== before.camera) paint(); });
    return () => { stop(); clearTimeout(rest); clearTimeout(open); };
  }, []);

  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const by = Math.max(-40, Math.min(40, e.deltaY * unit));
        zoomAt(e.clientX, e.clientY, Math.exp(-by * 0.01));
      } else if (e.shiftKey && !e.deltaX) pan(-e.deltaY * unit, 0);
      else pan(-e.deltaX * unit, -e.deltaY * unit);
      follow(e.clientX, e.clientY);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  function down(e: React.PointerEvent) {
    const el = e.target as HTMLElement;
    if (el.closest('[contenteditable]')) return;
    const p = toWorld(e.clientX, e.clientY);
    const { selection: chosen, doc: d } = get();
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      capture(e);
      setPanning(true);
      gesture.current = { kind: 'pan', x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0 || el.closest('button')) return;
    set({ menu: null, pill: false });
    // Ctrl+click is a right click on a Mac.
    if (e.ctrlKey && isMac) return;
    if (get().stamp) {
      e.preventDefault();
      return act.stamp(p.x, p.y);
    }
    if (tool === 'sketch') {
      e.preventDefault();
      act.finish();
      capture(e);
      const erase = get().pen.erase || e.shiftKey;
      gesture.current = erase ? { kind: 'erase', done: false } : { kind: 'draw', raw: [p], timer: 0, snapped: null };
      if (erase) rubAt(e.clientX, e.clientY);
      return;
    }
    if (tool === 'section') {
      // Drag out an area around things, or just click.
      e.preventDefault();
      capture(e);
      gesture.current = { kind: 'area', from: p };
      return;
    }
    if (tool !== 'select') {
      // Stops the browser from moving focus out of the text box that is about to open.
      e.preventDefault();
      return act.place(tool, p.x, p.y);
    }
    if (get().linking) set({ linking: null, notice: null });
    const wasEditing = get().editing?.id;
    act.finish();
    const { id, line } = what(el, e.clientX, e.clientY);
    const dot = el.closest<HTMLElement>('[data-dot]')?.dataset.dot;
    capture(e);
    if (id && dot) {
      gesture.current = { kind: 'connect', id, dot, sx: e.clientX, sy: e.clientY, moved: false, over: null };
    } else if (id && el.closest('[data-resize]')) {
      const n = d.nodes[id];
      gesture.current = { kind: 'resize', id, from: p, w: n.w, h: n.h, before: d };
    } else if (id && d.nodes[id]) {
      let toggled = false;
      const again = chosen.size === 1 && chosen.has(id) && wasEditing !== id && !e.shiftKey && !e.altKey;
      if (e.shiftKey) {
        const next = new Set(chosen);
        toggled = !next.delete(id);
        if (toggled) next.add(id);
        toggled = true;
        select(next);
      } else if (!chosen.has(id)) select([id]);
      gesture.current = { kind: 'press', id, sx: e.clientX, sy: e.clientY, toggled, again, film: !!el.closest('.glass-pane') };
    } else if (line) {
      set({ edge: line, selection: new Set() });
    } else {
      const keep = e.shiftKey ? chosen : new Set<string>();
      select(keep);
      gesture.current = { kind: 'marquee', from: p, keep };
    }
  }

  const capture = (e: React.PointerEvent) => root.current!.setPointerCapture(e.pointerId);

  /** Rubs out whatever line is under the pointer. */
  function rubAt(sx: number, sy: number) {
    const g = gesture.current;
    const line = document.elementsFromPoint(sx, sy).find((el) => (el as HTMLElement).dataset?.stroke !== undefined) as HTMLElement | undefined;
    const id = line?.closest<HTMLElement>('[data-node]')?.dataset.node;
    const p = toWorld(sx, sy);
    const hit = line && id ? { id, index: Number(line.dataset.stroke) } : painted.current && strokeAt(painted.current.others, get().doc, p.x, p.y);
    if (!hit || g?.kind !== 'erase') return;
    act.rub(hit.id, hit.index, g.done);
    g.done = true;
  }

  function move(e: React.PointerEvent) {
    const g = gesture.current;
    if (g?.kind === 'draw') {
      // Every position the pen reported, not only one per frame, or quick curves turn into corners.
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      if (g.snapped) {
        // A small wobble keeps the shape. Moving on means it was a drawing after all.
        if (Math.hypot(e.clientX - g.snapped.x, e.clientY - g.snapped.y) < 12) return;
        g.snapped = null;
        ink.current?.classList.remove('snapped');
      }
      const was = g.raw.at(-1)!;
      const now = toWorld(e.clientX, e.clientY);
      scratch(Math.hypot(now.x - was.x, now.y - was.y) * get().camera.z);
      for (const q of events.length ? events : [e]) g.raw.push(toWorld(q.clientX, q.clientY));
      ink.current?.setAttribute('d', 'M' + g.raw.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' L'));
      clearTimeout(g.timer);
      const [x, y] = [e.clientX, e.clientY];
      g.timer = window.setTimeout(() => {
        const meant = gesture.current === g ? act.understand(g.raw) : null;
        if (!meant) return;
        g.snapped = { run: meant.run, x, y };
        ink.current?.setAttribute('d', meant.d);
        ink.current?.classList.add('snapped');
        ink.current?.classList.toggle('open', !meant.d.endsWith('Z') && !meant.d.includes(' a'));
      }, HOLD_TO_SNAP);
      return;
    }
    if (g?.kind === 'erase') { scratch(Math.hypot(e.movementX, e.movementY), true); return rubAt(e.clientX, e.clientY); }
    if (g?.kind === 'press' && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > DRAG_AFTER) {
      let ids = [...get().selection];
      if (!ids.includes(g.id)) return void (gesture.current = null);
      if (e.altKey) {
        const made = duplicate(get().doc, ids, 0, 0);
        commit(made.doc);
        ids = made.ids;
        select(ids);
      }
      gesture.current = { kind: 'drag', ids, moving: movingSet(get().doc, ids), from: toWorld(g.sx, g.sy), over: null, copied: e.altKey };
      set({ dragging: true });
    }
    follow(e.clientX, e.clientY);
  }

  /** Also called while scrolling, so a drag can continue past the edge of the view. */
  function follow(sx: number, sy: number) {
    const g = gesture.current;
    if (!g) return;
    const p = toWorld(sx, sy);
    const d = get().doc;
    if (g.kind === 'pan') {
      pan(sx - g.x, sy - g.y);
      g.x = sx;
      g.y = sy;
    } else if (g.kind === 'area') {
      const box = boxOf(g.from, p);
      setMarquee(box);
      setCaught(new Set(covered(d, '', box)));
    } else if (g.kind === 'marquee') {
      const box = boxOf(g.from, p);
      setMarquee(box);
      const hit = visibleIds(d).filter((id) => {
        const n = d.nodes[id];
        return n.kind === 'section' ? contains(box, n.x, n.y) && contains(box, n.x + n.w, n.y + n.h) : overlaps(box, n);
      });
      select([...g.keep, ...hit]);
    } else if (g.kind === 'drag') {
      const [dx, dy] = [p.x - g.from.x, p.y - g.from.y];
      hold(g.moving, dx, dy);
      const over = nodeAt(p.x, p.y, (id) => g.moving.has(id));
      const n = d.nodes[g.ids[0]];
      const intent = n && dropIntent(d, n.id, over);
      g.over = intent === 'adopt' ? over : null;
      setTarget(g.over ? { id: g.over, kind: 'adopt' } : null);
      setCaught(new Set(g.ids.filter((id) => d.nodes[id]?.kind === 'section').flatMap((id) => {
        const s = d.nodes[id];
        return covered(d, id, { ...s, x: s.x + dx, y: s.y + dy }).filter((c) => !g.moving.has(c));
      })));
    } else if (g.kind === 'connect') {
      if (Math.hypot(sx - g.sx, sy - g.sy) > DRAG_AFTER) g.moved = true;
      if (!g.moved) return;
      g.over = nodeAt(p.x, p.y, (id) => id === g.id);
      setTarget(g.over ? { id: g.over, kind: 'link' } : null);
      const r = rectOf(g.id);
      if (r) setWire(wireFrom(r, g.dot, p));
    } else if (g.kind === 'resize' && isSilent(d.nodes[g.id].kind)) {
      const by = Math.max(24 / Math.max(g.w, g.h), (g.w + p.x - g.from.x) / g.w, (g.h + p.y - g.from.y) / g.h);
      commit(update(d, g.id, { bw: Math.round(g.w * by), bh: Math.round(g.h * by) }), get().doc !== g.before);
    } else if (g.kind === 'resize') {
      commit(update(d, g.id, {
        bw: Math.round(Math.max(d.nodes[g.id].kind === 'web' ? 200 : 80, g.w + p.x - g.from.x)), bh: Math.round(Math.max(40, g.h + p.y - g.from.y)),
        ...(d.nodes[g.id].kind === 'section' && { bx: g.before.nodes[g.id].x, by: g.before.nodes[g.id].y }),
      }), get().doc !== g.before);
    }
  }

  function up(e: React.PointerEvent) {
    const g = gesture.current;
    gesture.current = null;
    setMarquee(null);
    setWire(null);
    setTarget(null);
    setCaught(new Set());
    setPanning(false);
    lift();
    if (!g) return;
    if (g.kind === 'draw') {
      clearTimeout(g.timer);
      ink.current?.removeAttribute('d');
      ink.current?.classList.remove('snapped');
      if (e.type === 'pointercancel') return;
      const meant = g.snapped ?? (get().pen.shapes ? act.understand(g.raw) : null);
      return meant ? meant.run() : act.pencil(smoothLine(g.raw, 0.8 / get().camera.z));
    }
    if (g.kind === 'erase') return;
    const p = toWorld(e.clientX, e.clientY);
    if (g.kind === 'area') {
      const box = boxOf(g.from, p);
      return box.w > 60 && box.h > 60 ? act.enclose(box) : act.place('section', p.x, p.y);
    }
    if (g.kind === 'resize' && get().doc.nodes[g.id]?.kind === 'section') commit(pickUp(get().doc, g.id), true);
    park();
    if (g.kind === 'press') {
      if (!g.toggled && get().selection.size > 1) select([g.id]);
      if (g.film && !g.toggled && e.type !== 'pointercancel') pauseOrGo();
      // A second click on the same thing starts typing, like in Penpot.
      if (g.again && (get().doc.nodes[g.id]?.kind !== 'section' || titleHit(g.id, p))) {
        // The name of a link comes from its site, so clicking it is not meant to change it.
        if (get().doc.nodes[g.id]?.kind !== 'web') return act.edit(g.id);
      }
    }
    if (g.kind !== 'connect') set({ pill: true });
    if (g.kind === 'drag') {
      set({ dragging: false });
      const next = drop(get().doc, g.ids, p.x - g.from.x, p.y - g.from.y, e.type === 'pointercancel' ? null : g.over);
      commit(next, g.copied);
    }
    if (g.kind === 'connect' && e.type !== 'pointercancel') {
      const side = g.dot === 'left' ? -1 : g.dot === 'right' ? 1 : undefined;
      if (g.over) act.link(g.id, g.over);
      else if (g.moved) act.sprout(g.id, p.x, p.y, side, true);
      else {
        const n = get().doc.nodes[g.id];
        const [vx, vy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.dot]!;
        act.sprout(g.id, n.x + n.w / 2 + vx * (n.w + 80), n.y + n.h / 2 + vy * (n.h + 80), side);
      }
    }
  }

  function double(e: React.MouseEvent) {
    // The board holds on to the mouse while it is down, so the event itself always says "board".
    const el = (document.elementFromPoint(e.clientX, e.clientY) ?? e.target) as HTMLElement;
    if (tool !== 'select' || el.closest('[contenteditable], button, [data-dot]')) return;
    const { id, line } = what(el, e.clientX, e.clientY);
    const p = toWorld(e.clientX, e.clientY);
    if (get().editing) return;
    if (id && isWidget(get().doc.nodes[id]?.kind)) return useWidget(id);
    if (id && get().doc.nodes[id]?.kind === 'web') return isVideo(id) ? expandVideo(id) : openLink(id);
    if (line) act.editEdge(line);
    else if (id && (get().doc.nodes[id]?.kind !== 'section' || titleHit(id, p))) act.edit(id);
    else {
      const add = get().prefs.doubleClick ?? 'note';
      if (add !== 'nothing') act.place(add, p.x, p.y, true);
    }
  }

  function context(e: React.MouseEvent) {
    const el = e.target as HTMLElement;
    if (el.closest('[contenteditable], input')) return;
    e.preventDefault();
    act.finish();
    gesture.current = null;
    const { id, line } = what(el, e.clientX, e.clientY);
    if (id && !get().selection.has(id)) select([id]);
    if (line) set({ edge: line, selection: new Set() });
    if (!id && !line) select([]);
    set({ tool: 'select', pill: false, menu: { x: e.clientX, y: e.clientY, at: toWorld(e.clientX, e.clientY), on: id ? 'nodes' : line ? 'edge' : 'board' } });
  }

  // The video lies over the board, but you hold it like any other card.
  useEffect(() => { video.down = down; video.context = context; });

  const depth = (id: string): number => { const g = doc.nodes[id].group; return g && doc.nodes[g] ? 1 + depth(g) : 0; };
  const layers = (ids: string[]) => {
    const of = (test: (n: BoardNode) => boolean) => ids.filter((id) => test(doc.nodes[id]));
    return {
      sections: of((n) => n.kind === 'section').map((id) => [id, depth(id)] as const).sort((a, b) => a[1] - b[1]).map(([id]) => id),
      others: of((n) => n.kind !== 'section' && !isMark(n.kind)),
      widgets: of((n) => isWidget(n.kind)),
      sketches: of((n) => n.kind === 'sketch'),
      stickers: of((n) => n.kind === 'sticker'),
    };
  };
  const { sections, others, widgets, sketches, stickers } = layers(shownIds);
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = useMemo(() => {
    if (!far) return null;
    const l = layers(visible);
    return { doc, sections: l.sections, others: [...l.others, ...l.widgets, ...l.sketches, ...l.stickers], links };
  }, [far, visible, links, doc]);
  painted.current = all;
  const theme = useBoard(themeOf);
  useLayoutEffect(() => {
    if (!all || !canvas.current) return;
    const scene: Scene = { ...all, real: real!, selection, edge, marked: target ? new Set([...caught, target.id]) : caught, found: finding ? new Set(finding.hits) : null };
    let wait = 0;
    const draw = () => { wait = 0; if (canvas.current) paint(canvas.current, scene, soon); };
    const soon = () => { wait ||= requestAnimationFrame(draw); };
    draw();
    const still = onMotion(soon);
    const stop = useBoard.subscribe((s, before) => { if (s.camera !== before.camera || s.pixels !== before.pixels) soon(); });
    window.addEventListener('resize', soon);
    return () => { cancelAnimationFrame(wait); still(); stop(); window.removeEventListener('resize', soon); };
  }, [all, real, selection, edge, target, caught, finding, theme, mat]);
  const node = (id: string) => (
    <NodeView
      key={id}
      node={doc.nodes[id]}
      doc={doc}
      selected={selection.has(id) || linking === id}
      alone={selection.size === 1 && selection.has(id)}
      editing={editing?.id === id && !editing.edge}
      drop={target?.id === id ? target.kind : caught.has(id) ? 'link' : null}
      hiddenCount={doc.nodes[id].collapsed ? subtree(doc, id, kids).length - 1 : 0}
      hasKids={!!kids.get(id)?.length}
      found={!!finding && finding.hits.includes(id)}
    />
  );

  return (
    <div
      ref={root}
      className={`board${panning ? ' panning' : ''}${tool === 'sketch' ? (erasing ? ' erasing' : ' drawing') : tool !== 'select' ? ' placing' : ''}${wire ? ' wiring' : ''}${finding ? ' finding' : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={double}
      onContextMenu={context}
    >
      <div ref={ground} className="ground" data-paper={pattern} {...linesLook(lines)} aria-hidden="true" />
      {far && <canvas ref={canvas} className="far" aria-hidden="true" />}
      <div ref={world} className={`world${view ? ' big' : ''}${far ? ' distant' : ''}`}>
        {sections.map(node)}
        <svg className="links" width="1" height="1" aria-hidden="true">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 Z" fill={FREE_LINK} />
            </marker>
            <marker id="arrow-on" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 Z" fill="var(--accent)" />
            </marker>
          </defs>
          {shownLinks.map((l) => (
            <LinkLine key={l.id} link={l} color={l.branch ? tonesOf(doc, l.to).line : FREE_LINK} thick={l.branch && !doc.nodes[l.from].parent} selected={edge === l.id} />
          ))}
          {linkFrom && linkTo && <path className="wire" d={curvePath(linkCurve(linkFrom, linkTo))} markerEnd="url(#arrow-on)" />}
          {wire && <path className="wire" d={curvePath(wire)} markerEnd="url(#arrow-on)" />}
        </svg>
        {others.map(node)}
        {widgets.map(node)}
        {sketches.map(node)}
        {stickers.map(node)}
        <svg className="links pencil-layer" width="1" height="1" aria-hidden="true">
          <path ref={ink} stroke={penColor(pen.color)} strokeWidth={pen.width} />
        </svg>
        {shownLinks.filter((l) => !l.branch && (doc.edges[l.id]?.label || (editing?.edge && editing.id === l.id))).map((l) => (
          <LinkLabel key={l.id} id={l.id} label={doc.edges[l.id].label ?? ''} editing={!!editing?.edge && editing.id === l.id} />
        ))}
        <Ghost />
        {marquee && <div className="marquee" style={{ transform: `translate(${marquee.x}px, ${marquee.y}px)`, width: marquee.w, height: marquee.h }} />}
      </div>
    </div>
  );
}

const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

/** Only here a picture that is kept is also drawn sharp again at every size. Elsewhere it is kept while the view moves. */
const KEEPS_PICTURE = 'userAgentData' in navigator;

const isMac = /Mac/.test(navigator.platform);

function titleHit(id: string, p: { x: number; y: number }) {
  const r = rectOf(id);
  return !!r && p.y < r.y;
}

export const penColor = (c: PenStroke['color']) => penLine(c) ?? 'var(--canvas-ink)';

function wireFrom(r: Rect, dot: string, p: { x: number; y: number }): number[] {
  const [vx, vy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[dot]!;
  const x = r.x + r.w / 2 + (vx * r.w) / 2;
  const y = r.y + r.h / 2 + (vy * r.h) / 2;
  const pull = Math.max(30, Math.hypot(p.x - x, p.y - y) / 2);
  return [x, y, x + vx * pull, y + vy * pull, p.x, p.y, p.x, p.y];
}

interface NodeProps {
  node: BoardNode;
  doc: BoardDoc;
  selected: boolean;
  alone: boolean;
  editing: boolean;
  drop: 'adopt' | 'link' | null;
  hiddenCount: number;
  hasKids: boolean;
  found: boolean;
}

const NodeView = memo(function NodeView({ node: n, doc, selected, alone, editing, drop: dropKind, hiddenCount, hasKids, found }: NodeProps) {
  const l = lookOf(doc, n.id);
  const style = {
    '--size': `${l.size}px`,
    width: n.w,
    height: n.h,
    color: (n.kind === 'text' && !n.tint) || n.kind === 'section' ? (inkInside(doc, n.id) ?? 'var(--canvas-ink)') : l.ink,
    fontSize: l.size,
    fontWeight: l.bold ? boldOf(l.font) : 400,
    fontFamily: family(l.font),
    textAlign: l.align,
  } as CSSProperties;
  const face = {
    padding: `${l.padY}px ${l.padX}px`,
    alignItems: l.top ? 'flex-start' : l.bottom ? 'flex-end' : 'center',
    ...(l.paper && { '--paper': l.fill }),
  } as CSSProperties;
  const fill = n.kind === 'section' && !n.tint && colorOf(doc, n.id) === 'grey' ? 'var(--section)' : (l.fill ?? 'transparent');
  const resizable = alone && !editing && n.kind !== 'topic' && n.kind !== 'text';
  const branchSide = n.parent && doc.nodes[n.parent] && n.x < doc.nodes[n.parent].x ? 'left' : 'right';
  if (n.kind === 'image') return <ImageView node={n} selected={selected} alone={alone} drop={dropKind} found={found} />;
  if (n.kind === 'web') return <WebView node={n} look={l} selected={selected} alone={alone} editing={editing} drop={dropKind} found={found} />;
  if (n.kind === 'sticker') return <StickerView node={n} selected={selected} alone={alone} />;
  if (n.kind === 'timer') return <TimerView node={n} selected={selected} />;
  if (n.kind === 'dice') return <DiceView node={n} selected={selected} />;
  if (n.kind === 'sketch') return <SketchView node={n} selected={selected} alone={alone} />;
  const empty = promptOf(n);
  return (
    <div
      ref={(el) => registerNode(n.id, el)}
      data-node={n.id}
      className={`node ${n.kind}${selected ? ' selected' : ''}${editing ? ' editing' : ''}${dropKind ? ` over-${dropKind}` : ''}${l.title ? ' titled' : ''}${found ? ' found' : ''}`}
      style={style}
    >
      <div className="face" style={face}>
      {l.shape === 'diamond' ? (
        <svg className="back" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M50,0.8 L99.2,50 L50,99.2 L0.8,50 Z" fill={fill} stroke={l.stroke ?? 'none'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : (
        <div className="back" style={{ background: l.paper ? undefined : fill, borderRadius: l.shape === 'ellipse' ? '50%' : l.radius, ...(n.kind === 'card' ? { '--edge': l.stroke ?? 'transparent' } : { boxShadow: l.stroke ? `inset 0 0 0 1.5px ${l.stroke}` : undefined }) } as CSSProperties} />
      )}
      {n.kind === 'section' ? null : editing ? <NodeEditor id={n.id} /> : <Words node={n} look={l} empty={empty} />}
      </div>
      {n.kind === 'section' && !isNameless(n) && <div className="title">{editing ? <NodeEditor id={n.id} /> : <Words node={n} look={l} empty={empty} />}</div>}
      {!editing && n.kind !== 'section' && ['top', 'right', 'bottom', 'left'].map((side) => <span key={side} className={`dot ${side}`} data-dot={side} />)}
      {resizable && <span className="grip" data-resize />}
      {(hiddenCount > 0 || (hasKids && alone && !editing)) && (
        <button className={`fold ${branchSide}`} onClick={() => act.collapse(n.id)} title={hiddenCount ? 'Show branches' : 'Hide branches'} tabIndex={-1}>
          {hiddenCount || '–'}
        </button>
      )}
    </div>
  );
}, (a, b) =>
  a.node === b.node && a.selected === b.selected && a.alone === b.alone && a.editing === b.editing && a.drop === b.drop &&
  a.hiddenCount === b.hiddenCount && a.hasKids === b.hasKids && a.found === b.found &&
  // Looks depend on the branch above, not only on the node.
  (a.doc === b.doc || (a.doc.font === b.doc.font && a.doc.hand === b.doc.hand && lookKey(a.doc, a.node) === lookKey(b.doc, b.node))));

/** Everything outside a node that changes how it looks: its level, inherited colour, and the side its parent is on. */
function lookKey(doc: BoardDoc, n: BoardNode) {
  const parent = n.parent ? doc.nodes[n.parent] : undefined;
  return `${Math.min(2, depthOf(doc, n.id))} ${tonesOf(doc, n.id).fill} ${tonesOf(doc, n.id).line} ${parent && n.x < parent.x} ${n.kind === 'text' || n.kind === 'section' ? inkInside(doc, n.id) : ''}`;
}

function Words({ node: n, look: l, empty }: { node: BoardNode; look: ReturnType<typeof lookOf>; empty: string }) {
  if (!n.text) return <div className="words"><i className="tip">{empty}</i></div>;
  if (!n.marks && !n.aligns && !(l.title && n.text.includes('\n'))) return <div className="words">{n.text}</div>;
  const waiting = isWaiting(n, l);
  // The prompt takes the place of the empty lines under the title.
  const lines = linesOf(n.text, n, l.align, l.title).slice(0, waiting ? 1 : undefined);
  return (
    <div className="words">
      {lines.map((line, i) => {
        const parts: ReactNode[] = [];
        let at = 0;
        for (const m of line.runs) {
          if (m.from > at) parts.push(line.text.slice(at, m.from));
          parts.push(
            <span key={m.from} style={{ fontWeight: m.b ? boldOf(l.font) : undefined, fontStyle: m.i ? 'italic' : undefined, textDecoration: m.s ? 'line-through' : m.u ? 'underline' : undefined }}>
              {line.text.slice(m.from, m.to)}
            </span>,
          );
          at = m.to;
        }
        parts.push(line.text.slice(at));
        return <div key={i} style={{ textAlign: line.align }}>{line.text ? parts : <br />}</div>;
      })}
      {waiting && <i className="tip">{n.tip}</i>}
    </div>
  );
}

/** Only the lines themselves can be clicked, so a circle drawn around notes does not cover them. */
function SketchView({ node: n, selected, alone }: { node: BoardNode; selected: boolean; alone: boolean }) {
  const size = sketchSize(n.strokes ?? []);
  return (
    <div ref={(el) => registerNode(n.id, el)} data-node={n.id} className={`node sketch${selected ? ' selected' : ''}`} style={{ width: n.w, height: n.h }}>
      <svg width={n.w} height={n.h} viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-label="Sketch">
        {n.strokes?.map((s, i) => {
          const d = penPath(s.p);
          return (
            <g key={i}>
              <path d={d} stroke={penColor(s.color)} strokeWidth={s.width} vectorEffect="non-scaling-stroke" className="line" />
              <path d={d} data-stroke={i} className="hit" />
            </g>
          );
        })}
      </svg>
      {selected && ['top', 'right', 'bottom', 'left'].map((side) => <span key={side} className={`dot ${side}`} data-dot={side} />)}
      {alone && <span className="grip" data-resize />}
    </div>
  );
}

function StickerView({ node: n, selected, alone }: { node: BoardNode; selected: boolean; alone: boolean }) {
  return (
    <div ref={(el) => registerNode(n.id, el)} data-node={n.id} className={`node sticky-mark${selected ? ' selected' : ''}`} style={{ width: n.w, height: n.h }}>
      <Sticker name={n.sticker ?? 'star'} />
      {alone && <span className="grip" data-resize />}
    </div>
  );
}

function ImageView({ node: n, selected, alone, drop: dropKind, found }: { node: BoardNode; selected: boolean; alone: boolean; drop: 'adopt' | 'link' | null; found: boolean }) {
  const url = useBoard((s) => (n.src ? s.pixels[n.src] : 'missing'));
  return (
    <div ref={(el) => registerNode(n.id, el)} data-node={n.id} className={`node image${found ? ' found' : ''}${selected ? ' selected' : ''}${dropKind ? ` over-${dropKind}` : ''}`} style={{ width: n.w, height: n.h }}>
      {url && url !== 'missing' ? <img src={url} alt="" draggable={false} /> : <div className="no-picture">{url === 'missing' ? 'Picture not found' : ''}</div>}
      {['top', 'right', 'bottom', 'left'].map((side) => <span key={side} className={`dot ${side}`} data-dot={side} />)}
      {alone && <span className="grip" data-resize />}
    </div>
  );
}

/** A link: its picture, its name and where it leads. A video plays right in its picture. */
function WebView({ node: n, look: l, selected, alone, editing, drop: dropKind, found }: { node: BoardNode; look: ReturnType<typeof lookOf>; selected: boolean; alone: boolean; editing: boolean; drop: 'adopt' | 'link' | null; found: boolean }) {
  const stored = useBoard((s) => (n.src ? s.pixels[n.src] : undefined));
  const playing = useBoard((s) => s.playing === n.id);
  const video = youtube(n.url);
  const picture = stored && stored !== 'missing' ? stored : video ? youtubePicture(video.id) : null;
  const top = thumbHeight(n);
  return (
    <div
      ref={(el) => registerNode(n.id, el)}
      data-node={n.id}
      className={`node web${playing ? ' on-air' : ''}${found ? ' found' : ''}${selected ? ' selected' : ''}${editing ? ' editing' : ''}${dropKind ? ` over-${dropKind}` : ''}`}
      style={{ width: n.w, height: n.h, color: l.ink, fontSize: l.size, fontFamily: family(l.font) }}
    >
      <div className="back" style={{ background: l.fill!, borderRadius: l.radius }} />
      {top > 0 && (
        <div className="thumb" style={{ height: top }}>
          {picture && <img src={picture} alt="" draggable={false} />}
          {!playing && video && <button className="play" onClick={() => useLink(n.id)} title="Play (Space)" aria-label="Play" tabIndex={-1}><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M8 5.500v13l11-6.500z" fill="currentColor" /></svg></button>}
        </div>
      )}
      <div className="about" style={{ padding: `${l.padY}px ${l.padX}px`, textAlign: l.align }}>
        <div style={{ fontWeight: l.title ? boldOf(l.font) : 400 }}>{editing ? <NodeEditor id={n.id} /> : <div className="words">{shownText(n).split('\n')[0]}</div>}</div>
        <div className="site">{hostOf(n.url ?? '')}</div>
      </div>
      {!editing && ['top', 'right', 'bottom', 'left'].map((side) => <span key={side} className={`dot ${side}`} data-dot={side} />)}
      {alone && !editing && <span className="grip" data-resize />}
    </div>
  );
}

function LinkLine({ link, color, thick, selected }: { link: LinkView; color: string; thick: boolean; selected: boolean }) {
  return (
    <g className={`link${link.branch ? ' branch' : ''}${selected ? ' selected' : ''}`} data-edge={link.branch ? undefined : link.id}>
      <path ref={(el) => registerLink(link.id, 'line', el)} className="line" stroke={selected ? 'var(--accent)' : color} strokeWidth={thick ? 2.5 : 1.75} markerEnd={link.branch ? undefined : selected ? 'url(#arrow-on)' : 'url(#arrow)'} />
      {!link.branch && <path ref={(el) => registerLink(link.id, 'hit', el)} className="hit" />}
    </g>
  );
}

function LinkLabel({ id, label, editing }: { id: string; label: string; editing: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const quiet = useRef(false);
  useLayoutEffect(() => {
    if (editing) ref.current?.focus({ preventScroll: true });
    quiet.current = false;
  }, [editing]);
  return (
    <div ref={(el) => registerLink(id, 'label', el)} className={`link-label${editing ? ' editing' : ''}`} data-edge={id}>
      {editing ? (
        <input
          ref={ref}
          value={label}
          size={Math.max(18, label.length)}
          placeholder="How are they related?"
          aria-label="Connection label"
          onChange={(e) => { commit(setLabel(get().doc, id, e.target.value), quiet.current); quiet.current = true; }}
          onBlur={() => act.finish()}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') act.finish(); }}
        />
      ) : label}
    </div>
  );
}

export let spaceHeld = false;
export const holdSpace = (on: boolean) => {
  spaceHeld = on;
  document.body.classList.toggle('space-held', on);
};

/** What comes next, exactly where and as big as it will be. While stamping, with the colours right beside it. */
function Ghost() {
  const tool = useBoard((s) => s.tool);
  const stamp = useBoard((s) => s.stamp);
  const [taught, setTaught] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const count = useBoard((s) => (s.stamp ? Object.keys(s.doc.nodes).length : 0));
  const started = useRef(0);
  useLayoutEffect(() => { started.current = count; }, [!!stamp]);
  useEffect(() => { if (stamp && count > started.current + 1) setTaught(true); }, [count]);
  const on = tool !== 'select' && tool !== 'sketch';
  const size = on ? act.blankSize(tool) : null;
  useLayoutEffect(() => {
    if (!size) return;
    const paint = () => {
      if (get().aim && moved()) set({ aim: null });
      const p = act.aimPoint();
      if (ref.current) ref.current.style.transform = `translate(${p.x - (tool === 'text' ? TEXT_START : size.w / 2)}px, ${p.y - size.h / 2}px)`;
    };
    paint();
    window.addEventListener('pointermove', paint);
    const stop = useBoard.subscribe((s, before) => { if (s.aim !== before.aim || s.camera !== before.camera) paint(); });
    return () => { window.removeEventListener('pointermove', paint); stop(); };
  }, [tool, size?.w, size?.h, !!stamp]);
  const press = useRef<HTMLDivElement>(null);
  // It goes down on the paper and comes up again.
  useEffect(() => {
    if (stamp && count > started.current && !calm()) press.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.82)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 170, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }, [count]);
  if (!on || !size) return null;
  if (tool === 'sticker') return <div ref={ref} className="ghost sticker" style={{ width: size.w, height: size.h }}><div ref={press}><Sticker name={stamp?.sticker ?? 'heart'} /></div></div>;
  const color = stamp?.color ?? DEFAULT_COLOR[tool];
  const l = look(tool, color, 0);
  return (
    <div ref={ref} className={`ghost ${tool}${stamp ? ' stamping' : ''}`} style={{ width: size.w, height: size.h }}>
      <div className="shape" style={{ background: l.fill ?? undefined, borderRadius: l.shape === 'ellipse' ? '50%' : l.radius, borderColor: PALETTE[color].line }} />
      {stamp && !taught && <kbd className="stamp-key">Space</kbd>}
      {stamp && tool !== 'text' && (
        <div className="dots">
          <kbd>Tab</kbd>
          {COLORS.map((c) => <i key={c} className={c === color ? 'on' : ''} style={{ background: PALETTE[c].note }} />)}
        </div>
      )}
    </div>
  );
}

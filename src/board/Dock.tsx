import { type CSSProperties, type PointerEvent as Press, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dock, Kind } from '../shared/model';
import * as act from './actions';
import { calm, toWorld } from './camera';
import * as host from './host';
import { chooseImages } from './images';
import { I, ICONS, KEYS, NAMES } from './items';
import { MORE_ART, Stencil, TOOL_ART } from './objects';
import { usePencil } from './keys';
import { get, select, set, showStrip, type Tool, useBoard } from './store';

export const USUAL_DOCK: Dock = 'bottom-center';
type Side = 'left' | 'right' | 'top' | 'bottom';
const sideOf = (d: Dock) => d.split('-')[0] as Side;

/** The place the toolbar would jump to from here: the nearest edge, and the middle of it or a corner. */
function spotAt(x: number, y: number): Dock {
  const away: [Side, number][] = [['left', x], ['right', innerWidth - x], ['top', y], ['bottom', innerHeight - y]];
  const [side] = away.sort((a, b) => a[1] - b[1])[0];
  if (side === 'top') return 'top-center';
  const along = side === 'bottom' ? x / innerWidth : y / innerHeight;
  return `${side}-${along < 0.3 ? 'start' : along > 0.7 ? 'end' : 'center'}` as Dock;
}

/** Picks a tool up, or makes the thing at once when there is nothing to aim. Dragging it off the bar puts it there. */
function take(t: Tool, bar: Element) {
  act.finish();
  select([]);
  set({ menu: null });
  if (t === 'sketch') return usePencil({ erase: false });
  if (t === 'image') return chooseImages();
  const make = act.MAKE[t];
  const drop = (fn: (p: { x: number; y: number } | undefined) => void) => window.addEventListener('pointerup', (u) => {
    fn(bar.contains(document.elementFromPoint(u.clientX, u.clientY)) ? undefined : toWorld(u.clientX, u.clientY));
  }, { once: true });
  if (t === 'sticker') {
    act.startSticker();
    // Dragged off the bar, it is one sticker, stuck where you let go.
    return drop((p) => { if (p) { act.stamp(p.x, p.y); act.endBatch(); } });
  }
  if (make) return drop(make);
  if (get().tool === 'sketch' || get().stamp) act.endPencil();
  set({ tool: t });
  if (t === 'select') return;
  act.remember(t);
  drop((p) => { if (p && get().tool === t && !get().stamp) act.place(t, p.x, p.y); });
}

const SHAPES: Kind[] = ['rect', 'ellipse', 'diamond'];
const MORE: Tool[] = ['color', 'sticker', 'image', 'timer', 'dice'];

function ToolButton({ tool: t, art = TOOL_ART[t] ?? ICONS[t], label, onTake }: { tool: Tool; art?: ReactNode; label?: boolean; onTake?: () => void }) {
  const on = useBoard((s) => s.tool === t);
  return (
    <button
      className={on ? 'on' : ''}
      aria-pressed={on}
      aria-label={NAMES[t]}
      data-tip={label ? undefined : `${NAMES[t]}  ${KEYS[t]}`}
      onPointerDown={(e) => { if (e.button) return; take(t, e.currentTarget.closest('.toolbar')!); if (onTake) window.addEventListener('pointerup', onTake, { once: true }); }}
      onClick={(e) => { if (e.detail) return; const make = act.MAKE[t]; if (make) make(); else if (t === 'image') chooseImages(); else if (t === 'sketch') usePencil({ erase: false }); else set({ tool: t }); onTake?.(); }}
      onPointerEnter={() => { if (t === 'note') showStrip(true); }}
      onPointerLeave={() => { if (t === 'note') showStrip(false); }}
      onDoubleClick={() => { if (t !== 'select' && t !== 'sketch' && t !== 'image' && !act.MAKE[t]) act.startStamp(t as Kind); }}
    >
      {art}
      {label && <><span>{NAMES[t]}</span><kbd>{KEYS[t]}</kbd></>}
    </button>
  );
}

/** The tools, on whichever edge suits your hand. Take it by the dots, or anywhere between the tools. */
export function Toolbar() {
  const dock = useBoard((s) => s.prefs.dock ?? USUAL_DOCK);
  const tool = useBoard((s) => s.tool);
  const [shape, setShape] = useState<Kind>('rect');
  const [open, setOpen] = useState<'shapes' | 'more' | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; spot: Dock } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const grab = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const leaving = useRef<DOMRect | null>(null);
  const spot = drag?.spot ?? dock;
  const [side, align] = spot.split('-');

  useLayoutEffect(() => { document.documentElement.dataset.dock = dock; }, [dock]);
  // The shape used last is the one in the bar.
  useEffect(() => { if (SHAPES.includes(tool as Kind)) setShape(tool as Kind); else setOpen((o) => (o === 'shapes' ? null : o)); }, [tool]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);

  // Let go, it slides from the hand to its edge.
  useLayoutEffect(() => {
    const from = leaving.current;
    leaving.current = null;
    if (!from || !bar.current || calm()) return;
    const to = bar.current.getBoundingClientRect();
    const [dx, dy] = [from.x + from.width / 2 - to.x - to.width / 2, from.y + from.height / 2 - to.y - to.height / 2];
    bar.current.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(0.3, 1.32, 0.5, 1)' });
  });

  const down = (e: Press) => {
    if (e.button || ((e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('.dock-grip')) || (e.target as HTMLElement).closest('.flyout')) return;
    e.preventDefault();
    bar.current!.setPointerCapture(e.pointerId);
    const r = bar.current!.getBoundingClientRect();
    grab.current = { x: e.clientX, y: e.clientY, dx: e.clientX - r.x - r.width / 2, dy: e.clientY - r.y - r.height / 2 };
    setOpen(null);
  };
  const move = (e: Press) => {
    const g = grab.current;
    if (!g || (!drag && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5)) return;
    const next = spotAt(e.clientX, e.clientY);
    // The hand stays on it when it turns from lying to standing.
    const turned = (sideOf(next) === 'left' || sideOf(next) === 'right') !== (sideOf(dock) === 'left' || sideOf(dock) === 'right');
    setDrag({ x: e.clientX - (turned ? g.dy : g.dx), y: e.clientY - (turned ? g.dx : g.dy), spot: next });
  };
  const up = () => {
    grab.current = null;
    if (!drag) return;
    leaving.current = bar.current!.getBoundingClientRect();
    host.setPrefs({ dock: drag.spot });
    setDrag(null);
  };

  const held: CSSProperties | undefined = drag ? { left: drag.x, top: drag.y, right: 'auto', bottom: 'auto', translate: '-50% -50%' } : undefined;
  return (
    <>
      {drag && <div className="toolbar dock-ghost" data-side={side} data-align={align} aria-hidden="true" />}
      <div
        ref={bar}
        className={`toolbar${drag ? ' held' : ''}`}
        data-side={side}
        data-align={align}
        style={held}
        role="toolbar"
        aria-label="Add to board"
        aria-orientation={side === 'left' || side === 'right' ? 'vertical' : 'horizontal'}
        // Clicking a tool must not leave it focused, or its label would stay up while drawing.
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <span className="dock-grip" title="Drag to any edge or corner"><i /><i /><i /><i /><i /><i /></span>
        {(['select', 'note', 'card', 'topic'] as Tool[]).map((t) => <ToolButton key={t} tool={t} />)}
        <span className="dock-slot">
          <ToolButton tool={shape} art={<Stencil shape={shape} />} onTake={() => setOpen('shapes')} />
          {open === 'shapes' && <div className="flyout row" role="group" aria-label="Shapes">{SHAPES.map((s) => <ToolButton key={s} tool={s} onTake={() => { setShape(s); setOpen(null); }} />)}</div>}
        </span>
        {(['text', 'section', 'sketch'] as Tool[]).map((t) => <ToolButton key={t} tool={t} />)}
        <span className="dock-slot">
          <button aria-expanded={open === 'more'} aria-label="More" data-tip="More" onClick={() => { setOpen(open === 'more' ? null : 'more'); }}>{MORE_ART}</button>
          {open === 'more' && <div className="flyout" role="group" aria-label="More to add">{MORE.map((t) => <ToolButton key={t} tool={t} label onTake={() => setOpen(null)} />)}</div>}
        </span>
      </div>
    </>
  );
}

const PLACES: [Dock, string, string][] = [['left-center', 'Left', 'M4 5.500v9'], ['top-center', 'Top', 'M5.500 4h9'], ['bottom-center', 'Bottom', 'M5.500 16h9'], ['right-center', 'Right', 'M16 5.500v9']];
/** For those who would rather not drag. */
export function DockChoice() {
  const dock = useBoard((s) => s.prefs.dock ?? USUAL_DOCK);
  return (
    <span className="row">
      {PLACES.map(([d, label, line]) => {
        const on = sideOf(d) === sideOf(dock);
        return <button key={d} className={on ? 'on' : ''} aria-pressed={on} aria-label={`Toolbar ${label.toLowerCase()}`} title={label} onClick={() => { host.setPrefs({ dock: d }); }}><I><rect x="2.500" y="2.500" width="15" height="15" rx="3" opacity=".45" /><path d={line} strokeWidth="2.600" /></I></button>;
      })}
    </span>
  );
}

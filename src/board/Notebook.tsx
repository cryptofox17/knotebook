import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { calm } from './camera';
import { turnSound } from './sound';

/** What lies open at the same time: a left and a right page. */
export interface Spread { name: string; left: ReactNode; right: ReactNode; paper?: string }

const TURN_MS = 620;
/** Whoever is on screen now. The keyboard turns its pages. */
let open: { to: (i: number) => void; by: (d: number) => void } | null = null;
export const turnTo = (i: number) => open?.to(i);
export const turnBy = (d: number) => open?.by(d);

const NARROW = '(max-width: 860px)';
function useNarrow() {
  const [narrow, set] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const on = () => set(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/**
 * A notebook bound with wire. Every sheet is really there, with one page on its front and the next on its back,
 * and turns around the rings together with the marker that is stuck to it.
 */
export function Notebook({ spreads, start, onTurn, closed, focus }: { spreads: Spread[]; start: number; onTurn?: (i: number) => void; /** Starts with the cover shut, and opens. */ closed?: boolean; focus?: boolean }) {
  const [at, setAt] = useState(start);
  const [shut, setShut] = useState(!!closed && !calm());
  const root = useRef<HTMLDivElement>(null);
  const from = useRef(start);
  const narrow = useNarrow();
  const last = spreads.length - 1;

  useEffect(() => {
    // A narrow window has loose pages and no cover to open.
    if (!shut || narrow) return;
    // Long enough to see that it is a closed book.
    const t = setTimeout(() => setShut(false), 520);
    return () => clearTimeout(t);
  }, [narrow]);

  const to = (i: number, keys = false) => {
    const next = Math.max(0, Math.min(last, i));
    if (next !== at) { from.current = at; setAt(next); turnSound(Math.abs(next - at)); onTurn?.(next); }
    if (keys) wants.current = true;
  };
  // Coming from the keyboard, the first thing on the new page is the one you are on.
  const wants = useRef(!!focus);
  useLayoutEffect(() => {
    if (!wants.current) return;
    wants.current = false;
    (root.current?.querySelector<HTMLElement>('.nb-page:not([inert]) .board-row[tabindex="0"]') ?? things()[0])?.focus({ preventScroll: true });
  });
  useEffect(() => {
    const me = { to: (i: number) => to(i, true), by: (d: number) => to(at + d, true) };
    open = me;
    return () => { if (open === me) open = null; };
  });

  /** A sheet gets darker while it stands up, and light again when it lies down. */
  useLayoutEffect(() => {
    if (from.current === at || calm()) return;
    const [a, b] = [Math.min(from.current, at), Math.max(from.current, at)];
    root.current?.querySelectorAll<HTMLElement>('.nb-sheet').forEach((el) => {
      const i = Number(el.dataset.i);
      if (i <= a || i > b) return;
      const delay = parseFloat(el.style.transitionDelay) || 0;
      el.querySelectorAll('.nb-shade').forEach((s) => s.animate([{ opacity: 0 }, { opacity: 0.15, offset: 0.45 }, { opacity: 0 }], { duration: TURN_MS, delay }));
    });
    from.current = at;
  }, [at]);

  const things = () => [...(root.current?.querySelectorAll<HTMLElement>('.nb-page:not([inert]) .shelf button:not(.small)') ?? [])];
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).matches('input') || e.metaKey || e.ctrlKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); to(at + (e.key === 'ArrowRight' ? 1 : -1), true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = things();
      if (!list.length || e.defaultPrevented) return;
      e.preventDefault();
      const now = list.indexOf(e.target as HTMLElement);
      list[Math.max(0, Math.min(list.length - 1, now + (e.key === 'ArrowDown' ? 1 : -1)))].focus({ preventScroll: true });
    }
  };

  const tab = (i: number) => (
    <button className={`nb-tab${at === i ? ' on' : ''}`} style={{ '--i': i } as CSSProperties} aria-current={at === i ? 'page' : undefined} title={`${spreads[i].name} (${i + 1})`} onClick={() => to(i)}>
      <span>{spreads[i].name}</span>
      {!narrow && <span aria-hidden="true" className="nb-tab-back">{spreads[i].name}</span>}
    </button>
  );
  const page = (i: number, side: 'left' | 'right') => (
    <div className={`nb-page ${side} ${spreads[i].paper ?? 'dotted'}`} role="group" aria-label={`${spreads[i].name}, ${side} page`} {...(((shut && !narrow) || at !== i) && { inert: true })}>
      {spreads[i][side]}
      <i className="nb-shade" />
    </div>
  );

  if (narrow) {
    return (
      <div className="nb-stacked" ref={root} onKeyDown={keys}>
        <div className="nb-tabs">{spreads.map((s, i) => <div key={s.name} className="nb-slot">{tab(i)}</div>)}</div>
        {page(at, 'left')}
        {page(at, 'right')}
      </div>
    );
  }
  const turned = shut ? 0 : at + 1;
  /** Sheet 0 is the cover. Sheet i has the right page of one spread on it, and the left page of the next. */
  const sheet = (i: number) => {
    const over = i < turned;
    // Several at once follow each other, like a thumb running along the edge.
    const first = at > from.current ? from.current + 1 : from.current;
    return (
      <div key={i} data-i={i} className={`nb-sheet${over ? ' over' : ''}${i ? '' : ' nb-front'}`} style={{ '--z': `${over ? i * 0.6 : (last + 1 - i) * 0.6}px`, transitionDelay: `${Math.min(4, Math.abs(i - first)) * 45}ms` } as CSSProperties}>
        <div className="nb-face">{i ? page(i - 1, 'right') : <div className="nb-board nb-title"><i /></div>}</div>
        <div className="nb-face back">{i === 0 && <div className="nb-board" />}{page(i, 'left')}</div>
        {i > 0 && tab(i - 1)}
      </div>
    );
  };
  return (
    <div className={`nb${shut ? ' shut' : ''}`} ref={root} onKeyDown={keys}>
      <div className="nb-under"><div className="nb-board" />{page(last, 'right')}{tab(last)}</div>
      {Array.from({ length: last + 1 }, (_, i) => sheet(i))}
      <div className="nb-wire" aria-hidden="true" />
    </div>
  );
}

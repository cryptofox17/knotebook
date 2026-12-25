import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { emptyDoc, type Starter, thumbHeight, toScene } from '../shared/doc';
import { curvePath, penPath, unionRect } from '../shared/geometry';
import type { BoardDoc, BoardInfo, Mat, Mini } from '../shared/model';
import { linesLook, type MatColor, matFill, matIsDark, MATS, matOf, patternOf } from '../shared/style';
import { type Template, TEMPLATE_GROUPS } from '../shared/templates';
import * as act from './actions';
import { boardsOf, titleOf } from './Boards';
import { lieOn } from './camera';
import * as host from './host';
import { I, MOD, Sticker } from './items';
import { Notebook, type Spread } from './Notebook';
import { chooseTemplates, exportOwn, type Own, putBackOwn, removeOwn, renameOwn, saveTemplate, useOwn, useTemplate } from './own';
import { set, useBoard } from './store';

/** Straight into typing as soon as the new board is on screen. */
function startWith({ doc, focus }: Starter) {
  host.createBoard(doc);
  if (!focus) return;
  const stop = useBoard.subscribe((s) => {
    if (!s.boardId || !s.doc.nodes[focus]) return;
    stop();
    setTimeout(() => act.edit(focus), 30);
  });
}
export const newBlank = () => startWith({ doc: emptyDoc('Board') });

/** Where on screen the board comes from. It grows out of its frame. */
let from: DOMRect | null = null;
export const cameOutOf = () => { const r = from; from = null; return r; };

// ---- pictures ------------------------------------------------------------

/** Drawn from the template itself, so the picture is always right. */
const Picture = memo(function Picture({ template }: { template: Template }) {
  const doc = useMemo(() => (template.preview ?? template.make)().doc, [template]);
  return <Drawing doc={doc} />;
});

/** Pictures of templates of your own, by the picture itself, so each gets one address. */
const addresses = new WeakMap<Blob, string>();
const addressOf = (b: Blob) => { let url = addresses.get(b); if (!url) addresses.set(b, (url = URL.createObjectURL(b))); return url; };

const Drawing = memo(function Drawing({ doc, pictures }: { doc: BoardDoc; pictures?: Record<string, Blob> }) {
  const { scene, box } = useMemo(() => {
    const made = toScene(doc);
    // Loose words are not drawn, so they take no room either, unless there is nothing else.
    const seen = made.nodes.filter((n) => !n.hidden && (n.fill || n.strokes || n.sticker || doc.nodes[n.id]?.src));
    return { scene: made, box: unionRect(seen.length ? seen : made.nodes)! };
  }, [doc]);
  const words = !scene.nodes.some((n) => n.fill || n.strokes);
  const extra = Object.values(doc.nodes);
  // The same scale for all, up to a point, so a small template does not look huge.
  const w = Math.max(box.w, box.h * 1.6, 620) * 1.03;
  const h = w / 1.6;
  return (
    <svg viewBox={`${box.x + box.w / 2 - w / 2} ${box.y + box.h / 2 - h / 2} ${w} ${h}`} aria-hidden="true">
      {scene.nodes.filter((n) => n.section).map((n) => <rect key={n.id} x={n.x} y={n.y} width={n.w} height={n.h} rx={n.radius} fill={n.fill!} />)}
      {scene.links.map((l) => <path key={l.id} d={curvePath(l.p)} fill="none" stroke={l.color} strokeWidth="5" />)}
      {scene.nodes.filter((n) => !n.section && n.fill).map((n) =>
        n.shape === 'ellipse' ? <ellipse key={n.id} cx={n.x + n.w / 2} cy={n.y + n.h / 2} rx={n.w / 2} ry={n.h / 2} fill={n.fill!} stroke={n.stroke ?? 'none'} strokeWidth="4" />
        : n.shape === 'diamond' ? <path key={n.id} d={`M${n.x + n.w / 2},${n.y} l${n.w / 2},${n.h / 2} l${-n.w / 2},${n.h / 2} l${-n.w / 2},${-n.h / 2}z`} fill={n.fill!} stroke={n.stroke ?? 'none'} strokeWidth="4" />
        : <rect key={n.id} x={n.x} y={n.y} width={n.w} height={n.h} rx={n.radius} fill={n.fill!} stroke={n.stroke ?? 'none'} strokeWidth="3" />)}
      {pictures && extra.map((n) => n.src && pictures[n.src] && <image key={n.id} href={addressOf(pictures[n.src])} x={n.x} y={n.y} width={n.w} height={n.kind === 'web' ? thumbHeight(n) : n.h} preserveAspectRatio="xMidYMid slice" />)}
      {pictures && scene.nodes.map((n) => n.strokes && <g key={n.id} transform={`translate(${n.x} ${n.y})`} fill="none" strokeLinecap="round">{n.strokes.map((s, i) => <path key={i} d={penPath(s.p)} stroke={s.color} strokeWidth={Math.max(4, s.width)} />)}</g>)}
      {pictures && extra.map((n) => n.sticker && <svg key={n.id} x={n.x} y={n.y} width={n.w} height={n.h}><Sticker name={n.sticker} /></svg>)}
      {words && scene.nodes.map((n) => <rect key={n.id} x={n.x} y={n.y + n.h * 0.3} width={n.w} height={n.h * 0.4} rx="6" fill="#26243f38" />)}
    </svg>
  );
});

/** A board from far away: only what is where, in its own colours. */
const Glimpse = memo(function Glimpse({ mini }: { mini: Mini }) {
  const box = unionRect(mini.parts.map(([x, y, w, h]) => ({ x, y, w, h })));
  if (!box) return null;
  const w = Math.max(box.w, box.h * 1.6, 560) * 1.24;
  const h = w / 1.6;
  return (
    <svg viewBox={`${box.x + box.w / 2 - w / 2} ${box.y + box.h / 2 - h / 2} ${w} ${h}`} stroke="#1d1d20" strokeOpacity="0.13" strokeWidth={w / 420} aria-hidden="true">
      {mini.parts.map(([x, y, pw, ph, fill, shape], i) =>
        shape === 1 ? <ellipse key={i} cx={x + pw / 2} cy={y + ph / 2} rx={pw / 2} ry={ph / 2} fill={fill} />
        : shape === 2 ? <path key={i} d={`M${x + pw / 2} ${y}l${pw / 2} ${ph / 2}l${-pw / 2} ${ph / 2}l${-pw / 2} ${-ph / 2}z`} fill={fill} />
        : <rect key={i} x={x} y={y} width={pw} height={ph} rx={shape === 3 ? 16 : 6} fill={fill} />)}
    </svg>
  );
});

// ---- boards --------------------------------------------------------------

/** Every board in the file. Open one, or tick several and delete them together. */
function BoardList({ onLook }: { onLook: (b: BoardInfo | undefined) => void }) {
  const boards = useBoard((s) => s.boards);
  const leaving = useBoard((s) => s.leaving);
  const gone = useBoard((s) => s.trash.at(-1));
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set());
  /** The row the keyboard is on. */
  const [at, setAt] = useState(() => Math.max(0, boards.findIndex((b) => b.id === host.lastBoard())));
  const list = useRef<HTMLDivElement>(null);
  const row = (i: number) => list.current?.querySelectorAll<HTMLElement>('.board-row')[i];
  // Ticks of boards that are gone mean nothing any more.
  const ticked = boards.filter((b) => ticks.has(b.id)).map((b) => b.id);

  const go = (i: number) => {
    const to = Math.max(0, Math.min(boards.length - 1, i));
    setAt(to);
    row(to)?.focus();
  };
  // Coming from a board, its name is the one you are on. The first time nothing is.
  useEffect(() => { if (host.wasOpen()) row(at)?.focus(); }, []);
  // A deleted row takes the focus with it, so the next one gets it.
  const refocus = useRef(false);
  useEffect(() => {
    if (leaving.size || !refocus.current) return;
    refocus.current = false;
    if (boards.length) go(at);
    else list.current?.focus();
  }, [boards, leaving]);

  const tick = (id: string, on = !ticks.has(id)) => setTicks((now) => {
    const next = new Set(now);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  const remove = (ids: string[]) => {
    refocus.current = true;
    host.removeBoards(ids);
    setTicks(new Set());
  };
  const putBack = () => { refocus.current = true; host.putBack(); };

  const keys = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    const b: BoardInfo | undefined = boards[at];
    const onRow = (e.target as HTMLElement).classList.contains('board-row');
    const used = () => e.preventDefault();
    if (mod && e.key.toLowerCase() === 'z') { used(); putBack(); }
    else if (mod && e.key.toLowerCase() === 'a') { used(); setTicks(new Set(boards.map((q) => q.id))); }
    else if (mod || !b) return;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      used();
      const to = at + (e.key === 'ArrowDown' ? 1 : -1);
      if (e.shiftKey) { tick(b.id, true); if (boards[to]) tick(boards[to].id, true); }
      go(to);
    }
    else if (e.key === 'Delete' || e.key === 'Backspace') { used(); if (!e.repeat) remove(ticked.length ? ticked : [b.id]); }
    else if (onRow && e.key === ' ') { used(); tick(b.id); }
    else if (onRow && e.key === 'Enter') { used(); host.openBoard(b.id); }
  };

  return (
    <div onKeyDown={keys}>
      <div className="boards-head" hidden={!ticked.length}>
        {boards.length > 1 && (
          <button onClick={() => setTicks(new Set(ticked.length === boards.length ? [] : boards.map((b) => b.id)))}>{ticked.length === boards.length ? 'Select none' : 'Select all'}</button>
        )}
        {ticked.length > 0 && <button onClick={() => remove(ticked)}>Delete {boardsOf(ticked.length)}</button>}
      </div>
      <div className={`boards-list${ticked.length ? ' ticking' : ''}`} ref={list} tabIndex={-1}>
        {boards.map((b, i) => (
          <div
            key={b.id}
            className={`board-row${ticks.has(b.id) ? ' ticked' : ''}${leaving.has(b.id) ? ' leaving' : ''}`}
            role="button"
            tabIndex={i === Math.min(at, boards.length - 1) ? 0 : -1}
            aria-label={`Open ${titleOf(b)}`}
            onFocus={() => { setAt(i); onLook(b); }}
            onPointerEnter={() => onLook(b)}
            onClick={() => host.openBoard(b.id)}
          >
            <input type="checkbox" tabIndex={-1} checked={ticks.has(b.id)} aria-label={`Select ${titleOf(b)}`} onClick={(e) => e.stopPropagation()} onChange={() => tick(b.id)} />
            <b>{titleOf(b)}</b>
            <small>{b.count || '–'}</small>
            <button tabIndex={-1} title="Delete (⌫)" aria-label={`Delete ${titleOf(b)}`} onClick={(e) => { e.stopPropagation(); remove([b.id]); }}>
              <I><path d="M4.500 6h11M8 6V4h4v2M6 6l.700 10h6.600L14 6M8.700 9v4.500M11.300 9v4.500" /></I>
            </button>
          </div>
        ))}
      </div>
      {gone && (
        <div className="boards-foot" role="status">
          <span>
            Deleted {boardsOf(gone.boards.length)}.
            {gone.kept > 0 && ' Things you drew there yourself in Penpot stay on the page.'}
          </span>
          <button onClick={putBack} disabled={leaving.size > 0} title={`${MOD}Z`}>Put back</button>
        </div>
      )}
    </div>
  );
}


// ---- templates -----------------------------------------------------------

const part = (list: Template[], from: number, to: number) => list.slice(from, to);

/** Cut out and glued in, never quite straight. */
function Cutouts({ items, pick }: { items: Template[]; pick: (t: Template) => void }) {
  return (
    <div className="shelf">
      {items.map((t) => (
        <button key={t.name} title={t.about} onClick={() => pick(t)}><span className="cutout"><Picture template={t} /></span><b>{t.name}</b></button>
      ))}
    </div>
  );
}

/** Two pages for every kind of template. `at` adds one to the open board there; without it a new board is made. */
export function templateSpreads(at: { x: number; y: number } | null): Spread[] {
  const pick = (t: Template) => {
    set({ gallery: null });
    if (at) act.insert(t.make(), at.x, at.y);
    else startWith(t.make());
  };
  return [...TEMPLATE_GROUPS.map(({ name, items }) => ({
    name,
    left: <><h2>{name}</h2><Cutouts items={part(items, 0, 2)} pick={pick} /></>,
    right: <Cutouts items={part(items, 2, 5)} pick={pick} />,
  })), { name: 'Yours', left: <><h2>Yours</h2><OwnPage at={at} side="left" /></>, right: <OwnPage at={at} side="right" /> }];
}

/** The last page: templates you saved or were sent. The newest are under the title, the rest goes on across. */
function OwnPage({ at, side }: { at: { x: number; y: number } | null; side: 'left' | 'right' }) {
  const { list, gone } = useOwn();
  const onBoard = useBoard((s) => !!s.boardId);
  const mine = side === 'left' ? list.slice(0, 2) : list.slice(2);
  if (side === 'right' && !mine.length) return null;
  return (
    <div className={`shelf own-shelf ${side}`}>
      {side === 'left' && (
        <div className="own-start">
          <button className="slip" onClick={chooseTemplates}><I><path d="M10 3v9M6.500 8.500L10 12l3.500-3.500M4 13.500V16h12v-2.500" /></I>Import a template</button>
          {onBoard && <button className="slip" onClick={() => void saveTemplate()}><I><path d="M10 4.500v11M4.500 10h11" /></I>Save this board</button>}
          {gone && <button className="slip" onClick={putBackOwn}><I><path d="M7 4.500L3.500 8 7 11.500M4 8h8a4 4 0 010 8H8" /></I><span>Put back “{gone.name}”</span></button>}
        </div>
      )}
      {mine.map((t) => <OwnItem key={t.id} own={t} at={at} />)}
    </div>
  );
}

function OwnItem({ own: t, at }: { own: Own; at: { x: number; y: number } | null }) {
  const naming = useOwn((s) => s.naming === t.id);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (naming) { field.current?.focus({ preventScroll: true }); field.current?.select(); } }, [naming]);
  const name = () => useOwn.setState({ naming: t.id });
  return (
    <div className="own" onKeyDown={(e) => {
      if (!(e.target as HTMLElement).classList.contains('take')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeOwn(t); }
      else if (e.key === 'F2') { e.preventDefault(); name(); }
    }}>
      <button className="take" aria-label={`Use ${t.name}`} onClick={() => void useTemplate(t, at)}><span className="cutout"><Drawing doc={t.doc} pictures={t.pictures} /></span>{!naming && <b>{t.name}</b>}</button>
      {naming && (
        <input
          ref={field}
          defaultValue={t.name}
          maxLength={80}
          aria-label="Template name"
          onBlur={(e) => renameOwn(t, e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.value = ''; if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); e.currentTarget.closest('.own')!.querySelector<HTMLElement>('.take')!.focus({ preventScroll: true }); } }}
        />
      )}
      <span className="own-tools">
        <button className="small" onClick={() => void exportOwn(t)}>Export</button>
        <button className="small" onClick={name}>Rename</button>
        <button className="small" onClick={() => removeOwn(t)}>Delete</button>
      </span>
    </div>
  );
}


const all = Object.keys(MATS) as (keyof typeof MATS)[];
const SETS: Record<'light' | 'dark', Mat[]> = { light: all.filter((m) => !MATS[m].dark), dark: all.filter((m) => MATS[m].dark) };

function MatDot({ mat: m, on, onPick }: { mat: Mat; on: boolean; onPick: (m: Mat) => void }) {
  const { name } = MATS[m as keyof typeof MATS];
  return <button className={on ? 'on' : ''} aria-pressed={on} aria-label={`${name} background`} title={name} onClick={() => onPick(m)}><i style={{ background: matFill(m as MatColor) }} /></button>;
}
/** Every colour to lie on: the light ones, the dark ones, and one of your own. */
export function MatChoice({ now, onPick, onMix }: { now: MatColor | null; onPick: (m: Mat) => void; onMix: (hex: `#${string}`, live: boolean) => void }) {
  const live = useRef(false);
  const own = now && !(now in MATS) ? now : null;
  return (
    <div className="mats" role="group" aria-label="Background colour">
      {SETS.light.map((m) => <MatDot key={m} mat={m} on={m === now} onPick={onPick} />)}
      {SETS.dark.map((m) => <MatDot key={m} mat={m} on={m === now} onPick={onPick} />)}
      <label className={`own-mat${own ? ' on' : ''}`} title="A colour of your own">
        <i style={own ? { background: own } : undefined}>{!own && <I><path d="M10 5v10M5 10h10" /></I>}</i>
        <input type="color" aria-label="A colour of your own" value={own ?? (now ? matFill(now) : '#ffffff')} onInput={(e) => { onMix(e.currentTarget.value as `#${string}`, live.current); live.current = true; }} onBlur={() => { live.current = false; }} />
      </label>
    </div>
  );
}
/** The sun and the moon: everything light, or everything dark. */
export function LightOrDark({ now, theme }: { now: MatColor | null; theme: 'light' | 'dark' }) {
  const is = now ? (matIsDark(now) ? 'dark' : 'light') : theme;
  return (
    <span className="light-dark" role="group" aria-label="Light or dark">
      <button className={is === 'light' ? 'on' : ''} aria-pressed={is === 'light'} aria-label="Light" title="Light" onClick={() => host.lightOrDark('light')}><I><path d="M10 6.800a3.200 3.200 0 100 6.400 3.200 3.200 0 000-6.400zM10 2.500v1.600M10 15.900v1.600M2.500 10h1.600M15.900 10h1.600M4.700 4.700l1.100 1.100M14.200 14.200l1.100 1.100M4.700 15.300l1.100-1.100M14.200 5.800l1.100-1.100" /></I></button>
      <button className={is === 'dark' ? 'on' : ''} aria-pressed={is === 'dark'} aria-label="Dark" title="Dark" onClick={() => host.lightOrDark('dark')}><I><path d="M15.500 11.500A6 6 0 018.500 4.500a6 6 0 107 7z" /></I></button>
    </span>
  );
}
/** On the first page there is room for one set at a time: the one that is on. */
function DeskMats({ now, theme }: { now: MatColor | null; theme: 'light' | 'dark' }) {
  return (
    <div className="mats" role="group" aria-label="Background colour">
      {SETS[now ? (matIsDark(now) ? 'dark' : 'light') : theme].map((m) => <MatDot key={m} mat={m} on={m === now} onPick={(q) => host.setPrefs(host.usualMat(q))} />)}
      <LightOrDark now={now} theme={theme} />
    </div>
  );
}

let opened = false;
/** Penpot opens the window small and lets it grow. Until it has its size there is only the mat, or a page for a small window would show first. */
function useSettled(wait: boolean) {
  const [settled, set] = useState(!wait);
  useEffect(() => {
    if (settled) return;
    let timer = 0;
    const again = () => {
      clearTimeout(timer);
      // Still small, in a browser with plenty of room: it is going to grow, however long that takes.
      const growing = innerWidth <= 860 && window.outerWidth > 1000;
      timer = window.setTimeout(() => set(true), growing ? 6000 : 170);
    };
    again();
    window.addEventListener('resize', again);
    return () => { clearTimeout(timer); window.removeEventListener('resize', again); };
  }, []);
  return settled;
}

/** The page the notebook was left on. */
let left = 0;

/** Home: the notebook on the mat. Your boards first, then a pair of pages for every kind of template. */
export function Start() {
  const boards = useBoard((s) => s.boards);
  const deleted = useBoard((s) => s.trash.length > 0);
  const prefs = useBoard((s) => s.prefs);
  const theme = useBoard(host.themeOf);
  const mat = matOf({}, prefs, theme);
  const [looked, setLooked] = useState<BoardInfo | undefined>(() => boards.find((b) => b.id === host.lastBoard()) ?? boards[0]);
  const shown = boards.find((b) => b.id === looked?.id) ?? boards[0];
  // Opening the cover is for the first time only.
  const [closed] = useState(!opened);
  useEffect(() => { opened = true; }, []);
  const settled = useSettled(closed);
  useLayoutEffect(() => lieOn(mat), [mat]);
  return (
    <div className="start" data-paper={patternOf({}, prefs, mat)} {...linesLook(prefs.lines)}>
      {settled && <><DeskMats now={mat} theme={theme} />
      <Notebook
        closed={closed}
        start={closed ? 0 : left}
        onTurn={(i) => { left = i; }}
        spreads={[
          {
            name: 'Boards',
            paper: 'lined',
            left: (
              <>
                <h1>What are you thinking about?</h1>
                <div className="desk">
                  <button className="blank-board" onClick={newBlank} title="New board (N)"><b>Blank board</b></button>
                  {shown?.mini && (
                    <button className="print" tabIndex={-1} key={shown.id} aria-label={`Open ${titleOf(shown)}`} onClick={(e) => { from = e.currentTarget.querySelector('span')!.getBoundingClientRect(); host.openBoard(shown.id); }}>
                      <span style={{ background: (() => { const m = matOf(shown.mini!, prefs, theme); return m ? matFill(m) : undefined; })() }}><Glimpse mini={shown.mini} /></span>
                      <b>{titleOf(shown)}</b>
                    </button>
                  )}
                </div>
              </>
            ),
            right: boards.length > 0 || deleted ? <div className="existing"><BoardList onLook={setLooked} /></div> : null,
          },
          ...templateSpreads(null),
        ]}
      /></>}
    </div>
  );
}

let page = 0;
/** The templates over an open board: the same notebook, without the boards. */
export function GalleryPanel() {
  const gallery = useBoard((s) => s.gallery);
  if (!gallery) return null;
  const spreads = templateSpreads(gallery.at);
  return (
    <div className="veil" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('.nb-page, button')) set({ gallery: null }); }}>
      <div className="picker" role="dialog" aria-label="Templates">
        <Notebook key={gallery.own ? 'own' : 'all'} start={gallery.own ? spreads.length - 1 : page} onTurn={(i) => { page = i; }} spreads={spreads} focus={!gallery.own} />
      </div>
    </div>
  );
}

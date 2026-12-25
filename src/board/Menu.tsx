import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { canLine, canPrompt, canSize, childrenOf, colorOf, isMoved, lookOf, tonesOf, withName } from '../shared/doc';
import { hasAll, type Style } from '../shared/format';
import { unionRect } from '../shared/geometry';
import { contrast, toned } from '../shared/color';
import { STICKER_NAMES, STICKERS, type StickerName } from '../shared/stickers';
import { type Align, type BoardNode, type ColorKey, isFixed, isMark, isSilent, isWidget, type Kind } from '../shared/model';
import { COLOR_NAMES, COLORS, PALETTE, TEXT_SIZES } from '../shared/style';
import * as act from './actions';
import { fitBoard } from './camera';
import { command } from './Editor';
import * as host from './host';
import { youtube } from '../shared/links';
import { openFind } from './Find';
import { chooseImages, coloursOf } from './images';
import { expandVideo, openLink, useLink } from './links';
import { stopVideo } from './Player';
import { TEMPLATES } from '../shared/templates';
import { chooseTemplates, saveTemplate, useOwn, useTemplate } from './own';
import { ALT, ENTER, I, ICONS, KEYS, MOD, NAMES, TOOLS, Sticker } from './items';
import { openMenu, usePencil } from './keys';
import { get, select, set, useBoard, visibleIds, type Menu } from './store';
import { WidgetTools } from './Widgets';
import { useWidget } from './tools';

const { TURN_INTO } = act;
/** Pictures, links and swatches have their own colours, so the ones for notes mean nothing to them. */
const takesColour = (n: BoardNode) => !['color', 'image', 'web', 'sticker'].includes(n.kind) && !isWidget(n.kind);
const name = (c: ColorKey) => COLOR_NAMES[c];
const lower = (k: Kind) => NAMES[k].toLowerCase();

/** The presets are always there. After them come the board's own colours, one to make a new one, and the outline. */
function Swatches({ onPick }: { onPick?: () => void }) {
  const doc = useBoard((s) => s.doc);
  const selection = useBoard((s) => s.selection);
  const list = [...selection].map((id) => doc.nodes[id]).filter(Boolean);
  const first = list.find(takesColour);
  const own = useMemo(() => act.ownColors(doc), [doc]);
  if (!first) return null;
  const now = first.tint ?? null;
  const color = now ? null : colorOf(doc, first.id);
  const lined = list.find(canLine);
  const line = lined && !!lookOf(doc, lined.id).stroke;
  const fill = tonesOf(doc, first.id).fill;
  return (
    <div className="colours">
      <div className="row">
        {COLORS.map((c) => (
          <button key={c} className={`swatch${color === c ? ' on' : ''}`} onClick={() => { act.recolor(c); onPick?.(); }} title={name(c)} aria-label={`Colour ${c}`}>
            <i style={{ background: PALETTE[c].fill, borderColor: PALETTE[c].line }} />
          </button>
        ))}
      </div>
      <div className="row">
        {own.map((h) => (
          <button key={h} className={`swatch${now === h ? ' on' : ''}`} onClick={() => { act.tint(h); onPick?.(); }} title={h} aria-label={`Colour ${h}`}><i style={{ background: h, borderColor: toned(h, -0.28) }} /></button>
        ))}
        <label className="swatch add" title="Your own colour">
          <input type="color" value={(now ?? fill).toLowerCase()} aria-label="Your own colour" onInput={(e) => act.tint(e.currentTarget.value, true)} onBlur={act.mixed} />
          <I><path d="M10 5v10M5 10h10" /></I>
        </label>
        {lined && (
          <span className="lines" role="group" aria-label="Outline">
            <button className={line ? '' : 'on'} aria-pressed={!line} onClick={() => act.outline(false)} title="No outline" aria-label="No outline"><i className="flat" /></button>
            <button className={line ? 'on' : ''} aria-pressed={line} onClick={() => act.outline(true)} title="Outline" aria-label="Outline"><i className="lined" /></button>
          </span>
        )}
      </div>
    </div>
  );
}

function Types({ onPick }: { onPick?: () => void }) {
  const kind = useBoard((s) => { const [id] = s.selection; return s.selection.size === 1 ? s.doc.nodes[id]?.kind : null; });
  return (
    <div className="row">
      {TURN_INTO.map((k, i) => (
        <button key={k} className={kind === k ? 'on' : ''} onClick={() => { act.reshape(k); onPick?.(); }} title={`Turn into ${lower(k)} (${ALT}${i + 1})`} aria-label={`Turn into ${lower(k)}`}>{ICONS[k]}</button>
      ))}
    </div>
  );
}

const STYLE_BUTTONS: [Style, 'bold' | 'italic' | 'underline' | 'strikeThrough', string, string][] = [
  ['b', 'bold', 'Bold', 'B'], ['i', 'italic', 'Italic', 'I'], ['u', 'underline', 'Underline', 'U'], ['s', 'strikeThrough', 'Strikethrough', '⇧X'],
];
export const ALIGN_BUTTONS: [Align, 'justifyLeft' | 'justifyCenter' | 'justifyRight', string, string, string][] = [
  ['left', 'justifyLeft', 'Align left', '⇧L', 'M4 5h12M4 10h7M4 15h10'],
  ['center', 'justifyCenter', 'Centre', '⇧E', 'M4 5h12M6.500 10h7M5 15h10'],
  ['right', 'justifyRight', 'Align right', '⇧R', 'M4 5h12M9 10h7M6 15h10'],
];

/** The same buttons for whole notes and, while typing, for the selected words and lines. */
function FormatButtons({ on, style, align }: { on: ReadonlySet<string>; style: (s: Style, c: (typeof STYLE_BUTTONS)[number][1]) => void; align: (a: Align, c: (typeof ALIGN_BUTTONS)[number][1]) => void }) {
  return (
    <div className="row">
      {STYLE_BUTTONS.map(([s, c, label, k]) => (
        <button key={s} className={`fmt fmt-${s}${on.has(s) ? ' on' : ''}`} aria-pressed={on.has(s)} onClick={() => style(s, c)} title={`${label} (${MOD}${k})`} aria-label={label}>{label[0]}</button>
      ))}
      <hr />
      {ALIGN_BUTTONS.map(([a, c, label, k, d]) => (
        <button key={a} className={on.has(a) ? 'on' : ''} aria-pressed={on.has(a)} onClick={() => align(a, c)} title={`${label} (${MOD}${k})`} aria-label={label}><I><path d={d} /></I></button>
      ))}
    </div>
  );
}

/** Small, normal, large or huge, the same for everything that has text. */
function Sizes({ ids }: { ids: Iterable<string> }) {
  const now = useBoard((s) => [...ids].map((id) => s.doc.nodes[id]).find((n) => n && canSize(n))?.size);
  return (
    <div className="row sizes" role="group" aria-label="Text size">
      {TEXT_SIZES.map((t) => <button key={t.name} className={now === t.size ? 'on' : ''} aria-pressed={now === t.size} aria-label={`${t.name} text`} title={`${t.name} text`} onClick={() => act.textSize(t.size)}>{t.short}</button>)}
    </div>
  );
}

function WholeFormat() {
  const doc = useBoard((s) => s.doc);
  const selection = useBoard((s) => s.selection);
  const n = [...selection].map((id) => doc.nodes[id]).find((q) => q && !isFixed(q.kind));
  const on = new Set<string>();
  if (n) {
    const l = lookOf(doc, n.id);
    if (l.bold) on.add('b');
    for (const s of ['i', 'u', 's'] as const) if (hasAll(n, s)) on.add(s);
    if (!n.aligns) on.add(l.align);
  }
  return (
    <div className="colours">
      {n && <FormatButtons on={on} style={(s) => act.format(s)} align={(a) => act.align(a)} />}
      <Sizes ids={selection} />
    </div>
  );
}

/** Follows the note being typed in. Pressing a button must not take the cursor out of the text. */
export function FormatBar() {
  const id = useBoard((s) => (s.editing && !s.editing.edge && !s.focus && s.doc.nodes[s.editing.id]?.kind !== 'section' ? s.editing.id : null));
  return id ? <FormatBarBody key={id} id={id} /> : null;
}

function FormatBarBody({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const prompt = useBoard((s) => !!s.editing?.prompt);
  const [on, setOn] = useState<ReadonlySet<string>>(new Set());
  const look = () => {
    const now = new Set<string>();
    for (const [s, c] of STYLE_BUTTONS) if (document.queryCommandState(c)) now.add(s);
    const at = getSelection()?.focusNode;
    const el = at instanceof HTMLElement ? at : at?.parentElement;
    if (el?.closest('[contenteditable]')) {
      const a = getComputedStyle(el).textAlign;
      now.add(a === 'center' || a === 'right' ? a : 'left');
    }
    setOn(now);
  };
  useEffect(() => {
    look();
    document.addEventListener('selectionchange', look);
    return () => document.removeEventListener('selectionchange', look);
  }, []);
  useLayoutEffect(() => {
    const place = () => beside(ref.current, [id]);
    place();
    return useBoard.subscribe(place);
  }, [id]);
  const run = (c: Parameters<typeof command>[0]) => { command(c); look(); };
  return (
    <div ref={ref} className="pill" onPointerDown={(e) => e.preventDefault()}>
      <FormatButtons on={on} style={(_, c) => run(c)} align={(_, c) => run(c)} />
      <hr />
      <Sizes ids={[id]} />
      {act.promptable(id) && <><hr /><button className={`wide${prompt ? ' on' : ''}`} aria-pressed={prompt} onClick={act.togglePrompt} title="Shown until someone writes something here">Placeholder</button></>}
    </div>
  );
}

/** Puts a bar above these nodes, or below when there is no room. */
function beside(el: HTMLElement | null, ids: Iterable<string>) {
  const { doc: d, camera: c } = get();
  const box = unionRect([...ids].map((id) => d.nodes[id]).filter(Boolean).map(withName));
  if (!box || !el) return;
  const above = box.y * c.z + c.y - 54;
  const y = above > 62 ? above : Math.min((box.y + box.h) * c.z + c.y + 16, innerHeight - 120);
  const x = (box.x + box.w / 2) * c.z + c.x - el.offsetWidth / 2;
  el.style.transform = `translate(${Math.round(Math.max(12, Math.min(innerWidth - el.offsetWidth - 12, x)))}px, ${Math.round(Math.max(62, y))}px)`;
}

/** A few options right beside what was clicked. Everything else is one right-click away. */
export function Pill() {
  const show = useBoard((s) => s.pill && !s.focus && !s.dragging && !s.editing && !s.menu && s.tool === 'select' && s.selection.size > 0);
  return show ? <PillBody /> : null;
}

function PillBody() {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<'color' | 'type' | 'text' | 'penpot' | null>(null);
  const doc = useBoard((s) => s.doc);
  const selection = useBoard((s) => s.selection);
  const list = [...selection].map((id) => doc.nodes[id]).filter(Boolean);
  const one = list.length === 1 ? list[0] : null;
  const section = list.some((n) => isFixed(n.kind));
  const swatches = list.length > 0 && list.every((n) => n.kind === 'color') ? list : null;
  const playing = useBoard((s) => s.playing);
  const palette = one?.kind === 'section' && act.swatchesIn([one.id]).length > 0;
  useEffect(() => setOpen(null), [selection]);
  useLayoutEffect(() => {
    const place = () => beside(ref.current, get().selection);
    place();
    return useBoard.subscribe(place);
  }, [open, selection]);
  // A video that is on has what it needs right under it.
  if (!list.length || (one && playing === one.id)) return null;
  return (
    <div ref={ref} className="pill">
      {open && <div className="pill over">{open === 'penpot' ? (
        <div className="row">
          <button className="wide" onClick={() => { act.toPenpot(selection, 'library'); setOpen(null); }}>Colour library</button>
          <button className="wide" onClick={() => { act.toPenpot(selection, 'tokens'); setOpen(null); }}>Design tokens</button>
        </div>
      ) : open === 'color' ? <Swatches /> : open === 'type' ? <Types onPick={() => setOpen(null)} /> : <WholeFormat />}</div>}
      {swatches && <SwatchTools list={swatches} />}
      {one && isWidget(one.kind) && <WidgetTools node={one} />}
      {list.every((n) => n.kind === 'sticker') && <StickerChoice now={list[0].sticker} />}
      {one?.kind === 'web' && youtube(one.url) && <button className="wide" onClick={() => useLink(one.id)} title="Space">Play</button>}
      {one?.kind === 'web' && youtube(one.url) && <button className="wide" onClick={() => expandVideo(one.id)} title="Enter">Watch large</button>}
      {one?.kind === 'web' && <button className="wide" onClick={() => openLink(one.id)} title={youtube(one.url) ? 'In a new tab' : 'In a new tab (Space)'}>Open</button>}
      {one?.kind === 'image' && <button className="wide" onClick={() => void coloursOf(one.id)} title="Swatches with the main colours of this picture">{ICONS.color}Get colours</button>}
      {palette && <RollButton />}
      {(swatches || palette) && <PenpotButton open={open === 'penpot'} onOpen={() => setOpen(open === 'penpot' ? null : 'penpot')} />}
      {list.every(takesColour) && <button onClick={() => setOpen(open === 'color' ? null : 'color')} title="Colour" aria-expanded={open === 'color'}><i className="ink" style={{ background: tonesOf(doc, list[0].id).fill }} /></button>}
      {!section && <button onClick={() => setOpen(open === 'type' ? null : 'type')} title="Turn into" aria-expanded={open === 'type'}>{ICONS[list[0].kind]}<Caret /></button>}
      {list.some((n) => canSize(n) && n.kind !== 'web' && n.kind !== 'color') && <button onClick={() => setOpen(open === 'text' ? null : 'text')} title="Text" aria-expanded={open === 'text'}><b className="fmt">B</b><Caret /></button>}
      {list.every((n) => n.kind === 'section') && <FlowChoice now={list.every((n) => n.flow === list[0].flow) ? (list[0].flow ?? 'free') : null} />}
      {!one && <button onClick={act.group} title={`Put in a section (${MOD}G)`}>{ICONS.section}</button>}
      <button onClick={openMenu} title="More (/)"><I><path d="M5 10h.01M10 10h.01M15 10h.01" strokeWidth="2.500" /></I></button>
    </div>
  );
}
/** How a section treats what is put in it. */
const FLOWS: { to: 'free' | 'row' | 'column'; label: string; icon: ReactNode }[] = [
  { to: 'free', label: 'Place freely', icon: <I><rect x="3" y="3.500" width="6" height="6" rx="1.200" /><rect x="11.500" y="6" width="5.500" height="5.500" rx="1.200" /><rect x="5" y="12" width="5" height="5" rx="1.200" /></I> },
  { to: 'row', label: 'Line up in a row', icon: <I><rect x="2" y="7" width="4.500" height="6" rx="1.200" /><rect x="7.800" y="7" width="4.500" height="6" rx="1.200" /><rect x="13.600" y="7" width="4.500" height="6" rx="1.200" /></I> },
  { to: 'column', label: 'Line up in a column', icon: <I><rect x="6" y="2" width="8" height="4.300" rx="1.200" /><rect x="6" y="7.800" width="8" height="4.300" rx="1.200" /><rect x="6" y="13.600" width="8" height="4.300" rx="1.200" /></I> },
];
const FlowChoice = ({ now }: { now: 'free' | 'row' | 'column' | null }) => (
  <div className="row" role="group" aria-label="How things lie in it">
    {FLOWS.map((f) => <button key={f.to} className={now === f.to ? 'on' : ''} aria-pressed={now === f.to} title={f.label} aria-label={f.label} onClick={() => act.flow(f.to === 'free' ? undefined : f.to)}>{f.icon}</button>)}
  </div>
);

/** Where the colours can go in Penpot. Both keep their names, and sending again updates them. */
const PenpotButton = ({ open, onOpen }: { open: boolean; onOpen: () => void }) => (
  <button className="wide" onClick={onOpen} aria-expanded={open} title="Use these colours in Penpot">Add to Penpot<Caret /></button>
);
const RollButton = () => (
  <button onClick={() => act.roll()} title="Other colours (Tab)" aria-label="Other colours"><I><path d="M4 8.500a6.200 6.200 0 0111.300-1.700M16 11.500a6.200 6.200 0 01-11.300 1.700M15.500 3.500v3.500H12M4.500 16.500V13H8" /></I></button>
);

function StickerChoice({ now }: { now?: StickerName }) {
  return (
    <div className="row sticker-row">
      {STICKER_NAMES.map((s) => (
        <button key={s} className={s === now ? 'on' : ''} aria-pressed={s === now} title={`${STICKERS[s].label}${s === now ? ' (Tab for the next)' : ''}`} aria-label={STICKERS[s].label} onClick={() => act.setSticker(s)}><Sticker name={s} /></button>
      ))}
    </div>
  );
}

/** For swatches: change it, see whether text can be read on it, make shades, use it in Penpot. */
function SwatchTools({ list }: { list: BoardNode[] }) {
  const [first, second] = list;
  const hex = first.hex!;
  // Two swatches are compared with each other, one with white and black text.
  const pairs: [string, string, string][] = second && list.length === 2 ? [[hex, second.hex!, 'These two together']] : list.length === 1 ? [[hex, '#FFFFFF', 'White text'], [hex, '#000000', 'Black text']] : [];
  return (
    <>
      <label className="mix" title="Change the colour" style={{ background: hex }}>
        <input type="color" value={hex.toLowerCase()} aria-label="Change the colour" onInput={(e) => act.mixColor(e.currentTarget.value)} onBlur={act.mixed} />
      </label>
      {pairs.map(([back, ink, label]) => {
        const ratio = contrast(back, ink);
        const fine = ratio >= 4.5;
        return (
          <span key={label} className="readable" title={`${label}: ${ratio.toFixed(1)} to 1. ${fine ? 'Easy to read' : ratio >= 3 ? 'Only for large text' : 'Hard to read'}`} style={{ background: back, color: ink }}>
            Aa {ratio.toFixed(1)}{fine ? ' ✓' : ''}
          </span>
        );
      })}
      {!second && <button className="wide" onClick={() => act.shadesOf(first.id)}>Shades</button>}
      <RollButton />
    </>
  );
}

const Caret = () => <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.500" aria-hidden="true"><path d="M1.500 3L4 5.500 6.500 3" /></svg>;

interface Item { label: string; keys?: string; icon?: ReactNode; run: () => void; /** Only listed while searching, because a row of buttons already shows it. */ quiet?: boolean; gap?: boolean }

function itemsFor(menu: Menu): Item[] {
  const { doc, selection, edge } = get();
  const { x, y } = menu.at;
  const add: Item[] = TOOLS.slice(1).filter((t) => !act.MAKE[t]).map((t) => ({
    label: NAMES[t], keys: KEYS[t], icon: ICONS[t], run: () => (t === 'sketch' ? usePencil({ erase: false, shapes: false }) : act.place(t as Kind, x, y)),
  }));
  const templates: Item[] = TEMPLATES.map((t) => ({ label: `${t.name} template`, quiet: true, run: () => act.insert(t.make(), x, y) })).concat(useOwn.getState().list.map((t) => ({ label: `${t.name} template`, quiet: true, run: () => void useTemplate(t, { x, y }) })));
  if (menu.on === 'board') {
    return [
      ...add,
      { label: 'Random colour', keys: 'K', icon: ICONS.color, run: () => act.newColor({ x, y }) },
      { label: 'Sticker', keys: 'X', icon: ICONS.sticker, run: () => act.newSticker({ x, y }) },
      { label: 'Timer', keys: 'A', icon: ICONS.timer, run: () => act.newWidget('timer', { x, y }) },
      { label: 'Dice', keys: 'G', icon: ICONS.dice, run: () => act.newWidget('dice', { x, y }) },
      { label: 'Image…', keys: 'I', icon: ICONS.image, run: chooseImages },
      { label: 'Draw shapes', keys: 'W', icon: ICONS.sketch, run: () => usePencil({ erase: false, shapes: true }) },
      { label: 'Templates…', gap: true, run: () => set({ gallery: { at: { x, y } } }) },
      ...templates,
      { label: 'Save board as template', run: () => void saveTemplate() },
      { label: 'Import a template…', quiet: true, run: chooseTemplates },
      { label: 'Find…', keys: `${MOD}F`, run: openFind },
      ...(host.isEmbedded ? [{ label: 'Home', keys: 'H', run: host.goHome }] : []),
      { label: 'Select everything', keys: `${MOD}A`, run: () => select(visibleIds(doc)) },
      { label: 'Show everything', keys: '⇧1', run: () => fitBoard(true) },
      { label: get().focus ? 'Show buttons' : 'Hide buttons', keys: 'F', run: () => host.setFocusMode(!get().focus) },
      { label: 'Settings…', keys: ',', run: host.openSettings },
      { label: 'Match Penpot’s theme', quiet: true, run: () => host.chooseTheme('auto') },
      { label: 'Light mode', quiet: true, run: () => host.chooseTheme('light') },
      { label: 'Dark mode', quiet: true, run: () => host.chooseTheme('dark') },
    ];
  }
  if (menu.on === 'edge' && edge) {
    return [
      { label: doc.edges[edge]?.label ? 'Edit label' : 'Add label', keys: 'Enter', run: () => act.editEdge(edge) },
      { label: 'Flip direction', keys: 'L', run: () => act.flip(edge) },
      { label: 'Delete', keys: '⌫', gap: true, run: act.remove },
    ];
  }
  const list = [...selection].map((id) => doc.nodes[id]).filter(Boolean);
  const one = list.length === 1 ? list[0] : null;
  const sections = list.filter((n) => n.kind === 'section');
  const video = one?.kind === 'web' && !!youtube(one.url);
  const tinted = list.some(takesColour);
  const loose = list.filter((n) => !n.parent && n.kind !== 'section' && !childrenOf(doc, n.id).length);
  return [
    ...(video ? [
      { label: get().playing === one!.id && !get().paused ? 'Pause' : 'Play', keys: 'Space', run: () => useLink(one!.id) },
      { label: 'Watch large', keys: 'Enter', run: () => expandVideo(one!.id) },
      ...(get().playing === one!.id ? [{ label: 'Stop', keys: 'Esc', run: stopVideo }] : []),
    ] : []),
    ...(one?.kind === 'web' ? [{ label: video ? 'Open on YouTube' : 'Open link', keys: video ? undefined : 'Space', run: () => openLink(one.id) }] : []),
    // Sites that do not give their name get one from the address, which may need a hand. Videos always have theirs.
    ...(one && !isSilent(one.kind) && !video ? [{ label: one.bare ? 'Show name' : one.kind === 'section' || one.kind === 'web' ? 'Rename' : 'Edit text', keys: one.bare ? undefined : 'Enter', run: () => (one.bare ? act.nameless(false) : act.edit(one.id)) }] : []),
    ...(one && isWidget(one.kind) ? [{ label: one.kind === 'timer' ? 'Start or pause' : 'Roll', keys: 'Space', run: () => useWidget(one.id) }] : []),
    ...(one?.kind === 'image' ? [{ label: 'Get its colours', icon: ICONS.color, run: () => void coloursOf(one.id) }] : []),
    ...(one?.kind === 'color' ? [{ label: 'Make shades', icon: ICONS.color, run: () => act.shadesOf(one.id) }] : []),
    ...(act.swatchesIn(selection).length ? [
      { label: 'Other colours', keys: 'Tab', run: () => act.roll() },
      { label: 'Add to Penpot’s colour library', run: () => act.toPenpot(selection, 'library') },
      { label: 'Add to Penpot’s design tokens', run: () => act.toPenpot(selection, 'tokens') },
    ] : []),
    ...(one?.kind === 'sticker' ? STICKER_NAMES.filter((q) => q !== one.sticker).map((q) => ({ label: STICKERS[q].label, icon: <Sticker name={q} />, run: () => act.setSticker(q) })) : []),
    ...(one && one.kind !== 'section' && !isMark(one.kind) ? [
      ...(isFixed(one.kind) ? [] : [{ label: 'Add connected idea', keys: 'Tab', run: () => act.child(one.id) }]),
      { label: one.kind === 'web' || one.kind === 'image' ? 'Add a note beside it' : 'Add another beside it', keys: ENTER, run: () => act.beside(one.id) },
      { label: 'Connect to…', keys: 'L', run: act.startLink },
    ] : []),
    ...(one && childrenOf(doc, one.id).length ? [{ label: one.collapsed ? 'Show branches' : 'Hide branches', keys: `${MOD}/`, run: () => act.collapse(one.id) }] : []),
    ...(one && isMoved(doc, one.id) ? [{ label: 'Tidy up this mind map', run: act.tidy }] : []),
    ...(loose.length > 1 && loose.length === list.length ? [{ label: 'Make a mind map of these', run: act.gather }] : []),
    { label: 'Put in a section', keys: `${MOD}G`, gap: true, run: act.group },
    ...(sections.length && sections.length === list.length ? [
      ...FLOWS.filter((q) => sections.some((n) => (n.flow ?? 'free') !== q.to)).map((q) => ({ label: q.label, icon: q.icon, run: () => act.flow(q.to === 'free' ? undefined : q.to) })),
      ...(sections.some((n) => !n.bare) ? [{ label: 'Hide name', run: () => act.nameless(true) }] : []),
    ] : []),
    ...(sections.length ? [{ label: 'Remove section, keep contents', keys: `⇧${MOD}G`, run: act.ungroup }] : []),
    ...(list.some((n) => canPrompt(n) && n.text.trim() && !n.tip) ? [{ label: 'Make this a placeholder', run: act.makePrompts }] : one && canPrompt(one) ? [{ label: one.tip ? 'Edit placeholder' : 'Write a placeholder', run: () => act.editPrompt(one.id) }] : []),
    { label: 'Save as template', run: () => void saveTemplate(selection) },
    ...(list.some(canSize) ? TEXT_SIZES.map((t) => ({ label: `${t.name} text`, quiet: true, run: () => act.textSize(t.size) })) : []),
    { label: 'Duplicate', keys: `${MOD}D`, run: act.duplicate },
    { label: 'Delete', keys: '⌫', run: act.remove },
    ...(sections.length || isFixed(one?.kind) ? [] : TURN_INTO.map((k, i) => ({ label: `Turn into ${lower(k)}`, keys: `${ALT}${i + 1}`, icon: ICONS[k], quiet: true, run: () => act.reshape(k) }))),
    ...(sections.length || isFixed(one?.kind) ? [] : [
      ...STYLE_BUTTONS.map(([s, , label, k]) => ({ label, keys: MOD + k, quiet: true, run: () => act.format(s) })),
      ...ALIGN_BUTTONS.map(([a, , label, k]) => ({ label: a === 'center' ? 'Centre text' : `${label} text`, keys: MOD + k, quiet: true, run: () => act.align(a) })),
    ]),
    ...(tinted ? COLORS : []).map((c) => ({ label: `${name(c)} colour`, quiet: true, run: () => act.recolor(c) })),
  ];
}

export function ContextMenu() {
  const menu = useBoard((s) => s.menu);
  return menu ? <MenuBody key={`${menu.x},${menu.y},${menu.on}`} menu={menu} /> : null;
}

function MenuBody({ menu }: { menu: Menu }) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [items] = useState(() => itemsFor(menu));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((i) => (words.length ? words.every((w) => i.label.toLowerCase().includes(w)) : !i.quiet));
  const close = () => set({ menu: null });
  const run = (i?: Item) => { if (!i) return; close(); i.run(); };
  const plain = menu.on === 'nodes' && !words.length;
  const tinted = useBoard((s) => [...s.selection].some((id) => s.doc.nodes[id] && takesColour(s.doc.nodes[id])));
  const section = useBoard((s) => [...s.selection].some((id) => isFixed(s.doc.nodes[id]?.kind)));

  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.left = `${Math.max(8, Math.min(menu.x, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(menu.y, innerHeight - el.offsetHeight - 8))}px`;
    input.current!.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const press = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('blur', close);
    return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('blur', close); };
  }, []);

  return (
    <div
      ref={ref}
      className="panel context"
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % shown.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + shown.length) % shown.length); }
        else if (e.key === 'Enter' && e.target === input.current) { e.preventDefault(); run(shown[at] ?? (words.length ? shown[0] : undefined)); }
      }}
    >
      <input ref={input} value={query} placeholder={menu.on === 'board' ? 'Add or find…' : 'Find an action…'} aria-label="Find an action" onChange={(e) => { setQuery(e.target.value); setAt(e.target.value ? 0 : -1); }} />
      {plain && tinted && <><Swatches onPick={close} />{!section && <Types onPick={close} />}<hr /></>}
      <div className="list">
        {shown.map((i, n) => (
          <button key={i.label} role="menuitem" className={`${n === at ? 'at' : ''}${i.gap && !words.length ? ' gap' : ''}`} onPointerEnter={() => setAt(n)} onClick={() => run(i)}>
            {i.icon}<span>{i.label}</span>{i.keys && <kbd>{i.keys}</kbd>}
          </button>
        ))}
        {!shown.length && <p>Nothing called “{query}”</p>}
      </div>
    </div>
  );
}

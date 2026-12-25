import { type CSSProperties, useEffect, useRef, useState } from 'react';
import type { ColorKey, Paper, Prefs } from '../shared/model';
import { COLOR_NAMES, COLORS, DEFAULT_COLOR, DEFAULT_FONT, FONTS, gridOf, matFill, matIsDark, matOf, MOST_LINES, NEW_FONT, PALETTE, patternOf, USUAL_LINES } from '../shared/style';
import * as act from './actions';
import { fitBoard, zoomBy } from './camera';
import * as host from './host';
import { Find, openFind } from './Find';
import { BoardsMenu } from './Boards';
import { DockChoice } from './Dock';
import { LightOrDark, MatChoice } from './Home';
import { chooseImages } from './images';
import { TOOL_ART } from './objects';
import { usePencil } from './keys';
import { ALT, I, ICONS, KEYS, MOD, NAMES, Sticker } from './items';
import { STICKER_NAMES, STICKERS, type StickerName } from '../shared/stickers';
import { penColor } from './Board';
import { ALIGN_BUTTONS } from './Menu';
import { family } from './measure';
import { playThing } from './sound';
import { commit, get, notify, redo, freshDrop, showStrip, set, undo, useBoard, type Pen, type SaveState, type ThemeChoice, type Tool } from './store';

const SAVE_TEXT: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  'other-page': 'Saved here. Penpot is on another page',
  gone: 'The drawing was deleted in Penpot',
  changed: 'Changed by someone else',
  failed: 'Penpot is not accepting changes. Retrying',
};

export function TopBar() {
  const name = useBoard((s) => s.doc.name);
  const save = useBoard((s) => s.save);
  const canUndo = useBoard((s) => s.past.length > 0);
  const canRedo = useBoard((s) => s.future.length > 0);
  const finding = useBoard((s) => !!s.find);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);

  return (
    <div className="topbar">
      {host.isEmbedded && <button onClick={() => { act.finish(); host.goHome(); }} title="Home (H)" aria-label="Home"><I><path d="M3.500 9.500L10 4l6.500 5.500M5.300 8.200V16h9.400V8.200M8.300 16v-4.200h3.400V16" /></I></button>}
      <div className="holder" ref={menu}>
        <input
          className="name"
          value={name}
          aria-label="Board name"
          size={Math.min(32, Math.max(5, name.length))}
          onChange={(e) => commit({ ...get().doc, name: e.target.value }, true)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
        />
        <button className="slim" onClick={() => setOpen(!open)} aria-expanded={open} title="Boards"><I><path d="M6.500 8.500L10 12l3.500-3.500" /></I></button>
        {open && <BoardsMenu close={() => setOpen(false)} />}
      </div>
      <div className="grow" />
      <div className={`status ${save}`} role="status">
        {SAVE_TEXT[save]}
        {save === 'other-page' && <button onClick={host.goToBoard}>Go to its page</button>}
        {save === 'gone' && <button onClick={host.redraw}>Draw it again</button>}
      </div>
      {finding ? <Find /> : (
        <>
          <button onClick={undo} disabled={!canUndo} title={`Undo (${MOD}Z)`} aria-label="Undo"><I><path d="M7 5L3.500 8.500 7 12M4 8.500h8a4 4 0 010 8H9" /></I></button>
          <button onClick={redo} disabled={!canRedo} title={`Redo (${MOD}Shift+Z)`} aria-label="Redo"><I><path d="M13 5l3.500 3.500L13 12M16 8.500H8a4 4 0 000 8h3" /></I></button>
          <button onClick={openFind} title={`Find (${MOD}F)`} aria-label="Find"><I><circle cx="9" cy="9" r="5" /><path d="M13 13l3.500 3.500" /></I></button>
          <MatButton />
          <Settings />
          {host.isEmbedded && <button className="wide" onClick={host.shrink} title={`Shrink to a small window (${MOD}.)`}><I><path d="M9 4.500V9H4.500M11 15.500V11h4.500M9 9L4 4M11 11l5 5" /></I><span>Back to design</span></button>}
        </>
      )}
    </div>
  );
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    // Esc puts it away, and nothing else on the board hears it.
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  return ref;
}

const GEAR = 'M12.200 2h-.4a2 2 0 00-2 2v.2a2 2 0 01-1 1.700l-.4.300a2 2 0 01-2 0l-.2-.1a2 2 0 00-2.700.700l-.2.400a2 2 0 00.700 2.700l.2.100a2 2 0 011 1.700v.5a2 2 0 01-1 1.800l-.2.100a2 2 0 00-.7 2.700l.2.400a2 2 0 002.700.700l.2-.1a2 2 0 012 0l.4.300a2 2 0 011 1.700v.2a2 2 0 002 2h.4a2 2 0 002-2v-.2a2 2 0 011-1.700l.4-.3a2 2 0 012 0l.2.100a2 2 0 002.700-.7l.2-.4a2 2 0 00-.7-2.700l-.2-.1a2 2 0 01-1-1.700v-.5a2 2 0 011-1.800l.2-.1a2 2 0 00.700-2.700l-.2-.4a2 2 0 00-2.700-.7l-.2.100a2 2 0 01-2 0l-.4-.3a2 2 0 01-1-1.700V4a2 2 0 00-2-2z';

const DOUBLE_CLICK: [NonNullable<Prefs['doubleClick']>, string][] = [['note', 'Sticky note'], ['card', 'Card'], ['text', 'Text'], ['topic', 'Mind map'], ['nothing', 'Nothing']];

const PAPERS: [Paper, string][] = [['mat', 'Mat'], ['grid', 'Grid'], ['dots', 'Dots'], ['lines', 'Lines'], ['plain', 'Plain']];

const THEMES: [ThemeChoice, string][] = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];

/** How this board looks, how the plugin behaves, and everything that is needed only now and then. */
function Settings() {
  const open = useBoard((s) => s.settings);
  const close = () => set({ settings: false });
  const ref = useOutside(open, close);
  return (
    <div ref={ref} className="holder">
      <button onClick={() => (open ? close() : host.openSettings())} aria-expanded={open} title="Settings (,)" aria-label="Settings"><I><g transform="translate(.4 .4) scale(.8)" strokeWidth="1.9"><circle cx="12" cy="12" r="3" /><path d={GEAR} /></g></I></button>
      {open && <SettingsPanel close={close} />}
    </div>
  );
}

/** What the board lies on, always one click away. */
function MatButton() {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  const prefs = useBoard((s) => s.prefs);
  const mat = useBoard((s) => matOf(s.doc, s.prefs, host.themeOf(s)));
  const pattern = useBoard((s) => patternOf(s.doc, s.prefs, mat));
  const lines = useBoard((s) => gridOf(s.doc, s.prefs));
  const theme = useBoard(host.themeOf);
  // One pull on the slider is one step back.
  const pulling = useRef(false);
  const rest = () => { pulling.current = false; };
  const usual = matOf({}, prefs, theme) === mat && patternOf({}, prefs, mat) === pattern && lines === prefs.lines;
  const on = mat ? { '--canvas': matFill(mat), '--grid': matIsDark(mat) ? '#ffffff80' : '#211e4080' } : { '--canvas': 'var(--panel)', '--grid': 'color-mix(in srgb, var(--panel-ink) 45%, transparent)' };
  return (
    <div ref={ref} className="holder">
      <button onClick={() => setOpen(!open)} aria-expanded={open} title="Background" aria-label="Background"><i className="mat-chip" /></button>
      {open && (
        <div className="panel menu right mat-menu" role="dialog" aria-label="Background">
          <LightOrDark now={mat} theme={theme} />
          <MatChoice now={mat} onPick={(m) => act.setMat(m)} onMix={act.setMat} />
          <div className="papers" role="group" aria-label="Pattern" style={on as CSSProperties}>
            {PAPERS.map(([p, label]) => (
              <button key={p} className={p === pattern ? 'on' : ''} aria-pressed={p === pattern} onClick={() => act.setPaper(p)}><i data-paper={p} />{label}</button>
            ))}
          </div>
          {pattern !== 'plain' && (
            <label className="strength">
              {pattern === 'dots' ? 'Dots' : 'Lines'}
              <input
                type="range" min="0" max={MOST_LINES} value={lines ?? USUAL_LINES} aria-label={pattern === 'dots' ? 'How visible the dots are' : 'How visible the lines are'}
                aria-valuetext={`${(lines ?? USUAL_LINES) * 2} percent`} style={{ '--done': `${((lines ?? USUAL_LINES) / MOST_LINES) * 100}%` } as CSSProperties}
                onChange={(e) => { act.setLines(Number(e.target.value), pulling.current); pulling.current = true; }}
                onPointerUp={rest} onKeyUp={rest} onBlur={rest}
                onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); } }}
              />
            </label>
          )}
          {!usual && <button className="default" onClick={() => { host.setPrefs({ ...host.usualMat(mat ?? 'paper'), paper: pattern, lines }); notify('New boards will look like this.'); }}>Use for new boards too</button>}
        </div>
      )}
    </div>
  );
}

function SettingsPanel({ close }: { close: () => void }) {
  const font = useBoard((s) => s.doc.font ?? DEFAULT_FONT);
  const align = useBoard((s) => s.doc.align ?? 'left');
  const hand = useBoard((s) => !!s.doc.hand);
  const prefs = useBoard((s) => s.prefs);
  const theme = useBoard((s) => s.themeChoice);
  const [fonts, setFonts] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>('button')?.focus(); }, []);
  const isDefault = font === (prefs.font ?? NEW_FONT) && align === (prefs.align ?? 'left') && hand === !!prefs.hand;
  const then = (run: () => void) => () => { close(); run(); };
  return (
    <div className="panel menu right settings" ref={box} role="dialog" aria-label="Settings">
      <button className="option" aria-expanded={fonts} onClick={() => setFonts(!fonts)}>Font<span className="value" style={{ fontFamily: family(font) }}>{font}<I><path d={fonts ? 'M6 12l4-4 4 4' : 'M6 8l4 4 4-4'} /></I></span></button>
      {fonts && (
        <div className="fonts" role="group" aria-label="Font">
          {FONTS.map((f) => (
            <button key={f.name} className={f.name === font ? 'on' : ''} aria-pressed={f.name === font} onClick={() => act.setFont(f.name)}>
              <span style={{ fontFamily: family(f.name) }}>{f.name}</span>
            </button>
          ))}
          <label className="option">Handwriting on sticky notes<input type="checkbox" checked={hand} onChange={(e) => act.setHand(e.target.checked)} /></label>
        </div>
      )}
      <div className="option">
        Align notes
        <span className="row">
          {ALIGN_BUTTONS.map(([a, , label, , d]) => (
            <button key={a} className={a === align ? 'on' : ''} aria-pressed={a === align} aria-label={label} title={label} onClick={() => act.setAlign(a)}><I><path d={d} /></I></button>
          ))}
        </span>
      </div>
      {!isDefault && <button className="default" onClick={() => { host.setPrefs({ font, align, hand }); notify('New boards will start like this.'); }}>Use for new boards too</button>}
      <hr />
      <div className="option" role="group" aria-label="Theme">
        Theme
        <span className="row">{THEMES.map(([t, label]) => <button key={t} className={t === theme ? 'on' : ''} aria-pressed={t === theme} onClick={() => host.chooseTheme(t)}>{label}</button>)}</span>
      </div>
      <div className="option" role="group" aria-label="Toolbar">Toolbar<DockChoice /></div>
      <label className="option">Sounds<input type="checkbox" checked={prefs.sound !== false} onChange={(e) => { host.setPrefs({ sound: e.target.checked }); playThing('note'); }} /></label>
      <label className="option">
        Double-click adds
        <select value={prefs.doubleClick ?? 'note'} onChange={(e) => host.setPrefs({ doubleClick: e.target.value as Prefs['doubleClick'] })}>
          {DOUBLE_CLICK.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      <hr />
      <button className="option" onClick={then(() => host.setFocusMode(true))}>Hide buttons<kbd>F</kbd></button>
      {host.isEmbedded && !host.isPopped && <button className="option" onClick={then(host.popOut)}>Open in its own window</button>}
      <button className="option" onClick={then(() => set({ help: true }))}>Shortcuts<kbd>?</kbd></button>
    </div>
  );
}

export function Zoom() {
  const z = useBoard((s) => Math.round(s.camera.z * 100));
  return (
    <div className="zoom">
      <button onClick={() => zoomBy(0.8)} title="Zoom out"><I><path d="M5 10h10" /></I></button>
      <button className="pct" onClick={() => fitBoard(true)} title="Show everything (Shift+1)">{z}%</button>
      <button onClick={() => zoomBy(1.25)} title="Zoom in"><I><path d="M5 10h10M10 5v10" /></I></button>
    </div>
  );
}

export function Hint() {
  const empty = useBoard((s) => !Object.keys(s.doc.nodes).length && s.tool === 'select');
  const double = useBoard((s) => s.prefs.doubleClick !== 'nothing');
  return empty ? <p className="hint">{double ? 'Double-click or press N' : 'Press N'}</p> : null;
}

const SHIFT = '⇧';
/** Keys apart by a space are separate caps. A word like "Hold" or "to" stays a word. */
const HELP: { name: string; keys: [string, string][] }[] = [
  { name: 'Write', keys: [
    ['Enter', 'Write in it'],
    ['Esc', 'Done writing'],
    [`${MOD} B I U`, 'Bold, italic, underline'],
    [`${MOD} ${SHIFT} L E R`, 'Align left, centre, right'],
    [`${MOD} ${SHIFT} > <`, 'Larger or smaller text'],
  ] },
  { name: 'Go on from one', keys: [
    ['Tab', 'New connected idea'],
    [`${MOD} Arrows`, 'Another on that side'],
    ['L', 'Connect to another'],
    [`${MOD} G`, 'Put in a section'],
    [`${ALT} 1 to 7`, 'Turn into another type'],
  ] },
  { name: 'Move around', keys: [
    ['Arrows', 'Next one. ⇧ selects both'],
    [`${ALT} Arrows`, 'Move it. ⇧ resizes it'],
    ['Hold Space', 'Drag the view'],
    [`${SHIFT} 1`, 'Show everything'],
    [`${MOD} F`, 'Find'],
  ] },
  { name: 'Fast ways to add', keys: [
    ['1 to 8', 'One in that colour'],
    ['Tab', 'Change its type'],
    ['Hold N', 'Stamp several, any type'],
    [`${MOD} V`, 'Pictures, links, lists'],
  ] },
  { name: 'On a selected one', keys: [
    ['Space', 'Play, open, start or roll'],
    ['Enter', 'Watch a video large'],
    ['Tab', 'Other colour or sticker'],
    ['⌫', 'Delete'],
  ] },
  { name: 'Everything else', keys: [
    ['/', 'Search all actions'],
    ['W E', 'Rough shapes, eraser'],
    ['H', 'Home, and back'],
    ['F', 'Hide or show the tools'],
    [',', 'Settings'],
  ] },
];
const ADDS: Tool[] = ['note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'text', 'section', 'sketch', 'color', 'sticker', 'image', 'timer', 'dice'];

const Keys = ({ keys }: { keys: string }) => (
  <span className="caps">{keys.split(' ').map((k, i) => (k === 'Hold' || k === 'to' ? <i key={i}>{k}</i> : <kbd key={i}>{k}</kbd>))}</span>
);

export function Help() {
  const open = useBoard((s) => s.help);
  if (!open) return null;
  const close = () => set({ help: false });
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="help" role="dialog" aria-label="Shortcuts">
        <header>
          <h2>Shortcuts</h2>
          <button onClick={close} title="Close (Esc)" aria-label="Close"><I><path d="M6 6l8 8M14 6l-8 8" /></I></button>
        </header>
        <div className="help-tools">
          {ADDS.map((t) => (
            <button key={t} onClick={() => { close(); const make = act.MAKE[t]; if (make) make(); else if (t === 'image') chooseImages(); else if (t === 'sketch') usePencil({ erase: false }); else set({ tool: t }); }}>
              {TOOL_ART[t]}<span>{NAMES[t]}</span><kbd>{KEYS[t]}</kbd>
            </button>
          ))}
        </div>
        <div className="help-groups">
          {HELP.map((g) => (
            <section key={g.name}>
              <h3>{g.name}</h3>
              <dl>{g.keys.map(([k, v]) => <div key={k + v}><dt><Keys keys={k} /></dt><dd>{v}</dd></div>)}</dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Notices() {
  const notice = useBoard((s) => s.notice);
  const count = useBoard((s) => s.deleted.length);
  const changed = useBoard((s) => s.save === 'changed' && !!s.boardId);
  if (changed) {
    return (
      <div className="panel toast" role="alert">
        <span>Someone else changed this board.</span>
        <button className="wide" onClick={host.takeTheirs}>Open their version</button>
        <button className="wide" onClick={host.keepMineAside}>Keep mine as a copy</button>
      </div>
    );
  }
  if (count) {
    return (
      <div className="panel toast" role="alert">
        <span>{count === 1 ? 'A note was' : `${count} notes were`} deleted on the Penpot page.</span>
        <button className="wide" onClick={() => host.answerDeleted(true)}>Delete here too</button>
        <button className="wide" onClick={() => host.answerDeleted(false)}>Put back</button>
      </div>
    );
  }
  return notice ? <div className="panel toast" role="status"><span>{notice}</span></div> : null;
}

const WIDTHS: [string, number][] = [['Thin', 2], ['Medium', 3], ['Thick', 6]];
const INKS: Pen['color'][] = ['ink', 'violet', 'blue', 'pink', 'coral', 'yellow'];

export function PencilBar() {
  const show = useBoard((s) => s.tool === 'sketch' && !s.focus);
  const pen = useBoard((s) => s.pen);
  const erasing = useBoard((s) => s.pen.erase || s.rubbing);
  if (!show) return null;
  const use = (change: Partial<Pen>) => usePencil({ erase: false, ...change });
  return (
    <div className="pill penbar" role="toolbar" aria-label="Pencil">
      <button className={!erasing && pen.shapes ? 'on wide' : 'wide'} aria-pressed={!erasing && pen.shapes} onClick={() => use({ shapes: pen.erase || !pen.shapes })} title="Turn rough shapes into real ones (W)"><I><path d="M4 6.500c-.500 3 0 6 .500 6.500s4 .500 5.500 0M4 6.500c1.500-.500 5-.500 6 0M12 9.500l5 5M17 9.500l-5 5" /></I>Shapes</button>
      <hr />
      {INKS.map((c) => (
        <button key={c} className={`swatch${!erasing && pen.color === c ? ' on' : ''}`} onClick={() => use({ color: c })} title={c === 'ink' ? 'Pencil' : COLOR_NAMES[c as ColorKey]}>
          <i style={{ background: penColor(c), borderColor: 'transparent' }} />
        </button>
      ))}
      <hr />
      {WIDTHS.map(([name, w]) => (
        <button key={w} className={!erasing && pen.width === w ? 'on' : ''} onClick={() => use({ width: w })} title={name}><i className="nib" style={{ width: w * 2 + 2, height: w * 2 + 2 }} /></button>
      ))}
      <hr />
      <button className={erasing ? 'on' : ''} aria-pressed={erasing} onClick={() => use({ erase: !pen.erase })} title="Eraser (E, or hold Shift)"><I><path d="M8 16h8M4.500 11.500l6.500-7 5 4.500-6.200 7H7z" /></I></button>
      <button className="wide" onClick={act.endPencil} title="Esc">Done</button>
    </div>
  );
}

/**
 * What Tab and the numbers do right now: types on the left, colours on the right.
 * Clicking a colour picks it up, to drop with the mouse alone.
 */
export function StampBar() {
  const stamp = useBoard((s) => s.stamp);
  const strip = useBoard((s) => s.strip);
  const hand = useBoard((s) => s.hand);
  const fresh = useBoard((s) => { const id = freshDrop(s); return id ? s.doc.nodes[id] : null; });
  if (stamp?.kind === 'sticker') return <StickerBar now={stamp.sticker} />;
  if (!stamp && !strip && !fresh) return null;
  const kind = stamp?.kind ?? fresh?.kind ?? hand;
  const now = stamp ? (stamp.color ?? DEFAULT_COLOR[kind]) : fresh ? (fresh.color ?? DEFAULT_COLOR[kind]) : null;
  const pick = (color: ColorKey) => {
    if (fresh) return act.recolor(color);
    if (stamp) act.stampColor(color);
    else act.startStamp(kind, color);
  };
  return (
    <div className="pill penbar stampbar" role="toolbar" aria-label="Type and colour" onMouseDown={(e) => e.preventDefault()} onPointerEnter={() => { if (strip) showStrip(true); }} onPointerLeave={() => { if (strip) showStrip(false); }}>
      <div className="types">
        <span>{act.TURN_INTO.map((k) => <button key={k} className={k === kind ? 'on' : ''} aria-pressed={k === kind} aria-label={NAMES[k]} title={NAMES[k]} onClick={() => act.turnTo(k)}>{ICONS[k]}{stamp && <kbd>{KEYS[k]}</kbd>}</button>)}</span>
        {!stamp && <kbd>Tab</kbd>}
      </div>
      <hr />
      {COLORS.map((c, i) => (
        <button key={c} className={c === now ? 'on' : ''} aria-pressed={c === now} aria-label={`${c}, key ${i + 1}`} onClick={() => pick(c)}>
          {/* Always the strong note colours: the pale ones of cards and boxes are hard to tell apart this small. */}
          <i style={{ background: PALETTE[c].note }} />
          <kbd>{i + 1}</kbd>
        </button>
      ))}
    </div>
  );
}

/** Which sticker is in your hand. */
function StickerBar({ now }: { now?: StickerName }) {
  return (
    <div className="pill penbar stampbar stickerbar" role="toolbar" aria-label="Stickers" onMouseDown={(e) => e.preventDefault()}>
      {STICKER_NAMES.map((s, i) => (
        <button key={s} className={s === now ? 'on' : ''} aria-pressed={s === now} aria-label={`${STICKERS[s].label}, key ${i + 1}`} title={STICKERS[s].label} onClick={() => act.stampSticker(s)}>
          <Sticker name={s} />
          <kbd>{i + 1}</kbd>
        </button>
      ))}
      <hr />
      <button className="wide" onClick={act.endPencil} title="Esc">Done</button>
    </div>
  );
}

/** All that is left in focus mode. */
export function FocusCorner() {
  const show = useBoard((s) => s.focus);
  return show ? <button className="corner" onClick={() => host.setFocusMode(false)} title="Show buttons (F)" aria-label="Show buttons"><I><path d="M5 7h10M5 13h10" /></I></button> : null;
}

export function Compact() {
  const doc = useBoard((s) => s.doc);
  const save = useBoard((s) => s.save);
  const selection = useBoard((s) => s.selection);
  const popped = useBoard((s) => s.mode === 'popped');
  const deleted = useBoard((s) => s.deleted.length > 0);
  const [auto, setAuto] = useState(host.opensOnSelect);
  const n = selection.size === 1 ? doc.nodes[[...selection][0]] : null;
  if (deleted) return <div className="compact"><Notices /></div>;
  if (popped) {
    return (
      <div className="compact">
        <button className="primary" onClick={host.focusPopup}>Show board</button>
        <button className="plain" onClick={host.closePopup}>Bring it back</button>
        <small>Keep this open. It links the two.</small>
      </div>
    );
  }
  const trouble = save === 'saved' || save === 'saving' ? null : SAVE_TEXT[save];
  return (
    <div className="compact">
      <button className="primary" onClick={host.expand} title={doc.name}>{n?.text ? `Edit “${n.text.split('\n')[0].slice(0, 18)}”` : 'Open board'}</button>
      {trouble ? <span className="status">{trouble}</span> : (
        <label title="Open the board when you click it on the page">
          <input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); host.setOpenOnSelect(e.target.checked); }} /> <span>Open on click</span>
        </label>
      )}
    </div>
  );
}

import { create } from 'zustand';
import { isHidden, subtree, update } from '../shared/doc';
import { type BoardNode, isMark, isWidget } from '../shared/model';
import { fitBoard, show } from './camera';
import { play } from './sound';
import { commit, get, notify, select, set } from './store';

/** What the timers and dice are doing. Only on this screen, so it is not part of the board. */
interface Clock { left: number; ends: number | null; had: number }
interface Throw { face: number; turns: number; text: string; src?: string; from?: string; busy: boolean }
export const useWidgets = create<{ clocks: Record<string, Clock>; throws: Record<string, Throw> }>(() => ({ clocks: {}, throws: {} }));

export const USUAL_MINUTES = 5;
const minutesOf = (id: string) => get().doc.nodes[id]?.mins ?? USUAL_MINUTES;
export const leftOn = (id: string) => useWidgets.getState().clocks[id]?.left ?? minutesOf(id) * 60;
const written = () => Object.values(get().doc.nodes).filter((n) => n.text.trim() && !isWidget(n.kind)).length;
const clock = (id: string, change: Partial<Clock>) =>
  useWidgets.setState((s) => ({ clocks: { ...s.clocks, [id]: { ...(s.clocks[id] ?? { left: leftOn(id), ends: null, had: 0 }), ...change } } }));

let ticking = 0;
function tick() {
  const now = Date.now();
  for (const [id, c] of Object.entries(useWidgets.getState().clocks)) {
    if (!c.ends) continue;
    const left = Math.max(0, (c.ends - now) / 1000);
    if (left) clock(id, { left });
    else finished(id, c);
  }
  if (!Object.values(useWidgets.getState().clocks).some((c) => c.ends)) { clearInterval(ticking); ticking = 0; }
}

function finished(id: string, c: Clock) {
  clock(id, { left: 0, ends: null });
  const made = written() - c.had;
  notify(made > 0 ? `Time is up. You added ${made === 1 ? '1 thing' : `${made} things`}.` : 'Time is up.');
  play('done');
}

export function startOrPause(id: string) {
  const c = useWidgets.getState().clocks[id];
  if (c?.ends) return clock(id, { ends: null });
  const left = leftOn(id) || minutesOf(id) * 60;
  clock(id, { left, ends: Date.now() + left * 1000, had: c?.left && c.had ? c.had : written() });
  ticking ||= window.setInterval(tick, 250);
}

/** While running this shortens or lengthens what is left. */
export function setMinutes(id: string, mins: number, quiet = false) {
  const m = Math.max(1, Math.min(60, Math.round(mins)));
  const running = !!useWidgets.getState().clocks[id]?.ends;
  clock(id, { left: m * 60, ends: running ? Date.now() + m * 60_000 : null });
  if (m !== get().doc.nodes[id]?.mins) commit(update(get().doc, id, { mins: m }), quiet);
}

// ---- dice ----------------------------------------------------------------

export interface Choice { text: string; src?: string; from?: string }
/** What a dice picks from: its own list, else what is in the same section, else everything on the board. */
export function choicesOf(id: string): { from: 'list' | 'section' | 'board'; name: string; all: Choice[] } {
  const { doc } = get();
  const dice = doc.nodes[id];
  const own = dice.text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (own.length) return { from: 'list', name: 'your list', all: own.map((text) => ({ text })) };
  const usable = (n: BoardNode) => n.kind !== 'section' && !isMark(n.kind) && !isHidden(doc, n.id) && (!!n.text.trim() || n.kind === 'image');
  const pick = (n: BoardNode): Choice => ({ text: n.text.trim(), from: n.id, ...(n.kind === 'image' && { src: n.src }) });
  const section = dice.group ? doc.nodes[dice.group] : undefined;
  if (section) {
    const inside = Object.values(doc.nodes).filter((n) => n.group === section.id && !n.parent).flatMap((n) => subtree(doc, n.id)).map((q) => doc.nodes[q]);
    return { from: 'section', name: section.text.trim() || 'this section', all: inside.filter(usable).map(pick) };
  }
  return { from: 'board', name: 'this board', all: Object.values(doc.nodes).filter(usable).map(pick) };
}

const ROLL_MS = 850;
export function rollDice(id: string) {
  const before = useWidgets.getState().throws[id];
  if (before?.busy) return;
  const { all } = choicesOf(id);
  if (!all.length) return notify('Nothing to pick from yet. Write some notes, or give the dice its own list.');
  // Not the same one twice, as long as there is another.
  const rest = all.length > 1 ? all.filter((c) => (c.from ?? c.text) !== (before?.from ?? before?.text)) : all;
  const choice = rest[Math.floor(Math.random() * rest.length)];
  const face = Math.floor(Math.random() * 6);
  const put = (t: Partial<Throw>) => useWidgets.setState((s) => ({ throws: { ...s.throws, [id]: { ...s.throws[id], ...t } as Throw } }));
  play('roll');
  put({ face, turns: (before?.turns ?? 0) + 1, busy: true });
  setTimeout(() => {
    put({ ...choice, src: choice.src, from: choice.from, busy: false });
    if (choice.from) flash(choice.from);
  }, ROLL_MS);
}

/** Shows where on the board it is. */
function flash(id: string) {
  document.querySelector(`[data-node="${CSS.escape(id)}"]`)?.animate(
    [{ outline: '3px solid var(--accent)', outlineOffset: '3px' }, { outline: '3px solid var(--accent)', outlineOffset: '5px', offset: 0.6 }, { outline: '3px solid transparent', outlineOffset: '14px' }],
    { duration: 1600, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
  );
}
export function goTo(id: string) {
  if (!get().doc.nodes[id]) return fitBoard(true);
  select([id]);
  set({ pill: false });
  show([id]);
  setTimeout(() => flash(id), 200);
}

/** Space, Enter or a double-click on one. */
export const useWidget = (id: string) => (get().doc.nodes[id]?.kind === 'timer' ? startOrPause(id) : rollDice(id));
export const setList = (id: string, text: string, quiet: boolean) => commit(update(get().doc, id, { text }), quiet);

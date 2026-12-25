import { useEffect, useRef, useState } from 'react';
import { emptyDoc } from '../shared/doc';
import type { BoardDoc, BoardInfo } from '../shared/model';
import * as host from './host';
import { I } from './items';
import { saveTemplate } from './own';
import { set, useBoard } from './store';

/** Nobody names every board. One that was never named goes by the first words on it. */
export const titleOf = (b: BoardInfo) => (b.name.trim() && b.name !== 'Board' ? b.name : (b.words[0] ?? (b.count ? 'Board' : 'Empty board')));

/** The list knows boards as they were when it was made. The open one has moved on since. */
const live = (b: BoardInfo, doc: BoardDoc): BoardInfo => {
  const nodes = Object.values(doc.nodes);
  return { ...b, name: doc.name, count: nodes.length, words: nodes.map((n) => n.text.trim().split('\n')[0]).filter(Boolean).slice(0, 4) };
};

export const boardsOf = (n: number) => (n === 1 ? '1 board' : `${n} boards`);

/** The boards under the name of the open one. Each has its own small menu behind the three dots. */
export function BoardsMenu({ close }: { close: () => void }) {
  const boards = useBoard((s) => s.boards);
  const boardId = useBoard((s) => s.boardId);
  const doc = useBoard((s) => s.doc);
  const leaving = useBoard((s) => s.leaving);
  const gone = useBoard((s) => s.trash.at(-1));
  const [more, setMore] = useState<{ id: string; y: number } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { (box.current?.querySelector<HTMLElement>('.now .board-open') ?? box.current?.querySelector<HTMLElement>('.board-open'))?.focus(); }, []);

  const then = (run: () => void) => () => { close(); run(); };
  const keys = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    const at = document.activeElement as HTMLElement;
    const id = at.closest<HTMLElement>('[data-board]')?.dataset.board;
    if (e.key === 'Escape') { e.stopPropagation(); if (more) setMore(null); else close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const all = [...box.current!.querySelectorAll<HTMLElement>(more ? '.board-more button' : '.board-open, .plain')];
      all[(all.indexOf(at) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    }
    else if (id && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      const next = at.closest('[data-board]')!.nextElementSibling ?? at.closest('[data-board]')!.previousElementSibling;
      next?.querySelector<HTMLElement>('.board-open')?.focus();
      host.removeBoards([id]);
    }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); host.putBack(); }
  };

  return (
    <div className="panel menu boards-menu" ref={box} onKeyDown={keys}>
      <div className="boards-scroll" onScroll={() => setMore(null)}>
        {boards.map((q) => {
          const b = q.id === boardId ? live(q, doc) : q;
          const title = titleOf(b);
          return (
            <div key={b.id} data-board={b.id} className={`board-line${b.id === boardId ? ' now' : ''}${leaving.has(b.id) ? ' leaving' : ''}${more?.id === b.id ? ' more' : ''}`}>
              {naming === b.id ? (
                <input
                  autoFocus
                  defaultValue={b.name === 'Board' ? '' : b.name}
                  placeholder={title}
                  aria-label="Board name"
                  onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== b.name) host.renameBoard(b.id, name); setNaming(null); }}
                  onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.value = ''; if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); } }}
                />
              ) : (
                <>
                  <button className="board-open" onClick={then(() => { if (b.id !== boardId) host.openBoard(b.id); })}><span>{title}</span></button>
                  <button
                    className="board-dots"
                    aria-label={`More for ${title}`}
                    aria-expanded={more?.id === b.id}
                    onClick={(e) => {
                      const y = e.currentTarget.getBoundingClientRect().top - box.current!.getBoundingClientRect().top;
                      setMore(more?.id === b.id ? null : { id: b.id, y });
                    }}
                  >
                    <I><path d="M4.500 10h.01M10 10h.01M15.500 10h.01" strokeWidth="2.600" /></I>
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {gone && (
        <div className="boards-gone" role="status">
          <span>Deleted {gone.boards.length === 1 ? '1 board' : boardsOf(gone.boards.length)}</span>
          <button onClick={host.putBack} disabled={leaving.size > 0}>Put back</button>
        </div>
      )}
      <hr />
      <button className="plain" onClick={then(() => host.createBoard(emptyDoc('Board')))}>New board</button>
      <button className="plain" onClick={then(() => set({ gallery: { at: null } }))}>New from a template…</button>
      {boardId && <button className="plain" onClick={then(() => void saveTemplate())}>Save as template</button>}
      {more && (
        <div className="panel board-more" style={{ top: more.y }}>
          <button autoFocus onClick={() => { setNaming(more.id); setMore(null); }}>Rename</button>
          {more.id === boardId && <button onClick={then(host.detachCopy)}>Copy to the page</button>}
          <button onClick={() => { host.removeBoards([more.id]); setMore(null); }}>Delete</button>
        </div>
      )}
    </div>
  );
}

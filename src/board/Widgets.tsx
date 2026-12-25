import { type PointerEvent, useRef, useState } from 'react';
import type { BoardNode } from '../shared/model';
import { I } from './items';
import { registerNode } from './motion';
import { useBoard } from './store';
import { choicesOf, goTo, rollDice, setList, setMinutes, startOrPause, USUAL_MINUTES, useWidgets } from './tools';

const point = (angle: number, r: number) => [Math.sin(angle) * r, -Math.cos(angle) * r].map((v) => +v.toFixed(2));
const two = (n: number) => String(n).padStart(2, '0');

/** A disc that gets smaller, so you see how much time there is without reading. */
export function TimerView({ node: n, selected }: { node: BoardNode; selected: boolean }) {
  const clock = useWidgets((s) => s.clocks[n.id]);
  const left = clock?.left ?? (n.mins ?? USUAL_MINUTES) * 60;
  const dial = useRef<SVGSVGElement>(null);
  const turning = useRef<number | null>(null);
  const angle = (left / 3600) * Math.PI * 2;
  const [x, y] = point(angle, 74);
  const shown = Math.ceil(left);
  const turn = (e: PointerEvent) => {
    if (turning.current === null) return;
    const b = dial.current!.getBoundingClientRect();
    let a = Math.atan2(e.clientX - b.x - b.width / 2, -(e.clientY - b.y - b.height / 2));
    if (a < 0) a += Math.PI * 2;
    let m = (a / Math.PI / 2) * 60;
    // It stops at the top instead of jumping from an hour to nothing.
    if (turning.current > 45 && m < 15) m = 60;
    if (turning.current < 15 && m > 45) m = 1;
    turning.current = Math.max(1, m);
    setMinutes(n.id, m, true);
  };
  return (
    <div ref={(el) => registerNode(n.id, el)} data-node={n.id} className={`node widget timer${selected ? ' selected' : ''}${clock && !clock.left ? ' ringing' : ''}`} style={{ width: n.w, height: n.h }}>
      <svg ref={dial} viewBox="-92 -92 184 184" width="100%" height="100%" role="img" aria-label={`Timer, ${Math.floor(shown / 60)} minutes ${shown % 60} seconds left`}>
        <circle r="90" className="case" />
        <circle r="80" className="glass" />
        {Array.from({ length: 60 }, (_, i) => {
          const a = (i / 60) * Math.PI * 2;
          const [x1, y1] = point(a, i % 5 ? 81 : 79);
          const [x2, y2] = point(a, 85);
          return <path key={i} d={`M${x1} ${y1}L${x2} ${y2}`} className={i % 5 ? 'tick' : 'tick five'} />;
        })}
        {left > 0 && (left >= 3600 ? <circle r="74" className="disc" /> : <path className="disc" d={`M0 0V-74A74 74 0 ${angle > Math.PI ? 1 : 0} 1 ${x} ${y}Z`} />)}
        <circle r="34" className="case" />
        <text textAnchor="middle" y="7">{Math.floor(shown / 60)}:{two(shown % 60)}</text>
        <g data-own="" className="knob" onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); turning.current = left / 60; }} onPointerMove={turn} onPointerUp={() => { turning.current = null; }} onPointerCancel={() => { turning.current = null; }}>
          <circle cx={x} cy={y} r="18" fill="transparent" />
          <circle cx={x} cy={y} r="7" className="dotted" />
        </g>
      </svg>
    </div>
  );
}

const PIPS = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const FACES = ['rotateY(0deg)', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(-90deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];
const SHOWS = [[0, 0], [0, -90], [0, 180], [0, 90], [-90, 0], [90, 0]];

/** Picks one of your own things. The slip says which, and takes you there. */
export function DiceView({ node: n, selected }: { node: BoardNode; selected: boolean }) {
  // The board decides what there is to pick, so every change to it counts.
  useBoard((s) => s.doc);
  const thrown = useWidgets((s) => s.throws[n.id]);
  const picture = useBoard((s) => (thrown?.src ? s.pixels[thrown.src] : undefined));
  const { name, all } = choicesOf(n.id);
  const [rx, ry] = SHOWS[thrown?.face ?? 4];
  const turns = thrown?.turns ?? 0;
  const result = thrown && !thrown.busy && (thrown.text || thrown.src);
  return (
    <div ref={(el) => registerNode(n.id, el)} data-node={n.id} className={`node widget dice${selected ? ' selected' : ''}`} style={{ width: n.w, height: n.h }}>
      <div className={`cup${thrown?.busy ? ' rolling' : ''}`}>
        <div className="cube" style={{ transform: `rotateX(${-26 - turns * 360}deg) rotateY(${34 + turns * 360}deg) rotateX(${rx}deg) rotateY(${ry}deg)` }}>
          {FACES.map((f, i) => (
            <i key={f} style={{ transform: `${f} translateZ(34px)` }}>{Array.from({ length: 9 }, (_, k) => <b key={k} className={PIPS[i].includes(k) ? 'on' : ''} />)}</i>
          ))}
        </div>
      </div>
      {result ? (
        <button className="slip" key={turns} title={thrown.from ? 'Go to it' : undefined} onClick={() => thrown.from && goTo(thrown.from)}>
          {thrown.src && picture && picture !== 'missing' ? <img src={picture} alt="" /> : <span>{thrown.text}</span>}
        </button>
      ) : <p className="from">{thrown?.busy ? '' : all.length ? `${all.length} in ${name}` : 'Nothing to pick yet'}</p>}
    </div>
  );
}

/** Beside a selected timer or dice. */
export function WidgetTools({ node: n }: { node: BoardNode }) {
  const running = useWidgets((s) => !!s.clocks[n.id]?.ends);
  const [list, setListOpen] = useState(false);
  const quiet = useRef(false);
  if (n.kind === 'timer') {
    const now = n.mins ?? USUAL_MINUTES;
    return (
      <>
        <button className="wide" onClick={() => startOrPause(n.id)} title="Space">{running ? 'Pause' : 'Start'}</button>
        <hr />
        {[1, 5, 10, 25].map((m) => <button key={m} className={m === now ? 'on' : ''} aria-pressed={m === now} onClick={() => setMinutes(n.id, m)} title={`${m} minute${m > 1 ? 's' : ''}`}>{m}</button>)}
        <hr />
      </>
    );
  }
  return (
    <>
      {list && (
        <div className="pill over list">
          <textarea
            autoFocus
            defaultValue={n.text}
            rows={6}
            placeholder={'One per line.\nLeave it empty to pick from your notes.'}
            aria-label="What the dice picks from, one per line"
            onChange={(e) => { setList(n.id, e.target.value, quiet.current); quiet.current = true; }}
            onBlur={() => { quiet.current = false; }}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setListOpen(false); }}
          />
        </div>
      )}
      <button className="wide" onClick={() => rollDice(n.id)} title="Space">Roll</button>
      <button className="wide" aria-expanded={list} onClick={() => setListOpen(!list)}><I><path d="M7.500 5.500h9M7.500 10h9M7.500 14.500h9M3.800 5.500h.01M3.800 10h.01M3.800 14.500h.01" /></I>{n.text.trim() ? 'Own list' : 'Use own list'}</button>
      <hr />
    </>
  );
}

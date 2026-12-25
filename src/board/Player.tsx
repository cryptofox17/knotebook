import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { youtube, youtubePlayer } from '../shared/links';
import { isHidden, thumbHeight } from '../shared/doc';
import { calm } from './camera';
import { I } from './items';
import { openLink } from './links';
import { onMotion, rectOf } from './motion';
import { get, set, useBoard } from './store';

/**
 * The video that is on. It lies over the board instead of inside its card, and follows the card around. That way
 * it can grow to full size and back without the page inside starting over.
 */
const HOME = 'https://www.youtube-nocookie.com';
const ROUND = 12;
const GROW_MS = 260;

/** What the board does with the mouse. The picture passes it on, so the card can be moved and resized by it. */
export const video: { down?: (e: React.PointerEvent) => void; context?: (e: React.MouseEvent) => void } = {};

let frame: HTMLIFrameElement | null = null;
const tell = (message: object) => frame?.contentWindow?.postMessage(JSON.stringify(message), HOME);
export const pauseOrGo = () => {
  const paused = !get().paused;
  tell({ event: 'command', func: paused ? 'pauseVideo' : 'playVideo', args: '' });
  set({ paused });
};
/** Where the video is, as YouTube tells it a few times a second. */
const useClock = create<{ at: number; long: number }>(() => ({ at: 0, long: 0 }));
const seek = (at: number) => {
  tell({ event: 'command', func: 'seekTo', args: [at, true] });
  useClock.setState({ at });
};
export const stopVideo = () => set({ playing: null, theater: false, paused: false });

/** As large as fits, shaped like a video, with room for the bar underneath. */
function large() {
  const [w, h] = [innerWidth - 48, innerHeight - 24 - 64];
  const width = Math.min(w, (h * 16) / 9);
  const height = (width * 9) / 16;
  return { x: (innerWidth - width) / 2, y: 24 + (h - height) / 2, width, height };
}

export function Player() {
  const id = useBoard((s) => s.playing);
  const theater = useBoard((s) => s.theater);
  const node = useBoard((s) => (id ? s.doc.nodes[id] : undefined));
  const box = useRef<HTMLDivElement>(null);
  const link = youtube(node?.url);
  const gone = !!id && (!node || !link || isHidden(get().doc, id));

  useEffect(() => { if (gone) stopVideo(); }, [gone]);

  /** The mouse goes to YouTube only while there is something of theirs to press, such as skipping an ad.
      Otherwise its title and buttons would come up over the picture at every move. */
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!id) return;
    setOpen(true);
    useClock.setState({ at: 0, long: 0 });
    let moved = 0;
    const hear = (e: MessageEvent) => {
      if (e.origin !== HOME || e.source !== frame?.contentWindow || typeof e.data !== 'string') return;
      try {
        const { info } = JSON.parse(e.data) as { info?: { playerState?: number; currentTime?: number; duration?: number } };
        if (info?.playerState === 1 || info?.playerState === 2) set({ paused: info.playerState === 2 });
        // At the end it would show other videos. The card's own picture is calmer.
        if (info?.playerState === 0) stopVideo();
        if (info?.duration) useClock.setState({ long: info.duration });
        if (info?.currentTime !== undefined && info.currentTime !== useClock.getState().at) {
          if (info.currentTime > 0.2) { moved = Date.now(); setOpen(false); }
          useClock.setState({ at: info.currentTime });
        }
      } catch { /* not for us */ }
    };
    // It says it plays, but its clock stands still: that is an ad.
    const ad = setInterval(() => { if (!get().paused && moved && Date.now() - moved > 2500) setOpen(true); }, 800);
    window.addEventListener('message', hear);
    return () => { window.removeEventListener('message', hear); clearInterval(ad); };
  }, [id]);

  // While watching, everything else steps back until the mouse moves again.
  const watching = useBoard((s) => !!s.playing && !s.paused);
  useEffect(() => {
    const el = document.documentElement;
    if (!watching) return;
    let timer = 0;
    const wake = () => {
      delete el.dataset.watching;
      clearTimeout(timer);
      timer = window.setTimeout(() => { el.dataset.watching = ''; }, 1800);
    };
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', wake);
    return () => { clearTimeout(timer); delete el.dataset.watching; window.removeEventListener('pointermove', wake); window.removeEventListener('keydown', wake); };
  }, [watching]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !id) return;
    let moving = 0;
    const place = () => {
      const { theater: big, camera: c, doc } = get();
      let r = large();
      let round = 14;
      if (!big) {
        const n = rectOf(id);
        const card = doc.nodes[id];
        if (!n || !card) return;
        r = { x: n.x * c.z + c.x, y: n.y * c.z + c.y, width: n.w * c.z, height: thumbHeight(card) * c.z };
        round = ROUND * c.z;
        // The controls take the whole foot of the card, so no half line of its name looks out from under them.
        el.style.setProperty('--foot', `${Math.max(40, (n.h - thumbHeight(card)) * c.z)}px`);
      }
      el.style.transform = `translate(${r.x}px, ${r.y}px)`;
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
      el.style.setProperty('--round', big ? `${round}px` : `${round}px ${round}px 0 0`);
    };
    place();
    // Scrolling and zooming go on with the mouse over the picture.
    const wheel = (e: WheelEvent) => {
      if (get().theater) return;
      e.preventDefault();
      document.querySelector('.board')?.dispatchEvent(new WheelEvent('wheel', e));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const stop = useBoard.subscribe((s, before) => {
      if (s.theater !== before.theater && !calm()) {
        // Only this change glides. Following the card has to be immediate.
        el.classList.add('growing');
        clearTimeout(moving);
        moving = window.setTimeout(() => el.classList.remove('growing'), GROW_MS);
      }
      if (s.theater !== before.theater || s.camera !== before.camera || s.doc !== before.doc) place();
    });
    const still = onMotion(() => { if (!get().theater) place(); });
    window.addEventListener('resize', place);
    return () => { el.removeEventListener('wheel', wheel); stop(); still(); clearTimeout(moving); window.removeEventListener('resize', place); };
  }, [id]);

  if (!id || !node || !link || gone) return null;
  return (
    <>
      {theater && <div className="curtain" onPointerDown={() => set({ theater: false })} />}
      <div ref={box} className={`player${theater ? ' large' : ''}`}>
        <div className="screen">
          <iframe
            key={id}
            ref={(el) => { frame = el; }}
            src={youtubePlayer(link)}
            title={node.text}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => tell({ event: 'listening', id, channel: 'widget' })}
          />
          {!open && (theater
            ? <div className="glass-pane" onClick={pauseOrGo} onDoubleClick={() => set({ theater: false })} />
            : <div className="glass-pane" data-node={id} onPointerDown={(e) => video.down?.(e)} onContextMenu={(e) => video.context?.(e)} />)}
        </div>
        <Controls id={id} theater={theater} />
        {!theater && <span className="grip" data-node={id} data-resize onPointerDown={(e) => video.down?.(e)} />}
      </div>
    </>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Under the picture, never on it. There when the mouse is near or the video stands still, gone while you watch. */
function Controls({ id, theater }: { id: string; theater: boolean }) {
  const paused = useBoard((s) => s.paused);
  const { at, long } = useClock();
  return (
    <div className={`controls${paused ? ' paused' : ''}`} role="toolbar" aria-label="Video">
      <button onClick={pauseOrGo} title={`${paused ? 'Play' : 'Pause'} (Space)`} aria-label={paused ? 'Play' : 'Pause'}><I>{paused ? <path d="M7 4.500v11l9-5.500z" fill="currentColor" /> : <path d="M7 5v10M13 5v10" strokeWidth="2.600" />}</I></button>
      <input type="range" min="0" max={Math.max(1, long)} step="1" value={Math.min(at, long || 1)} aria-label="Place in the video" aria-valuetext={clock(at)} style={{ '--done': `${long ? (at / long) * 100 : 0}%` } as React.CSSProperties} onChange={(e) => seek(Number(e.target.value))} />
      <span>{long ? clock(theater ? at : long - at) : ''}</span>
      {theater && <button onClick={() => openLink(id)} title="Open on YouTube" aria-label="Open on YouTube"><I><path d="M11.500 4H16v4.500M16 4l-7 7M14 11.500V15a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h3.500" /></I></button>}
      <button onClick={() => set({ theater: !theater })} title={theater ? 'Back to the board (Esc)' : 'Watch large (Enter)'} aria-label={theater ? 'Back to the board' : 'Watch large'}><I><path d={theater ? 'M9 4.500V9H4.500M11 15.500V11h4.500M9 9L4 4M11 11l5 5' : 'M11.500 4H16v4.500M8.500 16H4v-4.500M16 4l-5 5M4 16l5-5'} /></I></button>
    </div>
  );
}

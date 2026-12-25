import './fonts';
import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Board } from './Board';
import { Find } from './Find';
import { Compact, FocusCorner, Help, Hint, Notices, PencilBar, StampBar, TopBar, Zoom } from './Chrome';
import { Toolbar } from './Dock';
import { Paints } from './objects';
import { GalleryPanel, Start } from './Home';
import { bakeGrain } from './grain';
import { followBoard } from './sound';
import { remember, start, themeOf } from './host';
import { listen } from './keys';
import { loadFonts } from './measure';
import { ContextMenu, FormatBar, Pill } from './Menu';
import { loadOwn } from './own';
import { Player } from './Player';
import { useBoard } from './store';
import './style.css';

function App() {
  const ready = useBoard((s) => s.ready);
  const open = useBoard((s) => !!s.boardId);
  const mode = useBoard((s) => s.mode);
  const focus = useBoard((s) => s.focus);
  const finding = useBoard((s) => !!s.find);
  const ground = useBoard((s) => `${s.boardId} ${s.doc.mat} ${s.doc.paper} ${s.prefs.mat} ${s.prefs.matLight} ${s.prefs.matDark} ${s.prefs.paper} ${themeOf(s)}`);
  // From here on the style sheet decides. What it makes of it is kept for the next time the window opens.
  useLayoutEffect(() => {
    if (!ready) return;
    document.documentElement.style.removeProperty('--canvas');
    const save = setTimeout(() => remember(getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim()), 300);
    return () => clearTimeout(save);
  }, [ready, ground]);
  if (!ready) return null;
  if (mode === 'popped') return <Compact />;
  if (!open) return <><Start /><Notices /></>;
  if (mode !== 'full') return <Compact />;
  return (
    <>
      <Board />
      <Player />
      <Hint />
      {!focus && <><TopBar /><Toolbar /><Zoom /></>}
      <FocusCorner />
      <PencilBar />
      <StampBar />
      {focus && finding && <div className="topbar"><div className="grow" /><Find /></div>}
      <Pill />
      <FormatBar />
      <Help />
      <Notices />
      <ContextMenu />
      <GalleryPanel />
    </>
  );
}

// Text is measured to size every note, so the font has to be there first.
void loadOwn();
void bakeGrain();
void loadFonts().then(() => {
  createRoot(document.getElementById('root')!).render(<><Paints /><App /></>);
  listen();
  followBoard();
  start();
});

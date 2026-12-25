import type { ReactNode } from 'react';
import type { Tool } from './store';

/** The tools as things lying on the edge of the mat. All in one light, from the top left, in purples and blues. */
/** `box` is what is really drawn: x, y, width, height. Each is centred on that and fitted to the same room,
    so they stand on one line and none looks bigger than the next. */
const ROOM = { w: 36, h: 34 };
function T({ box: [x, y, w, h], children }: { box: [number, number, number, number]; children: ReactNode }) {
  const s = Math.max(w / ROOM.w, h / ROOM.h) * 48;
  return <svg className="object" width="48" height="48" viewBox={`${x + w / 2 - s / 2} ${y + h / 2 - s / 2} ${s} ${s}`} aria-hidden="true">{children}</svg>;
}

/** Colours every drawing shares. Once on the page is enough. */
export const Paints = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      {([
        ['violet', '#9A6BFF', '#6A2BE2'], ['blue', '#6C9BFF', '#2F5CF0'], ['pink', '#FFC4EE', '#F08FD3'], ['lilac', '#E6DAFF', '#BFA6F7'], ['white', '#FFFFFF', '#E9E6F6'], ['yellow', '#FFEE8C', '#FFD84A'], ['night', '#4A4580', '#2A2652'], ['wood', '#FBE3C4', '#E9BE8C'],
      ] as const).map(([id, a, b]) => <linearGradient key={id} id={`p-${id}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>)}
    </defs>
  </svg>
);
const p = (name: string) => `url(#p-${name})`;

export const TOOL_ART: Partial<Record<Tool, ReactNode>> = {
  select: <T box={[9.5, 5.5, 31, 34.5]}><path d="M13 7.500l24.500 17-11 2.300-5.800 10.200z" fill={p('white')} stroke="#2A2652" strokeWidth="2.600" strokeLinejoin="round" /></T>,
  // A pad: the top sheet is coming off.
  note: <T box={[9, 7, 30, 35]}><path d="M9 13h30v27a2 2 0 01-2 2H11a2 2 0 01-2-2z" fill="#D9AC14" /><path d="M9 10h30v27H9z" fill="#F3C832" /><path d="M9 7h30v22.500L31 38H9z" fill={p('yellow')} /><path d="M39 29.500h-6a2 2 0 00-2 2V38z" fill="#D9AC14" /></T>,
  // Two index cards.
  card: <T box={[6, 5.4, 36.2, 34.6]}><rect x="9" y="7" width="32" height="24" rx="2.500" fill={p('lilac')} transform="rotate(6 25 19)" /><rect x="6" y="14" width="34" height="26" rx="2.500" fill={p('white')} /><path d="M11 21.500h15" stroke="#6A2BE2" strokeWidth="3" strokeLinecap="round" /><path d="M11 28h23M11 33.500h17" stroke="#A9BCF5" strokeWidth="2.400" strokeLinecap="round" /></T>,
  topic: <T box={[4, 5.5, 40, 37]}><path d="M18 24C29 24 23 11.500 34 11.500M18 24h16M18 24c11 0 5 12.500 16 12.500" fill="none" stroke="#B7A9EE" strokeWidth="3" /><rect x="4" y="16" width="19" height="16" rx="6" fill={p('violet')} /><rect x="30" y="5.500" width="14" height="11" rx="4" fill={p('pink')} /><rect x="30" y="18.500" width="14" height="11" rx="4" fill={p('blue')} /><rect x="30" y="31.500" width="14" height="11" rx="4" fill={p('lilac')} /></T>,
  rect: <T box={[5, 9, 38, 30]}><rect x="5" y="12" width="38" height="27" rx="5" fill="#2446C4" /><rect x="5" y="9" width="38" height="27" rx="5" fill={p('blue')} /><path d="M10 13.500h20" stroke="#fff" strokeOpacity=".45" strokeWidth="2.400" strokeLinecap="round" /></T>,
  ellipse: <T box={[5, 9, 38, 31]}><ellipse cx="24" cy="26" rx="19" ry="14" fill="#4E1DB0" /><ellipse cx="24" cy="23" rx="19" ry="14" fill={p('violet')} /><path d="M12.500 18.500c2.500-3 6-4.600 10-4.900" stroke="#fff" strokeOpacity=".5" strokeWidth="2.400" strokeLinecap="round" fill="none" /></T>,
  diamond: <T box={[4.5, 3.500, 39, 42]}><path d="M24 8l18 18-18 18L6 26z" fill="#C864AB" stroke="#C864AB" strokeWidth="3" strokeLinejoin="round" /><path d="M24 5l18 18-18 18L6 23z" fill={p('pink')} stroke="#F6A9DF" strokeWidth="3" strokeLinejoin="round" /><path d="M14 20l8.500-8.500" stroke="#fff" strokeOpacity=".7" strokeWidth="2.400" strokeLinecap="round" /></T>,
  // A printing block.
  text: <T box={[7, 6, 34, 36]}><path d="M8 10l5-4h28l-3 5z" fill="#8C7FE0" /><path d="M41 6v29l-4 6V11z" fill="#221E47" /><rect x="7" y="10" width="31" height="32" rx="3.500" fill={p('night')} /><path d="M14 21v-4h17v4M22.500 17v18M18 35h9" fill="none" stroke="#fff" strokeWidth="3.400" strokeLinecap="round" strokeLinejoin="round" /></T>,
  // A tray with things in it.
  section: <T box={[4, 10, 40, 32]}><rect x="4" y="13" width="40" height="29" rx="6" fill="#8F72DC" /><rect x="4" y="10" width="40" height="29" rx="6" fill={p('lilac')} /><rect x="8.500" y="14.500" width="31" height="20" rx="3.500" fill="#A98CF0" /><rect x="12" y="18" width="11" height="11" rx="1" fill={p('yellow')} /><rect x="25.500" y="20" width="11" height="11" rx="1" fill={p('pink')} /></T>,
  sketch: <T box={[8, 3, 31.500, 37.500]}><g transform="rotate(38 24 24)"><path d="M17 5.500a3 3 0 013-3h8a3 3 0 013 3V9H17z" fill={p('pink')} /><path d="M17 8.500h14V13H17z" fill="#CFCBE6" /><path d="M17 10.800h14" stroke="#A6A0CB" strokeWidth="1.200" /><path d="M17 13h4.700v21H17z" fill="#8F5BFF" /><path d="M21.700 13h4.600v21h-4.600z" fill="#6A2BE2" /><path d="M26.300 13H31v21h-4.700z" fill="#4B1BA8" /><path d="M17 34h14l-7 12.500z" fill={p('wood')} /><path d="M21.700 42.400h4.600L24 46.500z" fill="#2A2652" /></g></T>,
  color: <T box={[5.500, 5.500, 37, 37]}><g strokeWidth="0"><rect x="17" y="5" width="14" height="37" rx="3.500" fill={p('pink')} transform="rotate(26 24 38)" /><rect x="17" y="5" width="14" height="37" rx="3.500" fill={p('blue')} transform="rotate(2 24 38)" /><rect x="17" y="5" width="14" height="37" rx="3.500" fill={p('violet')} transform="rotate(-22 24 38)" /></g><circle cx="24" cy="37" r="2.600" fill="#fff" /></T>,
  sticker: <T box={[3, 2.500, 42, 40.500]}><path d="M24 5.500l5.500 11.500 12.700 1.700-9.300 8.700 2.300 12.600L24 33.900 12.800 40l2.300-12.600-9.300-8.700L18.500 17z" fill="#fff" stroke="#fff" strokeWidth="6" strokeLinejoin="round" /><path d="M24 5.500l5.500 11.500 12.700 1.700-9.300 8.700 2.300 12.600L24 33.900 12.800 40l2.300-12.600-9.300-8.700L18.500 17z" fill={p('violet')} stroke="#7B41EC" strokeWidth="1.500" strokeLinejoin="round" /></T>,
  image: <T box={[5.500, 6.500, 37, 36]}><rect x="6" y="7" width="36" height="35" rx="2.500" fill={p('white')} transform="rotate(-4 24 24)" /><g transform="rotate(-4 24 24)"><rect x="10" y="11" width="28" height="22" rx="1.500" fill={p('blue')} /><circle cx="17.500" cy="17.500" r="3.200" fill="#FFE27A" /><path d="M10 33v-4l8-7.500 6 6 5.500-5.500L38 30v3z" fill="#4B1BA8" /></g></T>,
  timer: <T box={[6, 2.500, 36, 41.500]}><rect x="20" y="2.500" width="8" height="5.500" rx="2" fill="#4B1BA8" /><circle cx="24" cy="26" r="18" fill={p('violet')} /><circle cx="24" cy="26" r="13.500" fill={p('white')} /><path d="M24 26V12.500A13.500 13.500 0 0137.500 26z" fill={p('pink')} /><path d="M24 26v-8" stroke="#2A2652" strokeWidth="3" strokeLinecap="round" /><circle cx="24" cy="26" r="2.600" fill="#2A2652" /></T>,
  dice: <T box={[7, 4.500, 34, 39]}><path d="M24 4.500l17 9v19.500l-17 10.500L7 33V13.500z" fill="#fff" /><path d="M24 4.500l17 9-17 9.500-17-9.500z" fill="#fff" /><path d="M41 13.500V33L24 43.500V23z" fill="#D3CCF2" /><path d="M7 13.500V33l17 10.500V23z" fill="#EDE9FB" /><g fill="#6A2BE2"><ellipse cx="24" cy="13.700" rx="3.400" ry="2.100" /><ellipse cx="12" cy="21.500" rx="1.900" ry="2.500" /><ellipse cx="19" cy="34.500" rx="1.900" ry="2.500" /><ellipse cx="29" cy="28" rx="1.900" ry="2.500" /><ellipse cx="32.500" cy="30.500" rx="0" ry="0" /><ellipse cx="36.500" cy="28.500" rx="1.900" ry="2.500" /></g></T>,
};
export const MORE_ART = <T box={[7.500, 7, 33, 35.500]}><circle cx="24" cy="26" r="16.500" fill="#4E1DB0" /><circle cx="24" cy="23.500" r="16.500" fill={p('violet')} /><path d="M24 16v15M16.500 23.500h15" stroke="#fff" strokeWidth="3.600" strokeLinecap="round" /></T>;

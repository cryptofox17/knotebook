import type { ReactNode } from 'react';
import { TOOL_KEYS } from './keys';
import { STICKERS, type StickerName } from '../shared/stickers';
import type { Tool } from './store';

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = mac ? '⌘' : 'Ctrl+';
export const ALT = mac ? '⌥' : 'Alt+';
export const ENTER = `${MOD}Enter`;

export const I = ({ children }: { children: ReactNode }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
export const ICONS: Record<Tool, ReactNode> = {
  select: <I><path d="M5 3.500l10.500 5.200-4.600 1.500-1.800 4.600z" /></I>,
  note: <I><path d="M4 4h12v8l-4 4H4zM12 16v-4h4" /></I>,
  card: <I><rect x="3.500" y="4" width="13" height="12" rx="2" /><path d="M6.500 7.500h4M6.500 10.500h7M6.500 13h5.500" /></I>,
  topic: <I><rect x="2.500" y="7.500" width="6" height="5" rx="1.500" /><path d="M8.500 10c3 0 1.500-5 4.500-5M8.500 10H13M8.500 10c3 0 1.500 5 4.500 5M13 5h4M13 10h4M13 15h4" /></I>,
  rect: <I><rect x="3" y="5" width="14" height="10" rx="2" /></I>,
  ellipse: <I><ellipse cx="10" cy="10" rx="7.500" ry="5.500" /></I>,
  diamond: <I><path d="M10 3l7 7-7 7-7-7z" /></I>,
  text: <I><path d="M4.500 6V4.500h11V6M10 4.500v11M8 15.500h4" /></I>,
  sketch: <I><path d="M4 16l.800-3.500L13.500 3.800l2.700 2.700L7.500 15.200zM11.800 5.500l2.700 2.700" /></I>,
  color: <I><path d="M10 3s5 5.200 5 8.500a5 5 0 01-10 0C5 8.200 10 3 10 3z" /></I>,
  image: <I><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M3.500 14l4-4 3.500 3.500 2-2 3.500 3M12.500 8h.01" /></I>,
  web: <I><path d="M8.500 11.500a3 3 0 004.300 0l2.700-2.700a3 3 0 00-4.300-4.300l-1 1M11.500 8.500a3 3 0 00-4.300 0l-2.700 2.700a3 3 0 004.300 4.300l1-1" /></I>,
  sticker: <I><path d="M10 3a7 7 0 107 7c-4 0-7-3-7-7zM10 3c3 .500 6.500 4 7 7" /></I>,
  timer: <I><circle cx="10" cy="11" r="6.500" /><path d="M10 11V7M8 2.500h4" /></I>,
  dice: <I><rect x="3.500" y="3.500" width="13" height="13" rx="3" /><path d="M7 7h.01M13 13h.01M10 10h.01" strokeWidth="2.200" /></I>,
  section: <I><path d="M3 5h5" /><rect x="3" y="7.500" width="14" height="9" rx="2" /></I>,
};
export const Sticker = ({ name }: { name: StickerName }) => (
  <svg className="sticker-art" viewBox="0 0 64 64" preserveAspectRatio="none" aria-hidden="true">
    {STICKERS[name].parts.map((p, i) => <path key={i} d={p.d} fill={p.fill ?? 'none'} stroke={p.stroke} strokeWidth={p.width} strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>
);

export const NAMES: Record<Tool, string> = {
  select: 'Select', note: 'Sticky note', card: 'Card', topic: 'Mind map', rect: 'Box', ellipse: 'Oval', diamond: 'Decision', text: 'Text', section: 'Section', sketch: 'Pencil', color: 'Colour', image: 'Image', web: 'Link', sticker: 'Sticker', timer: 'Timer', dice: 'Dice',
};
export const KEYS = { select: 'V', sketch: 'P', color: 'K', image: 'I', sticker: 'X', web: '', timer: 'A', dice: 'G', ...Object.fromEntries(Object.entries(TOOL_KEYS).map(([k, v]) => [v, k.toUpperCase()])) } as Record<Tool, string>;
export const TOOLS: Tool[] = ['select', 'note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'text', 'section', 'color', 'sticker', 'timer', 'dice', 'sketch'];


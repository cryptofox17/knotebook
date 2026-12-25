/**
 * Stickers, drawn on a field of 64 by 64. Only absolute M, L, C and Z are used, so the same shapes can be scaled
 * by their numbers for Penpot, where importing a scaled drawing is not reliable.
 */
export type StickerName = 'heart' | 'star' | 'idea' | 'question' | 'done' | 'important' | 'smile' | 'flower';

export interface StickerPart { d: string; fill?: string; stroke?: string; width?: number }

const n = (v: number) => String(Math.round(v * 100) / 100);
const ring = (cx: number, cy: number, r: number) => {
  const k = r * 0.5523;
  return `M${n(cx - r)},${n(cy)} C${n(cx - r)},${n(cy - k)} ${n(cx - k)},${n(cy - r)} ${n(cx)},${n(cy - r)} C${n(cx + k)},${n(cy - r)} ${n(cx + r)},${n(cy - k)} ${n(cx + r)},${n(cy)} C${n(cx + r)},${n(cy + k)} ${n(cx + k)},${n(cy + r)} ${n(cx)},${n(cy + r)} C${n(cx - k)},${n(cy + r)} ${n(cx - r)},${n(cy + k)} ${n(cx - r)},${n(cy)} Z`;
};
const star = Array.from({ length: 10 }, (_, i) => {
  const [a, r] = [(i * Math.PI) / 5 - Math.PI / 2, i % 2 ? 11.5 : 23];
  return `${i ? 'L' : 'M'}${n(32 + Math.cos(a) * r)},${n(33.5 + Math.sin(a) * r)}`;
}).join(' ') + ' Z';
const petals = Array.from({ length: 5 }, (_, i) => {
  const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
  return ring(32 + Math.cos(a) * 13, 32 + Math.sin(a) * 13, 10.5);
});

/** A shape with the white edge of a cut-out sticker around it. */
const cut = (d: string, fill: string, round = 0): StickerPart[] => [
  { d, fill: '#FFFFFF', stroke: '#FFFFFF', width: 9 + round },
  { d, fill, ...(round && { stroke: fill, width: round }) },
];
const mark = (d: string, stroke = '#FFFFFF', width = 5): StickerPart => ({ d, stroke, width });
const DARK = '#2B2F36';

export const STICKERS: Record<StickerName, { label: string; parts: StickerPart[] }> = {
  heart: { label: 'Love it', parts: cut('M32,53 C16,42 9,33 9,23.5 C9,15.5 14.8,10.500 21,10.500 C25.8,10.500 29.800,13 32,17 C34.200,13 38.200,10.500 43,10.500 C49.200,10.500 55,15.500 55,23.500 C55,33 48,42 32,53 Z', '#F0604D') },
  star: { label: 'Favourite', parts: cut(star, '#FFC42E', 3) },
  idea: {
    label: 'Idea',
    parts: [
      ...cut('M32,8 C21.500,8 14,15.500 14,25 C14,31.500 17.500,35.500 21,39.500 C23,42 23.500,43.500 24,46 L24,52 C24,54.500 26,56 28,56 L36,56 C38,56 40,54.500 40,52 L40,46 C40.500,43.500 41,42 43,39.500 C46.500,35.500 50,31.500 50,25 C50,15.500 42.500,8 32,8 Z', '#FFD84D'),
      { d: 'M24,45.500 L40,45.500 L40,52 C40,54.500 38,56 36,56 L28,56 C26,56 24,54.500 24,52 Z', fill: '#5B6470' },
      mark('M27,27 L32,32 L37,27 M32,32 L32,44', '#A87400', 2.6),
    ],
  },
  question: { label: 'Question', parts: [...cut(ring(32, 32, 23), '#3B7DDD'), mark('M25,26 C25,21.500 28,19 32,19 C36,19 39.200,21.800 39.200,25.500 C39.200,30.500 32,31.500 32,37'), mark('M32,44.900 L32,45.100', '#FFFFFF', 6)] },
  done: { label: 'Done', parts: [...cut(ring(32, 32, 23), '#5B5BE6'), mark('M21.500,33 L29,40.500 L43,25')] },
  important: { label: 'Important', parts: [...cut('M32,11 L55,50 L9,50 Z', '#F58A33', 4), mark('M32,25 L32,37', '#FFFFFF', 5), mark('M32,43.900 L32,44.100', '#FFFFFF', 5.6)] },
  smile: { label: 'Smile', parts: [...cut(ring(32, 32, 23), '#FFD84D'), mark('M24.500,25.500 L24.500,28.500 M39.500,25.500 L39.500,28.500', DARK, 4.4), mark('M21.500,36.500 C24,42 28,44.500 32,44.500 C36,44.500 40,42 42.500,36.500', DARK, 3.4)] },
  flower: { label: 'Flower', parts: [...[...petals, ring(32, 32, 10)].map((d) => ({ d, fill: '#FFFFFF', stroke: '#FFFFFF', width: 8 })), ...petals.map((d) => ({ d, fill: '#7C94E8' })), { d: ring(32, 32, 7.5), fill: '#FFD84D' }] },
};
export const STICKER_NAMES = Object.keys(STICKERS) as StickerName[];

const scaled = (d: string, kx: number, ky: number) => d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${n(+x * kx)},${n(+y * ky)}`);

/** For Penpot, at its real size. The empty square first makes the drawing exactly as big as the sticker. */
export function stickerSvg(name: StickerName, w: number, h: number): string {
  const [kx, ky] = [w / 64, h / 64];
  const paths = STICKERS[name].parts.map((p) =>
    `<path d="${scaled(p.d, kx, ky)}" fill="${p.fill ?? 'none'}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${n(p.width! * Math.min(kx, ky))}" stroke-linecap="round" stroke-linejoin="round"` : ''}/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="M0,0 L${w},0 L${w},${h} L0,${h} Z" fill="none"/>${paths.join('')}</svg>`;
}

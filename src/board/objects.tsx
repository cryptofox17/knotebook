import type { ReactNode } from 'react';
import type { Kind } from '../shared/model';
import { toolTones } from '../shared/style';
import type { Tool } from './store';

/**
 * The tools as things from a desk, seen from above: a pad of notes, an index card, a stencil, a pencil. Flat colour and
 * one soft shadow, no shine. What each is made of follows the background, see `toolTones`.
 */
const t = (name: string) => `var(--t-${name})`;
const dark = (name: string, much: number) => `color-mix(in srgb, #1b1430 ${much}%, ${t(name)})`;
const pale = (name: string, much: number) => `color-mix(in srgb, #fff ${much}%, ${t(name)})`;
const INK = '#2A2442';
const STEEL = '#9FA4B4';

/** Where the drawing is, as x, y, width and height. Every one is shown just as tall as the others, in the middle of its button. */
type Area = [number, number, number, number];
const TALL = 36;
const T = ({ at: [x, y, w, h], children }: { at: Area; children: ReactNode }) => {
  const side = (h * 48) / TALL;
  return <svg className="object" width="48" height="48" viewBox={[x + (w - side) / 2, y + (h - side) / 2, side, side].map((v) => +v.toFixed(2)).join(' ')} aria-hidden="true">{children}</svg>;
};
const Turn = ({ by, x = 24, y = 24, children }: { by: number; x?: number; y?: number; children: ReactNode }) => <g transform={`rotate(${by} ${x} ${y})`}>{children}</g>;
const Box = ({ x, y, w, h, r = 1.2, fill, edge }: { x: number; y: number; w: number; h: number; r?: number; fill: string; edge?: string }) => (
  <rect x={x} y={y} width={w} height={h} rx={r} style={{ fill, stroke: edge && t(`${edge}-edge`) }} strokeWidth={edge && 0.8} />
);
const Dot = ({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) => <circle cx={x} cy={y} r={r} style={{ fill }} />;
const Line = ({ d, color, width }: { d: string; color: string; width: number }) => <path d={d} fill="none" strokeWidth={width} strokeLinecap="round" style={{ stroke: color }} />;

/** Menus have their own colour, and the tools on them go by that one. These are `--panel` in the style sheet, light and dark. */
const PANELS = [[':root', '#FFFFFF'], [":root[data-theme='dark']", '#2B2850']];
export const Paints = () => (
  <style>{PANELS.map(([root, back]) => `${root} :is(.flyout, .help-tools, .panel){${Object.entries(toolTones(back)).map(([k, v]) => `${k}:${v}`).join(';')}}`).join('')}</style>
);

const PLATE = 'M7 5.500h34a3 3 0 013 3v31a3 3 0 01-3 3H7a3 3 0 01-3-3v-31a3 3 0 013-3z';
const HOLES: Partial<Record<Kind, string>> = {
  ellipse: 'M16.500 11a9 9 0 100 18a9 9 0 100-18z',
  diamond: 'M34.500 10.500l6.300 6.300-6.300 6.300-6.300-6.300z',
  rect: 'M29.700 28h9.600v9.600h-9.600z',
};
/** The shape you used last is the one that is filled in. */
export const Stencil = ({ shape }: { shape: Kind }) => (
  <T at={[4, 5.5, 40, 37]}>
    <path fillRule="evenodd" d={PLATE + Object.values(HOLES).join('')} style={{ fill: t('plastic') }} />
    <path d={HOLES[shape]} fill="#FFDB4F" />
    <Line d="M7 6.200h34" width={1.2} color={pale('plastic', 45)} />
    <path d="M9 36.500V42.500M13 39V42.500M17 39V42.500M21 36.500V42.500M25 39V42.500" fill="none" strokeWidth="1.200" style={{ stroke: t('plastic-on') }} />
  </T>
);

/** One letter, and nothing around it: that is what the text tool puts down. */
const LETTER = 'M19.530 42V6H28.360V42ZM9.050 13.310V6H38.950V13.310Z';

export const TOOL_ART: Partial<Record<Tool, ReactNode>> = {
  select: <T at={[9.8, 3.3, 28.3, 41.4]}><path d="M11 4.500V38.500L19.500 30.800L25.300 43.500L31.400 40.700L25.700 28.300L37 27.600Z" strokeWidth="2.400" strokeLinejoin="round" paintOrder="stroke" style={{ fill: t('arrow'), stroke: '#fff' }} /></T>,
  note: <T at={[5.1, 4.6, 37.9, 39.7]}><Turn by={-3}><Box x={6} y={8.5} w={36} h={35} fill={dark('yellow', 34)} /><Box x={6} y={7.2} w={36} h={35} fill={dark('yellow', 17)} /><Box x={6} y={5.5} w={36} h={35} fill={t('yellow')} edge="yellow" /><path d="M7.200 5.500H40.800a1.200 1.200 0 011.200 1.200V13H6V6.700a1.200 1.200 0 011.200-1.200z" style={{ fill: `color-mix(in srgb, #E09A00 30%, ${t('yellow')})` }} /></Turn></T>,
  card: <T at={[3.4, 5.8, 41.1, 36.3]}><Turn by={2}><Box x={4} y={6.5} w={40} h={35} fill={t('paper')} edge="paper" /><path d="M4 16.500H44" stroke="#E2507C" strokeWidth="1.700" /><path d="M4 23H44M4 29.200H44M4 35.400H44" stroke="#9DB8E4" strokeWidth="1.200" /><Line d="M9 11.700H25" color={INK} width={2.6} /></Turn></T>,
  topic: (
    <T at={[1.3, 3.8, 45.8, 40.5]}>
      <Line d="M18 24C27 24 21 9.500 32 9.500M18 24H32M18 24C27 24 21 38.500 32 38.500" color={t('ink')} width={2.2} />
      <Turn by={-2} x={11}><Box x={1.5} y={16} w={19.5} h={16} fill={t('paper')} edge="paper" /><Line d="M6 24H16.500" color={INK} width={2.4} /></Turn>
      <Turn by={2} x={37} y={9}><Box x={28.5} y={4} w={17.5} h={11} fill={t('pink')} /></Turn>
      <Turn by={-1} x={38}><Box x={29.5} y={18.5} w={17.5} h={11} fill={t('sky')} /></Turn>
      <Turn by={-2} x={37} y={38}><Box x={28.5} y={33} w={17.5} h={11} fill={t('amber')} /></Turn>
    </T>
  ),
  rect: <T at={[2.9, 6.3, 42.1, 35.4]}><Turn by={-2}><Box x={3.5} y={7} w={41} h={34} fill={t('sky')} /></Turn></T>,
  ellipse: <T at={[3, 7, 42, 34]}><ellipse cx="24" cy="24" rx="21" ry="17" style={{ fill: t('pink') }} /></T>,
  diamond: <T at={[2.8, 2.8, 42.4, 42.4]}><Turn by={2}><path d="M24 3.500L44.500 24L24 44.500L3.500 24Z" strokeWidth="1.500" strokeLinejoin="round" style={{ fill: t('amber'), stroke: t('amber') }} /></Turn></T>,
  text: <T at={[9.1, 6, 29.8, 36]}><path d={LETTER} style={{ fill: t('ink') }} /></T>,
  // A tray with a few papers in it.
  section: (
    <T at={[2.5, 5, 43, 37.9]}>
      <Box x={2.5} y={5} w={43} h={38} r={3.5} fill={t('tray')} /><Box x={6.5} y={9} w={35} h={30} r={1.5} fill={dark('tray', 42)} />
      <path d="M8 9H40a1.500 1.500 0 011.500 1.500V12H6.500V10.500A1.500 1.500 0 018 9z" style={{ fill: dark('tray', 58) }} />
      <Turn by={-4} x={16} y={20}><Box x={10} y={14} w={13} h={13} r={0.8} fill="#FFDB4F" /></Turn><Turn by={4} x={31} y={18}><Box x={25} y={13.5} w={12.5} h={10} r={0.8} fill="#FFFDF6" /></Turn>
      <Turn by={-2} x={31} y={31}><Box x={25.5} y={26.5} w={12} h={9} r={0.8} fill="#F58CC8" /></Turn><Turn by={3} x={16} y={33}><Box x={10.5} y={30} w={12} h={6} r={0.8} fill="#8CC2FF" /></Turn>
    </T>
  ),
  sketch: (
    <T at={[7.8, 2.6, 36.1, 39.3]}>
      <Turn by={42}>
        <Box x={19} y={-1.5} w={10} h={7.5} r={2.2} fill="#F2829F" />
        <path d="M19 4.500h10v6H19z" fill="#D3D6DF" /><path d="M19 4.500h3.300v6H19z" fill="#EEF0F5" /><path d="M19 6.500H29M19 8.600H29" stroke="#8C91A1" strokeWidth=".8" />
        <path d="M19 10.500h10V35H19z" style={{ fill: t('wood') }} /><path d="M19 10.500h3.300V35H19z" style={{ fill: pale('wood', 30) }} /><path d="M25.700 10.500H29V35h-3.300z" style={{ fill: dark('wood', 20) }} />
        <path d="M19 35l1.650-1.700L22.300 35l1.700-1.700L25.700 35l1.650-1.700L29 35L24.900 47.200a1 1 0 01-1.800 0z" fill="#F3D7AD" /><path d="M22.200 44.500h3.600l-.9 2.700a1 1 0 01-1.800 0z" fill={INK} />
      </Turn>
    </T>
  ),
  // Paint chips on a rivet.
  color: (
    <T at={[2.8, 2.8, 43.3, 40.9]}>
      {['#FFDB4F', '#F07FC4', '#3F7BF2'].map((c, i) => <Turn key={c} by={[26, 1, -24][i]} y={38}><Box x={16} y={3} w={16} h={38} fill="#FFFDF6" edge="slip" /><Box x={16} y={3} w={16} h={24} fill={c} /><path d="M19.500 32H26" stroke="#8B87A0" strokeWidth="1.500" /></Turn>)}
      <Dot x={24} y={37.5} r={2} fill="#8C91A1" />
    </T>
  ),
  // Cut out with a white edge.
  sticker: <T at={[3, 2.5, 42, 40.4]}><path d="M24 7l5.100 10.300 11.400 1.700-8.300 8 2 11.400L24 33l-10.200 5.400 2-11.400-8.300-8 11.400-1.700z" fill="#fff" stroke="#fff" strokeWidth="9" strokeLinejoin="round" /><path d="M24 7l5.100 10.300 11.400 1.700-8.300 8 2 11.400L24 33l-10.200 5.400 2-11.400-8.300-8 11.400-1.700z" strokeWidth="1.500" strokeLinejoin="round" fill="#F2559F" stroke="#F2559F" /></T>,
  image: <T at={[3.8, 2.8, 40.5, 42.4]}><Turn by={-4}><Box x={5} y={4} w={38} h={40} fill="#FFFDF6" edge="slip" /><path d="M8.500 7.500h31v26h-31z" fill="#8CC2FF" /><Dot x={31.5} y={14.5} r={3.6} fill="#FFDB4F" /><path d="M8.500 33.500V28L17 19.500L25 27.500L30 23L39.500 31V33.500z" fill="#3E56B8" /></Turn></T>,
  timer: (
    <T at={[5.5, 1, 37, 43.5]}>
      <Box x={21} y={1} w={6} h={7} r={1} fill={STEEL} /><Turn by={40} y={26}><Box x={21.5} y={3} w={5} h={6} r={1} fill={STEEL} /></Turn>
      <Dot x={24} y={26} r={18.5} fill={t('tape')} /><Dot x={24} y={26} r={14} fill="#FFFDF6" /><path d="M24 26V14.500A11.500 11.500 0 0135.500 26z" style={{ fill: pale('tape', 55) }} />
      <path d="M36.500 26H34.500M24 38.500V36.500M11.500 26H13.500" stroke={INK} strokeWidth="2" /><Line d="M24 26V17.500" color={INK} width={2.6} /><Dot x={24} y={26} r={2.2} fill={INK} />
    </T>
  ),
  dice: <T at={[5.1, 5.1, 37.8, 37.8]}><Turn by={-7}><Box x={6.5} y={6.5} w={35} h={35} r={5.5} fill={t('paper')} edge="paper" />{[[15, 15], [33, 15], [24, 24], [15, 33], [33, 33]].map(([x, y]) => <Dot key={`${x} ${y}`} x={x} y={y} r={3.3} fill={INK} />)}</Turn></T>,
};
export const MORE_ART = <T at={[5, 5, 38, 38]}><Dot x={24} y={24} r={19} fill={t('spot')} /><circle cx="24" cy="24" r="16.300" fill="none" stroke="#fff" strokeOpacity=".55" strokeDasharray="2.200 2" /><Line d="M24 16V32M16 24H32" color={INK} width={3.4} /></T>;

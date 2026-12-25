import { expect, test } from 'vitest';
import { apart, contrast, fitting, fittingSet, inkOn, nameOf, palette, parseColors, rewriteColor, shades, tokenNames, writtenColor } from '../src/shared/color';
import { MATS, toolTones } from '../src/shared/style';

const hexes = (t: string) => parseColors(t)?.map((c) => c.hex) ?? null;

test('colours are read however they are written', () => {
  expect(hexes('#ff6b4a')).toEqual(['#FF6B4A']);
  expect(hexes('#f64')).toEqual(['#FF6644']);
  expect(hexes('rgb(255, 107, 74)')).toEqual(['#FF6B4A']);
  expect(hexes('rgba(255 107 74 / 50%)')).toEqual(['#FF6B4A']);
  expect(hexes('hsl(0, 100%, 50%)')).toEqual(['#FF0000']);
  expect(hexes('hsl(120 100% 25%)')).toEqual(['#008000']);
  expect(hexes('oklch(0.628 0.2577 29.23)')).toEqual(['#FF0000']);
  expect(hexes('#264653, #2a9d8f; #e9c46a\n#f4a261 #e76f51')).toHaveLength(5);
  expect(hexes('https://coolors.co/palette/264653-2a9d8f-e9c46a')).toEqual(['#264653', '#2A9D8F', '#E9C46A']);
});

test('names come along', () => {
  expect(parseColors('--brand-primary: #FF6B4A;\n--ink: #1f2328;')).toEqual([{ name: 'brand-primary', hex: '#FF6B4A' }, { name: 'ink', hex: '#1F2328' }]);
  expect(parseColors('"Deep Sea": "#264653",')).toEqual([{ name: 'Deep Sea', hex: '#264653' }]);
});

test('ordinary text stays text', () => {
  for (const t of ['Fix bug #123 today', 'I like #ff6b4a a lot', 'Meeting notes\n#ff6b4a', '# Heading', '#brainstorm', 'red', '', 'Use rgb(1,2,3) here', '#deadline'])
    expect(parseColors(t), t).toBeNull();
});

test('a swatch follows what is written on it', () => {
  expect(writtenColor('Coral\n#ff6b4a')).toBe('#FF6B4A');
  expect(writtenColor('#ff6b')).toBeNull();
  expect(writtenColor('#fff or #000')).toBeNull();
  expect(rewriteColor('Coral\n#ff6b4a', '#112233')).toBe('Coral\n#112233');
});

test('contrast matches the known numbers', () => {
  expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
  expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
  expect(inkOn('#FFE08A')).toBe('#1F2328');
  expect(inkOn('#0E7C6B')).toBe('#FFFFFF');
});

test('shades run from light to dark, keep the colour itself, and are all different', () => {
  for (const hex of ['#FF6B4A', '#1F63B0', '#FFE08A', '#808080', '#000000', '#FFFFFF', '#00FF00']) {
    const s = shades(hex);
    expect(s).toHaveLength(10);
    expect(s.map((q) => q.hex)).toContain(hex);
    const light = s.map((q) => contrast(q.hex, '#000000'));
    for (let i = 1; i < 10; i++) expect(light[i], `${hex} ${s[i].step}`).toBeLessThan(light[i - 1]);
    expect(new Set(s.map((q) => q.hex)).size).toBe(10);
  }
});

test('a picture gives its real colours, also a small striking one', () => {
  const px: number[] = [];
  const add = (hex: string, n: number) => { for (let i = 0; i < n; i++) px.push(...[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), 255); };
  add('#264653', 500); add('#E9C46A', 300); add('#FF0040', 12);
  const p = palette(px);
  expect([...p].sort()).toEqual(['#264653', '#E9C46A', '#FF0040'].sort());
  expect(palette(px)).toEqual(p);
  expect(palette([0, 0, 0, 0])).toEqual([]);
});

/** Repeatable chance. */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test('random colours are real, varied, and never almost the same as one that is there', () => {
  const seen = new Set<string>();
  for (let i = 1; i <= 200; i++) {
    const others = ['#FF6B4A', '#1F63B0', '#FFFFFF'].slice(0, i % 4);
    const hex = fitting(others, dice(i * 7919));
    expect(hex).toMatch(/^#[0-9A-F]{6}$/);
    for (const o of others) expect(hex).not.toBe(o);
    seen.add(hex);
  }
  expect(seen.size).toBeGreaterThan(190);
  const set = fittingSet(5, [], dice(42));
  const light = set.map((h) => contrast(h, '#000000'));
  expect([...light].sort((a, b) => b - a)).toEqual(light);
  expect(new Set(set).size).toBe(5);
});

test('colours get sensible everyday names', () => {
  expect(['#FF0000', '#FF8800', '#FFDD00', '#00AA44', '#1F63B0', '#7F3FE0', '#FF66AA', '#888888', '#111111', '#FFFFFF', '#6B4423'].map(nameOf))
    .toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'violet', 'pink', 'grey', 'black', 'white', 'brown']);
});

test('token names follow the rules of Penpot and stay the same when sent again', () => {
  const rule = /^[a-zA-Z0-9_-][a-zA-Z0-9$_-]*(\.[a-zA-Z0-9$_-]+)*$/;
  const list = [{ name: 'Coral 50', hex: '#FFF0ED' }, { name: 'Coral 500', hex: '#FF6B4A' }, { name: 'Déjà vu / Été!', hex: '#112233' }, { name: '#1F63B0', hex: '#1F63B0' }, { name: '#1F63B1', hex: '#1F63B1' }, { name: 'Coral', hex: '#FF6B4B' }];
  const first = tokenNames(list, []);
  expect(first.map((t) => t.name)).toEqual(['coral.50', 'coral.500', 'deja-vu-ete', 'blue', 'blue-2', 'coral.base']);
  for (const t of first) expect(t.name).toMatch(rule);
  const there = first.map((t) => ({ name: t.name, value: t.hex.toLowerCase() }));
  expect(tokenNames(list, there).map((t) => t.name)).toEqual(first.map((t) => t.name));
  expect(tokenNames([{ name: 'Coral 500', hex: '#000000' }], [{ name: 'coral', value: '#fff' }])[0].name).toBe('coral-500');
});

test('the tools can be seen on every background, also on one of your own', () => {
  for (const back of [...Object.values(MATS).map((m) => m.fill), '#8450F5', '#808080', '#F78FD2', '#00FF00', '#FFCC22', '#3F7BF2', '#D8345F', '#2B2850']) {
    const tones = toolTones(back);
    for (const t of ['tape', 'plastic', 'tray', 'wood', 'spot']) expect(apart(tones[`--t-${t}`], back), `${t} on ${back}`).toBeGreaterThan(0.18);
    for (const t of ['pink', 'sky', 'amber']) expect(apart(tones[`--t-${t}`], back), `${t} on ${back}`).toBeGreaterThan(0.1);
    for (const t of ['ink', 'arrow']) expect(contrast(tones[`--t-${t}`], back), `${t} on ${back}`).toBeGreaterThan(3);
    for (const t of ['yellow', 'paper', 'slip']) expect(apart(tones[`--t-${t}`], back) > 0.2 || tones[`--t-${t}-edge`] !== 'transparent', `${t} on ${back}`).toBe(true);
  }
});

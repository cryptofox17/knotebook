import { expect, test } from 'vitest';
import { STICKER_NAMES, STICKERS, stickerSvg } from '../src/shared/stickers';

test('every sticker fits its field and is drawn with commands that can be scaled', () => {
  for (const name of STICKER_NAMES) {
    for (const { d } of STICKERS[name].parts) {
      expect(d).toMatch(/^[MLCZ\d.,\s-]+$/);
      for (const [, x, y] of d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)) for (const v of [+x, +y]) expect(v >= 0 && v <= 64).toBe(true);
    }
  }
});

test('for Penpot a sticker is drawn at its real size', () => {
  const svg = stickerSvg('question', 128, 128);
  expect(svg).toContain('viewBox="0 0 128 128"');
  expect(svg).toContain('M0,0 L128,0 L128,128 L0,128 Z');
  expect(svg).toContain('stroke-width="10"');
});

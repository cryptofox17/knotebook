import { expect, test } from 'vitest';
import { places } from '../src/shared/find';

const shown = (text: string, query: string) => places(text, query).map(([a, b]) => text.slice(a, b));

test('marks every place, whatever the capitals', () => {
  expect(shown('Notes about notes', 'note')).toEqual(['Note', 'note']);
});
test('marks each word of a search', () => {
  expect(shown('A calm app for notes', 'notes calm')).toEqual(['calm', 'notes']);
});
test('looks past accents and marks the letters as written', () => {
  expect(shown('Un café à Orléans', 'cafe orleans')).toEqual(['café', 'Orléans']);
  expect(shown('Un cafe\u0301 noir', 'cafe noir')).toEqual(['cafe', 'noir']);
});
test('words inside each other become one mark', () => {
  expect(shown('notebook', 'note tebo')).toEqual(['notebo']);
});
test('nothing to mark', () => {
  expect(places('abc', ' ')).toEqual([]);
  expect(places('abc', 'x')).toEqual([]);
});

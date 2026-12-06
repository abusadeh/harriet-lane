import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FIRST_BOOK_PAGE,
  TOTAL_PAGES,
  bookPage,
  createSpans,
  describePage,
  emptyShortcuts,
  isFavorite,
  opened,
  pageIndexOfBookPage,
  parseShortcuts,
  serializeShortcuts,
  toggleFavorite,
} from '../logic.js';

// The list in the book is in page order, and several drugs can start on the same page.
//  page 10: A (2 pages)         page 12: B, C (C goes on to page 13)      page 15: D (1 page)
const drugs = [
  { name: 'A', page_index: 10 },
  { name: 'B', page_index: 12 },
  { name: 'C', page_index: 12 },
  { name: 'D', page_index: 15 },
];
const spans = createSpans(drugs, 20);

test('the book numbers pages from 840 and has 444 pages', () => {
  assert.equal(FIRST_BOOK_PAGE, 840);
  assert.equal(TOTAL_PAGES, 444);
  assert.equal(bookPage(0), 840);
  assert.equal(bookPage(443), 1283);
});

test('a drug on its own covers its first page up to the next drug', () => {
  const a = spans.at(10);
  assert.equal(a.drug.name, 'A');
  assert.equal(a.firstIndex, 10);
  assert.equal(a.lastIndex, 11);
  assert.equal(a.pageCount, 2);
  assert.equal(spans.at(11).drug.name, 'A');
  assert.equal(spans.at(11).positionOf(11), 2);
});

test('the first drug listed on a shared page is shown unless another one was opened', () => {
  assert.equal(spans.at(12).drug.name, 'B');
  assert.equal(spans.at(12, 'C').drug.name, 'C');
  assert.equal(spans.at(12, 'B').drug.name, 'B');
});

test('an opened drug that is not on this page is ignored', () => {
  assert.equal(spans.at(12, 'A').drug.name, 'B');
  assert.equal(spans.at(10, 'C').drug.name, 'A');
});

test('a drug that shares its page with a later drug covers only that page', () => {
  const b = spans.at(12, 'B');
  assert.equal(b.firstIndex, 12);
  assert.equal(b.lastIndex, 12);
  assert.equal(b.pageCount, 1);
});

test('the last drug on a shared page owns the pages that follow', () => {
  const next = spans.at(13);
  assert.equal(next.drug.name, 'C');
  assert.equal(next.firstIndex, 12);
  assert.equal(next.lastIndex, 14);
  assert.equal(next.pageCount, 3);
  assert.equal(next.positionOf(13), 2);
  assert.equal(spans.at(14).drug.name, 'C');
  assert.equal(spans.at(14).positionOf(14), 3);
});

test('an opened drug does not change who owns a continuation page', () => {
  assert.equal(spans.at(13, 'B').drug.name, 'C');
});

test('the last drug of the book runs to the last page', () => {
  const d = spans.at(17);
  assert.equal(d.drug.name, 'D');
  assert.equal(d.lastIndex, 19);
  assert.equal(d.pageCount, 5);
});

test('the input order of drugs does not matter, but order on a shared page does', () => {
  const shuffled = createSpans([drugs[3], drugs[2], drugs[0], drugs[1]], 20);
  assert.equal(shuffled.at(12).drug.name, 'C'); // sorted by page only; ties keep the given order
  assert.equal(shuffled.at(10).drug.name, 'A');
});

test('pages outside the book are clamped', () => {
  assert.equal(spans.at(999).drug.name, 'D');
  assert.equal(spans.at(-5).drug, null); // before the first drug in this small example
});

test('describePage shows the book page and, for a drug of several pages, the page counter', () => {
  const d = describePage(spans.at(11), 11);
  assert.equal(d.title, 'A');
  assert.equal(d.subtitle, 'Book P. 851 · Page 2 of 2');
  assert.equal(d.pill, 'Page 2 of 2');
});

test('a single page drug has no page counter', () => {
  const d = describePage(spans.at(12, 'B'), 12);
  assert.equal(d.title, 'B');
  assert.equal(d.subtitle, 'Book P. 852');
  assert.equal(d.pill, 'P. 852');
});

test('with no drug the title falls back to the book name', () => {
  const d = describePage(spans.at(0), 0);
  assert.equal(d.title, 'Harriet Lane Formulary');
  assert.equal(d.subtitle, 'Book P. 840');
});

test('book page numbers are checked against the 840 to 1283 range', () => {
  assert.equal(pageIndexOfBookPage(840), 0);
  assert.equal(pageIndexOfBookPage('1283'), 443);
  assert.equal(pageIndexOfBookPage(839), null);
  assert.equal(pageIndexOfBookPage(1284), null);
  assert.equal(pageIndexOfBookPage(''), null);
  assert.equal(pageIndexOfBookPage('abc'), null);
  assert.equal(pageIndexOfBookPage(900.5), null);
});

test('shortcuts start empty', () => {
  assert.deepEqual(emptyShortcuts(), { favorites: [], recents: [] });
});

test('the last opened drug comes first and is never listed twice', () => {
  let s = emptyShortcuts();
  for (const name of ['A', 'B', 'C', 'A']) s = opened(s, name);
  assert.deepEqual(s.recents, ['A', 'C', 'B']);
});

test('only the most recent drugs are kept', () => {
  let s = emptyShortcuts();
  for (const name of ['A', 'B', 'C', 'D']) s = opened(s, name, 3);
  assert.deepEqual(s.recents, ['D', 'C', 'B']);
});

test('toggling adds then removes a favorite, newest first', () => {
  let s = toggleFavorite(toggleFavorite(emptyShortcuts(), 'A'), 'B');
  assert.deepEqual(s.favorites, ['B', 'A']);
  assert.ok(isFavorite(s, 'A'));
  s = toggleFavorite(s, 'A');
  assert.ok(!isFavorite(s, 'A'));
  assert.deepEqual(s.favorites, ['B']);
});

test('functions do not change the object they are given', () => {
  const before = emptyShortcuts();
  opened(before, 'A');
  toggleFavorite(before, 'A');
  assert.deepEqual(before, { favorites: [], recents: [] });
});

test('saved shortcuts come back exactly', () => {
  const s = opened(opened(toggleFavorite(toggleFavorite(emptyShortcuts(), 'A'), 'B'), 'C'), 'D');
  assert.deepEqual(parseShortcuts(serializeShortcuts(s)), s);
});

test('unreadable saved data gives empty shortcuts', () => {
  assert.deepEqual(parseShortcuts(null), emptyShortcuts());
  assert.deepEqual(parseShortcuts(''), emptyShortcuts());
  assert.deepEqual(parseShortcuts('{not json'), emptyShortcuts());
  assert.deepEqual(parseShortcuts('{"favorites":"x","recents":5}'), emptyShortcuts());
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { TOTAL_PAGES, createSpans } from '../logic.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
const drugs = read('drugs_index.json');
const texts = read('pages_text.json');

// The index was made from the PDF text, and an early version took dosing words, enzymes, section headings
// and the "X continued" line at the top of a page for drugs (BID, PRN, CYP2D6, "IRON SUCROSE (IV):" ...).
// They showed up in the list, and on pages 262-263 the title read "PRN" instead of METHYLPHENIDATE.
const NOT_A_DRUG = [
  /^(BID|TID|QID|QD|QHS|QAM|PRN|SC\/IV)\W*$/i,
  /^TID\W+QID\W*$/i,
  /^CYP\d/i,
  /^\(.*\)\.?$/, // "(CRRT)." and "(IM, IV, PO)."
  /^\d{1,2}:\d{2}/, // a time of day
  /:\s*$/, // a section heading inside a monograph
  /^(AND|WITHOUT|PREPARATION)\b(?!.* )/i, // a word left over from a name split over two lines
  /\bIU$/, // "D3–5: 5000 IU"
];

test('every entry points at a real page of the book', () => {
  for (const d of drugs) {
    assert.ok(d.name && d.name.trim() === d.name, `blank or padded name on page ${d.page_index}`);
    assert.ok(Number.isInteger(d.page_index) && d.page_index >= 0 && d.page_index < TOTAL_PAGES, d.name);
    assert.equal(d.book_page, 840 + d.page_index, `${d.name}: book_page`);
    assert.equal(d.page_number, d.page_index + 1, `${d.name}: page_number`);
  }
});

test('no entry is a dosing word, an enzyme or a heading instead of a drug', () => {
  const bad = drugs.filter((d) => NOT_A_DRUG.some((re) => re.test(d.name)));
  assert.deepEqual(bad.map((d) => `${d.page_index}: ${d.name}`), []);
});

test('no entry is the "X continued" line of a page', () => {
  const bad = drugs.filter((d) => /continued\s*$/i.test(d.brand_names || ''));
  assert.deepEqual(bad.map((d) => `${d.page_index}: ${d.name}`), []);
});

test('a drug is listed once', () => {
  const seen = new Set();
  const twice = drugs.filter((d) => (seen.has(d.name) ? true : (seen.add(d.name), false)));
  assert.deepEqual(twice.map((d) => d.name), []);
});

test('the list is in page order', () => {
  for (let i = 1; i < drugs.length; i++) {
    assert.ok(drugs[i].page_index >= drugs[i - 1].page_index, `${drugs[i].name} comes before ${drugs[i - 1].name}`);
  }
});

test('every page belongs to a drug, with no gaps or overlaps', () => {
  const book = createSpans(drugs, TOTAL_PAGES);
  let next = 0;
  while (next < TOTAL_PAGES) {
    const span = book.at(next);
    assert.ok(span.drug, `page ${next} has no drug`);
    assert.equal(span.firstIndex <= next && next <= span.lastIndex, true);
    next = span.lastIndex + 1;
  }
  assert.equal(next, TOTAL_PAGES);
});

test('a page with no drug of its own is titled with the drug whose text it continues', () => {
  // Pages where a drug starts show that drug, even when the top of the page still finishes the one before it;
  // that is the book's own layout. Here only the pages that start no drug are checked against the page text.
  const book = createSpans(drugs, TOTAL_PAGES);
  const normal = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const wrong = [];
  let checked = 0;
  for (let page = 0; page < TOTAL_PAGES; page++) {
    const span = book.at(page);
    if (span.firstIndex === page) continue;
    const start = (texts[String(page)] || '').replace(/\s+/g, ' ').match(/^(.{1,120}?) continued\b/i);
    if (!start) continue;
    checked++;
    const heading = normal(start[1]);
    const title = normal(span.drug.name);
    if (!(heading.includes(title) || title.includes(heading))) wrong.push(`${page}: "${start[1]}" is titled "${span.drug.name}"`);
  }
  assert.ok(checked > 60, 'the check looked at too few pages: ' + checked);
  assert.deepEqual(wrong, []);
});

test('the pages that used to read PRN belong to METHYLPHENIDATE HCL', () => {
  const book = createSpans(drugs, TOTAL_PAGES);
  for (const page of [261, 262, 263]) assert.equal(book.at(page).drug.name, 'METHYLPHENIDATE HCL', `page ${page}`);
  assert.equal(book.at(263).pageCount, 3);
  assert.equal(book.at(264).drug.name, 'METHYLPREDNISOLONE');
});

test('drug names split over two lines were joined', () => {
  const names = drugs.map((d) => d.name);
  assert.ok(names.includes('PENICILLIN G PREPARATIONS—AQUEOUS POTASSIUM AND SODIUM'));
  assert.ok(names.includes('PENICILLIN G PREPARATIONS—PENICILLIN G BENZATHINE AND PENICILLIN G PROCAINE'));
});

test('every page has text to copy and share, and an image to show', () => {
  for (let page = 0; page < TOTAL_PAGES; page++) {
    assert.ok((texts[String(page)] || '').trim().length > 0, `page ${page} has no text`);
    assert.ok(existsSync(new URL(`../pages/page_${page}.webp`, import.meta.url)), `page ${page} has no image`);
  }
});

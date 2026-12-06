// Pure logic of the viewer (no DOM), so it can be tested with `npm test`.
// The Android app has the same rules in DrugSpans.kt and DrugShortcuts.kt.

/** The book has 444 pages, numbered 840 to 1283 in the printed Harriet Lane. */
export const FIRST_BOOK_PAGE = 840;
export const TOTAL_PAGES = 444;
export const BOOK_TITLE = 'Harriet Lane Formulary';
export const MAX_RECENTS = 8;

const DOT = '\u00B7';

export const bookPage = (pageIndex) => FIRST_BOOK_PAGE + pageIndex;

/** The page index for a number typed by the user, or null when it is not a page of the book. */
export function pageIndexOfBookPage(value) {
  const n = typeof value === 'number' ? value : /^\s*\d+\s*$/.test(String(value)) ? Number(value) : NaN;
  if (!Number.isInteger(n)) return null;
  const index = n - FIRST_BOOK_PAGE;
  return index >= 0 && index < TOTAL_PAGES ? index : null;
}

/**
 * Works out which drug a page belongs to. Several drugs can start on the same page, and the last of them
 * is the one that goes on to the following pages (those pages say "X continued").
 *  - on the page where drugs start: the drug the user opened if it is one of them, else the first listed;
 *  - on a later page of the same stretch: the last drug that started.
 * `drug` is null for pages before the first drug.
 */
export function createSpans(drugs, totalPages) {
  const sorted = [...drugs].sort((a, b) => a.page_index - b.page_index); // stable: ties keep book order
  const groups = [];
  for (const drug of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.start === drug.page_index) last.drugs.push(drug);
    else groups.push({ start: drug.page_index, drugs: [drug] });
  }
  groups.forEach((g, i) => { g.end = (i + 1 < groups.length ? groups[i + 1].start : totalPages) - 1; });

  return {
    at(pageIndex, preferredName) {
      const page = Math.min(Math.max(pageIndex, 0), totalPages - 1);
      let group = null;
      for (const g of groups) {
        if (g.start <= page) group = g;
        else break;
      }
      if (!group) {
        const lastIndex = (groups.length ? groups[0].start : totalPages) - 1;
        return makeSpan(null, 0, lastIndex);
      }
      const finalDrug = group.drugs[group.drugs.length - 1];
      const drug = page === group.start
        ? group.drugs.find((d) => d.name === preferredName) || group.drugs[0]
        : finalDrug;
      // Only the last drug of a page goes on to the next pages; the others take just their own page.
      return makeSpan(drug, group.start, drug === finalDrug ? group.end : group.start);
    },
  };
}

function makeSpan(drug, firstIndex, lastIndex) {
  return {
    drug,
    firstIndex,
    lastIndex,
    pageCount: lastIndex - firstIndex + 1,
    positionOf: (index) => index - firstIndex + 1,
  };
}

/** The texts shown for a page: header title and subtitle, and the label on the bottom pill. */
export function describePage(span, pageIndex) {
  const book = `Book P. ${bookPage(pageIndex)}`;
  if (!span.drug || span.pageCount < 2) {
    return { title: span.drug ? span.drug.name : BOOK_TITLE, subtitle: book, pill: `P. ${bookPage(pageIndex)}` };
  }
  const within = `Page ${span.positionOf(pageIndex)} of ${span.pageCount}`;
  return { title: span.drug.name, subtitle: `${book} ${DOT} ${within}`, pill: within };
}

// --- Starred and recently opened drugs, kept by name ---

export const emptyShortcuts = () => ({ favorites: [], recents: [] });

export const isFavorite = (s, name) => s.favorites.includes(name);

export function toggleFavorite(s, name) {
  const favorites = isFavorite(s, name) ? s.favorites.filter((n) => n !== name) : [name, ...s.favorites];
  return { ...s, favorites };
}

export function opened(s, name, max = MAX_RECENTS) {
  return { ...s, recents: [name, ...s.recents.filter((n) => n !== name)].slice(0, max) };
}

export const serializeShortcuts = (s) => JSON.stringify(s);

/** Saved data that is missing or damaged gives empty shortcuts rather than an error. */
export function parseShortcuts(json) {
  try {
    const saved = JSON.parse(json);
    const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string') : []);
    return { favorites: names(saved.favorites), recents: names(saved.recents) };
  } catch {
    return emptyShortcuts();
  }
}

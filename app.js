// Harriet Lane Formulary viewer. Every page is drawn from the book's PDF with PDF.js.
import {
  BOOK_TITLE,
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
} from './logic.js?v=2.8.0';

const BOOK_PDF = 'harriet_lane_doses.pdf';
const SHORTCUTS_KEY = 'harriet_shortcuts';
const NIGHT_KEY = 'harriet_night';
const SWIPE_DISTANCE = 72; // CSS pixels a finger must travel sideways to turn the page
const MAX_PAGE_WIDTH = 900; // CSS pixels; wider screens show the page at this width
const MAX_CANVAS_PIXELS = 2600; // widest bitmap we draw, to keep memory in check
const THEME_DAY = '#1c4b82';
const THEME_NIGHT = '#16181c';

let drugs = [];
let drugsByName = new Map();
let spans = null;
let pagesText = {};
let currentPage = 0; // 0-based; 0 is book page 840
let openedDrug = null; // the drug the user picked from the list, for pages where several drugs start
let shortcuts = emptyShortcuts();
let nightMode = false;
let screen = 'search';
let drawnPage = -1; // the page the canvas really shows

// DOM elements
const searchScreen = document.getElementById('search-screen');
const pageScreen = document.getElementById('page-screen');
const drugSearchInput = document.getElementById('drug-search-input');
const clearSearchBtn = document.getElementById('clear-search-btn');
const drugListContainer = document.getElementById('drug-list');
const searchJumpBtn = document.getElementById('search-jump-btn');

const backToSearchBtn = document.getElementById('back-to-search-btn');
const directSearchBtn = document.getElementById('direct-search-btn');
const viewerDrugTitle = document.getElementById('viewer-drug-title');
const viewerPageSubtitle = document.getElementById('viewer-page-subtitle');
const favoriteBtn = document.getElementById('favorite-btn');
const nightBtn = document.getElementById('night-btn');
const copyTextBtn = document.getElementById('copy-text-btn');
const exportPageBtn = document.getElementById('export-page-btn');

const canvasWrapper = document.getElementById('canvas-wrapper');
const spinner = document.getElementById('spinner');
const pageError = document.getElementById('page-error');
const pageErrorText = document.getElementById('page-error-text');
const pageRetryBtn = document.getElementById('page-retry-btn');
let canvas = document.getElementById('page-canvas');

const prevPageBtn = document.getElementById('prev-page-btn');
const nextPageBtn = document.getElementById('next-page-btn');
const pageJumpPill = document.getElementById('page-jump-pill');
const navPageIndicator = document.getElementById('nav-page-indicator');
const toast = document.getElementById('toast');

const textModal = document.getElementById('text-modal');
const textModalTitle = document.getElementById('text-modal-title');
const textModalBody = document.getElementById('text-modal-body');
const btnCopyAll = document.getElementById('btn-copy-all');
const exportModal = document.getElementById('export-modal');
const exportImageBtn = document.getElementById('export-image-btn');
const exportTextBtn = document.getElementById('export-text-btn');
const jumpModal = document.getElementById('jump-modal');
const jumpPageInput = document.getElementById('jump-page-input');
const btnConfirmJump = document.getElementById('btn-confirm-jump');

// --- Small helpers ---

// Saved settings must never stop the app, e.g. when the browser blocks storage in private mode.
const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  },
};

let toastTimer = 0;
function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2500);
}

function openModal(modal) { modal.classList.add('show'); }
function closeModals() {
  document.querySelectorAll('.modal-overlay').forEach((modal) => modal.classList.remove('show'));
}

// --- The book: PDF.js is loaded on demand and the whole PDF is read once ---

let bookPromise = null;
function loadBook() {
  if (!bookPromise) {
    bookPromise = (async () => {
      const pdfjs = await import('./lib/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.mjs', import.meta.url).href;
      const response = await fetch(BOOK_PDF);
      if (!response.ok) throw new Error(`the book could not be downloaded (${response.status})`);
      const data = new Uint8Array(await response.arrayBuffer());
      const book = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
      if (book.numPages !== TOTAL_PAGES) throw new Error(`the book has ${book.numPages} pages, expected ${TOTAL_PAGES}`);
      return book;
    })();
    bookPromise.catch(() => { bookPromise = null; }); // so the retry button starts again
  }
  return bookPromise;
}

// --- Drawing a page ---

let renderToken = 0; // only the newest request may change the screen
let renderTask = null;

function showPageError(message) {
  pageErrorText.textContent = message;
  pageError.classList.add('show');
  spinner.style.display = 'none';
}

async function drawPage(index) {
  const token = ++renderToken;
  if (renderTask) renderTask.cancel();
  pageError.classList.remove('show');
  spinner.style.display = 'flex';
  try {
    const book = await loadBook();
    if (token !== renderToken) return;
    const page = await book.getPage(index + 1);
    if (token !== renderToken) return;

    // Draw at twice the screen's resolution so pinch-zoom stays sharp.
    const shownWidth = Math.min((canvasWrapper.clientWidth || window.innerWidth) - 16, MAX_PAGE_WIDTH);
    const pixelWidth = Math.min(Math.round(shownWidth * (window.devicePixelRatio || 1) * 2), MAX_CANVAS_PIXELS);
    const viewport = page.getViewport({ scale: pixelWidth / page.getViewport({ scale: 1 }).width });

    // Draw off-screen and swap when finished, so the screen never shows a half-drawn or blank page.
    const next = document.createElement('canvas');
    next.id = canvas.id;
    next.className = canvas.className;
    next.setAttribute('role', 'img');
    next.setAttribute('aria-label', `Book page ${bookPage(index)}`);
    next.width = Math.floor(viewport.width);
    next.height = Math.floor(viewport.height);
    renderTask = page.render({ canvasContext: next.getContext('2d'), viewport });
    await renderTask.promise;
    page.cleanup();
    if (token !== renderToken) return;

    canvas.replaceWith(next);
    canvas = next;
    drawnPage = index;
    canvasWrapper.scrollTop = 0;
    spinner.style.display = 'none';
  } catch (err) {
    if (err?.name === 'RenderingCancelledException' || token !== renderToken) return;
    console.error('Could not draw page', index + 1, err);
    showPageError(navigator.onLine === false
      ? 'The page could not be loaded. Check your connection and try again.'
      : 'The page could not be drawn. Try again.');
  }
}


// --- Screens, night mode ---

function applyChrome() {
  const night = nightMode && screen === 'page';
  document.body.classList.toggle('night-view', night);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? THEME_NIGHT : THEME_DAY);
  nightBtn.classList.toggle('is-on', nightMode);
  nightBtn.setAttribute('aria-pressed', String(nightMode));
  nightBtn.title = nightMode ? 'Turn night mode off' : 'Night mode';
}

function showScreen(name) {
  screen = name;
  searchScreen.classList.toggle('active', name === 'search');
  pageScreen.classList.toggle('active', name === 'page');
  if (name === 'search') renderList(); // favorites and recents may have changed
  applyChrome();
}

nightBtn.addEventListener('click', () => {
  nightMode = !nightMode;
  storage.set(NIGHT_KEY, nightMode ? '1' : '0');
  applyChrome();
});

// --- Shortcuts: favorites and recently opened ---

function saveShortcuts(next) {
  shortcuts = next;
  storage.set(SHORTCUTS_KEY, serializeShortcuts(shortcuts));
}

const currentDrug = () => spans?.at(currentPage, openedDrug)?.drug || null;

function updateFavoriteButton() {
  const name = currentDrug()?.name;
  const favorite = Boolean(name) && isFavorite(shortcuts, name);
  favoriteBtn.disabled = !name;
  favoriteBtn.classList.toggle('is-favorite', favorite);
  favoriteBtn.setAttribute('aria-pressed', String(favorite));
  favoriteBtn.title = favorite ? 'Remove from favorites' : 'Add to favorites';
}

favoriteBtn.addEventListener('click', () => {
  const name = currentDrug()?.name;
  if (!name) return;
  saveShortcuts(toggleFavorite(shortcuts, name));
  updateFavoriteButton();
  showToast(isFavorite(shortcuts, name) ? `${name} added to favorites` : `${name} removed from favorites`);
});

// --- Drug list ---

function appendHighlighted(element, text, query) {
  const lower = text.toLowerCase();
  let from = 0;
  while (query) {
    const at = lower.indexOf(query, from);
    if (at < 0) break;
    element.append(text.slice(from, at));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(at, at + query.length);
    element.append(mark);
    from = at + query.length;
  }
  element.append(text.slice(from));
}

function drugItem(drug, query = '') {
  const item = document.createElement('div');
  item.className = 'drug-item';
  item.setAttribute('role', 'button');
  item.tabIndex = 0;

  const info = document.createElement('div');
  info.className = 'drug-info';
  const name = document.createElement('div');
  name.className = 'drug-name';
  appendHighlighted(name, drug.name, query);
  info.append(name);
  item.append(info);

  if (isFavorite(shortcuts, drug.name)) {
    const star = document.createElement('span');
    star.className = 'fav-mark';
    star.textContent = '\u2605';
    star.setAttribute('aria-label', 'Favorite');
    item.append(star);
  }

  item.addEventListener('click', () => openDrug(drug));
  item.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDrug(drug);
    }
  });
  return item;
}

function sectionHeader(title) {
  const header = document.createElement('div');
  header.className = 'section-header';
  header.textContent = title;
  return header;
}

function renderList() {
  const query = drugSearchInput.value.trim().toLowerCase();
  clearSearchBtn.style.display = query ? 'block' : 'none';
  const fragment = document.createDocumentFragment();

  if (query) {
    const found = drugs.filter((d) =>
      (d.name || '').toLowerCase().includes(query) ||
      (d.brand_names || '').toLowerCase().includes(query) ||
      (d.see || '').toLowerCase().includes(query));
    if (found.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-list';
      empty.innerHTML = '<strong>No matching drugs found</strong><span>Try searching with another scientific generic name</span>';
      fragment.append(empty);
    }
    found.forEach((drug) => fragment.append(drugItem(drug, query)));
  } else {
    const named = (names) => names.map((n) => drugsByName.get(n)).filter(Boolean);
    const favorites = named(shortcuts.favorites);
    const recents = named(shortcuts.recents);
    if (favorites.length) {
      fragment.append(sectionHeader('Favorites'));
      favorites.forEach((drug) => fragment.append(drugItem(drug)));
    }
    if (recents.length) {
      fragment.append(sectionHeader('Recently opened'));
      recents.forEach((drug) => fragment.append(drugItem(drug)));
    }
    if (favorites.length || recents.length) fragment.append(sectionHeader('All drugs'));
    drugs.forEach((drug) => fragment.append(drugItem(drug)));
  }

  drugListContainer.replaceChildren(fragment);
}

drugSearchInput.addEventListener('input', renderList);
clearSearchBtn.addEventListener('click', () => {
  drugSearchInput.value = '';
  renderList();
  drugSearchInput.focus();
});

// --- Page viewer ---

function goToPage(index) {
  currentPage = Math.max(0, Math.min(index, TOTAL_PAGES - 1));
  const text = describePage(spans.at(currentPage, openedDrug), currentPage);
  viewerDrugTitle.textContent = text.title;
  viewerPageSubtitle.textContent = text.subtitle;
  navPageIndicator.textContent = text.pill;
  prevPageBtn.disabled = currentPage === 0;
  nextPageBtn.disabled = currentPage === TOTAL_PAGES - 1;
  updateFavoriteButton();
  drawPage(currentPage);
}

// Opens a page that is not a step from the one on screen (a jump), so the drug the user opened before no longer applies.
function showPage(index) {
  openedDrug = null;
  goToPage(index);
  showScreen('page');
}

function openDrug(drug) {
  saveShortcuts(opened(shortcuts, drug.name));
  openedDrug = drug.name;
  goToPage(drug.page_index);
  showScreen('page');
}

prevPageBtn.addEventListener('click', () => goToPage(currentPage - 1));
nextPageBtn.addEventListener('click', () => goToPage(currentPage + 1));
backToSearchBtn.addEventListener('click', () => showScreen('search'));
directSearchBtn.addEventListener('click', () => {
  showScreen('search');
  drugSearchInput.focus();
});
pageRetryBtn.addEventListener('click', () => drawPage(currentPage));

// Swipe sideways to turn the page. Pinch-zoom keeps working: while the page is zoomed in,
// a sideways drag moves around the page instead of turning it.
let touchStart = null;
canvasWrapper.addEventListener('touchstart', (event) => {
  touchStart = event.touches.length === 1
    ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
    : null; // a second finger means pinching
}, { passive: true });
const zoomedIn = () => Boolean(window.visualViewport) && window.visualViewport.scale > 1.01;
// A sideways drag is ours: taking it from the browser also stops it from being read as the "go back" gesture.
canvasWrapper.addEventListener('touchmove', (event) => {
  if (!touchStart || event.touches.length !== 1 || zoomedIn() || !event.cancelable) return;
  const dx = event.touches[0].clientX - touchStart.x;
  const dy = event.touches[0].clientY - touchStart.y;
  if (Math.abs(dx) > 10 && Math.abs(dx) >= 2 * Math.abs(dy)) event.preventDefault();
}, { passive: false });
canvasWrapper.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
canvasWrapper.addEventListener('touchend', (event) => {
  const start = touchStart;
  touchStart = null;
  if (!start || event.touches.length > 0) return;
  if (zoomedIn()) return;
  const end = event.changedTouches[0];
  const dx = end.clientX - start.x;
  const dy = end.clientY - start.y;
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < 2 * Math.abs(dy)) return; // too short, or mostly vertical
  goToPage(currentPage + (dx < 0 ? 1 : -1));
}, { passive: true });

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModals();
  if (screen !== 'page' || document.querySelector('.modal-overlay.show')) return;
  if (event.target instanceof HTMLInputElement) return;
  if (event.key === 'ArrowLeft') goToPage(currentPage - 1);
  if (event.key === 'ArrowRight') goToPage(currentPage + 1);
});

// --- Jump to page ---

function openJumpModal() {
  jumpPageInput.value = bookPage(currentPage);
  openModal(jumpModal);
  jumpPageInput.focus();
  jumpPageInput.select();
}

function confirmJump() {
  const index = pageIndexOfBookPage(jumpPageInput.value);
  if (index === null) {
    showToast(`Enter a page number from ${bookPage(0)} to ${bookPage(TOTAL_PAGES - 1)}`);
    return;
  }
  closeModals();
  showPage(index);
}

searchJumpBtn.addEventListener('click', openJumpModal);
pageJumpPill.addEventListener('click', openJumpModal);
btnConfirmJump.addEventListener('click', confirmJump);
jumpPageInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') confirmJump();
});

// --- Copy, export and share ---

const pageText = () => pagesText[String(currentPage)] || '';

copyTextBtn.addEventListener('click', async () => {
  const text = pageText();
  try {
    await navigator.clipboard.writeText(text);
    showToast('Page text copied to clipboard');
  } catch {
    textModalTitle.textContent = `${viewerDrugTitle.textContent} - P. ${bookPage(currentPage)}`;
    textModalBody.textContent = text || 'No extracted text available for this page.';
    openModal(textModal);
  }
});

btnCopyAll.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(textModalBody.textContent);
    showToast('All text copied to clipboard');
    closeModals();
  } catch {
    showToast('Could not copy. Select the text and copy it by hand.');
  }
});

exportPageBtn.addEventListener('click', () => openModal(exportModal));

// The export modal promises a PNG of the page itself; the night filter is only CSS, so it is not in the file.
async function pageAsPng() {
  if (drawnPage !== currentPage || spinner.style.display !== 'none') return null;
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

exportImageBtn.addEventListener('click', async () => {
  closeModals();
  const blob = await pageAsPng();
  if (!blob) {
    showToast('Wait for the page to finish loading');
    return;
  }
  const title = viewerDrugTitle.textContent.replace(/[^A-Za-z0-9]+/g, '_');
  const filename = `HarrietLane_P${bookPage(currentPage)}_${title}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  // Phones get the share sheet; computers download the file.
  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `Harriet Lane - ${viewerDrugTitle.textContent}` });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('High-resolution page image downloaded');
});

exportTextBtn.addEventListener('click', async () => {
  closeModals();
  const text = pageText();
  const title = viewerDrugTitle.textContent;
  if (navigator.share) {
    try {
      await navigator.share({ title: `Harriet Lane - ${title} (P. ${bookPage(currentPage)})`, text });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast('Text copied for sharing');
  } catch {
    showToast('Could not share the text');
  }
});

// --- Modals close from their buttons and by tapping outside the card ---

document.querySelectorAll('.close-modal-btn').forEach((button) => button.addEventListener('click', closeModals));
document.querySelectorAll('.modal-overlay').forEach((modal) => {
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModals();
  });
});

// --- Start ---

async function loadJson(name) {
  const response = await fetch(name);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json();
}

async function initApp() {
  shortcuts = parseShortcuts(storage.get(SHORTCUTS_KEY));
  nightMode = storage.get(NIGHT_KEY) === '1';
  viewerDrugTitle.textContent = BOOK_TITLE;
  applyChrome();
  try {
    drugs = await loadJson('drugs_index.json');
    drugsByName = new Map(drugs.map((drug) => [drug.name, drug]));
    spans = createSpans(drugs, TOTAL_PAGES);
    renderList();
  } catch (err) {
    console.error('Initialization error:', err);
    showToast('Failed to load the drug list: ' + err.message);
    return;
  }
  loadBook().catch(() => {}); // start reading the book now so the first page opens quickly
  // The page text is only needed to copy or share, so a failure here does not stop reading.
  loadJson('pages_text.json').then((text) => { pagesText = text; }).catch((err) => console.warn('pages_text.json:', err));
}

initApp();

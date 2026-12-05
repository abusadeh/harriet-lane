// Harriet Lane Formulary

const TOTAL_PAGES = 444;
let drugsData = [];
let pagesTextData = {};
let currentPageIndex = 0; // 0-indexed (0 = Book page 840)
let currentDrug = null;

// DOM Elements - Book & Search
const searchScreen = document.getElementById('search-screen');
const pageScreen = document.getElementById('page-screen');

const drugSearchInput = document.getElementById('drug-search-input');
const clearSearchBtn = document.getElementById('clear-search-btn');
const drugListContainer = document.getElementById('drug-list');

const backToSearchBtn = document.getElementById('back-to-search-btn');
const directSearchBtn = document.getElementById('direct-search-btn');
const copyTextBtn = document.getElementById('copy-text-btn');
const exportPageBtn = document.getElementById('export-page-btn');

const viewerDrugTitle = document.getElementById('viewer-drug-title');
const viewerPageSubtitle = document.getElementById('viewer-page-subtitle');
const navPageIndicator = document.getElementById('nav-page-indicator');

const prevPageBtn = document.getElementById('prev-page-btn');
const nextPageBtn = document.getElementById('next-page-btn');
const pageJumpPill = document.getElementById('page-jump-pill');
const searchJumpBtn = document.getElementById('search-jump-btn');

const canvasWrapper = document.getElementById('canvas-wrapper');
const pageImage = document.getElementById('page-image');
const spinner = document.getElementById('spinner');
const toast = document.getElementById('toast');

// Modals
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

// Show Toast Notification
function showToast(msg) {
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

// 1. Initialize App Data
async function initApp() {
  try {
    const drugsRes = await fetch('drugs_index.json');
    drugsData = await drugsRes.json();

    const textRes = await fetch('pages_text.json');
    pagesTextData = await textRes.json();

    renderDrugList(drugsData);
  } catch (err) {
    console.error('Initialization error:', err);
    showToast('Failed to load data: ' + err.message);
  }
}

// 2. Screen management
function showScreen(screen) {
  [searchScreen, pageScreen].forEach(s => s.classList.remove('active'));
  (screen === 'page' ? pageScreen : searchScreen).classList.add('active');
}

// 3. Search & Drug List in Formulary
drugSearchInput.addEventListener('input', (e) => {
  const query = e.target.value.trim().toLowerCase();
  clearSearchBtn.style.display = query ? 'block' : 'none';

  if (!query) {
    renderDrugList(drugsData);
    return;
  }

  const filtered = drugsData.filter(d => 
    (d.name || '').toLowerCase().includes(query) ||
    (d.brand_names || '').toLowerCase().includes(query) ||
    (d.see || '').toLowerCase().includes(query)
  );
  renderDrugList(filtered, query);
});

clearSearchBtn.addEventListener('click', () => {
  drugSearchInput.value = '';
  clearSearchBtn.style.display = 'none';
  renderDrugList(drugsData);
  drugSearchInput.focus();
});

function renderDrugList(drugs, query = '') {
  drugListContainer.innerHTML = '';
  if (drugs.length === 0) {
    drugListContainer.innerHTML = `
      <div style="padding: 40px; text-align: center; color: #64748b;">
        <p style="font-size: 1.1rem; font-weight: 700; margin-bottom: 6px;">No matching drugs found</p>
        <p style="font-size: 0.85rem;">Try searching with another scientific generic name</p>
      </div>`;
    return;
  }

  const fragment = document.createDocumentFragment();
  drugs.forEach(drug => {
    const item = document.createElement('div');
    item.className = 'drug-item';

    item.innerHTML = `
      <div class="drug-info">
        <div class="drug-name">${highlightMatch(drug.name, query)}</div>
      </div>
    `;

    item.addEventListener('click', () => {
      currentDrug = drug;
      goToPage(drug.page_index);
      showScreen('page');
    });

    fragment.appendChild(item);
  });
  drugListContainer.appendChild(fragment);
}

function highlightMatch(text, query) {
  if (!query) return text;
  const regex = new RegExp(`(${query})`, 'gi');
  return text.replace(regex, '<mark>$1</mark>');
}

// 4. Page Viewer
function goToPage(index) {
  currentPageIndex = Math.max(0, Math.min(index, TOTAL_PAGES - 1));
  const bookPage = 840 + currentPageIndex;

  // Title
  if (currentDrug && currentDrug.page_index === currentPageIndex) {
    viewerDrugTitle.textContent = currentDrug.name;
  } else {
    const match = drugsData.find(d => d.page_index === currentPageIndex);
    viewerDrugTitle.textContent = match ? match.name : 'Harriet Lane Formulary';
  }

  viewerPageSubtitle.textContent = `Book P. ${bookPage} (${currentPageIndex + 1}/${TOTAL_PAGES})`;
  navPageIndicator.textContent = `P. ${bookPage} (${currentPageIndex + 1}/${TOTAL_PAGES})`;

  loadPageImage(currentPageIndex);
}

function loadPageImage(index) {
  spinner.style.display = 'flex';
  const imgUrl = `pages/page_${index}.webp`;

  pageImage.onload = () => {
    spinner.style.display = 'none';
  };
  pageImage.onerror = () => {
    // Auto-retry with cache-busting timestamp
    if (!pageImage.dataset.retried) {
      pageImage.dataset.retried = '1';
      pageImage.src = `pages/page_${index}.webp?t=${Date.now()}`;
      return;
    }
    spinner.style.display = 'none';
    pageImage.alt = 'Error loading page. Tap here to reload latest updates.';
    pageImage.style.cursor = 'pointer';
    pageImage.onclick = () => {
      if ('caches' in window) {
        caches.keys().then((names) => Promise.all(names.map((n) => caches.delete(n)))).then(() => {
          window.location.reload(true);
        });
      } else {
        window.location.reload(true);
      }
    };
  };
  pageImage.dataset.retried = '';
  pageImage.src = imgUrl;
}

prevPageBtn.addEventListener('click', () => goToPage(currentPageIndex - 1));
nextPageBtn.addEventListener('click', () => goToPage(currentPageIndex + 1));
backToSearchBtn.addEventListener('click', () => showScreen('search'));
directSearchBtn.addEventListener('click', () => {
  showScreen('search');
  drugSearchInput.focus();
});

// 5. Jump to Page Modal
searchJumpBtn.addEventListener('click', () => {
  jumpPageInput.value = 840 + currentPageIndex;
  jumpModal.classList.add('show');
  jumpPageInput.focus();
});

pageJumpPill.addEventListener('click', () => {
  jumpPageInput.value = 840 + currentPageIndex;
  jumpModal.classList.add('show');
  jumpPageInput.focus();
});

btnConfirmJump.addEventListener('click', () => {
  const val = parseInt(jumpPageInput.value, 10);
  if (val >= 840 && val <= 1283) {
    jumpModal.classList.remove('show');
    goToPage(val - 840);
    showScreen('page');
  } else {
    alert('Please enter a valid page number between 840 and 1283.');
  }
});

// 6. Copy Page Text Modal
copyTextBtn.addEventListener('click', () => {
  const text = pagesTextData[String(currentPageIndex)] || '';
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      showToast('Page text copied to clipboard');
    }).catch(() => openTextModal(text));
  } else {
    openTextModal(text);
  }
});

function openTextModal(text) {
  const title = viewerDrugTitle.textContent;
  textModalTitle.textContent = `${title} - P. ${840 + currentPageIndex}`;
  textModalBody.textContent = text || 'No extracted text available for this page.';
  textModal.classList.add('show');
}

btnCopyAll.addEventListener('click', () => {
  const text = textModalBody.textContent;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      showToast('All text copied to clipboard');
      textModal.classList.remove('show');
    });
  }
});

// 7. Export / Share Modal
exportPageBtn.addEventListener('click', () => {
  exportModal.classList.add('show');
});

exportImageBtn.addEventListener('click', async () => {
  exportModal.classList.remove('show');
  const bookPage = 840 + currentPageIndex;
  const title = viewerDrugTitle.textContent.replace(/[^A-Za-z0-9]/g, '_');
  const filename = `HarrietLane_P${bookPage}_${title}.webp`;

  try {
    const res = await fetch(pageImage.src);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(blobUrl);
    showToast('High-resolution page image downloaded');
  } catch (e) {
    window.open(pageImage.src, '_blank');
  }
});

exportTextBtn.addEventListener('click', async () => {
  exportModal.classList.remove('show');
  const bookPage = 840 + currentPageIndex;
  const title = viewerDrugTitle.textContent;
  const text = pagesTextData[String(currentPageIndex)] || '';

  if (navigator.share) {
    try {
      await navigator.share({
        title: `Harriet Lane - ${title} (P. ${bookPage})`,
        text: text
      });
      return;
    } catch (e) {}
  }

  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    showToast('Text copied for sharing');
  }
});

// Modal close handlers
document.querySelectorAll('.close-modal-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('show'));
  });
});

// Start application
window.addEventListener('DOMContentLoaded', initApp);

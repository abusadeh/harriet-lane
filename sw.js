const CACHE_NAME = 'harriet-lane-v2.8.0';

// The book and the PDF.js library never change between releases, so they live in a cache of their own
// that a new release keeps. Change the number in its name only if one of these files changes.
const BOOK_CACHE = 'harriet-lane-book-1';
const BOOK_ASSETS = [
  './harriet_lane_doses.pdf',
  './lib/pdf.min.mjs',
  './lib/pdf.worker.min.mjs'
];

const CORE_ASSETS = [
  './',
  './index.html',
  './style.css?v=2.8.0',
  './app.js?v=2.8.0',
  './logic.js?v=2.8.0',
  './manifest.json',
  './drugs_index.json',
  './pages_text.json',
  './icon-192.png',
  './icon-512.png'
];

async function precache() {
  const core = await caches.open(CACHE_NAME);
  const book = await caches.open(BOOK_CACHE);
  const missing = [];
  for (const asset of BOOK_ASSETS) {
    if (!(await book.match(asset))) missing.push(asset);
  }
  try {
    await Promise.all([core.addAll(CORE_ASSETS), book.addAll(missing)]);
  } catch (err) {
    console.warn('[SW] Pre-caching partial failure:', err);
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(precache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && key !== BOOK_CACHE) {
            console.log('[SW] Deleting old cache:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

function cacheFirst(request, cacheName) {
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((res) => {
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(cacheName).then((cache) => cache.put(request, clone));
      }
      return res;
    });
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const isBookFile = url.pathname.endsWith('.pdf') || url.pathname.includes('/lib/');
  const isImage = url.pathname.endsWith('.png') ||
                  url.pathname.endsWith('.jpg') ||
                  url.pathname.endsWith('.webp') ||
                  url.pathname.endsWith('.ico');

  if (isBookFile) {
    // The book and PDF.js: cache-first, they never change
    event.respondWith(cacheFirst(event.request, BOOK_CACHE));
  } else if (isImage) {
    // Cache-first for images, falling back to network
    event.respondWith(cacheFirst(event.request, CACHE_NAME));
  } else {
    // Network-first for code assets (HTML, JS, CSS, JSON) to ensure updates are NEVER delayed
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => {
          return caches.match(event.request).then((cached) => {
            if (cached) return cached;
            if (event.request.headers.get('accept')?.includes('text/html')) {
              return caches.match('./index.html');
            }
          });
        })
    );
  }
});

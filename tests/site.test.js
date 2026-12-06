// Checks on the files that make up the site, so a broken release is caught before it is pushed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const path = (name) => new URL(`../${name}`, import.meta.url);
const read = (name) => readFileSync(path(name), 'utf8');

test('every file the site needs is in the folder', () => {
  const needed = [
    'index.html', 'style.css', 'app.js', 'logic.js', 'sw.js', 'manifest.json',
    'drugs_index.json', 'pages_text.json', 'icon-192.png', 'icon-512.png',
  ];
  assert.deepEqual(needed.filter((name) => !existsSync(path(name))), []);
});

test('the folder holds one image for each of the 444 pages', () => {
  const images = readdirSync(path('pages')).filter((name) => /^page_\d+\.webp$/.test(name));
  assert.equal(images.length, 444);
});

test('one version number everywhere, so no file is served stale next to a new one', () => {
  const html = read('index.html');
  const sw = read('sw.js');
  const app = read('app.js');
  const found = {
    'index.html style.css': html.match(/style\.css\?v=([\d.]+)/)?.[1],
    'index.html app.js': html.match(/app\.js\?v=([\d.]+)/)?.[1],
    'index.html CURRENT_VERSION': html.match(/CURRENT_VERSION = '([\d.]+)'/)?.[1],
    'sw.js CACHE_NAME': sw.match(/CACHE_NAME = 'harriet-lane-v([\d.]+)'/)?.[1],
    'sw.js style.css': sw.match(/style\.css\?v=([\d.]+)/)?.[1],
    'sw.js app.js': sw.match(/app\.js\?v=([\d.]+)/)?.[1],
    'sw.js logic.js': sw.match(/logic\.js\?v=([\d.]+)/)?.[1],
    'app.js import of logic.js': app.match(/logic\.js\?v=([\d.]+)/)?.[1],
  };
  for (const [where, version] of Object.entries(found)) assert.ok(version, `no version found in ${where}`);
  assert.equal(new Set(Object.values(found)).size, 1, JSON.stringify(found, null, 2));
});

test('the page loads app.js as a module, since it imports logic.js', () => {
  assert.match(read('index.html'), /<script type="module" src="app\.js\?v=[\d.]+"><\/script>/);
});

test('the service worker keeps the viewer for offline use', () => {
  const sw = read('sw.js');
  for (const asset of ['./index.html', './style.css', './app.js', './logic.js', './pages_text.json', './drugs_index.json']) {
    assert.ok(sw.includes(`'${asset}`), `${asset} is not pre-cached`);
  }
  assert.match(sw, /PAGES_CACHE/, 'the page images need a cache that survives a release');
});

test('a new release keeps the page images that are already on the phone', () => {
  // Both the worker and the cache purge in index.html delete old caches; neither may delete the images.
  assert.match(read('sw.js'), /key !== PAGES_CACHE/);
  assert.match(read('index.html'), /startsWith\('harriet-lane-pages-'\)/);
});

test('every id that app.js looks up exists in index.html', () => {
  const html = read('index.html');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const wanted = [...read('app.js').matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(wanted.length > 25, 'expected app.js to look up the screen elements');
  assert.deepEqual(wanted.filter((id) => !ids.has(id)), []);
});

test('the style sheet defines every class app.js adds to an element', () => {
  const css = read('style.css');
  for (const cls of ['night-view', 'is-on', 'is-favorite', 'section-header', 'fav-mark', 'empty-list', 'page-error', 'show']) {
    assert.ok(css.includes(`.${cls}`), `style.css has no .${cls}`);
  }
});

test('nothing from the other apps or the removed dose calculator is left', () => {
  const leftovers = /neofax|palestin|calculator|calc-card|dose-calc|manual-conc/i;
  for (const name of ['index.html', 'app.js', 'style.css', 'sw.js', 'manifest.json', 'logic.js']) {
    const hit = read(name).match(leftovers);
    assert.equal(hit, null, `${name} still mentions "${hit?.[0]}"`);
  }
});

test('a sideways swipe is not also read as the browser "go back" gesture', () => {
  // In Chrome a rightward drag started a history step back and left a blank page; both guards are needed.
  assert.match(read('style.css'), /overscroll-behavior-x:\s*none/);
  assert.match(read('app.js'), /addEventListener\('touchmove'[\s\S]*?event\.preventDefault\(\)[\s\S]*?\{ passive: false \}/);
});

test('no old one-off patch scripts are published with the site', () => {
  const scripts = readdirSync(path('.')).filter((name) => name.endsWith('.py'));
  assert.deepEqual(scripts, []);
});

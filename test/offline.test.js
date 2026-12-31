// Installing and offline use: the precached file list, the manifest, and the page's side of
// the service worker with a fake navigator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { initOffline } from '../js/offline.js';
import { buildServiceWorker, precacheFiles } from '../scripts/build-sw.mjs';
import { RELEASE } from '../scripts/build-extension.mjs';

const ROOT = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, ROOT), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));

test('sw.js is up to date (if not: npm run build:sw)', () => {
    assert.equal(read('sw.js'), buildServiceWorker(read('sw.js')));
});

// Follows what the page refers to, the way a browser would
const reachable = () => {
    const found = new Set();
    const visit = (url) => {
        const path = url.href.slice(ROOT.href.length);
        if (found.has(path)) return;
        found.add(path);
        if (!path.endsWith('.js') && !path.endsWith('.mjs')) return;
        if (path.startsWith('vendor/')) return; // minified and self-contained
        const code = readFileSync(url, 'utf8');
        // Static and dynamic imports, and new URL(..., import.meta.url) for the worker
        const pattern = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|new URL\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
        for (const [, address] of code.matchAll(pattern)) {
            // sw.js is the browser's to keep, and './' is the page itself
            if (/(^|\/)(sw\.js)?$/.test(address)) continue;
            visit(new URL(address, url));
        }
    };
    const index = new URL('index.html', ROOT);
    visit(index);
    const { document } = new JSDOM(read('index.html')).window;
    document.querySelectorAll('script[src], link[href]')
        .forEach(element => visit(new URL(element.getAttribute('src') ?? element.getAttribute('href'), index)));
    manifest.icons.forEach(icon => visit(new URL(icon.src, ROOT)));
    return [...found];
};

test('everything the page needs is kept offline, including the lazily loaded PDF reader', () => {
    const files = precacheFiles();
    const needed = reachable();
    for (const path of ['js/pdf-read.js', 'js/qr-read.js', 'vendor/qr/decode.js', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'styles.css']) {
        assert.ok(needed.includes(path), `the walk did not find ${path}`);
    }
    for (const path of needed) {
        assert.ok(files.includes(path), `${path} is not precached`);
    }
    for (const path of files) {
        assert.ok(existsSync(new URL(path, ROOT)), path);
        assert.doesNotMatch(path, /LICENSE|input\.css|\.md$/);
    }
});

test('the manifest installs under the published sub-path', () => {
    assert.equal(manifest.id, new URL(RELEASE.trackers[0]).pathname);
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    for (const { src, sizes } of manifest.icons) {
        const png = readFileSync(new URL(src, ROOT));
        assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes);
    }
    assert.deepEqual(manifest.icons.map(icon => `${icon.sizes} ${icon.purpose}`),
        ['192x192 any', '512x512 any', '512x512 maskable']);
});

// ---- The page's side ----

const settle = () => new Promise(r => setTimeout(r, 0));

const page = async (address, { active = {}, waiting = null, fails = false } = {}) => {
    const { window } = new JSDOM('<!DOCTYPE html><body></body>', { url: address });
    const calls = { registered: [], reloads: 0, updates: 0, messages: [] };
    const registration = Object.assign(new window.EventTarget(), {
        active, installing: null, waiting, update: async () => { calls.updates++; }
    });
    if (waiting) waiting.postMessage = message => calls.messages.push(message);
    const container = Object.assign(new window.EventTarget(), {
        register: async (url) => {
            calls.registered.push(url);
            if (fails) throw new Error('refused');
            return registration;
        }
    });
    // jsdom's location.reload cannot be replaced, so the app is given a stand-in window
    const location = new URL(address);
    location.reload = () => { calls.reloads++; };
    initOffline({
        document: window.document, location, navigator: { serviceWorker: container },
        addEventListener: (type, listener) => window.addEventListener(type, listener)
    });
    if (window.document.readyState !== 'complete') await new Promise(r => window.addEventListener('load', r));
    await settle();
    const bar = () => window.document.querySelector('.update-bar');
    return { window, calls, registration, container, bar };
};

const PUBLISHED = 'https://x.test/grade_tracker/';

test('registered when published, but on this computer only with ?pwa', async () => {
    assert.deepEqual((await page(PUBLISHED)).calls.registered, ['./sw.js']);
    for (const host of ['localhost:8000', '127.0.0.1:8000']) {
        assert.deepEqual((await page(`http://${host}/`)).calls.registered, []);
        assert.deepEqual((await page(`http://${host}/?pwa`)).calls.registered, ['./sw.js']);
    }
    assert.equal((await page(PUBLISHED, { fails: true })).bar(), null);
    initOffline({ navigator: {} }); // unsupported: does nothing
});

test('a waiting version is offered; Later hides it, Reload reloads this tab once', async () => {
    const tab = await page(PUBLISHED, { waiting: {} });
    assert.equal(tab.bar().getAttribute('role'), 'status');
    assert.match(tab.bar().textContent, /A new version is ready\./);

    tab.bar().querySelector('.update-later').click();
    assert.equal(tab.bar().textContent, '');
    tab.container.dispatchEvent(new tab.window.Event('controllerchange'));
    assert.equal(tab.calls.reloads, 0, 'a tab that did not ask stays as it is');

    const other = await page(PUBLISHED, { waiting: {} });
    other.bar().querySelector('.update-reload').click();
    assert.deepEqual(other.calls.messages, ['skipWaiting']);
    other.container.dispatchEvent(new other.window.Event('controllerchange'));
    other.container.dispatchEvent(new other.window.Event('controllerchange'));
    assert.equal(other.calls.reloads, 1);
});

test('nothing is offered on a first install, and an update found later is', async () => {
    for (const active of [null, {}]) {
        const tab = await page(PUBLISHED, { active });
        const worker = Object.assign(new tab.window.EventTarget(), { state: 'installing' });
        tab.registration.installing = worker;
        tab.registration.dispatchEvent(new tab.window.Event('updatefound'));
        worker.state = 'installed';
        worker.dispatchEvent(new tab.window.Event('statechange'));
        assert.equal(tab.bar().textContent !== '', Boolean(active));
    }
});

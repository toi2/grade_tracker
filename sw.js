// Keeps a copy of the app so that it opens offline. It never sees the grades, which are in
// localStorage. The name and file list are written by `npm run build:sw`: after changing any
// served file, run it, or visitors keep the old copy.

// build:sw start
const CACHE = 'grade-tracker-shell-1d9fe8bcf72b284e';
const FILES = {
    'css/tailwind.min.css': 'sha256-y46Q/X0o0E33lVynyqDbhEPiEFfeUz4anOr5U/OEA+o=',
    'icons/apple-touch-icon.png': 'sha256-gpQRZUQRjx+Ukf6IGcnC4veqV7BXKwjOjoZmgMTDRw8=',
    'icons/favicon.png': 'sha256-33qsN+gEbpuAbb1NqkK3Pqz0zkMq6jT5zh94PyA2Ztc=',
    'icons/icon-192.png': 'sha256-d8zrdR7jsaZlZ0nYWewBdBk98nxZOMn9FN8j6HWY7Jk=',
    'icons/icon-512.png': 'sha256-KaS1lUQer8CXWcphOR06CQLz6eobDgOLxo33TgB7tHg=',
    'icons/maskable-512.png': 'sha256-LlJM2wWiM99RT1bZKopvIogBp7OtiKwhl/CItA+UeK8=',
    'index.html': 'sha256-oRPEL0DmdWqcDe1Ft4q/Rs5B8kuuHxgUCZGjAds9DlU=',
    'js/connect-help.js': 'sha256-Mn7AzLW5ynIlIwXGsc+V4WLeYjaFr2nOpmP4DIVBlc8=',
    'js/connect-sync.js': 'sha256-C3efhtw1o3QTCvEFF57LCUmEllGa6vcHU6ErXewD9Qw=',
    'js/grades.js': 'sha256-xW3zo77HMg7ZUFoXzKBWUrxOxpIhyUJWlsrH4x/vhSQ=',
    'js/gradesheet.js': 'sha256-i7orfIxQQ/ohIOA19ms9mzP6sfdDoZaaYXhFvViPyJE=',
    'js/insights.js': 'sha256-b2dCGncHoBmy/yToS0GRqorGqEqaPc6N0zoefC2vd3Y=',
    'js/main.js': 'sha256-Mt0PUbzCP0RZj9F45McMuX6LUj6Arj35N3Cv7bBZo6I=',
    'js/offline.js': 'sha256-iSpH5lWt71B5Ur6gFCWEnJTDYH1p0f0wrf8QGHWSwRU=',
    'js/pdf-read.js': 'sha256-Sk5VTVB6oFeJkuQj47pUY32hQ/9jYGJIcKhhCO199cU=',
    'js/planner.js': 'sha256-fg+zDHO3wxxUIUEN7SC3iAt6xifNyHY1U8qfnMdw+i8=',
    'js/scale-dialog.js': 'sha256-06X17BpOobZsExFJUXmiHxWEuko3lcCpAjm+z/xPEWE=',
    'js/sheet-dialog.js': 'sha256-0/6dVplLW/BnH8iRSN824/+k7hyZ04An9aqmNaHbPl8=',
    'js/store.js': 'sha256-lk1suqHireDn47Wy5qyvSyztbkuw2Th3JU0Cj+jdOC4=',
    'js/ui.js': 'sha256-ItEWPT4FIjxaeZ5VR3rUMo5sckC0nA36fmnjikthW/k=',
    'manifest.webmanifest': 'sha256-BOSalmadQGADzwtDmdlyBLEdGHUKDoZ7W3BasEdRwEA=',
    'styles.css': 'sha256-SuwmZ6D44lsKz/BNS7G32Y5LCKmUgNT7A0qAopLqeww=',
    'vendor/chart.umd.min.js': 'sha256-NytI59TYiSW2IJFQ5giWZPb6hmW93yZdmZZJjE2fHy8=',
    'vendor/pdfjs/pdf.min.mjs': 'sha256-UirSyDvIoAEOfwzGDQiSt3yNK/LJcC3BIogxHZQnD0I=',
    'vendor/pdfjs/pdf.worker.min.mjs': 'sha256-tMg1Pe0NiNLiAJV0op604MP/fpQuzfUe9fcVZqlmfzE='
};
// build:sw end

// Other projects share this origin on GitHub Pages, so only names with this prefix are ours
const PREFIX = 'grade-tracker-shell-';
const URLS = new Map(Object.entries(FILES).map(([path, hash]) => [new URL(path, self.location).href, hash]));
const ROOT = new URL('./', self.location).href;
const INDEX = new URL('index.html', self.location).href;

// All files or none. 'no-cache' asks the server again, and the hash rejects an old copy that
// its CDN still serves: the install then fails and is tried again on a later visit.
const precache = async () => {
    const existed = await caches.has(CACHE);
    const cache = await caches.open(CACHE);
    try {
        await cache.addAll([...URLS].map(([url, integrity]) => new Request(url, { cache: 'no-cache', integrity })));
    } catch (error) {
        if (!existed) await caches.delete(CACHE);
        throw error;
    }
};

// keys() lists caches oldest first. Newer ones belong to a version still on its way.
const removeOld = async () => {
    const ours = (await caches.keys()).filter(name => name.startsWith(PREFIX));
    const older = ours.slice(0, Math.max(0, ours.indexOf(CACHE)));
    await Promise.all(older.map(name => caches.delete(name)));
    await self.clients.claim();
};

self.addEventListener('install', event => event.waitUntil(precache()));
self.addEventListener('activate', event => event.waitUntil(removeOld()));

// Sent by the page's Reload button; never skipped on our own, which would mix versions
self.addEventListener('message', event => {
    if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    const page = url.origin + url.pathname;
    let key = null;
    if (request.mode === 'navigate' && (page === ROOT || page === INDEX)) key = INDEX;
    else if (URLS.has(url.href)) key = url.href;
    if (!key) return; // everything else goes to the network untouched

    event.respondWith(caches.match(key, { cacheName: CACHE, ignoreVary: true })
        .then(found => found ?? fetch(request)));
});

// Keeps a copy of the app so that it opens offline. It never sees the grades, which are in
// localStorage. The name and file list are written by `npm run build:sw`: after changing any
// served file, run it, or visitors keep the old copy.

// build:sw start
const CACHE = 'grade-tracker-shell-3da27f1d2035db28';
const FILES = {
    'css/tailwind.min.css': 'sha256-Px1gf9obCA7Jiy4fIMtjslOJmxjQ10qVC3hR1IbkJKM=',
    'icons/apple-touch-icon.png': 'sha256-ei7w9Pw2Rhkro6ztowqnos+d8uJsy7eCMGWZiPUH1Q0=',
    'icons/favicon.png': 'sha256-go+LP6wOY7CHo1JALeLNpzmqLdKG4REMaMjcNj6eCNg=',
    'icons/icon-192.png': 'sha256-vYOZ/v95OMbjobibgEI5jaZhhhRgBBUZ1lNkoP1BZLs=',
    'icons/icon-512.png': 'sha256-7Q3/2nosUPhGLnAoQR7HH52Xsz2ycKYhLKY+5RfdeMY=',
    'icons/maskable-512.png': 'sha256-y5M3jq2/lmx5CTkZBfXbS9z1Ke1O23E5ff5Xgt3Mwig=',
    'index.html': 'sha256-F50ldAdIRBT66qSx1e5sypDoZIguQfrrNTY/sbgSL/I=',
    'js/backup.js': 'sha256-aatdOOYkyUsc9KO9dwSZGMTUz7dLLbncAX42uVZNko8=',
    'js/bar.js': 'sha256-U+VynnWqfnuSw5reXPCUXX79821GDL8PknZYFi+dvJs=',
    'js/boxes.js': 'sha256-bH+UnE4/gyPwnDqSz2F5FlnJrFj+Qdqqc9Dz7Cd2f14=',
    'js/connect-help.js': 'sha256-dGk9pWmbrmCsYQWZLbnexZvDSLPzFwJDERl6ozf03TM=',
    'js/connect-sync.js': 'sha256-gMyZ7R8P5ZdbT+YJvhr1b62bwhB+Q21/VvSiEd3ZO74=',
    'js/deadlines.js': 'sha256-PVBuS+FeHmee7QNKBiiV4fbwR4aUixq76i5+1if0aU0=',
    'js/grades.js': 'sha256-magj0K2vSoAU5/bQj3/SZtgnCVO8payqVCMBtpeTiGU=',
    'js/gradesheet.js': 'sha256-YcTmnVzzZv26rpyoj8faXhe5Qbzp5eHs8Ha20ltuMNw=',
    'js/insights.js': 'sha256-rHUkl2vI/+Bzt6zz50RkHaiAnxWmGC6Cy/JL6UKjj7Q=',
    'js/keep-storage.js': 'sha256-qewQMwdyVn+hfE5/iNBLWGhbtSE/mOl8xN392fwO0X8=',
    'js/main.js': 'sha256-Mt0PUbzCP0RZj9F45McMuX6LUj6Arj35N3Cv7bBZo6I=',
    'js/menu.js': 'sha256-YFM/tQDLaRr+QJzt4MRs7ZTuoXuYaNhDJldXabOu0h8=',
    'js/offline.js': 'sha256-GShRaeRvpkbcsDCMnUnCsrIzLRzzgf10551eckGbfb8=',
    'js/pack.js': 'sha256-2FN7qOLf2GkI5DxCWnc4rwt9DAkK0ZuWLUi+TsC4KdQ=',
    'js/pdf-read.js': 'sha256-Sk5VTVB6oFeJkuQj47pUY32hQ/9jYGJIcKhhCO199cU=',
    'js/planner.js': 'sha256-fg+zDHO3wxxUIUEN7SC3iAt6xifNyHY1U8qfnMdw+i8=',
    'js/preconnect-dialog.js': 'sha256-MwiZu5j5k32DA8nQq0GO/P8xzr9dLwgnbU6GoXCMDd4=',
    'js/preconnect.js': 'sha256-3G9dzt9IGolWDMtN2ObxcQEuukYzHAD21ZHyEDVam/0=',
    'js/print.js': 'sha256-0NRuRyIIMUX2fGdmBsBGFhMwNx675vbMc56UodFoQb4=',
    'js/progress.js': 'sha256-YHRXhjPYipK1EMeLTNY/BKXRpZDy0k2zKn7cC2FRFgo=',
    'js/qr-read.js': 'sha256-KchXrkeT4ItZn3C4j8EuRugLVr7AvSqSk4pxHuFVPik=',
    'js/report-dialog.js': 'sha256-r+xUyWNcOrv7FLB2SMh40/6XhLsQWaXxfgIcaoUBuw0=',
    'js/scale-dialog.js': 'sha256-p5mIGkN8y9fdWhNjzgUgbuIF60GMB4lw91vOwi0jhfE=',
    'js/share-dialog.js': 'sha256-Q7bdLdh7zVmJwj3IXyDWpkB2LhTFgx7VjUed9qjBZCk=',
    'js/share.js': 'sha256-jH4bHqdhE4vucklyy2bH8yXvWDAZT49GW33lU72ONks=',
    'js/sheet-dialog.js': 'sha256-tAQWw4n4SxCKv/9/D+ssvPaWUI0yPQiSmZpcz7OiS34=',
    'js/store.js': 'sha256-kda1Jd7Q+NTpPA9EomnP19c35wR3C2D5vZ6GqhwYn1w=',
    'js/theme.js': 'sha256-SoqoZrplFihWq07GzHxgB8adpzQOv+3eI441HNTzop8=',
    'js/ui.js': 'sha256-j2MsY6mejFJ+lVH7VOinSiARrLuI96Uf59hhvpkumuQ=',
    'js/whatif.js': 'sha256-cPOVfhompW1sAI+j5G+6LnfJXigQATlzAuS1m21k4OQ=',
    'manifest.webmanifest': 'sha256-BOSalmadQGADzwtDmdlyBLEdGHUKDoZ7W3BasEdRwEA=',
    'styles.css': 'sha256-g8o6Ztd/cXDFixig9EHa63kSRG6/thEU5zwFOLvtL2Y=',
    'vendor/chart.umd.min.js': 'sha256-NytI59TYiSW2IJFQ5giWZPb6hmW93yZdmZZJjE2fHy8=',
    'vendor/pdfjs/pdf.min.mjs': 'sha256-UirSyDvIoAEOfwzGDQiSt3yNK/LJcC3BIogxHZQnD0I=',
    'vendor/pdfjs/pdf.worker.min.mjs': 'sha256-tMg1Pe0NiNLiAJV0op604MP/fpQuzfUe9fcVZqlmfzE=',
    'vendor/qr/decode.js': 'sha256-fO48BTkjHkD6Ef9a3+EWGr0irBusoay2iL00M4fM3VM=',
    'vendor/qr/index.js': 'sha256-6InEyHR+WuGfbNwJrtUiluqIzDSu6eUupmYW4c3zD7k='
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

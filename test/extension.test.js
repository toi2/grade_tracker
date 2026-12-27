// The browser extension: the built scripts run in a sandbox with a fake page and a fake
// `browser` API. All data is invented; nothing is fetched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { buildAll, DEV, manifest, RELEASE, render } from '../scripts/build-extension.mjs';

const ORIGIN = RELEASE.connectOrigin;
const PDF_URL = `${ORIGIN}${RELEASE.pdfPath}?id=123`;
const PDF = '%PDF-1.4 invented';
const wait = () => new Promise(r => setTimeout(r, 15));

// ---- The hook in the page ----

const response = (url, body = PDF, status = 200) => {
    const made = new Response(body, { status });
    const wrap = (value) => {
        Object.defineProperty(value, 'url', { value: url });
        const clone = value.clone.bind(value);
        value.clones = 0;
        value.clone = () => {
            value.clones++;
            return wrap(clone());
        };
        return value;
    };
    return wrap(made);
};

const page = ({ origin = ORIGIN, state = 'armed', reply = response, fetchImpl } = {}) => {
    const posted = [];
    const listeners = [];
    class FakeXHR extends EventTarget {
        open(method, url) {
            if (method === 'BAD') throw new SyntaxError('bad method');
            this.responseURL = new URL(url, `${ORIGIN}/student/`).href;
            return 'opened';
        }
        // What the server would do
        finish(response, responseType, status = 200) {
            Object.assign(this, { response, responseType, status });
            this.dispatchEvent(new Event('load'));
        }
    }
    const window = {
        location: { origin },
        document: { baseURI: `${origin}/student/grade-sheet` },
        URL, Request, Blob,
        XMLHttpRequest: FakeXHR,
        fetch: fetchImpl ?? function (input) {
            return Promise.resolve(reply(new URL(input.url ?? input, `${origin}/`).href));
        },
        postMessage: (data, target) => posted.push({ data, target }),
        addEventListener: (type, listener) => listeners.push(listener)
    };
    const natives = { fetch: window.fetch, open: FakeXHR.prototype.open };
    vm.runInNewContext(render('hook.js', RELEASE), { window });
    const tell = (type, event = {}) => listeners.forEach(listener =>
        listener({ source: window, origin: ORIGIN, data: { channel: 'gt-sync', from: 'extension', type }, ...event }));
    if (state !== 'unknown') tell(state);
    return {
        window, natives, tell, FakeXHR,
        pdfs: () => posted.filter(message => message.data.type === 'pdf'),
        posted
    };
};

test('hook: a fetch of the grade sheet is copied, and the page still gets the original', async () => {
    for (const input of [PDF_URL, `${RELEASE.pdfPath}?id=123`, new URL(PDF_URL), new Request(PDF_URL)]) {
        const p = page();
        const received = await p.window.fetch(input);
        assert.equal(await received.text(), PDF);
        await wait();
        assert.equal(p.pdfs().length, 1);
        assert.equal(await p.pdfs()[0].data.blob.text(), PDF);
        assert.equal(p.pdfs()[0].target, ORIGIN);
    }
});

test('hook: XHR with blob and arraybuffer responses; text is never read', async () => {
    const buffer = new TextEncoder().encode(PDF).buffer;
    for (const [body, type, expected] of [[new Blob([PDF]), 'blob', 1], [buffer, 'arraybuffer', 1], [PDF, 'text', 0], [PDF, '', 0]]) {
        const p = page();
        const xhr = new p.FakeXHR();
        assert.equal(xhr.open('GET', `${RELEASE.pdfPath}?id=1`), 'opened');
        xhr.finish(body, type);
        await wait();
        assert.equal(p.pdfs().length, expected, type);
    }
});

test('hook: other requests, look-alike addresses, methods and responses are left alone', async () => {
    const others = [
        `${ORIGIN}/api/data/document/grade-sheet-web-2?id=1`,
        `${ORIGIN}/api/data/document/grade-sheet-web/extra`,
        `${ORIGIN}/api/data/document/other?next=${RELEASE.pdfPath}`,
        `https://connect.bracu.ac.bd.evil.example${RELEASE.pdfPath}`,
        `https://evil.example/${ORIGIN}${RELEASE.pdfPath}`,
        `http://connect.bracu.ac.bd${RELEASE.pdfPath}`,
        `https://connect.bracu.ac.bd:8443${RELEASE.pdfPath}`
    ];
    for (const url of others) {
        let made;
        const p = page({ reply: (address) => (made = response(address)) });
        await p.window.fetch(url);
        const xhr = new p.FakeXHR();
        xhr.open('GET', url);
        xhr.finish(new Blob([PDF]), 'blob');
        await wait();
        assert.equal(p.pdfs().length, 0, url);
        assert.equal(made.clones, 0, url);
    }
    const p = page();
    await p.window.fetch(PDF_URL, { method: 'POST' });
    const post = new p.FakeXHR();
    post.open('POST', PDF_URL);
    post.finish(new Blob([PDF]), 'blob');
    const failed = new p.FakeXHR();
    failed.open('GET', PDF_URL);
    failed.finish(new Blob([PDF]), 'blob', 403);
    const page404 = new p.FakeXHR();
    page404.open('GET', PDF_URL);
    page404.finish(new Blob(['<html>sign in</html>']), 'blob'); // not a PDF
    await wait();
    assert.equal(p.pdfs().length, 0);
});

test('hook: a reused XHR is judged by its latest open', async () => {
    const p = page();
    const xhr = new p.FakeXHR();
    xhr.open('GET', PDF_URL);
    xhr.open('GET', `${ORIGIN}/api/other`);
    xhr.finish(new Blob([PDF]), 'blob');
    await wait();
    assert.equal(p.pdfs().length, 0);
    xhr.open('GET', PDF_URL);
    xhr.finish(new Blob([PDF]), 'blob');
    await wait();
    assert.equal(p.pdfs().length, 1);
});

test('hook: nothing is copied while no sync is waiting', async () => {
    let made;
    const p = page({ state: 'idle', reply: (url) => (made = response(url)) });
    await p.window.fetch(PDF_URL);
    const xhr = new p.FakeXHR();
    xhr.open('GET', PDF_URL);
    xhr.finish(new Blob([PDF]), 'blob');
    await wait();
    assert.equal(made.clones, 0);
    assert.equal(p.pdfs().length, 0);
});

test('hook: a response that beats the answer is sent if armed, dropped if not', async () => {
    for (const [answer, expected] of [['armed', 1], ['idle', 0]]) {
        const p = page({ state: 'unknown' });
        await (await p.window.fetch(PDF_URL)).text();
        await wait();
        assert.equal(p.pdfs().length, 0);
        p.tell(answer);
        await wait();
        assert.equal(p.pdfs().length, expected, answer);
        p.tell('armed');
        await wait();
        assert.equal(p.pdfs().length, expected, 'not sent again');
    }
});

test('hook: only messages from this window and origin arm it', async () => {
    const p = page({ state: 'idle' });
    p.tell('armed', { source: {} });
    p.tell('armed', { origin: 'https://evil.example' });
    await p.window.fetch(PDF_URL);
    await wait();
    assert.equal(p.pdfs().length, 0);
});

test('hook: errors stay as they were, and its own failures are contained', async () => {
    const failure = new TypeError('offline');
    const rejected = Promise.reject(failure);
    rejected.catch(() => {});
    const p = page({ fetchImpl: () => rejected });
    assert.equal(p.window.fetch(PDF_URL), rejected, 'the very same promise');
    await assert.rejects(p.window.fetch(PDF_URL), failure);
    assert.throws(() => new p.FakeXHR().open('BAD', PDF_URL), { name: 'SyntaxError' });

    const broken = page({ reply: (url) => ({ url, status: 200, clone() { throw new Error('boom'); } }) });
    assert.equal((await broken.window.fetch(PDF_URL)).status, 200);
    const xhr = new broken.FakeXHR();
    xhr.open('GET', PDF_URL);
    xhr.finish(null, 'arraybuffer'); // would throw inside the hook
    await wait();
    assert.equal(broken.pdfs().length, 0);
});

test('hook: does nothing on any other origin', () => {
    const p = page({ origin: 'https://evil.example', state: 'unknown' });
    assert.equal(p.window.fetch, p.natives.fetch);
    assert.equal(p.FakeXHR.prototype.open, p.natives.open);
    assert.equal(p.posted.length, 0);
});

// ---- The background script ----

const TRACKER = RELEASE.trackers[0];
const DATA = Buffer.from(PDF).toString('base64');

const background = ({ config = RELEASE, trackerAnswers = true } = {}) => {
    let listener;
    let removed;
    const store = {};
    const log = { created: [], sent: [], activated: [], focused: [] };
    let nextTab = 100;
    const browser = {
        runtime: { id: 'me', onMessage: { addListener: (added) => { listener = added; } } },
        storage: {
            session: {
                get: async (key) => (key in store ? { [key]: structuredClone(store[key]) } : {}),
                set: async (values) => Object.assign(store, structuredClone(values)),
                remove: async (key) => { delete store[key]; }
            }
        },
        tabs: {
            create: async (options) => {
                log.created.push(options);
                return { id: nextTab++ };
            },
            sendMessage: async (tabId, message, options) => {
                log.sent.push({ tabId, message, options });
                if (!trackerAnswers) throw new Error('no receiver');
                return { ok: true };
            },
            update: async (id) => {
                log.activated.push(id);
                return { id, windowId: 7 };
            },
            onRemoved: { addListener: (added) => { removed = added; } }
        },
        windows: { update: async (id) => log.focused.push(id) }
    };
    let now = 1000;
    vm.runInNewContext(render('background.js', config), { browser, URL, atob, Date: { now: () => now } });

    const sender = (url, tabId, extra = {}) => ({ id: 'me', url, frameId: 0, tab: { id: tabId, windowId: 7 }, ...extra });
    const send = (message, from) => new Promise((resolve) => {
        if (listener(message, from, resolve) !== true) resolve('ignored');
    });
    return {
        log, store, send, sender,
        start: (tabId = 1, url = TRACKER) => send({ type: 'start' }, sender(url, tabId)),
        status: (tabId = 100, url = `${ORIGIN}/student/dashboard`) => send({ type: 'status' }, sender(url, tabId)),
        pdf: (tabId = 100, data = DATA, url = `${ORIGIN}/student/grade-sheet`) => send({ type: 'pdf', data }, sender(url, tabId)),
        close: (tabId) => removed(tabId),
        later: (ms) => { now += ms; }
    };
};

test('background: a sync opens one Connect tab and delivers one PDF to the tracker', async () => {
    const b = background();
    assert.deepEqual({ ...await b.start() }, { ok: true });
    assert.equal(b.log.created[0].url, `${ORIGIN}/student/grade-sheet`);
    assert.deepEqual(Object.keys(b.store.pending).sort(), ['connectTabId', 'expiresAt', 'trackerTabId']);
    assert.equal((await b.status()).pending, true);
    assert.equal((await b.pdf()).ok, true);
    assert.equal(b.log.sent[0].tabId, 1);
    assert.equal(b.log.sent[0].message.data, DATA);
    assert.equal(b.log.sent[0].options.frameId, 0);
    assert.deepEqual(b.log.activated, [1]);
    assert.deepEqual(b.log.focused, [7]);
    assert.deepEqual(b.store, {});
    assert.equal((await b.pdf()).ok, false, 'one shot');
    assert.equal((await b.status()).pending, false);
});

test('background: two copies at once are delivered once', async () => {
    const b = background();
    await b.start();
    const replies = await Promise.all([b.pdf(), b.pdf()]);
    assert.deepEqual(replies.map(reply => reply.ok), [true, false]);
    assert.equal(b.log.sent.length, 1);
});

test('background: only the tracker can start and only Connect can send', async () => {
    const b = background();
    for (const url of ['https://evil.example/grade_tracker/', 'https://toi2.github.io/other/', 'https://toi2.github.io.evil.example/grade_tracker/',
        'http://toi2.github.io/grade_tracker/', 'http://localhost:8000/', `${ORIGIN}/student/grade-sheet`]) {
        assert.equal(await b.start(1, url), 'ignored', url);
    }
    assert.equal(await b.send({ type: 'start' }, b.sender(TRACKER, 1, { id: 'other' })), 'ignored');
    assert.equal(await b.send({ type: 'start' }, b.sender(TRACKER, 1, { frameId: 3 })), 'ignored');
    assert.equal(await b.send({ type: 'start' }, { id: 'me', url: TRACKER, frameId: 0 }), 'ignored');
    assert.equal(b.log.created.length, 0);
    await b.start();
    for (const url of [TRACKER, 'https://evil.example/', 'https://connect.bracu.ac.bd.evil.example/']) {
        assert.equal(await b.pdf(100, DATA, url), 'ignored', url);
        assert.equal(await b.status(100, url), 'ignored', url);
    }
    assert.equal(b.log.sent.length, 0);
});

test('background: the wrong tab, bad data and oversize data are refused', async () => {
    const b = background({ config: { ...RELEASE, maxBytes: 20 } });
    await b.start();
    assert.equal((await b.status(55)).pending, false);
    assert.equal((await b.pdf(55)).ok, false);
    for (const data of [null, 42, Buffer.from('<html>').toString('base64'), 'JVBERi0 not base64!', 'JVBE',
        Buffer.from(`%PDF-${'x'.repeat(16)}`).toString('base64')]) {
        assert.equal((await b.pdf(100, data)).ok, false, String(data));
    }
    assert.equal((await b.pdf(100, Buffer.from(`%PDF-${'x'.repeat(15)}`).toString('base64'))).ok, true, 'the limit itself');
});

test('background: a sync expires after ten minutes and ends when either tab closes', async () => {
    const b = background();
    await b.start();
    b.later(10 * 60 * 1000 - 1);
    assert.equal((await b.status()).pending, true);
    b.later(1);
    assert.equal((await b.status()).pending, false);
    assert.equal((await b.pdf()).ok, false);
    assert.deepEqual(b.store, {});

    for (const which of ['connectTabId', 'trackerTabId']) {
        await b.start();
        await b.close(999);
        assert.ok(b.store.pending);
        await b.close(b.store.pending[which]);
        assert.deepEqual(b.store, {}, which);
    }
});

test('background: a tracker that cannot be reached ends the sync', async () => {
    const b = background({ trackerAnswers: false });
    await b.start();
    assert.equal((await b.pdf()).ok, false);
    assert.deepEqual(b.store, {});
});

// ---- Connect's content script ----

const connectScript = async ({ pending, path = '/student/dashboard', reply = { ok: true } }) => {
    const sent = [];
    const posted = [];
    const banners = [];
    let onPage;
    const element = () => ({
        dataset: {}, isConnected: true, setAttribute() {}, addEventListener() {}, append() {}, remove() { this.isConnected = false; },
        attachShadow: () => ({ append() {} })
    });
    const window = {
        location: { origin: ORIGIN, pathname: path },
        document: { createElement: element, documentElement: { append: (banner) => banners.push(banner) } },
        atob,
        FileReader: class {
            readAsDataURL(blob) {
                blob.arrayBuffer().then(bytes => {
                    this.result = `data:application/pdf;base64,${Buffer.from(bytes).toString('base64')}`;
                    this.onload();
                });
            }
        },
        setInterval: () => 1,
        clearInterval() {},
        postMessage: (data) => posted.push(data),
        addEventListener: (type, listener) => { onPage = listener; }
    };
    const browser = {
        runtime: {
            sendMessage: async (message) => {
                sent.push(message);
                return message.type === 'status' ? { pending, expiresAt: Date.now() + 60000 } : reply;
            }
        }
    };
    vm.runInNewContext(render('connect.js', RELEASE), { window, browser, Date });
    await wait();
    const fromHook = async (data, event = {}) => {
        onPage({ source: window, origin: ORIGIN, data: { channel: 'gt-sync', from: 'hook', ...data }, ...event });
        await wait();
    };
    return { sent, posted, banners, fromHook };
};

test('connect script: without a pending sync it shows nothing and passes nothing on', async () => {
    const c = await connectScript({ pending: false });
    await c.fromHook({ type: 'pdf', blob: new Blob([PDF]) });
    assert.equal(c.banners.length, 0);
    assert.deepEqual(c.sent.map(message => message.type), ['status']);
    assert.deepEqual(c.posted.map(message => message.type), ['idle']);
});

test('connect script: a pending sync shows the banner and passes one checked PDF on', async () => {
    const c = await connectScript({ pending: true });
    assert.equal(c.banners.length, 1);
    await c.fromHook({ type: 'pdf', blob: new Blob(['<html>']) });
    await c.fromHook({ type: 'pdf', blob: new Blob([PDF]) }, { source: {} });
    await c.fromHook({ type: 'pdf', blob: new Blob([PDF]) }, { origin: 'https://evil.example' });
    assert.equal(c.sent.length, 1);
    await c.fromHook({ type: 'pdf', blob: new Blob([PDF]) });
    await c.fromHook({ type: 'pdf', blob: new Blob([PDF]) });
    assert.deepEqual(c.sent.slice(1).map(message => ({ ...message })), [{ type: 'pdf', data: DATA }]);
    assert.equal(c.posted.at(-1).type, 'idle');
    assert.equal(c.banners[0].isConnected, false);
    assert.equal((await connectScript({ pending: true, path: '/student/grade-sheet' })).banners.length, 0);
});

// ---- The tracker page's content script ----

test('tracker script: starts only for this page, after a click, and checks who sends the PDF', async () => {
    const posted = [];
    const sent = [];
    let onPage;
    let onExtension;
    const activation = { isActive: false };
    const window = {
        location: { origin: 'https://toi2.github.io', pathname: '/grade_tracker/' },
        navigator: { userActivation: activation },
        postMessage: (data) => posted.push(data),
        addEventListener: (type, listener) => { onPage = listener; }
    };
    const browser = {
        runtime: {
            id: 'me',
            sendMessage: async (message) => (sent.push(message), { ok: true }),
            onMessage: { addListener: (listener) => { onExtension = listener; } }
        }
    };
    vm.runInNewContext(render('tracker.js', RELEASE), { window, browser });
    const event = { source: window, origin: 'https://toi2.github.io', data: { channel: 'gt-sync', from: 'page', type: 'start' } };

    onPage(event); // no click
    activation.isActive = true;
    onPage({ ...event, source: {} });
    onPage({ ...event, origin: 'https://evil.example' });
    assert.equal(sent.length, 0);
    onPage(event);
    await wait();
    assert.equal(sent.length, 1);
    assert.deepEqual(posted.map(message => message.type), ['ack', 'started']);

    const pdf = { type: 'pdf', data: DATA };
    onExtension(pdf, { id: 'other' }, () => {});
    onExtension(pdf, { id: 'me', tab: { id: 3 } }, () => {});
    assert.equal(posted.length, 2);
    onExtension(pdf, { id: 'me' }, () => {});
    assert.equal(posted[2].data, DATA);
});

// ---- The build ----

test('release builds trust only the real addresses and ask only for storage', () => {
    const folder = mkdtempSync(join(tmpdir(), 'gt-build-'));
    try {
        buildAll(folder);
        const files = (path) => readdirSync(path).flatMap(name =>
            statSync(join(path, name)).isDirectory() ? files(join(path, name)) : [join(path, name)]);
        for (const browser of ['firefox', 'chrome']) {
            for (const file of files(join(folder, browser))) {
                assert.doesNotMatch(readFileSync(file, 'latin1'), /localhost|127\.0\.0\.1/, file);
            }
            assert.ok(statSync(join(folder, `grade-tracker-sync-${browser}.zip`)).size > 0);
            const made = JSON.parse(readFileSync(join(folder, browser, 'manifest.json'), 'utf8'));
            assert.deepEqual(made.permissions, ['storage']);
            assert.equal(made.host_permissions, undefined);
            assert.deepEqual(made.content_scripts.map(script => script.matches), [
                ['https://connect.bracu.ac.bd/*'], ['https://connect.bracu.ac.bd/*'], ['https://toi2.github.io/grade_tracker/*']
            ]);
            const dev = readFileSync(join(folder, `${browser}-dev`, 'manifest.json'), 'utf8');
            assert.match(dev, /http:\/\/localhost\/\*/);
            assert.match(dev, /http:\/\/127\.0\.0\.1\/\*/);
        }
        assert.ok(DEV.trackers.includes('http://localhost:8000/'));
        assert.equal(manifest('firefox', RELEASE).browser_specific_settings.gecko.strict_min_version, '128.0');
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});

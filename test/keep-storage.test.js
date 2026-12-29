// Asking the browser to keep the saved grades. The browser's answer is faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import { initKeepStorage, STORAGE_ASKED_KEY } from '../js/keep-storage.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 10));
const DAY = 86400000;
const NOW = new Date(2031, 2, 1, 12).getTime();

const fakeManager = ({ persisted = false, fail = false } = {}) => {
    const calls = [];
    return {
        calls,
        persisted: async () => { calls.push('persisted'); if (fail) throw new Error('no'); return persisted; },
        persist: async () => { calls.push('persist'); if (fail) throw new Error('no'); return true; }
    };
};

// One page load
const load = (manager, { saved = {}, blocked = false, courses = true, time = NOW } = {}) => {
    const storage = {
        getItem: k => { if (blocked) throw new Error('blocked'); return saved[k] ?? null; },
        setItem: (k, v) => { if (blocked) throw new Error('blocked'); saved[k] = v; }
    };
    const change = initKeepStorage({
        window: { navigator: { storage: manager } }, storage,
        now: () => new Date(time), hasCourses: () => courses
    });
    return { change, saved };
};

test('asks once per page load and records when', async () => {
    const manager = fakeManager();
    const { change, saved } = load(manager);
    assert.equal(change(), undefined, 'nothing to wait for');
    change();
    await wait();
    change();
    await wait();
    assert.deepEqual(manager.calls, ['persisted', 'persist']);
    assert.equal(saved[STORAGE_ASKED_KEY], String(NOW));
});

test('asks again only after 30 days; a time in the future does not count', async () => {
    for (const [asked, again] of [[NOW - 29 * DAY, false], [NOW - 30 * DAY, true], [NOW + DAY, true], ['rubbish', true]]) {
        const manager = fakeManager();
        const { change, saved } = load(manager, { saved: { [STORAGE_ASKED_KEY]: String(asked) } });
        change();
        await wait();
        assert.equal(manager.calls.includes('persist'), again, String(asked));
        assert.equal(saved[STORAGE_ASKED_KEY], String(again ? NOW : asked));
    }
});

test('already kept: nothing is asked or recorded', async () => {
    const manager = fakeManager({ persisted: true });
    const { change, saved } = load(manager);
    change();
    await wait();
    assert.deepEqual(manager.calls, ['persisted']);
    assert.deepEqual(saved, {});
});

test('no courses: nothing is asked', async () => {
    const manager = fakeManager();
    load(manager, { courses: false }).change();
    await wait();
    assert.deepEqual(manager.calls, []);
});

test('a missing API, a refusal and blocked storage are all silent', async () => {
    const unhandled = [];
    const listen = reason => unhandled.push(reason);
    process.on('unhandledRejection', listen);
    for (const manager of [undefined, {}, fakeManager({ fail: true })]) load(manager).change();
    const rejects = { persisted: async () => false, persist: async () => { throw new Error('no'); } };
    load(rejects).change();
    const manager = fakeManager();
    load(manager, { blocked: true }).change();
    await wait();
    process.off('unhandledRejection', listen);
    assert.deepEqual(manager.calls, ['persisted', 'persist']);
    assert.deepEqual(unhandled, []);
});

test('in the app: not on page load, only after a change, and the save does not wait', async () => {
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: new VirtualConsole() }).window;
    const calls = [];
    // An answer that never comes, as while Firefox is still asking
    Object.defineProperty(w.navigator, 'storage', { configurable: true, value: {
        persisted: async () => false,
        persist: () => { calls.push('persist'); return new Promise(() => {}); }
    } });
    const course = { name: 'XYZ101', credits: '3', components: [], manualCGPA: '3', bonusMarks: '0', mode: 'quick' };
    w.localStorage.setItem('gradeTrackerState',
        JSON.stringify({ version: 2, semesters: [{ name: 'Fall 2031', courses: [course] }] }));
    initApp({ window: w, storage: w.localStorage, Chart: undefined });
    await wait();
    assert.deepEqual(calls, []);
    assert.equal(w.localStorage.getItem(STORAGE_ASKED_KEY), null);

    const name = w.document.querySelector('.course-name');
    name.value = 'XYZ102';
    name.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.match(w.localStorage.getItem('gradeTrackerState'), /XYZ102/);
    await wait();
    assert.deepEqual(calls, ['persist']);
    assert.ok(!w.document.querySelector('.notification.show'));
});

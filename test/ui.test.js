// Behaviour tests. jsdom does not run ES modules from HTML, so the app is started by
// calling initApp with a jsdom window that holds index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
console.error = () => {}; // expected load and import errors

async function boot(state, { chart = true, ok = true, failSave = false, charts = [] } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    w.confirm = () => ok;
    if (state) w.localStorage.setItem('gradeTrackerState', typeof state === 'string' ? state : JSON.stringify(state));
    const Chart = class {
        constructor() { this.data = { datasets: [{}] }; this.destroyed = false; charts.push(this); }
        update() {}
        destroy() { this.destroyed = true; }
    };
    const storage = failSave
        ? { getItem: k => w.localStorage.getItem(k), setItem() { throw new Error('full'); } }
        : w.localStorage;
    initApp({ window: w, storage, Chart: chart ? Chart : undefined });

    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const raw = () => w.localStorage.getItem('gradeTrackerState');
    return {
        w, q, qa, errs, raw,
        // Stored semesters: untouched version 1 data is a bare array, anything saved must be version 2
        saved: () => {
            const data = JSON.parse(raw());
            if (Array.isArray(data)) return data;
            assert.equal(data.version, 2);
            return data.semesters;
        },
        overall: () => q('#overall-cgpa').textContent,
        set: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); },
        search: t => { q('#search-input').value = t; q('#search-btn').click(); },
        imp: async t => {
            const i = q('#import-file');
            Object.defineProperty(i, 'files', { value: [new w.File([t], 'x.json')], configurable: true });
            Object.defineProperty(i, 'value', { value: '', writable: true, configurable: true });
            i.dispatchEvent(new w.Event('change'));
            await wait(80);
        },
        drag: (from, to, y = 5) => {
            const ev = (el, ty) => {
                const e = new w.Event(ty, { bubbles: true, cancelable: true });
                e.dataTransfer = { setData() {} };
                e.clientY = y;
                el.dispatchEvent(e);
            };
            ev(from, 'dragstart'); ev(to, 'dragover'); ev(to, 'drop'); ev(from, 'dragend');
        }
    };
}
const C = (name, o = {}) => ({ name, credits: '3', components: [{ name: 'Final', score: '95', outOf: '100', weight: '100' }], manualCGPA: '', bonusMarks: '0', ...o });
const S = (name, ...courses) => ({ name, courses });
const N = s => s.map(x => [x.name, x.courses.map(c => c.name)]);
const texts = (a, s) => a.qa(s).map(x => x.textContent);

// ---- Ported from the Phase 1 tests ----

test('old data loads unchanged, in order, without chart library', async () => {
    const st = [S('Spring 2025', C('B')), S('Fall 2025', C('A1'), C('A2'))];
    const a = await boot(st, { chart: false });
    assert.deepEqual(a.errs, []);
    assert.deepEqual(N(a.saved()), N(st));
    assert.equal(a.raw(), JSON.stringify(st));
    assert.equal(a.qa('.course-card').length, 3);
    assert.equal(a.overall(), '4.00');
    a.set(a.q('.course-name'), 'BB');
    assert.deepEqual(N(a.saved()), [['Spring 2025', ['BB']], ['Fall 2025', ['A1', 'A2']]]);
    assert.equal(JSON.parse(a.raw()).version, 2);
    assert.equal(a.w.localStorage.getItem('gradeTrackerState_backup_v1'), JSON.stringify(st));
});

test('corrupt storage is kept aside', async () => {
    const a = await boot('[{"name":"X"}]');
    assert.equal(a.w.localStorage.getItem('gradeTrackerState_unreadable'), '[{"name":"X"}]');
    assert.ok(a.q('.empty-state'));
    assert.ok(a.q('.notification.error.show'));
});

test('bad imports change nothing', async () => {
    for (const bad of ['[{"name":"X"}]', '{}', 'oops', '[null]', '[{"name":"a","courses":[{"components":[3]}]}]', '{"version":3,"semesters":[]}']) {
        const a = await boot([S('F', C('A'))]);
        const before = a.raw();
        await a.imp(bad);
        assert.deepEqual(N(a.saved()), [['F', ['A']]]);
        assert.equal(a.raw(), before);
        assert.ok(a.q('.notification.error.show'));
    }
});

test('import, cancel, undo', async () => {
    const f = JSON.stringify([S('New', C('Z'))]);
    let a = await boot([S('F', C('A'))], { ok: false });
    await a.imp(f);
    assert.deepEqual(N(a.saved()), [['F', ['A']]]);
    a = await boot([S('F', C('A'))]);
    await a.imp(f);
    assert.deepEqual(N(a.saved()), [['New', ['Z']]]);
    a.q('.notification-undo').click();
    assert.deepEqual(N(a.saved()), [['F', ['A']]]);
    assert.equal(a.q('.course-name').value, 'A');
    assert.deepEqual(a.errs, []);
});

test('delete and undo at every level', async () => {
    const st = [S('F', C('A'), C('B', { manualCGPA: '2' })), S('G', C('D'))];
    const a = await boot(st);
    a.set(a.q('.course-credits'), '3');
    const before = a.saved(), o = a.overall();
    for (const s of ['.delete-semester-btn', '.delete-course-btn', '.delete-component-btn']) {
        a.q(s).click();
        assert.notDeepEqual(a.saved(), before);
        a.q('.notification-undo').click();
        assert.deepEqual(a.saved(), before);
        assert.equal(a.overall(), o);
    }
    const b = await boot([S('F', C('A'))]);
    b.q('.delete-semester-btn').click();
    assert.ok(b.q('.empty-state'));
    b.q('.notification-undo').click();
    assert.ok(!b.q('.empty-state'));
    assert.equal(b.overall(), '4.00');
});

test('blank course ignored; zero marks still counts', async () => {
    const a = await boot([S('F', C('A'))]);
    a.q('.add-course-btn').click();
    assert.equal(a.overall(), '4.00');
    a.set(a.qa('.component-outof')[1], '10');
    a.set(a.qa('.component-weight')[1], '10');
    assert.equal(a.overall(), '4.00');
    a.set(a.qa('.component-score')[1], '0');
    assert.equal(a.overall(), '2.00');
});

test('exact quick CGPA and overall not from rounded semesters', async () => {
    let a = await boot([S('F', C('A', { manualCGPA: '3.75' }))]);
    assert.equal(a.overall(), '3.75');
    const st = [S('F', C('a', { manualCGPA: '3.3', credits: '1' }), C('b', { manualCGPA: '3.7', credits: '2' })),
        S('G', C('c', { manualCGPA: '3.3', credits: '1' }), C('d', { manualCGPA: '3.7', credits: '2' })),
        S('H', C('e', { manualCGPA: '3.31', credits: '1' }))];
    a = await boot(st);
    assert.equal(a.overall(), ((3.3 * 2 + 3.7 * 4 + 3.31) / 7).toFixed(2));
});

test('mode survives reload, CGPA kept', async () => {
    const a = await boot([S('F', C('A', { manualCGPA: '3.0' }))]);
    const t = a.q('.mode-toggle-input');
    assert.ok(t.checked);
    t.checked = false;
    t.dispatchEvent(new a.w.Event('change', { bubbles: true }));
    const b = await boot(a.raw());
    assert.equal(b.q('.mode-toggle-input').checked, false);
    assert.equal(b.overall(), '4.00');
    assert.equal(b.saved()[0].courses[0].manualCGPA, '3.0');
});

test('quotes and html in names are plain text', async () => {
    const n = '"C" <b>&amp; \'x\' "><img src=x onerror=1>';
    const a = await boot([S(n, C(n, { components: [{ name: n, score: '1', outOf: '2', weight: '3' }] }))]);
    assert.equal(a.q('.course-name').value, n);
    assert.equal(a.q('.semester-name').value, n);
    assert.equal(a.q('.component-name').value, n);
    assert.ok(!a.q('img'));
    a.set(a.q('.course-credits'), '3');
    assert.equal(a.saved()[0].courses[0].name, n);
    a.search('img');
    a.q('.delete-course-btn').click();
    assert.ok(!a.q('img'));
});

test('search', async () => {
    const a = await boot([S('Fall 2025', C('C++'), C('Math')), S('Spring 2025', C('Bio'))]);
    const vis = () => a.qa('.course-card')
        .filter(c => !c.classList.contains('hidden') && !c.closest('[id^="semester-"]').classList.contains('hidden'))
        .map(c => c.querySelector('.course-name').value);
    a.search('C++');
    assert.deepEqual(a.errs, []);
    assert.deepEqual(vis(), ['C++']);
    assert.equal(a.q('#results-count').textContent, '1');
    a.search('fall');
    assert.deepEqual(vis(), ['C++', 'Math']);
    a.search('math');
    a.set(a.qa('.course-name')[1], 'Math 101');
    a.q('#clear-search').click();
    assert.equal(a.qa('.course-name')[1].value, 'Math 101');
    assert.equal(vis().length, 3);
});

test('search filters', async () => {
    const a = await boot([S('Fall', C('Fallacies')), S('Spring', C('Bio'))]);
    a.search('fall');
    assert.equal(a.q('#results-count').textContent, '2');
    a.q('[data-filter="semester"]').click();
    assert.equal(a.q('#results-count').textContent, '1');
    a.q('[data-filter="course"]').click();
    assert.equal(a.q('#results-count').textContent, '1');
});

test('dragging', async () => {
    const a = await boot([S('Fall 2025', C('A')), S('Spring 2025', C('B', { manualCGPA: '2' }))]);
    a.q('#toggle-lock-btn').click();
    a.drag(a.qa('.course-card')[0], a.qa('.courses-container')[1]);
    const m = a.saved();
    assert.deepEqual(m.map(x => [x.name, x.courses.length]), [['Fall 2025', 0], ['Spring 2025', 2]]);
    assert.deepEqual(texts(a, '.semester-cgpa'), ['\u2013', '3.00']);
    // y above the target's middle drops before it
    a.drag(a.qa('[id^="semester-"]')[1], a.qa('[id^="semester-"]')[0], -5);
    assert.deepEqual(a.saved().map(x => x.name), ['Spring 2025', 'Fall 2025']);
    const b = await boot(a.raw());
    const ord = N(b.saved()).map(x => x[0]);
    assert.equal(ord.length, 2);
    b.q('#sort-btn').click();
    assert.deepEqual(b.saved().map(x => x.name), ['Fall 2025', 'Spring 2025']);
    b.q('#toggle-lock-btn').click();
    b.q('.add-course-btn').click();
    assert.ok(b.qa('.course-card').every(c => c.draggable));
});

test('dragging a course within a semester, and locked dragging does nothing', async () => {
    const a = await boot([S('F', C('A'), C('B'))]);
    a.drag(a.qa('.course-card')[1], a.q('.courses-container'), -5);
    assert.deepEqual(N(a.saved()), [['F', ['A', 'B']]]);
    a.q('#toggle-lock-btn').click();
    a.drag(a.qa('.course-card')[1], a.q('.courses-container'), -5);
    assert.deepEqual(N(a.saved()), [['F', ['B', 'A']]]);
    assert.deepEqual(a.qa('.course-name').map(x => x.value), ['B', 'A']);
});

test('sort on empty tracker, first semester, no reorder while typing', async () => {
    const a = await boot();
    a.q('#sort-btn').click();
    assert.deepEqual(a.errs, []);
    assert.ok(a.q('.empty-state'));
    assert.equal(a.overall(), '\u2013');
    a.q('#add-semester-btn').click();
    a.q('#add-semester-btn').click();
    a.set(a.qa('.semester-name')[1], 'Fall 2026');
    assert.deepEqual(a.saved().map(x => x.name), ['New Semester', 'Fall 2026']);
});

// ---- New in this version ----

test('focus and caret survive typing', async () => {
    const a = await boot([S('F', C('A'))]);
    for (const selector of ['.semester-name', '.course-name', '.component-name', '.course-credits', '.bonus-marks-input', '.component-score']) {
        const input = a.q(selector);
        input.focus();
        for (const value of ['1', '12']) {
            a.set(input, value);
            assert.equal(a.q(selector), input, selector);
            assert.equal(a.w.document.activeElement, input, selector);
        }
    }
    const name = a.q('.course-name');
    name.focus();
    name.value = 'Algebra';
    name.setSelectionRange(2, 2);
    name.dispatchEvent(new a.w.Event('input', { bubbles: true }));
    assert.equal(a.w.document.activeElement, name);
    assert.equal(name.selectionStart, 2);
});

test('undo keeps other edits made since the delete', async () => {
    const a = await boot([S('F', C('A'), C('B')), S('G', C('D'))]);
    a.q('.delete-course-btn').click();
    a.set(a.q('.course-name'), 'B edited');
    a.set(a.qa('.semester-name')[1], 'G edited');
    a.q('.notification-undo').click();
    assert.deepEqual(N(a.saved()), [['F', ['A', 'B edited']], ['G edited', ['D']]]);
});

test('component outOf: filled when migrating version 1, left blank in version 2', async () => {
    const blank = C('A', { components: [{ name: 'Quiz', score: '45', outOf: '', weight: '50' }] });
    const old = await boot([S('F', blank)]);
    assert.equal(old.q('.component-outof').value, '50');
    assert.equal(old.q('.grade-display').textContent, '90.00%');
    const fresh = await boot({ version: 2, semesters: [S('F', blank)] });
    assert.equal(fresh.q('.component-outof').value, '');
    assert.equal(fresh.q('.grade-display').textContent, 'No marks yet');
    assert.equal(fresh.overall(), '\u2013');
});

test('newer version: message shown and storage never overwritten', async () => {
    const newer = '{"version":3,"semesters":[]}';
    const a = await boot(newer);
    assert.match(a.q('.notification.error.show').textContent, /newer version/);
    a.q('#add-semester-btn').click();
    a.set(a.q('.semester-name'), 'x');
    a.q('#sort-btn').click();
    a.q('.delete-semester-btn').click();
    assert.match(a.q('#notification').textContent, /newer version/);
    a.q('.notification-undo').click();
    assert.equal(a.raw(), newer);
});

test('full storage: the app keeps working, shows an error and keeps Undo', async () => {
    const st = JSON.stringify([S('F', C('A'))]);
    const a = await boot(st, { failSave: true });
    a.set(a.q('.course-name'), 'B');
    assert.match(a.q('.notification.error.show').textContent, /Could not save/);
    a.q('.delete-course-btn').click();
    assert.match(a.q('#notification').textContent, /Deleted B\. Could not save/);
    a.set(a.q('.semester-name'), 'G');
    a.set(a.q('.semester-name'), 'G. 2');
    assert.equal(a.q('#notification').textContent.match(/Could not save/g).length, 1);
    assert.match(a.q('#notification').textContent, /^Deleted B\. Could not save/);
    a.q('.notification-undo').click();
    assert.equal(a.q('.course-name').value, 'B');
    assert.equal(a.raw(), st);
    assert.deepEqual(a.errs, []);
});

test('export downloads the version 2 format', async () => {
    const a = await boot([S('F', C('A'))]);
    let href;
    a.w.HTMLAnchorElement.prototype.click = function () { href = this.getAttribute('href'); };
    a.q('#export-btn').click();
    const data = JSON.parse(decodeURIComponent(href.split(',')[1]));
    assert.equal(data.version, 2);
    assert.deepEqual(N(data.semesters), [['F', ['A']]]);
    const b = await boot();
    await b.imp(JSON.stringify(data));
    assert.deepEqual(b.saved(), data.semesters);
});

test('charts get categories and are released when an import replaces them', async () => {
    const charts = [];
    const a = await boot([S('F', C('A'))], { charts });
    assert.deepEqual(charts[0].data.labels, ['Exams']);
    assert.deepEqual(charts[0].data.datasets[0].data, [100]);
    await a.imp(JSON.stringify([S('New', C('Z'))]));
    assert.equal(charts[0].destroyed, true);
    a.q('.notification-undo').click();
    assert.equal(charts.at(-1).destroyed, false);
    assert.equal(a.overall(), '4.00');
});

test('every class the scripts use is in the built CSS', () => {
    const css = readFileSync(new URL('../css/tailwind.min.css', import.meta.url), 'utf8');
    for (const name of ['.hidden', '.bg-indigo-600', '.bg-gray-600', '.grid-cols-12', '.col-span-5']) {
        assert.ok(css.includes(name), name);
    }
});

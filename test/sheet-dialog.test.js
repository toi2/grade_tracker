// Importing a grade sheet through the page. The PDF reader is replaced with invented
// text items; test/pdf.test.js covers the real one. All courses and grades are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import { GradeSheetError } from '../js/gradesheet.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 10));
console.error = () => {}; // expected import errors

// lines: [x, text...] rows of a sheet
const items = (lines) => ['GRADE SHEET', ...lines].map((str, index) => {
    const indented = str.startsWith('  ');
    return { str: str.trim(), x: indented ? 105 : 50, y: 100 + index * 14, width: str.length * 4, height: 8, page: 1 };
});

const SHEET = [
    'SEMESTER: SPRING 2031',
    'XYZ101 INTRODUCTION TO EXAMPLES 3.00 C 2.00',
    'XYZ102 SAMPLE STUDIES II 3.00 A 4.00',
    'SEMESTER: SUMMER 2031',
    'XYZ101 INTRODUCTION TO EXAMPLES 3.00 A 4.00',
    'XYZ201 WITHDRAWN MATTERS 0.00 W',
    'SEMESTER: FALL 2031',
    'XYZ301 <IMG SRC=X ONERROR=ALERT(1)> 3.00 B 3.00',
    'CUMULATIVE Credits Attempted 9.00 Credits Earned 9.00 CGPA 3.67'
];

async function boot(semesters = [], { lines = SHEET, readPdf } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => errs.push(e.message));
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    // jsdom has no modal dialogs
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
    };
    if (semesters.length) w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 2, semesters }));
    initApp({ window: w, storage: w.localStorage, Chart: undefined, readPdf: readPdf ?? (async () => items(lines)) });

    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const raw = () => w.localStorage.getItem('gradeTrackerState');
    const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
    return {
        w, q, qa, errs, raw,
        saved: () => JSON.parse(raw()).semesters,
        set: (el, value) => { el.value = value; fire(el, 'input'); },
        tick: (el) => { el.checked = !el.checked; fire(el, 'input'); fire(el, 'change'); },
        choose: async () => {
            const input = q('#sheet-file');
            Object.defineProperty(input, 'files', { value: [new w.File(['%PDF'], 'sheet.pdf')], configurable: true });
            Object.defineProperty(input, 'value', { value: '', writable: true, configurable: true });
            fire(input, 'change');
            await wait();
        }
    };
}

const C = (name, manualCGPA = '2.00') =>
    ({ name, credits: '3', components: [{ name: '', score: '', outOf: '', weight: '' }], manualCGPA, bonusMarks: '0', mode: 'quick' });
const S = (name, ...courses) => ({ name, courses });
const N = semesters => semesters.map(s => [s.name, s.courses.map(c => c.name)]);

test('defaults, reasons and a matching CGPA check', async () => {
    const a = await boot();
    await a.choose();
    assert.ok(a.q('dialog.sheet-dialog').open);
    assert.match(a.q('.sheet-note').textContent, /never uploaded/);
    assert.deepEqual(a.qa('.sheet-semester-check').map(x => x.checked), [true, true, true]);
    assert.deepEqual(a.qa('.sheet-course-check').map(x => x.checked), [false, true, true, false, true]);
    assert.deepEqual(a.qa('.sheet-reason').map(x => x.textContent), ['retaken later', 'no grade points, not counted']);
    assert.equal(a.qa('.sheet-name')[0].value, 'XYZ101 - Introduction to Examples');
    assert.match(a.q('.sheet-check').textContent, /3\.67\. It matches/);
    assert.equal(a.raw(), null);
    assert.deepEqual(a.errs, []);
});

test('ticks and edits update the check; invalid values block adding', async () => {
    const a = await boot();
    await a.choose();
    const points = a.qa('.sheet-points')[1];
    a.tick(a.qa('.sheet-course-check')[0]);
    assert.match(a.q('.sheet-check').textContent, /does not match/);
    a.tick(a.qa('.sheet-course-check')[0]);
    for (const bad of ['4.5', '-1']) {
        a.set(points, bad);
        assert.equal(points.getAttribute('aria-invalid'), 'true', bad);
        assert.ok(a.q('.sheet-add').disabled);
    }
    // An unticked course cannot block anything
    a.tick(a.qa('.sheet-course-check')[1]);
    assert.ok(!a.q('.sheet-add').disabled);
    a.tick(a.qa('.sheet-course-check')[1]);
    a.set(points, '1');
    a.set(a.qa('.sheet-credits')[1], '');
    assert.ok(a.q('.sheet-add').disabled);
    a.set(a.qa('.sheet-credits')[1], '1');
    a.set(a.qa('.sheet-name')[1], 'My own name');
    a.q('.sheet-add').click();
    const course = a.saved()[1].courses[0];
    assert.equal(a.saved().find(s => s.name === 'Spring 2031').courses[0].name, 'My own name');
    assert.equal(course.mode, 'quick');
});

test('cancel changes nothing', async () => {
    const a = await boot([S('Spring 2032', C('Keep'))]);
    const before = a.raw();
    await a.choose();
    a.q('.sheet-cancel').click();
    assert.ok(!a.q('dialog'));
    assert.equal(a.raw(), before);
    assert.equal(a.qa('.course-card').length, 1);
});

test('adds newest first after existing semesters, as quick courses, and undo restores everything', async () => {
    const a = await boot([S('Spring 2032', C('Current'))]);
    const before = a.raw();
    await a.choose();
    a.q('.sheet-add').click();
    assert.ok(!a.q('dialog'));
    assert.deepEqual(N(a.saved()), [
        ['Spring 2032', ['Current']],
        ['Fall 2031', ['XYZ301 - <Img Src=X Onerror=Alert(1)>']],
        ['Summer 2031', ['XYZ101 - Introduction to Examples']],
        ['Spring 2031', ['XYZ102 - Sample Studies II']]
    ]);
    assert.deepEqual(a.saved()[2].courses[0], C('XYZ101 - Introduction to Examples', '4.00'));
    assert.equal(a.q('#overall-cgpa').textContent, '3.25');
    assert.match(a.q('#notification').textContent, /Grade sheet imported/);
    a.q('.notification-undo').click();
    assert.equal(a.raw(), before);
    assert.equal(a.qa('.course-card').length, 1);
});

test('a semester already in the tracker is replaced only when ticked, in its own place', async () => {
    const existing = [S('Spring 2032', C('Current')), S('Summer 31', C('Mine')), S('Extra', C('Other'))];
    let a = await boot(existing);
    await a.choose();
    assert.deepEqual(a.qa('.sheet-semester-check').map(x => x.checked), [true, false, true]);
    assert.match(a.qa('.sheet-semester')[1].textContent, /already in your tracker/);
    a.q('.sheet-add').click();
    assert.deepEqual(N(a.saved()).slice(0, 3), N(existing));

    a = await boot(existing);
    await a.choose();
    a.tick(a.qa('.sheet-semester-check')[1]);
    a.q('.sheet-add').click();
    assert.deepEqual(a.saved().map(s => s.name), ['Spring 2032', 'Summer 2031', 'Extra', 'Fall 2031', 'Spring 2031']);
    assert.deepEqual(a.saved()[1].courses.map(c => c.name), ['XYZ101 - Introduction to Examples']);
    a.q('.notification-undo').click();
    assert.deepEqual(a.saved(), existing);
});

test('a ticked semester with no ticked courses does not empty the existing one', async () => {
    const a = await boot([S('Summer 2031', C('Mine'))]);
    await a.choose();
    a.tick(a.qa('.sheet-semester-check')[1]);
    a.tick(a.qa('.sheet-course-check')[2]);
    a.q('.sheet-add').click();
    assert.deepEqual(N(a.saved())[0], ['Summer 2031', ['Mine']]);
});

test('HTML in a title is inert', async () => {
    const a = await boot();
    await a.choose();
    assert.ok(!a.q('img'));
    a.q('.sheet-add').click();
    assert.ok(!a.q('img'));
});

test('warnings are shown', async () => {
    const a = await boot([], { lines: [...SHEET.slice(0, 3), 'gibberish line'] });
    await a.choose();
    assert.match(a.q('.sheet-warnings').textContent, /gibberish line/);
});

test('failures show a message and leave data alone', async () => {
    const failures = [
        [async () => [], /no readable text/],
        [async () => items(['just a letter']).slice(1), /does not look like/],
        [async () => { throw new GradeSheetError('too-large'); }, /larger than 10 MB/],
        [async () => { throw new Error('secret contents'); }, /could not be read/]
    ];
    for (const [readPdf, message] of failures) {
        const a = await boot([S('F', C('A'))], { readPdf });
        const before = a.raw();
        await a.choose();
        const shown = a.q('.notification.error.show').textContent;
        assert.match(shown, message);
        assert.match(shown, /not changed/);
        assert.ok(!shown.includes('secret'));
        assert.ok(!a.q('dialog'));
        assert.equal(a.raw(), before);
    }
});

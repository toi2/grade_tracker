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
    ({ name, credits: '3', components: [], manualCGPA, bonusMarks: '0', mode: 'quick' });
const S = (name, ...courses) => ({ name, courses });
const N = semesters => semesters.map(s => [s.name, s.courses.map(c => c.name)]);

const skips = a => a.qa('.sheet-skip');
const lines = a => a.qa('.sheet-course p.sheet-reason, .sheet-course p.sheet-info').filter(x => !x.hidden).map(x => x.textContent);
const summary = a => a.q('.sheet-summary').textContent;
const check = a => a.q('.sheet-check').textContent;
const counts = a => a.saved().map(s => s.courses.map(c => !c.retaken));
const code = (name, manualCGPA, more) => ({ ...C(name, manualCGPA), ...more });

test('preview: every course added by default, quiet lines and the CGPA of the sheet', async () => {
    const a = await boot();
    await a.choose();
    assert.ok(a.q('dialog.sheet-dialog').open);
    assert.match(a.q('.sheet-note').textContent, /never uploaded/);
    assert.equal(summary(a), 'All 5 courses will be added. 3 count towards your CGPA.');
    assert.equal(a.qa('dialog input').length, 0, 'no checkboxes or switches');
    assert.deepEqual(skips(a).map(x => x.textContent), Array(5).fill('Skip'));
    assert.equal(skips(a)[0].getAttribute('aria-label'), 'Skip XYZ101 - Introduction to Examples');
    assert.deepEqual(lines(a), ['Not counted: taken again later', 'Not counted: withdrawn']);
    assert.equal(a.qa('.sheet-name')[0].textContent, 'XYZ101 - Introduction to Examples');
    assert.equal(a.qa('.sheet-meta')[0].textContent, '3 cr \u00b7 Grade C');
    assert.equal(check(a), 'CGPA: 3.67. It matches your sheet.');
    assert.ok(a.q('.sheet-title').hasAttribute('autofocus'));
    assert.equal(a.raw(), null);
    assert.deepEqual(a.errs, []);
});

test('Skip and Add back: the row, both lines, and what is added', async () => {
    const a = await boot();
    await a.choose();
    const [, skip] = skips(a);
    const row = skip.closest('.sheet-course');
    skip.focus();
    skip.click();
    assert.equal(a.w.document.activeElement, skip);
    assert.ok(row.classList.contains('sheet-skipped'));
    assert.equal(skip.textContent, 'Add back');
    assert.equal(skip.getAttribute('aria-label'), 'Add back XYZ102 - Sample Studies II');
    assert.equal(row.querySelector('.sheet-info').textContent, 'Won\u2019t be added');
    assert.equal(summary(a), '4 of 5 courses will be added. 2 count towards your CGPA.');
    assert.equal(check(a), 'Without the skipped courses the CGPA is 3.50. Your sheet says 3.67.');
    assert.ok(!a.q('.sheet-check').classList.contains('weight-warning'));
    skip.click();
    assert.ok(!row.classList.contains('sheet-skipped'));
    assert.equal(summary(a), 'All 5 courses will be added. 3 count towards your CGPA.');
    assert.match(check(a), /3\.67\. It matches/);
    skip.click();
    a.q('.sheet-add').click();
    assert.deepEqual(N(a.saved()).at(-1), ['Spring 2031', ['XYZ101 - Introduction to Examples']]);
});

test('a skipped semester is not added and replaces nothing; nothing left disables Add', async () => {
    const existing = [S('Summer 2031', code('XYZ101 - Mine', '1.00'))];
    const a = await boot(existing);
    await a.choose();
    assert.ok(a.q('.sheet-replace').checked);
    skips(a).slice(2, 4).forEach(x => x.click());
    a.q('.sheet-add').click();
    assert.deepEqual(a.saved().map(s => s.name), ['Summer 2031', 'Fall 2031', 'Spring 2031']);
    assert.deepEqual(a.saved()[0], existing[0]);

    const b = await boot();
    await b.choose();
    skips(b).forEach(x => x.click());
    assert.equal(summary(b), 'No courses will be added.');
    assert.ok(b.q('.sheet-add').disabled);
});

test('NT, RP and an F printed with 0 credits: all imported and the CGPA matches', async () => {
    const a = await boot([], { lines: [
        'SEMESTER: SPRING 2031',
        'XYZ101 INTRODUCTION TO EXAMPLES 3.00 C (NT) 2.00',
        'XYZ102 SAMPLE STUDIES II 3.00 A 4.00',
        'SEMESTER: SUMMER 2031',
        'XYZ101 INTRODUCTION TO EXAMPLES 3.00 A (RP) 4.00',
        'XYZ201 FAILED MATTERS 0.00 F 0.00',
        'SEMESTER Credits Attempted 6.00 Credits Earned 3.00 GPA 2.00',
        'CUMULATIVE Credits Attempted 12.00 Credits Earned 6.00 CGPA 2.67'
    ] });
    await a.choose();
    assert.ok(!a.q('.sheet-warnings'));
    assert.deepEqual(lines(a), ['Not counted: taken again later', 'F counts as 3 credits']);
    assert.match(check(a), /2\.67\. It matches/);
    a.q('.sheet-add').click();
    assert.deepEqual(counts(a), [[true, true], [false, true]]);
    assert.equal(a.q('#overall-cgpa').textContent, '2.67');
});

test('an F whose credits cannot be told is counted and asks for them', async () => {
    const a = await boot([], { lines: ['SEMESTER: SPRING 2031', 'XYZ101 ONE 3.00 A 4.00', 'XYZ102 TWO 0.00 F 0.00'] });
    await a.choose();
    const credits = a.q('.sheet-credits');
    const request = a.q('.sheet-course p.sheet-reason');
    assert.equal(a.qa('.sheet-credits').length, 1);
    assert.ok(!request.hidden);
    for (const bad of ['', '-1']) {
        a.set(credits, bad);
        assert.equal(credits.getAttribute('aria-invalid'), 'true', bad);
        assert.ok(a.q('.sheet-add').disabled);
    }
    // A skipped course asks for nothing and blocks nothing
    skips(a)[1].click();
    assert.ok(request.hidden && !a.q('.sheet-add').disabled);
    skips(a)[1].click();
    a.set(credits, '3');
    assert.ok(request.hidden);
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '2.00');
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

test('adds every course, newest first, survives a reload, and undo restores everything', async () => {
    const a = await boot([S('Spring 2032', C('Current'))]);
    const before = a.raw();
    await a.choose();
    a.q('.sheet-add').click();
    assert.ok(!a.q('dialog'));
    assert.deepEqual(N(a.saved()), [
        ['Spring 2032', ['Current']],
        ['Fall 2031', ['XYZ301 - <Img Src=X Onerror=Alert(1)>']],
        ['Summer 2031', ['XYZ101 - Introduction to Examples', 'XYZ201 - Withdrawn Matters']],
        ['Spring 2031', ['XYZ101 - Introduction to Examples', 'XYZ102 - Sample Studies II']]
    ]);
    assert.deepEqual(counts(a), [[true], [true], [true, false], [false, true]]);
    assert.deepEqual(a.saved()[2].courses[0], C('XYZ101 - Introduction to Examples', '4.00'));
    assert.equal(a.q('#overall-cgpa').textContent, '3.25');
    assert.match(a.q('#notification').textContent, /Grade sheet imported/);

    const again = await boot(a.saved());
    assert.deepEqual(again.qa('.count-input').map(x => x.checked), [true, true, true, false, false, true]);
    assert.equal(again.q('#overall-cgpa').textContent, '3.25');
    assert.equal(again.qa('.sum-grade')[2].textContent, '4.0');
    assert.equal(again.qa('.sum-grade')[3].textContent, 'No grade');

    a.q('.notification-undo').click();
    assert.equal(a.raw(), before);
    assert.equal(a.qa('.course-card').length, 1);
});

test('a semester with typed marks or other courses is kept unless replacing is chosen', async () => {
    const existing = [S('Spring 2032', C('Current')), S('Summer 31', C('Mine'))];
    let a = await boot(existing);
    await a.choose();
    assert.equal(a.qa('.sheet-choice').length, 1);
    assert.ok(a.q('.sheet-keep').checked);
    assert.match(a.q('.sheet-have').textContent, /so it is kept/);
    assert.equal(summary(a), '3 of 5 courses will be added. 2 of them count towards your CGPA.');
    // No Skip on courses that are not imported
    assert.deepEqual(skips(a).map(x => x.hidden), [false, false, true, true, false]);
    assert.ok(a.qa('.sheet-course')[2].classList.contains('sheet-kept'));
    const differs = 'After adding, your CGPA will be 2.75. Your sheet says 3.67. '
        + 'The difference can come from what you already have in the tracker.';
    assert.equal(check(a), differs);
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '2.75');
    assert.deepEqual(N(a.saved()).slice(0, 2), N(existing));
    assert.equal(a.saved().length, 4);

    a = await boot(existing);
    await a.choose();
    a.tick(a.q('.sheet-replace'));
    assert.ok(skips(a).every(x => !x.hidden));
    // A choice made while replacing has no effect while kept, and comes back
    const choose = selector => {
        a.q(selector).click();
        a.q(selector).dispatchEvent(new a.w.Event('input', { bubbles: true }));
    };
    skips(a)[2].click();
    choose('.sheet-keep');
    assert.equal(check(a), differs);
    choose('.sheet-replace');
    assert.equal(skips(a)[2].textContent, 'Add back');
    skips(a)[2].click();
    a.q('.sheet-add').click();
    assert.deepEqual(a.saved().map(s => s.name), ['Spring 2032', 'Summer 2031', 'Fall 2031', 'Spring 2031']);
    assert.equal(a.saved()[1].courses.length, 2);
    a.q('.notification-undo').click();
    assert.deepEqual(a.saved(), existing);
});

test('importing again repairs an earlier import that counted everything', async () => {
    const wrong = [
        S('Fall 2031', code('XYZ301 - A', '3.00')),
        S('Summer 2031', code('XYZ101 - B', '4.00'), code('XYZ201 - C', '')),
        S('Spring 2031', code('XYZ101 - B', '2.00'), code('XYZ102 - D', '4.00'))
    ];
    const a = await boot(wrong);
    assert.equal(a.q('#overall-cgpa').textContent, '3.25');
    await a.choose();
    assert.deepEqual(a.qa('.sheet-replace').map(x => x.checked), [true, true, true]);
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '3.67');
    assert.deepEqual(N(a.saved()).map(([name]) => name), ['Fall 2031', 'Summer 2031', 'Spring 2031']);
    a.q('.notification-undo').click();
    assert.deepEqual(a.saved(), wrong);
});

test('nothing to add when every semester is kept', async () => {
    const a = await boot([S('Spring 2031', C('A')), S('Summer 2031', C('B')), S('Fall 2031', C('C'))]);
    await a.choose();
    assert.ok(a.q('.sheet-add').disabled);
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

const colours = a => ['weight-success', 'weight-warning'].map(name => a.q('.sheet-check').classList.contains(name));

test('a kept semester with another CGPA: neither green nor alarm, and the promise comes true', async () => {
    const a = await boot([S('Summer 2031', C('Mine', '1.00'))]);
    await a.choose();
    assert.equal(check(a), 'After adding, your CGPA will be 2.67. Your sheet says 3.67. '
        + 'The difference can come from what you already have in the tracker.');
    assert.deepEqual(colours(a), [false, false]);
    // It follows the choice: replacing gives the sheet's figure
    a.tick(a.q('.sheet-replace'));
    assert.equal(check(a), 'CGPA: 3.67. It matches your sheet.');
    assert.deepEqual(colours(a), [true, false]);
    a.tick(a.q('.sheet-replace'));
    a.q('.sheet-keep').click();
    a.q('.sheet-keep').dispatchEvent(new a.w.Event('input', { bubbles: true }));
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '2.67');
});

test('a kept semester that gives the same CGPA stays green', async () => {
    const a = await boot([S('Summer 2031', C('Mine', '4.00'))]);
    await a.choose();
    assert.ok(a.q('.sheet-keep').checked);
    assert.equal(check(a), 'CGPA: 3.67. It matches your sheet.');
    assert.deepEqual(colours(a), [true, false]);
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '3.67');
});

test('semesters that are not on the sheet: what the tracker will show is added, colour unchanged', async () => {
    const a = await boot([S('Spring 2032', C('Current'))]);
    await a.choose();
    assert.equal(check(a), 'CGPA: 3.67. It matches your sheet. With your other semesters, your tracker will show 3.25.');
    assert.deepEqual(colours(a), [true, false]);
    skips(a)[1].click();
    assert.equal(check(a), 'Without the skipped courses the CGPA is 3.50. Your sheet says 3.67. '
        + 'With your other semesters, your tracker will show 3.00.');
    assert.deepEqual(colours(a), [false, false]);
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '3.00');
});

test('a kept semester when the sheet CGPA cannot be read, or nothing has a CGPA', async () => {
    const a = await boot([S('Summer 2031', C('Mine', '1.00'))], { lines: SHEET.slice(0, -1) });
    await a.choose();
    assert.equal(check(a), 'After adding, your CGPA will be 2.67.');
    assert.deepEqual(colours(a), [false, false]);

    const b = await boot([S('Spring 2031', C('Mine', ''))], { lines: SHEET.slice(0, 3) });
    await b.choose();
    assert.equal(check(b), 'After adding, your tracker will have no CGPA yet.');
    assert.ok(b.q('.sheet-add').disabled);
});

test('nothing to add: the CGPA is said to stay', async () => {
    const a = await boot([S('Spring 2031', C('A')), S('Summer 2031', C('B')), S('Fall 2031', C('C'))]);
    await a.choose();
    assert.match(check(a), /^Your CGPA will stay 2\.00\. Your sheet says 3\.67\./);
});

test('working out the CGPA beforehand changes nothing', async () => {
    const existing = [S('Spring 2032', C('Current')), S('Summer 2031', C('Mine'))];
    const ids = a => a.qa('[id^="semester-"], [id^="course-body-"]').map(x => x.id);
    const quiet = await boot(existing);
    await quiet.choose();
    quiet.q('.sheet-add').click();

    const a = await boot(existing);
    const raw = a.raw();
    const page = a.q('#semesters-container').innerHTML;
    await a.choose();
    for (let i = 0; i < 3; i++) {
        skips(a)[0].click();
        skips(a)[0].click();
    }
    assert.equal(a.raw(), raw);
    assert.equal(a.q('#semesters-container').innerHTML, page);
    assert.equal(a.q('#overall-cgpa').textContent, '2.00');
    a.q('.sheet-add').click();
    // Previews use up no ids
    assert.deepEqual(ids(a), ids(quiet));
});

test('a kept semester does not hide the warning about a sheet that does not add up', async () => {
    const wrong = [...SHEET.slice(0, -1), SHEET.at(-1).replace('3.67', '3.90')];
    const a = await boot([S('Summer 2031', C('Mine', '1.00'))], { lines: wrong });
    await a.choose();
    assert.equal(check(a), 'CGPA: 3.67. Your sheet says 3.90, so check the courses. Your tracker will show 2.67.');
    assert.deepEqual(colours(a), [false, true]);
    a.q('.sheet-add').click();
    assert.equal(a.q('#overall-cgpa').textContent, '2.67');
});

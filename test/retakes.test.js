// Retaken courses: the maths, the hint, the saved data and the cards. All courses are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { averageCGPA, cgpaTotals, courseCode, courseResult, GRADE_SCALE, retakeHints } from '../js/grades.js';
import { planNeed, trendPoints } from '../js/planner.js';
import { createStore, exportText, MESSAGES, parseData, STORAGE_KEY, UNREADABLE_KEY } from '../js/store.js';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
console.error = () => {};

const C = (name, cgpa = '3', o = {}) => ({ name, credits: '3', components: [], manualCGPA: cgpa, bonusMarks: '0', mode: 'quick', ...o });
const S = (name, ...courses) => ({ name, courses });
const gone = { retaken: true };

test('a retaken course counts nowhere, but still has its own grade', () => {
    const old = C('AAA101', '1', gone);
    assert.equal(courseResult(old).cgpa, 1);
    assert.deepEqual(cgpaTotals([old, C('BBB101', '3')]), { credits: 3, points: 9 });
    assert.equal(averageCGPA([old]), null);
    const semesters = [S('Fall 2031', C('AAA101', '4')), S('Spring 2031', old, C('BBB101', '3')), S('Fall 2030', C('CCC101', '2', gone))];
    const totals = cgpaTotals(semesters.flatMap(s => s.courses));
    assert.deepEqual(totals, { credits: 6, points: 21 });
    assert.equal(planNeed(totals, 3.75, 6).need, 4);
    // A semester with only retaken courses has no point on the trend
    const points = trendPoints(semesters);
    assert.deepEqual(points.map(p => [p.name, p.gpa, p.credits, p.overall]), [['Spring 2031', 3, 3, 3], ['Fall 2031', 4, 3, 3.5]]);
});

test('course codes are read from the start of a name', () => {
    for (const name of ['CSE110', 'cse 110', 'CSE-110 Programming', '  Cse110: intro']) assert.equal(courseCode(name), 'CSE110', name);
    assert.equal(courseCode('CSE-110L'), 'CSE110L');
    assert.equal(courseCode('CSE 110l lab'), 'CSE110L');
    for (const name of ['Programming', 'New Course', 'Intro CSE110', 'CSE1100', 'CSE11', 'CSE110LAB', '']) assert.equal(courseCode(name), null, name);
});

const hinted = (...semesters) => [...retakeHints(semesters)].map(([course, hint]) => [course.name, hint.code, hint.semester]);

test('hint: each earlier counting attempt names the latest one', () => {
    assert.deepEqual(hinted(S('Fall 2031', C('CSE110')), S('Spring 2031', C('cse 110')), S('Summer 2030', C('CSE-110'))),
        [['cse 110', 'CSE110', 'Fall 2031'], ['CSE-110', 'CSE110', 'Fall 2031']]);
    // Order in the tracker does not matter
    assert.deepEqual(hinted(S('Fall 2030', C('CSE110')), S('Fall 2031', C('CSE110'))), [['CSE110', 'CSE110', 'Fall 2031']]);
});

test('hint: none without a second counting attempt in a later, readable term', () => {
    const later = (course, name = 'Fall 2031', earlier = 'Spring 2031') => hinted(S(earlier, C('CSE110')), S(name, course));
    assert.equal(later(C('CSE110')).length, 1);
    assert.deepEqual(later(C('CSE110', '')), []); // no grade yet
    assert.deepEqual(later(C('CSE110', '3', gone)), []);
    assert.deepEqual(later(C('CSE110L')), []);
    assert.deepEqual(later(C('Programming')), []);
    assert.deepEqual(later(C('CSE110'), 'Spring 31'), []); // the same term
    assert.deepEqual(later(C('CSE110'), 'Extra'), []);
    assert.deepEqual(later(C('CSE110'), '2031'), []);
    assert.deepEqual(later(C('CSE110'), 'Fall 2031', 'Spring'), []);
    assert.deepEqual(hinted(S('Fall 2031', C('CSE110'), C('CSE110'))), []);
    assert.deepEqual(hinted(S('Spring 2031', C('CSE110', '3', gone)), S('Fall 2031', C('CSE110'))), []);
    // The scale decides what counts as a grade
    const ten = [[50, 'P', 10, false]];
    const both = [S('Spring 2031', C('CSE110', '8')), S('Fall 2031', C('CSE110', '9'))];
    assert.equal(retakeHints(both, ten).size, 1);
    assert.equal(retakeHints(both, GRADE_SCALE).size, 0);
});

test('saved data: version 3 only while a course is retaken', () => {
    const data = new Map();
    const store = createStore({ getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
    const saved = () => JSON.parse(data.get(STORAGE_KEY));
    const semesters = [S('F', C('A', '3', gone), C('B', '3', { retaken: false }))];
    store.save(semesters);
    assert.equal(saved().version, 3);
    assert.equal(saved().scale, undefined);
    assert.deepEqual(saved().semesters[0].courses.map(c => c.retaken), [true, undefined]);
    assert.deepEqual(store.load().semesters[0].courses.map(c => c.retaken), [true, undefined]);
    semesters[0].courses[0].retaken = false;
    store.save(semesters);
    assert.equal(saved().version, 2);
    assert.ok(!data.get(STORAGE_KEY).includes('retaken'));
    assert.equal(JSON.parse(exportText(semesters)).version, 2);
});

test('saved data: a malformed "retaken" is invalid; version 2 with it is honoured', () => {
    const doc = (retaken, version = 3) => JSON.stringify({ version, semesters: [S('F', C('A', '3', { retaken }))] });
    for (const bad of ['yes', 1, 'true', {}]) assert.throws(() => parseData(doc(bad)), undefined, String(bad));
    assert.equal(parseData(doc(true, 2)).semesters[0].courses[0].retaken, true);
    assert.equal(parseData(doc(false)).semesters[0].courses[0].retaken, undefined);
    assert.equal(parseData(doc(null)).semesters[0].courses[0].retaken, undefined);
    const data = new Map([[STORAGE_KEY, doc('yes')]]);
    const store = createStore({ getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
    assert.equal(store.load().error, MESSAGES.unreadable);
    assert.equal(data.get(UNREADABLE_KEY), doc('yes'));
});

function boot(semesters) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    w.confirm = () => true;
    w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 2, semesters }));
    initApp({ window: w, storage: w.localStorage });
    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    return {
        w, q, qa, errs,
        stored: () => JSON.parse(w.localStorage.getItem('gradeTrackerState')),
        notes: () => qa('.retake-note').map(note => note.textContent),
        counted: () => qa('.count-input').map(box => box.checked),
        tick: index => qa('.count-input')[index].click(),
        set: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); }
    };
}

const HINT = 'CSE110 is also in Fall 2031. If you took it again, switch this off so only the latest counts.';
const TWICE = () => [S('Fall 2031', C('CSE110', '4')), S('Spring 2031', C('CSE110', '2'))];

test('page: the switch on every card, the mark on the card and every total', () => {
    const a = boot(TWICE());
    const box = a.qa('.count-input')[1];
    assert.equal(box.closest('label').textContent.trim(), 'Count in CGPA');
    assert.equal(a.q(`#${box.getAttribute('aria-describedby')}`), a.qa('.retake-note')[1]);
    // On by default on every card, in Grade view here; only the earlier attempt has the hint
    assert.deepEqual(a.counted(), [true, true], 'never switched off by itself');
    assert.deepEqual(a.notes(), ['', HINT]);
    assert.equal(a.q('#overall-cgpa').textContent, '3.00');

    a.tick(1);
    assert.deepEqual(a.counted(), [true, false]);
    assert.deepEqual(a.notes(), ['', '']);
    assert.equal(a.qa('.sum-tags')[1].textContent, 'Not counted');
    assert.ok(a.qa('.course-card')[1].classList.contains('not-counted'));
    assert.equal(a.q('#overall-cgpa').textContent, '4.00');
    assert.deepEqual(a.qa('.semester-cgpa').map(e => e.textContent), ['4.00', '\u2013']);
    assert.equal(a.q('#trend-counted').textContent, 'Credits counted: 3');
    assert.equal(a.stored().version, 3);
    assert.equal(a.stored().semesters[1].courses[0].retaken, true);

    // The same in Marks view, and it is still there after a reload
    a.qa('.mode-btn')[1].click();
    assert.deepEqual(a.counted(), [true, false]);
    assert.deepEqual(boot(a.stored().semesters).counted(), [true, false]);
    a.tick(1);
    assert.equal(a.stored().version, 2);
    assert.ok(!a.qa('.course-card')[1].classList.contains('not-counted'));
    assert.deepEqual(a.errs, []);
});

test('page: hints follow edits, moves, delete, undo and import', async () => {
    const a = boot(TWICE());
    const name = () => a.qa('.semester-name')[0];
    a.set(name(), 'Fall');
    assert.deepEqual(a.notes(), ['', '']);
    a.set(name(), 'Fall 2031');
    assert.deepEqual(a.notes(), ['', HINT]);
    a.set(a.qa('.course-name')[0], 'CSE111');
    assert.deepEqual(a.notes(), ['', '']);
    a.set(a.qa('.course-name')[0], 'CSE110');
    a.q('.delete-course-btn').click();
    assert.deepEqual(a.notes(), ['']);
    a.q('.notification-undo').click();
    assert.deepEqual(a.notes(), ['', HINT]);
    a.q('#toggle-lock-btn').click();
    a.qa('.course-card')[0].querySelector('.move-down-btn').click(); // into the same semester
    assert.deepEqual(a.notes(), ['', '']);
    a.qa('.course-card')[0].querySelector('.move-up-btn').click();

    const file = a.q('#import-file');
    const text = exportText([S('Fall 2032', C('CSE220', '4')), S('Fall 2030', C('CSE220', '1', gone), C('CSE220', '2'))]);
    Object.defineProperty(file, 'files', { value: [new a.w.File([text], 'x.json')], configurable: true });
    file.dispatchEvent(new a.w.Event('change'));
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.deepEqual(a.counted(), [true, false, true]);
    assert.deepEqual(a.notes().map(Boolean), [false, false, true]);
    a.q('.notification-undo').click();
    assert.equal(a.stored().version, 2);
});

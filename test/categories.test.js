// Changing a category from its heading, the order of categories, the default target and the
// names of the two views. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { courseResult, DEFAULT_TARGET, GRADE_SCALE, GROUPS, targetIn } from '../js/grades.js';
import { parseData, STORAGE_KEY } from '../js/store.js';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const part = (name, score, weight, group) => ({ name, score, outOf: '10', weight, ...(group && { group }) });
const ORDER = ['Attendance', 'Quizzes', 'Assignments', 'Projects', 'Presentations', 'Labs', 'Others', 'Midterm', 'Final'];

function boot(components, o = {}, saved = null) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    const course = { name: 'ABC101', credits: '3', components, manualCGPA: '', bonusMarks: '0', mode: 'detailed', ...o };
    w.localStorage.setItem(STORAGE_KEY, saved
        ?? JSON.stringify({ version: o.bestOf ? 4 : 2, semesters: [{ name: 'Fall 2030', courses: [course] }] }));
    initApp({ window: w, storage: w.localStorage });
    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const heading = key => q(`[data-group="${key}"] .group-category`);
    return {
        w, q, qa, errs, heading,
        raw: () => w.localStorage.getItem(STORAGE_KEY),
        course: () => JSON.parse(w.localStorage.getItem(STORAGE_KEY)).semesters[0].courses[0],
        move: (from, to) => {
            const select = heading(from);
            select.value = to;
            for (const type of ['input', 'change']) select.dispatchEvent(new w.Event(type, { bubbles: true }));
        },
        undo: () => q('.notification-undo').click(),
        headings: () => qa('.group-title').map(x => x.textContent),
        names: key => qa(`[data-group="${key}"] .component-name`).map(x => x.value),
        grade: () => q('.grade-display').textContent
    };
}

test('categories are listed in one order everywhere', () => {
    assert.deepEqual(GROUPS.map(group => group[1]), ORDER);
    const a = boot(GROUPS.map(([key], index) => part(`Item ${index}`, '5', '10', key)).reverse());
    assert.deepEqual(a.headings(), ORDER);
    for (const selector of ['.add-group', '.component-group-select', '.group-category']) {
        assert.deepEqual([...a.q(selector).options].map(option => option.text), ORDER, selector);
    }
    // An empty course still starts on Quizzes
    assert.equal(boot([]).q('.add-group').value, 'quiz');
});

test('a heading is a named list that moves all its items, after those already there', () => {
    const a = boot([part('Essay', '9', '10'), part('HW 1', '5', '10'), part('Extra', '7', '10'),
        part('HW 2', '6', '10'), part('Final', '8', '60')]);
    const select = a.heading('other');
    assert.equal(select.getAttribute('aria-label'), 'Category of these items, Others');
    assert.equal(select.value, 'other');
    const before = a.raw();
    const grade = a.grade();
    select.focus();
    a.move('other', 'assignment');
    assert.deepEqual(a.headings(), ['Assignments', 'Final']);
    assert.deepEqual(a.names('assignment'), ['HW 1', 'HW 2', 'Essay', 'Extra']);
    assert.equal(a.grade(), grade);
    assert.equal(a.w.document.activeElement, a.heading('assignment'));
    assert.equal(a.q('#notification').textContent, 'Moved Others to AssignmentsUndo');
    assert.deepEqual(boot(null, {}, a.raw()).names('assignment'), ['HW 1', 'HW 2', 'Essay', 'Extra']);
    a.undo();
    assert.equal(a.raw(), before);
    assert.deepEqual(a.headings(), ['Assignments', 'Others', 'Final']);
    assert.equal(a.w.document.activeElement, a.heading('other'));
    assert.deepEqual(a.errs, []);
});

const rows = () => [part('CT 1', '4', '10'), part('CT 2', '8', '10'), part('HW 1', '5', '10'), part('HW 2', '10', '10')];
const bestOf = (...keys) => ({ bestOf: Object.fromEntries(keys.map(([key, weight]) => [key, { count: 1, weight }])) });

test('best-of moves along to an empty category, and undo restores it', () => {
    const a = boot(rows().slice(0, 2), bestOf(['quiz', '15']));
    const before = a.raw();
    a.move('quiz', 'lab');
    assert.deepEqual(a.course().bestOf, { lab: { count: 1, weight: '15' } });
    assert.equal(a.q('[data-group="lab"] .group-count').value, '1');
    assert.equal(a.q('#notification').textContent, 'Moved Quizzes to LabsUndo');
    a.undo();
    assert.equal(a.raw(), before);
});

test('a destination with items keeps its own weights: the source best-of is dropped and said', () => {
    const a = boot(rows(), bestOf(['quiz', '15']));
    const before = a.raw();
    const grade = a.grade();
    a.move('quiz', 'assignment');
    assert.equal(a.course().bestOf, undefined);
    assert.deepEqual(a.qa('.component-weight').map(x => x.value), ['10', '10', '10', '10']);
    assert.equal(a.q('#notification').textContent,
        'Moved Quizzes to Assignments. Best 1 no longer applies, so their own weights count again.Undo');
    assert.notEqual(a.grade(), grade);
    a.undo();
    assert.deepEqual([a.raw(), a.grade()], [before, grade]);
});

test('a removed best-of shares its weight between rows that have none, and undo restores', () => {
    const blank = [part('CT 1', '4', ''), part('CT 2', '8', '3'), part('CT 3', '6', ''), part('HW 1', '5', '80')];
    const a = boot(blank, bestOf(['quiz', '20']));
    const before = a.raw();
    const total = () => a.q('.weight-total span').textContent;
    assert.equal(total(), '100%');
    const weights = () => a.course().components.map(c => c.weight);
    a.move('quiz', 'assignment');
    assert.equal(a.q('#notification').textContent,
        'Moved Quizzes to Assignments. Best 1 no longer applies, so its 20% is now shared between them.Undo');
    assert.deepEqual(weights(), ['80', '6.66', '6.66', '6.68']); // moved after the homework
    assert.deepEqual(a.qa('.component-weight').map(x => x.value), ['80', '6.66', '6.66', '6.68']);
    assert.equal(total(), '100%');
    a.undo();
    assert.equal(a.raw(), before);
    assert.deepEqual(a.qa('.component-weight').map(x => x.value), ['', '3', '', '80']);

    // The same from Count, set back to All
    const count = a.q('[data-group="quiz"] .group-count');
    count.value = 'all';
    count.dispatchEvent(new a.w.Event('change', { bubbles: true }));
    assert.deepEqual(weights(), ['6.66', '6.66', '6.68', '80']);
    assert.equal(total(), '100%');
    assert.equal(a.q('#notification').textContent, 'Best 1 no longer applies, so its 20% is now shared between the QuizzesUndo');
    a.undo();
    assert.equal(a.raw(), before);
    assert.equal(a.q('[data-group="quiz"] .group-count').value, '1');
});

test('a destination with best-of keeps it, whether or not the source has one', () => {
    for (const keys of [[['assignment', '20']], [['quiz', '15'], ['assignment', '20']]]) {
        const a = boot(rows(), bestOf(...keys));
        const before = a.raw();
        a.move('quiz', 'assignment');
        if (keys.length === 2) {
            assert.match(a.q('#notification').textContent, /Best 1 no longer applies: they now count under the Best 1 of Assignments\./);
        }
        assert.deepEqual(a.course().bestOf, { assignment: { count: 1, weight: '20' } });
        assert.equal(courseResult(parseData(a.raw()).semesters[0].courses[0]).percent, 100);
        a.undo();
        assert.equal(a.raw(), before);
    }
    // A best-of with a weight but no rows also counts as the destination's own
    const a = boot(rows().slice(0, 2), bestOf(['quiz', '15'], ['lab', '5']));
    a.move('quiz', 'lab');
    assert.deepEqual(a.course().bestOf, { lab: { count: 1, weight: '5' } });
});

test('undo keeps a row added since', () => {
    const a = boot(rows());
    a.move('quiz', 'lab');
    a.q('.add-group').value = 'final';
    a.q('.add-component-btn').click();
    a.undo();
    assert.deepEqual(a.course().components.map(c => c.name), ['CT 1', 'CT 2', 'HW 1', 'HW 2', 'Final']);
    assert.deepEqual(a.headings(), ['Quizzes', 'Assignments', 'Final']);
});

test('arrow and letter keys open the list instead of moving the items at once', () => {
    const a = boot(rows());
    const select = a.heading('quiz');
    let opened = 0;
    select.showPicker = () => { opened++; };
    const press = key => {
        const event = new a.w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        select.dispatchEvent(event);
        return event.defaultPrevented;
    };
    assert.deepEqual(['ArrowDown', 'ArrowUp', 'End', 'l', ' '].map(press), [true, true, true, true, true]);
    assert.equal(opened, 5);
    assert.deepEqual(['Tab', 'Enter', 'Escape'].map(press), [false, false, false]);
});

test('the default target is A; without one, the second row, or the only one', () => {
    assert.equal(DEFAULT_TARGET, 'A');
    assert.equal(targetIn(GRADE_SCALE, ''), 'A');
    assert.equal(targetIn([[90, 'P', 4, false], [50, 'Q', 2, false]], ''), 'Q');
    assert.equal(targetIn([[50, 'S', 1, false]], ''), 'S');
    const a = boot(rows());
    assert.equal(a.q('.target-grade').value, 'A');
    assert.match(a.q('.target-result').textContent, /\b[Aa]n A\b(?!-)/);
});

test('the two views are called Grade view and Marks view', () => {
    const a = boot(rows());
    const button = a.q('.mode-btn');
    assert.equal(button.firstChild.textContent, 'Grade view');
    assert.equal(button.querySelector('small').textContent, 'Type your grade points');
    button.click();
    assert.equal(button.firstChild.textContent, 'Marks view');
    assert.equal(button.querySelector('small').textContent, 'Type your marks');
});

test('data of every version loads with the same CGPA', () => {
    const course = '{"name":"ABC101","credits":"3","components":[{"name":"Exam","score":"88","outOf":"100","weight":"100"}],"manualCGPA":"","bonusMarks":"0","mode":"detailed"}';
    const semesters = `[{"name":"Fall 2030","courses":[${course}]}]`;
    for (const text of [semesters, ...[2, 3, 4].map(version => `{"version":${version},"semesters":${semesters}}`)]) {
        assert.equal(boot(null, {}, text).q('#overall-cgpa').textContent, '3.70', text);
    }
});

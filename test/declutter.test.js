// Menus, closed and open courses, and the controls that show only when needed. Names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';

console.error = () => {};
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const part = (name, score = '', weight = '100') => ({ name, score, outOf: '100', weight });
const course = (name, components = [part('Final', '95')], o = {}) =>
    ({ name, credits: '3', components, manualCGPA: '', bonusMarks: '0', ...o });
const quick = (name, points, o = {}) => course(name, [], { manualCGPA: points, mode: 'quick', ...o });
const S = (name, ...courses) => ({ name, courses });

function boot(semesters) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    if (semesters) w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 2, semesters }));
    initApp({ window: w, storage: w.localStorage });
    const d = w.document;
    const q = s => d.querySelector(s), qa = s => [...d.querySelectorAll(s)];
    const card = name => qa('.course-card').find(c => c.querySelector('.course-name').value === name);
    const press = el => { el.focus(); el.click(); return el; };
    const set = (el, value) => { el.value = value; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
    const escape = () => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const shown = el => !el.closest('.hidden');
    const text = (name, selector) => card(name).querySelector(selector).textContent;
    return { w, d, q, qa, errs, card, press, set, escape, shown, text, raw: () => w.localStorage.getItem('gradeTrackerState') };
}

// ---- Menus ----

test('menus: every one is a button that names its panel, with no menu roles', () => {
    const a = boot([S('Fall 2031', course('XYZ101'))]);
    const buttons = a.qa('[data-menu]');
    assert.equal(buttons.length, 5); // import, main, semester, course, component
    for (const button of buttons) {
        assert.equal(button.type, 'button');
        assert.equal(button.getAttribute('aria-expanded'), 'false');
        const panel = button.parentElement.querySelector(`#${button.getAttribute('aria-controls')}`);
        assert.ok(panel.classList.contains('hidden'));
    }
    assert.equal(a.q('[role="menu"], [role="menuitem"]'), null);
});

test('menus: one open at a time; Escape, outside and a choice close; the theme does not', () => {
    const a = boot([S('Fall 2031', course('XYZ101'))]);
    const main = a.q('#main-menu-btn'), imports = a.q('#import-menu-btn');
    const open = () => a.qa('[data-menu][aria-expanded="true"]').map(b => b.id);
    a.press(main);
    assert.deepEqual(open(), ['main-menu-btn']);
    a.press(imports);
    assert.deepEqual(open(), ['import-menu-btn']);
    assert.ok(a.q('#main-menu').classList.contains('hidden'));
    imports.click();
    assert.deepEqual(open(), []);

    a.press(main);
    a.q('#sort-btn').focus();
    a.escape();
    assert.deepEqual(open(), []);
    assert.equal(a.d.activeElement, main);

    a.press(main);
    a.q('h1').click();
    assert.deepEqual(open(), []);

    a.press(main);
    a.q('#theme-select').click();
    a.q('#theme-select').dispatchEvent(new a.w.Event('change', { bubbles: true }));
    assert.deepEqual(open(), ['main-menu-btn']);
    a.press(a.q('#sort-btn'));
    assert.deepEqual(open(), []);
    assert.equal(a.d.activeElement, main);
});

test('menus: the panel is shut and the focus is back before the action runs, within the click', () => {
    const a = boot([S('Fall 2031', course('XYZ101'))]);
    let seen = null;
    a.q('#sheet-file').click = () => { seen = [a.q('#import-menu').classList.contains('hidden'), a.d.activeElement.id]; };
    a.press(a.q('#import-menu-btn'));
    a.press(a.q('#import-sheet-btn'));
    assert.deepEqual(seen, [true, 'import-menu-btn']);
});

// ---- Closed and open courses ----

test('courses start closed, say what they are, and several can be open', () => {
    const a = boot([S('Fall 2031', course('XYZ101', [part('Midterm', '85', '60'), part('Final', '', '40')]),
        course('XYZ102', [], { credits: '0' }), quick('XYZ103', '3.3'))]);
    const lines = a.qa('.course-toggle').map(b => b.textContent.trim().replace(/\s+/g, ' '));
    assert.deepEqual(lines, ['XYZ101 3 cr A- \u00b7 3.7 In progress', 'XYZ102 0 cr No marks yet Not counted', 'XYZ103 3 cr B+ \u00b7 3.3']);
    const [first, second] = a.qa('.course-toggle');
    assert.ok(a.qa('.course-toggle').every(b => b.getAttribute('aria-expanded') === 'false' && !b.hasAttribute('aria-label')));
    assert.ok(a.qa('.course-body').every(body => body.classList.contains('hidden')));
    const before = a.raw();
    first.click();
    second.click();
    assert.equal(a.qa('.course-card.open').length, 2);
    assert.equal(first.getAttribute('aria-expanded'), 'true');
    assert.equal(first.getAttribute('aria-label'), 'Close course XYZ101');
    const body = a.d.getElementById(first.getAttribute('aria-controls'));
    assert.ok(!body.classList.contains('hidden') && !body.id.startsWith('semester-'));
    first.click();
    assert.equal(a.qa('.course-card.open').length, 1);
    assert.equal(a.raw(), before, 'open is never saved');
});

test('a new course opens with its name selected, and open survives moves and undo', () => {
    const a = boot([S('Fall 2031', course('XYZ101')), S('Spring 2031'), S('Fall 2030', course('XYZ100'))]);
    a.press(a.q('.add-course-btn'));
    const name = a.d.activeElement;
    assert.ok(name.classList.contains('course-name'));
    assert.deepEqual([name.selectionStart, name.selectionEnd], [0, 'New Course'.length]);
    assert.ok(name.closest('.course-card').classList.contains('open'));
    assert.ok(!a.card('XYZ101').classList.contains('open'));

    a.q('#toggle-lock-btn').click();
    const down = a.press(name.closest('.course-card').querySelector('.move-down-btn'));
    assert.equal(a.d.activeElement, down);
    assert.ok(name.closest('.course-card').classList.contains('open'));
    a.press(name.closest('.course-card').querySelector('.delete-course-btn'));
    a.q('.notification-undo').click();
    assert.ok(a.card('New Course').classList.contains('open'));
    assert.equal(a.d.activeElement, a.card('New Course').querySelector('.course-menu-btn'));

    a.q('.delete-semester-btn').click();
    a.q('.notification-undo').click();
    assert.ok(a.card('New Course').classList.contains('open'));
    assert.deepEqual(a.errs, []);
});

test('rearranging: a click on a closed line still opens it', () => {
    const a = boot([S('Fall 2031', course('XYZ101'))]);
    a.q('#toggle-lock-btn').click();
    a.q('.course-line').click(); // where the pointer lands, the button letting the card be dragged
    assert.ok(a.q('.course-card').classList.contains('open'));
});

test('a search match does not open its course', () => {
    const a = boot([S('Fall 2031', course('XYZ101')), S('Spring 2031', course('XYZ102'))]);
    a.set(a.q('#search-input'), 'XYZ102');
    a.q('#search-btn').click();
    assert.equal(a.qa('.course-card.open').length, 0);
});

// ---- What only shows when needed ----

test('search shows from 2 semesters, and stays while a search is on', () => {
    const box = a => a.q('.search-container');
    assert.ok(box(boot()).classList.contains('hidden'));
    assert.ok(box(boot([S('Fall 2031')])).classList.contains('hidden'));
    const a = boot([S('Fall 2031'), S('Spring 2031')]);
    assert.ok(!box(a).classList.contains('hidden'));
    assert.ok(!box(a).classList.contains('has-text'));
    a.set(a.q('#search-input'), 'fall');
    assert.ok(box(a).classList.contains('has-text'));
    a.q('#search-btn').click();
    a.qa('.delete-semester-btn')[1].click();
    assert.ok(!box(a).classList.contains('hidden'));
    a.q('#clear-search').click();
    assert.ok(box(a).classList.contains('hidden'));
});

test('bonus marks: in the menu until used or not 0', () => {
    const a = boot([S('Fall 2031', course('XYZ101'), course('XYZ102', undefined, { bonusMarks: '2' }), quick('XYZ103', '3'))]);
    const field = name => a.shown(a.card(name).querySelector('.bonus-marks-container'));
    const item = name => !a.card(name).querySelector('.bonus-btn').classList.contains('hidden');
    a.card('XYZ101').querySelector('.course-toggle').click();
    a.card('XYZ102').querySelector('.course-toggle').click();
    assert.deepEqual([item('XYZ101'), item('XYZ102'), item('XYZ103')], [true, false, false]);
    assert.deepEqual([field('XYZ101'), field('XYZ102')], [false, true]);
    a.card('XYZ101').querySelector('.bonus-btn').click();
    const input = a.card('XYZ101').querySelector('.bonus-marks-input');
    assert.equal(a.d.activeElement, input);
    a.set(input, '3');
    a.set(input, '0'); // stays, so that typing is never interrupted
    assert.deepEqual([field('XYZ101'), item('XYZ101')], [true, false]);
});

test('retaken: in the menu until ticked or hinted, and unticking keeps the focus', () => {
    const a = boot([S('Fall 2031', course('XYZ101')), S('Spring 2031', course('XYZ101'), course('XYZ102'))]);
    const [newer, older, other] = a.qa('.course-card');
    const box = card => !card.querySelector('.retake-row').classList.contains('hidden');
    const item = card => !card.querySelector('.retaken-btn').classList.contains('hidden');
    assert.deepEqual([newer, older, other].map(box), [false, true, false]);
    assert.deepEqual([newer, older, other].map(item), [true, false, true]);
    assert.equal(older.querySelector('.sum-tags').textContent, 'Retaken?');

    other.querySelector('.course-toggle').click();
    other.querySelector('.retaken-btn').click();
    assert.equal(other.querySelector('.retaken-input').checked, true);
    assert.deepEqual([box(other), item(other)], [true, false]);
    assert.equal(other.querySelector('.sum-tags').textContent, 'Not counted');
    assert.equal(JSON.parse(a.raw()).semesters[1].courses[1].retaken, true);
    const tick = other.querySelector('.retaken-input');
    tick.focus();
    tick.click();
    assert.equal(box(other), false);
    assert.equal(a.d.activeElement, other.querySelector('.course-menu-btn'));
});

test('I already know my grade, and switching back, keep what was typed', () => {
    const a = boot([S('Fall 2031', course('XYZ101', []))]);
    a.q('.course-toggle').click();
    a.press(a.q('.know-grade-btn'));
    assert.equal(a.d.activeElement, a.q('.manual-cgpa-input'));
    a.set(a.d.activeElement, '3.7');
    assert.equal(a.text('XYZ101', '.sum-grade'), 'A- \u00b7 3.7');
    assert.ok(a.q('.copy-setup-btn').classList.contains('hidden'));
    assert.equal(a.q('.mode-btn').textContent, 'Enter marks instead');
    a.q('.mode-btn').click();
    assert.equal(a.text('XYZ101', '.sum-grade'), 'No marks yet');
    assert.ok(!a.q('.copy-setup-btn').classList.contains('hidden'));
    assert.equal(JSON.parse(a.raw()).semesters[0].courses[0].manualCGPA, '3.7');
});

test('what-if: the box is on the closed line and works there', () => {
    const a = boot([S('Fall 2031', course('XYZ101'), course('XYZ102', undefined, { retaken: true }))]);
    a.q('#whatif-btn').click();
    const [first, second] = a.qa('.whatif-grade');
    assert.ok(first.closest('.course-line') && !first.closest('.course-body'));
    assert.ok(a.shown(first) && !a.shown(second));
    assert.equal(a.qa('.course-card.open').length, 0);
    first.value = 'B';
    first.dispatchEvent(new a.w.Event('change', { bubbles: true }));
    assert.equal(a.q('#whatif-cgpa').textContent, '3.00');
});

test('the doughnut says its figures, and each group heading has its colour', () => {
    const a = boot([S('Fall 2031', course('XYZ101', [part('Quiz 1', '9', '15'), part('Final', '', '40')]))]);
    assert.equal(a.q('canvas[id^="chart-"]').title, 'Quizzes 15%, Final 40%');
    assert.match(a.q('canvas[id^="chart-"]').getAttribute('aria-label'), /Quizzes 15%, Final 40%/);
    assert.deepEqual(a.qa('.component-group').map(g => g.style.getPropertyValue('--dot')), ['var(--group-quiz)', 'var(--group-final)']);
});

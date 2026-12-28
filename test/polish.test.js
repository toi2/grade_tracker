// Rearranging without dragging, collapsing, and accessibility. Names here are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
console.error = () => {};

const C = (name, o = {}) => ({
    name, credits: '3', components: [{ name: 'Final', score: '95', outOf: '100', weight: '100' }],
    manualCGPA: '', bonusMarks: '0', ...o
});
const S = (name, ...courses) => ({ name, courses });
const THREE = () => [S('Fall 2024', C('AAA1'), C('AAA2')), S('Spring 2024', C('BBB1')), S('Fall 2023', C('CCC1'))];

function boot(semesters, { collapsed } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    w.confirm = () => true;
    if (semesters) {
        w.localStorage.setItem('gradeTrackerState',
            typeof semesters === 'string' ? semesters : JSON.stringify({ version: 2, semesters }));
    }
    if (collapsed !== undefined) w.localStorage.setItem('gradeTrackerCollapsed', collapsed);
    initApp({ window: w, storage: w.localStorage });

    const d = w.document;
    const q = s => d.querySelector(s), qa = s => [...d.querySelectorAll(s)];
    const semesterEls = () => qa('#semesters-container > [id^="semester-"]');
    const card = name => qa('.course-card').find(c => c.querySelector('.course-name').value === name);
    return {
        w, d, q, qa, errs, semesterEls, card,
        rearrange: () => q('#toggle-lock-btn').click(),
        press: (el, selector) => { const b = el.querySelector(selector); b.focus(); b.click(); return b; },
        saved: () => JSON.parse(w.localStorage.getItem('gradeTrackerState')).semesters
            .map(s => [s.name, s.courses.map(c => c.name)]),
        collapsed: () => w.localStorage.getItem('gradeTrackerCollapsed'),
        // What is on screen must agree with what is saved
        shown: () => semesterEls().map(s => [s.querySelector('.semester-name').value,
            [...s.querySelectorAll('.course-name')].map(i => i.value)]),
        isCollapsed: i => semesterEls()[i].querySelector('.semester-body').classList.contains('hidden'),
        toggle: i => semesterEls()[i].querySelector('.collapse-btn').click(),
        set: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); },
        search: t => { q('#search-input').value = t; q('#search-btn').click(); }
    };
}

// The disabled flags of every move button, semester by semester: [semester, ...courses] as "up/down"
const ends = a => a.semesterEls().map(s => [...s.querySelectorAll('.move-controls')]
    .map(m => [...m.querySelectorAll('button')].map(b => b.disabled ? '-' : '+').join('')));

test('the rearrange button says what it does', () => {
    const a = boot(THREE());
    const button = a.q('#toggle-lock-btn');
    assert.equal(button.textContent.trim(), 'Rearrange');
    assert.ok(!a.q('#semesters-container').classList.contains('rearranging'));
    a.rearrange();
    assert.equal(button.textContent.trim(), 'Done rearranging');
    assert.ok(a.q('#semesters-container').classList.contains('rearranging'));
    // Locked buttons are taken out of the page's tab order by CSS
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    assert.match(css, /\.move-controls \{\s*display: none;/);
});

test('moving semesters: order, focus, announcement, disabled ends', () => {
    const a = boot(THREE());
    a.rearrange();
    const [first] = a.semesterEls();
    let down = a.press(first, '.semester-header .move-down-btn');
    assert.deepEqual(a.saved().map(s => s[0]), ['Spring 2024', 'Fall 2024', 'Fall 2023']);
    assert.deepEqual(a.shown(), a.saved());
    assert.equal(a.d.activeElement, down);
    assert.equal(a.q('#announcer').textContent, 'Moved Fall 2024 to position 2 of 3');
    down.click();
    assert.equal(down.disabled, true);
    assert.equal(a.d.activeElement, first.querySelector('.semester-header .move-up-btn'));
    a.d.activeElement.click();
    a.d.activeElement.click();
    assert.deepEqual(a.saved().map(s => s[0]), ['Fall 2024', 'Spring 2024', 'Fall 2023']);
    assert.equal(a.d.activeElement, down);
    assert.equal(a.q('#notification').textContent, '');
    assert.deepEqual(a.errs, []);
});

test('moving courses within and between semesters', () => {
    const a = boot(THREE());
    a.rearrange();
    const down = a.press(a.card('AAA1'), '.move-down-btn');
    assert.deepEqual(a.saved()[0], ['Fall 2024', ['AAA2', 'AAA1']]);
    assert.equal(a.d.activeElement, down);
    assert.equal(a.q('#announcer').textContent, 'Moved AAA1 to position 2 of 2 in Fall 2024');
    // Off the bottom: to the start of the next semester
    down.click();
    assert.deepEqual(a.saved(), [['Fall 2024', ['AAA2']], ['Spring 2024', ['AAA1', 'BBB1']], ['Fall 2023', ['CCC1']]]);
    assert.equal(a.d.activeElement, down);
    assert.deepEqual(a.qa('.semester-cgpa').map(e => e.textContent), ['4.00', '4.00', '4.00']);
    // Off the top: to the end of the previous semester
    a.press(a.card('AAA1'), '.move-up-btn');
    assert.deepEqual(a.saved()[0], ['Fall 2024', ['AAA2', 'AAA1']]);
    assert.deepEqual(a.shown(), a.saved());
    assert.deepEqual(a.errs, []);
});

test('moving into a collapsed or empty semester expands it', () => {
    const a = boot([S('Fall 2024', C('AAA1')), S('Spring 2024'), S('Fall 2023', C('CCC1'))], { collapsed: '[false,true,true]' });
    a.rearrange();
    a.press(a.card('AAA1'), '.move-down-btn');
    assert.deepEqual(a.saved()[1], ['Spring 2024', ['AAA1']]);
    assert.equal(a.isCollapsed(1), false);
    a.press(a.card('AAA1'), '.move-down-btn');
    assert.deepEqual(a.saved()[2], ['Fall 2023', ['AAA1', 'CCC1']]);
    assert.equal(a.isCollapsed(2), false);
    assert.equal(a.collapsed(), '[false,false,false]');
    a.toggle(1);
    a.press(a.card('AAA1'), '.move-up-btn');
    assert.deepEqual(a.saved()[1], ['Spring 2024', ['AAA1']]);
    assert.equal(a.isCollapsed(1), false);
});

test('disabled ends stay right after add, delete, undo, sort, drag and import', async () => {
    const a = boot([S('Fall 2023', C('AAA1'))]);
    a.rearrange();
    assert.deepEqual(ends(a), [['--', '--']]);
    a.q('.add-course-btn').click();
    assert.deepEqual(ends(a), [['--', '-+', '+-']]);
    a.q('#add-semester-btn').click();
    assert.deepEqual(ends(a), [['-+', '-+', '++'], ['+-']]);
    a.set(a.qa('.semester-name')[1], 'Fall 2025');
    a.q('#sort-btn').click();
    assert.deepEqual(ends(a), [['-+'], ['+-', '++', '+-']]);
    a.qa('.delete-course-btn')[1].click();
    assert.deepEqual(ends(a), [['-+'], ['+-', '+-']]);
    a.q('.notification-undo').click();
    assert.deepEqual(ends(a), [['-+'], ['+-', '++', '+-']]);
    const drag = (from, to) => ['dragstart', 'dragover', 'drop', 'dragend'].forEach(type => {
        const event = new a.w.Event(type, { bubbles: true, cancelable: true });
        event.dataTransfer = { setData() {} };
        event.clientY = -5;
        (type === 'dragstart' || type === 'dragend' ? from : to).dispatchEvent(event);
    });
    drag(a.card('AAA1'), a.qa('.courses-container')[0]);
    assert.deepEqual(ends(a), [['-+', '-+'], ['+-', '+-']]);
    drag(a.semesterEls()[1], a.semesterEls()[0]);
    assert.deepEqual(ends(a), [['-+', '-+'], ['+-', '+-']]);
    assert.deepEqual(a.saved().map(s => s[0]), ['Fall 2023', 'Fall 2025']);

    const file = a.q('#import-file');
    const text = JSON.stringify({ version: 2, semesters: [S('Summer 2022', C('ZZZ1'))] });
    Object.defineProperty(file, 'files', { value: [new a.w.File([text], 'x.json')] });
    file.dispatchEvent(new a.w.Event('change'));
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.deepEqual(ends(a), [['--', '--']]);
});

test('search and rearranging do not overlap', () => {
    const a = boot(THREE());
    a.search('BBB');
    a.rearrange();
    assert.equal(a.q('#search-input').value, '');
    assert.equal(a.qa('.course-card.hidden').length, 0);
    assert.ok(a.q('#results-summary').classList.contains('hidden'));
    a.search('BBB');
    assert.equal(a.q('#toggle-lock-btn').textContent.trim(), 'Rearrange');
    assert.ok(a.qa('.course-card').every(c => !c.draggable));
    assert.ok(!a.q('#semesters-container').classList.contains('rearranging'));
    // An empty search leaves it on
    a.rearrange();
    a.search('  ');
    assert.equal(a.q('#toggle-lock-btn').textContent.trim(), 'Done rearranging');
});

test('search results are announced from a region that is never hidden', () => {
    const a = boot(THREE());
    const status = a.q('#search-results-info [role="status"]');
    a.q('#search-input').value = 'BBB';
    a.q('#search-input').dispatchEvent(new a.w.KeyboardEvent('keypress', { key: 'Enter' }));
    assert.equal(status.closest('.hidden'), null);
    assert.equal(status.textContent.trim().replace(/\s+/g, ' '), 'Found 1 results for "bbb"');
});

test('collapsing: state, counts, the all button, reload, and no export', () => {
    const a = boot(THREE());
    const button = a.semesterEls()[0].querySelector('.collapse-btn');
    const body = a.d.getElementById(button.getAttribute('aria-controls'));
    assert.ok(body.contains(a.card('AAA1')) && body.querySelector('.add-course-btn') && !body.querySelector('.delete-semester-btn'));
    assert.ok(!body.id.startsWith('semester-'));
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    button.click();
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.ok(body.classList.contains('hidden'));
    assert.equal(a.qa('.course-count')[0].textContent, '2 courses');
    assert.ok(!a.qa('.course-count')[0].classList.contains('hidden'));
    assert.ok(a.qa('.course-count')[1].classList.contains('hidden'));
    assert.equal(a.qa('.course-count')[1].textContent, '1 course');
    assert.equal(a.collapsed(), '[true,false,false]');

    const all = a.q('#collapse-all-btn');
    assert.equal(all.textContent, 'Collapse all');
    all.click();
    assert.equal(a.collapsed(), '[true,true,true]');
    assert.equal(all.textContent, 'Expand all');
    a.toggle(2);
    assert.equal(all.textContent, 'Collapse all');

    // Saved by position, following the semesters
    a.rearrange();
    a.press(a.semesterEls()[2], '.semester-header .move-up-btn');
    assert.equal(a.collapsed(), '[true,false,true]');
    a.q('#add-semester-btn').click();
    assert.equal(a.collapsed(), '[true,false,true,false]');

    let href;
    a.w.HTMLAnchorElement.prototype.click = function () { href = this.getAttribute('href'); };
    a.q('#export-btn').click();
    assert.ok(!decodeURIComponent(href).includes('collapsed'));
    assert.ok(!a.w.localStorage.getItem('gradeTrackerState').includes('collapsed'));

    const b = boot(a.w.localStorage.getItem('gradeTrackerState'), { collapsed: a.collapsed() });
    assert.deepEqual([0, 1, 2, 3].map(b.isCollapsed), [true, false, true, false]);
    assert.equal(boot(null).q('#list-tools').classList.contains('hidden'), true);
});

test('a stored collapse list that does not fit is ignored', () => {
    for (const bad of ['oops', '{}', 'null', '[true]', '[true,true,1]', '[true,true,true,true]']) {
        const a = boot(THREE(), { collapsed: bad });
        assert.deepEqual([0, 1, 2].map(a.isCollapsed), [false, false, false], bad);
        assert.deepEqual(a.errs, []);
    }
});

test('search expands a semester with a matching course', () => {
    const a = boot(THREE(), { collapsed: '[true,true,true]' });
    a.search('BBB1');
    assert.deepEqual([0, 1, 2].map(a.isCollapsed), [true, false, true]);
    assert.equal(a.collapsed(), '[true,false,true]');
});

test('every input, button and select has an accessible name', () => {
    const a = boot(THREE());
    a.q('#add-semester-btn').click();
    a.q('.delete-component-btn').click(); // adds the Undo button
    const nameOf = el => el.getAttribute('aria-label')
        || [...(el.labels ?? [])].map(label => label.textContent).join(' ').trim()
        || (el.tagName === 'BUTTON' ? el.textContent.trim() : '');
    const unnamed = a.qa('input, button, select').filter(el => !nameOf(el)).map(el => el.outerHTML);
    assert.deepEqual(unnamed, []);
    assert.ok(a.qa('canvas').every(c => c.getAttribute('role') === 'img' && c.getAttribute('aria-label')));
    assert.ok(a.qa('.fas').every(icon => icon.getAttribute('aria-hidden') === 'true'));
    assert.ok(a.qa('input[type="number"]').every(input => input.getAttribute('inputmode') === 'decimal'));
});

test('button names follow the item name while it is typed', () => {
    const a = boot(THREE());
    const name = () => a.q('.delete-course-btn').getAttribute('aria-label');
    assert.equal(name(), 'Delete course AAA1');
    a.set(a.q('.course-name'), 'CSE110');
    assert.equal(name(), 'Delete course CSE110');
    assert.equal(a.q('.course-card .move-up-btn').getAttribute('aria-label'), 'Move up course CSE110');
    a.set(a.q('.course-name'), ' ');
    assert.equal(name(), 'Delete course');
    a.set(a.q('.component-name'), 'Quiz');
    assert.equal(a.q('.delete-component-btn').getAttribute('aria-label'), 'Delete component Quiz');
    a.set(a.q('.semester-name'), 'Summer 2030');
    assert.equal(a.q('.delete-semester-btn').getAttribute('aria-label'), 'Delete semester Summer 2030');
    assert.equal(a.q('.collapse-btn').getAttribute('aria-label'), 'Courses in Summer 2030');
});

test('filter buttons say which is pressed', () => {
    const a = boot(THREE());
    const pressed = () => a.qa('.filter-option').map(b => b.getAttribute('aria-pressed'));
    assert.ok(a.qa('.filter-option').every(b => b.tagName === 'BUTTON' && b.type === 'button'));
    assert.deepEqual(pressed(), ['true', 'false', 'false']);
    a.q('[data-filter="course"]').click();
    assert.deepEqual(pressed(), ['false', 'false', 'true']);
});

test('focus after delete and undo', () => {
    const a = boot(THREE());
    const remove = (opener, selector) => {
        a.q(opener).click();
        const b = a.q(selector);
        b.focus();
        b.click();
    };
    const undo = () => a.q('.notification-undo').click();

    remove('.component-more-btn', '.delete-component-btn');
    assert.equal(a.d.activeElement, a.q('.add-component-btn'));
    undo();
    assert.equal(a.d.activeElement, a.q('.component-more-btn'));
    assert.ok(a.q('.course-card').classList.contains('open'), 'opened, so that the button can be reached');

    remove('.course-menu-btn', '.delete-course-btn');
    assert.equal(a.d.activeElement, a.q('.add-course-btn'));
    a.toggle(0); // collapsed since the delete
    undo();
    assert.equal(a.isCollapsed(0), false);
    assert.equal(a.d.activeElement, a.q('.course-menu-btn'));

    remove('.semester-menu-btn', '.delete-semester-btn');
    assert.equal(a.d.activeElement, a.q('#add-semester-btn'));
    undo();
    assert.equal(a.d.activeElement, a.q('.semester-menu-btn'));

    // Focus that was elsewhere is left alone
    a.q('#search-input').focus();
    a.q('.delete-course-btn').click();
    assert.equal(a.d.activeElement, a.q('#search-input'));
});

// ---- Dragging by finger ----

// jsdom has no layout, hit testing, pointer capture or frames: each is stood in for
function touch(semesters, options) {
    const a = boot(semesters, options);
    let over = null, frame = null;
    const scrolls = [];
    a.d.elementFromPoint = () => over;
    a.w.scrollBy = (x, y) => scrolls.push(y);
    a.w.requestAnimationFrame = callback => { frame = callback; return 1; };
    a.w.cancelAnimationFrame = () => { frame = null; };
    const fire = (el, type, y, props = {}) => {
        const event = new a.w.Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 50, clientY: y }, props);
        el.dispatchEvent(event);
        return event;
    };
    const grip = el => el.querySelector('.drag-handle');
    const names = () => a.saved().map(s => s[0]);
    // Press the item's grip and move to another element
    const move = (item, target, y = 300, props) => {
        fire(grip(item), 'pointerdown', 400, props);
        over = target;
        fire(grip(item), 'pointermove', y, props);
    };
    return {
        ...a, fire, grip, move, names, scrolls,
        drop: (item, y = 300, props) => fire(grip(item), 'pointerup', y, props),
        finger: (item, target, y, props) => { move(item, target, y, props); fire(grip(item), 'pointerup', y ?? 300, props); },
        aim: el => { over = el; },
        tick: () => frame?.(),
        running: () => frame !== null,
        announced: () => a.q('#announcer').textContent,
        marks: () => a.qa('.course-drag-over, .drag-over-top, .drag-over-bottom').length
    };
}
const at = (el, top, height, left = 0, width = 100) => {
    el.getBoundingClientRect = () => ({ top, height, bottom: top + height, left, width, right: left + width });
};

test('every item has a grip that is not a control', () => {
    const a = boot(THREE());
    const grips = a.qa('.drag-handle');
    assert.equal(grips.length, 7);
    assert.ok(grips.every(g => g.getAttribute('aria-hidden') === 'true' && !g.hasAttribute('tabindex') && g.closest('.move-controls')));
});

test('finger: reorder courses, move across semesters, saved and announced', () => {
    const a = touch(THREE());
    a.rearrange();
    const one = a.card('AAA1'), two = a.card('AAA2');
    // Below the middle of the last card: to the end
    at(two, 100, 100);
    a.finger(one, two, 180);
    assert.deepEqual(a.saved()[0], ['Fall 2024', ['AAA2', 'AAA1']]);
    assert.equal(a.announced(), 'Moved AAA1 to position 2 of 2 in Fall 2024');
    // Above the middle of a card in another semester: before it
    at(a.card('BBB1'), 100, 100);
    a.finger(one, a.card('BBB1'), 120);
    assert.deepEqual(a.saved(), [['Fall 2024', ['AAA2']], ['Spring 2024', ['AAA1', 'BBB1']], ['Fall 2023', ['CCC1']]]);
    assert.deepEqual(a.shown(), a.saved());
    assert.equal(a.marks(), 0);
    assert.equal(one.style.opacity, '');
    assert.equal(a.running(), false);
});

test('finger: cards side by side are told apart by left and right', () => {
    const a = touch([S('F', C('AAA1'), C('AAA2'), C('AAA3'))]);
    a.rearrange();
    at(a.q('.courses-container'), 0, 300, 0, 210);
    at(a.card('AAA1'), 100, 100, 0, 100);
    at(a.card('AAA2'), 100, 100, 110, 100);
    at(a.card('AAA3'), 210, 100, 0, 100);
    // The left half of the second card, low down: still before it
    a.finger(a.card('AAA3'), a.card('AAA2'), 190, { clientX: 130 });
    assert.deepEqual(a.saved()[0][1], ['AAA1', 'AAA3', 'AAA2']);
});

test('finger: into an empty semester and onto a collapsed one', () => {
    const a = touch([S('Fall 2024', C('AAA1'), C('AAA2')), S('Spring 2024'), S('Fall 2023', C('CCC1'))], { collapsed: '[false,false,true]' });
    a.rearrange();
    const empty = a.qa('.courses-container')[1];
    a.move(a.card('AAA1'), empty);
    assert.ok(empty.classList.contains('course-drag-over'));
    a.drop(a.card('AAA1'));
    assert.deepEqual(a.saved()[1], ['Spring 2024', ['AAA1']]);

    const header = a.semesterEls()[2].querySelector('.semester-header');
    a.move(a.card('AAA2'), header);
    assert.ok(a.semesterEls()[2].classList.contains('course-drag-over'));
    assert.equal(a.isCollapsed(2), true);
    a.drop(a.card('AAA2'));
    assert.deepEqual(a.saved()[2], ['Fall 2023', ['CCC1', 'AAA2']]);
    assert.equal(a.isCollapsed(2), false);
    assert.equal(a.collapsed(), '[false,false,false]');
    assert.equal(a.announced(), 'Moved AAA2 to position 2 of 2 in Fall 2023');
});

test('finger: semesters collapse while dragged, then reorder', () => {
    const a = touch(THREE(), { collapsed: '[false,true,false]' });
    a.rearrange();
    const [first, , last] = a.semesterEls();
    at(first, 100, 100);
    a.move(last, first, 120);
    assert.deepEqual([0, 1, 2].map(a.isCollapsed), [true, true, true]);
    assert.equal(a.collapsed(), '[false,true,false]');
    assert.ok(first.classList.contains('drag-over-top'));
    a.drop(last, 120);
    assert.deepEqual(a.names(), ['Fall 2023', 'Fall 2024', 'Spring 2024']);
    assert.deepEqual(a.shown(), a.saved());
    assert.deepEqual([0, 1, 2].map(a.isCollapsed), [false, false, true]);
    assert.equal(a.collapsed(), '[false,false,true]');
    assert.equal(a.announced(), 'Moved Fall 2023 to position 1 of 3');
    assert.equal(a.d.body.style.paddingBottom, '');
});

test('finger: cancel, tap and dropping outside change nothing', () => {
    const a = touch(THREE(), { collapsed: '[false,true,false]' });
    a.rearrange();
    const before = a.w.localStorage.getItem('gradeTrackerState');
    const unchanged = () => {
        assert.equal(a.w.localStorage.getItem('gradeTrackerState'), before);
        assert.deepEqual(a.shown().map(s => s[0]), ['Fall 2024', 'Spring 2024', 'Fall 2023']);
        assert.deepEqual([0, 1, 2].map(a.isCollapsed), [false, true, false]);
        assert.equal(a.marks(), 0);
        assert.ok(a.qa('[id^="semester-"], .course-card').every(el => el.style.opacity === ''));
        assert.equal(a.announced(), '');
        assert.equal(a.running(), false);
    };
    for (const end of ['pointercancel', 'lostpointercapture']) {
        for (const item of [a.semesterEls()[2], a.card('AAA1')]) {
            a.move(item, a.semesterEls()[0], 90);
            a.fire(a.grip(item), end, 90);
            a.drop(item);
            unchanged();
        }
    }
    // A tap: no movement to speak of
    const item = a.semesterEls()[2];
    a.fire(a.grip(item), 'pointerdown', 400);
    a.fire(a.grip(item), 'pointermove', 404);
    a.drop(item, 404);
    unchanged();
    a.finger(a.card('AAA1'), a.q('header'));
    unchanged();
    a.finger(item, a.q('header'));
    unchanged();
});

test('finger: only while rearranging, only fingers and pens, only the first one', () => {
    const a = touch(THREE());
    const item = a.card('AAA1');
    const nothing = props => {
        a.move(item, a.qa('.courses-container')[1], 300, props);
        assert.equal(item.style.opacity, '');
        a.drop(item, 300, props);
        assert.deepEqual(a.saved()[0], ['Fall 2024', ['AAA1', 'AAA2']]);
    };
    nothing({});
    a.rearrange();
    nothing({ pointerType: 'mouse' });
    nothing({ isPrimary: false });
    a.finger(item, a.qa('.courses-container')[1], 300, { pointerType: 'pen' });
    assert.deepEqual(a.saved()[0], ['Fall 2024', ['AAA2']]);
});

test('finger: ending rearranging or deleting mid-drag cancels', () => {
    const a = touch(THREE());
    a.rearrange();
    a.move(a.semesterEls()[0], a.semesterEls()[1]);
    a.rearrange();
    assert.deepEqual([0, 1, 2].map(a.isCollapsed), [false, false, false]);
    assert.equal(a.running(), false);
    a.rearrange();
    const item = a.card('AAA1');
    a.move(item, a.qa('.courses-container')[1]);
    item.querySelector('.delete-course-btn').click();
    assert.equal(a.running(), false);
    assert.equal(a.marks(), 0);
    a.q('.notification-undo').click();
    assert.equal(item.style.opacity, '');
    assert.deepEqual(a.saved()[0], ['Fall 2024', ['AAA1', 'AAA2']]);
});

test('finger: the page scrolls near the edges while held still', () => {
    const a = touch(THREE());
    a.rearrange();
    a.move(a.card('AAA1'), a.qa('.courses-container')[1], a.w.innerHeight - 5);
    a.tick();
    a.tick();
    assert.equal(a.scrolls.length, 2);
    assert.ok(a.scrolls.every(y => y > 0));
    a.fire(a.grip(a.card('AAA1')), 'pointermove', 5);
    a.tick();
    assert.ok(a.scrolls.at(-1) < 0);
    a.fire(a.grip(a.card('AAA1')), 'pointermove', 400);
    a.tick();
    assert.equal(a.scrolls.length, 3);
    a.fire(a.grip(a.card('AAA1')), 'pointercancel', 400);
    assert.equal(a.running(), false);
});

test('a long press starts neither a native drag nor a menu', () => {
    const a = touch(THREE());
    a.rearrange();
    const item = a.card('AAA1');
    const start = () => a.fire(item, 'dragstart', 0, { dataTransfer: { setData() {} } });
    a.fire(item.querySelector('.course-name'), 'pointerdown', 0);
    assert.equal(start().defaultPrevented, true);
    a.fire(a.grip(item), 'pointerdown', 0);
    assert.equal(a.fire(item, 'contextmenu', 0).defaultPrevented, true);
    a.drop(item, 0);
    assert.equal(a.fire(item, 'contextmenu', 0).defaultPrevented, false);
    // The mouse still drags natively
    a.fire(item, 'pointerdown', 0, { pointerType: 'mouse' });
    assert.equal(start().defaultPrevented, false);
});

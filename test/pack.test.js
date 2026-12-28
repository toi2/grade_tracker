// Packing the two columns of courses, and dragging between them. jsdom has no layout, so the
// measurements are stood in for. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { layout } from '../js/pack.js';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const WIDTH = 408; // two columns of 200 and a gap of 8

test('each card goes into the column that is free first, the left one on a tie', () => {
    assert.deepEqual(layout([100, 40, 40, 40, 10], 8).map(slot => [slot.column, slot.top]),
        [[0, 0], [1, 0], [1, 48], [1, 96], [0, 108]]);
    assert.deepEqual(layout([40, 40, 40], 8).map(slot => [slot.column, slot.top]), [[0, 0], [1, 0], [0, 48]]);
});

// Course name -> height. Cards are measured where the grid styles put them.
function boot(heights, { wide = true, observer = true } = {}) {
    const vc = new VirtualConsole();
    vc.on('jsdomError', () => {});
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    const observed = [];
    let notify;
    w.matchMedia = query => ({ matches: query.includes('768') && wide, addEventListener() {} });
    if (observer) {
        w.ResizeObserver = class {
            constructor(callback) { notify = callback; }
            observe(element) { observed.push(element); }
        };
    }
    const name = card => card.querySelector('.course-name').value;
    const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
    w.Element.prototype.getBoundingClientRect = function () {
        if (this.matches('.courses-container')) return rect(0, 0, WIDTH, 1000);
        if (!this.matches('.course-card')) return rect(0, 0, 0, 0);
        const container = this.parentNode;
        const height = this.closest('.hidden') ? 0 : heights[name(this)];
        if (!container.classList.contains('packed')) return rect(0, 0, 200, height);
        const tracks = container.style.gridTemplateRows.split(' ').map(parseFloat);
        const top = tracks.slice(0, parseInt(this.style.gridRow, 10) - 1).reduce((a, b) => a + b, 0);
        return rect((this.style.gridColumn - 1) * 208, top, 200, height);
    };
    const courses = Object.keys(heights)
        .map(course => ({ name: course, credits: '3', components: [], manualCGPA: '', bonusMarks: '0', mode: 'detailed' }));
    w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 2, semesters: [{ name: 'Fall 2031', courses }] }));
    initApp({ window: w, storage: w.localStorage });
    const d = w.document;
    const cards = () => [...d.querySelectorAll('.course-card')];
    const card = course => cards().find(element => name(element) === course);
    const container = () => d.querySelector('.courses-container');
    const places = () => cards().map(element => [name(element), element.style.gridColumn, element.getBoundingClientRect().top]);
    const drag = (course, x, y, type = 'dragover') => {
        const event = (kind, target, at = {}) => {
            const made = new w.MouseEvent(kind, { bubbles: true, cancelable: true, ...at });
            Object.defineProperty(made, 'dataTransfer', { value: { setData() {}, effectAllowed: '' } });
            target.dispatchEvent(made);
        };
        event('dragstart', card(course));
        event(type, container(), { clientX: x, clientY: y });
    };
    const order = () => JSON.parse(w.localStorage.getItem('gradeTrackerState')).semesters[0].courses.map(c => c.name);
    const rearrange = () => d.getElementById('toggle-lock-btn').click();
    const slot = () => d.querySelector('.drop-slot');
    return { w, d, heights, observed, card, cards, container, places, drag, order, rearrange, slot, resized: () => notify(observed.map(target => ({ target }))) };
}

const HEIGHTS = () => ({ A: 100, B: 40, C: 40, D: 40 });

test('cards are packed, keep their order in the page, and follow their sizes', () => {
    const a = boot(HEIGHTS());
    assert.equal(a.observed.length, 4);
    assert.ok(a.container().classList.contains('packed'));
    assert.deepEqual(a.places(), [['A', '1', 0], ['B', '2', 0], ['C', '2', 48], ['D', '2', 96]]);
    a.heights.B = 200;
    a.resized();
    assert.deepEqual(a.places(), [['A', '1', 0], ['B', '2', 0], ['C', '1', 108], ['D', '1', 156]]);
});

test('moving and collapsing repack at once', () => {
    const a = boot(HEIGHTS());
    a.rearrange();
    a.card('A').querySelector('.move-down-btn').click();
    assert.deepEqual(a.places(), [['B', '1', 0], ['A', '2', 0], ['C', '1', 48], ['D', '1', 96]]);
    a.d.querySelector('.collapse-btn').click();
    assert.ok(!a.container().classList.contains('packed'));
    assert.equal(a.container().style.gridTemplateRows, '');
    assert.equal(a.cards()[0].style.gridRow, '');
});

test('one column, or no ResizeObserver: the grid is left alone', () => {
    for (const options of [{ wide: false }, { observer: false }]) {
        const a = boot(HEIGHTS(), options);
        assert.ok(!a.container().classList.contains('packed'));
        assert.equal(a.cards()[0].style.gridRow, '');
    }
});

test('dragging in packed columns: the nearest card in the column, and a mark where it will land', () => {
    // Over the top half of C (second column): before C, and into C's place
    let a = boot(HEIGHTS());
    a.rearrange();
    a.drag('D', 300, 55);
    assert.deepEqual([a.slot().style.left, a.slot().style.top, a.slot().style.height], ['208px', '48px', '40px']);
    a.drag('D', 300, 55, 'drop');
    assert.deepEqual(a.order(), ['A', 'B', 'D', 'C']);
    assert.equal(a.slot(), null);

    // Bottom half of B: before the next card
    a = boot(HEIGHTS());
    a.rearrange();
    a.drag('A', 300, 30, 'drop');
    assert.deepEqual(a.order(), ['B', 'A', 'C', 'D']);

    // Empty space under the shorter column is the end, wherever its last card is in the order
    a = boot({ A: 40, B: 100, C: 40, D: 40 });
    a.rearrange();
    a.drag('A', 100, 300);
    const mark = [a.slot().style.left, a.slot().style.top];
    a.drag('A', 100, 300, 'drop');
    assert.deepEqual(a.order(), ['B', 'C', 'D', 'A']);
    assert.deepEqual(mark, [`${(a.card('A').style.gridColumn - 1) * 208}px`, `${a.card('A').getBoundingClientRect().top}px`]);
});

test('the mark is always where the card then is', () => {
    for (const dragged of ['A', 'B', 'C', 'D']) {
        for (const x of [100, 300]) {
            for (let y = 5; y < 260; y += 17) {
                const a = boot({ A: 70, B: 30, C: 90, D: 50 });
                a.rearrange();
                a.drag(dragged, x, y);
                const mark = a.slot() && [a.slot().style.left, a.slot().style.top];
                a.drag(dragged, x, y, 'drop');
                const card = a.card(dragged);
                assert.deepEqual(mark, [`${(card.style.gridColumn - 1) * 208}px`, `${card.getBoundingClientRect().top}px`], `${dragged} ${x} ${y}`);
            }
        }
    }
});

// An editable grading scale: validation, maths, saved data and the dialog. All courses are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import {
    averageCGPA, courseResult, formatPoints, gradeFor, GRADE_SCALE, maxPoints, targetNeed, validateScale
} from '../js/grades.js';
import { planNeed, trendPoints } from '../js/planner.js';
import { createStore, exportText, MESSAGES, parseData, STORAGE_KEY, UNREADABLE_KEY } from '../js/store.js';
import { PLANNER_KEY } from '../js/insights.js';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
console.error = () => {};

const FIVE = [[80, 'A', 5, true], [65, 'B', 4, false], [50, 'C', 3, false]];
const TEN = [[90, 'O', 10, false], [75, 'E', 8.5, false], [40, 'P', 4, true]];

const quick = (cgpa, credits = '3') => ({ name: '', credits, components: [], manualCGPA: String(cgpa), bonusMarks: '0', mode: 'quick' });
const part = (score, outOf, weight) => ({ name: '', score, outOf, weight });
const detailed = (components, bonusMarks = '0') => ({ name: '', credits: '3', components, manualCGPA: '', bonusMarks, mode: 'detailed' });

test('validation: a good scale comes back sorted, with trimmed letters', () => {
    const { errors, scale } = validateScale([[50, ' C ', 3, false], [80, 'A', 5, true], [65, 'B', 4, false]]);
    assert.deepEqual(errors, []);
    assert.deepEqual(scale, FIVE);
    for (const good of [GRADE_SCALE, FIVE, TEN, [[100, 'Pass!', 100, false]], [[0.5, 'P', 1, true]], [[90, 'A', 4, false], [90, 'B', 3, true]],
        Array.from({ length: 20 }, (unused, i) => [95 - i * 4, `g${i}`, 20 - i, false])]) {
        assert.notEqual(validateScale(good).scale, null, JSON.stringify(good));
    }
});

test('validation: every rule, with the rows and field at fault', () => {
    const fails = (rows, pattern, field, at) => {
        const { errors, scale } = validateScale(rows);
        assert.equal(scale, null, JSON.stringify(rows));
        const error = errors.find(item => pattern.test(item.message));
        assert.ok(error, `${JSON.stringify(rows)}: ${errors.map(e => e.message)}`);
        if (field !== undefined) assert.deepEqual([error.field, [...error.rows].sort()], [field, at]);
    };
    fails([], /at least one/);
    fails(Array.from({ length: 21 }, (unused, i) => [99 - i, `g${i}`, 30 - i, false]), /at most 20/);
    fails([[50, '  ', 1, false]], /needs a letter/, 1, [0]);
    fails([[50, 'ABCDEF', 1, false]], /at most 5/, 1, [0]);
    fails([[50, ' f ', 1, false]], /lowest row/, 1, [0]);
    fails([[80, 'a', 2, false], [50, 'A', 1, false]], /only once/, 1, [0, 1]);
    for (const bad of [0, -1, 100.5, NaN, Infinity]) fails([[bad, 'A', 4, false]], /above 0 and at most 100/, 0, [0]);
    for (const bad of [-0.1, 101, NaN, Infinity]) fails([[50, 'A', bad, false]], /from 0 to 100/, 2, [0]);
    fails([[80, 'A', 0, false], [50, 'B', 0, false]], /above 0\./, 2, [0, 1]);
    fails([[50, 'B', 4, false], [80, 'A', 3, false]], /fewer points/, 2, [0, 1]);
    fails([[80, 'A', 4, false], [80, 'B', 3, false]], /same mark/, 0, [0, 1]);
    fails([[80, 'A', 4, true], [79.5, 'B', 3, false]], /same mark/, 0, [0, 1]);
    fails([[80.2, 'A', 4, true], [80, 'B', 3, false]], /same mark/, 0, [0, 1]);
    for (const bad of [null, {}, 'x', [1], [[50, 'A', 4]], [['50', 'A', 4, false]], [[50, 5, 4, false]], [[50, 'A', '4', false]], [[50, 'A', 4, 1]]]) {
        fails(bad, /expected form/);
    }
});

test('maths follows the scale', () => {
    assert.equal(maxPoints(), 4);
    assert.equal(maxPoints(TEN), 10);
    assert.deepEqual([4, 5, 3.7, 4.33, 8.5, 10].map(formatPoints), ['4.0', '5.0', '3.7', '4.33', '8.5', '10.0']);
    assert.deepEqual(gradeFor(79.5, FIVE), { letter: 'A', points: 5 });
    assert.deepEqual(gradeFor(64.9, FIVE), { letter: 'C', points: 3 });
    assert.deepEqual(gradeFor(49.9, FIVE), { letter: 'F', points: 0 });
    assert.deepEqual(courseResult(detailed([part('92', '100', '100')]), TEN), { percent: 92, letter: 'O', cgpa: 10 });
    for (const [scale, top] of [[FIVE, 5], [TEN, 10]]) {
        assert.equal(courseResult(quick(top), scale).cgpa, top);
        assert.equal(courseResult(quick(top + 0.01), scale).cgpa, null);
        assert.equal(averageCGPA([quick(top), quick(top + 1)], scale), top);
        assert.equal(planNeed({ credits: 3, points: 3 * (top - 1) }, top - 0.5, 3, scale).need, top);
        assert.deepEqual(planNeed({ credits: 3, points: 3 }, top, 3, scale), { status: 'impossible', max: (top + 1) / 2 });
        assert.equal(trendPoints([{ name: 'F', courses: [quick(top)] }], scale)[0].gpa, top);
    }
    assert.equal(courseResult(quick(5)).cgpa, null);
    const need = targetNeed(detailed([part('60', '100', '50'), part('', '50', '50')]), 'B', FIVE);
    assert.deepEqual([need.status, need.need, need.marks.score], ['needed', 70, 35]);
});

test('property: with random valid scales, the shown need gives the grade and less than the exact need does not', () => {
    let seed = 11;
    const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let needed = 0, checked = 0;
    for (let run = 0; run < 6000; run++) {
        const rows = [];
        let cutOff = 1000 - random(100), points = 40 + random(900);
        for (let i = 1 + random(8); i > 0 && cutOff > 6; i--) {
            rows.push([cutOff / 10, `g${rows.length}`, points / 10, random(2) === 0]);
            cutOff -= 6 + random(150);
            points = Math.max(0, points - random(60));
        }
        const { scale } = validateScale([...rows].reverse());
        assert.ok(scale, JSON.stringify(rows));
        checked++;

        const components = [];
        let left = 100;
        for (let i = random(4); i > 0 && left > 0; i--) {
            const weight = Math.min(left, (1 + random(600)) / 10);
            left = Math.round((left - weight) * 10) / 10;
            const outOf = [5, 10, 30, 40, 100, 7.5][random(6)];
            components.push(part(random(3) > 0 ? String(random(outOf * 2 + 1) / 2) : '', String(outOf), String(weight)));
        }
        const bonusMarks = String(random(4) ? 0 : random(11) / 2);
        const target = scale[random(scale.length)][1];
        const subject = detailed(components, bonusMarks);
        const answer = targetNeed(subject, target, scale);
        if (answer.status !== 'needed') continue;
        needed++;

        const meets = percentOf => {
            const typed = c => String(Number(percentOf(c).toFixed(10)));
            const filled = components.map(c => c.score === '' ? { ...c, score: typed(c) } : c);
            if (answer.missing) filled.push(part(String(percentOf({ outOf: '100' })), '100', String(answer.missing)));
            const { letter } = courseResult({ ...subject, components: filled }, scale);
            const rank = scale.findIndex(row => row[1] === letter);
            return rank !== -1 && rank <= scale.findIndex(row => row[1] === target);
        };
        const label = JSON.stringify({ scale, components, bonusMarks, target, answer });
        assert.ok(meets(c => answer.need * Number(c.outOf) / 100), label);
        assert.ok(answer.need - answer.exact < 0.1 + 1e-6, label);
        if (answer.exact > 0.2) assert.ok(!meets(c => (answer.exact - 0.2) * Number(c.outOf) / 100), label);
        if (answer.marks) assert.ok(meets(() => answer.marks.score), label);
    }
    assert.ok(checked === 6000 && needed > 1000, String(needed));
});

const memory = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};
const SEM = [{ name: 'F', courses: [quick(3)] }];

test('saved data: a custom scale makes version 3 and round trips; the default is not written', () => {
    const storage = memory();
    const store = createStore(storage);
    const saved = () => JSON.parse(storage.data.get(STORAGE_KEY));
    store.save(SEM, FIVE);
    assert.deepEqual([saved().version, saved().scale], [3, FIVE]);
    assert.deepEqual(store.load().scale, FIVE);
    assert.deepEqual(parseData(exportText(SEM, TEN)).scale, TEN);
    store.save(SEM, structuredClone(GRADE_SCALE));
    assert.deepEqual([saved().version, 'scale' in saved()], [2, false]);
    assert.equal(store.load().scale, GRADE_SCALE);
    assert.equal(parseData('[]').scale, GRADE_SCALE);
    // A version 2 document that was edited by hand
    assert.deepEqual(parseData(JSON.stringify({ version: 2, scale: FIVE, semesters: [] })).scale, FIVE);
});

test('saved data: a malformed scale is invalid, and unreadable data is copied aside', () => {
    for (const scale of [{}, 'x', 5, [], [[50, 'A', 4]], [[50, 'F', 4, false]], [['50', 'A', 4, false]], [[50, 'A', 0, false]]]) {
        for (const version of [2, 3]) {
            assert.throws(() => parseData(JSON.stringify({ version, scale, semesters: [] })), undefined, JSON.stringify(scale));
        }
    }
    const bad = '{"version":3,"scale":[],"semesters":[]}';
    const storage = memory({ [STORAGE_KEY]: bad });
    assert.equal(createStore(storage).load().error, MESSAGES.unreadable);
    assert.equal(storage.data.get(UNREADABLE_KEY), bad);
});

test('saved data: the version 1 backup still happens when the first save is version 3', () => {
    const v1 = '[{"name":"F","courses":[]}]';
    const storage = memory({ [STORAGE_KEY]: v1 });
    createStore(storage).save([], FIVE);
    assert.equal(storage.data.get('gradeTrackerState_backup_v1'), v1);
});

function boot({ semesters = [], scale, planner } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    // jsdom has no modal dialogs
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.confirm = message => { w.asked = message; return true; };
    w.localStorage.setItem('gradeTrackerState', exportText(semesters, scale));
    if (planner) w.localStorage.setItem(PLANNER_KEY, planner);
    const charts = [];
    const Chart = class {
        constructor(context, config) {
            Object.assign(this, config);
            if (config.type === 'line') charts.push(this);
        }
        update() {}
        destroy() {}
    };
    initApp({ window: w, storage: w.localStorage, Chart });

    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const set = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
    const rows = () => qa('.scale-row');
    const inputs = i => [...rows()[i].querySelectorAll('input')];
    return {
        w, q, qa, errs, set, rows, inputs, charts,
        stored: () => JSON.parse(w.localStorage.getItem('gradeTrackerState')),
        open: () => q('#scale-btn').click(),
        status: () => q('.scale-dialog [role="status"]').textContent,
        save: () => q('.scale-save').click(),
        // Replace every row of the open dialog
        type: scale => {
            rows().forEach(row => row.querySelector('.scale-delete').click());
            scale.forEach(([cutOff, letter, points, roundsUp], i) => {
                q('.scale-add').click();
                const [l, c, p, r] = inputs(i);
                set(l, letter);
                set(c, String(cutOff));
                set(p, String(points));
                if (r.checked !== roundsUp) r.click();
            });
        },
        imp: async text => {
            const file = q('#import-file');
            Object.defineProperty(file, 'files', { value: [new w.File([text], 'x.json')], configurable: true });
            file.dispatchEvent(new w.Event('change'));
            await new Promise(resolve => setTimeout(resolve, 80));
        }
    };
}

const TRACKER = () => [
    { name: 'Fall 2031', courses: [quick(4), detailed([part('82', '100', '100')])] },
    { name: 'Spring 2031', courses: [quick(3)] }
];

test('dialog: the current scale, with every control named', () => {
    const a = boot();
    a.open();
    assert.ok(a.q('.scale-dialog').open);
    assert.equal(a.q(`#${a.q('.scale-dialog').getAttribute('aria-labelledby')}`).textContent, 'Grading scale');
    assert.match(a.q('.scale-dialog').textContent, /below the lowest row is an F with 0 points/);
    assert.match(a.q('.scale-dialog').textContent, /not converted/);
    assert.equal(a.rows().length, 12);
    assert.deepEqual(a.inputs(0).map(i => i.type === 'checkbox' ? i.checked : i.value), ['A+', '97', '4', false]);
    assert.deepEqual(a.inputs(1).map(i => i.getAttribute('aria-label')),
        ['Grade letter, row 2', 'Minimum %, grade A', 'Points, grade A', 'Rounds up, grade A']);
    assert.equal(a.rows()[1].querySelector('.scale-delete').getAttribute('aria-label'), 'Delete grade A');
    a.q('.scale-add').click();
    assert.equal(a.w.document.activeElement, a.inputs(12)[0]);
    assert.equal(a.rows()[12].querySelector('.scale-delete').getAttribute('aria-label'), 'Delete row 13');
    assert.equal(a.status(), '', 'no complaints before Save');
    assert.deepEqual(a.qa('.scale-dialog input, .scale-dialog button').filter(el => !(el.getAttribute('aria-label') || el.textContent.trim())), []);
    assert.ok(a.qa('.scale-dialog input[type="number"]').every(i => i.getAttribute('inputmode') === 'decimal'));
    assert.ok(a.qa('.scale-dialog [id]').every(el => !el.id.startsWith('semester-')));
});

test('dialog: problems are shown and marked, and nothing is saved', () => {
    const a = boot({ semesters: TRACKER() });
    const before = JSON.stringify(a.stored());
    a.open();
    a.type([[80, 'A', 3, false], [60, 'a', 4, false]]);
    a.save();
    assert.ok(a.q('.scale-dialog').open);
    assert.match(a.status(), /only once/);
    assert.equal(a.inputs(0)[0].getAttribute('aria-invalid'), 'true');
    assert.equal(a.inputs(1)[0].getAttribute('aria-invalid'), 'true');
    assert.equal(a.w.document.activeElement, a.inputs(0)[0]);
    a.set(a.inputs(1)[0], 'B');
    assert.match(a.status(), /fewer points/);
    assert.equal(a.inputs(1)[0].getAttribute('aria-invalid'), 'false');
    assert.equal(a.inputs(1)[2].getAttribute('aria-invalid'), 'true');
    a.set(a.inputs(0)[1], '');
    assert.match(a.status(), /above 0/);
    assert.equal(JSON.stringify(a.stored()), before);
    a.q('.scale-dialog .sheet-cancel').click();
    assert.equal(a.q('.scale-dialog'), null);
    assert.equal(JSON.stringify(a.stored()), before);
});

test('dialog: saving recalculates, saves and can be undone; unchanged Save does nothing', () => {
    const a = boot({ semesters: TRACKER() });
    const overall = () => a.q('#overall-cgpa').textContent;
    const target = () => a.qa('.target-grade')[1];
    target().value = 'B+';
    target().dispatchEvent(new a.w.Event('change', { bubbles: true }));
    a.open();
    a.save();
    assert.equal(a.q('#notification').textContent, '');
    assert.equal(overall(), '3.43');

    a.open();
    a.type([...FIVE].reverse());
    a.save();
    assert.deepEqual([a.stored().version, a.stored().scale], [4, FIVE]); // 4 because B+ was chosen above
    assert.equal(overall(), '4.00'); // 4, 5 and 3
    assert.equal(a.qa('.grade-display-letter')[1].textContent, 'A');
    assert.equal(a.qa('.grade-display-cgpa')[1].textContent, '5.0');
    assert.deepEqual([...target().options].map(o => o.textContent), ['A', 'B', 'C']);
    assert.equal(target().value, 'A', 'B+ is gone: the default');
    assert.equal(a.qa('.manual-cgpa-input')[0].max, '5');
    assert.equal(a.qa('.quick-max')[0].textContent, '/ 5.0');
    assert.equal(a.q('#planner-goal').max, '5');
    a.q('.add-course-btn').click();
    assert.equal(a.qa('.target-grade')[2].value, 'A');

    a.q('.delete-course-btn').click(); // replaces the message, so save again to get Undo
    a.q('.notification-undo').click();
    a.open();
    a.type(TEN);
    a.save();
    assert.equal(a.q('#notification').textContent, 'Grading scale savedUndo');
    a.q('.notification-undo').click();
    assert.deepEqual(a.stored().scale, FIVE);
    assert.equal(a.qa('.quick-max')[0].textContent, '/ 5.0');

    a.open();
    a.q('.scale-reset').click();
    assert.equal(a.rows().length, 12);
    a.save();
    assert.equal(a.stored().version, 4);
    assert.equal(a.stored().semesters.flatMap(s => s.courses).filter(c => c.target).length, 1, 'only the chosen one');
    assert.equal(overall(), '3.43');
    assert.deepEqual(a.errs, []);
});

test('dialog: undo brings back the chosen targets; A is preferred as a fallback', () => {
    const a = boot({ semesters: TRACKER() });
    const target = () => a.qa('.target-grade')[1];
    target().value = 'B+';
    a.qa('.target-grade')[1].dispatchEvent(new a.w.Event('change', { bubbles: true }));
    a.open();
    a.rows()[3].querySelector('.scale-delete').click(); // B+
    a.save();
    assert.equal(target().value, 'A');
    a.q('.notification-undo').click();
    assert.equal(target().value, 'B+');
    a.open();
    a.type([[90, 'P', 4, false], [70, 'Q', 3, false], [50, 'R', 2, false]]);
    a.save();
    assert.equal(target().value, 'Q', 'no A: the second row');
    a.open();
    a.type([[50, 'S', 1, false]]);
    a.save();
    assert.equal(target().value, 'S');
});

test('dialog: letters are plain text everywhere', () => {
    const a = boot({ semesters: TRACKER() });
    a.open();
    a.type([[50, '<i>', 4, false]]);
    a.save();
    assert.equal(a.qa('.target-grade option')[0].textContent, '<i>');
    assert.equal(a.qa('.grade-display-letter')[1].textContent, '<i>');
    assert.equal(a.qa('main i:not(.fas)').length, 0);
});

test('dialog: says how many typed-in grade points would stop counting, before Save', () => {
    const a = boot({ semesters: TRACKER() });
    a.open();
    a.type([[50, 'A', 3.5, false]]);
    assert.equal(a.status(), '1 typed-in grade point is above the new maximum of 3.5 and will not count.');
    a.set(a.inputs(0)[2], '2');
    assert.equal(a.status(), '2 typed-in grade points are above the new maximum of 2 and will not count.');
    a.set(a.inputs(0)[2], '4');
    assert.equal(a.status(), '');
});

test('planner and chart use the maximum, 5 and 10', () => {
    for (const [scale, top, step] of [[FIVE, 5, 0.5], [TEN, 10, 1], [GRADE_SCALE, 4, 0.5]]) {
        const semesters = [{ name: 'Spring 2031', courses: [quick(top - 1)] }, { name: 'Fall 2031', courses: [quick(top)] }];
        const a = boot({ semesters, scale, planner: JSON.stringify({ goal: String(top), credits: '6' }) });
        assert.equal(a.q('#planner-goal').value, String(top), 'the saved goal is restored');
        assert.equal(a.q('#planner-result').textContent,
            `${top.toFixed(2)} is not possible over your next 6 credits: even ${top.toFixed(2)} on all of them would only take you to ${(top - 0.25).toFixed(2)}.`);
        a.set(a.q('#planner-goal'), String(top + 1));
        assert.equal(a.q('#planner-result').textContent, `Enter a goal CGPA from 0 to ${top}.`);
        const { y } = a.charts[0].options.scales;
        assert.equal(y.max, top);
        assert.equal(y.ticks.stepSize, step);
        assert.ok(y.min >= 0 && y.min < top - 1 && Number.isInteger(y.min / step), String(y.min));
    }
    // A change of scale moves the axis of the chart already drawn
    const a = boot({ semesters: TRACKER() });
    a.open();
    a.type(TEN);
    a.save();
    assert.equal(a.charts.length, 1);
    assert.equal(a.charts[0].options.scales.y.max, 10);
});

test('import replaces the scale and says so; undo restores both; export includes it', async () => {
    const a = boot({ semesters: TRACKER() });
    await a.imp(exportText([{ name: 'Fall 2040', courses: [quick(9)] }], TEN));
    assert.match(a.w.asked, /all semesters and the grading scale/);
    assert.match(a.q('#notification').textContent, /grading scale is now the one in the file/);
    assert.deepEqual(a.stored().scale, TEN);
    assert.equal(a.q('#overall-cgpa').textContent, '9.00');
    a.q('.notification-undo').click();
    assert.equal(a.stored().scale, undefined);
    assert.equal(a.q('#overall-cgpa').textContent, '3.43');

    // A file without a scale means the standard one
    await a.imp(exportText([], TEN));
    await a.imp('{"version":2,"semesters":[]}');
    assert.match(a.q('#notification').textContent, /now the BRAC University one/);
    assert.equal(a.stored().version, 2);
    await a.imp('{"version":2,"semesters":[]}');
    assert.equal(a.q('#notification').textContent, 'Data imported successfullyUndo');

    // A custom scale alone can still be exported
    await a.imp(exportText([], FIVE));
    let href;
    a.w.HTMLAnchorElement.prototype.click = function () { href = this.getAttribute('href'); };
    a.q('#export-btn').click();
    assert.deepEqual(parseData(decodeURIComponent(href.slice(href.indexOf(',') + 1))).scale, FIVE);
});

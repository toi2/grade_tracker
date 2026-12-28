// The planner and trend boxes on the page. All courses and semesters are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import { PLANNER_KEY } from '../js/insights.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const C = (name, cgpa, credits = '3') => ({ name, credits, components: [], manualCGPA: cgpa, bonusMarks: '0', mode: 'quick' });
const S = (name, ...courses) => ({ name, courses });
const TWO = [S('Fall 2031', C('B', '4')), S('Spring 2031', C('A', '3'))];

function boot(semesters, { chart = true, planner, blocked = false, reducedMotion = false } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    w.matchMedia = () => ({ matches: reducedMotion });
    if (semesters) w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 2, semesters }));
    if (planner !== undefined) w.localStorage.setItem(PLANNER_KEY, planner);
    const charts = [];
    const Chart = class {
        constructor(context, config) {
            Object.assign(this, config, { updates: 0 });
            if (config.type === 'line') charts.push(this);
        }
        update() { this.updates++; }
        destroy() { this.destroyed = true; }
    };
    let writes = 0;
    const storage = {
        getItem: k => w.localStorage.getItem(k),
        setItem: (k, v) => {
            if (blocked && k === PLANNER_KEY) throw new Error('blocked');
            if (k === 'gradeTrackerState') writes++;
            w.localStorage.setItem(k, v);
        }
    };
    initApp({ window: w, storage, Chart: chart ? Chart : undefined });

    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const set = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
    return {
        w, q, qa, errs, charts, set,
        writes: () => writes,
        plan: (goal, credits) => {
            set(q('#planner-goal'), goal);
            set(q('#planner-credits'), credits);
            return q('#planner-result').textContent;
        },
        hidden: id => q(`#${id}`).classList.contains('hidden'),
        rows: () => qa('#trend-rows tr').map(row => [...row.children].map(cell => cell.textContent))
    };
}

test('hidden without semesters; shown, closed and labelled with them', () => {
    assert.equal(boot().hidden('insights'), true);
    const a = boot([S('New Semester')]);
    assert.equal(a.hidden('insights'), false);
    assert.deepEqual(a.qa('.insight-card').map(card => card.open), [true, false, false, false]);
    assert.equal(a.q('#planner-result').getAttribute('aria-live'), 'polite');
    assert.equal(a.q('#trend-counted').textContent, 'Credits counted: 0');
    assert.equal(a.q('#trend-note').textContent, 'The chart appears once 2 semesters have graded courses.');
    assert.equal(a.hidden('trend-table'), true);
    a.q('.delete-semester-btn').click();
    assert.equal(a.hidden('insights'), true);
    a.q('.notification-undo').click();
    assert.equal(a.hidden('insights'), false);
    assert.deepEqual(a.errs, []);
});

test('planner: every sentence', () => {
    const a = boot(TWO);
    assert.equal(a.q('#planner-result').textContent, 'Enter a goal CGPA from 0 to 4 and the credits you still have to take.');
    assert.equal(a.plan('5', '6'), 'Enter a goal CGPA from 0 to 4.');
    assert.equal(a.plan('3.8', '0'), 'Enter the credits you still have to take (more than 0).');
    assert.equal(a.plan('3.6', '6'), 'You need an average of 3.70 over your next 6 credits to reach 3.60.');
    assert.equal(a.plan('3.5', '1'), 'You need an average of 3.50 over your next 1 credit to reach 3.50.');
    assert.equal(a.plan('3.9', '3'), '3.90 is not possible over your next 3 credits: even 4.00 on all of them would only take you to 3.66.');
    assert.equal(a.plan('1', '3'), 'You are already safe: even 0.00 over your next 3 credits keeps you at 1.00 or higher.');
    assert.equal(a.q('#planner-basis').textContent,
        'Based on your overall CGPA of 3.50 over 6 credits, including estimates for courses still in progress.');

    const b = boot([S('New Semester')]);
    assert.equal(b.plan('3.805', '60'), 'You need an average of 3.81 over your next 60 credits to reach 3.805.');
    assert.equal(b.q('#planner-basis').textContent, 'No course has a grade yet, so your goal is the average you need.');
});

test('planner: remembered in its own key, without saving the grades', () => {
    const a = boot(TWO);
    const before = a.w.localStorage.getItem('gradeTrackerState');
    a.plan('3.6', '6');
    assert.equal(a.writes(), 0);
    assert.equal(a.w.localStorage.getItem('gradeTrackerState'), before);
    const saved = a.w.localStorage.getItem(PLANNER_KEY);
    assert.deepEqual(JSON.parse(saved), { goal: '3.6', credits: '6' });
    assert.equal(boot(TWO, { planner: saved }).q('#planner-result').textContent,
        'You need an average of 3.70 over your next 6 credits to reach 3.60.');
    for (const bad of ['oops', 'null', '7', '{"goal":"9","credits":"-1"}', '{"goal":3,"credits":{}}']) {
        const b = boot(TWO, { planner: bad });
        assert.equal(b.q('#planner-goal').value, '', bad);
        assert.equal(b.q('#planner-credits').value, '', bad);
        assert.deepEqual(b.errs, []);
    }
    const c = boot(TWO, { blocked: true });
    assert.match(c.plan('3.6', '6'), /^You need/);
    assert.equal(c.q('.notification.show'), null);
    assert.deepEqual(c.errs, []);
});

test('trend: one chart, updated as marks change and after delete and undo', () => {
    const a = boot(TWO);
    assert.equal(a.charts.length, 1);
    const [chart] = a.charts;
    assert.deepEqual(chart.data.labels, ['Sp 31', 'Fa 31']);
    assert.deepEqual(chart.data.datasets.map(d => d.data), [[3, 3.5], [3, 4]]);
    assert.equal(chart.options.animation, undefined);
    assert.equal(chart.options.scales.y.min, 2.5);
    assert.deepEqual(a.rows(), [['Spring 2031', '3.00', '3', '3.00', '3'], ['Fall 2031', '4.00', '3', '3.50', '6']]);
    const tooltip = chart.options.plugins.tooltip.callbacks;
    assert.equal(tooltip.title([{ dataIndex: 1 }]), 'Fall 2031');
    assert.equal(tooltip.label({ dataIndex: 1, datasetIndex: 0 }), 'Overall CGPA: 3.50 (6 credits)');
    assert.equal(tooltip.label({ dataIndex: 1, datasetIndex: 1 }), 'Semester GPA: 4.00 (3 credits)');

    const input = a.q('.manual-cgpa-input');
    input.focus();
    a.set(input, '2');
    assert.equal(a.w.document.activeElement, input);
    assert.deepEqual(chart.data.datasets[0].data, [3, 2.5]);
    assert.equal(chart.options.scales.y.min, 1.5);

    a.q('.delete-semester-btn').click();
    assert.equal(a.hidden('trend-figure'), true);
    assert.equal(a.rows().length, 1);
    a.q('.notification-undo').click();
    assert.equal(a.hidden('trend-figure'), false);
    a.q('#sort-btn').click();
    assert.equal(a.charts.length, 1);
    assert.ok(chart.updates >= 2);
    assert.equal(a.rows().at(-1)[3], a.q('#overall-cgpa').textContent);
    assert.deepEqual(a.errs, []);
});

test('trend: names are plain text; reduced motion; no chart library leaves the table', () => {
    const named = [S('<img src=x>', C('B', '4')), S('Spring 2031', C('A', '3'))];
    const a = boot(named, { reducedMotion: true });
    assert.equal(a.charts[0].options.animation, false);
    assert.equal(a.q('#insights img'), null);
    assert.equal(a.rows()[1][0], '<img src=x>');

    const b = boot(named, { chart: false });
    assert.equal(b.hidden('trend-figure'), true);
    assert.equal(b.q('#trend-table').open, true);
    assert.equal(b.q('#trend-note').textContent, 'The chart could not be loaded. The numbers are in the table below.');
    assert.equal(b.rows().length, 2);
    assert.deepEqual(b.errs, []);
});

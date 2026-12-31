// The header's menus, the light theme, the printable summary and "Report a problem".
// All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import { resolveTheme, THEME_KEY } from '../js/theme.js';
import { summaryOf } from '../js/print.js';
import { ISSUES_URL } from '../js/report-dialog.js';

console.error = () => {};

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('styles.css');

const part = (name, score = '', outOf = '100', weight = '') => ({ name, score, outOf, weight, group: 'other', due: '' });
const course = (name, components = [], o = {}) =>
    ({ name, credits: '3', components, manualCGPA: '', bonusMarks: '0', mode: 'detailed', ...o });
const quick = (name, points, o = {}) => course(name, [], { manualCGPA: points, mode: 'quick', ...o });
const S = (name, ...courses) => ({ name, courses });

function boot(semesters, { items = {}, blocked = false, prefersLight = false } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    const printed = [];
    w.print = () => printed.push(w.document.querySelector('#print-summary').textContent);
    const media = { matches: prefersLight, listeners: [], addEventListener(type, f) { this.listeners.push(f); } };
    w.matchMedia = query => query.includes('color-scheme') ? media : { matches: false };
    // Stands in for the stylesheet: says which theme a colour was asked for in
    w.getComputedStyle = () => ({
        getPropertyValue: name => `${w.document.documentElement.dataset.theme ?? 'dark'}${name}`
    });
    if (semesters) w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 4, semesters }));
    Object.entries(items).forEach(([key, value]) => w.localStorage.setItem(key, value));
    const storage = blocked
        ? { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } }
        : w.localStorage;
    const charts = [];
    const Chart = class {
        constructor(context, config) {
            this.data = config.data;
            this.options = config.options;
            this.type = config.type;
            charts.push(this);
        }
        update() {}
        destroy() {}
    };
    initApp({ window: w, storage, Chart, now: () => new Date(2031, 2, 1, 12) });
    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const choose = value => {
        q('#theme-select').value = value;
        q('#theme-select').dispatchEvent(new w.Event('change', { bubbles: true }));
    };
    return { w, q, qa, errs, charts, printed, media, choose, theme: () => w.document.documentElement.dataset.theme ?? 'dark' };
}

// ---- Header ----

test('header: three buttons, the rest in two menus', () => {
    const a = boot([S('Spring 2031', quick('XYZ101', '3.0'))]);
    assert.deepEqual(a.qa('.toolbar > button, .toolbar > .menu-wrap > button').map(b => b.id),
        ['import-menu-btn', 'whatif-btn', 'main-menu-btn']);
    assert.deepEqual(a.qa('#import-menu button').map(b => b.id), ['import-sheet-btn', 'connect-sync-btn', 'import-preconnect-btn', 'import-btn']);
    assert.deepEqual(a.qa('#main-menu button, #main-menu select').map(b => b.id), ['toggle-lock-btn', 'sort-btn',
        'collapse-all-btn', 'scale-btn', 'theme-select', 'export-btn', 'print-btn', 'report-btn']);
    assert.deepEqual(a.qa('.toolbar .btn-primary'), []);
});

test('header: with nothing yet, the two ways to start are in the empty state, once each', () => {
    const a = boot();
    const empty = a.q('.empty-state');
    assert.ok(empty.contains(a.q('#import-menu-btn')) && empty.contains(a.q('#add-semester-btn')));
    assert.equal(a.qa('#import-menu-btn, #add-semester-btn').length, 2);
    assert.ok(a.q('#list-tools').classList.contains('hidden'));
    a.q('#add-semester-btn').focus();
    a.q('#add-semester-btn').click();
    assert.equal(a.q('.empty-state'), null);
    assert.equal(a.q('#import-menu-wrap').parentNode, a.q('.toolbar'));
    assert.equal(a.w.document.activeElement, a.q('#add-semester-btn'));
    assert.ok(!a.q('#list-tools').classList.contains('hidden'));
    a.q('.delete-semester-btn').click();
    assert.ok(a.q('.empty-state').contains(a.q('#import-menu-btn')));
});

test('header: the rearranging bar is the way out, and is the loud button', () => {
    const a = boot([S('Spring 2031', quick('XYZ101', '3.0'))]);
    const bar = a.q('#rearrange-bar');
    assert.ok(bar.classList.contains('hidden'));
    a.q('#toggle-lock-btn').click();
    assert.ok(!bar.classList.contains('hidden'));
    assert.ok(a.q('#rearrange-done').classList.contains('btn-primary'));
    a.q('#rearrange-done').click();
    assert.ok(bar.classList.contains('hidden'));
    assert.ok(!a.q('#semesters-container').classList.contains('rearranging'));
    assert.equal(a.w.document.activeElement, a.q('#main-menu-btn'));
});

// ---- Theme ----

test('theme: dark unless chosen otherwise', () => {
    assert.equal(resolveTheme(undefined, true), 'dark');
    assert.equal(resolveTheme('dark', true), 'dark');
    assert.equal(resolveTheme('light', false), 'light');
    assert.equal(resolveTheme('device', true), 'light');
    assert.equal(resolveTheme('device', false), 'dark');
});

test('theme: the choice is applied, stored apart from the grades, and redraws the charts', () => {
    const semesters = [
        S('Spring 2031', course('XYZ101', [part('Final', '90', '100', '100')])),
        S('Fall 2031', course('XYZ102', [part('Final', '80', '100', '100')]))
    ];
    const a = boot(semesters);
    const grades = a.w.localStorage.getItem('gradeTrackerState');
    const meta = () => a.q('meta[name="theme-color"]').content;
    const [doughnut] = a.charts.filter(chart => chart.type === 'doughnut');
    const line = a.charts.find(chart => chart.type === 'line');
    assert.equal(a.q('#theme-select').value, 'dark');
    assert.deepEqual([a.theme(), meta()], ['dark', '#0a0a0a']);
    assert.equal(line.data.datasets[0].borderColor, 'dark--chart-overall');

    a.choose('light');
    assert.deepEqual([a.theme(), meta()], ['light', '#f4f4f5']);
    assert.equal(a.w.localStorage.getItem(THEME_KEY), 'light');
    assert.equal(a.w.localStorage.getItem('gradeTrackerState'), grades);
    assert.equal(doughnut.data.datasets[0].borderColor, 'light--panel');
    assert.deepEqual(doughnut.data.datasets[0].backgroundColor, ['light--group-other']);
    assert.equal(line.data.datasets[0].borderColor, 'light--chart-overall');
    assert.equal(line.data.datasets[1].backgroundColor, 'light--chart-gpa');
    assert.equal(line.options.scales.x.ticks.color, 'light--chart-text');
    assert.equal(line.options.scales.y.grid.color, 'light--chart-grid');

    a.choose('dark');
    assert.deepEqual([a.theme(), meta()], ['dark', '#0a0a0a']);
    assert.equal(line.options.scales.y.grid.color, 'dark--chart-grid');
    assert.deepEqual(a.errs, []);
});

test('theme: Match device follows the device, and other choices do not', () => {
    const a = boot(null, { items: { [THEME_KEY]: 'device' }, prefersLight: true });
    const change = light => { a.media.matches = light; a.media.listeners.forEach(f => f()); };
    assert.equal(a.q('#theme-select').value, 'device');
    assert.equal(a.theme(), 'light');
    change(false);
    assert.equal(a.theme(), 'dark');
    a.choose('dark');
    change(true);
    assert.equal(a.theme(), 'dark');
});

test('theme: still works with storage blocked, and ignores a bad stored value', () => {
    const a = boot(null, { blocked: true });
    a.choose('light');
    assert.equal(a.theme(), 'light');
    const b = boot(null, { items: { [THEME_KEY]: 'purple' } });
    assert.deepEqual([b.theme(), b.q('#theme-select').value], ['dark', 'dark']);
});

test('theme: the script in the head decides as theme.js does', () => {
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.ok(html.indexOf(script) < html.indexOf('</head>'));
    for (const choice of [null, 'dark', 'light', 'device', 'purple', 'blocked']) {
        for (const prefersLight of [true, false]) {
            const document = { documentElement: { dataset: {} }, meta: {}, querySelector() { return this.meta; } };
            const storage = {
                getItem: key => {
                    if (choice === 'blocked') throw new Error('blocked');
                    return key === THEME_KEY ? choice : null;
                }
            };
            new Function('localStorage', 'matchMedia', 'document', script)(storage, () => ({ matches: prefersLight }), document);
            const light = resolveTheme(choice, prefersLight) === 'light';
            assert.equal(document.documentElement.dataset.theme, light ? 'light' : undefined, `${choice} ${prefersLight}`);
            assert.equal(document.meta.content, light ? '#f4f4f5' : undefined);
        }
    }
});

// The variables of the dark theme, and of the light one on top of them
const block = (selector) => {
    const start = css.indexOf(`\n${selector} {`);
    return Object.fromEntries([...css.slice(start, css.indexOf('\n}', start)).matchAll(/--([\w-]+): ([^;]+);/g)]
        .map(match => [match[1], match[2]]));
};
const dark = block(':root');
const light = { ...dark, ...block(':root[data-theme="light"]') };

test('theme: every colour used is named, and the page and scripts use no fixed Tailwind colours', () => {
    const local = new Set(['icon', 'marks', 'num', 'tail', 'row-pad', 'dot']);
    for (const [, name] of css.matchAll(/var\(--([\w-]+)\)/g)) assert.ok(local.has(name) || name in dark, name);
    const sources = [html, ...['ui', 'insights', 'print', 'report-dialog', 'share-dialog', 'sheet-dialog', 'scale-dialog',
        'connect-help', 'deadlines', 'whatif', 'bar', 'menu'].map(name => read(`js/${name}.js`))];
    for (const source of sources) {
        assert.doesNotMatch(source, /(text|bg|border|ring)-(gray|indigo|zinc|red|green)-\d|-\[#/);
    }
});

const luminance = (hex) => {
    const full = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
        .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
};

test('theme: text, lines and chart colours have enough contrast in both themes', () => {
    for (const [name, theme] of [['dark', dark], ['light', light]]) {
        const check = (fore, backs, needed) => backs.forEach(back => {
            const ratio = contrast(theme[fore], theme[back]);
            assert.ok(ratio >= needed, `${name}: --${fore} on --${back} is ${ratio.toFixed(2)}`);
        });
        const surfaces = ['page', 'section', 'panel', 'inset'];
        for (const text of ['text', 'heading', 'soft', 'dim', 'muted', 'caution']) check(text, surfaces, 4.5);
        for (const text of ['accent', 'accent-soft', 'good']) check(text, ['page', 'section', 'panel'], 4.5);
        check('bad', ['panel'], 4.5);
        check('text', ['field', 'chip'], 4.5);
        for (const line of ['accent', 'chart-overall', 'chart-gpa', 'chart-text']) check(line, ['panel'], 3);
        for (const group of Object.keys(dark).filter(key => key.startsWith('group-') && key !== 'group-title')) {
            check(group, ['panel'], 3);
        }
    }
    // Input borders are only fixed in the light theme: the dark look is left as it was
    for (const back of ['panel', 'inset', 'field', 'section']) {
        assert.ok(contrast(light['field-line'], light[back]) >= 3, back);
    }
});

// ---- Printable summary ----

const sample = [
    S('Spring 2031',
        quick('XYZ101 Exact', '3.3'), quick('XYZ102 Two grades', '4'), quick('XYZ103 Between', '3.5'),
        quick('XYZ104 Failed', '0'), quick('XYZ105 Again', '2.0', { retaken: true })),
    S('Fall 2031',
        course('XYZ201 Finished', [part('Final', '81', '100', '100')]),
        course('XYZ202 Running', [part('Midterm', '45', '50', '40'), part('Final', '', '50', '60')]),
        course('XYZ203 Empty'),
        course('XYZ204 No credits', [part('Final', '90', '100', '100')], { credits: '' }))
];

test('summary: letters, points, notes and the CGPA figures', () => {
    const summary = summaryOf(sample);
    const rows = summary.semesters.flatMap(semester => semester.courses)
        .map(c => [c.name.slice(0, 6), c.letter, c.points, c.note]);
    assert.deepEqual(rows, [
        ['XYZ101', 'B+', '3.3', ''],
        ['XYZ102', '', '4.0', ''],
        ['XYZ103', '', '3.5', ''],
        ['XYZ104', 'F', '0.0', ''],
        ['XYZ105', 'C', '2.0', 'Not counted'],
        ['XYZ201', 'B+', '3.3', ''],
        ['XYZ202', 'A', '4.0', 'In progress (estimate)'],
        ['XYZ203', '', '', 'No marks yet'],
        ['XYZ204', 'A', '4.0', 'No credits, not counted']
    ]);
    assert.equal(summary.credits, 18);
    assert.equal(summary.cgpa, '3.02');
    assert.equal(summary.semesters[0].cgpa, '2.70');
    assert.equal(summaryOf([S('', course('', []))]).semesters[0].cgpa, '\u2013');
});

test('print: the button builds the summary and prints, without what-if figures or controls', () => {
    const a = boot([...sample, S('<img src=x>', quick('<b>Bold</b>', '3.0'))]);
    a.q('#whatif-btn').click();
    const pick = a.q('.whatif-grade');
    pick.value = 'F';
    pick.dispatchEvent(new a.w.Event('change', { bubbles: true }));
    a.q('#print-btn').click();
    assert.equal(a.printed.length, 1);
    const page = a.q('#print-summary');
    assert.match(page.textContent, /1 March 2031/);
    assert.match(page.textContent, /Unofficial.*not a BRAC University document/);
    assert.match(page.textContent, /Overall CGPA: 3\.01 · Credits counted: 21/);
    assert.match(page.textContent, /In progress \(estimate\)/);
    assert.doesNotMatch(page.textContent, /What-if/i);
    assert.equal(page.querySelectorAll('button, input, select, canvas, img, b').length, 0);
    assert.match(page.textContent, /<img src=x>/);
    assert.equal(page.querySelectorAll('table').length, 3);
    assert.equal(page.querySelectorAll('thead tr').length, 6);
    assert.equal(page.querySelectorAll('[id^="semester-"]').length, 0);
});

test('print: Ctrl+P gives the same summary, rebuilt each time and only one', () => {
    const a = boot(sample);
    a.q('#print-btn').click();
    a.w.dispatchEvent(new a.w.Event('beforeprint'));
    assert.equal(a.qa('#print-summary').length, 1);
    assert.equal(a.q('#print-summary').textContent, a.printed[0]);
    a.q('.course-name').value = 'Renamed';
    a.q('.course-name').dispatchEvent(new a.w.Event('input', { bubbles: true }));
    a.w.dispatchEvent(new a.w.Event('beforeprint'));
    assert.match(a.q('#print-summary').textContent, /Renamed/);
});

test('print: with no courses it says so instead', () => {
    for (const semesters of [null, [S('Spring 2031')]]) {
        const a = boot(semesters);
        a.q('#print-btn').click();
        assert.equal(a.printed.length, 0);
        assert.match(a.q('#notification').textContent, /no courses to print/i);
        a.w.dispatchEvent(new a.w.Event('beforeprint'));
        assert.match(a.q('#print-summary').textContent, /no courses to print/i);
        assert.equal(a.qa('#print-summary table').length, 0);
    }
});

// ---- Report a problem ----

test('report: warns first, then links to GitHub without adding anything', () => {
    const a = boot(sample);
    a.q('#report-btn').click();
    const dialog = a.q('.report-dialog');
    assert.ok(dialog.open);
    assert.match(dialog.textContent, /public/i);
    assert.match(dialog.textContent, /free GitHub account/);
    assert.match(dialog.textContent, /name, student ID, grades or grade sheet/);
    const link = dialog.querySelector('a');
    assert.equal(link.getAttribute('href'), ISSUES_URL);
    assert.equal(ISSUES_URL, 'https://github.com/toi2/grade_tracker/issues/new/choose');
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    dialog.querySelector('.sheet-cancel').click();
    assert.equal(a.q('.report-dialog'), null);
});

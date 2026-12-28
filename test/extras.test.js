// What-if grades, shared course setups, degree progress, deadlines, the backup reminder and
// the bottom bar. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import { initOffline } from '../js/offline.js';
import { whatIfCGPA } from '../js/whatif.js';
import { courseFromSetup, decodeSetup, encodeSetup, MAX_PAYLOAD, setupLink, setupOf } from '../js/share.js';
import { degreeProgress } from '../js/progress.js';
import { daysUntil, localDay, upcoming, whenText } from '../js/deadlines.js';
import { BACKUP_REMINDER_KEY, backupDue } from '../js/backup.js';
import { BOXES_KEY } from '../js/boxes.js';
import { bottomBar } from '../js/bar.js';
import { GRADE_SCALE } from '../js/grades.js';
import { PLANNER_KEY } from '../js/insights.js';

process.env.TZ = 'America/New_York'; // has daylight saving
console.error = () => {};

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const DAY = 86400000;
const PAGE = 'https://x.test/grade_tracker/';

const part = (name, score = '', outOf = '100', weight = '', o = {}) => ({ name, score, outOf, weight, ...o });
const course = (name, components = [], o = {}) =>
    ({ name, credits: '3', components, manualCGPA: '', bonusMarks: '0', mode: 'detailed', ...o });
const quick = (name, points, o = {}) => course(name, [], { manualCGPA: points, mode: 'quick', ...o });
const S = (name, ...courses) => ({ name, courses });
// In-memory courses also carry a group on every component
const grouped = (c) => ({ ...c, components: c.components.map(p => ({ group: 'other', due: '', ...p })) });

function boot(semesters, { url = PAGE, clock = new Date(2031, 2, 1, 12), items = {}, blocked = [], narrow = false } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url, virtualConsole: vc }).window;
    w.HTMLCanvasElement.prototype.getContext = () => ({});
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.confirm = () => true;
    w.matchMedia = query => ({ matches: narrow && query.includes('max-width') });
    if (semesters) w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 4, semesters }));
    Object.entries(items).forEach(([key, value]) => w.localStorage.setItem(key, value));
    const storage = {
        getItem: k => { if (blocked.includes(k)) throw new Error('blocked'); return w.localStorage.getItem(k); },
        setItem: (k, v) => { if (blocked.includes(k)) throw new Error('blocked'); w.localStorage.setItem(k, v); }
    };
    const time = { now: clock };
    initApp({ window: w, storage, now: () => time.now });

    const d = w.document;
    const q = s => d.querySelector(s), qa = s => [...d.querySelectorAll(s)];
    const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
    return {
        w, d, q, qa, errs, time,
        raw: () => w.localStorage.getItem('gradeTrackerState'),
        saved: () => JSON.parse(w.localStorage.getItem('gradeTrackerState')).semesters,
        set: (el, v) => { el.value = v; fire(el, 'input'); },
        choose: (el, v) => { el.value = v; fire(el, 'input'); fire(el, 'change'); },
        card: name => qa('.course-card').find(c => c.querySelector('.course-name').value === name),
        hidden: s => q(s).classList.contains('hidden'),
        visible: () => d.dispatchEvent(new w.Event('visibilitychange')),
        bar: () => q('.update-bar').textContent
    };
}

// ---- What-if ----

test('what-if maths: pretend points replace, count unmarked credits, skip retaken, F is 0', () => {
    const semesters = [
        { id: 's1', courses: [{ id: 'a', ...quick('A', '3') }, { id: 'b', ...course('B') }] },
        { id: 's2', courses: [{ id: 'c', ...quick('C', '2', { retaken: true }) }, { id: 'd', ...quick('D', '4') }] }
    ];
    const run = picks => whatIfCGPA(semesters, new Map(picks));
    assert.equal(run([]).overall, 3.5);
    assert.equal(run([]).semesters.size, 0);
    assert.equal(run([['b', 'A']]).overall, (3 + 4 + 4) / 3);
    assert.deepEqual([...run([['b', 'F']]).semesters], [['s1', 1.5]]);
    assert.equal(run([['c', 'A+'], ['a', 'nonsense']]).overall, 3.5);
    assert.equal(whatIfCGPA([], new Map()).overall, null);
});

const whatIfStart = () => boot([S('Fall 2031', quick('ABC101', '3'), course('ABC102'), quick('ABC103', '1', { retaken: true }))]);

test('what-if: real figures, planner, storage and export never see the pretend grades', () => {
    const a = whatIfStart();
    a.set(a.q('#planner-goal'), '3.5');
    a.set(a.q('#planner-credits'), '30');
    const before = { raw: a.raw(), all: JSON.stringify({ ...a.w.localStorage }), plan: a.q('#planner-result').textContent, rows: a.q('#trend-rows').textContent };
    assert.ok(a.hidden('#whatif-bar'));
    assert.ok(a.card('ABC101').querySelector('.whatif-row').classList.contains('hidden'));

    a.q('#whatif-btn').click();
    assert.equal(a.q('#whatif-btn').getAttribute('aria-pressed'), 'true');
    const select = a.card('ABC102').querySelector('.whatif-grade');
    assert.deepEqual([...select.options].map(o => o.text), ['\u2013', ...GRADE_SCALE.map(r => r[1]), 'F']);
    assert.equal(select.getAttribute('aria-label'), 'What if I get, ABC102');
    assert.ok(a.card('ABC103').querySelector('.whatif-row').classList.contains('hidden'));
    a.choose(select, 'A');

    assert.equal(a.q('#whatif-real').textContent, '3.00');
    assert.equal(a.q('#whatif-cgpa').textContent, '3.50');
    assert.equal(a.q('.whatif-semester span').textContent, '3.50');
    assert.equal(a.q('#overall-cgpa').textContent, '3.00');
    assert.equal(a.q('.semester-cgpa').textContent, '3.00');
    assert.equal(a.q('#planner-result').textContent, before.plan);
    assert.equal(a.q('#trend-rows').textContent, before.rows);
    assert.equal(a.raw(), before.raw);
    assert.equal(JSON.stringify({ ...a.w.localStorage }), before.all);

    let href;
    a.w.HTMLAnchorElement.prototype.click = function () { href = this.getAttribute('href'); };
    a.q('#export-btn').click();
    assert.deepEqual(JSON.parse(decodeURIComponent(href.split(',')[1])).semesters, JSON.parse(before.raw).semesters);

    // A real edit still saves, and the what-if figures follow it
    a.set(a.card('ABC101').querySelector('.manual-cgpa-input'), '2');
    assert.equal(a.saved()[0].courses[0].manualCGPA, '2');
    assert.equal(a.q('#whatif-cgpa').textContent, '3.00');
    assert.equal(select.value, 'A');
    assert.ok(!a.raw().includes('"A"'));
    assert.deepEqual(a.errs, []);
});

test('what-if: Reset, Done forgets, and a scale change drops letters that are gone', () => {
    const a = whatIfStart();
    const pick = () => a.card('ABC102').querySelector('.whatif-grade');
    a.q('#whatif-btn').click();
    a.choose(pick(), 'A-');
    a.q('#whatif-reset').click();
    assert.equal(pick().value, '');
    assert.equal(a.q('#whatif-cgpa').textContent, '3.00');
    assert.ok(a.hidden('.whatif-semester'));
    a.choose(pick(), 'A-');
    a.q('#whatif-done').click();
    assert.ok(a.hidden('#whatif-bar') && a.hidden('.whatif-semester'));
    a.q('#whatif-btn').click();
    assert.equal(pick().value, '');

    a.choose(pick(), 'A-');
    a.q('#scale-btn').click();
    a.q('[aria-label="Delete grade A-"]').click();
    a.q('.scale-save').click();
    assert.equal(pick().value, '');
    assert.ok(![...pick().options].some(o => o.text === 'A-'));
    assert.equal(a.q('#whatif-cgpa').textContent, '3.00');
});

// ---- Sharing a setup ----

const PRIVATE = course('MAT215 গণিত 📐', [
    part('Quiz 1', '7', '10', '', { group: 'quiz', due: '2031-03-09' }),
    part('Final exam', '31', '40', '40', { group: 'final' })
], { credits: '4', bonusMarks: '2', manualCGPA: '3.9', target: 'B+', retaken: true, bestOf: { quiz: { count: 2, weight: '20' } } });

test('a setup holds no marks, bonus, grade, target, retaken or anything else', () => {
    const setup = setupOf(grouped(PRIVATE), { dates: true });
    assert.deepEqual(setup, {
        name: 'MAT215 গণিত 📐',
        credits: '4',
        components: [
            { name: 'Quiz 1', group: 'quiz', outOf: '10', weight: '', due: '2031-03-09' },
            { name: 'Final exam', group: 'final', outOf: '40', weight: '40' }
        ],
        bestOf: { quiz: { count: 2, weight: '20' } }
    });
    const wire = JSON.parse(Buffer.from(encodeSetup(setup), 'base64url').toString());
    assert.deepEqual(wire, {
        v: 1, n: 'MAT215 গণিত 📐', c: '4',
        p: [['Quiz 1', 'quiz', '10', '', '2031-03-09'], ['Final exam', 'final', '40', '40']],
        b: { quiz: [2, '20'] }
    });
    assert.ok(!('due' in setupOf(grouped(PRIVATE)).components[0]));
    // Unicode survives the round trip
    assert.deepEqual(decodeSetup(encodeSetup(setup)), setup);
    const made = courseFromSetup(setup);
    assert.deepEqual([made.manualCGPA, made.bonusMarks, made.mode, made.components.map(c => c.score)], ['', '0', 'detailed', ['', '']]);
    assert.ok(!('target' in made) && !('retaken' in made));
});

const wire = (o) => Buffer.from(JSON.stringify({ v: 1, n: 'N', c: '3', p: [], b: {}, ...o })).toString('base64url');
const HOSTILE = {
    empty: '',
    'not base64url': '<script>',
    'not JSON': Buffer.from('hello').toString('base64url'),
    'bad UTF-8': Buffer.from([0x22, 0xff, 0x22]).toString('base64url'),
    'too long': 'A'.repeat(MAX_PAYLOAD + 1),
    array: Buffer.from('[1]').toString('base64url'),
    'wrong version': wire({ v: 2 }),
    'extra key': wire({ score: '10' }),
    'missing key': Buffer.from('{"v":1,"n":"N","c":"3","p":[]}').toString('base64url'),
    'long name': wire({ n: 'x'.repeat(101) }),
    'name not text': wire({ n: 5 }),
    'control character': wire({ n: 'a\u0000b' }),
    'credits not numeric': wire({ c: '3abc' }),
    'credits a number': wire({ c: 3 }),
    'negative weight': wire({ p: [['q', 'quiz', '10', '-1']] }),
    'infinite': wire({ p: [['q', 'quiz', '1e999', '1']] }),
    'unknown group': wire({ p: [['q', 'exam', '10', '1']] }),
    'a score slipped in': wire({ p: [['q', 'quiz', '10', '1', '9']] }),
    'bad date': wire({ p: [['q', 'quiz', '10', '1', '2031-02-30']] }),
    'short row': wire({ p: [['q', 'quiz']] }),
    'row not a list': wire({ p: [{ name: 'q' }] }),
    'too many': wire({ p: Array(61).fill(['q', 'quiz', '10', '1']) }),
    'best-of group': wire({ b: { nope: [1, '10'] } }),
    'best-of count': wire({ b: { quiz: [11, '10'] } }),
    'best-of text count': wire({ b: { quiz: ['2', '10'] } }),
    '__proto__': Buffer.from('{"v":1,"n":"N","c":"3","p":[],"b":{"__proto__":[1,"1"]}}').toString('base64url')
};

test('hostile payloads are all refused; the largest honest one is accepted', () => {
    for (const [name, payload] of Object.entries(HOSTILE)) assert.throws(() => decodeSetup(payload), name);
    const big = '𝔸'.repeat(100); // 4 bytes each, the widest
    const setup = { name: big, credits: '3', components: Array(60).fill({ name: big, group: 'presentation', outOf: '1'.repeat(20), weight: '1'.repeat(20), due: '2031-01-01' }), bestOf: {} };
    const payload = encodeSetup(setup);
    assert.ok(payload.length <= MAX_PAYLOAD, String(payload.length));
    assert.equal(decodeSetup(payload).components.length, 60);
});

test('the link keeps the address the add-on and service worker check', () => {
    const link = new URL(setupLink(new URL('https://toi2.github.io/grade_tracker/?pwa#old'), setupOf(grouped(PRIVATE))));
    assert.equal(link.origin + link.pathname, 'https://toi2.github.io/grade_tracker/');
    assert.equal(link.search, '');
    assert.match(link.hash, /^#setup=[A-Za-z0-9_-]+$/);
});

const linkFor = (c, options) => setupLink(new URL(PAGE), setupOf(grouped(c), options));

test('a bad link says so, changes nothing and is taken out of the address', () => {
    const a = boot([S('F', quick('A', '3'))], { url: `${PAGE}?x=1#setup=${HOSTILE['extra key']}` });
    assert.equal(a.q('dialog'), null);
    assert.match(a.q('.notification.error.show').textContent, /could not be read/);
    assert.equal(a.w.location.href, `${PAGE}?x=1`);
    assert.deepEqual(a.saved(), [S('F', quick('A', '3'))]);
});

test('a link previews, adds nothing until Add, and Add can be undone', () => {
    const before = [S('Fall 2031', quick('A', '3'))];
    const url = linkFor(PRIVATE, { dates: true });
    let a = boot(before, { url });
    const raw = a.raw();
    const dialog = () => a.q('.share-dialog');
    assert.equal(a.w.location.href, PAGE);
    assert.equal(a.q('#shared-title').textContent, 'Add a shared course');
    assert.equal(a.q('.share-course').textContent, 'MAT215 গণিত 📐');
    assert.match(dialog().textContent, /Credits: 4/);
    assert.match(dialog().textContent, /Best 2 count, 20% together/);
    assert.match(dialog().textContent, /out of 40, 40%/);
    assert.match(dialog().textContent, /Due 9 Mar/);
    assert.equal(a.raw(), raw);
    a.q('.share-dialog .sheet-cancel').click();
    assert.equal(a.raw(), raw);
    assert.equal(dialog(), null);

    a = boot(before, { url });
    a.q('.share-dialog .share-add').click();
    const added = a.saved()[0].courses[1];
    assert.equal(added.name, 'MAT215 গণিত 📐');
    assert.deepEqual(added.components.map(c => [c.score, c.outOf, c.weight, c.due]), [['', '10', '', '2031-03-09'], ['', '40', '40', undefined]]);
    assert.deepEqual(added.bestOf, PRIVATE.bestOf);
    assert.equal(a.q('#overall-cgpa').textContent, '3.00');
    a.q('.notification-undo').click();
    assert.deepEqual(a.saved(), before);
    assert.equal(a.qa('.course-card').length, 1);
});

test('a link on an empty tracker makes a semester; hashchange opens it; names stay text', async () => {
    const a = boot(null);
    const nasty = course('<img src=x onerror=1>', [part('<b>q</b>', '', '10', '5')]);
    a.w.location.hash = new URL(linkFor(nasty)).hash;
    await new Promise(r => setTimeout(r, 20));
    assert.equal(a.q('.share-semester'), null);
    assert.equal(a.q('.share-dialog img'), null);
    assert.match(a.q('.share-dialog').textContent, /new semester/);
    a.q('.share-dialog .share-add').click();
    assert.equal(a.saved()[0].courses[0].name, '<img src=x onerror=1>');
    assert.equal(a.q('img'), null);
    a.q('.notification-undo').click();
    assert.deepEqual(a.saved(), []);
    assert.ok(a.q('.empty-state'));
});

test('Copy setup: adds to a chosen semester without dates or marks, and copies a link', async () => {
    const a = boot([S('Spring 2032'), S('Fall 2031', PRIVATE)]);
    let copied = null;
    Object.defineProperty(a.w.navigator, 'clipboard', { value: { writeText: async t => { copied = t; } }, configurable: true });
    const open = () => a.q('.copy-setup-btn').click();
    open();
    assert.match(a.q('.share-dialog').textContent, /Never your scores, bonus marks, grade, target/);
    const select = a.q('.share-semester');
    assert.equal(select.selectedOptions[0].text, 'Fall 2031');
    const link = () => a.q('.share-link').value;
    assert.equal(link(), linkFor(PRIVATE));
    a.q('.share-dates').click();
    assert.equal(link(), linkFor(PRIVATE, { dates: true }));
    a.q('.share-copy').click();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(copied, link());

    Object.defineProperty(a.w.navigator, 'clipboard', { value: undefined, configurable: true });
    a.q('.share-copy').click();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(a.d.activeElement, a.q('.share-link'));

    a.set(a.q('.share-name'), 'MAT216');
    select.value = select.options[0].value;
    a.q('.share-dialog .share-add').click();
    const [added] = a.saved()[0].courses;
    assert.equal(added.name, 'MAT216');
    assert.ok(added.components.every(c => c.score === '' && !c.due));
    assert.ok(!('target' in added) && !('retaken' in added));
    assert.equal(added.bonusMarks, '0');
});

// ---- Degree progress ----

test('degree progress: done, in progress, left and the planner figure', () => {
    const semesters = [S('s',
        quick('passed', '3', { credits: '3' }),
        quick('failed', '0', { credits: '2' }),
        quick('no grade', '', { credits: '4' }),
        course('all marked', [part('Final', '90', '100', '100')], { credits: '3' }),
        course('part marked', [part('Mid', '80', '100', '30'), part('Final', '', '100', '70')], { credits: '3' }),
        course('failing so far', [part('Mid', '1', '100', '30')], { credits: '1' }),
        course('no marks', [], { credits: '3' }),
        quick('retaken', '4', { credits: '50', retaken: true })
    )];
    // counted: 3 + 2 + 3 + 3 + 1 = 12
    assert.deepEqual(degreeProgress(semesters, GRADE_SCALE, 40), { done: 6, inProgress: 11, left: 23, toTake: 30 });
    assert.deepEqual(degreeProgress(semesters, GRADE_SCALE, 5), { done: 6, inProgress: 11, left: 0, toTake: 0 });
});

test('degree progress: with best-of, finished only when every place has a mark', () => {
    const quizzes = marks => course('B', [...marks.map((m, i) => part(`Quiz ${i}`, m, '10')), part('Final', '90', '100', '70')],
        { bestOf: { quiz: { count: 3, weight: '30' } } });
    const done = c => degreeProgress([S('s', c)], GRADE_SCALE, 100).done;
    assert.equal(done(quizzes(['9', '9'])), 0);
    assert.equal(done(quizzes(['9', '9', '9', ''])), 3);
});

test('degree box: blank by default, accessible, fills the planner and keeps its other boxes', () => {
    const a = boot([S('F', quick('A', '3'), course('B'))], { items: { [PLANNER_KEY]: '{"goal":"3.5","credits":"12"}' } });
    assert.equal(a.q('#progress-total').value, '');
    assert.ok(a.hidden('#progress-result'));
    a.set(a.q('#progress-total'), '136');
    const bar = a.q('#progress-bar');
    assert.equal(a.q('#progress-text').textContent, '3 of 136 credits done, 3 in progress, 130 left');
    assert.deepEqual(['role', 'aria-label', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext'].map(n => bar.getAttribute(n)),
        ['progressbar', 'Degree progress', '136', '3', a.q('#progress-text').textContent]);
    assert.deepEqual(JSON.parse(a.w.localStorage.getItem(PLANNER_KEY)), { goal: '3.5', credits: '12', degree: '136' });
    a.q('#progress-fill').click();
    assert.equal(a.q('#planner-credits').value, '133');
    assert.deepEqual(JSON.parse(a.w.localStorage.getItem(PLANNER_KEY)), { goal: '3.5', credits: '133', degree: '136' });
    a.set(a.q('#progress-total'), '2');
    assert.ok(a.q('#progress-fill').disabled);

    const b = boot([S('F', quick('A', '3'))], { items: { [PLANNER_KEY]: '{"degree":"120"}' } });
    assert.equal(b.q('#progress-total').value, '120');
    b.set(b.q('#planner-goal'), '3');
    assert.equal(JSON.parse(b.w.localStorage.getItem(PLANNER_KEY)).degree, '120');
});

// ---- Deadlines ----

test('days are calendar days, across daylight saving and midnight', () => {
    // The clocks change on 9 March and 2 November 2031 in New York
    assert.equal(daysUntil('2031-03-10', '2031-03-09'), 1);
    assert.equal(daysUntil('2031-11-03', '2031-11-02'), 1);
    assert.equal(localDay(new Date(2031, 2, 8, 23, 59, 59)), '2031-03-08');
    assert.equal(localDay(new Date(2031, 2, 9, 0, 0, 0)), '2031-03-09');
    assert.deepEqual([0, 1, 5, -1, -3].map(whenText), ['today', 'tomorrow', 'in 5 days', '1 day late', '3 days late']);
});

const due = (name, date, score = '') => part(name, score, '10', '', { due: date });
const BUSY = () => [
    S('Spring 2032', course('NEW1', [due('Late lab', '2031-02-26'), due('Today quiz', '2031-03-01'), due('Scored', '2031-03-02', '0'), part('No date')])),
    S('Fall 2031',
        course('OLD1', [1, 2, 3, 4, 5].map(n => due(`Task ${n}`, `2031-03-0${n + 1}`))),
        course('GONE', [due('Retaken item', '2031-03-01')], { retaken: true }),
        quick('QUICK', '3', { components: [due('Quick item', '2031-03-01')] }))
];

test('coming up: order, text, the next 3 and Show all; hidden when there is nothing', () => {
    assert.deepEqual(upcoming(BUSY(), '2031-03-01').map(i => i.component.name),
        ['Late lab', 'Today quiz', 'Task 1', 'Task 2', 'Task 3', 'Task 4', 'Task 5']);
    const a = boot(BUSY());
    const names = () => a.qa('.coming-item').map(b => b.getAttribute('aria-label'));
    assert.equal(names().length, 3);
    assert.equal(names()[0], 'Late lab, NEW1, Due 26 Feb, 3 days late');
    assert.equal(names()[1], 'Today quiz, NEW1, Due 1 Mar, today');
    assert.equal(names()[2], 'Task 1, OLD1, Due 2 Mar, tomorrow');
    assert.ok(a.q('.coming-item').classList.contains('late'));
    assert.equal(a.q('#coming-more').textContent, 'Show all (7)');
    a.q('#coming-more').click();
    assert.equal(names().length, 7);
    assert.ok(!a.q('#coming-box').textContent.match(/notif|remind/i));

    // Past midnight, on coming back to the page
    a.time.now = new Date(2031, 2, 2, 0, 1);
    Object.defineProperty(a.d, 'visibilityState', { value: 'visible', configurable: true });
    a.visible();
    assert.equal(names()[1], 'Today quiz, NEW1, Due 1 Mar, 1 day late');

    assert.ok(boot([S('F', quick('A', '3'))]).hidden('#coming-box'));
});

test('coming up: opening an item expands, clears the search and focuses its Score box', () => {
    const a = boot(BUSY());
    assert.ok(a.qa('.course-card').every(card => !card.classList.contains('open')));
    a.qa('.collapse-btn')[1].click();
    a.q('#search-input').value = 'NEW1';
    a.q('#search-btn').click();
    a.qa('.coming-item')[2].click();
    assert.equal(a.q('#search-input').value, '');
    assert.equal(a.d.activeElement.getAttribute('aria-label'), 'Score');
    assert.equal(a.d.activeElement.closest('.component-row').querySelector('.component-name').value, 'Task 1');
    assert.equal(a.qa('.collapse-btn')[1].getAttribute('aria-expanded'), 'true');
    // The closed course opened for it, and only that one
    assert.deepEqual(a.qa('.course-card.open'), [a.d.activeElement.closest('.course-card')]);
    assert.equal(a.d.activeElement.closest('.course-body').classList.contains('hidden'), false);
    // Entering the score takes it off the list
    a.set(a.d.activeElement, '8');
    assert.ok(!a.q('#coming-list').textContent.includes('Task 1'));
});

// ---- Backup reminder ----

test('when a backup is due', () => {
    const now = 1000 * DAY;
    const is = record => backupDue(record, now, true);
    assert.equal(is({}), false);
    assert.equal(is({ changed: now - 6.9 * DAY }), false);
    assert.equal(is({ changed: now - 7 * DAY }), true);
    assert.equal(is({ exported: now - 29 * DAY, changed: now - 29 * DAY }), false);
    assert.equal(is({ exported: now - 30 * DAY, changed: now }), true);
    assert.equal(is({ exported: now - 90 * DAY }), false); // nothing changed
    assert.equal(is({ changed: 0, later: now - 6 * DAY }), false);
    assert.equal(is({ changed: 0, later: now - 7 * DAY }), true);
    assert.equal(backupDue({ changed: 0 }, now, false), false);
});

test('reminder: after 7 days, Later for 7 days, Export now, then 30 days', () => {
    const start = new Date(2031, 0, 1);
    const at = days => new Date(start.getTime() + days * DAY);
    const a = boot([S('F', quick('A', '3'))], { clock: start });
    a.w.HTMLAnchorElement.prototype.click = () => {};
    const edit = () => a.set(a.q('.course-credits'), '3');
    const go = days => {
        a.time.now = at(days);
        Object.defineProperty(a.d, 'visibilityState', { value: 'visible', configurable: true });
        a.visible();
    };
    assert.equal(a.w.localStorage.getItem(BACKUP_REMINDER_KEY), null);
    edit();
    go(6);
    assert.equal(a.bar(), '');
    go(7);
    assert.match(a.bar(), /not made a backup.*Export now.*Later/);
    a.q('.backup-later').click();
    assert.equal(a.bar(), '');
    go(13);
    assert.equal(a.bar(), '');
    go(14);
    a.q('.backup-export').click();
    assert.equal(a.bar(), '');
    go(50); // nothing changed since the export
    assert.equal(a.bar(), '');
    edit();
    assert.match(a.bar(), /changed since your last backup/);
    assert.ok(!a.raw().includes('exported'));
    assert.deepEqual(a.errs, []);
});

test('importing counts as backed up; a clock set back and blocked storage do no harm', async () => {
    const clock = new Date(2031, 0, 1);
    const old = JSON.stringify({ changed: clock.getTime() - 20 * DAY });
    const a = boot([S('F', quick('A', '3'))], { clock, items: { [BACKUP_REMINDER_KEY]: old } });
    assert.match(a.bar(), /backup/);
    const input = a.q('#import-file');
    Object.defineProperty(input, 'files', { value: [new a.w.File([JSON.stringify([S('N', quick('B', '2'))])], 'x.json')], configurable: true });
    Object.defineProperty(input, 'value', { value: '', writable: true, configurable: true });
    input.dispatchEvent(new a.w.Event('change'));
    await new Promise(r => setTimeout(r, 80));
    assert.equal(a.bar(), '');
    assert.deepEqual(JSON.parse(a.w.localStorage.getItem(BACKUP_REMINDER_KEY)), { exported: clock.getTime() });

    const future = JSON.stringify({ exported: clock.getTime() + 400 * DAY, changed: clock.getTime() + 400 * DAY, later: clock.getTime() + 400 * DAY });
    const b = boot([S('F', quick('A', '3'))], { clock, items: { [BACKUP_REMINDER_KEY]: future } });
    assert.ok(Object.values(JSON.parse(b.w.localStorage.getItem(BACKUP_REMINDER_KEY))).every(t => t === clock.getTime()));
    b.time.now = new Date(clock.getTime() + 30 * DAY);
    b.set(b.q('.course-credits'), '3');
    assert.match(b.bar(), /backup/);

    const c = boot([S('F', quick('A', '3'))], { blocked: [BACKUP_REMINDER_KEY] });
    c.set(c.q('.course-credits'), '4');
    assert.equal(c.saved()[0].courses[0].credits, '4');
    assert.equal(c.bar(), '');
    assert.deepEqual(c.errs, []);
});

// ---- The shared bar ----

test('the update message goes first, and neither message is lost', () => {
    const { window } = new JSDOM('<body></body>');
    const bar = bottomBar(window.document);
    assert.equal(bottomBar(window.document), bar);
    const node = text => Object.assign(window.document.createElement('span'), { textContent: text });
    const shown = () => window.document.querySelector('.update-bar').textContent;
    bar.show('backup', node('back up'));
    bar.show('update', node('new version'));
    bar.show('backup', node('back up again'));
    assert.equal(shown(), 'new version');
    assert.equal(window.document.querySelectorAll('.update-bar').length, 1);
    bar.hide('update');
    assert.equal(shown(), 'back up again');
    bar.hide('backup');
    assert.equal(shown(), '');
});

test('a waiting version and a due backup take turns on the page', async () => {
    const a = boot([S('F', quick('A', '3'))], { items: { [BACKUP_REMINDER_KEY]: '{"changed":0}' } });
    assert.match(a.bar(), /backup/);
    const registration = Object.assign(new a.w.EventTarget(), { active: {}, installing: null, waiting: {} });
    const container = Object.assign(new a.w.EventTarget(), { register: async () => registration });
    initOffline({ document: a.d, location: new URL(PAGE), navigator: { serviceWorker: container }, addEventListener: (t, f) => f() });
    await new Promise(r => setTimeout(r, 20));
    assert.match(a.bar(), /new version/);
    assert.ok(!a.bar().includes('backup'));
    a.q('.update-later').click();
    assert.match(a.bar(), /backup/);
});

// ---- Boxes and names ----

test('planner, trend and progress start closed at every width, and the choice is kept', async () => {
    const boxes = a => ['coming', 'planner', 'trend', 'progress'].map(n => a.q(`[data-box="${n}"]`).open);
    assert.deepEqual(boxes(boot(BUSY())), [true, false, false, false]);
    const a = boot(BUSY(), { narrow: true });
    assert.deepEqual(boxes(a), [true, false, false, false]);
    a.q('[data-box="trend"] > summary').click();
    await new Promise(r => setTimeout(r, 20));
    const saved = a.w.localStorage.getItem(BOXES_KEY);
    assert.equal(JSON.parse(saved).trend, true);
    assert.deepEqual(boxes(boot(BUSY(), { narrow: true, items: { [BOXES_KEY]: saved } })), [true, false, true, false]);
    assert.deepEqual(boxes(boot(BUSY(), { blocked: [BOXES_KEY] })), [true, false, false, false]);
});

test('new controls all have accessible names', () => {
    const a = boot(BUSY(), { items: { [BACKUP_REMINDER_KEY]: '{"changed":0}' } });
    a.q('#whatif-btn').click();
    a.set(a.q('#progress-total'), '100');
    a.q('.copy-setup-btn').click();
    const nameOf = el => el.getAttribute('aria-label')
        || [...(el.labels ?? [])].map(label => label.textContent).join(' ').trim()
        || (el.tagName === 'BUTTON' ? el.textContent.trim() : '');
    const check = () => assert.deepEqual(a.qa('input, button, select').filter(el => !nameOf(el)).map(el => el.outerHTML), []);
    check();
    assert.equal(a.q('.copy-setup-btn').getAttribute('aria-label'), 'Copy setup NEW1');
    a.q('.share-dialog .sheet-cancel').click();
    a.w.location.hash = new URL(linkFor(PRIVATE)).hash;
    a.w.dispatchEvent(new a.w.HashChangeEvent('hashchange'));
    check();
});

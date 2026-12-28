// Component groups, best-of, saved targets and due dates. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { bestGroups, courseResult, gradeFor, GRADE_SCALE, inferGroup, isDate, targetNeed, weightSummary } from '../js/grades.js';
import { createStore, exportText, parseData, STORAGE_KEY } from '../js/store.js';
import { initApp } from '../js/ui.js';

const part = (name, score = '', outOf = '10', weight = '', o = {}) => ({ name, score, outOf, weight, ...o });
const course = (components, o = {}) =>
    ({ name: 'ABC101', credits: '3', components, manualCGPA: '', bonusMarks: '0', mode: 'detailed', ...o });
const best = (count, weight, key = 'quiz') => ({ bestOf: { [key]: { count, weight: String(weight) } } });

test('a group is inferred from whole words', () => {
    const cases = {
        quiz: ['Quiz', 'quizzes', 'Quiz3', 'CT 2', 'CT-1', 'Class Test 4', 'Pop quiz', 'Midterm Quiz', 'Final quiz'],
        assignment: ['Assignment 1', 'Assgn', 'Homework', 'HW2', 'Final Assignment'],
        lab: ['Lab', 'Lab Final', 'Lab 3', 'Mid Lab', 'Laboratory work', 'Lab Quiz'],
        presentation: ['Presentation', 'Viva', 'Project Presentation', 'Final Viva'],
        project: ['Project', 'Final Project'],
        midterm: ['Mid', 'Midterm', 'Mid-term', 'Mid Term Exam', 'MIDTERM 2'],
        final: ['Final', 'Final Exam', 'Finals', 'Final Term'],
        attendance: ['Attendance', 'Class Participation'],
        other: ['', 'Exam 2', 'Viability report', 'Collaboration', 'Midnight', 'Act 1', 'Finally', 'Report']
    };
    Object.entries(cases).forEach(([group, names]) =>
        names.forEach(name => assert.equal(inferGroup(name), group, name)));
});

test('real dates only', () => {
    assert.ok(isDate('2027-02-28') && isDate('2028-02-29'));
    for (const bad of ['2027-02-29', '2027-13-01', '2027-1-5', '20270-01-01', '', 'soon', 20270101, null]) {
        assert.ok(!isDate(bad), String(bad));
    }
});

test('best-of: highest percentages count, ties to the earlier row, places split the weight', () => {
    const quizzes = [part('Quiz 1', '5'), part('Quiz 2', '8'), part('Quiz 3', '16', '20'), part('Quiz 4', '9')];
    const subject = course(quizzes, best(2, 20));
    const [group] = bestGroups(subject);
    assert.deepEqual(group.counted.map(item => item.component.name), ['Quiz 4', 'Quiz 2']);
    assert.ok(Math.abs(courseResult(subject).percent - 85) < 1e-9);
    // Fewer marked than N: each still counts at weight / N, and the estimate uses only those
    const two = course([part('Quiz 1', '10'), part('Mid', '50', '100', '30')], best(3, 30));
    assert.ok(Math.abs(courseResult(two).percent - 62.5) < 1e-9); // (10 + 15) of 40
    // Own weights are ignored while best-of is on, and the group counts in full
    assert.deepEqual(weightSummary([part('Quiz 1', '1', '10', '50'), part('Final', '', '10', '40')], best(3, 15).bestOf),
        { totalWeight: 55, categories: { Quizzes: 15, Final: 40 } });
});

test('best-of: what is needed', () => {
    const final = part('Final', '79', '100', '80'); // 79.2% with the two best quizzes
    // Complete, but a spare quiz can replace the lower one
    const spare = course([final, part('Quiz 1', '10'), part('Quiz 2', '6'), part('Quiz 3', '', '20')], best(2, 20));
    let answer = targetNeed(spare, 'A-');
    assert.deepEqual([answer.status, answer.items], ['impossible', ['Quiz 3']]);
    answer = targetNeed(spare, 'B+');
    assert.deepEqual([answer.status, answer.need, answer.marks.score, answer.marks.outOf], ['needed', 63, 12.6, 20]);
    assert.equal(targetNeed(spare, 'B').status, 'secured');
    // Nothing could get better: all marks are in
    const full = course([final, part('Quiz 1', '10'), part('Quiz 2', '10'), part('Quiz 3')], best(2, 20));
    assert.equal(targetNeed(full, 'A-').status, 'final');
    // Places with no row, and weight not entered
    answer = targetNeed(course([part('Quiz 1', '9')], best(3, 30)), 'A-');
    assert.deepEqual([answer.remaining, answer.missing, answer.marks], [90, 70, null]);
});

// An independent reckoning: try every choice of N marks, and every tenth of a percent
const brute = (subject, target) => {
    const bestOf = subject.bestOf;
    const ratio = c => Number(c.score) / Number(c.outOf);
    const marked = c => c.score !== '' && Number(c.outOf) > 0;
    const topSum = (values, count) => {
        if (values.length <= count) return values.reduce((a, b) => a + b, 0);
        return Math.max(...values.map((_, skip) => topSum(values.filter((v, i) => i !== skip), count)));
    };
    const plain = subject.components.filter(c => !bestOf[inferGroup(c.name)] && c.weight !== '');
    const total = plain.reduce((sum, c) => sum + Number(c.weight), 0)
        + Object.values(bestOf).reduce((sum, g) => sum + Number(g.weight), 0);
    const missing = Math.max(0, 100 - total);
    const percentAt = p => {
        let score = 0;
        let weight = 0;
        plain.forEach(c => {
            if (!marked(c) && p === null) return;
            score += (marked(c) ? ratio(c) : p / 100) * Number(c.weight);
            weight += Number(c.weight);
        });
        Object.entries(bestOf).forEach(([key, g]) => {
            const items = subject.components.filter(c => inferGroup(c.name) === key);
            const values = items.filter(c => marked(c) || p !== null).map(c => marked(c) ? ratio(c) : p / 100);
            while (p !== null && values.length < g.count) values.push(p / 100);
            score += topSum(values, g.count) * Number(g.weight) / g.count;
            weight += Math.min(values.length, g.count) * Number(g.weight) / g.count;
        });
        if (missing > 1e-9 && p !== null) {
            score += p / 100 * missing;
            weight += missing;
        }
        return weight > 0 ? score / weight * 100 + Number(subject.bonusMarks) : null;
    };
    const rank = letter => GRADE_SCALE.findIndex(row => row[1] === letter);
    const meets = percent => rank(gradeFor(percent).letter) !== -1 && rank(gradeFor(percent).letter) <= rank(target);
    // Open: some unmarked row or place would change the result
    if (percentAt(100) - (percentAt(0) ?? 0) < 1e-7) return { status: 'final', met: meets(percentAt(null)) };
    if (meets(percentAt(0))) return { status: 'secured' };
    for (let tenths = 1; tenths <= 1000; tenths++) {
        if (meets(percentAt(tenths / 10))) return { status: 'needed', need: tenths / 10 };
    }
    return { status: 'impossible' };
};

test('best-of: random courses agree with brute force', () => {
    let seed = 11;
    const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const counts = { needed: 0, secured: 0, impossible: 0, final: 0, spare: 0, marks: 0 };
    for (let run = 0; run < 4000; run++) {
        const bestOf = {};
        const components = [];
        const whole = random(3) === 0; // weights that add up to exactly 100
        let left = 100;
        const take = () => {
            const weight = whole && random(2) ? left : Math.min(left, 5 + random(60));
            left -= weight;
            return weight;
        };
        const mark = (name, weight) => {
            const outOf = [5, 10, 20, 40, 7.5][random(5)];
            components.push(part(name, random(3) ? String(random(outOf * 2 + 1) / 2) : '', String(outOf), weight));
        };
        ['Quiz', 'Assignment'].slice(0, 1 + random(2)).forEach(noun => {
            const rows = random(5);
            for (let i = 1; i <= rows; i++) mark(`${noun} ${i}`, String(random(20)));
            bestOf[inferGroup(noun)] = { count: 1 + random(4), weight: String(take()) };
        });
        ['Midterm', 'Final'].forEach(name => {
            const weight = take();
            if (weight) mark(name, String(weight));
        });
        const subject = course(components, { bestOf, bonusMarks: String(random(4) ? 0 : random(7) / 2) });
        const target = GRADE_SCALE[random(GRADE_SCALE.length)][1];
        const answer = targetNeed(subject, target);
        const expected = brute(subject, target);
        const label = JSON.stringify({ subject, target, answer, expected });
        assert.equal(answer.status, expected.status, label);
        if (expected.status === 'needed') assert.equal(answer.need, expected.need, label);
        if (expected.status === 'final') assert.equal(answer.met, expected.met, label);
        counts[answer.status]++;
        if (answer.items?.length) counts.spare++;
        if (answer.marks) {
            counts.marks++;
            const filled = score => ({
                ...subject,
                components: components.map(c => c.name === answer.marks.name ? { ...c, score: String(score) } : c)
            });
            const rank = score => {
                const found = GRADE_SCALE.findIndex(row => row[1] === courseResult(filled(score)).letter);
                return found !== -1 && found <= GRADE_SCALE.findIndex(row => row[1] === target);
            };
            assert.ok(rank(answer.marks.score), label);
        }
    }
    Object.entries(counts).forEach(([name, count]) => assert.ok(count > 50, `${name} ${JSON.stringify(counts)}`));
});

// ---- Saved data ----

const fakeStorage = (value) => {
    const data = new Map(value ? [[STORAGE_KEY, value]] : []);
    return { getItem: key => data.get(key) ?? null, setItem: (key, text) => data.set(key, text) };
};
const resave = (text) => {
    const storage = fakeStorage(text);
    const store = createStore(storage);
    const { semesters, scale } = store.load();
    store.save(semesters, scale);
    return storage.getItem(STORAGE_KEY);
};
const rows = '[{"name":"CT 1","score":"5","outOf":"10","weight":"10"},{"name":"","score":"","outOf":"","weight":""}]';
const stored = (version, extra = '', scale = '') => `{"version":${version},${scale}"semesters":[{"name":"Fall 2030","courses":[`
    + `{"name":"ABC101","credits":"3","components":${rows},"manualCGPA":"","bonusMarks":"0","mode":"detailed"${extra}}]}]}`;

test('data without the new fields keeps its version and bytes', () => {
    for (const text of [stored(2), stored(3, ',"retaken":true'), stored(3, '', '"scale":[[50,"P",1,false]],')]) {
        assert.equal(resave(text), text);
    }
    const version1 = `[{"name":"Fall 2030","courses":[{"name":"ABC101","credits":"3","components":${rows}}]}]`;
    assert.equal(resave(version1), stored(2));
});

test('new fields make version 4, round trip, and are only written when they say something', () => {
    const extra = ',"bestOf":{"quiz":{"count":2,"weight":"15"}},"target":"B"';
    const text = stored(4, extra).replace('"weight":"10"}', '"weight":"10","group":"lab","due":"2030-03-04"}');
    assert.equal(resave(text), text);
    const { semesters } = parseData(text);
    assert.equal(exportText(semesters), JSON.stringify(JSON.parse(text), null, 2));
    // What the name or the scale already gives is left out, and the version goes back down
    const usual = stored(4, ',"bestOf":{},"target":"A"').replace('"weight":"10"}', '"weight":"10","group":"quiz","due":""}');
    assert.equal(resave(usual), stored(2));
    // A- was the default before A, so a choice of it is now written
    assert.equal(resave(stored(4, ',"target":"A-"')), stored(4, ',"target":"A-"'));
    // A target the scale does not have loads, and stays as chosen
    assert.equal(resave(stored(4, ',"target":"Z"')), stored(4, ',"target":"Z"'));
});

test('a renamed row keeps the group on screen', () => {
    const { semesters } = parseData(stored(2));
    const [first] = semesters[0].courses[0].components;
    first.group = 'quiz';
    first.name = 'Midterm';
    assert.equal(JSON.parse(exportText(semesters)).semesters[0].courses[0].components[0].group, 'quiz');
});

test('malformed new fields are invalid', () => {
    const course = extra => stored(4, extra);
    const row = extra => stored(4).replace('"weight":"10"}', `"weight":"10",${extra}}`);
    for (const bad of [
        row('"group":"quizzes"'), row('"group":3'), row('"due":"2030-02-30"'), row('"due":20300101'),
        course(',"bestOf":[]'), course(',"bestOf":{"exam":{"count":1,"weight":"1"}}'), course(',"bestOf":{"quiz":3}'),
        course(',"bestOf":{"quiz":{"count":0,"weight":"1"}}'), course(',"bestOf":{"quiz":{"count":11,"weight":"1"}}'),
        course(',"bestOf":{"quiz":{"count":"2","weight":"1"}}'), course(',"bestOf":{"quiz":{"count":2,"weight":{}}}'),
        course(',"target":{}')
    ]) {
        assert.throws(() => parseData(bad), undefined, bad);
    }
});

// ---- The page ----

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function boot(components, o = {}, saved = null) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/getContext|navigation/.test(e.message)) errs.push(e.message); });
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    w.localStorage.setItem(STORAGE_KEY, saved
        ?? JSON.stringify({ version: 2, semesters: [{ name: 'Fall 2030', courses: [course(components, o)] }] }));
    const charts = [];
    const Chart = class {
        constructor() { this.data = { datasets: [{}] }; charts.push(this); }
        update() {}
        destroy() {}
    };
    initApp({ window: w, storage: w.localStorage, Chart });
    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
    return {
        w, q, qa, errs, charts, raw: () => w.localStorage.getItem(STORAGE_KEY),
        saved: () => JSON.parse(w.localStorage.getItem(STORAGE_KEY)),
        set: (el, value) => { el.value = value; fire(el, 'input'); },
        choose: (el, value) => { el.value = value; fire(el, 'input'); fire(el, 'change'); },
        headings: () => qa('.group-title').map(x => x.textContent),
        names: key => qa(`[data-group="${key}"] .component-name`).map(x => x.value)
    };
}

test('rows are shown under their group headings, and typing never moves one', () => {
    const a = boot([part('Final'), part('Quiz 1'), part('HW'), part('Quiz 2')]);
    assert.deepEqual(a.headings(), ['Quizzes', 'Assignments', 'Final']);
    assert.deepEqual(a.names('quiz'), ['Quiz 1', 'Quiz 2']);
    const input = a.q('[data-group="quiz"] .component-name');
    input.focus();
    a.set(input, 'Midterm');
    assert.equal(a.w.document.activeElement, input);
    assert.deepEqual(a.names('quiz'), ['Midterm', 'Quiz 2']);
    assert.equal(a.saved().semesters[0].courses[0].components[1].group, 'quiz');
    assert.deepEqual(boot(null, {}, a.raw()).names('quiz'), ['Midterm', 'Quiz 2']);
    assert.deepEqual(a.charts[0].data.labels, []);
    assert.deepEqual(a.errs, []);
});

test('adding: from the one add control, which stays on the group last used', () => {
    const a = boot([]);
    a.q('.add-group').value = 'quiz';
    a.q('.add-component-btn').click();
    assert.deepEqual([a.headings(), a.names('quiz')], [['Quizzes'], ['Quiz 1']]);
    a.set(a.q('.component-outof'), '15');
    assert.equal(a.q('.group-count-label').classList.contains('hidden'), true); // nothing to choose yet
    a.q('.add-component-btn').click();
    assert.deepEqual(a.names('quiz'), ['Quiz 1', 'Quiz 2']);
    assert.deepEqual(a.qa('.component-outof').map(x => x.value), ['15', '15']);
    assert.equal(a.q('.group-count-label').classList.contains('hidden'), false);
    assert.equal(a.q('.group-add-btn'), null);
    a.q('.add-group').value = 'final';
    a.q('.add-component-btn').click();
    assert.deepEqual(a.names('final'), ['Final']);
    // A reload starts on the group of the last row
    assert.equal(boot(null, {}, a.raw()).q('.add-group').value, 'final');
    // A name that says its group needs no field
    assert.equal(a.saved().version, 2);
});

test('no rows until one is added, and a prompt meanwhile; saved blank rows stay', () => {
    const a = boot([]);
    const prompt = a.q('.add-prompt');
    assert.equal(a.qa('.component-row').length, 0);
    assert.ok(!prompt.classList.contains('hidden'));
    assert.equal(a.q('.add-group').getAttribute('aria-describedby'), prompt.querySelector('p').id);
    assert.ok(prompt.querySelector('.know-grade-btn'));
    a.q('.add-course-btn').click();
    assert.equal(a.qa('.component-row').length, 0);
    assert.deepEqual(a.saved().semesters[0].courses.map(c => c.components), [[], []]);
    a.q('.add-component-btn').click();
    assert.ok(prompt.classList.contains('hidden'));
    a.q('.delete-component-btn').click();
    assert.ok(!prompt.classList.contains('hidden'));

    const blank = boot([part('', '', '', '')]);
    blank.set(blank.q('.course-name'), 'ABC102');
    assert.deepEqual(blank.saved().semesters[0].courses[0].components, [{ name: '', score: '', outOf: '', weight: '' }]);
    assert.equal(blank.q('.component-name').getAttribute('aria-label'), 'Name');
    assert.equal(blank.q('.delete-component-btn').getAttribute('aria-label'), 'Delete component');
});

test('column labels are hidden from screen readers; one delete button per row, in its panel', () => {
    const a = boot([part('Quiz 1', '1', '10', '5')]);
    const columns = a.q('.component-columns');
    assert.equal(columns.getAttribute('aria-hidden'), 'true');
    assert.deepEqual([...columns.children].map(x => x.textContent), ['Name', 'Score', 'Out of', 'Wt %']);
    const row = a.q('.component-row');
    assert.equal(row.querySelectorAll('.delete-component-btn').length, 1);
    const panel = row.querySelector('.component-more');
    assert.ok(panel.contains(row.querySelector('.delete-component-btn')) && panel.classList.contains('hidden'));
    row.querySelector('.component-more-btn').click();
    assert.ok(!panel.classList.contains('hidden'));
    row.querySelector('.component-more-btn').click();
    assert.ok(panel.classList.contains('hidden'));
    // With best-of, the whole weight column goes
    a.choose(a.q('.group-count'), '1');
    assert.ok(a.q('.component-group').classList.contains('best'));
    assert.ok(columns.lastElementChild.classList.contains('weight-cell'));
});

test('best-of on the card: one group weight, "Not counted", and the weights come back', () => {
    const a = boot([
        part('Quiz 1', '5', '10', '5'), part('Quiz 2', '9', '10', '5'), part('Quiz 3', '8', '10', '5'),
        part('Final', '', '100', '85')
    ]);
    const total = () => a.q('.weight-total span').textContent;
    a.choose(a.q('[data-group="quiz"] .group-count'), '2');
    assert.equal(total(), '100%');
    assert.equal(a.q('.group-weight').value, '15');
    assert.equal(a.q('.group-note').textContent, 'Best 2 of 3 count, 7.5% each.');
    assert.equal(a.q('.grade-display').textContent, '85.00%');
    const dropped = () => a.qa('.component-row').filter(row => !row.querySelector('.drop-tag').classList.contains('hidden'))
        .map(row => row.querySelector('.component-name').value);
    assert.deepEqual(dropped(), ['Quiz 1']);
    a.set(a.q('.group-weight'), '18');
    assert.equal(total(), '103%');
    assert.deepEqual(a.saved().semesters[0].courses[0].bestOf, { quiz: { count: 2, weight: '18' } });
    assert.equal(a.saved().version, 4);
    a.choose(a.q('.group-count'), 'all');
    assert.equal(total(), '100%');
    assert.deepEqual([a.saved().version, dropped()], [2, []]);
    assert.deepEqual(a.qa('.component-weight').map(x => x.value), ['5', '5', '5', '85']);
});

test('best-of sentence names the item that could still help', () => {
    const a = boot([part('Final', '79', '100', '80'), part('Quiz 1', '10'), part('Quiz 2', '6'), part('Quiz 3', '', '20')],
        best(2, 20));
    a.choose(a.q('.target-grade'), 'A-');
    assert.equal(a.q('.target-result').textContent, 'An A- is not possible, even with 100% on Quiz 3.');
    a.choose(a.q('.target-grade'), 'B+');
    assert.match(a.q('.target-result').textContent, /^You need [\d.]+% on Quiz 3 \([\d.]+ out of 20\) to get a B\+\.$/);
    a.choose(a.q('.target-grade'), 'B');
    assert.equal(a.q('.target-result').textContent, 'You have already secured a B: even 0% on Quiz 3 is enough.');
});

test('moving to another group, a due date, and undoing a delete', () => {
    const a = boot([part('Quiz 1', '', '10', '10'), part('Report', '', '10', '20')]);
    const row = () => a.qa('.component-row').find(x => x.querySelector('.component-name').value === 'Report');
    const more = row().querySelector('.component-more-btn');
    assert.equal(more.getAttribute('aria-expanded'), 'false');
    more.click();
    assert.equal(more.getAttribute('aria-expanded'), 'true');
    assert.equal(more.getAttribute('aria-label'), 'More for Report');
    const select = row().querySelector('.component-group-select');
    select.focus();
    a.choose(select, 'project');
    assert.deepEqual([a.headings(), a.w.document.activeElement], [['Quizzes', 'Projects'], select]);
    a.set(row().querySelector('.component-due'), '2031-01-12');
    assert.equal(row().querySelector('.due-tag').textContent, 'Due 12 Jan 2031');
    const before = a.raw();
    assert.deepEqual(a.saved().semesters[0].courses[0].components[1],
        { name: 'Report', score: '', outOf: '10', weight: '20', group: 'project', due: '2031-01-12' });
    const remove = row().querySelector('.delete-component-btn');
    if (more.getAttribute('aria-expanded') !== 'true') more.click();
    remove.focus();
    remove.click();
    assert.deepEqual(a.headings(), ['Quizzes']);
    assert.equal(a.w.document.activeElement, a.q('.add-component-btn'));
    a.q('.notification-undo').click();
    assert.deepEqual([a.headings(), a.raw()], [['Quizzes', 'Projects'], before]);
    assert.equal(a.w.document.activeElement, row().querySelector('.component-more-btn'));
    assert.deepEqual(a.errs, []);
});

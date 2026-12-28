import test from 'node:test';
import assert from 'node:assert/strict';
import {
    averageCGPA, compareSemesters, courseResult, formatCGPA, gradeFor, GRADE_SCALE, targetNeed, toNumber, weightSummary
} from '../js/grades.js';

// [cut-off, letter, points, letter below, points below]
const BOUNDARIES = [
    [90, 'A', 4.0, 'A-', 3.7], [85, 'A-', 3.7, 'B+', 3.3], [80, 'B+', 3.3, 'B', 3.0], [75, 'B', 3.0, 'B-', 2.7],
    [70, 'B-', 2.7, 'C+', 2.3], [65, 'C+', 2.3, 'C', 2.0], [60, 'C', 2.0, 'C-', 1.7], [57, 'C-', 1.7, 'D+', 1.3],
    [55, 'D+', 1.3, 'D', 1.0], [52, 'D', 1.0, 'D-', 0.7], [50, 'D-', 0.7, 'F', 0.0]
];

for (const [cut, letter, points, lowerLetter, lowerPoints] of BOUNDARIES) {
    test(`boundary ${cut}: rounds up from ${cut - 0.5}`, () => {
        const here = { letter, points };
        const below = { letter: lowerLetter, points: lowerPoints };
        assert.deepEqual(gradeFor(cut), here);
        assert.deepEqual(gradeFor(cut + 0.001), here);
        assert.deepEqual(gradeFor(cut + 0.5), here);
        assert.deepEqual(gradeFor(cut - 0.001), here);
        assert.deepEqual(gradeFor(cut - 0.5), here);
        assert.deepEqual(gradeFor(cut - 0.501), below);
    });
}

test('A+ at 97 has no round-up', () => {
    assert.deepEqual(gradeFor(97), { letter: 'A+', points: 4.0 });
    assert.deepEqual(gradeFor(97.001), { letter: 'A+', points: 4.0 });
    assert.deepEqual(gradeFor(96.999), { letter: 'A', points: 4.0 });
    assert.deepEqual(gradeFor(96.5), { letter: 'A', points: 4.0 });
});

test('the scale table covers every letter once, and out-of-range marks', () => {
    assert.equal(GRADE_SCALE.length, BOUNDARIES.length + 1);
    assert.deepEqual(gradeFor(0), { letter: 'F', points: 0 });
    assert.deepEqual(gradeFor(-5), { letter: 'F', points: 0 });
    assert.deepEqual(gradeFor(150), { letter: 'A+', points: 4 });
});

const component = (score, outOf = '100', weight = '100', name = 'Final') => ({ name, score, outOf, weight });
const course = (o = {}) => ({ credits: '3', components: [component('95')], manualCGPA: '', bonusMarks: '0', mode: 'detailed', ...o });

test('toNumber accepts what a number input accepts', () => {
    assert.equal(toNumber('3'), 3);
    assert.equal(toNumber('-.5'), -0.5);
    assert.equal(toNumber('1e2'), 100);
    for (const bad of ['', '12abc', ' 90', '+5', '5.', 'abc']) assert.ok(Number.isNaN(toNumber(bad)), bad);
});

test('course result: percent, rounding and bonus marks', () => {
    assert.deepEqual(courseResult(course()), { percent: 95, letter: 'A', cgpa: 4 });
    assert.equal(courseResult(course({ components: [component('89.5')] })).letter, 'A');
    assert.deepEqual(courseResult(course({ components: [component('88')], bonusMarks: '2' })), { percent: 90, letter: 'A', cgpa: 4 });
    assert.equal(courseResult(course({ bonusMarks: '' })).percent, 95);
});

test('only components with marks count; no marks gives null', () => {
    const none = { percent: null, letter: null, cgpa: null };
    assert.deepEqual(courseResult(course({ components: [] })), none);
    assert.deepEqual(courseResult(course({ components: [component('', '100')] })), none);
    assert.deepEqual(courseResult(course({ components: [component('5', '')] })), none);
    assert.deepEqual(courseResult(course({ components: [component('5', '0')] })), none);
    assert.deepEqual(courseResult(course({ components: [component('5', '10', '')] })), none);
    assert.deepEqual(courseResult(course({ components: [component('', '10')], bonusMarks: '5' })), none);
    assert.equal(courseResult(course({ components: [component('8', '10', '50'), component('', '10', '50')] })).percent, 80);
    assert.deepEqual(courseResult(course({ components: [component('0')] })), { percent: 0, letter: 'F', cgpa: 0 });
});

test('manual CGPA is valid in 0..4 and used unrounded', () => {
    const quick = manualCGPA => courseResult(course({ mode: 'quick', manualCGPA })).cgpa;
    assert.equal(quick('3.75'), 3.75);
    assert.equal(quick('0'), 0);
    assert.equal(quick('4'), 4);
    assert.equal(quick('4.001'), null);
    assert.equal(quick('-0.1'), null);
    assert.equal(quick(''), null);
});

test('weighted average needs credits above zero and a grade', () => {
    const q = (manualCGPA, credits) => course({ mode: 'quick', manualCGPA, credits });
    assert.equal(averageCGPA([q('4', '1'), q('2', '3')]), 2.5);
    assert.equal(averageCGPA([q('4', '3'), q('2', '0'), q('2', '-1'), q('2', ''), q('', '3')]), 4);
    assert.equal(averageCGPA([]), null);
    assert.equal(averageCGPA([q('4', '0')]), null);
    assert.equal(formatCGPA(null), '\u2013');
    assert.equal(formatCGPA(3), '3.00');
});

test('weight totals and chart categories', () => {
    const names = ['Assignment 1', 'Quiz', 'Midterm', 'Final', 'Exam 2', 'Participation', 'Attendance', 'Lab'];
    const summary = weightSummary([...names.map(name => component('', '', '10', name)), component('1', '1', '', 'Quiz')]);
    assert.equal(summary.totalWeight, 80);
    assert.deepEqual(summary.categories,
        { Quizzes: 10, Assignments: 10, Labs: 10, Midterm: 10, Final: 10, Attendance: 20, Others: 10 });
    assert.deepEqual(Object.keys(summary.categories),
        ['Attendance', 'Quizzes', 'Assignments', 'Labs', 'Others', 'Midterm', 'Final']);
});

test('semester sort: newest first, unnamed years last and in place', () => {
    const names = ['Extra', 'Spring 2025', 'fall 24', 'Fall 2025', 'Misc', 'Summer 2025'];
    assert.deepEqual(
        names.map(name => ({ name })).sort(compareSemesters).map(s => s.name),
        ['Fall 2025', 'Summer 2025', 'Spring 2025', 'fall 24', 'Extra', 'Misc']
    );
});

// ---- Target grade ----

const part = (score, outOf, weight, name = '') => ({ name, score, outOf, weight });
const need = (components, target = 'A-', o = {}) => targetNeed(course({ components, ...o }), target);

test('target: need, marks and the round-up allowance', () => {
    const a = need([part('85', '100', '60'), part('', '40', '40', 'Final')]);
    assert.equal(a.status, 'needed');
    assert.equal(a.need, 83.8); // 84.5 overall needs exactly 83.75
    assert.deepEqual(a.marks, { score: 33.5, outOf: 40, name: 'Final' });
    assert.deepEqual([a.remaining, a.missing], [40, 0]);
});

test('target: an exact answer is not rounded up a step', () => {
    assert.equal(need([part('79', '100', '50'), part('', '10', '50')], 'B+').need, 80);
    assert.equal(need([], 'A+').need, 97); // no round-up for A+
    assert.equal(need([], 'A').need, 89.5);
});

test('target: no marks yet, and weight not entered', () => {
    const none = need([part('', '', '')]);
    assert.deepEqual([none.status, none.need, none.remaining, none.missing, none.marks], ['needed', 84.5, 100, 100, null]);
    const some = need([part('90', '100', '60'), part('', '40', '15')]);
    assert.deepEqual([some.remaining, some.missing, some.marks], [40, 25, null]);
});

test('target: marks only for a single entered component with a usable Out Of', () => {
    const done = part('50', '100', '50');
    assert.equal(need([done, part('', '', '50')], 'C').marks, null);
    assert.equal(need([done, part('', '20', '25'), part('', '20', '25')], 'C').marks, null);
    assert.equal(need([done, part('7', '', '50')], 'C').marks, null);
    assert.deepEqual(need([part('100', '100', '50'), part('', '7.25', '50')], 'A+').marks, { score: 6.9, outOf: 7.25, name: '' });
});

test('target: secured, impossible, bonus marks', () => {
    assert.equal(need([part('100', '100', '90'), part('', '10', '10')]).status, 'secured');
    const no = need([part('50', '100', '60'), part('', '40', '40')]);
    assert.deepEqual([no.status, no.need, no.marks], ['impossible', 136.3, null]);
    assert.equal(need([part('', '10', '100')], 'A+', { bonusMarks: '-1' }).need, 98);
    assert.equal(need([], 'A-', { bonusMarks: '5' }).need, 79.5);
    assert.equal(need([], 'D-', { bonusMarks: '60' }).status, 'secured');
});

test('target: nothing left, and weights that cannot be answered', () => {
    const full = score => need([part(score, '100', '100')]);
    assert.deepEqual(full('84.5'), { status: 'final', percent: 84.5, met: true });
    assert.equal(full('84.4').met, false);
    assert.equal(need([part('1', '1', '80'), part('', '', '30')]).status, 'weights');
    assert.equal(need([part('1', '1', '-5')]).status, 'weights');
    assert.equal(need([part('1', '1', '33.3'), part('1', '1', '33.3'), part('1', '1', '33.4')]).status, 'final');
});

test('a mark exactly on a cut-off is not lost to floating point', () => {
    assert.equal(courseResult(course({ components: [component('56.5')] })).letter, 'C-');
    assert.equal(need([], 'C-').need, 56.5);
    assert.equal(need([part('56.5', '100', '100')], 'C-').met, true);
    // Every cut-off, typed as the only mark, both as a percentage and as the answer
    for (const [cut, letter, , roundsUp] of GRADE_SCALE) {
        const at = roundsUp ? cut - 0.5 : cut;
        assert.equal(courseResult(course({ components: [component(String(at))] })).letter, letter);
        assert.equal(need([], letter).need, at);
    }
});

test('target: the shown need gives the grade, and less than the exact need does not', () => {
    let seed = 7;
    const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const counts = { needed: 0, marks: 0 };
    for (let run = 0; run < 20000; run++) {
        const components = [];
        let left = 100;
        for (let i = random(5); i > 0 && left > 0; i--) {
            const weight = Math.min(left, (1 + random(600)) / 10);
            left = Math.round((left - weight) * 10) / 10;
            const outOf = [5, 10, 15, 30, 40, 100, 7.5][random(7)];
            const marked = random(3) > 0;
            components.push(part(marked ? String(random(outOf * 2 + 1) / 2) : '', String(outOf), String(weight)));
        }
        const bonusMarks = String(random(4) ? 0 : random(11) / 2);
        const [, target] = GRADE_SCALE[random(GRADE_SCALE.length)];
        const subject = course({ components, bonusMarks });
        const answer = targetNeed(subject, target);
        if (answer.status !== 'needed') continue;
        counts.needed++;

        const meets = percentOf => {
            // Marks as they would be typed, without floating point tails
            const typed = c => String(Number(percentOf(c).toFixed(10)));
            const filled = components.map(c => c.score === '' ? { ...c, score: typed(c) } : c);
            if (answer.missing) filled.push(part(String(percentOf({ outOf: '100' })), '100', String(answer.missing)));
            const { letter } = courseResult({ ...subject, components: filled });
            const rank = GRADE_SCALE.findIndex(row => row[1] === letter);
            return rank !== -1 && rank <= GRADE_SCALE.findIndex(row => row[1] === target);
        };
        const label = JSON.stringify({ components, bonusMarks, target, answer });
        assert.ok(meets(c => answer.need * Number(c.outOf) / 100), label);
        assert.ok(answer.need - answer.exact < 0.1 + 1e-6, label);
        if (answer.exact > 0.2) assert.ok(!meets(c => (answer.exact - 0.2) * Number(c.outOf) / 100), label);
        if (answer.marks) {
            counts.marks++;
            assert.ok(meets(() => answer.marks.score), label);
        }
    }
    assert.ok(counts.needed > 3000 && counts.marks > 300, JSON.stringify(counts));
});

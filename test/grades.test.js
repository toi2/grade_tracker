import test from 'node:test';
import assert from 'node:assert/strict';
import {
    averageCGPA, compareSemesters, courseResult, formatCGPA, gradeFor, GRADE_SCALE, toNumber, weightSummary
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
    assert.deepEqual(summary.categories, { Assignments: 10, Quizzes: 10, Exams: 30, Participation: 20, Other: 10 });
});

test('semester sort: newest first, unnamed years last and in place', () => {
    const names = ['Extra', 'Spring 2025', 'fall 24', 'Fall 2025', 'Misc', 'Summer 2025'];
    assert.deepEqual(
        names.map(name => ({ name })).sort(compareSemesters).map(s => s.name),
        ['Fall 2025', 'Summer 2025', 'Spring 2025', 'fall 24', 'Extra', 'Misc']
    );
});

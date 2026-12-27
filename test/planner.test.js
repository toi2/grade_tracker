// Planner and trend maths. All courses and semesters are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { averageCGPA, cgpaTotals } from '../js/grades.js';
import { planNeed, trendPoints } from '../js/planner.js';

const quick = (credits, cgpa) => ({ credits: String(credits), mode: 'quick', manualCGPA: String(cgpa), components: [], bonusMarks: '0' });
const semester = (name, ...courses) => ({ name, courses });

test('totals count the same courses as averageCGPA', () => {
    const courses = [quick(3, 4), quick(0, 2), quick('', 2), quick(3, ''), quick(1.5, 3)];
    assert.deepEqual(cgpaTotals(courses), { credits: 4.5, points: 16.5 });
    assert.equal(averageCGPA(courses), 16.5 / 4.5);
});

test('planner statuses', () => {
    const totals = cgpaTotals([quick(30, 3.3), quick(24, 4)]);
    assert.equal(planNeed(totals, 3.8, 60).status, 'needed');
    assert.deepEqual(planNeed({ credits: 0, points: 0 }, 3.8, 60), { status: 'first', need: 3.8 });
    assert.deepEqual(planNeed(cgpaTotals([quick(3, 2)]), 3.8, 3), { status: 'impossible', max: 3 });
    // 3.666... must not be overstated as 3.67
    assert.deepEqual(planNeed(cgpaTotals([quick(3, 3)]), 3.8, 6), { status: 'impossible', max: 3.66 });
    assert.deepEqual(planNeed(cgpaTotals([quick(30, 4)]), 2, 30), { status: 'safe' });
    assert.deepEqual(planNeed(cgpaTotals([quick(30, 4)]), 2, 29), { status: 'safe' });
    assert.equal(planNeed(cgpaTotals([quick(3, 2)]), 3, 3).need, 4);
});

test('float noise never adds a hundredth', () => {
    assert.equal(planNeed(cgpaTotals([quick(3, 3.7)]), 3.7, 3).need, 3.7);
    assert.equal(planNeed(cgpaTotals([quick(3, 3.3)]), 3.5, 3).need, 3.7);
    assert.equal(planNeed({ credits: 0, points: 0 }, 2.3, 3).need, 2.3);
});

test('property: the shown need reaches the goal, and 0.02 less does not', () => {
    let seed = 7;
    const random = (n) => (seed = (seed * 16807) % 2147483647) % n;
    const points = [0, 0.7, 1, 1.3, 1.7, 2, 2.3, 2.7, 3, 3.3, 3.7, 4];
    const seen = {};
    for (let i = 0; i < 20000; i++) {
        const courses = Array.from({ length: 1 + random(12) }, () => quick(1 + random(8) / 2, points[random(12)]));
        const goal = random(401) / 100;
        const further = (1 + random(240)) / 2;
        const answer = planNeed(cgpaTotals(courses), goal, further);
        seen[answer.status] = true;
        const withFurther = (cgpa) => averageCGPA([...courses, quick(further, cgpa)]);
        const context = `${JSON.stringify(courses.map(c => [c.credits, c.manualCGPA]))} goal ${goal} further ${further}`;
        if (answer.status === 'needed') {
            assert.ok(withFurther(answer.need) >= goal - 1e-9, context);
            const less = Number((answer.need - 0.02).toFixed(2));
            if (less >= 0) assert.ok(withFurther(less) < goal, context);
        } else if (answer.status === 'impossible') {
            assert.ok(withFurther(4) < goal && withFurther(4) >= answer.max - 1e-9, context);
        } else {
            assert.ok(withFurther(0) >= goal - 1e-9, context);
        }
    }
    assert.deepEqual(Object.keys(seen).sort(), ['impossible', 'needed', 'safe']);
});

test('trend: oldest first, unknown names last from the bottom up, nothing reordered', () => {
    const semesters = [
        semester('Extra B', quick(3, 2)),
        semester('Fall 2031', quick(3, 4)),
        semester('Empty 2029'),
        semester('Spring 31', quick(3, 3), quick(3, '')),
        semester('Summer 2030', quick(1, 1)),
        semester('Extra A', quick(3, 3.7))
    ];
    const before = JSON.stringify(semesters);
    const points = trendPoints(semesters);
    assert.equal(JSON.stringify(semesters), before);
    assert.deepEqual(points.map(p => p.name), ['Summer 2030', 'Spring 31', 'Fall 2031', 'Extra A', 'Extra B']);
    assert.deepEqual(points.map(p => p.credits), [1, 3, 3, 3, 3]);
    assert.deepEqual(points.map(p => p.totalCredits), [1, 4, 7, 10, 13]);
    assert.equal(points[1].overall, 10 / 4);
    assert.equal(points.at(-1).overall, averageCGPA(semesters.flatMap(s => s.courses)));
    assert.deepEqual(trendPoints([]), []);
});

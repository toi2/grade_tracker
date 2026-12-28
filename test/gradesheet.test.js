// The student, courses and grades here are all invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    courseName, GradeSheetError, mergeSemesters, parseGradeSheet, planImport, REASONS, titleCase, toLines, toTrackerCourse
} from '../js/gradesheet.js';

const item = (str, x, y, page = 1) => ({ str, x, y, width: str.length * 4, height: 8, page });

// Each row is one string (placed at the code column) or a list of [x, text] cells
const sheet = (rows, page = 1) => rows.flatMap((row, index) => {
    const cells = typeof row === 'string' ? [[50, row]] : row;
    return cells.map(([x, str]) => item(str, x, 100 + index * 14, page));
});

const HEADER = [
    'BRAC University',
    'GRADE SHEET',
    'Student ID : 00000000',
    'Name : Sample Person',
    [[45, 'Course No'], [105, 'Course Title'], [370, 'Credits Earned'], [435, 'Grade'], [495, 'Grade Points']]
];
const course = (code, title, credits, grade, points) => [
    [50, code], ...(title ? [[105, title]] : []), [387, credits], [433, grade], ...(points === undefined ? [] : [[510, points]])
];
const totals = (gpa, cgpa, earned = '3.00') => [
    `SEMESTER Credits Attempted ${earned} Credits Earned ${earned} GPA ${gpa}`,
    `CUMULATIVE Credits Attempted ${earned} Credits Earned ${earned} CGPA ${cgpa}`
];
const semester = (name, courses, gpa = '3.30', cgpa = gpa, earned) => [`SEMESTER: ${name}`, ...courses, ...totals(gpa, cgpa, earned)];
const parse = (...rows) => parseGradeSheet(sheet([...HEADER, ...rows]));
const only = (...rows) => parse(...semester('FALL 2031', rows)).semesters[0].courses;

const BASIC = semester('FALL 2031', [course('XYZ101', 'INTRODUCTION TO EXAMPLES', '3.00', 'B+', '3.30')]);

test('reads semesters, courses and the official figures', () => {
    const parsed = parse(...BASIC, ...semester('SPRING 2032', [course('XYZ202L', 'EXAMPLE LAB', '1.50', 'A', '4.00')], '4.00', '3.53', '1.50'));
    assert.deepEqual(parsed.semesters.map(s => [s.name, s.officialGpa]), [['Fall 2031', 3.3], ['Spring 2032', 4]]);
    assert.deepEqual(parsed.semesters[0].courses, [{ code: 'XYZ101', title: 'INTRODUCTION TO EXAMPLES', credits: 3, grade: 'B+', points: 3.3 }]);
    assert.deepEqual(parsed.semesters[1].courses[0], { code: 'XYZ202L', title: 'EXAMPLE LAB', credits: 1.5, grade: 'A', points: 4 });
    assert.equal(parsed.officialCgpa, 3.53);
    assert.deepEqual(parsed.warnings, []);
});

test('nothing about the student is returned', () => {
    const result = JSON.stringify(parse(...BASIC));
    assert.ok(!result.includes('Sample Person') && !result.includes('00000000'));
});

test('item order and splitting do not matter', () => {
    const items = sheet([...HEADER, ...BASIC]);
    // Break every item into single characters that touch, then shuffle them
    const pieces = items.flatMap(({ str, x, y }) => [...str].map((letter, i) => ({ str: letter, x: x + i * 4, y, width: 4, height: 8, page: 1 })));
    const shuffled = pieces.map((piece, i) => [(i * 7919) % pieces.length, piece]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]);
    assert.deepEqual(parseGradeSheet(shuffled), parseGradeSheet(items));
});

test('lines: small baseline differences join, doubled text is read once', () => {
    const lines = toLines([item('world', 90, 101), item('Hello', 60, 100), item('Hello', 60.3, 100)]);
    assert.deepEqual(lines.map(line => line.text), ['Hello world']);
});

test('a title running into the next column, and a wrapped last word that looks like a heading', () => {
    const lines = toLines([item('A LONG INVENTED TITLE', 105, 100), item('3.00', 160, 100)]);
    assert.equal(lines[0].text, 'A LONG INVENTED TITLE 3.00');
    const [a] = only(course('XYZ101', 'COUNTING', '3.00', 'B+', '3.30'), [[105, 'POINTS']]);
    assert.equal(a.title, 'COUNTING POINTS');
});

test('wrapped titles: after the figures, before them, and around them', () => {
    const [a] = only(course('XYZ101', 'A VERY LONG TITLE ABOUT', '3.00', 'B+', '3.30'), [[105, 'MANY EXAMPLES']]);
    assert.equal(a.title, 'A VERY LONG TITLE ABOUT MANY EXAMPLES');

    const [b] = only([[50, 'XYZ101'], [105, 'A TITLE THAT WRAPS']], [[105, 'BEFORE ITS FIGURES'], [387, '3.00'], [433, 'B+'], [510, '3.30']]);
    assert.deepEqual([b.title, b.points], ['A TITLE THAT WRAPS BEFORE ITS FIGURES', 3.3]);

    // Figures centred beside a two-line title
    const rows = sheet([...HEADER, 'SEMESTER: FALL 2031', course('XYZ100', 'FIRST', '3.00', 'B+', '3.30')]);
    const y = 100 + 6 * 14;
    const centred = [item('UPPER HALF', 105, y + 7), item('XYZ101', 50, y + 12), item('3.00', 387, y + 12),
        item('B+', 433, y + 12), item('3.30', 510, y + 12), item('LOWER HALF', 105, y + 17)];
    const [first, second] = parseGradeSheet([...rows, ...centred]).semesters[0].courses;
    assert.deepEqual([first.title, second.title], ['FIRST', 'UPPER HALF LOWER HALF']);
});

test('a semester continues over a page break with repeated headers', () => {
    const one = sheet([...HEADER, 'SEMESTER: FALL 2031', course('XYZ101', 'ONE', '3.00', 'B+', '3.30'), 'Page 1 of 2']);
    for (const head of [HEADER, HEADER.slice(0, 4), [...HEADER, 'SEMESTER: FALL 2031 (Continued)']]) {
        const two = sheet([...head, course('XYZ102', 'TWO', '3.00', 'B+', '3.30'), ...totals('3.30', '3.30', '6.00')], 2);
        const parsed = parseGradeSheet([...two, ...one]);
        assert.deepEqual(parsed.semesters.map(s => s.courses.map(c => c.code)), [['XYZ101', 'XYZ102']]);
        assert.equal(parsed.semesters[0].courses[1].title, 'TWO');
        assert.deepEqual(parsed.warnings, []);
    }
});

test('totals at the top of the next page still belong to the semester', () => {
    const one = sheet([...HEADER, 'SEMESTER: FALL 2031', course('XYZ101', 'ONE', '3.00', 'B+', '3.30'),
        course('XYZ102', 'TWO', '0.00', 'F', '0.00'), 'Page 1 of 2']);
    const two = sheet(['BRAC University', 'Page 2 of 2', 'GRADE SHEET', 'UNOFFICIAL COPY', HEADER.at(-1),
        'SEMESTER Credits Attempted 6.00 Credits Earned 3.00 GPA 1.65',
        'CUMULATIVE Credits Attempted 6.00 Credits Earned 3.00 CGPA 1.65'], 2);
    const parsed = parseGradeSheet([...one, ...two]);
    const [{ officialGpa, creditsAttempted, creditsEarned }] = parsed.semesters;
    assert.deepEqual([parsed.semesters.length, officialGpa, creditsAttempted, creditsEarned, parsed.officialCgpa], [1, 1.65, 6, 3, 1.65]);
    assert.deepEqual(parsed.warnings, []);
    assert.equal(planImport(parsed, []).semesters[0].courses[1].credits, '3');
});

test('grades without points: blank, dash or zero', () => {
    const courses = only(
        course('XYZ101', 'ONE', '3.00', 'B+', '3.30'),
        course('XYZ102', 'TWO', '0.00', 'W'),
        course('XYZ103', 'THREE', '0.00', 'I', '-'),
        course('XYZ104', 'FOUR', '0.00', 'P', '0.00'),
        course('XYZ105', 'FIVE', '0.00', 'F', '0.00')
    );
    assert.deepEqual(courses.map(c => [c.grade, c.points]), [['B+', 3.3], ['W', null], ['I', null], ['P', null], ['F', 0]]);
});

test('anything unreadable is reported, never guessed', () => {
    const parsed = parse(
        ...semester('FALL 2031', [
            course('XYZ101', 'GOOD', '3.00', 'B+', '3.30'),
            course('XYZ102', 'NO GRADE HERE', '3.00', '??'),
            course('XY-ODD', 'STRANGE CODE', '3.00', 'A', '4.00'),
            course('XYZ103', 'TOO MANY POINTS', '3.00', 'A', '9.00'),
            course('XYZ104', 'MARKED', '3.00', 'B', '(XX)'),
            course('XYZ105', 'NO POINTS', '3.00', 'A')
        ], '3.30', '3.30', '12.00'),
        'XYZ999 STRAY 3.00 A 4.00'
    );
    assert.deepEqual(parsed.semesters[0].courses.map(c => [c.code, c.points]),
        [['XYZ101', 3.3], ['XYZ103', null], ['XYZ104', null], ['XYZ105', null]]);
    const warnings = parsed.warnings.join('\n');
    for (const part of ['NO GRADE HERE', 'STRANGE CODE', 'above 4.00', 'XYZ104', 'XYZ105', 'XYZ999', 'earned credits']) {
        assert.ok(warnings.includes(part), part);
    }
});

test('a mark beside the grade is kept with the points; only unknown marks warn', () => {
    for (const mark of ['NT', 'RP', 'RT', 'XX']) {
        const parsed = parse(...semester('FALL 2031', [course('XYZ101', 'ONE', '3.00', `B+ (${mark})`, '3.30')]));
        const [read] = parsed.semesters[0].courses;
        assert.deepEqual([read.points, read.mark], [3.3, mark]);
        assert.equal(parsed.warnings.join().includes(`(${mark})`), mark === 'XX', mark);
        assert.equal(parsed.warnings.length, mark === 'XX' ? 1 : 0, mark);
    }
});

test('long numbers are not quoted back', () => {
    const parsed = parse(...semester('FALL 2031', ['Something odd 12345678']));
    assert.ok(parsed.warnings.length > 0 && !parsed.warnings.join().includes('12345678'));
});

test('footers after the last semester are ignored', () => {
    assert.deepEqual(parse(...BASIC, 'End of transcript', 'Controller of Examinations').warnings, []);
});

test('scans and other documents are rejected with their own errors', () => {
    const rejects = (items, code) => assert.throws(() => parseGradeSheet(items),
        error => error instanceof GradeSheetError && error.code === code);
    rejects([], 'no-text');
    rejects([item('  ', 50, 100)], 'no-text');
    rejects([item('An ordinary letter', 50, 100)], 'not-grade-sheet');
    rejects(sheet(['GRADE SHEET', 'nothing else']), 'not-grade-sheet');
});

test('title case', () => {
    assert.equal(titleCase('INTRODUCTION TO EXAMPLES'), 'Introduction to Examples');
    assert.equal(titleCase('THE ART OF THE EXAMPLE II'), 'The Art of the Example II');
    assert.equal(titleCase('SAMPLES: A STUDY IV'), 'Samples: A Study IV');
    assert.equal(titleCase("SELF-MADE WIDGETS & THEIR MAKERS' TOOLS III"), "Self-Made Widgets & Their Makers' Tools III");
    assert.equal(titleCase('Already Mixed of iOS'), 'Already Mixed of iOS');
    assert.equal(courseName({ code: 'XYZ101', title: '' }), 'XYZ101');
    assert.equal(courseName({ code: 'XYZ101', title: 'BASKET WEAVING I' }), 'XYZ101 - Basket Weaving I');
});

const c = (code, grade, points, credits = 3) => ({ code, title: 'T', credits, grade, points });
const parsedOf = (...semesters) => ({ semesters: semesters.map(([name, ...courses]) => ({ name, courses })), officialCgpa: 3, warnings: [] });
const ticks = plan => plan.semesters.map(s => s.courses.map(course => [course.counted, course.reason]));

test('plan: every course is kept; those without points and earlier attempts are not counted', () => {
    const plan = planImport(parsedOf(
        ['Spring 2031', c('A', 'F', 0), c('B', 'C', 2), c('D', 'W', null), c('E', 'I', null), c('G', 'P', null), c('H', 'B', null)],
        ['Fall 2031', c('A', 'B', 3), c('B', 'W', null)]
    ), []);
    assert.deepEqual(ticks(plan), [
        [[false, REASONS.retaken], [true, null], [false, REASONS.W], [false, REASONS.I], [false, REASONS.P], [false, REASONS.noPoints]],
        [[true, null], [false, REASONS.W]]
    ]);
    assert.equal(plan.semesters[0].courses[2].points, '');
});

test('plan: an F counts, unknown credits are asked for, unusual grades count with a note', () => {
    const [f, zero, odd] = planImport(parsedOf(['Fall 2031', c('A', 'F', 0), c('B', 'F', 0, 0), c('D', 'Z', 2)]), []).semesters[0].courses;
    assert.deepEqual([f.counted, f.needsCredits], [true, false]);
    assert.deepEqual([zero.counted, zero.needsCredits, zero.credits], [true, true, '0']);
    assert.deepEqual([odd.counted, odd.note], [true, REASONS.unusual]);
});

const marked = (mark, ...args) => ({ ...c(...args), mark });
const failed = (code) => c(code, 'F', 0, 0);
// semesters: [name, attempted, gpa, ...courses]
const withTotals = (...semesters) => planImport({
    semesters: semesters.map(([name, creditsAttempted, officialGpa, ...courses]) => ({ name, courses, creditsAttempted, officialGpa })),
    officialCgpa: null, warnings: []
}, []).semesters.map(s => s.courses);
const figures = courses => courses.map(course => [course.credits, course.counted, course.reason, course.note]);
const counted = n => `F counts as ${n} credits`;
const unknown = course => assert.deepEqual([course.credits, course.counted, course.needsCredits, course.note], ['0', true, true, null]);

test('plan: an NT attempt is not counted, and the RP or RT attempt is', () => {
    const [first, later] = planImport(parsedOf(
        ['Spring 2031', marked('NT', 'A', 'C-', 1.7), c('B', 'D', 1), marked('NT', 'D', 'C', 2)],
        ['Fall 2031', marked('RP', 'A', 'A', 4), marked('RT', 'B', 'B', 3)]
    ), []).semesters.map(s => figures(s.courses));
    assert.deepEqual(first, [['3', false, REASONS.retaken, null], ['3', false, REASONS.retaken, null],
        ['3', false, REASONS.notCounted, null]]);
    assert.deepEqual(later, [['3', true, null, null], ['3', true, null, null]]);
});

test('plan: NT on the later attempt leaves the earlier one counted', () => {
    assert.deepEqual(ticks(planImport(parsedOf(
        ['Spring 2031', c('A', 'B', 3)],
        ['Fall 2031', marked('NT', 'A', 'C', 2)]
    ), [])), [[[true, null]], [[false, REASONS.notCounted]]]);
});

test('plan: an F gets the credits left over from the semester total', () => {
    const [courses] = withTotals(['Fall 2031', 9, 2.1, c('A', 'B', 3), failed('B'), c('D', 'B+', 3.3)]);
    assert.deepEqual(figures(courses)[1], ['3', true, null, counted(3)]);
    // No GPA printed: the total alone is used
    assert.equal(withTotals(['Fall 2031', 7.5, null, c('A', 'B', 3), failed('B')])[0][1].credits, '4.5');
});

test('plan: two Fs share what is left, after other attempts are taken out', () => {
    const [equal] = withTotals(['Fall 2031', 9, 1, c('A', 'B', 3), failed('B'), failed('D')]);
    assert.deepEqual(equal.map(x => x.credits), ['3', '3', '3']);
    const [known] = withTotals(
        ['Spring 2031', 7, 1.29, c('A', 'B', 3), failed('B'), failed('D')],
        ['Fall 2031', 1, 3, c('B', 'B', 3, 1)]
    );
    assert.deepEqual(known.map(x => x.credits), ['3', '1', '3']);
    // No believable split: left for the user
    const [odd] = withTotals(['Fall 2031', 3.5, 2.57, c('A', 'B', 3), failed('B'), failed('D')]);
    unknown(odd[1]);
});

test('plan: a total that the GPA contradicts, or none, falls back', () => {
    for (const [attempted, gpa] of [[9, 3], [null, 2.1], [3, 3], [15, 0.6]]) {
        const [courses] = withTotals(['Fall 2031', attempted, gpa, c('A', 'B', 3), failed('B')]);
        unknown(courses[1]);
        // Another attempt at the course supplies the credits
        const [, later] = withTotals(['Spring 2032', 3, 4, c('B', 'A', 4, 4)], ['Fall 2031', attempted, gpa, c('A', 'B', 3), failed('B')]);
        assert.equal(later[1].credits, '4');
    }
});

test('plan: courses without points are only allowed for when the answer is unique', () => {
    const [w] = withTotals(['Fall 2031', 6, 1.5, c('A', 'B', 3), failed('B'), c('W1', 'W', null, 0)]);
    assert.equal(w[1].credits, '3');
    // A P with printed credits may or may not be in the total: 3 or 6
    const [p] = withTotals(['Fall 2031', 9, 1, c('A', 'B', 3), failed('B'), c('P1', 'P', null)]);
    unknown(p[1]);
    // Only one of the two readings is a believable course
    const [one] = withTotals(['Fall 2031', 6, 1.5, c('A', 'B', 3), failed('B'), c('P1', 'P', null)]);
    assert.equal(one[1].credits, '3');
    // With nothing but an F, a GPA of 0 cannot confirm the total
    const [zero] = withTotals(['Fall 2031', 6, 0, failed('B'), c('W1', 'W', null, 0)]);
    unknown(zero[0]);
});

test('plan: an F marked NT, then a retake that is also an F', () => {
    const [first, later] = withTotals(
        ['Spring 2031', 6, 1.5, c('A', 'B', 3), { ...failed('B'), mark: 'NT' }],
        ['Fall 2031', 6, 1.5, c('D', 'B', 3), { ...failed('B'), mark: 'RP' }]
    );
    assert.deepEqual(figures(first)[1], ['3', false, REASONS.retaken, null]);
    assert.deepEqual(figures(later)[1], ['3', true, null, counted(3)]);
});

test('plan: semesters already in the tracker match by term and year', () => {
    const plan = planImport(parsedOf(['Spring 2031', c('A', 'A', 4)], ['Fall 2031', c('B', 'A', 4)], ['Summer 2031', c('D', 'A', 4)]),
        [{ name: 'New Semester', courses: [] }, { name: 'fall 31', courses: [] }, { name: 'Summer 2030', courses: [] }, { name: 'Spring', courses: [] }]);
    assert.deepEqual(plan.semesters.map(s => s.replaceIndex), [null, 1, null]);
});

test('plan: replacing is the default only if nothing typed could be lost', () => {
    const quick = (name, more) => ({ name, mode: 'quick', components: [], ...more });
    const replaces = (...courses) => planImport(parsedOf(['Fall 2031', c('XYZ101', 'A', 4), c('XYZ102', 'W', null)]),
        [{ name: 'Fall 2031', courses }]).semesters[0].replace;
    assert.ok(replaces(quick('XYZ101 - One'), quick('xyz 102', { retaken: true })));
    assert.ok(replaces());
    assert.ok(!replaces(quick('XYZ101'), quick('XYZ103')), 'a course the sheet does not have');
    assert.ok(!replaces(quick('My course')), 'no course code');
    assert.ok(!replaces(quick('XYZ101', { mode: 'detailed' })), 'Marks view');
    assert.ok(!replaces(quick('XYZ101', { components: [{ name: 'Quiz' }] })), 'typed components');
});

test('merge: replace in place, append the rest newest first, leave others alone', () => {
    const existing = [{ name: 'Now' }, { name: 'Fall 25' }, { name: 'Other' }];
    const picked = [
        { replaceIndex: null, semester: { name: 'Spring 2024' } },
        { replaceIndex: 1, semester: { name: 'Fall 2025' } },
        { replaceIndex: null, semester: { name: 'Summer 2024' } }
    ];
    assert.deepEqual(mergeSemesters(existing, picked).map(s => s.name), ['Now', 'Fall 2025', 'Other', 'Summer 2024', 'Spring 2024']);
    assert.equal(existing[1].name, 'Fall 25');
    assert.deepEqual(toTrackerCourse({ name: 'N', credits: '3', points: '3.30' }),
        { name: 'N', credits: '3', components: [], manualCGPA: '3.30', bonusMarks: '0', mode: 'quick' });
    assert.equal(toTrackerCourse({ name: 'N', credits: '3', points: '', counted: false }).retaken, true);
});

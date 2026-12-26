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
            course('XYZ104', 'MARKED', '3.00', 'B', '(RT)'),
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

test('a mark beside the grade keeps the printed points and warns', () => {
    const parsed = parse(...semester('FALL 2031', [[[50, 'XYZ101'], [105, 'ONE'], [387, '3.00'], [433, 'B+ (RT)'], [510, '3.30']]]));
    assert.equal(parsed.semesters[0].courses[0].points, 3.3);
    assert.match(parsed.warnings.join(), /\(RT\)/);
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
const ticks = plan => plan.semesters.map(s => s.courses.map(course => [course.selected, course.reason]));

test('plan: courses without points and earlier attempts are not ticked', () => {
    const plan = planImport(parsedOf(
        ['Spring 2031', c('A', 'F', 0), c('B', 'C', 2), c('D', 'W', null)],
        ['Fall 2031', c('A', 'B', 3), c('B', 'W', null)]
    ), []);
    assert.deepEqual(ticks(plan), [
        [[false, REASONS.retaken], [true, null], [false, REASONS.noPoints]],
        [[true, null], [false, REASONS.noPoints]]
    ]);
    assert.equal(plan.semesters[0].courses[2].points, '');
});

test('plan: an F counts, a zero-credit F is explained, unusual grades are not ticked', () => {
    const [[f, zero, odd]] = ticks(planImport(parsedOf(['Fall 2031', c('A', 'F', 0), c('B', 'F', 0, 0), c('D', 'Z', 2)]), []));
    assert.deepEqual(f, [true, null]);
    assert.ok(zero[0] && /0 credits/.test(zero[1]));
    assert.deepEqual(odd, [false, REASONS.unusual]);
});

test('plan: semesters already in the tracker match by term and year', () => {
    const plan = planImport(parsedOf(['Spring 2031', c('A', 'A', 4)], ['Fall 2031', c('B', 'A', 4)], ['Summer 2031', c('D', 'A', 4)]),
        [{ name: 'New Semester' }, { name: 'fall 31' }, { name: 'Summer 2030' }, { name: 'Spring' }]);
    assert.deepEqual(plan.semesters.map(s => [s.selected, s.replaceIndex, s.reason]),
        [[true, null, null], [false, 1, REASONS.inTracker], [true, null, null]]);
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
});

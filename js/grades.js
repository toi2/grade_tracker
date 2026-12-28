// Pure grade calculations. No DOM access.

// [cut-off, letter, points, whether a mark up to 0.5 below the cut-off rounds up to it]
// This is BRAC University's scale, the default. A user's own scale has the same shape, highest first.
export const GRADE_SCALE = [
    [97, 'A+', 4.0, false],
    [90, 'A', 4.0, true],
    [85, 'A-', 3.7, true],
    [80, 'B+', 3.3, true],
    [75, 'B', 3.0, true],
    [70, 'B-', 2.7, true],
    [65, 'C+', 2.3, true],
    [60, 'C', 2.0, true],
    [57, 'C-', 1.7, true],
    [55, 'D+', 1.3, true],
    [52, 'D', 1.0, true],
    [50, 'D-', 0.7, true]
];

// Marks that add up to a cut-off exactly can come out a hair below it in floating point
// (56.5 out of 100 gives 56.49999999999999), so allow for that.
const FLOAT_NOISE = 1e-9;

export const gradeFor = (percent, scale = GRADE_SCALE) => {
    const row = scale.find(([cutOff, , , roundsUp]) => percent + FLOAT_NOISE >= (roundsUp ? cutOff - 0.5 : cutOff));
    return row ? { letter: row[1], points: row[2] } : { letter: 'F', points: 0.0 };
};

// The highest CGPA the scale can give
export const maxPoints = (scale = GRADE_SCALE) => Math.max(...scale.map(row => row[2]));

// Grade points with the usual 1 decimal, or 2 where 1 would change the value
export const formatPoints = (points) => Number(points.toFixed(1)) === points ? points.toFixed(1) : String(Number(points.toFixed(2)));

export const isDefaultScale = (scale) => JSON.stringify(scale) === JSON.stringify(GRADE_SCALE);

// Checks rows in any order. Returns { errors, scale }: scale is the rows sorted highest first,
// or null if there are errors. Each error is { message, field, rows }, rows being positions in
// the input so that the fields can be marked. Field is 0 minimum, 1 letter or 2 points.
export const validateScale = (rows) => {
    const errors = [];
    const fail = (message, field = null, bad = []) => errors.push({ message, field, rows: bad });
    const isRow = (row) => Array.isArray(row) && row.length === 4 && typeof row[0] === 'number'
        && typeof row[1] === 'string' && typeof row[2] === 'number' && typeof row[3] === 'boolean';
    if (!Array.isArray(rows) || !rows.every(isRow)) {
        fail('The grading scale is not in the expected form.');
        return { errors, scale: null };
    }
    if (rows.length < 1) fail('Add at least one grade.');
    if (rows.length > 20) fail('A scale can have at most 20 grades.');

    const clean = rows.map(([cutOff, letter, points, roundsUp]) => [cutOff, letter.trim(), points, roundsUp]);
    const check = (message, field, wrong) => {
        const bad = clean.map((row, index) => index).filter(index => wrong(clean[index], index));
        if (bad.length) fail(message, field, bad);
    };
    const letters = clean.map(row => row[1].toUpperCase());
    check('Every grade needs a letter.', 1, row => row[1] === '');
    check('A letter can be at most 5 characters.', 1, row => row[1].length > 5);
    check('F is what a mark below the lowest row gets, so it cannot be a row.', 1, (row, index) => letters[index] === 'F');
    check('Each letter can be used only once.', 1, (row, index) => row[1] !== '' && letters.indexOf(letters[index]) !== letters.lastIndexOf(letters[index]));
    check('Every minimum % must be above 0 and at most 100.', 0, row => !(row[0] > 0 && row[0] <= 100));
    check('Every points value must be from 0 to 100.', 2, row => !(row[2] >= 0 && row[2] <= 100));
    if (clean.length && clean.every(row => row[2] === 0)) fail('At least one grade needs points above 0.', 2, clean.map((row, index) => index));
    if (errors.length) return { errors, scale: null };

    const threshold = ([cutOff, , , roundsUp]) => roundsUp ? cutOff - 0.5 : cutOff;
    const order = clean.map((row, index) => index)
        .sort((a, b) => clean[b][0] - clean[a][0] || threshold(clean[b]) - threshold(clean[a]));
    order.slice(1).forEach((index, position) => {
        const above = order[position];
        if (threshold(clean[above]) - threshold(clean[index]) <= FLOAT_NOISE) {
            fail('Two grades start at the same mark. Change a minimum % or "rounds up" (which starts a grade 0.5 lower).', 0, [above, index]);
        }
        if (clean[above][2] < clean[index][2]) fail('A higher grade cannot have fewer points than a lower one.', 2, [above, index]);
    });
    return { errors, scale: errors.length ? null : order.map(index => clean[index]) };
};

// Accepts exactly what an <input type="number"> accepts, so stored text such as "12abc"
// counts as blank, matching what the field shows.
export const toNumber = (text) =>
    /^-?(\d+|\d*\.\d+)([eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN;

const chartCategory = (name) => {
    const lower = name.toLowerCase();
    if (lower.includes('assign')) return 'Assignments';
    if (lower.includes('quiz')) return 'Quizzes';
    if (lower.includes('midterm') || lower.includes('final') || lower.includes('exam')) return 'Exams';
    if (lower.includes('particip') || lower.includes('attend')) return 'Participation';
    return 'Other';
};

// Weight total and weight per chart category, counting every component that has a weight.
export const weightSummary = (components) => {
    let totalWeight = 0;
    const categories = {};
    components.forEach(component => {
        const weight = toNumber(component.weight);
        if (Number.isNaN(weight)) return;
        totalWeight += weight;
        const category = chartCategory(component.name);
        categories[category] = (categories[category] || 0) + weight;
    });
    return { totalWeight, categories };
};

// { percent, letter, cgpa }. cgpa is null when the course has nothing to count;
// percent and letter are null in quick mode or without marks.
export const courseResult = (course, scale = GRADE_SCALE) => {
    if (course.mode === 'quick') {
        const manual = toNumber(course.manualCGPA);
        return { percent: null, letter: null, cgpa: manual >= 0 && manual <= maxPoints(scale) ? manual : null };
    }

    let weightedScore = 0;
    let markedWeight = 0;
    course.components.forEach(component => {
        const score = toNumber(component.score);
        const outOf = toNumber(component.outOf);
        const weight = toNumber(component.weight);
        if (!Number.isNaN(weight) && !Number.isNaN(score) && outOf > 0) {
            weightedScore += (score / outOf) * weight;
            markedWeight += weight;
        }
    });

    if (!(markedWeight > 0)) return { percent: null, letter: null, cgpa: null };

    const percent = (weightedScore / markedWeight) * 100 + (toNumber(course.bonusMarks) || 0);
    const { letter, points } = gradeFor(percent, scale);
    return { percent, letter, cgpa: points };
};

// What must be scored on the unmarked work to finish with the target grade.
// Every answer is checked by filling that work in and asking courseResult, so the two agree.
// status: 'weights' (cannot answer), 'final' (nothing left), 'secured', 'needed' or 'impossible'.
export const targetNeed = (course, target, scale = GRADE_SCALE) => {
    const rank = (letter) => scale.findIndex(row => row[1] === letter);
    const [cutOff, , , roundsUp] = scale[rank(target)];
    const threshold = roundsUp ? cutOff - 0.5 : cutOff;
    // Asks gradeFor, so the answer cannot disagree with the grade the card shows
    const meets = (percent) => {
        const found = rank(gradeFor(percent, scale).letter); // -1 is an F
        return found !== -1 && found <= rank(target);
    };
    const slack = 1e-9; // for sums such as 0.1 + 0.2

    let totalWeight = 0;
    let markedWeight = 0;
    let weightedScore = 0;
    let unmarkedWeight = 0;
    let negative = false;
    const unmarked = [];
    course.components.forEach((component, index) => {
        const score = toNumber(component.score);
        const outOf = toNumber(component.outOf);
        const weight = toNumber(component.weight);
        if (Number.isNaN(weight)) return;
        if (weight < 0) negative = true;
        totalWeight += weight;
        if (!Number.isNaN(score) && outOf > 0) {
            markedWeight += weight;
            weightedScore += (score / outOf) * weight;
        } else if (weight > 0) {
            unmarkedWeight += weight;
            unmarked.push({ component, index, outOf });
        }
    });

    if (negative || totalWeight > 100 + slack) return { status: 'weights', totalWeight, negative };

    const missing = 100 - totalWeight > slack ? 100 - totalWeight : 0;
    const remaining = unmarkedWeight + missing;
    if (remaining === 0) {
        const { percent } = courseResult(course, scale);
        return { status: 'final', percent, met: meets(percent) };
    }

    const reachesWith = (components) =>
        meets(courseResult({ ...course, mode: 'detailed', components }, scale).percent);
    // Every unmarked component, and the weight not entered yet, at the same percentage
    const reaches = (percent) => {
        const filled = { score: String(percent), outOf: '100' };
        const components = course.components.slice();
        unmarked.forEach(({ component, index }) => {
            components[index] = { ...component, ...filled };
        });
        if (missing) components.push({ name: '', ...filled, weight: String(missing) });
        return reachesWith(components);
    };

    const bonus = toNumber(course.bonusMarks) || 0;
    const exact = (((threshold - bonus) * (markedWeight + remaining)) / 100 - weightedScore) / remaining * 100;
    const answer = { exact, remaining, missing, marks: null };
    if (reaches(0)) return { ...answer, status: 'secured' };

    // Round up to one decimal; the small allowance stops an exact 80 becoming 80.1
    const roundUp = (value) => Math.max(Math.ceil(value * 10 - 1e-7), 1);
    let tenths = roundUp(exact);
    while (tenths <= 1000 && !reaches(tenths / 10)) tenths++;
    if (tenths > 1000) return { ...answer, status: 'impossible', need: tenths / 10 };
    answer.need = tenths / 10;

    // With a single entered component left, also say it in marks
    const [last] = unmarked;
    if (unmarked.length === 1 && !missing && last.outOf > 0) {
        const reachesMarks = (score) => {
            const components = course.components.slice();
            components[last.index] = { ...last.component, score: String(score) };
            return reachesWith(components);
        };
        // "Out Of" can have more decimals than the answer, so full marks is the ceiling
        let marksTenths = roundUp((exact / 100) * last.outOf);
        let score = Math.min(marksTenths / 10, last.outOf);
        while (score < last.outOf && !reachesMarks(score)) score = Math.min(++marksTenths / 10, last.outOf);
        if (reachesMarks(score)) answer.marks = { score, outOf: last.outOf, name: last.component.name };
    }
    return { ...answer, status: 'needed' };
};

// Credits and unrounded grade points of the courses that count: those with a grade and credits,
// except attempts that were retaken later (only the latest attempt counts).
export const cgpaTotals = (courses, scale = GRADE_SCALE) => {
    let points = 0;
    let credits = 0;
    courses.forEach(course => {
        const courseCredits = toNumber(course.credits);
        if (course.retaken) return;
        const { cgpa } = courseResult(course, scale);
        if (cgpa !== null && courseCredits > 0) {
            points += cgpa * courseCredits;
            credits += courseCredits;
        }
    });
    return { credits, points };
};

// Credit-weighted average of the courses that have a grade, or null if none do.
// Uses exact values; rounding happens only when the result is displayed.
export const averageCGPA = (courses, scale = GRADE_SCALE) => {
    const { credits, points } = cgpaTotals(courses, scale);
    return credits > 0 ? points / credits : null;
};

export const formatCGPA = (cgpa) => cgpa === null ? '\u2013' : cgpa.toFixed(2);

// { year, term } as read from a semester name; year is null and term 0 when not found
export const semesterSortValue = (name) => {
    const lower = name.toLowerCase();
    // The first word that is a 4-digit or 2-digit year
    const word = lower.split(' ').find(part => /^(\d{4}|\d{2})$/.test(part));
    const year = word === undefined ? null : (word.length === 2 ? 2000 : 0) + parseInt(word, 10);
    const term = lower.includes('fall') ? 3 : lower.includes('summer') ? 2 : lower.includes('spring') ? 1 : 0;
    return { year, term };
};

// Newest first; names without a year go last.
export const compareSemesters = (a, b) => {
    const x = semesterSortValue(a.name);
    const y = semesterSortValue(b.name);
    if (x.year === null && y.year === null) return 0;
    if (x.year === null) return 1;
    if (y.year === null) return -1;
    return x.year !== y.year ? y.year - x.year : y.term - x.term;
};

// Letters then digits at the start of a course name, such as CSE110 or CSE-110L
export const CODE_PATTERN = '[A-Z]{2,4}[ -]?\\d{3}[A-Z]?(?![A-Za-z0-9])';
const NAME_CODE = new RegExp(`^\\s*${CODE_PATTERN}`, 'i');

// "cse 110" and "CSE-110" are both CSE110; null if the name has no code
export const courseCode = (name) => NAME_CODE.exec(name)?.[0].replace(/[\s-]/g, '').toUpperCase() ?? null;

// Earlier attempts that still count although a later one does too: a Map from the course to
// { code, semester }, semester being the name of the latest such term. Only a hint for the
// user, so semesters without a readable year and term are left out.
export const retakeHints = (semesters, scale = GRADE_SCALE) => {
    const attempts = new Map(); // code -> counting attempts
    semesters.forEach(semester => {
        const { year, term } = semesterSortValue(semester.name);
        if (year === null || term === 0) return;
        semester.courses.forEach(course => {
            const code = courseCode(course.name);
            if (!code || course.retaken || courseResult(course, scale).cgpa === null) return;
            if (!attempts.has(code)) attempts.set(code, []);
            attempts.get(code).push({ course, semester: semester.name.trim(), when: year * 10 + term });
        });
    });

    const hints = new Map();
    attempts.forEach((list, code) => {
        const latest = list.reduce((a, b) => b.when > a.when ? b : a);
        list.filter(attempt => attempt.when < latest.when)
            .forEach(attempt => hints.set(attempt.course, { code, semester: latest.semester }));
    });
    return hints;
};

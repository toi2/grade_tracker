// Pure grade calculations. No DOM access.

// [cut-off, letter, points, whether a mark up to 0.5 below the cut-off rounds up to it]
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

export const gradeFor = (percent) => {
    const row = GRADE_SCALE.find(([cutOff, , , roundsUp]) => percent >= (roundsUp ? cutOff - 0.5 : cutOff));
    return row ? { letter: row[1], points: row[2] } : { letter: 'F', points: 0.0 };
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
export const courseResult = (course) => {
    if (course.mode === 'quick') {
        const manual = toNumber(course.manualCGPA);
        return { percent: null, letter: null, cgpa: manual >= 0 && manual <= 4 ? manual : null };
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
    const { letter, points } = gradeFor(percent);
    return { percent, letter, cgpa: points };
};

// Credit-weighted average of the courses that have a grade, or null if none do.
// Uses exact values; rounding happens only when the result is displayed.
export const averageCGPA = (courses) => {
    let totalPoints = 0;
    let totalCredits = 0;
    courses.forEach(course => {
        const credits = toNumber(course.credits);
        const { cgpa } = courseResult(course);
        if (cgpa !== null && credits > 0) {
            totalPoints += cgpa * credits;
            totalCredits += credits;
        }
    });
    return totalCredits > 0 ? totalPoints / totalCredits : null;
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

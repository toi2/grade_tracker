// The printable summary: a page of its own, built just before printing and shown only on paper.
// Text the user typed is only ever put in with textContent.

import { averageCGPA, cgpaTotals, courseResult, formatCGPA, formatPoints, GRADE_SCALE, toNumber } from './grades.js';
import { isFinished } from './progress.js';

// Quick Add stores points only, so a letter is given only where one grade has exactly those
export const letterFor = (points, scale) => {
    const matches = [...scale.map(row => [row[1], row[2]]), ['F', 0]].filter(row => row[1] === points);
    return matches.length === 1 ? matches[0][0] : '';
};

const courseSummary = (course, scale) => {
    const { letter, cgpa } = courseResult(course, scale);
    let note = '';
    if (course.retaken) note = 'Retaken, not counted';
    else if (cgpa === null) note = 'No marks yet';
    else if (!(toNumber(course.credits) > 0)) note = 'No credits, not counted';
    else if (!isFinished(course, cgpa)) note = 'In progress (estimate)';
    return {
        name: course.name.trim() || 'Unnamed course',
        credits: course.credits,
        letter: cgpa === null ? '' : course.mode === 'quick' ? letterFor(cgpa, scale) : letter,
        points: cgpa === null ? '' : formatPoints(cgpa),
        note
    };
};

export const summaryOf = (semesters, scale = GRADE_SCALE) => {
    const courses = semesters.flatMap(semester => semester.courses);
    return {
        cgpa: formatCGPA(averageCGPA(courses, scale)),
        credits: Number(cgpaTotals(courses, scale).credits.toFixed(2)),
        semesters: semesters.map(semester => ({
            name: semester.name.trim() || 'Unnamed semester',
            cgpa: formatCGPA(averageCGPA(semester.courses, scale)),
            courses: semester.courses.map(course => courseSummary(course, scale))
        }))
    };
};

const COLUMNS = ['Course', 'Credits', 'Grade', 'Points', 'Notes'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];

// The semester's name is a header row, so it repeats on every page its table reaches and is
// never left behind at the foot of one
const table = (make, semester) => {
    const element = make('table');
    const head = make('thead');
    const title = make('th', `${semester.name} \u2013 Semester CGPA ${semester.cgpa}`, 'print-semester');
    title.colSpan = COLUMNS.length;
    const top = make('tr');
    top.append(title);
    const names = make('tr');
    names.append(...COLUMNS.map(column => {
        const cell = make('th', column);
        cell.scope = 'col';
        return cell;
    }));
    head.append(top, names);
    // The widths come from here: the first row is one wide cell
    const widths = make('colgroup');
    widths.append(...COLUMNS.map(() => make('col')));
    const body = make('tbody');
    body.append(...semester.courses.map(course => {
        const row = make('tr');
        row.append(...[course.name, course.credits, course.letter, course.points, course.note]
            .map(value => make('td', value)));
        return row;
    }));
    if (!semester.courses.length) {
        const cell = make('td', 'No courses');
        cell.colSpan = COLUMNS.length;
        const row = make('tr');
        row.append(cell);
        body.append(row);
    }
    element.append(widths, head, body);
    return element;
};

// read returns { semesters, scale }
export const initPrint = ({ window, button, read, now, notify }) => {
    const { document } = window;
    const make = (tag, text, className) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        if (className) element.className = className;
        return element;
    };
    const hasCourses = () => read().semesters.some(semester => semester.courses.length);
    const NOTHING = 'There are no courses to print yet.';

    const build = () => {
        document.getElementById('print-summary')?.remove();
        const page = make('div');
        page.id = 'print-summary';
        page.append(make('h1', 'Grade summary'));
        if (!hasCourses()) {
            page.append(make('p', NOTHING));
        } else {
            const summary = summaryOf(read().semesters, read().scale);
            const date = now();
            page.append(
                make('p', `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`),
                make('p', 'Unofficial: made with Grade Tracker. This is not a BRAC University document.'),
                make('p', `Overall CGPA: ${summary.cgpa} \u00b7 Credits counted: ${summary.credits}`, 'print-overall')
            );
            if (summary.semesters.some(semester => semester.courses.some(course => course.note.startsWith('In progress')))) {
                page.append(make('p', 'Courses in progress are estimated from the marks so far, and the CGPA includes them.'));
            }
            page.append(...summary.semesters.map(semester => table(make, semester)));
        }
        // Left in the page, where the screen never shows it: some phones report "after print"
        // before they have drawn the pages
        document.body.appendChild(page);
    };

    window.addEventListener('beforeprint', build);
    button.addEventListener('click', () => {
        if (!hasCourses()) {
            notify(NOTHING, false);
            return;
        }
        build();
        window.print();
    });
};

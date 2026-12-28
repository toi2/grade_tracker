// Turns the positioned text of a university grade sheet into semesters and courses, and
// decides what to offer for import. No DOM access. The student's name and ID are never
// read out: header lines are skipped and nothing from them is returned.

import { CODE_PATTERN, compareSemesters, courseCode, semesterSortValue } from './grades.js';

export const SHEET_ERRORS = {
    'no-text': 'This PDF has no readable text. It may be a scan or a photo; use the original grade sheet PDF.',
    'not-grade-sheet': 'This does not look like a university grade sheet.',
    'too-large': 'That PDF is larger than 10 MB.',
    'too-many-pages': 'That PDF has more than 20 pages.',
    'password': 'That PDF is password protected.',
    'no-reader': 'The PDF reader could not be loaded. Check your connection, reload and try again.'
};

export class GradeSheetError extends Error {
    constructor(code, options) {
        super(SHEET_ERRORS[code], options);
        this.name = 'GradeSheetError';
        this.code = code;
    }
}

// ---- Positioned text items to lines ----

// items: [{ str, x, y, width, height, page }], y measured from the top of the page.
// Returns [{ text, x, y, height, page }] in reading order, whatever order the items are in.
export const toLines = (items) => {
    const sorted = items
        .filter(item => item.str.trim() !== '')
        .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

    const rows = [];
    sorted.forEach(item => {
        const row = rows.at(-1);
        if (row && row.page === item.page && item.y - row.y <= Math.max(item.height * 0.5, 2)) {
            row.items.push(item);
        } else {
            rows.push({ page: item.page, y: item.y, items: [item] });
        }
    });

    return rows.map(({ page, y, items: parts }) => {
        parts.sort((a, b) => a.x - b.x);
        let text = '';
        let end = null;
        let previous = null;
        parts.forEach(part => {
            // Some PDFs draw the same text twice to make it look bold
            if (previous && previous.str === part.str && Math.abs(previous.x - part.x) < 1) return;
            // Pieces of one word touch each other. Separate words and cells have a gap,
            // or overlap a lot when a long title runs into the next column.
            const gap = end === null ? 0 : part.x - end;
            const spaced = end !== null && (gap > part.height * 0.15 || gap < -part.height ||
                /\s$/.test(previous.str) || /^\s/.test(part.str));
            text += (spaced ? ' ' : '') + part.str;
            end = part.x + part.width;
            previous = part;
        });
        return {
            text: text.normalize('NFKC').replace(/\s+/g, ' ').trim(),
            x: parts[0].x,
            y,
            height: Math.max(...parts.map(part => part.height)),
            page
        };
    });
};

// ---- Lines to semesters ----

const SEMESTER_HEADING = /^SEMESTER ?: ?(.+?)(?: ?\(?cont(?:inued|'d|d)?\.?\)?)?$/i;
const SEMESTER_TOTALS = /^SEMESTER\b(?=.*Credits)/i;
const CUMULATIVE_TOTALS = /^CUMULATIVE\b/i;
const COLUMN_HEADING = /course ?no\b.*course ?title/i;
// The second row of a two-line column heading, far to the right of any course title
const HEADING_REMNANT = /^(Credits|Earned|Grade|Points| )+$/i;
// Page furniture, for pages that do not repeat the column headings
const PAGE_HEADER = /^(BRAC University\b|Kha \d+|Merul Badda|GRADE SHEET$|(UN)?OFFICIAL COPY$|(UNDERGRADUATE|GRADUATE|POSTGRADUATE) PROGRAM\b|PROGRAM ?:)|\bStudent ?ID\b|^Name ?:/i;

const COURSE_CODE = new RegExp(`^(${CODE_PATTERN})[ :]*(.*)$`);
// Title, credits, grade, an optional mark such as (RT), then grade points if printed
const COURSE_TAIL = /^(.*?) ?(?<![\w.])(\d{1,2}\.\d{1,2}) ([A-Z][+\-\u2212]?|[A-Z]{2,3})(?: ?(\([A-Z]{1,4}\)|\*+|#))?(?: (\d\.\d{1,2}|\d|[-\u2013\u2014]+|N\/A))?$/;
export const LETTER_GRADE = /^([A-D][+-]?|F)$/;
// NT: this attempt is not counted in the CGPA. RP (repeat, to improve a grade) and RT (retake,
// after a fail): a later attempt, which counts.
const KNOWN_MARKS = ['NT', 'RP', 'RT'];

// Lines quoted back to the user never include long numbers such as a student ID
const quote = (text) => {
    const safe = text.replace(/\d{5,}/g, '\u2026');
    return `\u201c${safe.length > 90 ? `${safe.slice(0, 90)}\u2026` : safe}\u201d`;
};

const titleOf = (text) => text.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase());

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'vs', 'with']);
const ROMAN = /^(i{1,3}|iv|vi{0,3}|ix|xi{0,3}|x)$/;

// Sheets print titles in capitals. Titles that already mix cases are left alone.
export const titleCase = (title) => {
    if (title !== title.toUpperCase()) return title;
    const words = title.toLowerCase().split(' ');
    return words.map((word, index) => {
        const startsPhrase = index === 0 || /[:\u2013\u2014-]$/.test(words[index - 1]);
        if (!startsPhrase && SMALL_WORDS.has(word)) return word;
        return word.replace(/[a-z0-9']+/g, part => ROMAN.test(part)
            ? part.toUpperCase()
            : part.charAt(0).toUpperCase() + part.slice(1));
    }).join(' ');
};

export const courseName = ({ code, title }) => title ? `${code} - ${titleCase(title)}` : code;

// Drop everything above each page's column headings, and other page furniture
const tableLines = (lines) => {
    const headingAt = new Map();
    lines.forEach((line, index) => {
        if (COLUMN_HEADING.test(line.text)) headingAt.set(line.page, index);
    });
    return lines
        .filter((line, index) => !(headingAt.get(line.page) >= index))
        .map(line => ({ ...line, text: line.text.replace(/ ?\bPage \d+ of \d+\b/i, '').trim() }))
        .filter(line => line.text !== '' && !PAGE_HEADER.test(line.text) && !(line.x > 300 && HEADING_REMNANT.test(line.text)));
};

const readCourse = (code, rest, warnings) => {
    const match = COURSE_TAIL.exec(rest);
    if (!match) return null;
    const [, title, creditsText, gradeText, mark, pointsText] = match;
    const grade = gradeText.replace('\u2212', '-');
    let points = /^\d/.test(pointsText ?? '') ? Number(pointsText) : null;

    if (points > 4) {
        warnings.push(`${code}: the grade points ${pointsText} are above 4.00, so they were left blank.`);
        points = null;
    }
    // W, I, P and the like do not count, even when the sheet prints 0.00 beside them
    if (!LETTER_GRADE.test(grade) && points === 0) points = null;
    if (LETTER_GRADE.test(grade) && points === null) {
        warnings.push(`${code}: grade ${grade} has no readable grade points.`);
    }
    const marked = mark?.replace(/[()]/g, '');
    if (mark && !KNOWN_MARKS.includes(marked)) {
        warnings.push(`${code}: the sheet shows the mark ${mark} next to the grade. Check this course.`);
    }

    return { code, title: title.trim(), credits: Number(creditsText), grade, points, ...(mark && { mark: marked }) };
};

// lines: from toLines. Returns { semesters, officialCgpa, warnings }.
export const parseLines = (lines) => {
    const semesters = [];
    const warnings = [];
    let officialCgpa = null;
    let semester = null; // the semester being read, until its cumulative line
    let pending = null; // a course code whose credits and grade have not appeared yet
    let last = null; // { course, x, line } that a wrapped title may continue
    let prefix = null; // a title line printed above its own course line

    const unread = (text) => warnings.push(`Could not read this line, so it was not imported: ${quote(text)}`);
    const flush = () => {
        if (pending) unread(pending.text);
        if (prefix) unread(prefix.text);
        pending = null;
        prefix = null;
        last = null;
    };
    const addCourse = (course, x, line) => {
        semester.courses.push(course);
        last = { course, x, line };
    };
    const near = (a, b) => a.page !== b.page || b.y - a.y <= b.height * 2.5;

    const table = tableLines(lines);
    table.forEach((line, index) => {
        const { text } = line;
        const heading = SEMESTER_HEADING.exec(text);
        if (heading) {
            flush();
            const name = titleOf(heading[1].trim());
            // The same heading again after a page break continues that semester
            semester = semesters.at(-1)?.name === name ? semesters.at(-1) : null;
            if (!semester) {
                semester = { name, courses: [], officialGpa: null, creditsAttempted: null, creditsEarned: null };
                semesters.push(semester);
            }
            return;
        }

        if (SEMESTER_TOTALS.test(text)) {
            flush();
            const number = (label) => {
                const found = new RegExp(`${label} ?:? ?(\\d+(?:\\.\\d+)?)`, 'i').exec(text);
                return found ? Number(found[1]) : null;
            };
            if (semester) {
                semester.officialGpa = number('\\bGPA');
                semester.creditsAttempted = number('Attempted');
                semester.creditsEarned = number('Earned');
            }
            return;
        }

        if (CUMULATIVE_TOTALS.test(text)) {
            flush();
            const found = /\bCGPA ?:? ?(\d+(?:\.\d+)?)/i.exec(text);
            officialCgpa = found ? Number(found[1]) : null;
            if (!found) warnings.push('A cumulative CGPA line could not be read.');
            semester = null;
            return;
        }

        const start = COURSE_CODE.exec(text);
        if (start) {
            if (pending) unread(pending.text);
            pending = null;
            if (!semester) {
                unread(text);
                return;
            }
            const code = start[1].replace(/[ -]/g, '');
            const course = readCourse(code, start[2], warnings);
            if (course && prefix) {
                course.title = `${prefix.text} ${course.title}`.trim();
                prefix = null;
            }
            if (prefix) unread(prefix.text);
            prefix = null;
            if (course) addCourse(course, line.x, line);
            else {
                pending = { code, rest: start[2], text, x: line.x, line };
                last = null;
            }
            return;
        }

        // Wrapped titles are indented to the title column
        const owner = pending ?? last;
        const indented = owner && line.x > owner.x + 20 && near(owner.line, line);
        const next = table[index + 1];
        const nextStart = next && COURSE_CODE.exec(next.text);
        // A title line closer to the following course, which has no title of its own
        const belongsBelow = semester && nextStart && next.page === line.page && line.x > next.x + 20 &&
            COURSE_TAIL.exec(nextStart[2])?.[1] === '' && !(indented && line.y - owner.line.y < next.y - line.y);

        if (belongsBelow) {
            prefix = { text };
        } else if (indented && pending) {
            pending.rest = `${pending.rest} ${text}`;
            pending.text = `${pending.text} ${text}`;
            pending.line = line;
            const course = readCourse(pending.code, pending.rest, warnings);
            if (course) {
                addCourse(course, pending.x, line);
                pending = null;
            }
        } else if (indented && !COURSE_TAIL.test(text)) {
            last.course.title = `${last.course.title} ${text}`.trim();
            last.line = line;
        } else if (semester || COURSE_TAIL.test(text)) {
            unread(text);
        }
        // Anything else outside a semester is a footer
    });
    flush();

    // Catch rows lost or misread: the credits passed should add up to the sheet's figure
    semesters.forEach(({ name, courses, creditsEarned }) => {
        if (creditsEarned === null) return;
        const earned = courses
            .filter(course => course.points > 0 || course.grade === 'P')
            .reduce((sum, course) => sum + course.credits, 0);
        if (Math.abs(earned - creditsEarned) > 0.001) {
            warnings.push(`${name}: the courses read add up to ${earned} earned credits, but the sheet says ${creditsEarned}.`);
        }
    });

    return { semesters, officialCgpa, warnings };
};

export const parseGradeSheet = (items) => {
    const lines = toLines(items);
    if (lines.length === 0) throw new GradeSheetError('no-text');

    const titled = lines.some(line => /\bGRADE ?SHEET\b/i.test(line.text) || COLUMN_HEADING.test(line.text));
    const parsed = titled ? parseLines(lines) : null;
    if (!parsed || parsed.semesters.length === 0) throw new GradeSheetError('not-grade-sheet');
    return parsed;
};

// ---- Deciding what to import ----

// Term and year as the tracker reads them, so "Fall 25" matches "Fall 2025"
const termKey = (name) => {
    const { year, term } = semesterSortValue(name);
    return year === null || term === 0 ? null : `${year}-${term}`;
};

// Shown under a course in the preview, in words a student would use. The first six follow
// "Not counted: ".
export const REASONS = {
    retaken: 'taken again later',
    notCounted: 'left out on your sheet',
    W: 'withdrawn',
    I: 'incomplete',
    P: 'pass, no grade points',
    noPoints: 'no grade points',
    unusual: 'Unusual grade, check it',
    zeroCredits: 'The sheet prints 0 credits for this F. Enter the course credits.'
};

// ---- Credits of a failed course ----

// A sheet prints 0 credits for an F, which still counts with the course's full credits
const isZeroF = ({ grade, points, credits }) => grade === 'F' && points === 0 && credits === 0;
const plausible = (credits) => credits >= 0.5 && credits <= 6 && Number.isInteger(credits * 2);
const totalCredits = (courses) => courses.reduce((sum, course) => sum + course.credits, 0);

// What "Credits Attempted" leaves over for the Fs, or null unless there is exactly one
// answer that the printed GPA agrees with. elsewhere: credits known from other attempts.
const fromTotals = ({ courses, creditsAttempted: attempted, officialGpa: gpa }, failed, elsewhere) => {
    if (!(attempted > 0)) return null;
    const rest = courses.filter(course => !failed.includes(course));
    const graded = rest.filter(course => course.points !== null);
    const points = graded.reduce((sum, course) => sum + course.points * course.credits, 0);
    // A GPA of 0 fits any total, so it cannot confirm one when there are also W, I or P courses
    if ((gpa ?? null) !== null &&
        (Math.abs(points / attempted - gpa) > 0.006 || (points === 0 && graded.length < rest.length))) return null;

    // A single F takes what is left over. Several use their other attempts first.
    const known = failed.length > 1 ? failed.filter(course => elsewhere.get(course)) : [];
    const unknown = failed.filter(course => !known.includes(course));
    if (unknown.length === 0) return null;
    const knownCredits = known.reduce((sum, course) => sum + elsewhere.get(course), 0);
    // Whether the total includes courses without points is not known, so try both
    const shares = new Set([graded, rest]
        .map(counted => (attempted - totalCredits(counted) - knownCredits) / unknown.length)
        .filter(plausible));
    if (shares.size !== 1) return null;
    const [share] = shares;
    return new Map(unknown.map(course => [course, share]));
};

// A Map of each 0-credit F in the semester to its worked-out credits, where they can be told
const failedCredits = (semester, semesters) => {
    const failed = semester.courses.filter(isZeroF);
    if (failed.length === 0) return new Map();
    const all = semesters.flatMap(other => other.courses);
    const elsewhere = new Map(failed.map(course =>
        [course, all.findLast(other => other.code === course.code && other.credits > 0)?.credits]));
    const totals = fromTotals(semester, failed, elsewhere);
    return new Map(failed.map(course => [course, totals?.get(course) ?? elsewhere.get(course)]));
};

// Replacing by default must never lose typed marks, or a course the sheet does not have
const safeToReplace = (existing, semester) => {
    const codes = new Set(semester.courses.map(course => course.code));
    return existing.courses.every(course =>
        course.mode === 'quick' && !course.components?.length && codes.has(courseCode(course.name)));
};

// Every course is imported; what is decided here is only which of them count
export const planImport = (parsed, existingSemesters) => {
    const semesters = parsed.semesters.map((semester, position) => {
        const key = termKey(semester.name);
        const found = key === null ? -1 : existingSemesters.findIndex(other => termKey(other.name) === key);

        const worked = failedCredits(semester, parsed.semesters);

        const courses = semester.courses.map(course => {
            // Only a later attempt with a grade that counts replaces this one
            const retaken = parsed.semesters.slice(position + 1).some(later => later.courses.some(other =>
                other.code === course.code && other.points !== null && other.mark !== 'NT'));
            let reason = null;
            if (course.points === null) reason = REASONS[course.grade] ?? REASONS.noPoints;
            else if (retaken) reason = REASONS.retaken;
            else if (course.mark === 'NT') reason = REASONS.notCounted;

            const counted = reason === null;
            const credits = worked.get(course);
            let note = null;
            if (counted) {
                if (credits) note = `F counts as ${credits} ${credits === 1 ? 'credit' : 'credits'}`;
                else if (!LETTER_GRADE.test(course.grade)) note = REASONS.unusual;
            }
            return {
                name: courseName(course),
                credits: String(credits ?? course.credits),
                points: course.points === null ? '' : course.points.toFixed(2),
                grade: course.grade,
                counted,
                reason,
                note,
                needsCredits: isZeroF(course) && !credits
            };
        });

        return {
            name: semester.name,
            replaceIndex: found === -1 ? null : found,
            replace: found !== -1 && safeToReplace(existingSemesters[found], semester),
            courses
        };
    });

    return { semesters, officialCgpa: parsed.officialCgpa, warnings: parsed.warnings };
};

// The course as the tracker stores it: a quick add with the grade points from the sheet.
// "retaken" is the saved name of "not counted".
export const toTrackerCourse = ({ name, credits, points, counted = true }) => ({
    name, credits, components: [], manualCGPA: points, bonusMarks: '0', mode: 'quick',
    ...(!counted && { retaken: true })
});

// Replacements take the old semester's place; the rest are added at the end, newest first.
// picked: [{ replaceIndex, semester }]
export const mergeSemesters = (existing, picked) => {
    const merged = [...existing];
    picked.filter(item => item.replaceIndex !== null)
        .forEach(item => { merged[item.replaceIndex] = item.semester; });
    const added = picked.filter(item => item.replaceIndex === null)
        .map(item => item.semester)
        .sort(compareSemesters);
    return [...merged, ...added];
};

// The Grade Tracker code from the PreConnect app: reading it, and working out what adding it
// would change. No DOM access. A code is "GT1." and then base64url (no padding) of gzipped
// JSON in the shape of this tracker's own export. It is untrusted input.

import { courseCode, inferGroup } from './grades.js';
import { exportText, NewerVersionError, parseData, VERSION } from './store.js';
import { mergeSemesters } from './gradesheet.js';

export const PREFIX = 'GT1.';
export const MAX_CODE = 200000; // characters; a QR code holds under 3000
export const MAX_BYTES = 1024 * 1024; // decompressed
export const MAX_SEMESTERS = 40;
export const MAX_COURSES = 200; // in all
export const MAX_COMPONENTS = 100; // in a course
export const MAX_NAME = 200;

const MESSAGES = {
    empty: 'Paste the code first.',
    'not-code': 'That is not a Grade Tracker code from PreConnect.',
    backup: 'This looks like a PreConnect Backup code, which is locked to your account. '
        + 'In PreConnect, use the Grade Tracker code instead of the Backup one.',
    damaged: 'That code is damaged or incomplete. Copy all of it again, or use a clearer picture.',
    newer: 'That code is from a newer version. Reload the page to get the latest tracker, then try again.',
    'too-big': 'That code holds far more than a semester, so it was not opened.',
    'no-courses': 'That code has no courses in it.',
    unsupported: 'This browser is too old to read the code. Update it and try again.'
};

export class PreconnectError extends Error {
    constructor(kind, message = MESSAGES[kind]) {
        super(message);
        this.kind = kind;
    }
}
const fail = (kind) => {
    throw new PreconnectError(kind);
};

// A Backup code is long base64 with no prefix. It is only recognised, never opened.
const looksLikeBackup = (text) => text.length >= 64 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(text);

// Stops as soon as the output passes the limit, so a small code cannot fill the memory
const gunzip = async (bytes) => {
    if (typeof DecompressionStream === 'undefined') fail('unsupported');
    const stream = new DecompressionStream('gzip');
    const writer = stream.writable.getWriter();
    // A damaged stream rejects these too; the reader below reports it
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});

    const reader = stream.readable.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        let step;
        try {
            step = await reader.read();
        } catch {
            fail('damaged');
        }
        if (step.done) break;
        size += step.value.length;
        if (size > MAX_BYTES) {
            reader.cancel().catch(() => {});
            fail('too-big');
        }
        chunks.push(step.value);
    }
    const out = new Uint8Array(size);
    chunks.reduce((at, chunk) => {
        out.set(chunk, at);
        return at + chunk.length;
    }, 0);
    return out;
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => Array.isArray(value) ? value : [];

// Before the store's own checks, which have no size limits
const checkSize = (data) => {
    const semesters = list(data.semesters);
    const courses = semesters.flatMap(semester => list(semester?.courses));
    const components = courses.map(course => list(course?.components));
    const named = [...semesters, ...courses, ...components.flat()];
    if (semesters.length > MAX_SEMESTERS || courses.length > MAX_COURSES
        || components.some(items => items.length > MAX_COMPONENTS)
        || named.some(item => String(item?.name ?? '').length > MAX_NAME)) fail('too-big');
};

// The code's semesters, checked and cleaned by the store. A course that came without credits
// has noCredits set, so that the tracker's own figure is not replaced by the usual 3.
export const decodeCode = async (input) => {
    if (input.length > MAX_CODE * 5) fail('too-big');
    const text = input.replace(/\s+/g, ''); // a pasted code may be wrapped over lines
    if (!text) fail('empty');
    const version = /^GT(\d+)\./.exec(text)?.[1];
    if (version === undefined) fail(looksLikeBackup(text) ? 'backup' : 'not-code');
    if (version !== '1') fail('newer');
    if (text.length > MAX_CODE) fail('too-big');

    const payload = text.slice(PREFIX.length);
    if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) fail('damaged');
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = await gunzip(Uint8Array.from(binary, character => character.charCodeAt(0)));

    let json;
    let data;
    try {
        json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        data = JSON.parse(json);
    } catch {
        fail('damaged');
    }
    if (!isObject(data)) fail('damaged');
    if (Number(data.version) > VERSION) fail('newer');
    checkSize(data);
    let semesters;
    try {
        ({ semesters } = parseData(json));
    } catch (error) {
        fail(error instanceof NewerVersionError ? 'newer' : 'damaged');
    }
    semesters.forEach((semester, i) => semester.courses.forEach((course, j) => {
        const raw = data.semesters[i].courses[j].credits;
        if (raw === undefined || raw === null || raw === '') course.noCredits = true;
    }));
    semesters = semesters.filter(semester => semester.courses.length > 0);
    if (!semesters.length) fail('no-courses');
    return semesters;
};

// ---- Working out what adding it would change ----

// "Fall 2031", "fall2031" and " FALL  2031 " are one
const nameKey = (name) => name.toLowerCase().replace(/\s+/g, '');
const filled = (text) => text.trim() !== '';
const scored = (component) => filled(component.score);
export const hasMarks = (course) => filled(course.manualCGPA) || course.components.some(scored);

// Takes the first item the test accepts, so that two rows of one name are matched in turn
const take = (items, test) => {
    const index = items.findIndex(test);
    return index === -1 ? null : items.splice(index, 1)[0];
};

// The course with the code's figures in it, and what of the tracker's own would go. What the
// code leaves blank stays as it was: scores, out of, weights, due dates and categories of
// components with the same name, bonus marks, target and best-of. The course's name and
// whether it counts are always the tracker's.
const updated = (mine, theirs) => {
    const rest = [...mine.components];
    const changes = [];
    let components = theirs.components.map(component => {
        const old = take(rest, other => nameKey(other.name) === nameKey(component.name));
        if (!old) return component;
        // A score and its "out of" go together
        const keep = !filled(component.score) && scored(old);
        const score = filled(component.score) ? component.score : old.score;
        const outOf = keep || !filled(component.outOf) ? old.outOf : component.outOf;
        if (scored(old) && (score !== old.score || outOf !== old.outOf)) {
            changes.push(`${old.name.trim() || 'Unnamed item'}: ${old.score}/${old.outOf || '?'} becomes ${score}/${outOf || '?'}`);
        }
        const group = component.group ?? old.group;
        const due = component.due || old.due;
        return {
            name: component.name, score, outOf,
            weight: filled(component.weight) ? component.weight : old.weight,
            ...(group && { group }),
            ...(due && { due })
        };
    });

    // With no components to bring, the tracker's stay (hidden, if the code has grade points)
    const none = theirs.components.length === 0;
    if (none) components = mine.components;
    const removed = none ? [] : rest;

    const bestOf = { ...theirs.bestOf };
    Object.entries(mine.bestOf ?? {}).forEach(([key, value]) => {
        if (!bestOf[key] && components.some(item => (item.group ?? inferGroup(item.name)) === key)) bestOf[key] = value;
    });

    const course = {
        ...mine,
        credits: theirs.noCredits || !filled(theirs.credits) ? mine.credits : theirs.credits,
        components,
        manualCGPA: filled(theirs.manualCGPA) ? theirs.manualCGPA : mine.manualCGPA,
        bonusMarks: Number(theirs.bonusMarks) ? theirs.bonusMarks : mine.bonusMarks,
        mode: none && !filled(theirs.manualCGPA) ? mine.mode : theirs.mode,
        bestOf,
        target: theirs.target || mine.target
    };
    if (mine.mode === 'quick' && course.mode === 'quick' && filled(mine.manualCGPA) && course.manualCGPA !== mine.manualCGPA) {
        changes.push(`Grade points: ${mine.manualCGPA} becomes ${course.manualCGPA}`);
    }

    // What the student would no longer see
    const lost = removed.filter(scored).length > 0
        || (mine.mode === 'quick' && filled(mine.manualCGPA) && course.mode !== 'quick');
    if (mine.mode === 'quick' && filled(mine.manualCGPA) && course.mode !== 'quick') {
        changes.push(`Your grade points (${mine.manualCGPA}) are replaced by marks`);
    }
    return {
        course,
        changes,
        removed: removed.map(item => (item.name.trim() || 'Unnamed item') + (scored(item) ? ` (${item.score}/${item.outOf || '?'})` : '')),
        lost
    };
};

const fresh = ({ noCredits, ...course }) => course;
const written = (course) => exportText([{ name: '', courses: [course] }]);

// The same semester twice in one code is one semester
const joined = (semesters) => {
    const byName = new Map();
    semesters.forEach(({ name, courses }) => {
        const found = byName.get(nameKey(name));
        if (found) found.courses.push(...courses);
        else byName.set(nameKey(name), { name, courses: [...courses] });
    });
    return [...byName.values()];
};

// [{ name, index (in the tracker, or null), courses: [row] }]. A row's status is 'new',
// 'same', 'update' or 'replace' (the tracker's has marks); ticked is what is chosen at first.
// Courses are matched by course code, or by name where there is none.
export const planPreconnect = (incoming, existing) => joined(incoming).map(semester => {
    const index = existing.findIndex(other => nameKey(other.name) === nameKey(semester.name));
    const unused = index === -1 ? [] : [...existing[index].courses];
    const courses = semester.courses.map(theirs => {
        const code = courseCode(theirs.name);
        const sameName = other => nameKey(other.name) === nameKey(theirs.name);
        const mine = code
            ? take(unused, other => courseCode(other.name) === code && sameName(other))
                ?? take(unused, other => courseCode(other.name) === code)
            : take(unused, other => !courseCode(other.name) && sameName(other));
        if (!mine) return { status: 'new', name: theirs.name, course: fresh(theirs), mine: null, changes: [], removed: [], ticked: true };
        const { course, changes, removed, lost } = updated(mine, theirs);
        let status = hasMarks(mine) ? 'replace' : 'update';
        if (written(course) === written(mine)) status = 'same';
        return {
            status, name: mine.name, course, mine, changes, removed,
            incomingHasMarks: hasMarks(theirs),
            // Marks are not thrown away unless the student says so
            ticked: status !== 'same' && !lost
        };
    });
    const name = index === -1 ? semester.name : existing[index].name;
    return { name, index: index === -1 ? null : index, courses };
});

// The tracker's semesters with the chosen rows added. Nothing passed in is changed, and
// whatever is not chosen is the same object as before.
export const applyPreconnect = (existing, plan, isTicked, makeCourse = course => course, makeSemester = semester => semester) => {
    const picked = plan.map(({ name, index, courses }) => {
        const chosen = courses.filter(row => row.status !== 'same' && isTicked(row));
        if (!chosen.length) return null;
        if (index === null) {
            return { replaceIndex: null, semester: makeSemester({ name, courses: chosen.map(row => row.course) }) };
        }
        const semester = existing[index];
        const swapped = new Map(chosen.filter(row => row.mine).map(row => [row.mine, makeCourse(row.course)]));
        const added = chosen.filter(row => !row.mine).map(row => makeCourse(row.course));
        return {
            replaceIndex: index,
            semester: { ...semester, courses: [...semester.courses.map(course => swapped.get(course) ?? course), ...added] }
        };
    }).filter(Boolean);
    return mergeSemesters(existing, picked);
};

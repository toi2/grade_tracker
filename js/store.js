// Saved data: validation, migration, loading and saving. No DOM access;
// the storage object (localStorage in the browser) is passed in.

import { GRADE_SCALE, isDefaultScale, validateScale } from './grades.js';

export const STORAGE_KEY = 'gradeTrackerState';
export const BACKUP_KEY = 'gradeTrackerState_backup_v1';
export const UNREADABLE_KEY = 'gradeTrackerState_unreadable';
// The newest version this page reads. Version 3 adds a custom grading scale and retaken courses.
export const VERSION = 3;

export class NewerVersionError extends Error {}

export const MESSAGES = {
    unreadable: 'Your saved data could not be read. A copy was kept in this browser.',
    unreadableNotCopied: 'Your saved data could not be read or copied. It was left untouched and changes will not be saved.',
    newer: 'Your saved data is from a newer version of this tracker. It was left untouched and changes will not be saved. Reload the page to get the latest version.',
    blocked: 'Browser storage is blocked, so your data cannot be loaded or saved.',
    saveFailed: 'Could not save: browser storage is full or blocked. Use Export Data to keep a copy.'
};

const invalid = () => new Error('Invalid data format');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNewer = (data) => isObject(data) && Number(data.version) > VERSION;

const text = (value, fallback) => {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'string' && typeof value !== 'number') throw invalid();
    return String(value);
};

const flag = (value) => {
    if (value === undefined || value === null) return false;
    if (typeof value !== 'boolean') throw invalid();
    return value;
};

// No scale means the default one
const cleanScale = (value) => {
    if (value === undefined || value === null) return GRADE_SCALE;
    const { scale } = validateScale(value);
    if (!scale) throw invalid();
    return scale;
};

const each = (value, convert) => {
    if (!Array.isArray(value)) throw invalid();
    return value.map(item => {
        if (!isObject(item)) throw invalid();
        return convert(item);
    });
};

const cleanSemesters = (semesters, fromVersion1) => each(semesters, semester => ({
    name: text(semester.name, ''),
    courses: each(semester.courses, course => {
        const manualCGPA = text(course.manualCGPA, '');
        return {
            name: text(course.name, ''),
            credits: text(course.credits, '3'),
            components: each(course.components ?? [], component => {
                const weight = text(component.weight, '');
                const outOf = text(component.outOf, '');
                return {
                    name: text(component.name, ''),
                    score: text(component.score, ''),
                    // Version 1 showed a blank "Out Of" as the weight after a reload
                    outOf: fromVersion1 && outOf === '' ? weight : outOf,
                    weight
                };
            }),
            manualCGPA,
            bonusMarks: text(course.bonusMarks, '0'),
            // Data saved by older versions has no mode; a manual CGPA meant Quick Add
            mode: course.mode === 'quick' || course.mode === 'detailed'
                ? course.mode
                : (manualCGPA ? 'quick' : 'detailed'),
            ...(flag(course.retaken) && { retaken: true })
        };
    })
}));

// Check saved or imported text (version 1, 2 or 3) and return a clean copy as
// { semesters, scale }. Throws if anything is malformed, so callers can validate before
// touching current data. This app never writes a scale or "retaken" into version 2, but a
// hand-edited file may have them: they are checked and honoured rather than dropped, and the
// next save writes version 3.
export const parseData = (json) => {
    const data = JSON.parse(json);
    if (Array.isArray(data)) return { semesters: cleanSemesters(data, true), scale: GRADE_SCALE };
    if (isNewer(data)) throw new NewerVersionError('Data is from a newer version');
    if (!isObject(data) || (data.version !== 2 && data.version !== VERSION)) throw invalid();
    return { semesters: cleanSemesters(data.semesters, false), scale: cleanScale(data.scale) };
};

// The stored and exported shape. Only known fields are written, so in-memory ids are dropped.
// Version 3 is written only when something needs it: an older page still open then refuses to
// overwrite what it would silently strip, and everyone else's data stays readable by it.
const toDocument = (semesters, scale) => {
    const custom = !isDefaultScale(scale);
    const retakes = semesters.some(semester => semester.courses.some(course => course.retaken));
    return {
        version: custom || retakes ? 3 : 2,
        ...(custom && { scale }),
        semesters: semesters.map(semester => ({
            name: semester.name,
            courses: semester.courses.map(course => ({
                name: course.name,
                credits: course.credits,
                components: course.components.map(({ name, score, outOf, weight }) => ({ name, score, outOf, weight })),
                manualCGPA: course.manualCGPA,
                bonusMarks: course.bonusMarks,
                mode: course.mode,
                ...(course.retaken && { retaken: true })
            }))
        }))
    };
};

export const exportText = (semesters, scale = GRADE_SCALE) => JSON.stringify(toDocument(semesters, scale), null, 2);

const tryParse = (json) => {
    try {
        return JSON.parse(json);
    } catch {
        return undefined;
    }
};

export const createStore = (storage) => {
    // Set when saving would destroy data that could not be read
    let lockMessage = null;

    const nothing = (error) => ({ semesters: [], scale: GRADE_SCALE, error });

    // Returns { semesters, scale, error } where error is a message for the user or null
    const load = () => {
        let saved;
        try {
            saved = storage.getItem(STORAGE_KEY);
        } catch {
            lockMessage = MESSAGES.blocked;
            return nothing(lockMessage);
        }
        if (!saved) return nothing(null);

        try {
            return { ...parseData(saved), error: null };
        } catch (error) {
            if (error instanceof NewerVersionError) {
                lockMessage = MESSAGES.newer;
                return nothing(lockMessage);
            }
            console.error('Load error:', error);
            // Keep a copy, because the next edit will save over it
            try {
                storage.setItem(UNREADABLE_KEY, saved);
            } catch {
                lockMessage = MESSAGES.unreadableNotCopied;
                return nothing(lockMessage);
            }
            return nothing(MESSAGES.unreadable);
        }
    };

    // Returns { ok, message }
    const save = (semesters, scale = GRADE_SCALE) => {
        if (lockMessage) return { ok: false, message: lockMessage };
        try {
            const current = storage.getItem(STORAGE_KEY);
            const data = current ? tryParse(current) : undefined;
            // Another tab running a newer version may have written since this page loaded
            if (isNewer(data)) return { ok: false, message: MESSAGES.newer };
            // Keep the original version 1 data before replacing it for the first time
            if (Array.isArray(data) && data.length > 0 && storage.getItem(BACKUP_KEY) === null) {
                storage.setItem(BACKUP_KEY, current);
            }
            storage.setItem(STORAGE_KEY, JSON.stringify(toDocument(semesters, scale)));
            return { ok: true, message: null };
        } catch (error) {
            console.error('Save error:', error);
            return { ok: false, message: MESSAGES.saveFailed };
        }
    };

    return { load, save };
};

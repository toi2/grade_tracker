// Saved data: validation, migration, loading and saving. No DOM access;
// the storage object (localStorage in the browser) is passed in.

export const STORAGE_KEY = 'gradeTrackerState';
export const BACKUP_KEY = 'gradeTrackerState_backup_v1';
export const UNREADABLE_KEY = 'gradeTrackerState_unreadable';
export const VERSION = 2;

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
                : (manualCGPA ? 'quick' : 'detailed')
        };
    })
}));

// Check saved or imported text (version 1 or 2) and return a clean copy of its semesters.
// Throws if anything is malformed, so callers can validate before touching current data.
export const parseData = (json) => {
    const data = JSON.parse(json);
    if (Array.isArray(data)) return cleanSemesters(data, true);
    if (isNewer(data)) throw new NewerVersionError('Data is from a newer version');
    if (!isObject(data) || data.version !== VERSION) throw invalid();
    return cleanSemesters(data.semesters, false);
};

// The stored and exported shape. Only known fields are written, so in-memory ids are dropped.
const toDocument = (semesters) => ({
    version: VERSION,
    semesters: semesters.map(semester => ({
        name: semester.name,
        courses: semester.courses.map(course => ({
            name: course.name,
            credits: course.credits,
            components: course.components.map(({ name, score, outOf, weight }) => ({ name, score, outOf, weight })),
            manualCGPA: course.manualCGPA,
            bonusMarks: course.bonusMarks,
            mode: course.mode
        }))
    }))
});

export const exportText = (semesters) => JSON.stringify(toDocument(semesters), null, 2);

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

    // Returns { semesters, error } where error is a message for the user or null
    const load = () => {
        let saved;
        try {
            saved = storage.getItem(STORAGE_KEY);
        } catch {
            lockMessage = MESSAGES.blocked;
            return { semesters: [], error: lockMessage };
        }
        if (!saved) return { semesters: [], error: null };

        try {
            return { semesters: parseData(saved), error: null };
        } catch (error) {
            if (error instanceof NewerVersionError) {
                lockMessage = MESSAGES.newer;
                return { semesters: [], error: lockMessage };
            }
            console.error('Load error:', error);
            // Keep a copy, because the next edit will save over it
            try {
                storage.setItem(UNREADABLE_KEY, saved);
            } catch {
                lockMessage = MESSAGES.unreadableNotCopied;
                return { semesters: [], error: lockMessage };
            }
            return { semesters: [], error: MESSAGES.unreadable };
        }
    };

    // Returns { ok, message }
    const save = (semesters) => {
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
            storage.setItem(STORAGE_KEY, JSON.stringify(toDocument(semesters)));
            return { ok: true, message: null };
        } catch (error) {
            console.error('Save error:', error);
            return { ok: false, message: MESSAGES.saveFailed };
        }
    };

    return { load, save };
};

// Reminds the person to export a backup. It only records times, under its own key, and nothing
// here may stop the tracker working.

import { barMessage, bottomBar } from './bar.js';

export const BACKUP_REMINDER_KEY = 'gradeTrackerBackup';
const DAY = 86400000;
const AFTER_EXPORT = 30 * DAY;
const NEVER_EXPORTED = 7 * DAY;
const LATER = 7 * DAY;

// record: { exported, changed, later } as times or missing. changed is the first change since
// the last export.
export const backupDue = ({ exported, changed, later }, now, courses) => {
    if (!courses || changed === undefined) return false;
    if (later !== undefined && now - later < LATER) return false;
    return exported === undefined ? now - changed >= NEVER_EXPORTED : now - exported >= AFTER_EXPORT;
};

export const initBackup = ({ window, storage, now, hasCourses, exportNow }) => {
    const { document } = window;
    const bar = bottomBar(document);
    let message = null;

    // Kept in memory too, so that "Later" holds even when storage is blocked
    let memory = {};
    const read = () => {
        try {
            const saved = JSON.parse(storage.getItem(BACKUP_REMINDER_KEY));
            memory = Object.fromEntries(['exported', 'changed', 'later']
                .filter(key => Number.isFinite(saved?.[key])).map(key => [key, saved[key]]));
        } catch {
            // Nothing usable saved, or storage is blocked
        }
        return memory;
    };
    const write = (record) => {
        memory = record;
        try {
            storage.setItem(BACKUP_REMINDER_KEY, JSON.stringify(record));
        } catch {
            // Only a reminder
        }
    };

    const check = () => {
        const time = now().getTime();
        const record = read();
        // The clock was set back: a time in the future would silence the reminder for too long
        if (Object.values(record).some(value => value > time)) {
            write(Object.fromEntries(Object.entries(record).map(([key, value]) => [key, Math.min(value, time)])));
        }
        if (!backupDue(memory, time, hasCourses())) {
            bar.hide('backup');
            return;
        }
        message ??= barMessage(document, 'Your grades have changed since your last backup.', [
            ['backup-export btn-primary', 'Export now', () => exportNow()],
            ['backup-later btn-secondary', 'Later', () => {
                write({ ...read(), later: now().getTime() });
                check();
            }]
        ]);
        message[0].textContent = memory.exported === undefined
            ? 'You have not made a backup of your grades yet.'
            : 'Your grades have changed since your last backup.';
        bar.show('backup', ...message);
    };

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
    });

    return {
        check,
        changed: () => {
            const record = read();
            if (record.changed === undefined) write({ ...record, changed: now().getTime() });
            check();
        },
        // An export, or an imported file: either way there is a copy outside the browser
        exported: () => {
            write({ exported: now().getTime() });
            check();
        }
    };
};

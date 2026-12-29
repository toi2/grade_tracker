// Asks the browser not to clear the saved grades by itself. It only records when it asked,
// under its own key, and nothing here may stop the tracker working or show anything.

export const STORAGE_ASKED_KEY = 'gradeTrackerStorageAsked';
// Firefox puts a question to the person, so it is not asked often
const AGAIN_AFTER = 30 * 86400000;

// Returns the function to call after a change has been saved
export const initKeepStorage = ({ window, storage, now, hasCourses }) => {
    let tried = false; // once per page load, even when storage is blocked

    const ask = async () => {
        const manager = window.navigator.storage;
        if (!manager?.persist || await manager.persisted()) return;

        const time = now().getTime();
        try {
            const asked = Number(storage.getItem(STORAGE_ASKED_KEY) ?? NaN);
            // A time in the future means the clock was set back, so it says nothing
            if (asked <= time && time - asked < AGAIN_AFTER) return;
            storage.setItem(STORAGE_ASKED_KEY, String(time));
        } catch {
            // Storage is blocked: the page load limit still holds
        }
        await manager.persist();
    };

    return () => {
        if (tried || !hasCourses()) return;
        tried = true;
        // Not awaited: the save never waits for an answer
        ask().catch(() => {});
    };
};

// Which of the boxes above the semesters are open. Cosmetic, so kept apart from the grades.

export const BOXES_KEY = 'gradeTrackerBoxes';

export const initBoxes = ({ window, storage }) => {
    let saved = {};
    try {
        saved = JSON.parse(storage.getItem(BOXES_KEY)) ?? {};
    } catch {
        // Nothing usable saved, or storage is blocked
    }
    window.document.querySelectorAll('details[data-box]').forEach(box => {
        const name = box.dataset.box;
        box.open = typeof saved[name] === 'boolean' ? saved[name] : name === 'coming';
        box.addEventListener('toggle', () => {
            saved = { ...saved, [name]: box.open };
            try {
                storage.setItem(BOXES_KEY, JSON.stringify(saved));
            } catch {
                // Only cosmetic
            }
        });
    });
};

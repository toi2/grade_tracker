// Degree progress: credits done, in progress and left, out of what the degree needs.

import { cgpaTotals, courseResult, GRADE_SCALE, markedSums, toNumber } from './grades.js';
import { PLANNER_KEY, savePlanner } from './insights.js';

// A course is finished with a Quick Add grade, or once the whole 100% has marks
export const isFinished = (course, cgpa) =>
    cgpa !== null && (course.mode === 'quick' || markedSums(course).markedWeight >= 100 - 1e-6);

// A finished F earns nothing. toTake is the planner's figure: what is not yet in the CGPA, plus finished Fs.
export const degreeProgress = (semesters, scale = GRADE_SCALE, needed) => {
    const courses = semesters.flatMap(semester => semester.courses);
    let done = 0;
    let inProgress = 0;
    let failed = 0;
    courses.forEach(course => {
        const credits = toNumber(course.credits);
        if (course.retaken || !(credits > 0)) return;
        const { cgpa } = courseResult(course, scale);
        if (!isFinished(course, cgpa)) inProgress += credits;
        else if (cgpa > 0) done += credits;
        else failed += credits;
    });
    return {
        done,
        inProgress,
        left: Math.max(0, needed - done - inProgress),
        toTake: Math.max(0, needed - cgpaTotals(courses, scale).credits + failed)
    };
};

const amount = (number) => String(Number(number.toFixed(2)));
const valid = (text) => toNumber(text) > 0 && Number.isFinite(toNumber(text));

// Returns update(semesters, scale), to be called after every change
export const initProgress = ({ window, storage }) => {
    const { document } = window;
    const byId = (id) => document.getElementById(id);
    const input = byId('progress-total');
    const bar = byId('progress-bar');
    const fill = byId('progress-fill');
    let semesters = [];
    let scale = GRADE_SCALE;
    let toTake = 0;

    try {
        const saved = JSON.parse(storage.getItem(PLANNER_KEY));
        if (typeof saved?.degree === 'string' && valid(saved.degree)) input.value = saved.degree;
    } catch {
        // Nothing usable saved, or storage is blocked
    }

    const setText = (element, text) => {
        if (element.textContent !== text) element.textContent = text;
    };

    const update = () => {
        const known = valid(input.value);
        byId('progress-result').classList.toggle('hidden', !known);
        byId('progress-prompt').classList.toggle('hidden', known);
        if (!known) return;

        const needed = toNumber(input.value);
        const result = degreeProgress(semesters, scale, needed);
        const sentence = `${amount(result.done)} of ${amount(needed)} credits done, `
            + `${amount(result.inProgress)} in progress, ${amount(result.left)} left`;
        setText(byId('progress-text'), sentence);
        bar.setAttribute('aria-valuemax', String(needed));
        bar.setAttribute('aria-valuenow', String(Math.min(result.done, needed)));
        bar.setAttribute('aria-valuetext', sentence);
        const share = (credits) => Math.min(100, (credits / needed) * 100);
        const done = share(result.done);
        byId('progress-done').style.width = `${done}%`;
        byId('progress-doing').style.width = `${Math.min(100 - done, share(result.inProgress))}%`;

        toTake = Number(result.toTake.toFixed(2));
        // The planner takes only credits above 0
        fill.disabled = !(toTake > 0);
        setText(fill, toTake > 0 ? `Use ${toTake} as \u201cCredits still to take\u201d` : 'No credits left to take');
    };

    input.addEventListener('input', () => {
        savePlanner(storage, { degree: input.value });
        update();
    });
    fill.addEventListener('click', () => {
        const target = byId('planner-credits');
        target.value = String(toTake);
        // As if typed, so the planner saves and answers
        target.dispatchEvent(new window.Event('input', { bubbles: true }));
        target.closest('details').open = true;
        target.focus();
    });

    return (newSemesters, newScale) => {
        semesters = newSemesters;
        scale = newScale;
        update();
    };
};

// "What-if" grades: pretend letters that change only the figures shown as what-if. They are
// kept here in memory, so saving, export, the planner and the trend never see them.

import { averageCGPA, cgpaTotals, formatCGPA, GRADE_SCALE } from './grades.js';

const FAIL = 'F';

// picks maps a course id to a letter. Returns { overall, semesters }: what-if CGPAs (null
// when nothing counts), semesters holding only those that a pick changes, by id.
export const whatIfCGPA = (semesters, picks, scale = GRADE_SCALE) => {
    const points = new Map([...scale.map(row => [row[1], row[2]]), [FAIL, 0]]);
    const courses = semesters.flatMap(semester => semester.courses);
    const pretend = new Map(courses.filter(course => !course.retaken && points.has(picks.get(course.id)))
        .map(course => [course, points.get(picks.get(course.id))]));
    const average = (list) => {
        const totals = cgpaTotals(list, scale, pretend);
        return totals.credits > 0 ? totals.points / totals.credits : null;
    };
    return {
        overall: average(courses),
        semesters: new Map(semesters.filter(semester => semester.courses.some(course => pretend.has(course)))
            .map(semester => [semester.id, average(semester.courses)]))
    };
};

// Returns update(semesters, scale), to be called after every change
export const initWhatIf = ({ window, container, elementOf }) => {
    const { document } = window;
    const byId = (id) => document.getElementById(id);
    const toggle = byId('whatif-btn');
    const bar = byId('whatif-bar');
    const picks = new Map(); // course id -> letter
    let on = false;
    let semesters = [];
    let scale = GRADE_SCALE;

    const setText = (element, text) => {
        if (element.textContent !== text) element.textContent = text;
    };

    const showSelect = (course) => {
        const card = elementOf(course.id);
        const row = card.querySelector('.whatif-row');
        row.classList.toggle('hidden', !on || course.retaken);
        card.classList.toggle('picking', on && !course.retaken);
        if (!on) return;
        const select = row.querySelector('select');
        const letters = [...scale.map(item => item[1]), FAIL];
        // Rebuilt only for another scale, so an open list is not disturbed by typing elsewhere
        if (select.dataset.letters !== JSON.stringify(letters)) {
            select.replaceChildren(new window.Option('\u2013', ''), ...letters.map(letter => new window.Option(letter, letter)));
            select.dataset.letters = JSON.stringify(letters);
        }
        select.value = picks.get(course.id) ?? '';
        const name = course.name.trim();
        select.setAttribute('aria-label', name ? `What if I get, ${name}` : 'What if I get');
    };

    const update = () => {
        const courses = semesters.flatMap(semester => semester.courses);
        const letters = new Set([...scale.map(row => row[1]), FAIL]);
        picks.forEach((letter, id) => {
            if (!letters.has(letter)) picks.delete(id);
        });
        toggle.classList.toggle('hidden', !on && !courses.length);
        toggle.setAttribute('aria-pressed', String(on));
        bar.classList.toggle('hidden', !on);
        courses.forEach(showSelect);

        const result = on ? whatIfCGPA(semesters, picks, scale) : null;
        semesters.forEach(semester => {
            const line = elementOf(semester.id).querySelector('.whatif-semester');
            const shown = Boolean(result?.semesters.has(semester.id));
            line.classList.toggle('hidden', !shown);
            setText(line.querySelector('span'), shown ? formatCGPA(result.semesters.get(semester.id)) : '');
        });
        if (!on) return;
        setText(byId('whatif-real'), formatCGPA(averageCGPA(courses, scale)));
        setText(byId('whatif-cgpa'), formatCGPA(result.overall));
    };

    const stop = () => {
        on = false;
        picks.clear();
        update();
    };

    toggle.addEventListener('click', () => {
        if (on) return stop();
        on = true;
        update();
    });
    byId('whatif-reset').addEventListener('click', () => {
        picks.clear();
        update();
    });
    byId('whatif-done').addEventListener('click', () => {
        stop();
        toggle.focus();
    });
    container.addEventListener('change', (e) => {
        if (!e.target.classList.contains('whatif-grade')) return;
        const id = e.target.closest('.course-card').dataset.courseId;
        if (e.target.value) picks.set(id, e.target.value);
        else picks.delete(id);
        update();
    });

    return (newSemesters, newScale) => {
        semesters = newSemesters;
        scale = newScale;
        update();
    };
};

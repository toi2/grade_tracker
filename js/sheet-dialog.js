// The preview shown before a grade sheet is added. Text from the PDF is only ever put in
// with textContent or value, never as HTML.

import { averageCGPA, formatCGPA, toNumber } from './grades.js';
import { toTrackerCourse } from './gradesheet.js';

// onAdd receives [{ replaceIndex, semester: { name, courses } }]. Cancel and Escape
// close the dialog without calling it.
export const openSheetDialog = (window, plan, onAdd) => {
    const { document } = window;

    const make = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const checkbox = (className, checked, label) => {
        const input = make('input', className);
        input.type = 'checkbox';
        input.checked = checked;
        input.setAttribute('aria-label', label);
        return input;
    };
    const field = (caption, className, value, attributes) => {
        const label = make('label', 'sheet-field', caption);
        const input = make('input', `${className} input-field`);
        Object.entries(attributes).forEach(([name, setting]) => input.setAttribute(name, setting));
        input.value = value;
        label.appendChild(input);
        return { label, input };
    };

    const dialog = make('dialog', 'sheet-dialog');
    dialog.setAttribute('aria-labelledby', 'sheet-title');

    const header = make('div', 'sheet-header');
    const title = make('h2', 'sheet-title', 'Import grade sheet');
    title.id = 'sheet-title';
    header.append(title, make('p', 'sheet-note', 'The file is read on this device and never uploaded.'));

    const body = make('div', 'sheet-body');
    if (plan.warnings.length > 0) {
        const list = make('ul', 'sheet-warnings');
        plan.warnings.forEach(warning => list.appendChild(make('li', '', warning)));
        body.appendChild(list);
    }

    const semesters = plan.semesters.map(semester => {
        const group = make('fieldset', 'sheet-semester');
        const heading = make('label', 'sheet-semester-heading');
        const include = checkbox('sheet-semester-check', semester.selected, `Include ${semester.name}`);
        heading.append(include, make('span', '', semester.name));
        group.appendChild(heading);
        if (semester.reason) group.appendChild(make('p', 'sheet-reason', semester.reason));

        const courses = semester.courses.map(course => {
            const row = make('div', 'sheet-course');
            const tick = checkbox('sheet-course-check', course.selected, `Include ${course.name}`);
            const name = make('input', 'sheet-name input-field');
            name.type = 'text';
            name.value = course.name;
            name.setAttribute('aria-label', 'Course name');
            const credits = field('Credits', 'sheet-credits', course.credits, { type: 'number', min: '0', step: '0.5', inputmode: 'decimal' });
            const points = field('Grade points', 'sheet-points', course.points, { type: 'number', min: '0', max: '4', step: '0.01', inputmode: 'decimal' });
            const details = make('div', 'sheet-details');
            details.append(credits.label, points.label, make('span', 'sheet-grade', `Grade ${course.grade}`));
            row.append(tick, name, details);
            if (course.reason) row.appendChild(make('p', 'sheet-reason', course.reason));
            group.appendChild(row);
            return { tick, name, credits: credits.input, points: points.input, row };
        });

        body.appendChild(group);
        return { semester, include, courses };
    });

    const footer = make('div', 'sheet-footer');
    const check = make('p', 'sheet-check');
    check.setAttribute('role', 'status');
    const cancel = make('button', 'sheet-cancel btn-secondary', 'Cancel');
    cancel.type = 'button';
    const add = make('button', 'sheet-add btn-primary', 'Add to tracker');
    add.type = 'button';
    const buttons = make('div', 'sheet-buttons');
    buttons.append(cancel, add);
    footer.append(check, buttons);
    dialog.append(header, body, footer);

    const valueOf = ({ name, credits, points }) =>
        toTrackerCourse({ name: name.value, credits: credits.value, points: points.value });

    // Blank grade points are allowed: the course is then left out of the CGPA.
    // badInput covers text a number field cannot read, which it reports as blank.
    const creditsValid = (input) => toNumber(input.value) >= 0;
    const pointsValid = (input) => {
        const points = toNumber(input.value);
        return !input.validity.badInput && (input.value === '' || (points >= 0 && points <= 4));
    };

    const picked = () => semesters
        .filter(({ include }) => include.checked)
        .map(({ semester, courses }) => ({
            replaceIndex: semester.replaceIndex,
            semester: { name: semester.name, courses: courses.filter(course => course.tick.checked).map(valueOf) }
        }))
        // A semester with nothing ticked must not empty the one already in the tracker
        .filter(item => item.semester.courses.length > 0);

    const refresh = () => {
        let invalid = 0;
        semesters.forEach(({ include, courses }) => courses.forEach(course => {
            const used = include.checked && course.tick.checked;
            course.row.classList.toggle('sheet-off', !used);
            [[course.credits, creditsValid], [course.points, pointsValid]].forEach(([input, valid]) => {
                const wrong = used && !valid(input);
                input.setAttribute('aria-invalid', String(wrong));
                if (wrong) invalid++;
            });
        }));

        const selection = picked();
        const computed = averageCGPA(selection.flatMap(item => item.semester.courses));
        const official = plan.officialCgpa;
        const matches = computed !== null && official !== null && formatCGPA(computed) === formatCGPA(official);

        let message;
        if (invalid > 0) {
            message = 'Fix the marked values: credits must be 0 or more, grade points from 0 to 4.';
        } else if (official === null) {
            message = `CGPA of ticked courses: ${formatCGPA(computed)}. The sheet's CGPA could not be read.`;
        } else if (matches) {
            message = `CGPA of ticked courses: ${formatCGPA(computed)}. It matches the sheet.`;
        } else {
            message = `CGPA of ticked courses: ${formatCGPA(computed)}. It does not match the sheet's ${formatCGPA(official)}; check what is ticked and the values.`;
        }
        check.textContent = message;
        check.classList.toggle('weight-success', invalid === 0 && matches);
        check.classList.toggle('weight-warning', invalid > 0 || (official !== null && !matches));
        add.disabled = invalid > 0 || selection.length === 0;
    };

    body.addEventListener('input', refresh);
    body.addEventListener('change', refresh);
    cancel.addEventListener('click', () => dialog.close());
    add.addEventListener('click', () => {
        const selection = picked();
        dialog.close();
        onAdd(selection);
    });
    dialog.addEventListener('close', () => dialog.remove());

    document.body.appendChild(dialog);
    refresh();
    dialog.showModal();
};

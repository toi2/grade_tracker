// The preview shown before a grade sheet is added. Text from the PDF is only ever put in
// with textContent or value, never as HTML.

import { averageCGPA, formatCGPA, toNumber } from './grades.js';
import { REASONS, toTrackerCourse } from './gradesheet.js';

// onAdd receives [{ replaceIndex, semester: { name, courses } }]. Cancel and Escape
// close the dialog without calling it. resultingCgpa, if given, takes the same list and returns
// the CGPA the tracker would show after adding it, without changing anything.
export const openSheetDialog = (window, plan, onAdd, resultingCgpa) => {
    const { document } = window;

    const make = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const input = (type, className, label) => {
        const element = make('input', className);
        element.type = type;
        if (label) element.setAttribute('aria-label', label);
        return element;
    };
    const count = (number) => `${number} ${number === 1 ? 'course' : 'courses'}`;

    const dialog = make('dialog', 'sheet-dialog');
    dialog.setAttribute('aria-labelledby', 'sheet-title');

    const header = make('div', 'sheet-header');
    const title = make('h2', 'sheet-title', 'Import grade sheet');
    title.id = 'sheet-title';
    // First focus: otherwise it lands on the scrolling list and rings all of it
    title.tabIndex = -1;
    title.setAttribute('autofocus', '');
    const summary = make('p', 'sheet-summary');
    summary.setAttribute('role', 'status');
    header.append(title, make('p', 'sheet-note', 'The file is read on this device and never uploaded.'), summary);

    const body = make('div', 'sheet-body');
    if (plan.warnings.length > 0) {
        const list = make('ul', 'sheet-warnings');
        plan.warnings.forEach(warning => list.appendChild(make('li', '', warning)));
        body.appendChild(list);
    }

    // For a semester the tracker already has
    const choiceFor = (semester, index, group) => {
        const choice = make('div', 'sheet-choice');
        const [keep, replace] = ['Keep mine', 'Replace with sheet'].map((text, option) => {
            const label = make('label', 'sheet-option');
            const radio = input('radio', option ? 'sheet-replace' : 'sheet-keep');
            radio.name = `sheet-choice-${index}`;
            radio.checked = semester.replace === Boolean(option);
            label.append(radio, text);
            choice.appendChild(label);
            return radio;
        });
        group.append(make('p', 'sheet-have', semester.replace
            ? 'You already have this semester, with grades only, so the sheet replaces it.'
            : 'You already have this semester. Yours may hold marks or courses the sheet does not, so it is kept.'), choice);
        return replace;
    };

    const semesters = plan.semesters.map((semester, index) => {
        const group = make('fieldset', 'sheet-semester');
        group.appendChild(make('legend', 'sheet-semester-heading', semester.name));
        const replace = semester.replaceIndex === null ? null : choiceFor(semester, index, group);

        const courses = semester.courses.map(course => {
            const row = make('div', 'sheet-course');
            const skip = make('button', 'sheet-skip');
            skip.type = 'button';
            const meta = make('span', 'sheet-meta');
            let credits = null;
            if (course.needsCredits) {
                credits = input('number', 'sheet-credits input-field');
                Object.entries({ min: '0', step: '0.5', inputmode: 'decimal' })
                    .forEach(([name, value]) => credits.setAttribute(name, value));
                credits.value = course.credits;
                const field = make('label', 'sheet-field', 'Credits');
                field.appendChild(credits);
                meta.append(field, `Grade ${course.grade}`);
            } else {
                meta.textContent = `${course.credits} cr \u00b7 Grade ${course.grade}`;
            }
            const line = make('p', 'sheet-info');
            const request = credits && make('p', 'sheet-reason', REASONS.zeroCredits);
            row.append(...[make('p', 'sheet-name', course.name), meta, skip, line, request].filter(Boolean));
            group.appendChild(row);

            const item = { course, credits, skip, line, request, row, skipped: false };
            skip.addEventListener('click', () => {
                item.skipped = !item.skipped;
                refresh();
            });
            return item;
        });

        body.appendChild(group);
        return { semester, replace, courses };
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

    const valueOf = ({ course, credits }) =>
        toTrackerCourse({ ...course, credits: credits ? credits.value : course.credits });

    const kept = ({ replace }) => replace !== null && !replace.checked;
    const picked = () => semesters
        .filter(item => !kept(item))
        .map(({ semester, courses }) => ({
            replaceIndex: semester.replaceIndex,
            semester: { name: semester.name, courses: courses.filter(course => !course.skipped).map(valueOf) }
        }))
        // A semester with nothing to add must not empty the one already in the tracker
        .filter(item => item.semester.courses.length > 0);

    const refresh = () => {
        let invalid = 0;
        const onSheet = []; // every course but the skipped ones
        let total = 0;
        semesters.forEach(semester => semester.courses.forEach(item => {
            const { course, credits, skip, line, request, row } = item;
            // Nothing of a kept semester is imported, so there is nothing to skip there.
            // Its choices come back with "Replace with sheet".
            const keeping = kept(semester);
            const skipped = item.skipped && !keeping;
            total++;
            row.classList.toggle('sheet-kept', keeping);
            row.classList.toggle('sheet-skipped', skipped);
            skip.hidden = keeping;
            skip.textContent = skipped ? 'Add back' : 'Skip';
            skip.setAttribute('aria-label', `${skip.textContent} ${course.name}`);
            line.textContent = skipped ? 'Won\u2019t be added'
                : course.counted ? course.note ?? '' : `Not counted: ${course.reason}`;
            line.hidden = line.textContent === '';
            if (!skipped) onSheet.push(valueOf(item));
            if (!credits) return;
            const wrong = !skipped && !(toNumber(credits.value) >= 0);
            credits.setAttribute('aria-invalid', String(wrong));
            if (wrong) invalid++;
            request.hidden = skipped || toNumber(credits.value) > 0;
        }));

        const selection = picked();
        const adding = selection.flatMap(item => item.semester.courses);
        const counted = adding.filter(course => !course.retaken).length;
        const all = adding.length === total;
        const amount = all ? `All ${count(total)}` : `${adding.length} of ${count(total)}`;
        // With a semester kept, a bare number could be read as the whole sheet's
        summary.textContent = adding.length === 0 ? 'No courses will be added.'
            : `${amount} will be added. ${counted}${semesters.some(kept) ? ' of them' : ''} count towards your CGPA.`;

        const computed = averageCGPA(onSheet);
        const official = plan.officialCgpa;
        const matches = computed !== null && official !== null && formatCGPA(computed) === formatCGPA(official);
        const skippedAny = onSheet.length < total;
        let message;
        if (invalid > 0) message = 'Credits must be 0 or more.';
        else if (official === null) message = `CGPA: ${formatCGPA(computed)}. The sheet's CGPA could not be read.`;
        else if (matches) message = `CGPA: ${formatCGPA(computed)}. It matches your sheet.`;
        else if (skippedAny) message = `Without the skipped courses the CGPA is ${formatCGPA(computed)}. Your sheet says ${formatCGPA(official)}.`;
        else message = `CGPA: ${formatCGPA(computed)}. Your sheet says ${formatCGPA(official)}, so check the courses.`;
        let green = invalid === 0 && matches;
        // A difference the student made on purpose is not an alarm
        const alarm = invalid > 0 || (official !== null && !matches && !skippedAny);

        // The figures above are the sheet's alone. The tracker may hold more, or keep its own.
        const resulting = invalid === 0 ? resultingCgpa?.(selection) : undefined;
        if (resulting !== undefined && semesters.some(kept) && alarm) {
            // The sheet does not add up by itself: that warning must not be lost
            if (resulting !== null) message += ` Your tracker will show ${formatCGPA(resulting)}.`;
        } else if (resulting !== undefined && semesters.some(kept)) {
            green = resulting !== null && official !== null && formatCGPA(resulting) === formatCGPA(official);
            // With nothing to add there is no "after adding"
            const will = selection.length > 0 ? 'After adding, your CGPA will be' : 'Your CGPA will stay';
            if (green) message = `CGPA: ${formatCGPA(resulting)}. It matches your sheet.`;
            else {
                message = resulting === null ? 'After adding, your tracker will have no CGPA yet.'
                    : `${will} ${formatCGPA(resulting)}.`;
                if (official !== null) message += ` Your sheet says ${formatCGPA(official)}.`;
                if (official !== null && resulting !== null) {
                    message += ' The difference can come from what you already have in the tracker.';
                }
            }
        } else if (resulting !== undefined && resulting !== null && formatCGPA(resulting) !== formatCGPA(computed)) {
            message += ` With your other semesters, your tracker will show ${formatCGPA(resulting)}.`;
        }
        check.textContent = message;
        check.classList.toggle('weight-success', green);
        check.classList.toggle('weight-warning', alarm);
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

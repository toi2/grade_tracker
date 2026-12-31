// "Import from PreConnect": the dialog that takes a QR picture or a pasted code, and the
// preview before anything is added. Text from the code is only ever put in with textContent.

import { averageCGPA, courseResult, formatCGPA, formatPoints } from './grades.js';
import { applyPreconnect, decodeCode, planPreconnect, PreconnectError } from './preconnect.js';
import { readQr as readQrFile } from './qr-read.js';

const builder = (document) => {
    const make = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const button = (className, text) => {
        const element = make('button', className, text);
        element.type = 'button';
        return element;
    };
    const dialog = (heading) => {
        const element = make('dialog', 'sheet-dialog preconnect-dialog');
        element.setAttribute('aria-labelledby', 'preconnect-title');
        const header = make('div', 'sheet-header');
        const title = make('h2', 'sheet-title', heading);
        title.id = 'preconnect-title';
        title.tabIndex = -1;
        title.setAttribute('autofocus', '');
        header.appendChild(title);
        const body = make('div', 'sheet-body');
        const footer = make('div', 'sheet-footer');
        element.append(header, body, footer);
        element.addEventListener('close', () => element.remove());
        document.body.appendChild(element);
        return { element, header, body, footer };
    };
    return { make, button, dialog };
};

const count = (number) => `${number} ${number === 1 ? 'course' : 'courses'}`;

// onAdd receives (plan, isTicked)
const openPreview = (window, { plan, semesters, scale, onAdd }) => {
    const { make, button, dialog } = builder(window.document);
    const { element, header, body, footer } = dialog('Import from PreConnect');
    const summary = make('p', 'sheet-summary');
    summary.setAttribute('role', 'status');
    header.append(make('p', 'sheet-note', 'Nothing changes until you press Add to tracker. '
        + 'Your other semesters, courses and grading scale stay as they are.'), summary);

    // What a course would read as: "85.00% (A-)", "3.7 points" or "no marks"
    const gradeOf = (course) => {
        const { percent, letter, cgpa } = courseResult(course, scale);
        if (percent !== null) return `${percent.toFixed(2)}% (${letter})`;
        return cgpa === null ? 'no marks' : `${formatPoints(cgpa)} points`;
    };

    const boxes = new Map(); // row -> checkbox
    plan.forEach(semester => {
        const group = make('fieldset', 'sheet-semester');
        const name = semester.name.trim() || 'Unnamed semester';
        group.appendChild(make('legend', 'sheet-semester-heading', semester.index === null ? `${name} (new semester)` : name));
        semester.courses.forEach(row => {
            const item = make('div', 'sheet-course preconnect-course');
            const label = make('label', 'preconnect-pick');
            const courseName = make('span', 'sheet-name', row.name.trim() || 'Unnamed course');
            if (row.status !== 'same') {
                const box = make('input', 'preconnect-box');
                box.type = 'checkbox';
                box.checked = row.ticked;
                boxes.set(row, box);
                label.appendChild(box);
            }
            label.appendChild(courseName);
            item.appendChild(label);

            const line = (className, text) => item.appendChild(make('p', className, text));
            if (row.status === 'new') line('sheet-info', `New course: ${gradeOf(row.course)}`);
            else if (row.status === 'same') line('sheet-info', 'Already up to date');
            else if (row.status === 'update') line('sheet-info', `Updated: ${gradeOf(row.course)}`);
            else {
                line('sheet-reason', `Replaces your course, which has marks: ${gradeOf(row.mine)} becomes ${gradeOf(row.course)}`);
                if (!row.incomingHasMarks) {
                    line('sheet-info', 'The code has no marks for this course.');
                }
            }
            if (row.changes.length) line('sheet-info', row.changes.join('. '));
            if (row.removed.length) line('sheet-reason', `Removes yours: ${row.removed.join(', ')}`);
            if (row.status !== 'same' && !row.ticked) line('sheet-info', 'Not ticked, to keep your marks. Tick to replace them.');
            group.appendChild(item);
        });
        body.appendChild(group);
    });

    const check = make('p', 'sheet-check');
    check.setAttribute('role', 'status');
    const cancel = button('sheet-cancel btn-secondary', 'Cancel');
    const add = button('sheet-add btn-primary', 'Add to tracker');
    const buttons = make('div', 'sheet-buttons');
    buttons.append(cancel, add);
    footer.append(check, buttons);

    const isTicked = (row) => Boolean(boxes.get(row)?.checked);
    const cgpa = (list) => formatCGPA(averageCGPA(list.flatMap(semester => semester.courses), scale));
    const refresh = () => {
        const chosen = [...boxes.keys()].filter(isTicked);
        const added = chosen.filter(row => row.status === 'new').length;
        const changed = chosen.length - added;
        const parts = [added && `${count(added)} will be added`, changed && `${count(changed)} will be updated`].filter(Boolean);
        if (!boxes.size) summary.textContent = 'Your tracker already has everything in this code.';
        else summary.textContent = parts.length ? `${parts.join(', ')}.` : 'Nothing is ticked.';
        const before = cgpa(semesters);
        const after = cgpa(applyPreconnect(semesters, plan, isTicked));
        check.textContent = before === after ? `Your CGPA stays ${before}.` : `Your CGPA: ${before} now, ${after} after.`;
        add.disabled = chosen.length === 0;
    };

    body.addEventListener('change', refresh);
    cancel.addEventListener('click', () => element.close());
    add.addEventListener('click', () => {
        element.close();
        onAdd(plan, isTicked);
    });
    refresh();
    element.showModal();
};

// current() gives { semesters, scale } as they are now. opener gets the focus back.
export const openPreconnectDialog = (window, { current, onAdd, opener, readQr = readQrFile }) => {
    const { make, button, dialog } = builder(window.document);
    const { element, header, body, footer } = dialog('Import from PreConnect');
    header.appendChild(make('p', 'sheet-note', 'It is read on this device and never uploaded.'));

    const steps = make('ol', 'preconnect-steps');
    [
        'In the PreConnect app, open the Grade Tracker code (not the Backup one).',
        'Save or screenshot its QR picture, or copy the code.',
        'Choose the picture, or paste the code, here.'
    ].forEach(text => steps.appendChild(make('li', '', text)));

    const file = make('input', 'file-input preconnect-file');
    file.type = 'file';
    file.accept = 'image/*';
    file.setAttribute('aria-label', 'QR picture');
    const choose = button('preconnect-choose btn-primary', 'Choose QR picture');
    const label = make('label', 'preconnect-field', 'Or paste the copied code');
    const paste = make('textarea', 'preconnect-code input-field');
    paste.rows = 4;
    paste.placeholder = 'GT1.';
    paste.spellcheck = false;
    paste.setAttribute('autocapitalize', 'off');
    paste.setAttribute('autocomplete', 'off');
    label.appendChild(paste);
    const status = make('p', 'preconnect-status');
    status.setAttribute('role', 'status');
    body.append(steps, choose, file, label, status);

    const cancel = button('sheet-cancel btn-secondary', 'Cancel');
    const read = button('preconnect-read btn-primary', 'Read code');
    const buttons = make('div', 'sheet-buttons');
    buttons.append(cancel, read);
    footer.appendChild(buttons);

    const back = () => opener?.focus({ preventScroll: true });
    let busy = false;
    const say = (text, wrong = false) => {
        status.textContent = text;
        status.classList.toggle('preconnect-error', wrong);
    };
    const working = (value) => {
        busy = value;
        choose.disabled = value;
        read.disabled = value;
    };

    // getCode: the text to decode, from the box or the picture
    const run = async (getCode, waiting) => {
        if (busy) return;
        working(true);
        say(waiting);
        try {
            const incoming = await decodeCode(await getCode());
            if (!element.open) return; // cancelled meanwhile
            const { semesters, scale } = current();
            const plan = planPreconnect(incoming, semesters);
            element.close();
            openPreview(window, { plan, semesters, scale, onAdd });
        } catch (error) {
            const known = error instanceof PreconnectError;
            // The name only: the message could otherwise quote the code
            if (!known) console.error('PreConnect import error:', error?.name);
            say(known ? error.message : 'That could not be read.', true);
        } finally {
            working(false);
        }
    };

    choose.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
        const [picture] = file.files;
        if (!picture) return;
        run(() => readQr(window, picture), 'Reading the picture\u2026');
        file.value = ''; // so the same picture can be chosen again
    });
    read.addEventListener('click', () => run(() => paste.value, 'Reading the code\u2026'));
    cancel.addEventListener('click', () => {
        element.close();
        back();
    });
    element.showModal();
};

// The grading scale editor. Letters are only ever put in with textContent or value.

import { GRADE_SCALE, maxPoints, toNumber, validateScale } from './grades.js';

// onSave receives the new scale, highest grade first. Cancel and Escape close without calling it.
// quickPoints are the grade points typed into Quick Add courses, which are never converted.
export const openScaleDialog = (window, scale, quickPoints, onSave) => {
    const { document } = window;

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

    const dialog = make('dialog', 'sheet-dialog scale-dialog');
    dialog.setAttribute('aria-labelledby', 'scale-title');

    const header = make('div', 'sheet-header');
    const title = make('h2', 'sheet-title', 'Grading scale');
    title.id = 'scale-title';
    header.append(title, make('p', 'sheet-note', 'Used for every course in the tracker.'));

    const body = make('div', 'sheet-body');
    const list = make('div');
    const add = button('scale-add btn-secondary', 'Add grade');
    const reset = button('scale-reset btn-secondary', 'Reset to BRAC University scale');
    const actions = make('div', 'scale-actions');
    actions.append(add, reset);
    body.append(
        make('p', 'sheet-note', 'A mark below the lowest row is an F with 0 points. "Rounds up" also counts a mark up to 0.5 below the minimum.'),
        make('p', 'sheet-note', 'Grade points you typed in for a course are not converted.'),
        list,
        actions
    );

    const footer = make('div', 'sheet-footer');
    const status = make('p', 'sheet-check');
    status.setAttribute('role', 'status');
    const cancel = button('sheet-cancel btn-secondary', 'Cancel');
    const save = button('scale-save btn-primary', 'Save');
    const buttons = make('div', 'sheet-buttons');
    buttons.append(cancel, save);
    footer.append(status, buttons);
    dialog.append(header, body, footer);

    let rows = [];
    let attempted = false; // problems are not shown before the first Save

    const nameRow = (row, index) => {
        const grade = row.letter.value.trim() ? `grade ${row.letter.value.trim()}` : `row ${index + 1}`;
        row.letter.setAttribute('aria-label', `Grade letter, row ${index + 1}`);
        row.cutOff.setAttribute('aria-label', `Minimum %, ${grade}`);
        row.points.setAttribute('aria-label', `Points, ${grade}`);
        row.roundsUp.setAttribute('aria-label', `Rounds up, ${grade}`);
        row.remove.setAttribute('aria-label', `Delete ${grade}`);
    };

    const refresh = () => {
        rows.forEach(nameRow);
        const result = validateScale(rows.map(({ cutOff, letter, points, roundsUp }) =>
            [toNumber(cutOff.value), letter.value, toNumber(points.value), roundsUp.checked]));

        const fields = ['cutOff', 'letter', 'points'];
        rows.forEach((row, index) => fields.forEach((name, field) => {
            const wrong = attempted && result.errors.some(error => error.field === field && error.rows.includes(index));
            row[name].setAttribute('aria-invalid', String(wrong));
        }));

        let message = '';
        let problem = false;
        if (!result.scale) {
            if (attempted) message = [...new Set(result.errors.map(error => error.message))].join(' ');
            problem = attempted;
        } else {
            const top = maxPoints(result.scale);
            const above = quickPoints.filter(points => points > top).length;
            if (above) {
                message = `${above} typed-in ${above === 1 ? 'grade point is' : 'grade points are'} above the new maximum of ${top} and will not count.`;
                problem = true;
            }
        }
        if (status.textContent !== message) status.textContent = message;
        status.classList.toggle('weight-warning', problem);
        return result;
    };

    const addRow = ([cutOff, letter, points, roundsUp]) => {
        const element = make('div', 'scale-row');
        const field = (caption, value, attributes) => {
            const label = make('label', 'sheet-field', caption);
            const input = make('input', 'input-field');
            Object.entries(attributes).forEach(([name, setting]) => input.setAttribute(name, setting));
            input.value = value;
            label.appendChild(input);
            element.appendChild(label);
            return input;
        };
        const number = { type: 'number', min: '0', max: '100', step: 'any', inputmode: 'decimal' };
        const row = {
            element,
            letter: field('Grade', letter, { type: 'text', autocomplete: 'off' }),
            cutOff: field('Minimum %', cutOff, number),
            points: field('Points', points, number)
        };
        const round = make('label', 'scale-round');
        row.roundsUp = make('input');
        row.roundsUp.type = 'checkbox';
        row.roundsUp.checked = roundsUp;
        round.append(row.roundsUp, 'Rounds up');
        row.remove = button('scale-delete btn-danger', 'Delete');
        row.remove.addEventListener('click', () => {
            const index = rows.indexOf(row);
            rows.splice(index, 1);
            element.remove();
            refresh();
            (rows[index]?.remove ?? add).focus();
        });
        element.append(round, row.remove);
        list.appendChild(element);
        rows.push(row);
        return row;
    };

    const fill = (from) => {
        rows = [];
        list.replaceChildren();
        from.forEach(addRow);
        refresh();
    };

    body.addEventListener('input', refresh);
    body.addEventListener('change', refresh);
    add.addEventListener('click', () => {
        const row = addRow(['', '', '', true]);
        refresh();
        row.letter.focus();
    });
    reset.addEventListener('click', () => fill(GRADE_SCALE));
    cancel.addEventListener('click', () => dialog.close());
    save.addEventListener('click', () => {
        attempted = true;
        const result = refresh();
        if (!result.scale) {
            list.querySelector('[aria-invalid="true"]')?.focus();
            return;
        }
        dialog.close();
        onSave(result.scale);
    });
    dialog.addEventListener('close', () => dialog.remove());

    document.body.appendChild(dialog);
    fill(scale);
    dialog.showModal();
};

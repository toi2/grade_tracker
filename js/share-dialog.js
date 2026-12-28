// "Copy setup", and the preview for a setup that arrived in a link. Text from a course or a
// link is only ever put in with textContent or value.

import { GROUPS } from './grades.js';
import { courseFromSetup, decodeSetup, LINK_PREFIX, MAX_COMPONENTS, setupLink, setupOf } from './share.js';
import { dueText } from './deadlines.js';

const builder = (document) => {
    const make = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const button = (className, text, action) => {
        const element = make('button', className, text);
        element.type = 'button';
        element.addEventListener('click', action);
        return element;
    };
    // A dialog in the style of the import preview, removed when closed
    const dialog = (heading, id) => {
        const element = make('dialog', 'sheet-dialog share-dialog');
        element.setAttribute('aria-labelledby', id);
        const header = make('div', 'sheet-header');
        const title = make('h2', 'sheet-title', heading);
        title.id = id;
        header.appendChild(title);
        const body = make('div', 'sheet-body');
        const footer = make('div', 'sheet-footer sheet-buttons');
        element.append(header, body, footer);
        element.addEventListener('close', () => element.remove());
        document.body.appendChild(element);
        return { element, header, body, footer };
    };
    const field = (caption, control) => {
        const label = make('label', 'share-field', caption);
        label.appendChild(control);
        return label;
    };
    const semesterSelect = (window, semesters, chosen) => {
        const select = make('select', 'share-semester input-field');
        select.append(...semesters.map(semester => new window.Option(semester.name.trim() || 'Unnamed semester', semester.id)));
        if (chosen) select.value = chosen;
        return select;
    };
    return { make, button, dialog, field, semesterSelect };
};

// onAdd receives (course data, semester id)
export const openCopyDialog = (window, { course, semesters, semesterId, onAdd }) => {
    const { make, button, dialog, field, semesterSelect } = builder(window.document);
    const { element, header, body, footer } = dialog('Copy setup', 'copy-title');
    header.appendChild(make('p', 'sheet-note', 'Copies the course name, credits, components (name, category, out of, '
        + 'weight) and best-of. Never your scores, bonus marks, grade, target or anything else.'));

    const name = make('input', 'share-name input-field');
    name.type = 'text';
    name.value = course.name;
    const semester = semesterSelect(window, semesters, semesterId);
    const add = button('share-add btn-primary', 'Add course', () => {
        element.close();
        onAdd(courseFromSetup(setupOf(course), name.value), semester.value);
    });
    const own = make('section', 'share-part');
    own.append(make('h3', 'share-heading', 'Add it to your tracker'), field('Course name', name),
        field('Semester', semester), make('p', 'sheet-note', 'Due dates are not copied.'), add);

    const dates = make('input', 'share-dates');
    dates.type = 'checkbox';
    const datesLabel = make('label', 'share-check');
    datesLabel.append(dates, 'Include due dates');
    const link = make('input', 'share-link input-field');
    link.type = 'text';
    link.readOnly = true;
    const status = make('p', 'sheet-note');
    status.setAttribute('role', 'status');
    const fill = () => {
        link.value = setupLink(window.location, setupOf(course, { dates: dates.checked }));
        status.textContent = '';
    };
    const select = () => {
        link.focus();
        link.select();
    };
    const copy = button('share-copy btn-secondary', 'Copy link', async () => {
        try {
            await window.navigator.clipboard.writeText(link.value);
            status.textContent = 'Link copied.';
        } catch {
            select();
            status.textContent = 'Copying is blocked here. The link is selected, so copy it yourself.';
        }
    });
    dates.addEventListener('change', fill);
    link.addEventListener('focus', () => link.select());
    const shared = make('section', 'share-part');
    shared.append(make('h3', 'share-heading', 'Link for classmates'));
    if (course.components.length > MAX_COMPONENTS) {
        shared.append(make('p', 'sheet-note', `A link can hold at most ${MAX_COMPONENTS} components.`));
    } else {
        fill();
        shared.append(datesLabel, field('Link', link), copy, status,
            make('p', 'sheet-note', 'The setup is inside the link itself and is not sent to the website. Anyone with the link can read it.'));
    }

    body.append(own, shared);
    footer.append(button('sheet-cancel btn-secondary', 'Close', () => element.close()));
    element.showModal();
};

const percent = (weight) => weight === '' ? 'no weight' : `${weight}%`;

// onAdd receives (course data, semester id or null for a new semester). Returns the dialog.
const openSharedDialog = (window, { setup, semesters, onAdd }) => {
    const { make, button, dialog, field, semesterSelect } = builder(window.document);
    const { element, body, footer } = dialog('Add a shared course', 'shared-title');

    body.append(
        make('p', 'share-course', setup.name.trim() || 'Unnamed course'),
        make('p', 'sheet-note', `Credits: ${setup.credits || 'not set'}. It comes without any marks.`)
    );
    const year = new Date().getFullYear();
    GROUPS.forEach(([key, heading]) => {
        const items = setup.components.filter(component => component.group === key);
        const best = setup.bestOf[key];
        if (!items.length && !best) return;
        const title = make('h3', 'share-heading', heading);
        body.appendChild(title);
        if (best) body.appendChild(make('p', 'sheet-note', `Best ${best.count} count, ${percent(best.weight)} together.`));
        const list = make('ul', 'share-list');
        items.forEach(component => {
            const details = [
                component.outOf && `out of ${component.outOf}`,
                !best && percent(component.weight),
                dueText(component.due, year)
            ].filter(Boolean).join(', ');
            const item = make('li');
            item.append(make('span', 'share-item', component.name.trim() || 'Unnamed item'), make('span', 'sheet-note', details));
            list.appendChild(item);
        });
        body.appendChild(list);
    });
    if (!setup.components.length) body.appendChild(make('p', 'sheet-note', 'No components.'));

    const semester = semesters.length ? semesterSelect(window, semesters) : null;
    body.appendChild(semester ? field('Semester', semester) : make('p', 'sheet-note', 'It will go in a new semester.'));

    footer.append(
        button('sheet-cancel btn-secondary', 'Cancel', () => element.close()),
        button('share-add btn-primary', 'Add', () => {
            element.close();
            onAdd(courseFromSetup(setup), semester?.value ?? null);
        })
    );
    element.showModal();
    return element;
};

// Looks at the address now and whenever its # part changes. Nothing is added without a click.
export const initSharedLinks = ({ window, semesters, onAdd, notify }) => {
    let open = null;
    const read = () => {
        const { hash, pathname, search } = window.location;
        if (!hash.startsWith(LINK_PREFIX)) return;
        // Gone from the address at once, so that a reload does not ask again
        window.history.replaceState(window.history.state, '', pathname + search);
        let setup;
        try {
            setup = decodeSetup(hash.slice(LINK_PREFIX.length));
        } catch {
            notify('That course link could not be read. Your data was not changed.', false, null, 10000);
            return;
        }
        if (open?.open) open.close();
        open = openSharedDialog(window, { setup, semesters: semesters(), onAdd });
    };
    window.addEventListener('hashchange', read);
    read();
};

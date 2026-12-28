// "Coming up": components with a due date and no score yet. Days are calendar days where the
// person is, so they are compared as dates, never as times (a day is not always 24 hours).

import { isDate, toNumber } from './grades.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHOWN = 3;

// "Due 12 Jan", with the year only when it is not this one
export const dueText = (due, thisYear) => {
    if (!isDate(due)) return '';
    const [year, month, day] = due.split('-').map(Number);
    return `Due ${day} ${MONTHS[month - 1]}${year === thisYear ? '' : ` ${year}`}`;
};

// Today's date on the person's own clock, in the form due dates are saved in
export const localDay = (date) =>
    [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');

export const daysUntil = (due, today) => (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;

export const whenText = (days) => {
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    if (days > 1) return `in ${days} days`;
    return `${-days} ${days === -1 ? 'day' : 'days'} late`;
};

// Soonest first, so late ones lead: [{ course, component, days }]
export const upcoming = (semesters, today) => semesters
    .flatMap(semester => semester.courses)
    .filter(course => !course.retaken && course.mode !== 'quick')
    .flatMap(course => course.components
        .filter(component => isDate(component.due) && Number.isNaN(toNumber(component.score)))
        .map(component => ({ course, component, days: daysUntil(component.due, today) })))
    .sort((a, b) => a.days - b.days);

// onOpen receives the component's id. Returns update(semesters), to be called after every change.
export const initDeadlines = ({ window, now, onOpen }) => {
    const { document } = window;
    const byId = (id) => document.getElementById(id);
    const box = byId('coming-box');
    const list = byId('coming-list');
    const more = byId('coming-more');
    let semesters = [];
    let all = false;
    let drawn = null;

    const span = (className, text) => {
        const element = document.createElement('span');
        element.className = className;
        element.textContent = text;
        return element;
    };

    const itemElement = ({ id, name, course, date, when, late }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `coming-item${late ? ' late' : ''}`;
        button.setAttribute('aria-label', [name, course, date, when].join(', '));
        button.append(span('coming-name', name), span('coming-when', when), span('coming-course', course), span('coming-date', date));
        button.addEventListener('click', () => onOpen(id));
        const item = document.createElement('li');
        item.appendChild(button);
        return item;
    };

    const update = () => {
        const today = now();
        const items = upcoming(semesters, localDay(today)).map(({ course, component, days }) => ({
            id: component.id,
            name: component.name.trim() || 'Unnamed item',
            course: course.name.trim() || 'Unnamed course',
            date: dueText(component.due, today.getFullYear()),
            when: whenText(days),
            late: days < 0
        }));
        box.classList.toggle('hidden', !items.length);
        const shown = all ? items : items.slice(0, SHOWN);
        // Only on change, so the focus stays where it is
        const next = JSON.stringify(shown);
        if (next !== drawn) {
            drawn = next;
            list.replaceChildren(...shown.map(itemElement));
        }
        more.classList.toggle('hidden', items.length <= SHOWN);
        more.textContent = all ? 'Show fewer' : `Show all (${items.length})`;
    };

    more.addEventListener('click', () => {
        all = !all;
        update();
    });
    // The day may have changed while the page was out of sight
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') update();
    });

    return (newSemesters) => {
        semesters = newSemesters;
        update();
    };
};

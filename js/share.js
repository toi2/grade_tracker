// A course's setup, for reusing it or sending it to classmates in a link. No DOM access.
// A setup is the name, credits, components and best-of. It never holds scores, bonus marks,
// grades, targets or anything else about the person.

import { isDate, toNumber } from './grades.js';
import { parseData, VERSION } from './store.js';

export const LINK_PREFIX = '#setup=';
export const MAX_COMPONENTS = 60;
export const MAX_NAME = 100;
// Room for the largest setup above, in any script
export const MAX_PAYLOAD = 40000;

const CONTROL = /[\u0000-\u001f\u007f]/g;

// What the link may carry: the sender's side tidies to what the reader's side accepts
const cleanName = (name) => [...name.replace(CONTROL, ' ')].slice(0, MAX_NAME).join('');
const isAmount = (text) => text.length <= 20 && toNumber(text) >= 0 && Number.isFinite(toNumber(text));
const cleanAmount = (text) => isAmount(text) ? text : '';

export const setupOf = (course, { dates = false } = {}) => ({
    name: cleanName(course.name),
    credits: cleanAmount(course.credits),
    components: course.components.map(({ name, group, outOf, weight, due }) => ({
        name: cleanName(name),
        group,
        outOf: cleanAmount(outOf),
        weight: cleanAmount(weight),
        ...(dates && isDate(due) && { due })
    })),
    bestOf: Object.fromEntries(Object.entries(course.bestOf ?? {})
        .map(([key, { count, weight }]) => [key, { count, weight: cleanAmount(weight) }]))
});

// The data of a new, unmarked course
export const courseFromSetup = (setup, name = setup.name) => ({
    name,
    credits: setup.credits,
    components: setup.components.map(component => ({ due: '', ...component, score: '' })),
    bestOf: setup.bestOf,
    manualCGPA: '',
    bonusMarks: '0',
    mode: 'detailed'
});

// Compact JSON as base64url, which needs no escaping in an address
export const encodeSetup = ({ name, credits, components, bestOf }) => {
    const data = {
        v: 1,
        n: name,
        c: credits,
        p: components.map(c => [c.name, c.group, c.outOf, c.weight, ...(c.due ? [c.due] : [])]),
        b: Object.fromEntries(Object.entries(bestOf).map(([key, { count, weight }]) => [key, [count, weight]]))
    };
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
        .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};

const check = (passes) => {
    if (!passes) throw new Error('Invalid course link');
};
const isName = (value) => typeof value === 'string' && [...value].length <= MAX_NAME && value.search(CONTROL) === -1;
const isNumberText = (value) => value === '' || (typeof value === 'string' && isAmount(value));
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Links are untrusted. Throws unless the payload is exactly what encodeSetup writes, then
// runs it through the same cleaners as saved data.
export const decodeSetup = (payload) => {
    check(payload.length <= MAX_PAYLOAD && /^[A-Za-z0-9_-]+$/.test(payload));
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

    check(isObject(data) && Object.keys(data).sort().join() === 'b,c,n,p,v' && data.v === 1);
    check(isName(data.n) && isNumberText(data.c) && isObject(data.b));
    check(Array.isArray(data.p) && data.p.length <= MAX_COMPONENTS);
    const components = data.p.map(row => {
        check(Array.isArray(row) && (row.length === 4 || (row.length === 5 && isDate(row[4]))));
        const [name, group, outOf, weight, due] = row;
        check(isName(name) && typeof group === 'string' && isNumberText(outOf) && isNumberText(weight));
        return { name, group, outOf, weight, ...(due && { due }) };
    });
    const bestOf = Object.fromEntries(Object.entries(data.b).map(([key, entry]) => {
        check(Array.isArray(entry) && entry.length === 2 && isNumberText(entry[1]));
        return [key, { count: entry[0], weight: entry[1] }];
    }));

    // Unknown groups and best-of counts are refused here
    const course = { name: data.n, credits: data.c, components, bestOf };
    const [semester] = parseData(JSON.stringify({ version: VERSION, semesters: [{ courses: [course] }] })).semesters;
    const [cleaned] = semester.courses;
    return { name: cleaned.name, credits: cleaned.credits, components, bestOf: cleaned.bestOf ?? {} };
};

// The page's own address without its query. The part after # is never sent to the server.
export const setupLink = (location, setup) => `${location.origin}${location.pathname}${LINK_PREFIX}${encodeSetup(setup)}`;

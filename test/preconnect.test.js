// "Import from PreConnect": the code, the merge, the QR reading and the two dialogs.
// All courses and marks are invented. The QR pictures here are drawn by the same package
// that reads them, so they check our handling and not the decoder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import {
    applyPreconnect, decodeCode, MAX_BYTES, MAX_CODE, planPreconnect, PreconnectError
} from '../js/preconnect.js';
import { attempts, readQr, scan } from '../js/qr-read.js';
import { decodeQR } from '../vendor/qr/decode.js';
import encodeQR from '../vendor/qr/index.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
console.error = () => {};

const pack = (text) => `GT1.${gzipSync(Buffer.from(text)).toString('base64url')}`;
const codeOf = (semesters, more = { version: 2 }) => pack(JSON.stringify({ ...more, semesters }));
const item = (name, score = '', outOf = '10', weight = '10', more = {}) => ({ name, score, outOf, weight, ...more });
const C = (name, components = [], more = {}) =>
    ({ name, credits: '3', components, manualCGPA: '', bonusMarks: '0', mode: 'detailed', ...more });
const G = (name, manualCGPA) => C(name, [], { manualCGPA, mode: 'quick' });
const S = (name, ...courses) => ({ name, courses });

const kindOf = async (input) => {
    try {
        await decodeCode(input);
    } catch (error) {
        assert.ok(error instanceof PreconnectError, String(error));
        return error.kind;
    }
    return 'ok';
};

test('a code is read through the store, even wrapped over lines', async () => {
    const code = codeOf([S('Fall 2031', C('XYZ101 Examples', [item('Quiz 1', 8, 10, 5)]))]);
    const [semester] = await decodeCode(`  ${code.slice(0, 20)}\n${code.slice(20)}\n`);
    assert.equal(semester.name, 'Fall 2031');
    assert.equal(semester.courses[0].components[0].score, '8');
});

test('each kind of bad input has its own error', async () => {
    const good = codeOf([S('Fall 2031', C('XYZ101'))]);
    const cases = {
        empty: ['', '  \n '],
        'not-code': ['https://example.com/x', 'hello', 'WIFI:S:x;;', 'QUJD'],
        backup: ['Ab3+/x9Q'.repeat(20) + '==', 'Zz9'.repeat(200000)],
        damaged: [good.slice(0, -12), 'GT1.', 'GT1.!!!!', 'GT1.QUJD', pack('not json'), pack('[]'), pack('{"version":2}'),
            codeOf([S('x', C('y', [item('z', '1', '2', '3', { due: 'soon' })]))])],
        newer: [good.replace('GT1.', 'GT2.'), codeOf([], { version: 5 })],
        'no-courses': [codeOf([]), codeOf([S('Fall 2031')])],
        'too-big': [
            `GT1.${'A'.repeat(MAX_CODE)}`,
            pack(' '.repeat(MAX_BYTES + 1)),
            codeOf([S('x', ...Array(201).fill(C('y')))]),
            codeOf([S('x', C('y'.repeat(300)))])
        ]
    };
    for (const [kind, inputs] of Object.entries(cases)) {
        for (const input of inputs) assert.equal(await kindOf(input), kind, `${kind}: ${input.slice(0, 60)}`);
    }
});

const plan = (mine, theirs) => planPreconnect(theirs, mine);
const apply = (mine, p, ticked = row => row.ticked) => applyPreconnect(mine, p, ticked);

test('semesters match by name and courses by code; nothing else changes', () => {
    const other = S('Spring 2031', G('XYZ101 Old attempt', '2.0'));
    const fall = S('Fall 2031', C('XYZ101 My name', [item('Quiz 1')], { retaken: true }), G('ABC100', '3.0'));
    const mine = [fall, other];
    const p = plan(mine, [S(' fall  2031', C('xyz-101 - Their Name', [item('Quiz 1', '9')]), C('NEW200', [item('Mid')])),
        S('Summer 2032', C('NEW300'))]);
    assert.deepEqual(p.map(s => [s.index, s.courses.map(c => c.status)]), [[0, ['update', 'new']], [null, ['new']]]);
    assert.equal(p[0].name, 'Fall 2031', 'the tracker\u2019s spelling');
    const result = apply(mine, p);
    assert.deepEqual(result.map(s => s.name), ['Fall 2031', 'Spring 2031', 'Summer 2032']);
    assert.equal(result[1], other);
    assert.deepEqual(result[0].courses.map(c => c.name), ['XYZ101 My name', 'ABC100', 'NEW200']);
    assert.equal(result[0].courses[0].retaken, true, 'whether it counts is kept');
    assert.equal(result[0].courses[0].components[0].score, '9');
    assert.equal(result[0].courses[1], fall.courses[1]);
    assert.equal(fall.courses.length, 2, 'the input is not changed');
    assert.equal(fall.courses[0].components[0].score, '');
});

test('courses without a code match by name, so importing twice adds nothing', () => {
    const incoming = [S('Fall 2031', C('Seminar', [item('Essay', '5')]))];
    const once = apply([], plan([], incoming));
    const again = plan(once, incoming);
    assert.deepEqual(again[0].courses.map(c => c.status), ['same']);
    assert.deepEqual(apply(once, again, () => true), once);
});

test('what the code leaves blank stays: scores, weights, due dates, best-of, bonus, credits', () => {
    const mine = [S('Fall 2031', C('XYZ101', [
        item('Quiz 1', '7', '10', '5', { group: 'quiz', due: '2031-10-01' }),
        item('Quiz 2', '6', '10', '5', { group: 'quiz' })
    ], { credits: '1.5', bonusMarks: '2', target: 'B', bestOf: { quiz: { count: 1, weight: '10' } } }))];
    const theirs = [S('Fall 2031', C('XYZ101', [item('quiz1', '', '', ''), item('Quiz 2', '9', '10', '5')],
        { credits: '3', noCredits: true }))];
    const p = plan(mine, theirs);
    const [course] = apply(mine, p)[0].courses;
    assert.equal(p[0].courses[0].status, 'replace');
    assert.ok(p[0].courses[0].ticked);
    assert.deepEqual(course.components[0],
        { name: 'quiz1', score: '7', outOf: '10', weight: '5', group: 'quiz', due: '2031-10-01' });
    assert.equal(course.components[1].score, '9');
    assert.deepEqual([course.credits, course.bonusMarks, course.target, course.bestOf.quiz.count], ['1.5', '2', 'B', 1]);
    assert.deepEqual(p[0].courses[0].changes, ['Quiz 2: 6/10 becomes 9/10']);
});

test('data without marks never takes marks away unless ticked', () => {
    const mine = [S('Fall 2031',
        C('AAA101', [item('Mid', '20', '30')]),
        C('BBB101', [item('Mid', '20', '30')]),
        G('CCC101', '4.0'),
        C('DDD101', [item('Mid', '20', '30')]))];
    const theirs = [S('Fall 2031',
        C('AAA101', [item('Midterm Exam')]), // a different name: ticking would remove the score
        C('BBB101'), // nothing to bring
        C('CCC101', [item('Mid')]),
        C('DDD101', [item('Mid')]))];
    const rows = plan(mine, theirs)[0].courses;
    assert.deepEqual(rows.map(r => r.ticked), [false, false, false, false]);
    assert.deepEqual(rows.map(r => r.status), ['replace', 'same', 'replace', 'same']);
    assert.deepEqual(rows[0].removed, ['Mid (20/30)']);
    assert.deepEqual(apply(mine, plan(mine, theirs))[0].courses, mine[0].courses);
});

// RGBA pixels of a QR code, `module` pixels to a module, inside a plain margin
const picture = (text, module = 4, margin = 0) => {
    const cells = encodeQR(text, 'raw', { ecc: 'low', border: 4 });
    const size = cells.length * module;
    const width = size + margin * 2;
    const data = new Uint8ClampedArray(width * width * 4).fill(255);
    cells.forEach((row, y) => row.forEach((dark, x) => {
        if (!dark) return;
        for (let j = 0; j < module; j++) {
            const start = ((margin + y * module + j) * width + margin + x * module) * 4;
            for (let i = 0; i < module; i++) data.fill(0, start + i * 4, start + i * 4 + 3);
        }
    }));
    return { width, height: width, data };
};
const noPause = async () => {};

test('a dense QR code is read, and a blank picture gives a clear error', async () => {
    const text = `GT1.${'aZ3-_9qLm0'.repeat(289)}`; // 2894 characters
    const image = picture(text);
    assert.equal(await scan(decodeQR, image, () => image, noPause), text);
    const blank = { width: 300, height: 600, data: new Uint8ClampedArray(300 * 600 * 4).fill(255) };
    await assert.rejects(scan(decodeQR, blank, () => blank, noPause), { kind: 'no-qr' });
    for (const [x, y, w, h] of attempts(1080, 2400)) assert.ok(x >= 0 && y >= 0 && x + w <= 1080 && y + h <= 2400);
});

test('files that are too large or not pictures are refused before decoding', async () => {
    await assert.rejects(readQr({}, { size: 16 * 1024 * 1024, type: 'image/png' }), { kind: 'too-large' });
    await assert.rejects(readQr({}, { size: 10, type: 'application/pdf' }), { kind: 'not-picture' });
    let released = false;
    const window = {
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => { released = true; } },
        Image: class {
            set src(value) {
                Object.assign(this, { naturalWidth: 20000, naturalHeight: 20000 });
                queueMicrotask(this.onload);
            }
        }
    };
    await assert.rejects(readQr(window, { size: 10, type: 'image/png' }), { kind: 'too-large' });
    assert.ok(released);
});

test('the vendored QR reader is an unchanged copy of the pinned package', () => {
    const file = path => readFileSync(new URL(`../${path}`, import.meta.url));
    for (const name of ['decode.js', 'index.js']) {
        assert.ok(file(`vendor/qr/${name}`).equals(file(`node_modules/qr/${name}`)), name);
    }
    assert.ok(file('vendor/qr/LICENSE').equals(file('node_modules/qr/LICENSE-MIT')));
});

// ---- Through the page ----

async function boot(semesters = [], { readQr: reader } = {}) {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => errs.push(e.message));
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: vc }).window;
    // jsdom has no modal dialogs
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
    };
    if (semesters.length) w.localStorage.setItem('gradeTrackerState', JSON.stringify({ version: 2, semesters }));
    initApp({ window: w, storage: w.localStorage, Chart: undefined, readQr: reader });
    const q = s => w.document.querySelector(s), qa = s => [...w.document.querySelectorAll(s)];
    q('#import-preconnect-btn').click();
    return {
        w, q, qa, errs,
        saved: () => JSON.parse(w.localStorage.getItem('gradeTrackerState'))?.semesters,
        paste: async (text) => {
            q('.preconnect-code').value = text;
            q('.preconnect-read').click();
            await wait();
        },
        status: () => q('.preconnect-status').textContent
    };
}

const MINE = [S('Fall 2031', C('XYZ101 Examples', [item('Quiz 1', '6')]))];
const THEIRS = [S('Fall 2031', C('XYZ101', [item('Quiz 1', '9')]), C('<img src=x onerror=alert(1)>', [item('Mid')]))];

test('paste, preview, confirm and undo', async () => {
    const a = await boot(MINE);
    const before = a.saved();
    await a.paste(codeOf(THEIRS));
    assert.equal(a.qa('dialog').length, 1);
    assert.equal(a.q('.sheet-summary').textContent, '1 course will be added, 1 course will be updated.');
    assert.equal(a.q('dialog img'), null, 'text stays text');
    assert.match(a.q('.sheet-reason').textContent, /^Replaces your course, which has marks: 60\.00% \(C\) becomes 90\.00% \(A\)$/);
    assert.deepEqual(a.saved(), before, 'nothing changes yet');
    a.q('.sheet-add').click();
    assert.equal(a.q('dialog'), null);
    assert.deepEqual(a.saved()[0].courses.map(c => c.components[0].score), ['9', '']);
    assert.match(a.q('#notification').textContent, /Imported from PreConnect/);
    a.q('.notification-undo').click();
    assert.deepEqual(a.saved(), before);
    assert.deepEqual(a.errs, []);
});

test('an unticked course is left alone, and Cancel changes nothing', async () => {
    const a = await boot(MINE);
    await a.paste(codeOf(THEIRS));
    const [first, second] = a.qa('.preconnect-box');
    first.click();
    assert.equal(a.q('.sheet-summary').textContent, '1 course will be added.');
    second.click();
    assert.ok(a.q('.sheet-add').disabled);
    a.q('.sheet-cancel').click();
    assert.equal(a.q('dialog'), null);
    assert.equal(a.saved()[0].courses.length, 1);
});

test('a picture is read into the same preview; errors stay in the first dialog', async () => {
    let answer = async () => { throw new PreconnectError('no-qr', 'No QR code was found.'); };
    const a = await boot([], { readQr: () => answer() });
    const choose = async () => {
        const input = a.q('.preconnect-file');
        Object.defineProperty(input, 'files', { value: [new a.w.File(['x'], 'qr.png')], configurable: true });
        Object.defineProperty(input, 'value', { value: '', writable: true, configurable: true });
        input.dispatchEvent(new a.w.Event('change'));
        await wait();
    };
    await choose();
    assert.equal(a.status(), 'No QR code was found.');
    await a.paste('Q'.repeat(100));
    assert.match(a.status(), /Backup code.*Grade Tracker code/);
    answer = async () => codeOf(THEIRS);
    await choose();
    a.q('.sheet-add').click();
    assert.equal(a.saved()[0].name, 'Fall 2031');
});

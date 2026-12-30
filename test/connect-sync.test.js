// The Sync from Connect button. The add-on is played by hand; jsdom's postMessage does not
// set a message's source or origin, so its replies are dispatched as events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';
import { ADDON_INSTALL_URL, FIREFOX_ADDON_URL } from '../js/connect-help.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = (ms = 10) => new Promise(r => setTimeout(r, ms));
const DATA = Buffer.from('%PDF-1.4 invented').toString('base64');
const SHEET = ['GRADE SHEET', 'SEMESTER: SPRING 2031', 'XYZ101 INTRODUCTION TO EXAMPLES 3.00 A 4.00']
    .map((str, index) => ({ str, x: 50, y: 100 + index * 14, width: str.length * 4, height: 8, page: 1 }));

function boot() {
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: new VirtualConsole() }).window;
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
    };
    const files = [];
    const started = [];
    w.addEventListener('message', e => { if (e.data.from === 'page') started.push(e.data); });
    initApp({ window: w, storage: w.localStorage, Chart: undefined, readPdf: async (file) => (files.push(file), SHEET) });
    const reply = (type, extra = {}, event = {}) => w.dispatchEvent(new w.MessageEvent('message', {
        data: { channel: 'gt-sync', from: 'extension', type, ...extra }, origin: 'https://x.test', source: w, ...event
    }));
    return {
        w, files, started, reply,
        q: s => w.document.querySelector(s),
        qa: s => [...w.document.querySelectorAll(s)],
        click: () => w.document.querySelector('#connect-sync-btn').click()
    };
}

// Clicks with nothing answering and waits for the help to open
async function unanswered() {
    const a = boot();
    a.click();
    await wait(1700);
    return a;
}

test('without the add-on the button explains what is needed', async () => {
    const a = await unanswered();
    assert.equal(a.started.length, 1);
    const dialog = a.q('dialog.help-dialog');
    assert.ok(dialog.open);
    assert.equal(a.w.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Get your grades from Connect');
    assert.match(dialog.textContent, /Without installing anything/);
    assert.deepEqual(a.qa('.help-steps li').map(x => x.textContent),
        ['Open Connect and sign in.', 'Download your grade sheet PDF.', 'Come back here and choose the PDF.']);
    assert.match(dialog.textContent, /optional add-on for computers saves you the download step\. Reload this page after installing it\./);
    assert.deepEqual(a.qa('.help-install').map(x => x.textContent), ['Install in Firefox', 'Set up in Chrome or Brave']);
    assert.match(dialog.textContent, /read on this device and never uploaded/);
    assert.equal(a.w.document.activeElement, a.q('.help-import'));
    assert.ok(!a.q('#notification').classList.contains('show'));
});

test('the help links open in a new tab', async () => {
    const a = await unanswered();
    assert.equal(FIREFOX_ADDON_URL, 'https://addons.mozilla.org/firefox/addon/grade-tracker-sync-for-bracu/');
    assert.equal(ADDON_INSTALL_URL, 'https://github.com/toi2/grade_tracker/blob/main/extension/README.md#install');
    assert.deepEqual(a.qa('.help-dialog a').map(x => [x.getAttribute('href'), x.target, x.rel]), [
        ['https://connect.bracu.ac.bd/student/grade-sheet', '_blank', 'noopener noreferrer'],
        [FIREFOX_ADDON_URL, '_blank', 'noopener noreferrer'],
        [ADDON_INSTALL_URL, '_blank', 'noopener noreferrer']
    ]);
});

test('no help when the add-on answers', async () => {
    const a = boot();
    a.click();
    a.reply('ack');
    await wait(1700);
    assert.ok(!a.q('dialog'));
});

test('the help is never open twice', async () => {
    const a = boot();
    a.click();
    a.click();
    await wait(1700);
    a.click();
    await wait(1700);
    assert.equal(a.qa('dialog').length, 1);
});

test('a late answer closes the help', async () => {
    for (const type of ['ack', 'started', 'failed']) {
        const a = await unanswered();
        a.reply(type, {}, { origin: 'https://evil.example' });
        assert.ok(a.q('dialog.help-dialog').open, 'only the add-on can close it');
        a.reply(type);
        assert.ok(!a.q('dialog'), type);
    }
});

test('Import Grade Sheet closes the help and opens the file picker within the click', async () => {
    const a = await unanswered();
    let picked = 0;
    a.q('#sheet-file').addEventListener('click', () => {
        assert.ok(!a.q('dialog'));
        picked++;
    });
    a.q('.help-import').click();
    assert.equal(picked, 1); // no waiting: the browser needs the click to still be active
});

// Escape is the browser's own: it closes a modal dialog, which fires the same close event
test('Close or Escape removes the help and returns to the Import grades button', async () => {
    for (const shut of [a => a.q('.help-close').click(), a => a.q('dialog').close()]) {
        const a = await unanswered();
        shut(a);
        assert.ok(!a.q('dialog'));
        assert.equal(a.w.document.activeElement, a.q('#import-menu-btn'));
    }
});

test('success: the PDF goes to the usual preview, and nothing is added by itself', async () => {
    const a = boot();
    a.click();
    a.reply('ack');
    a.reply('started');
    assert.match(a.q('#notification').textContent, /Connect opened/);
    a.reply('pdf', { data: DATA });
    await wait();
    assert.equal(a.files.length, 1);
    assert.equal(a.files[0].type, 'application/pdf');
    assert.equal(a.files[0].name, 'connect-grade-sheet.pdf');
    assert.ok(a.q('dialog.sheet-dialog').open);
    assert.equal(a.w.localStorage.getItem('gradeTrackerState'), null);
    a.reply('pdf', { data: DATA });
    await wait();
    assert.equal(a.files.length, 1, 'one PDF for one request');
});

test('a PDF that was not asked for, or is not from the add-on, is ignored', async () => {
    const a = boot();
    a.reply('pdf', { data: DATA }); // never clicked
    a.click();
    a.reply('pdf', { data: DATA }); // clicked, but the add-on has not said it started
    a.reply('started');
    a.reply('pdf', { data: DATA }, { source: null });
    a.reply('pdf', { data: DATA }, { origin: 'https://evil.example' });
    a.reply('pdf', { data: Buffer.from('<html>').toString('base64') });
    a.reply('pdf', { data: '!!' });
    a.reply('pdf', {});
    await wait();
    assert.equal(a.files.length, 0);
    assert.ok(!a.q('dialog'));
    a.reply('pdf', { data: DATA }); // still waiting after the rubbish
    await wait();
    assert.equal(a.files.length, 1);
});

test('a request stops being honoured after ten minutes', async () => {
    const a = boot();
    a.click();
    a.reply('ack');
    a.reply('started');
    const now = Date.now;
    Date.now = () => now() + 10 * 60 * 1000 + 1;
    try {
        a.reply('pdf', { data: DATA });
        await wait();
        assert.equal(a.files.length, 0);
    } finally {
        Date.now = now;
    }
});

test('a failed start is reported', () => {
    const a = boot();
    a.click();
    a.reply('ack');
    a.reply('failed');
    assert.match(a.q('.notification.error.show').textContent, /could not open Connect/);
});

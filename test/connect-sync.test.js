// The Sync from Connect button. The add-on is played by hand; jsdom's postMessage does not
// set a message's source or origin, so its replies are dispatched as events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { initApp } from '../js/ui.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = (ms = 10) => new Promise(r => setTimeout(r, ms));
const DATA = Buffer.from('%PDF-1.4 invented').toString('base64');
const SHEET = ['GRADE SHEET', 'SEMESTER: SPRING 2031', 'XYZ101 INTRODUCTION TO EXAMPLES 3.00 A 4.00']
    .map((str, index) => ({ str, x: 50, y: 100 + index * 14, width: str.length * 4, height: 8, page: 1 }));

function boot() {
    const w = new JSDOM(html, { url: 'https://x.test/', virtualConsole: new VirtualConsole() }).window;
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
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
        click: () => w.document.querySelector('#connect-sync-btn').click()
    };
}

test('without the add-on the button explains what is needed', async () => {
    const a = boot();
    a.click();
    await wait(1700);
    assert.equal(a.started.length, 1);
    const text = a.q('.notification.error.show').textContent;
    assert.match(text, /add-on, which was not found/);
    assert.match(text, /Import Grade Sheet works without it/);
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

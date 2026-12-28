// The "Sync from Connect" button. The optional browser add-on (extension/) does the
// fetching; this page only asks it, and accepts a PDF only while waiting for one.
// If nothing answers, a help dialog explains the other ways.

import { openConnectHelp } from './connect-help.js';
import { MAX_BYTES } from './pdf-read.js';

const WAIT = 10 * 60 * 1000; // the add-on gives up after the same time

// opener gets the focus back from the help: the button itself sits in a menu that has closed
export const initConnectSync = ({ window, button, opener = button, importFile, chooseSheet, notify, answerWithin = 1500 }) => {
    let waitingUntil = 0;
    let answerTimer = null;
    let help = null;

    const toFile = (data) => {
        const binary = window.atob(data);
        if (binary.length > MAX_BYTES || !binary.startsWith('%PDF-')) return null;
        const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
        return new window.File([bytes], 'connect-grade-sheet.pdf', { type: 'application/pdf' });
    };

    button.addEventListener('click', () => {
        window.clearTimeout(answerTimer);
        answerTimer = window.setTimeout(() => {
            if (!help?.open) help = openConnectHelp({ window, opener, importSheet: chooseSheet });
        }, answerWithin);
        window.postMessage({ channel: 'gt-sync', from: 'page', type: 'start' }, window.location.origin);
    });

    window.addEventListener('message', (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        const { channel, from, type, data } = event.data ?? {};
        if (channel !== 'gt-sync' || from !== 'extension') return;

        if (help?.open) help.close(); // the add-on is there after all

        if (type === 'ack') {
            window.clearTimeout(answerTimer);
        } else if (type === 'started') {
            waitingUntil = Date.now() + WAIT;
            notify('Connect opened in a new tab. Sign in if asked, then open your grade sheet.', true, null, 8000);
        } else if (type === 'failed') {
            notify('The add-on could not open Connect. Reload this page and try again.', false, null, 8000);
        } else if (type === 'pdf' && Date.now() < waitingUntil) {
            let file = null;
            try {
                file = toFile(data);
            } catch {
                // Not base64
            }
            if (!file) return;
            waitingUntil = 0;
            importFile(file);
        }
    });
};

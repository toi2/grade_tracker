// Runs inside the Connect page itself (MAIN world), only so it can see the one response
// that is the grade sheet PDF. It reads no headers, cookies or other responses, and it
// keeps a copy only while a sync may be waiting for it.
(() => {
    const CONFIG = __GT_CONFIG__;
    if (window.location.origin !== CONFIG.connectOrigin) return;

    // Taken before the page's own scripts run, so later changes to these do not affect us
    const { fetch: nativeFetch, XMLHttpRequest, Request, URL, Blob, postMessage, addEventListener } = window;

    let state = 'unknown'; // until the extension answers: 'armed' or 'idle'
    let held = null; // a matching response that arrived before the answer

    const isPdfUrl = (value) => {
        try {
            const url = new URL(value, window.document.baseURI);
            return url.origin === CONFIG.connectOrigin && url.pathname === CONFIG.pdfPath;
        } catch {
            return false;
        }
    };

    const post = (message) => postMessage.call(window, { channel: 'gt-sync', from: 'hook', ...message }, CONFIG.connectOrigin);

    const send = async (read) => {
        try {
            const blob = await read();
            if (state !== 'armed' || blob.size > CONFIG.maxBytes) return;
            const start = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
            if (String.fromCharCode(...start) === '%PDF-') post({ type: 'pdf', blob });
        } catch {
            // Never let a failure here reach the page
        }
    };

    const offer = (read, discard = () => {}) => {
        if (state === 'armed') {
            send(read);
        } else if (state === 'unknown') {
            held?.discard();
            held = { read, discard };
        } else {
            discard();
        }
    };

    addEventListener.call(window, 'message', (event) => {
        if (event.source !== window || event.origin !== CONFIG.connectOrigin) return;
        const { channel, from, type } = event.data ?? {};
        if (channel !== 'gt-sync' || from !== 'extension' || (type !== 'armed' && type !== 'idle')) return;
        state = type;
        const waiting = held;
        held = null;
        if (waiting) {
            if (state === 'armed') send(waiting.read);
            else waiting.discard();
        }
    });

    // ---- fetch ----

    const onResponse = (response) => {
        try {
            if (state === 'idle' || response.status !== 200 || !isPdfUrl(response.url)) return;
            const copy = response.clone(); // before the page reads the original
            offer(() => copy.blob(), () => copy.body?.cancel().catch(() => {}));
        } catch {
            // The page's own response is untouched
        }
    };

    const isPdfFetch = (input, init) => {
        const isRequest = input instanceof Request;
        if (!isRequest && typeof input !== 'string' && !(input instanceof URL)) return false;
        const method = String(init?.method ?? (isRequest ? input.method : 'GET')).toUpperCase();
        return method === 'GET' && isPdfUrl(isRequest ? input.url : input);
    };

    if (nativeFetch) {
        window.fetch = function fetch(input, init) {
            const promise = Reflect.apply(nativeFetch, this, arguments);
            try {
                // Registered before the page's handlers, so this runs first
                if (state !== 'idle' && isPdfFetch(input, init)) promise.then(onResponse, () => {});
            } catch {
                // Not our request
            }
            return promise;
        };
    }

    // ---- XMLHttpRequest ----

    const watched = new WeakMap(); // request -> whether its current open() is for the PDF
    const prototype = XMLHttpRequest.prototype;
    const { open } = prototype;

    const onLoad = function () {
        try {
            if (!watched.get(this) || state === 'idle' || this.status !== 200 || !isPdfUrl(this.responseURL)) return;
            const { response, responseType } = this;
            let blob;
            if (responseType === 'blob') blob = response;
            // Copied now: the page may hand its buffer to a worker afterwards
            else if (responseType === 'arraybuffer' && response.byteLength <= CONFIG.maxBytes) blob = new Blob([response]);
            // Text responses are not read: a PDF cannot be recovered from them reliably
            else return;
            offer(async () => blob);
        } catch {
            // The page's own request is untouched
        }
    };

    prototype.open = function (method, url) {
        const result = Reflect.apply(open, this, arguments); // errors go to the page as usual
        try {
            const match = String(method).toUpperCase() === 'GET' && isPdfUrl(url);
            if (match && !watched.has(this)) this.addEventListener('load', onLoad);
            if (match || watched.has(this)) watched.set(this, match);
        } catch {
            // Not our request
        }
        return result;
    };

    post({ type: 'hello' }); // in case the extension's answer was sent before this ran
})();

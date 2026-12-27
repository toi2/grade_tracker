// The tracker page: passes "Sync from Connect" to the background, and the PDF back.
(() => {
    const CONFIG = __GT_CONFIG__;
    const here = () => window.location.origin + window.location.pathname;
    if (!CONFIG.trackers.includes(here())) return;
    const api = globalThis.browser ?? globalThis.chrome;

    const post = (message) =>
        window.postMessage({ channel: 'gt-sync', from: 'extension', ...message }, window.location.origin);

    window.addEventListener('message', (event) => {
        if (event.source !== window || event.origin !== window.location.origin || !CONFIG.trackers.includes(here())) return;
        const { channel, from, type } = event.data ?? {};
        if (channel !== 'gt-sync' || from !== 'page' || type !== 'start') return;
        // Only straight after a real click, not whenever a script asks
        if (window.navigator.userActivation && !window.navigator.userActivation.isActive) return;

        post({ type: 'ack' });
        const failed = () => post({ type: 'failed' });
        try {
            api.runtime.sendMessage({ type: 'start' })
                .then((reply) => (reply?.ok ? post({ type: 'started' }) : failed()), failed);
        } catch {
            failed(); // the extension was reloaded or removed while this page stayed open
        }
    });

    api.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (sender.id !== api.runtime.id || sender.tab || message?.type !== 'pdf' || !CONFIG.trackers.includes(here())) return;
        post({ type: 'pdf', data: message.data });
        sendResponse({ ok: true });
    });
})();

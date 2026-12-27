// Holds the one pending sync (two tab ids and an expiry time, nothing else) and passes
// the PDF from the Connect tab to the tracker tab. It makes no network requests.
(() => {
    const CONFIG = __GT_CONFIG__;
    const api = globalThis.browser ?? globalThis.chrome;
    const LIFETIME = 10 * 60 * 1000;
    const MAX_BASE64 = Math.ceil(CONFIG.maxBytes / 3) * 4;

    // One message at a time, so that two cannot both use the same pending sync
    let queue = Promise.resolve();
    const inTurn = (task) => {
        const result = queue.then(task);
        queue = result.catch(() => {});
        return result;
    };

    // storage.session stays in memory, survives the background being suspended, and
    // cannot be read by content scripts
    const clear = () => api.storage.session.remove('pending');
    const load = async () => {
        const { pending } = await api.storage.session.get('pending');
        if (pending && !(Date.now() < pending.expiresAt)) {
            await clear();
            return null;
        }
        return pending ?? null;
    };

    const parse = (url) => {
        try {
            return new URL(url);
        } catch {
            return null;
        }
    };
    const fromTracker = (url) => CONFIG.trackers.includes(url.origin + url.pathname);
    const fromConnect = (url) => url.origin === CONFIG.connectOrigin;
    const isPdf = (data) => typeof data === 'string' && data.length <= MAX_BASE64 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(data) && data.length % 4 === 0 &&
        atob(data.slice(0, 8)).startsWith('%PDF-') &&
        data.length / 4 * 3 - (data.match(/=*$/)[0].length) <= CONFIG.maxBytes;

    const start = async (sender) => {
        const tab = await api.tabs.create({
            url: CONFIG.connectOrigin + CONFIG.gradeSheetPage,
            windowId: sender.tab.windowId,
            openerTabId: sender.tab.id
        });
        await api.storage.session.set({
            pending: { trackerTabId: sender.tab.id, connectTabId: tab.id, expiresAt: Date.now() + LIFETIME }
        });
        return { ok: true };
    };

    const status = async (sender) => {
        const pending = await load();
        return pending?.connectTabId === sender.tab.id
            ? { pending: true, expiresAt: pending.expiresAt }
            : { pending: false };
    };

    const deliver = async (sender, data) => {
        const pending = await load();
        if (pending?.connectTabId !== sender.tab.id || !isPdf(data)) return { ok: false };
        await clear(); // used once, whether or not the tracker can be reached

        const { trackerTabId } = pending;
        const reply = await api.tabs.sendMessage(trackerTabId, { type: 'pdf', data }, { frameId: 0 }).catch(() => null);
        if (!reply?.ok) return { ok: false };
        try {
            const tab = await api.tabs.update(trackerTabId, { active: true });
            await api.windows?.update(tab.windowId, { focused: true });
        } catch {
            // The PDF has arrived; only bringing the tab forward failed
        }
        return { ok: true };
    };

    api.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (sender.id !== api.runtime.id || !sender.tab || sender.frameId !== 0) return;
        const url = parse(sender.url);
        if (!url) return;

        let task;
        if (message?.type === 'start' && fromTracker(url)) task = () => start(sender);
        else if (message?.type === 'status' && fromConnect(url)) task = () => status(sender);
        else if (message?.type === 'pdf' && fromConnect(url)) task = () => deliver(sender, message.data);
        else return;

        inTurn(task).then(sendResponse, () => sendResponse({ ok: false }));
        return true; // the answer comes later
    });

    api.tabs.onRemoved.addListener((tabId) => inTurn(async () => {
        const pending = await load();
        if (pending && (tabId === pending.connectTabId || tabId === pending.trackerTabId)) await clear();
    }));
})();

// Connect pages, in the extension's own world. Asks whether this tab has a sync waiting;
// if so it tells the hook, shows a small banner, and passes the PDF on.
(() => {
    const CONFIG = __GT_CONFIG__;
    if (window.location.origin !== CONFIG.connectOrigin) return;
    const api = globalThis.browser ?? globalThis.chrome;
    const { document } = window;

    let state = 'unknown'; // then 'armed' or 'idle'
    let banner = null;
    let dismissed = false;
    let timer = null;
    let sending = false;

    const tellHook = () => {
        if (state !== 'unknown') window.postMessage({ channel: 'gt-sync', from: 'extension', type: state }, CONFIG.connectOrigin);
    };

    const removeBanner = () => {
        banner?.remove();
        banner = null;
    };

    // In a shadow root so that the page's styles and ours do not affect each other
    const showBanner = (text, withLink) => {
        if (dismissed || !document.documentElement) return;
        if (banner?.isConnected && banner.dataset.text === text) return;
        removeBanner();
        banner = document.createElement('div');
        banner.id = 'gt-sync-banner';
        banner.dataset.text = text;
        const root = banner.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = `
            div { position: fixed; bottom: 16px; right: 16px; z-index: 2147483647; max-width: 320px; display: flex;
                gap: 10px; align-items: center; padding: 12px 14px; border-radius: 8px; background: #1f2937; color: #fff;
                font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4); }
            a { color: #a5b4fc; font-weight: 600; white-space: nowrap; }
            button { background: none; border: 0; color: #fff; font-size: 18px; cursor: pointer; }`;
        const box = document.createElement('div');
        box.setAttribute('role', 'status');
        const message = document.createElement('span');
        message.textContent = text;
        box.append(message);
        if (withLink) {
            const link = document.createElement('a');
            link.href = CONFIG.connectOrigin + CONFIG.gradeSheetPage;
            link.textContent = 'Open grade sheet';
            box.append(link);
        }
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = '\u00d7';
        close.setAttribute('aria-label', 'Dismiss');
        close.addEventListener('click', () => {
            dismissed = true;
            removeBanner();
        });
        box.append(close);
        root.append(style, box);
        document.documentElement.append(banner);
    };

    const disarm = () => {
        state = 'idle';
        window.clearInterval(timer);
        tellHook();
    };

    // Connect changes pages without reloading, so the address is checked while waiting
    const watch = (expiresAt) => {
        const update = () => {
            if (Date.now() >= expiresAt) {
                disarm();
                removeBanner();
            } else if (window.location.pathname === CONFIG.gradeSheetPage) {
                if (!sending) removeBanner();
            } else {
                showBanner('Open your grade sheet to finish syncing.', true);
            }
        };
        timer = window.setInterval(update, 500);
        update();
    };

    // As a string: Firefox does not let this script work with the page's own byte arrays
    const toBase64 = (blob) => new Promise((resolve, reject) => {
        const reader = new window.FileReader();
        reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });

    const showFailure = () => {
        disarm(); // otherwise the address watcher would take the message away again
        dismissed = false;
        showBanner('The grade sheet could not be sent to the tracker. Click Sync from Connect again.', false);
    };

    const forward = async (blob) => {
        if (sending || !blob || !(blob.size > 0 && blob.size <= CONFIG.maxBytes)) return;
        sending = true;
        try {
            const data = await toBase64(blob);
            if (!window.atob(data.slice(0, 8)).startsWith('%PDF-')) return;
            const reply = await api.runtime.sendMessage({ type: 'pdf', data });
            if (reply?.ok) {
                disarm();
                removeBanner();
            } else {
                showFailure();
            }
        } catch {
            showFailure();
        } finally {
            sending = false;
        }
    };

    window.addEventListener('message', (event) => {
        if (event.source !== window || event.origin !== CONFIG.connectOrigin) return;
        const { channel, from, type, blob } = event.data ?? {};
        if (channel !== 'gt-sync' || from !== 'hook') return;
        if (type === 'hello') tellHook();
        else if (type === 'pdf' && state === 'armed') forward(blob);
    });

    api.runtime.sendMessage({ type: 'status' }).then((reply) => {
        state = reply?.pending ? 'armed' : 'idle';
        tellHook();
        if (state === 'armed') watch(reply.expiresAt);
    }, () => disarm());
})();

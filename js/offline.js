// Offline use and updates, through the service worker in sw.js. Everything here is extra:
// where it is unsupported or fails, the tracker carries on without it.

const CHECK_EVERY = 60 * 60 * 1000;
const LOCAL = ['localhost', '127.0.0.1'];

export const initOffline = (window) => {
    const { document, location } = window;
    const container = window.navigator.serviceWorker;
    if (!container) return;

    let registration = null;
    let checkedAt = Date.now();
    let asked = false; // only the tab whose Reload was pressed reloads
    let bar = null;

    const button = (className, text, action) => {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = className;
        element.textContent = text;
        element.addEventListener('click', action);
        return element;
    };

    const reload = () => {
        bar.replaceChildren();
        // Nothing waiting: another tab has already switched to the new version
        if (!registration.waiting) return location.reload();
        asked = true;
        registration.waiting.postMessage('skipWaiting');
    };

    const offer = () => {
        const text = document.createElement('span');
        text.textContent = 'A new version is ready.';
        // Together, so that on a narrow screen they wrap as a pair
        const actions = document.createElement('span');
        actions.className = 'update-actions';
        actions.append(
            button('update-reload btn-primary', 'Reload', reload),
            button('update-later btn-secondary', 'Later', () => bar.replaceChildren())
        );
        bar.replaceChildren(text, actions);
    };

    // A first install has no older worker, so there is nothing to tell
    const watch = (worker) => {
        const check = () => {
            if (worker.state === 'installed' && registration.active && registration.active !== worker) offer();
        };
        worker?.addEventListener('statechange', check);
    };

    const register = async () => {
        try {
            registration = await container.register('./sw.js');
        } catch {
            return;
        }
        // Empty until needed, so that screen readers notice what appears in it
        bar = document.createElement('div');
        bar.className = 'update-bar';
        bar.setAttribute('role', 'status');
        document.body.appendChild(bar);

        registration.addEventListener('updatefound', () => watch(registration.installing));
        watch(registration.installing);
        if (registration.waiting && registration.active) offer();

        container.addEventListener('controllerchange', () => {
            if (!asked) return;
            asked = false;
            location.reload();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_EVERY) return;
            checkedAt = Date.now();
            registration.update().catch(() => {}); // offline
        });
    };

    // While developing, stale files would be confusing: register only when asked to, and
    // remove the worker that an earlier ?pwa visit left behind
    if (LOCAL.includes(location.hostname) && !new URLSearchParams(location.search).has('pwa')) {
        const own = new URL('./sw.js', location.href).href;
        container.getRegistration?.()
            .then(found => found?.active?.scriptURL === own && found.unregister())
            .catch(() => {});
        return;
    }

    // After the page's own files, so that precaching does not compete with them
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
};

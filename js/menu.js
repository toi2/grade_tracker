// Buttons that open a small panel: a plain disclosure, not ARIA menu roles. A button with
// data-menu names its panel with aria-controls. A panel marked data-inline stays in the flow;
// the others float and are kept on screen. One is open at a time.

const EDGE = 8; // the closest a floating panel comes to the sides of the screen

export const initMenus = (window) => {
    const { document } = window;
    let open = null; // { button, panel }

    // focusButton: the panel is about to hide whatever in it has the focus
    const close = (focusButton = false) => {
        if (!open) return;
        const { button, panel } = open;
        open = null;
        panel.classList.add('hidden');
        button.setAttribute('aria-expanded', 'false');
        if (focusButton) button.focus({ preventScroll: true });
    };

    // Below the button, unless there is only room above it
    const place = (button, panel) => {
        panel.classList.remove('menu-up');
        panel.style.translate = '';
        const box = panel.getBoundingClientRect();
        const width = document.documentElement.clientWidth;
        const shift = box.left < EDGE ? EDGE - box.left : Math.min(0, width - EDGE - box.right);
        if (shift) panel.style.translate = `${shift}px`;
        if (box.bottom > window.innerHeight && button.getBoundingClientRect().top > box.height + EDGE) {
            panel.classList.add('menu-up');
        } else {
            panel.scrollIntoView?.({ block: 'nearest' });
        }
    };

    const show = (button) => {
        // Looked up inside the button's parent: elements not yet in the page have menus too
        const panel = button.parentElement.querySelector(`#${button.getAttribute('aria-controls')}`);
        open = { button, panel };
        panel.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        if (!('inline' in panel.dataset)) place(button, panel);
    };

    // In the capture phase, so that the panel is shut, and the focus back on its button, before
    // the chosen action runs: a dialog then returns the focus to something still on screen.
    // The action's own handler still runs within the click, as file pickers require.
    document.addEventListener('click', (e) => {
        const button = e.target.closest?.('[data-menu]');
        if (button) {
            const wasOpen = open?.button === button;
            close();
            if (!wasOpen) show(button);
        } else if (open && !open.panel.contains(e.target)) {
            close();
        } else if (e.target.closest?.('button')) {
            close(true);
        }
    }, true);

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !open) return;
        e.preventDefault();
        close(true);
    });
};

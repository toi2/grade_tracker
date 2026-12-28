// Dark, light or whatever the device uses. Only cosmetic, so it has its own key and is never
// exported. The script in the head of index.html does the same before the first paint.

export const THEME_KEY = 'gradeTrackerTheme';
// What the browser paints around the app: the same as --page in styles.css
const BAR_COLORS = { dark: '#0a0a0a', light: '#f4f4f5' };

export const resolveTheme = (choice, prefersLight) =>
    choice === 'light' || (choice === 'device' && prefersLight) ? 'light' : 'dark';

// For the charts, which cannot use CSS variables themselves
export const themeColor = (window, name) =>
    window.getComputedStyle(window.document.documentElement).getPropertyValue(`--${name}`).trim();

// onChange is called after the colours have changed, so that the charts can be redrawn
export const initTheme = ({ window, storage, onChange }) => {
    const { document } = window;
    const select = document.getElementById('theme-select');
    const media = window.matchMedia?.('(prefers-color-scheme: light)');
    let choice = 'dark';
    try {
        const saved = storage.getItem(THEME_KEY);
        if (saved === 'light' || saved === 'device') choice = saved;
    } catch {
        // Storage is blocked
    }
    select.value = choice;

    const apply = () => {
        const theme = resolveTheme(choice, media?.matches);
        const root = document.documentElement;
        const before = root.dataset.theme ?? 'dark';
        if (theme === 'light') root.dataset.theme = theme;
        else delete root.dataset.theme;
        document.querySelector('meta[name="theme-color"]').content = BAR_COLORS[theme];
        if (theme !== before) onChange();
    };

    select.addEventListener('change', () => {
        choice = select.value;
        try {
            storage.setItem(THEME_KEY, choice);
        } catch {
            // Holds until the page is closed
        }
        apply();
    });
    media?.addEventListener?.('change', apply);
    apply();
};

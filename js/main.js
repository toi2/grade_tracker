import { initApp } from './ui.js';
import { initOffline } from './offline.js';

let storage = null;
try {
    storage = window.localStorage;
} catch {
    // Storage is blocked; the store reports this to the user
}

// Chart is undefined if the library failed to load; the app works without it
initApp({ window, storage, Chart: window.Chart });

// Last, and on its own: the tracker works without it
initOffline(window);

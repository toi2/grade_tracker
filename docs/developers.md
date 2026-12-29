# For developers

It is a static site: plain HTML, CSS and JavaScript, with no server.

```
npm ci              # install the development tools
npm start           # open http://localhost:8000 (needs Python 3)
npm test            # run the tests (CI runs them on every push)
npm run build:css   # rebuild the CSS after changing Tailwind classes
npm run build:sw    # update the offline file list: run after changing any served file
npm run build:icons # redraw the icons in icons/
npm run build:extension   # build the browser add-on into dist/
```

**Run `npm run build:sw` after changing any served file** (`index.html`, `styles.css`, the manifest, or anything in `js/`, `css/`, `icons/` or `vendor/`), after `build:css` if you need both, and commit `sw.js` with the change. Otherwise returning visitors keep the old copy. CI checks this.

The service worker is not used on `localhost` or `127.0.0.1`, so you never see stale files while developing. To test offline use and updates, open `http://localhost:8000/?pwa`. Opening the page without `?pwa` removes the worker again.

| File | What it does |
|---|---|
| `js/grades.js` | Grade and CGPA maths |
| `js/planner.js` | Planner and trend maths |
| `js/insights.js` | The planner and trend boxes |
| `js/whatif.js` | What-if grades |
| `js/share.js` | A course's setup and its link |
| `js/share-dialog.js` | The Copy setup and shared course dialogs |
| `js/progress.js` | The degree progress box |
| `js/deadlines.js` | The Coming up box |
| `js/backup.js` | The backup reminder |
| `js/bar.js` | The bar along the bottom |
| `js/boxes.js` | Remembers which boxes are open |
| `js/menu.js` | The buttons that open a small panel |
| `js/pack.js` | Packs the two columns of courses without gaps |
| `js/theme.js` | The dark and light themes. The colours themselves are in `styles.css` |
| `js/print.js` | The printable summary |
| `js/report-dialog.js` | The Report a problem dialog |
| `js/store.js` | Saving, loading, import and export |
| `js/gradesheet.js` | Reads semesters and courses from grade sheet text |
| `js/pdf-read.js` | Gets the text out of a PDF |
| `js/sheet-dialog.js` | The import preview |
| `js/scale-dialog.js` | The grading scale editor |
| `js/connect-sync.js` | The Sync from Connect button |
| `js/connect-help.js` | The help shown when the add-on is not found |
| `.github/ISSUE_TEMPLATE/` | The problem and idea forms on GitHub |
| `extension/` | The optional browser add-on |
| `scripts/build-extension.mjs` | Builds the add-on |
| `js/ui.js` | The page and its buttons |
| `js/main.js` | Starts the app |
| `js/offline.js` | Starts the service worker and offers updates |
| `sw.js` | Keeps a copy of the app for offline use |
| `manifest.webmanifest`, `icons/` | The home screen name and icons |
| `scripts/build-sw.mjs` | Writes the file list into `sw.js` |
| `scripts/build-icons.mjs` | Draws the icons |

Opening `index.html` by double-clicking does not work; use `npm start`.

It uses [Chart.js](https://www.chartjs.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [Tailwind CSS](https://tailwindcss.com/) and [Font Awesome](https://fontawesome.com/) icons. These keep their own licences, which are in `vendor/`. The rest of the code is under the [MIT licence](../LICENSE).

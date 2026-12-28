# Grade Tracker

A free tracker for your course grades, semester GPA and overall CGPA. It updates as you type and needs no account.

### 👉 [Open the Grade Tracker](https://toi2.github.io/grade_tracker/)

![The tracker on a computer: the CGPA planner, the CGPA trend chart and two example courses](docs/screenshot.png)

<img src="docs/screenshot-phone.png" alt="The tracker on a phone, showing an example course with its grade, weight chart and target grade" width="260">

*The courses in these pictures are made up.*

## What it does

- Works out each course grade from your quizzes, assignments, midterm and final.
- Shows your semester CGPA and overall CGPA live.
- Tells you what you still need in a course to reach a target grade.
- Plans the average you need for a goal CGPA, and charts your CGPA over the semesters.
- Leaves retaken courses out, and lets you change the grading scale.
- Fills in past semesters from a BRAC University grade sheet PDF.
- Can fetch that PDF from Connect for you, with an optional browser add-on.
- Lets you undo deletes, imports and grading scale changes for 8 seconds.
- Saves everything in your own browser.
- [Works offline and can go on your home screen](#use-it-offline-and-on-your-home-screen).

## How to use it

### 1. Add your past semesters

**With a grade sheet (BRAC University):**

1. Download your grade sheet PDF from Connect.
2. Click **Import Grade Sheet** and choose the PDF.
3. Check the preview. You can untick courses or correct names, credits and grade points.
4. Look at the line at the bottom. It tells you whether the CGPA matches the one on your sheet.
5. Click **Add to tracker**.

**With Sync from Connect (optional add-on, for computers):**

1. Install the add-on, following [extension/README.md](extension/README.md). It is not in any browser's add-on store.
2. Click **Sync from Connect**. Connect opens in a new tab.
3. Sign in there if asked, then open your grade sheet.
4. You are brought back to the tracker with the same preview as above. Nothing is added until you click **Add to tracker**.

If the add-on is not found, **Sync from Connect** opens a short guide to downloading the PDF yourself and choosing it with **Import Grade Sheet**.

**By hand:**

1. Click **Add New Semester** and type its name, such as `Spring 2026`.
2. Click **Add Course** and enter the course name and credits.
3. Switch the course to **Quick Add** and enter the grade points you got, such as `3.7`.

### 2. Track your current semester

1. Add a semester and a course, and leave the course on **Detailed**.
2. Click **Add Component** for each quiz, assignment or exam.
3. Fill in the boxes:
   - **Score:** the marks you got. Leave it blank until you have them.
   - **Out Of:** the full marks.
   - **Wt. %:** how much it counts towards the course.
4. Add **Bonus Marks** if your teacher gave any. They are added to the final percentage.

**Total Weight** turns green when your components add up to 100%, and red if they go over. The **–** button beside a component deletes it.

### 3. See what you need for a grade

Each course on **Detailed** has a **Target grade** box. It starts at A-.

1. Pick the grade you want.
2. Read the line under it, such as `You need 78.4% on the remaining 40% to get an A-.`

- It changes as you type your marks.
- If one component is left, it also shows the marks you need, such as `33.5 out of 40`.
- If your weights add up to less than 100%, the rest is counted as work you have not added yet.
- Your choice is not saved. It goes back to A- when you reload the page.

### Retaken courses

BRAC University counts only your latest attempt at a course. On the **earlier** attempt, tick **Retaken later (don't count)**.

- The course is left out of its semester CGPA and your overall CGPA, and so out of the planner and the trend chart. It still shows its own grade, and the card says it is not counted.
- When two semesters have the same course code, such as `CSE110`, the earlier course gets a reminder. Nothing is ever ticked for you. This needs a season and year in both semester names, such as `Spring 2026`.
- Replacing a semester by importing a grade sheet clears its ticks.

### Changing the grading scale

The tracker starts with BRAC University's scale, shown [below](#how-the-grades-are-worked-out). If yours is different:

1. Click **Grading scale**.
2. For each grade, set its letter, minimum %, grade points and whether it **rounds up** (a mark up to 0.5 below the minimum counts). Use **Add grade** and **Delete** for more or fewer rows.
3. Click **Save**. You can undo it for 8 seconds.

- The one scale applies to every course. Anything below the lowest row is an F with 0 points.
- The highest points in your scale becomes the maximum CGPA.
- Grade points you typed into **Quick Add** courses are not converted. Any above the new maximum stop counting, and you are told how many before you save.
- Grade sheet import always reads the sheet's own points, which are on BRAC University's 4-point scale.
- **Reset to BRAC University scale** and then **Save** puts it back.

### 4. Plan for a goal CGPA

The **CGPA planner** appears above your semesters once you have added one.

1. Type your **Goal CGPA**, such as `3.80`.
2. Type the **Credits still to take**. Do not include courses that already have marks in the tracker.
3. Read the line under them, such as `You need an average of 3.92 over your next 60 credits to reach 3.80.`

- It uses your overall CGPA, including estimates for courses still in progress.
- The two boxes are remembered in your browser. They are not part of your backup file.

### 5. See your CGPA trend

The **CGPA trend** box shows your semester GPA (dashed line) and overall CGPA (solid line), oldest semester first.

- The chart appears once 2 semesters have graded courses.
- Semesters are ordered by the year and season in their names, such as `Spring 2026`. Names without a year go last.
- Point at or tap the chart for the figures, or open **Show as a table**.

### 6. Keep a backup

Your grades are saved only in the browser you use. Clearing the browser's data deletes them.

- **Export Data** saves a backup file with your semesters, courses, retake ticks and grading scale.
- **Import Data** loads that file, on this device or another one. It replaces what is in the tracker, including the grading scale: a file without one means the BRAC University scale.
- A backup that uses retake ticks or your own scale cannot be opened by an older copy of the tracker. Reload the page to get the latest version.

### Other buttons

- **Sort by Date** puts the newest semester first.
- **Rearrange** shows up and down buttons on each semester and course, and lets you drag them (on touch screens, by the grip). A course can move into the next or previous semester. Press **Done** to finish.
- The arrow beside a semester's name collapses it, and **Collapse all** collapses every one.
- **Search** finds a course or semester by name. Choose **All**, **Semesters** or **Courses** to narrow it.

## Use it offline and on your home screen

Open the tracker once while online. It keeps a copy of itself in your browser, so after that it opens without internet, including **Import Grade Sheet**. Getting your grade sheet from Connect, with **Sync from Connect** or by hand, still needs internet.

To give it an icon of its own:

- **Android (Chrome or Brave):** open the menu (⋮), then tap **Add to Home screen** or **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.
- **Computer (Chrome or Brave):** use the install icon at the right of the address bar, or the browser's menu. Firefox on a computer cannot install it, but it still opens offline.

**On an iPhone, the home screen app keeps its own saved data**, separate from Safari's. To bring your grades over, click **Export Data** in Safari, then **Import Data** in the home screen app.

When the tracker has been updated, a bar says **A new version is ready.** Click **Reload** to switch to it, or **Later** to carry on. Your grades stay as they are.

## How the grades are worked out

1. Each component with a score counts by its weight. Example: 8 out of 10 with a weight of 20 gives 16 of 20.
2. The course percentage uses **only the components that have scores so far**, so it is an estimate until the course ends. Bonus marks are then added.
3. The percentage becomes grade points using your grading scale, which starts as the table below.
4. CGPA is the average of the grade points, with each course counted by its credits. Courses without marks are left out, and so are courses ticked as retaken, in both semester and overall CGPA.

| Percentage | Grade | Points |
|---|---|---|
| 97 and above | A+ | 4.0 |
| 90 | A | 4.0 |
| 85 | A- | 3.7 |
| 80 | B+ | 3.3 |
| 75 | B | 3.0 |
| 70 | B- | 2.7 |
| 65 | C+ | 2.3 |
| 60 | C | 2.0 |
| 57 | C- | 1.7 |
| 55 | D+ | 1.3 |
| 52 | D | 1.0 |
| 50 | D- | 0.7 |
| Below 50 | F | 0.0 |

A mark up to 0.5 below a cut-off is rounded up, so 84.5 counts as 85. The exception is A+, which needs a full 97.

If a grade sheet shows a retaken course, only the latest attempt is ticked. You can change this in the preview.

## Your privacy

- Your grades and grade sheet are never uploaded. The PDF is read inside your browser.
- Your name and student ID on the grade sheet are not saved.
- There are no accounts, ads or tracking.
- The copy kept for offline use holds only the tracker's own files, never your grades.
- The optional add-on never sees your password. It only passes your grade sheet PDF from the Connect tab to the tracker tab. [Details](extension/README.md#privacy).

## Good to know

- This is a student project. It is not an official BRAC University service, and your official grade sheet is always the correct record.
- Grade sheet import was checked against a real one-page sheet. Sheets with retakes, fails, withdrawals or several pages have only been tested with made-up examples, so check the preview carefully.
- On touch screens, press **Rearrange**, then drag a semester or course by its dotted grip. This has only been tested on an emulated phone, not a real one; the up and down buttons do the same job.

## For developers

It is a static site: plain HTML, CSS and JavaScript, with no server.

```
npm ci              # install the development tools
npm start           # open http://localhost:8000 (needs Python 3)
npm test            # run the tests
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
| `js/store.js` | Saving, loading, import and export |
| `js/gradesheet.js` | Reads semesters and courses from grade sheet text |
| `js/pdf-read.js` | Gets the text out of a PDF |
| `js/sheet-dialog.js` | The import preview |
| `js/scale-dialog.js` | The grading scale editor |
| `js/connect-sync.js` | The Sync from Connect button |
| `js/connect-help.js` | The help shown when the add-on is not found |
| `extension/` | The optional browser add-on |
| `scripts/build-extension.mjs` | Builds the add-on |
| `js/ui.js` | The page and its buttons |
| `js/offline.js` | Starts the service worker and offers updates |
| `sw.js` | Keeps a copy of the app for offline use |
| `manifest.webmanifest`, `icons/` | The home screen name and icons |
| `scripts/build-sw.mjs` | Writes the file list into `sw.js` |
| `scripts/build-icons.mjs` | Draws the icons |

Opening `index.html` by double-clicking does not work; use `npm start`.

It uses [Chart.js](https://www.chartjs.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [Tailwind CSS](https://tailwindcss.com/) and [Font Awesome](https://fontawesome.com/) icons. The licences for the bundled libraries are in `vendor/`.

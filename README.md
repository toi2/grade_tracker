# Grade Tracker

A free tracker for your course grades, semester GPA and overall CGPA. It updates as you type and needs no account.

### 👉 [Open the Grade Tracker](https://toi2.github.io/grade_tracker/)

![The tracker on a computer in the dark theme: the three buttons at the top, Coming up, the CGPA planner, degree progress, the CGPA trend chart and a semester’s courses in two columns, one of them open](docs/screenshot.png)

<img src="docs/screenshot-phone.png" alt="The tracker on a phone: an open course with its components one to a line under the labels Name, Score, Out of and Wt %" width="260">

*The courses in these pictures are made up.*

## What it does

- Works out each course grade from your quizzes, assignments, exams and more, sorted into categories.
- Counts only your best marks in a category, such as best 3 of 4 quizzes.
- Shows your semester CGPA and overall CGPA live.
- Tells you what you still need in a course to reach a target grade, and what your CGPA would be with other grades.
- Plans the average you need for a goal CGPA, charts your CGPA, and shows how far you are through your degree.
- Lists what is due, and reuses or shares a course's setup.
- Fills in past semesters from a BRAC University grade sheet PDF.
- Prints a summary, in a dark or light theme, and works offline.
- Saves everything in your own browser.

**Contents:** [Add your courses](#add-your-courses) · [Plan ahead](#plan-ahead) · [Find your way around](#find-your-way-around) · [Your data](#your-data) · [How the grades are worked out](#how-the-grades-are-worked-out) · [Report a problem](#report-a-problem-or-suggest-something) · [For developers](#for-developers)

## Add your courses

### Past semesters

**With a grade sheet (BRAC University):**

1. Download your grade sheet PDF from Connect.
2. Click **Import grades**, then **Import Grade Sheet**, and choose the PDF.
3. Check the preview. Every course on the sheet is listed and will be added, and the tracker works out which ones count, so you do not need to change anything. To leave a course out, press **Skip** beside it (**Add back** undoes that).
4. Look at the line at the bottom. It tells you whether the CGPA matches the one on your sheet.
5. Click **Add to tracker**. You can undo it for 8 seconds.

**How importing decides what counts:**

- All courses are added, including earlier attempts, withdrawals and fails. Some are just not counted; each course's **Count in CGPA** switch changes that afterwards.
- **Not counted:** an earlier attempt at a course you took again, an attempt the sheet marks **(NT)**, and courses without grade points (**W**, **I**, **P**). **(RP)** (repeat, to improve a grade) and **(RT)** (retake, after a fail) attempts count.
- A sheet prints 0 credits for an F, though it counts with the course's full credits. These are worked out from the semester's **Credits Attempted** and checked against its GPA, or taken from another attempt at the course. If neither works, the preview asks you to enter them.
- Imported courses are in **Grade view**. You can change their names, credits and grade points afterwards.

**If you already have a semester**, choose **Keep mine** or **Replace with sheet** for it. Replacing is chosen for you only when every course you have there is in Grade view, has no components, and its course code is on the sheet for that semester. Otherwise yours is kept, so typed marks are not lost. So if an earlier import counted the wrong courses, just import the sheet again.

**With Sync from Connect (optional add-on, for computers):**

1. Install the add-on, following [extension/README.md](extension/README.md). It is not in any browser's add-on store.
2. Click **Import grades**, then **Sync from Connect**. Connect opens in a new tab.
3. Sign in there if asked, then open your grade sheet.
4. You are brought back to the tracker with the same preview as above. Nothing is added until you click **Add to tracker**.

If the add-on is not found, **Sync from Connect** opens a short guide to downloading the PDF yourself and choosing it there.

**By hand:**

1. Click **Add New Semester** and type its name, such as `Spring 2026`.
2. Click **Add Course** and enter the course name and credits.
3. Press **I already know my grade** and enter the grade points you got, such as `3.7`. (Later, the course’s **⋯** menu switches between **Grade view**, for typing your grade points, and **Marks view**, for typing your marks.)

### This semester

1. Add a semester and a course.
2. For each quiz, assignment or exam, choose its category and click **Add**. The list stays on the category you last used. The categories are Attendance, Quizzes, Assignments, Projects, Presentations, Labs, Others, Midterm and Final.
3. Fill in the boxes:
   - **Score:** the marks you got. Leave it blank until you have them.
   - **Out of:** the full marks.
   - **Wt %:** how much it counts towards the course.
4. If your teacher gave bonus marks, type them in **Bonus Marks**, beside **Credits**. They are added to the final percentage. (Grade view has no such box, as they would change nothing there.)

A course is one line until you press it, showing its credits and grade. A new course opens by itself.

Each component is one line, under the column names, on a phone too. **Total Weight** turns green when your components add up to 100%, and red if they go over. The **⋯** button on a component lets you change its **Category**, give it a due date or **Delete** it.

To move everything under a heading at once, such as **Others** to **Assignments**, press the heading (it has a small arrow) and choose another category. If that category already has components, the two are joined. You can undo it for 8 seconds.

### Only the best marks count

If your teacher counts only some of them, such as the best 3 of 4 quizzes:

1. Add at least 2 components to the category. **Count** then appears beside the category's name; set it to **Best 3**. (On the narrowest phones the word "Count" is left out.)
2. Type **Weight % for the category**: what all the counted ones are worth together. It starts as the sum of the weights you had.

Each of the 3 places is then worth a third of that weight. The highest percentages count (on a tie, the one higher up), and the rest say **Not counted**. The components' own weights are kept, and come back if you set **Count** to **All**. If any of them has no weight of its own, the category's weight is shared equally between them instead, so **Total Weight** stays the same. (You can undo that for 8 seconds.)

When you change a whole category from its heading, a category that already has components or a best-of keeps its own setting. An empty one takes the best-of along.

### Which courses count

Every course has a **Count in CGPA** switch, shown when the course is open. It is on by default.

- A course switched off is left out of its semester CGPA and your overall CGPA, and so out of the planner, the trend chart and degree progress. It still shows its own grade, and the card says **Not counted**.
- BRAC University counts only your latest attempt at a course. When two semesters have the same course code, such as `CSE110`, the earlier course is marked **Retaken?** and its card says so. Switch it off yourself; the tracker never changes a switch on a course you already have. This needs a season and year in both semester names, such as `Spring 2026`.
- Importing a grade sheet sets the switches for you.

### Changing the grading scale

The tracker starts with BRAC University's scale, shown [below](#how-the-grades-are-worked-out). If yours is different:

1. Click **Menu**, then **Grading scale**.
2. For each grade, set its letter, minimum %, grade points and whether it **rounds up** (a mark up to 0.5 below the minimum counts). Use **Add grade** and **Delete** for more or fewer rows.
3. Click **Save**. You can undo it for 8 seconds.

- The one scale applies to every course. Anything below the lowest row is an F with 0 points.
- The highest points in your scale becomes the maximum CGPA.
- Grade points you typed in for a course are not converted. Any above the new maximum stop counting, and you are told how many before you save.
- Grade sheet import always reads the sheet's own points, which are on BRAC University's 4-point scale.
- **Reset to BRAC University scale** and then **Save** puts it back.

### Reuse or share a course's setup

On a course with components, open its **⋯** menu and click **Copy setup**. A setup is the course name, credits, components (name, category, Out of, weight) and best-of.

- **Add it to your tracker:** choose a semester and click **Add course** for a new course with no marks. Due dates are not copied.
- **Link for classmates:** click **Copy link** and send it. Tick **Include due dates** if you want them in it. Whoever opens it sees a preview, and nothing is added until they click **Add**.

## Plan ahead

### What you need for a grade

Each course with marks entered by component has a **Target grade** box. It starts at A.

1. Pick the grade you want.
2. Read the line under it, such as `You need 78.4% on the remaining 40% to get an A.`

- It changes as you type your marks.
- If one component is left, it also shows the marks you need, such as `33.5 out of 40`.
- With a best-of category, it assumes the same percentage on everything still unmarked, including a spare quiz that could replace a lower mark.
- If your weights add up to less than 100%, the rest is counted as work you have not added yet.
- Your choice is saved with the course.

### A goal CGPA

The **CGPA planner** box appears above your semesters once you have added one. Press its title to open it.

1. Type your **Goal CGPA**, such as `3.80`.
2. Type the **Credits still to take**. Do not include courses that already have marks in the tracker.
3. Read the line under them, such as `You need an average of 3.92 over your next 60 credits to reach 3.80.`

- It uses your overall CGPA, including estimates for courses still in progress.
- The two boxes are remembered in your browser. They are not part of your backup file.

### Your CGPA trend

The **CGPA trend** box shows your semester GPA (dashed line) and overall CGPA (solid line), oldest semester first.

- The chart appears once 2 semesters have graded courses.
- Semesters are ordered by the year and season in their names, such as `Spring 2026`. Names without a year go last.
- Point at or tap the chart for the figures, or open **Show as a table**.

### What-if grades

1. Click **What-if**.
2. On any course’s line, choose a grade under **What if**.
3. Compare **Real CGPA** with **What-if CGPA** in the box, which stays at the top as you scroll. Semesters you changed show their own what-if figure.

**Reset** clears the choices and **Done** closes it. Nothing you pick is saved, and your real CGPA, planner, chart and backup never use it.

### Degree progress

Type the **Total credits your degree needs** to see credits done, in progress and left.

- **Done:** courses with points above 0 that are finished (typed-in grade points, or marks for the full 100%).
- **In progress:** other courses that are not failed and are counted, even without marks. A finished F earns nothing.
- The button copies a figure into the planner's **Credits still to take**: what you need, minus courses already in your CGPA, plus finished Fs, which you must earn again.

### Coming up

Give a component a due date (under its **⋯**) and it is listed under **Coming up** until you enter its score, soonest first. The first 3 show; **Show all** lists the rest. Late ones say how late they are. Tap one to open its course and jump to its Score box. It only shows while you have the page open.

## Find your way around

Three buttons at the top:

| Button | What it does |
|---|---|
| **Import grades** | **Import Grade Sheet** (your grade sheet PDF), **Sync from Connect** (fetches that PDF, with the add-on) or **Import Data** (a [backup](#keep-a-backup)) |
| **What-if** | Tries out [other grades](#what-if-grades). Shown once you have a course |
| **Menu** | Everything below |

In **Menu**:

| Button | What it does |
|---|---|
| **Rearrange** | Moves semesters and courses |
| **Sort by Date** | Puts the newest semester first |
| **Collapse all** | Collapses every semester, or expands them |
| **Grading scale** | Edits [the grading scale](#changing-the-grading-scale) |
| **Theme** | **Dark** (the default), **Light** or **Match device** |
| **Export Data** | Saves a [backup](#keep-a-backup) |
| **Print summary** | [Prints your grades](#print-a-summary) |
| **Report a problem** | [Opens GitHub](#report-a-problem-or-suggest-something) |

Before you have any semesters, **Import grades** and **Add New Semester** are in the middle of the page.

- **Rearrange** shows up and down buttons on each semester and course, and lets you drag them (on touch screens, by the dotted grip). A course can move into the next or previous semester. Press **Done** in the bar at the top to finish.
- Press a course's line to open or close it. Several can be open at once.
- **Delete semester** is under the semester's **⋯**, and **Delete course** under the course's.
- The boxes above your semesters open and close by their titles, and stay as you left them. The planner, trend and progress boxes start closed.
- The arrow beside a semester's name collapses it.
- **Search**, shown once you have 2 semesters, finds a course or semester by name. While you type, choose **All**, **Semesters** or **Courses** to narrow it.
- Deletes, imports, added shared courses and grading scale changes can be undone for 8 seconds.

### Print a summary

Click **Menu**, then **Print summary**, or press Ctrl+P (⌘P on a Mac). To get a PDF, choose **Save as PDF** in the print window.

The page lists your overall CGPA and the credits counted, then each semester's courses with credits, grade, points and notes such as **In progress (estimate)** or **Not counted**. It is black on white, says that it is unofficial and not a BRAC University document, and leaves out what-if figures. A course with typed-in grade points gets a letter only if its points belong to just one grade (4.0 could be A or A+, so it gets none).

## Your data

### Keep a backup

Your grades are saved only in the browser you use. Clearing the browser's data deletes them.

- **Menu**, then **Export Data**, saves a backup file with your semesters, courses, which of them count, target grades and grading scale.
- A reminder appears at the bottom if your grades changed and your last export was 30 days ago (or, if you never exported, 7 days after your first change). **Later** hides it for 7 days.
- **Import grades**, then **Import Data**, loads that file, on this device or another one. It replaces what is in the tracker, including the grading scale: a file without one means the BRAC University scale.
- A backup, or saved data, that uses a course switched off, your own scale, best-of, due dates, a chosen target grade or a category you picked yourself cannot be opened by an older copy of the tracker. Reload the page to get the latest version.

### Use it offline and on your home screen

Open the tracker once while online. It keeps a copy of itself in your browser, so after that it opens without internet, including **Import Grade Sheet**. Getting your grade sheet from Connect, with **Sync from Connect** or by hand, still needs internet.

To give it an icon of its own:

- **Android (Chrome or Brave):** open the menu (⋮), then tap **Add to Home screen** or **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.
- **Computer (Chrome or Brave):** use the install icon at the right of the address bar, or the browser's menu. Firefox on a computer cannot install it, but it still opens offline.

**On an iPhone, the home screen app keeps its own saved data**, separate from Safari's. To bring your grades over, open **Menu** and click **Export Data** in Safari, then **Import grades** and **Import Data** in the home screen app.

When the tracker has been updated, a bar says **A new version is ready.** Click **Reload** to switch to it, or **Later** to carry on. Your grades stay as they are.

### Your privacy

- Your grades and grade sheet are never uploaded. The PDF is read inside your browser.
- Your name and student ID on the grade sheet are not saved.
- There are no accounts, ads or tracking.
- A shared course link holds the course name, credits, component names, categories, Out of, weights, best-of and, only if you tick it, due dates. It never holds scores, bonus marks, grades, targets, semesters or which courses count. Check the names you typed before sharing: anyone with the link can read them. The setup is after the `#`, which your browser does not send to the website.
- The copy kept for offline use holds only the tracker's own files, never your grades.
- The optional add-on never sees your password. It only passes your grade sheet PDF from the Connect tab to the tracker tab. [Details](extension/README.md#privacy).

## How the grades are worked out

1. Each component with a score counts by its weight. Example: 8 out of 10 with a weight of 20 gives 16 of 20.
2. The course percentage uses **only the components that have scores so far**, so it is an estimate until the course ends. Bonus marks are then added.
   - In a best-of category, each of the N places is worth the category weight divided by N. Only the N highest scored marks fill them; empty places count as work still to do. The whole category weight counts towards Total Weight.
3. The percentage becomes grade points using your grading scale, which starts as the table below.
4. CGPA is the average of the grade points, with each course counted by its credits. Courses without marks are left out, and so are courses with **Count in CGPA** switched off, in both semester and overall CGPA.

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

## Report a problem or suggest something

Click **Menu**, then **Report a problem**, or go straight to [the new issue page](https://github.com/toi2/grade_tracker/issues/new/choose) and pick **Problem** or **Idea**.

You need a free GitHub account, and **issues are public**: do not include your name, student ID, grades or grade sheet. The app adds nothing about you to the link.

## Good to know

- This is a student project. It is not an official BRAC University service, and your official grade sheet is always the correct record.
- Grade sheet import was checked against two real sheets, one of them two pages with repeats, a retake and fails. Withdrawals have only been tested with made-up examples, so check the preview carefully.
- **P** courses are not counted, so degree progress does not add their credits to the credits done.
- On touch screens, open **Menu** and press **Rearrange**, then drag a semester or course by its dotted grip. This has only been tested on an emulated phone, not a real one; the up and down buttons do the same job.

## For developers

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

It uses [Chart.js](https://www.chartjs.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [Tailwind CSS](https://tailwindcss.com/) and [Font Awesome](https://fontawesome.com/) icons. The licences for the bundled libraries are in `vendor/`.

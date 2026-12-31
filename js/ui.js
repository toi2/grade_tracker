// Rendering and events. The `state` object is the only source of truth: events change it,
// and the page and saved data are produced from it. Nothing is read back out of the page
// except the value of the control the user just changed.

import {
    averageCGPA, bestGroups, compareSemesters, courseResult, DEFAULT_TARGET, formatCGPA, formatPoints, GRADE_SCALE,
    GROUPS, inferGroup, isDefaultScale, isMarked, maxPoints, retakeHints, targetIn, targetNeed, toNumber,
    weightSummary
} from './grades.js';
import { createStore, exportText, parseData, NewerVersionError } from './store.js';
import { GradeSheetError, mergeSemesters, parseGradeSheet, planImport } from './gradesheet.js';
import { readPdfItems } from './pdf-read.js';
import { openSheetDialog } from './sheet-dialog.js';
import { openPreconnectDialog } from './preconnect-dialog.js';
import { applyPreconnect } from './preconnect.js';
import { openScaleDialog } from './scale-dialog.js';
import { initConnectSync } from './connect-sync.js';
import { initInsights } from './insights.js';
import { initProgress, isFinished } from './progress.js';
import { dueText, initDeadlines } from './deadlines.js';
import { initWhatIf } from './whatif.js';
import { openCopyDialog, initSharedLinks } from './share-dialog.js';
import { initBackup } from './backup.js';
import { initKeepStorage } from './keep-storage.js';
import { initBoxes } from './boxes.js';
import { initTheme, themeColor } from './theme.js';
import { initPrint, letterFor } from './print.js';
import { initMenus } from './menu.js';
import { initPacking } from './pack.js';
import { openReportDialog } from './report-dialog.js';

const MAX_BEST = 10;
// Which semesters are collapsed: cosmetic, so kept apart from the grades and never exported
export const COLLAPSED_KEY = 'gradeTrackerCollapsed';

// The visible word comes first, so voice control can find the button by it
const named = (text, name) => name.trim() ? `${text} ${name.trim()}` : text;

// Plain numbers for the target sentence: 33.400000000000006 reads as 33.4
const short = (number) => String(Number(number.toFixed(2)));

// One sentence for an answer from targetNeed
const targetSentence = (answer, target) => {
    const article = /^[AEF]/i.test(target) ? 'an' : 'a';
    const grade = `${article} ${target}`;
    if (answer.status === 'weights') {
        const problem = answer.negative ? 'A weight is below 0.' : `Your weights add up to ${short(answer.totalWeight)}%.`;
        return `${problem} Fix the weights so they total 100% or less to see what you need.`;
    }
    // Unmarked rows that can only replace a best-of mark which already counts
    const spares = (answer.items ?? []).map(name => name.trim() || 'the unmarked item');
    const listed = spares.length > 3 ? `${spares.length} unmarked items`
        : spares.length > 1 ? `${spares.slice(0, -1).join(', ')} and ${spares.at(-1)}` : spares[0];
    if (answer.status === 'final') {
        const result = `All marks are in: your ${answer.percent.toFixed(2)}%`;
        return `${result} is ${answer.met ? '' : 'not '}enough for ${grade}.`;
    }

    if (answer.remaining === 0) {
        const on = spares.length > 1 && spares.length <= 3 ? `each of ${listed}` : listed;
        if (answer.status === 'secured') return `You have already secured ${grade}: even 0% on ${on} is enough.`;
        if (answer.status === 'impossible') {
            return `${article === 'an' ? 'An' : 'A'} ${target} is not possible, even with 100% on ${on}.`;
        }
        const marks = answer.marks ? ` (${answer.marks.score} out of ${answer.marks.outOf})` : '';
        return `You need ${answer.need}% on ${on}${marks} to get ${grade}.`;
    }

    let rest = `the remaining ${short(answer.remaining)}%`;
    if (answer.missing) {
        rest += short(answer.missing) === short(answer.remaining)
            ? " (which you haven't added yet)"
            : ` (including ${short(answer.missing)}% you haven't added yet)`;
    }
    if (spares.length) rest += ` and on ${listed}`;
    if (answer.status === 'secured') return `You have already secured ${grade}: even 0% on ${rest} is enough.`;
    if (answer.status === 'impossible') {
        return `${article === 'an' ? 'An' : 'A'} ${target} is not possible: you would need ${answer.need}% on ${rest}.`;
    }
    if (answer.marks) {
        const { score, outOf, name } = answer.marks;
        rest += ` (${score} out of ${outOf}${name.trim() ? ` on ${name.trim()}` : ''})`;
    }
    return `You need ${answer.need}% on ${rest} to get ${grade}.`;
};

const EMPTY_STATE = `
    <i class="fas fa-book-open text-3xl t-faint mb-3" aria-hidden="true"></i>
    <h3 class="text-lg font-semibold t-dim">No semesters yet</h3>
    <p class="t-dim text-sm mt-1">Bring in your grades, or start your first semester.</p>
    <div class="empty-actions"></div>
`;

// Shown only while rearranging (see styles.css). The grip is for fingers; the buttons are
// its keyboard and screen reader equivalent.
const MOVE_CONTROLS = `
    <span class="move-controls">
        <button type="button" class="move-btn move-up-btn"><span class="fas fa-arrow-up" aria-hidden="true"></span></button>
        <button type="button" class="move-btn move-down-btn"><span class="fas fa-arrow-down" aria-hidden="true"></span></button>
        <span class="drag-handle" aria-hidden="true"><span class="fas fa-grip" aria-hidden="true"></span></span>
    </span>
`;

const semesterTemplate = (semesterId) => `
    <div class="flex justify-between items-center gap-2 mb-3 pb-2 semester-header">
        <button type="button" class="collapse-btn" aria-expanded="true" aria-controls="body-${semesterId}">
            <span class="fas fa-chevron-down" aria-hidden="true"></span>
        </button>
        <div class="flex-1 min-w-0">
            <input type="text" aria-label="Semester name" class="semester-name name-input text-xl font-bold bg-transparent w-full focus:outline-none focus:ring-0 border-b-2 border-transparent transition-all" placeholder="Semester Name">
            <p class="course-count text-xs t-dim hidden"></p>
        </div>
        <div class="text-right shrink-0">
            <p class="text-xs t-dim">Semester CGPA</p>
            <p class="text-2xl font-bold semester-cgpa">0.00</p>
            <p class="whatif-semester hidden">What-if <span></span></p>
        </div>
        <div class="menu-wrap">
            <button type="button" class="more-btn semester-menu-btn" data-menu aria-expanded="false" aria-controls="menu-${semesterId}">&#8943;</button>
            <div id="menu-${semesterId}" class="menu hidden">
                <button type="button" class="delete-semester-btn menu-item btn-danger">Delete semester</button>
            </div>
        </div>
        <div class="semester-move">${MOVE_CONTROLS}</div>
    </div>
    <div id="body-${semesterId}" class="semester-body">
        <div id="courses-${semesterId}" class="courses-container grid grid-cols-1 md:grid-cols-2 gap-2">
        </div>
        <div class="flex justify-end mt-2">
            <button type="button" class="add-course-btn btn-secondary text-xs font-medium py-1.5 px-3 rounded-md">Add Course</button>
        </div>
    </div>
`;

// Closed, a course is the first line alone: the toggle holds its summary. Open, the toggle
// is just the arrow, and the name can be typed in.
const courseTemplate = (id) => `
    <div class="course-line">
        <button type="button" class="course-toggle" aria-expanded="false" aria-controls="course-body-${id}">
            <span class="fas fa-chevron-down" aria-hidden="true"></span>
            <span class="course-summary">
                <span class="sum-name"></span>
                <span class="sum-credits"></span>
                <span class="sum-grade"></span>
                <span class="sum-tags"></span>
            </span>
        </button>
        <input type="text" aria-label="Course name" class="course-name name-input text-lg font-bold bg-transparent min-w-0 focus:outline-none focus:ring-0 border-b-2 border-transparent transition-all" placeholder="Course Name">
        <span class="whatif-row hidden">
            <label for="whatif-${id}">What if</label>
            <select id="whatif-${id}" class="whatif-grade input-field text-xs rounded p-1"></select>
        </span>
        <div class="course-move">${MOVE_CONTROLS}</div>
        <div class="menu-wrap course-menu-wrap">
            <button type="button" class="more-btn course-menu-btn" data-menu aria-expanded="false" aria-controls="course-menu-${id}">&#8943;</button>
            <div id="course-menu-${id}" class="menu hidden">
                <button type="button" class="mode-btn menu-item"></button>
                <button type="button" class="copy-setup-btn menu-item">Copy setup<small>Reuse it, or share a link</small></button>
                <button type="button" class="delete-course-btn menu-item btn-danger">Delete course</button>
            </div>
        </div>
    </div>

    <div id="course-body-${id}" class="course-body hidden">
        <div class="course-meta">
            <div class="flex space-x-2 items-center t-dim">
                <label class="text-xs font-medium" for="credits-${id}">Credits:</label>
                <input id="credits-${id}" type="number" min="0" step="0.5" inputmode="decimal" class="course-credits input-field w-12 text-xs rounded p-1 text-center">
            </div>
            <div class="bonus-marks-container">
                <label class="bonus-marks-label" for="bonus-${id}">Bonus Marks:</label>
                <input id="bonus-${id}" type="number" min="0" step="0.5" inputmode="decimal" class="bonus-marks-input input-field w-12 text-xs rounded p-1 text-center">
            </div>
            <label class="count-field">
                <input type="checkbox" role="switch" class="count-input switch" aria-describedby="retake-note-${id}">
                Count in CGPA
            </label>
        </div>
        <p id="retake-note-${id}" class="retake-note"></p>

        <div class="detailed-mode">
            <div class="space-y-2">
                <div class="component-list space-y-1.5">
                </div>
                <div class="add-prompt hidden">
                    <p id="add-prompt-${id}">Choose a category and press Add.</p>
                    <button type="button" class="know-grade-btn text-link">I already know my grade</button>
                </div>
                <div class="add-row">
                    <select class="add-group input-field text-xs rounded p-1" aria-label="Category to add to" aria-describedby="add-prompt-${id}"></select>
                    <button type="button" class="add-component-btn btn-secondary text-xs font-medium py-1 px-3 rounded-md" aria-label="Add component">Add</button>
                </div>
            </div>

            <div class="grade-row mt-3 border-t rule pt-2">
                <div class="min-w-0">
                    <p class="text-sm font-medium t-soft">Course Grade</p>
                    <div class="flex flex-wrap items-baseline gap-x-1">
                        <span class="text-lg font-bold grade-display">0.00%</span>
                        <span class="text-md font-bold grade-display-letter">N/A</span>
                        <span class="text-sm font-semibold cgpa-display">(<span class="grade-display-cgpa">0.0</span>)</span>
                    </div>
                    <p class="text-xs font-medium weight-total">Total Weight: <span class="font-bold">0%</span></p>
                </div>
                <div class="chart-container">
                    <canvas id="chart-${id}" role="img"></canvas>
                </div>
            </div>

            <div class="target-row mt-2">
                <label class="target-label" for="target-${id}">Target grade</label>
                <select id="target-${id}" class="target-grade input-field text-xs rounded p-1"></select>
                <p class="target-result" aria-live="polite"></p>
            </div>
        </div>

        <div class="quick-add-mode hidden">
            <div class="quick-add-panel">
                <div class="flex items-center space-x-2">
                    <label class="text-xs font-medium" for="cgpa-${id}">Enter Course CGPA:</label>
                    <input id="cgpa-${id}" type="number" step="0.01" min="0" inputmode="decimal" class="manual-cgpa-input input-field w-16 text-xs rounded p-1 text-center">
                    <span class="quick-max text-xs t-dim"></span>
                </div>
            </div>
        </div>
    </div>
`;

const COMPONENT_TEMPLATE = `
    <div class="name-cell">
        <input type="text" aria-label="Name" class="component-name input-field w-full text-xs rounded p-1">
    </div>
    <div class="mark-cell">
        <input type="number" inputmode="decimal" aria-label="Score" min="0" class="component-score input-field w-full text-xs rounded p-1 text-center">
    </div>
    <div class="mark-cell">
        <input type="number" inputmode="decimal" aria-label="Out of" min="0" class="component-outof input-field w-full text-xs rounded p-1 text-center">
    </div>
    <div class="mark-cell weight-cell">
        <input type="number" inputmode="decimal" aria-label="Weight %" min="0" max="100" class="component-weight input-field w-full text-xs rounded p-1 text-center">
    </div>
    <button type="button" class="more-btn component-more-btn" data-menu aria-expanded="false">&#8943;</button>
    <p class="component-tags hidden"><span class="due-tag"></span><span class="drop-tag hidden">Not counted</span></p>
    <div class="component-more hidden" data-inline>
        <label class="more-field">Category
            <select class="component-group-select input-field text-xs rounded p-1"></select>
        </label>
        <label class="more-field">Due date
            <input type="date" class="component-due input-field text-xs rounded p-1">
        </label>
        <button type="button" class="delete-component-btn btn-danger text-xs font-medium rounded-md">Delete</button>
    </div>
`;

const GROUP_TEMPLATE = `
    <div class="group-head">
        <h4 class="group-heading">
            <span class="group-title" aria-hidden="true"></span>
            <span class="fas fa-chevron-down" aria-hidden="true"></span>
            <select class="group-category"></select>
        </h4>
        <label class="group-count-label"><span class="group-count-word">Count</span>
            <select class="group-count input-field text-xs rounded p-1"></select>
        </label>
    </div>
    <div class="group-best hidden">
        <label class="group-weight-label">Weight % for the category
            <input type="number" inputmode="decimal" min="0" max="100" class="group-weight input-field text-xs rounded p-1 text-center">
        </label>
        <p class="group-note"></p>
    </div>
    <div class="component-columns" aria-hidden="true">
        <span>Name</span><span>Score</span><span>Out of</span><span class="weight-cell">Wt %</span>
    </div>
    <div class="group-rows"></div>
`;

// Which state field each control edits
const COURSE_FIELDS = {
    'course-name': 'name',
    'course-credits': 'credits',
    'bonus-marks-input': 'bonusMarks',
    'manual-cgpa-input': 'manualCGPA'
};
const COMPONENT_FIELDS = {
    'component-name': 'name',
    'component-score': 'score',
    'component-outof': 'outOf',
    'component-weight': 'weight',
    'component-due': 'due'
};

export const initApp = ({ window, storage, Chart, readPdf = readPdfItems, readQr, now = () => new Date() }) => {
    const { document } = window;
    const byId = (id) => document.getElementById(id);

    const semestersContainer = byId('semesters-container');
    const toggleLockBtn = byId('toggle-lock-btn');
    const rearrangeBar = byId('rearrange-bar');
    const importMenu = byId('import-menu-wrap');
    const addSemesterBtn = byId('add-semester-btn');
    // Where these two live when there are semesters: the empty state borrows them
    const toolbar = importMenu.parentNode;
    const addSemesterRow = addSemesterBtn.parentNode;
    const searchContainer = document.querySelector('.search-container');
    const importFile = byId('import-file');
    const sheetFile = byId('sheet-file');
    const notification = byId('notification');
    const searchInput = byId('search-input');
    const searchResultsInfo = byId('search-results-info');
    const filterOptions = document.querySelectorAll('.filter-option');
    const collapseAllBtn = byId('collapse-all-btn');

    const store = createStore(storage);
    initMenus(window);
    const packing = initPacking(window);
    initBoxes({ window, storage });
    const updateInsights = initInsights({ window, storage, Chart });
    const updateProgress = initProgress({ window, storage });
    const state = { semesters: [], scale: GRADE_SCALE };
    const elements = new Map(); // state id -> element
    let nextId = 0;

    let draggedSemester = null;
    let draggedCourse = null;
    let touchDrag = null; // a drag by finger or pen, from its grip
    let lastPointerType = '';
    let isLocked = true; // Locked by default
    let notificationTimer = null;
    let pendingUndo = null;
    let currentFilter = 'all';
    let currentSearchTerm = '';
    let readingSheet = false;

    // ---- State ----

    const newId = (kind) => `${kind}-${++nextId}`;

    // The group is fixed here: typing a name later never moves the row
    const newComponent = (data = {}) => ({
        name: '', score: '', outOf: '', weight: '', due: '',
        ...data,
        group: data.group ?? inferGroup(data.name ?? ''),
        id: newId('component')
    });

    const newCourse = (data) => ({
        target: '', // the user's own choice of "Target grade"; blank is the default
        retaken: false,
        ...data,
        bestOf: { ...data.bestOf },
        // For this visit only, never saved (nor is lastGroup, set later)
        open: false,
        id: newId('course'),
        components: data.components.map(newComponent)
    });

    const newSemester = (data) =>
        ({ name: data.name, id: newId('semester'), courses: data.courses.map(newCourse), collapsed: false });

    const allCourses = () => state.semesters.flatMap(semester => semester.courses);
    const findSemester = (id) => state.semesters.find(semester => semester.id === id);
    const findCourse = (id) => allCourses().find(course => course.id === id);
    const semesterOf = (course) => state.semesters.find(semester => semester.courses.includes(course));

    const semesterElementOf = (element) => element.closest('[id^="semester-"]');

    const updateWhatIf = initWhatIf({ window, container: semestersContainer, elementOf: (id) => elements.get(id) });
    const updateDeadlines = initDeadlines({ window, now, onOpen: (id) => openComponent(id) });
    // exportData is declared further down, so it is looked up when pressed
    const backup = initBackup({ window, storage, now, hasCourses: () => allCourses().length > 0, exportNow: () => exportData() });

    const keepStorage = initKeepStorage({ window, storage, now, hasCourses: () => allCourses().length > 0 });

    // ---- Messages and saving ----

    // Show a message. If onUndo is given, the message includes an Undo button.
    const showNotification = (message, isSuccess = true, onUndo = null, duration = onUndo ? 8000 : 3000) => {
        window.clearTimeout(notificationTimer);
        notification.textContent = message;
        notification.className = `notification ${isSuccess ? 'success' : 'error'} show`;
        pendingUndo = onUndo ? { label: message, onUndo } : null;

        if (onUndo) {
            const undoBtn = document.createElement('button');
            undoBtn.className = 'notification-undo';
            undoBtn.textContent = 'Undo';
            undoBtn.addEventListener('click', () => {
                notification.classList.remove('show');
                pendingUndo = null;
                onUndo();
            }, { once: true });
            notification.appendChild(undoBtn);
        }

        notificationTimer = window.setTimeout(() => {
            notification.classList.remove('show');
            pendingUndo = null;
        }, duration);
    };

    // Every change to the grades goes through here, so the backup reminder sees it
    const persist = () => {
        const result = store.save(state.semesters, state.scale);
        backup.changed();
        if (result.ok) keepStorage();
        return result;
    };

    // Save, and report a failure without taking away an Undo button that is showing
    const save = () => {
        const result = persist();
        if (!result.ok) {
            if (pendingUndo) {
                const { label, onUndo } = pendingUndo;
                showNotification(`${label.replace(/\.$/, '')}. ${result.message}`, false, onUndo);
                pendingUndo.label = label; // so the next failure does not repeat the reason
            } else {
                showNotification(result.message, false);
            }
        }
    };

    // Save, then confirm an action that can be undone
    const saveAndOfferUndo = (label, onUndo) => {
        const result = persist();
        showNotification(result.ok ? label : `${label.replace(/\.$/, '')}. ${result.message}`, result.ok, onUndo);
        pendingUndo.label = label;
    };

    // ---- Collapsing ----

    // Everything is expanded unless the stored list fits these semesters exactly
    const loadCollapsed = (semesters) => {
        try {
            const saved = JSON.parse(storage.getItem(COLLAPSED_KEY));
            if (Array.isArray(saved) && saved.length === semesters.length && saved.every(item => typeof item === 'boolean')) {
                semesters.forEach((semester, index) => { semester.collapsed = saved[index]; });
            }
        } catch {
            // Nothing usable saved, or storage is blocked
        }
    };

    const saveCollapsed = () => {
        try {
            storage.setItem(COLLAPSED_KEY, JSON.stringify(state.semesters.map(semester => semester.collapsed)));
        } catch {
            // Only cosmetic
        }
    };

    const setCollapsed = (semester, collapsed) => {
        semester.collapsed = collapsed;
        showCollapsed(semester, collapsed);
    };

    // Only what is on screen: a touch drag collapses everything for as long as it lasts
    const showCollapsed = (semester, collapsed) => {
        const element = elements.get(semester.id);
        element.querySelector('.semester-body').classList.toggle('hidden', collapsed);
        element.querySelector('.collapse-btn').setAttribute('aria-expanded', String(!collapsed));
        element.querySelector('.course-count').classList.toggle('hidden', !collapsed);
    };

    // ---- Opening courses ----

    const setOpen = (course, open) => {
        course.open = open;
        const card = elements.get(course.id);
        card.classList.toggle('open', open);
        card.querySelector('.course-body').classList.toggle('hidden', !open);
        card.querySelector('.course-toggle').setAttribute('aria-expanded', String(open));
        nameToggle(course);
    };

    // Closed, the button is named by what it shows. Open, it is only an arrow.
    const nameToggle = (course) => {
        const toggle = elements.get(course.id).querySelector('.course-toggle');
        if (course.open) toggle.setAttribute('aria-label', named('Close course', course.name));
        else toggle.removeAttribute('aria-label');
    };

    // The closed line
    const showSummary = (course, hinted) => {
        const card = elements.get(course.id);
        const { letter, cgpa } = courseResult(course, state.scale);
        const credits = toNumber(course.credits);
        const set = (selector, text) => { card.querySelector(selector).textContent = text; };
        const shownLetter = cgpa === null ? '' : course.mode === 'quick' ? letterFor(cgpa, state.scale) : letter;
        set('.sum-name', course.name.trim() || 'Unnamed course');
        set('.sum-credits', Number.isNaN(credits) ? 'No credits' : `${short(credits)} cr`);
        // A withdrawn course from a grade sheet will never have marks
        const none = course.retaken && course.mode === 'quick' ? 'No grade' : 'No marks yet';
        set('.sum-grade', cgpa === null ? none : [shownLetter, formatPoints(cgpa)].filter(Boolean).join(' \u00b7 '));
        const tags = [];
        if (course.retaken || !(credits > 0)) tags.push('Not counted');
        else if (cgpa !== null && !isFinished(course, cgpa)) tags.push('In progress');
        if (hinted) tags.push('Retaken?');
        set('.sum-tags', tags.join(', '));
        card.querySelector('.sum-tags').classList.toggle('warn', course.retaken || hinted);
    };

    // ---- Updating computed text (never touches the inputs) ----

    const setName = (element, selector, name) => element.querySelector(selector).setAttribute('aria-label', name);

    const nameSemesterButtons = (semester) => {
        const element = elements.get(semester.id);
        const name = semester.name.trim();
        setName(element, '.collapse-btn', `Courses in ${name || 'semester'}`);
        setName(element, '.move-up-btn', named('Move up semester', name));
        setName(element, '.move-down-btn', named('Move down semester', name));
        setName(element, '.delete-semester-btn', named('Delete semester', name));
        setName(element, '.semester-menu-btn', `More for ${name || 'semester'}`);
    };

    const nameCourseButtons = (course) => {
        const card = elements.get(course.id);
        setName(card, '.move-up-btn', named('Move up course', course.name));
        setName(card, '.move-down-btn', named('Move down course', course.name));
        setName(card, '.delete-course-btn', named('Delete course', course.name));
        setName(card, '.copy-setup-btn', named('Copy setup', course.name));
        setName(card, '.course-menu-btn', `More for ${course.name.trim() || 'course'}`);
        nameToggle(course);
        course.components.forEach(component => {
            const row = elements.get(component.id);
            setName(row, '.delete-component-btn', named('Delete component', component.name));
            setName(row, '.component-more-btn', named('More for', component.name.trim() || 'component'));
            setName(row, '.component-group-select', named('Category for', component.name.trim() || 'component'));
            setName(row, '.component-due', named('Due date for', component.name.trim() || 'component'));
        });
    };

    // "Not counted" and due dates on the rows, and the line that explains each best-of group
    const showGroupNotes = (course) => {
        const card = elements.get(course.id);
        const best = bestGroups(course);
        const counted = new Set(best.flatMap(group => group.counted.map(item => item.component)));
        course.components.forEach(component => {
            const row = elements.get(component.id);
            const due = dueText(component.due, now().getFullYear());
            const dropped = Boolean(course.bestOf[component.group]) && isMarked(component) && !counted.has(component);
            row.querySelector('.due-tag').textContent = due;
            row.querySelector('.drop-tag').classList.toggle('hidden', !dropped);
            row.querySelector('.component-tags').classList.toggle('hidden', !due && !dropped);
        });
        best.forEach(({ key, count, weight, items }) => {
            const rows = items.length;
            let note = `Best ${count} of ${rows} ${count === 1 ? 'counts' : 'count'}`;
            if (rows < count) note = `Best ${count} count, ${rows} added so far`;
            note += Number.isNaN(weight) ? '. Enter the weight for the category.'
                : `${rows < count ? '. ' : ', '}${short(weight / count)}% each.`;
            const element = card.querySelector(`[data-group="${key}"] .group-note`);
            if (element.textContent !== note) element.textContent = note;
        });
    };

    // The closed lines, and what says that a course is not counted or looks retaken
    const showRetakeNotes = () => {
        const hints = retakeHints(state.semesters, state.scale);
        allCourses().forEach(course => {
            const card = elements.get(course.id);
            const hint = hints.get(course);
            const text = hint
                ? `${hint.code} is also in ${hint.semester}. If you took it again, switch this off so only the latest counts.`
                : '';
            card.classList.toggle('not-counted', course.retaken);
            showSummary(course, Boolean(hint));
            const note = card.querySelector('.retake-note');
            if (note.textContent !== text) note.textContent = text;
        });
    };

    const refreshTotals = () => {
        state.semesters.forEach(semester => {
            elements.get(semester.id).querySelector('.semester-cgpa').textContent = formatCGPA(averageCGPA(semester.courses, state.scale));
        });
        byId('overall-cgpa').textContent = formatCGPA(averageCGPA(allCourses(), state.scale));
        showRetakeNotes();
        updateInsights(state.semesters, state.scale);
        updateProgress(state.semesters, state.scale);
        updateDeadlines(state.semesters);
        updateWhatIf(state.semesters, state.scale);
    };

    // The choice is kept as made, so that it returns if the scale gets that letter again
    const shownTarget = (course) => targetIn(state.scale, course.target);

    const refreshTarget = (course) => {
        const result = elements.get(course.id).querySelector('.target-result');
        const target = shownTarget(course);
        const sentence = targetSentence(targetNeed(course, target, state.scale), target);
        // Only on change, so screen readers do not repeat it on every keystroke
        if (result.textContent !== sentence) result.textContent = sentence;
    };

    const refreshCourse = (course) => {
        const card = elements.get(course.id);
        const { percent, letter, cgpa } = courseResult(course, state.scale);
        nameCourseButtons(course);

        if (course.mode === 'quick') {
            card.querySelector('.manual-cgpa-input').classList.toggle('weight-warning', cgpa === null);
            return;
        }

        // No marks yet: the course is left out of the CGPA instead of counting as 0
        const hasMarks = percent !== null;
        card.querySelector('.grade-display').textContent = hasMarks ? `${percent.toFixed(2)}%` : 'No marks yet';
        card.querySelector('.grade-display-letter').textContent = hasMarks ? letter : '';
        card.querySelector('.grade-display-cgpa').textContent = hasMarks ? formatPoints(cgpa) : '\u2013';

        showGroupNotes(course);
        const { totalWeight, categories } = weightSummary(course.components, course.bestOf);
        const weightTotal = card.querySelector('.weight-total span');
        weightTotal.textContent = `${totalWeight}%`;
        weightTotal.classList.toggle('weight-warning', totalWeight > 100);
        weightTotal.classList.toggle('weight-success', totalWeight === 100);

        refreshTarget(course);

        // The dots by the headings are the chart's legend; the figures are in its description
        const weights = Object.entries(categories).map(([heading, weight]) => `${heading} ${short(weight)}%`).join(', ');
        const canvas = card.querySelector('canvas');
        canvas.setAttribute('aria-label', `Doughnut chart of this course's weights: ${weights}`);
        canvas.title = weights;
        if (card.chart) {
            // No weights, nothing to draw: no empty space either
            card.querySelector('.chart-container').classList.toggle('hidden', !Object.keys(categories).length);
            card.chart.data.labels = Object.keys(categories);
            card.chart.data.datasets[0].data = Object.values(categories);
            card.chart.data.datasets[0].backgroundColor = Object.keys(categories)
                .map(heading => themeColor(window, `group-${GROUPS.find(group => group[1] === heading)[0]}`));
            card.chart.update();
        }
    };

    const showMode = (course) => {
        const card = elements.get(course.id);
        card.querySelector('.detailed-mode').classList.toggle('hidden', course.mode === 'quick');
        card.querySelector('.quick-add-mode').classList.toggle('hidden', course.mode !== 'quick');
        card.querySelector('.copy-setup-btn').classList.toggle('hidden', course.mode === 'quick');
        // Bonus marks have no effect on typed-in grade points
        card.querySelector('.bonus-marks-container').classList.toggle('hidden', course.mode === 'quick');
        // Fixed text of our own, so HTML is safe here
        card.querySelector('.mode-btn').innerHTML = course.mode === 'quick'
            ? 'Marks view<small>Type your marks</small>' : 'Grade view<small>Type your grade points</small>';
    };

    // What on a card depends on the scale's letters and maximum
    const showScale = (course) => {
        const card = elements.get(course.id);
        const select = card.querySelector('.target-grade');
        // Letters are the user's own text, so no HTML
        select.replaceChildren(...state.scale.map(([, letter]) => new window.Option(letter, letter)));
        select.value = shownTarget(course);
        card.querySelector('.manual-cgpa-input').max = String(maxPoints(state.scale));
        card.querySelector('.quick-max').textContent = `/ ${formatPoints(maxPoints(state.scale))}`;
    };

    // ---- Rendering ----

    // Importing and adding a semester are offered in one place only: here while there is
    // nothing, so the same two buttons are moved rather than doubled
    const showEmptyState = () => {
        if (semestersContainer.children.length === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state rounded-lg';
            emptyState.innerHTML = EMPTY_STATE;
            emptyState.querySelector('.empty-actions').append(importMenu, addSemesterBtn);
            semestersContainer.appendChild(emptyState);
            // The first of the two is the one to press
            byId('import-menu-btn').classList.replace('btn-secondary', 'btn-primary');
            addSemesterBtn.classList.replace('btn-primary', 'btn-secondary');
        }
    };

    const removeEmptyState = () => {
        const emptyState = semestersContainer.querySelector('.empty-state');
        if (!emptyState) return;
        const focused = emptyState.contains(document.activeElement) ? document.activeElement : null;
        toolbar.prepend(importMenu);
        addSemesterRow.appendChild(addSemesterBtn);
        importMenu.querySelector('[data-menu]').classList.replace('btn-primary', 'btn-secondary');
        addSemesterBtn.classList.replace('btn-secondary', 'btn-primary');
        emptyState.remove();
        focused?.focus({ preventScroll: true });
    };

    const updateDragState = () => {
        // Whatever changed, the drag no longer refers to what is on screen
        endTouchDrag();

        semestersContainer.querySelectorAll('[id^="semester-"], .course-card').forEach(element => {
            element.draggable = !isLocked;
            element.classList.toggle('cursor-grab', !isLocked);
            element.classList.toggle('cursor-default', isLocked);
        });

        toggleLockBtn.textContent = isLocked ? 'Rearrange' : 'Done rearranging';
        // The way out stays in sight, however far down the page
        rearrangeBar.classList.toggle('hidden', isLocked);
        semestersContainer.classList.toggle('rearranging', !isLocked);

        updateSemesterControls();
    };

    // What depends on where each item is: move button ends, names, counts and collapsing.
    // Only called by updateDragState, which follows every change to the list.
    const updateSemesterControls = () => {
        const last = state.semesters.length - 1;
        const setEnds = (element, atStart, atEnd) => {
            element.querySelector('.move-up-btn').disabled = atStart;
            element.querySelector('.move-down-btn').disabled = atEnd;
        };
        state.semesters.forEach((semester, position) => {
            const element = elements.get(semester.id);
            const count = semester.courses.length;
            setEnds(element, position === 0, position === last);
            semester.courses.forEach((course, index) => setEnds(
                elements.get(course.id),
                position === 0 && index === 0,
                position === last && index === count - 1
            ));
            element.querySelector('.course-count').textContent = `${count} ${count === 1 ? 'course' : 'courses'}`;
            setCollapsed(semester, semester.collapsed);
            nameSemesterButtons(semester);
        });

        byId('list-tools').classList.toggle('hidden', state.semesters.length === 0);
        showSearchBox();
        packing.packAll(); // a move changes places without changing any card's size
        collapseAllBtn.textContent = state.semesters.every(semester => semester.collapsed) ? 'Expand all' : 'Collapse all';
        saveCollapsed();
    };

    const groupOptions = () => GROUPS.map(([key, heading]) => new window.Option(heading, key));

    const renderComponent = (component) => {
        const row = document.createElement('div');
        row.className = 'component-row text-xs';
        row.dataset.componentId = component.id;
        row.innerHTML = COMPONENT_TEMPLATE;
        row.querySelector('.component-name').value = component.name;
        row.querySelector('.component-score').value = component.score;
        row.querySelector('.component-outof').value = component.outOf;
        row.querySelector('.component-weight').value = component.weight;
        row.querySelector('.component-group-select').replaceChildren(...groupOptions());
        row.querySelector('.component-due').value = component.due;
        const more = row.querySelector('.component-more');
        more.id = `more-${component.id}`;
        row.querySelector('.component-more-btn').setAttribute('aria-controls', more.id);
        elements.set(component.id, row);
    };

    const groupElement = (key, heading) => {
        const element = document.createElement('div');
        element.className = 'component-group';
        element.dataset.group = key;
        element.setAttribute('role', 'group');
        element.setAttribute('aria-label', heading);
        element.innerHTML = GROUP_TEMPLATE;
        element.querySelector('.group-title').textContent = heading;
        element.style.setProperty('--dot', `var(--group-${key})`);
        element.querySelector('.group-count').replaceChildren(
            new window.Option('All', 'all'),
            ...Array.from({ length: MAX_BEST }, (_, index) => new window.Option(`Best ${index + 1}`, String(index + 1)))
        );
        setName(element, '.group-count', `Count for ${heading}`);
        const category = element.querySelector('.group-category');
        category.replaceChildren(...groupOptions());
        category.value = key;
        setName(element, '.group-category', `Category of these items, ${heading}`);
        return element;
    };

    // Puts the rows under their group headings. Only what is out of place is moved, because
    // moving an element takes the focus from it.
    const layoutComponents = (course) => {
        const list = elements.get(course.id).querySelector('.component-list');
        const place = (parent, child, index) => {
            if (parent.children[index] !== child) parent.insertBefore(child, parent.children[index] ?? null);
        };
        let position = 0;
        GROUPS.forEach(([key, heading]) => {
            const items = course.components.filter(component => component.group === key);
            const best = course.bestOf[key];
            let section = list.querySelector(`[data-group="${key}"]`);
            // A best-of group keeps its weight without rows, so it must stay in sight
            if (!items.length && !best) {
                section?.remove();
                return;
            }
            section ??= groupElement(key, heading);
            place(list, section, position++);
            section.classList.toggle('best', Boolean(best));
            section.querySelector('.group-best').classList.toggle('hidden', !best);
            section.querySelector('.group-count').value = best ? String(best.count) : 'all';
            // Nothing to choose between until there are two
            section.querySelector('.group-count-label').classList.toggle('hidden', !best && items.length < 2);
            section.querySelector('.group-weight').value = best ? best.weight : '';
            section.querySelector('.component-columns').classList.toggle('hidden', !items.length);
            const rows = section.querySelector('.group-rows');
            items.forEach((component, index) => {
                const row = elements.get(component.id);
                row.querySelector('.component-group-select').value = key;
                place(rows, row, index);
            });
        });
        const card = elements.get(course.id);
        card.querySelector('.add-prompt').classList.toggle('hidden', position > 0);
    };

    // A new row in a group, named such as "Quiz 3" and marked out of the same as the one before
    const addComponent = (course, key) => {
        const [, heading, noun] = GROUPS.find(group => group[0] === key);
        const inGroup = course.components.filter(component => component.group === key);
        const taken = new Set(course.components.map(component => component.name.trim()));
        const single = ['midterm', 'final', 'attendance'].includes(key);
        let number = inGroup.length + 1;
        let name = single && !inGroup.length ? heading : `${noun} ${number}`;
        while (taken.has(name)) name = `${noun} ${++number}`;
        const data = { name, group: key, outOf: inGroup.at(-1)?.outOf ?? '' };

        const added = newComponent(data);
        course.lastGroup = key;
        course.components.push(added);
        renderComponent(added);
        layoutComponents(course);
    };

    const createChart = (card) => {
        if (!Chart) {
            card.querySelector('.chart-container').classList.add('hidden');
            return null;
        }
        return new Chart(card.querySelector('canvas').getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: [],
                datasets: [{ data: [], backgroundColor: [], borderColor: themeColor(window, 'panel'), borderWidth: 2 }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                // Too small for a legend or a tooltip of its own
                plugins: { legend: { display: false }, tooltip: { enabled: false } },
                events: [],
                cutout: '60%',
                ...(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? { animation: false } : {})
            }
        });
    };

    // Charts are drawn on a canvas, so CSS cannot recolour them
    const retheme = () => {
        allCourses().forEach(course => {
            const { chart } = elements.get(course.id);
            if (!chart) return;
            chart.data.datasets[0].borderColor = themeColor(window, 'panel');
            refreshCourse(course);
        });
        updateInsights.retheme();
    };

    const renderCourse = (course, container) => {
        const card = document.createElement('div');
        card.className = 'course-card rounded-lg cursor-default';
        card.dataset.courseId = course.id;
        card.innerHTML = courseTemplate(course.id);
        card.querySelector('.course-name').value = course.name;
        card.querySelector('.course-credits').value = course.credits;
        card.querySelector('.bonus-marks-input').value = course.bonusMarks;
        card.querySelector('.manual-cgpa-input').value = course.manualCGPA;
        card.querySelector('.count-input').checked = !course.retaken;
        elements.set(course.id, card);
        showScale(course);
        container.appendChild(card);

        card.querySelector('.add-group').replaceChildren(...groupOptions());
        course.components.forEach(renderComponent);
        layoutComponents(course);
        // The add control starts on the category last used, or else that of the last row
        card.querySelector('.add-group').value = course.lastGroup ?? course.components.at(-1)?.group ?? 'quiz';

        showMode(course);
        card.chart = createChart(card);
        refreshCourse(course);
        setOpen(course, course.open);
        packing.watch(card);
    };

    const renderSemester = (semester) => {
        removeEmptyState();
        const element = document.createElement('div');
        element.id = semester.id;
        element.className = 'semester-box p-4 rounded-lg shadow border cursor-default';
        element.innerHTML = semesterTemplate(semester.id);
        element.querySelector('.semester-name').value = semester.name;
        elements.set(semester.id, element);
        semestersContainer.appendChild(element);

        const container = element.querySelector('.courses-container');
        initCourseDragAndDrop(container);
        semester.courses.forEach(course => renderCourse(course, container));
    };

    // Replace everything on screen with the given semesters
    const showSemesters = (semesters) => {
        // The old cards' charts are released; undoing an import draws new cards
        elements.forEach(element => {
            element.chart?.destroy?.();
        });
        elements.clear();
        removeEmptyState(); // so that its borrowed buttons are not thrown away with the rest
        semestersContainer.innerHTML = '';
        state.semesters = semesters;
        semesters.forEach(renderSemester);
        clearSearchResults();
        showEmptyState();
        updateDragState();
        refreshTotals();
    };

    // ---- Delete with undo ----

    // Remove an item from its list and the page, and offer to put it back where it was
    // kind is 'semester', 'course' or 'component'
    const removeWithUndo = (kind, list, item, label) => {
        const element = elements.get(item.id);
        const parent = element.parentNode;
        const index = list.indexOf(item);
        const next = list[index + 1];
        const card = element.closest('.course-card');
        const courseId = card?.dataset.courseId;

        const afterChange = () => {
            const course = courseId && findCourse(courseId);
            // Component rows are placed by their group, not by where they were
            if (course && kind === 'component') layoutComponents(course);
            if (course) refreshCourse(course);
            showEmptyState();
            updateDragState();
            refreshTotals();
        };

        const semesterBody = kind === 'course' ? semesterElementOf(parent) : null;
        const hadFocus = element.contains(document.activeElement);

        list.splice(index, 1);
        element.remove();
        afterChange();
        // So that keyboard users are not dropped back to the top of the page
        if (hadFocus) {
            let addButton;
            if (kind === 'semester') addButton = byId('add-semester-btn');
            else if (kind === 'course') addButton = semesterBody.querySelector('.add-course-btn');
            else addButton = card.querySelector('.add-component-btn');
            addButton.focus({ preventScroll: true });
        }
        saveAndOfferUndo(`Deleted ${label}`, () => {
            const nextIndex = list.indexOf(next);
            const hasNext = nextIndex !== -1;
            list.splice(hasNext ? nextIndex : list.length, 0, item);
            removeEmptyState();
            if (kind !== 'component') parent.insertBefore(element, hasNext ? elements.get(next.id) : null);
            // Nothing can take focus inside a semester collapsed or a course closed since then
            if (kind === 'component') setOpen(findCourse(courseId), true);
            const owner = findSemester(semesterElementOf(kind === 'component' ? card : element)?.id);
            if (owner) owner.collapsed = false;
            afterChange();
            // The delete button is in a closed panel, so the button that opens it
            element.querySelector(`.${kind === 'component' ? 'component-more' : `${kind}-menu`}-btn`)
                .focus({ preventScroll: true });
            save();
        });
    };

    // ---- Adding a copied course, and jumping to a deadline ----

    // semesterId is null for a new semester
    const addSetupCourse = (data, semesterId) => {
        let semester = findSemester(semesterId);
        const isNew = !semester;
        if (isNew) {
            semester = newSemester({ name: 'New Semester', courses: [] });
            state.semesters.push(semester);
            renderSemester(semester);
        }
        const course = newCourse(data);
        course.open = true;
        semester.courses.push(course);
        semester.collapsed = false;
        clearSearchResults();
        renderCourse(course, elements.get(semester.id).querySelector('.courses-container'));
        updateDragState();
        refreshTotals();
        elements.get(course.id).scrollIntoView?.({ block: 'nearest' });
        saveAndOfferUndo(`Added ${course.name.trim() || 'course'}`, () => {
            const index = semester.courses.indexOf(course);
            if (index === -1) return;
            semester.courses.splice(index, 1);
            elements.get(course.id).chart?.destroy?.();
            elements.get(course.id).remove();
            if (isNew && !semester.courses.length) {
                state.semesters.splice(state.semesters.indexOf(semester), 1);
                elements.get(semester.id).remove();
            }
            showEmptyState();
            updateDragState();
            refreshTotals();
            save();
        });
    };

    // From "Coming up": bring the row into sight and put the cursor in its Score box
    const openComponent = (id) => {
        const course = allCourses().find(item => item.components.some(component => component.id === id));
        const semester = semesterOf(course);
        const hidden = [semester, course].some(item => elements.get(item.id).classList.contains('hidden'));
        if (hidden) clearSearchResults();
        semester.collapsed = false;
        updateDragState();
        setOpen(course, true);
        packing.packAll();
        const row = elements.get(id);
        row.scrollIntoView?.({ block: 'center' });
        row.querySelector('.component-score').focus({ preventScroll: true });
    };

    // ---- Import and export ----

    const exportData = () => {
        if (state.semesters.length === 0 && isDefaultScale(state.scale)) {
            showNotification('No data to export', false);
            return;
        }
        const link = document.createElement('a');
        link.setAttribute('href', 'data:application/json;charset=utf-8,' + encodeURIComponent(exportText(state.semesters, state.scale)));
        link.setAttribute('download', 'semester-data.json');
        link.click();
        backup.exported();
        showNotification('Data exported successfully');
    };

    const importData = (file) => {
        const reader = new window.FileReader();

        reader.onload = () => {
            let imported;
            try {
                imported = parseData(reader.result);
            } catch (error) {
                console.error('Import error:', error);
                const reason = error instanceof NewerVersionError
                    ? 'this file is from a newer version of the tracker'
                    : 'this is not a valid grade tracker file';
                showNotification(`Import failed: ${reason}. Your data was not changed.`, false);
                return;
            }

            const changesScale = JSON.stringify(imported.scale) !== JSON.stringify(state.scale);
            const replaced = changesScale ? 'all semesters and the grading scale' : 'all semesters';
            if (state.semesters.length > 0 && !window.confirm(`Importing replaces ${replaced} currently in the tracker. Continue?`)) {
                return;
            }

            const previous = { semesters: state.semesters, scale: state.scale };
            const show = ({ semesters, scale }) => {
                state.scale = scale; // first, as the cards are drawn with it
                showSemesters(semesters);
            };
            state.scale = imported.scale;
            showSemesters(imported.semesters.map(newSemester));
            let message = 'Data imported successfully';
            if (changesScale) {
                message += isDefaultScale(imported.scale)
                    ? '. The grading scale is now the BRAC University one'
                    : '. The grading scale is now the one in the file';
            }
            saveAndOfferUndo(message, () => {
                show(previous);
                save();
            });
            backup.exported(); // the file that was just read is a copy
        };

        reader.onerror = () => showNotification('Error reading file', false);
        reader.readAsText(file);
    };

    // The one merge, for the real add and for the CGPA promised before it
    const withPicked = (semesters, picked, toSemester) => mergeSemesters(semesters, picked.map(
        ({ replaceIndex, semester }) => ({ replaceIndex, semester: toSemester(semester) })
    ));

    // newSemester is left out: it uses up ids, and the CGPA does not need them
    const cgpaAfterAdding = (picked) => averageCGPA(
        withPicked(state.semesters, picked, semester => semester).flatMap(semester => semester.courses),
        state.scale
    );

    // Read a grade sheet PDF, show what was found, and add what the user picks
    const importSheet = async (file) => {
        if (readingSheet) return;
        readingSheet = true;
        try {
            showNotification('Reading the grade sheet\u2026');
            const parsed = parseGradeSheet(await readPdf(file));
            notification.classList.remove('show');
            openSheetDialog(window, planImport(parsed, state.semesters), (picked) => {
                const previous = state.semesters;
                showSemesters(withPicked(previous, picked, newSemester));
                saveAndOfferUndo('Grade sheet imported', () => {
                    showSemesters(previous);
                    save();
                });
            }, cgpaAfterAdding);
        } catch (error) {
            const known = error instanceof GradeSheetError;
            // The name only: a PDF error could otherwise quote the file's contents
            if (!known) console.error('Grade sheet error:', error?.name);
            const reason = known ? error.message : 'That PDF could not be read.';
            showNotification(`${reason} Your data was not changed.`, false, null, 8000);
        } finally {
            readingSheet = false;
        }
    };

    // Add what was ticked in the PreConnect preview. Untouched courses stay the same objects,
    // so undoing is showing the old list again.
    const addFromPreconnect = (plan, isTicked) => {
        const previous = state.semesters;
        showSemesters(applyPreconnect(previous, plan, isTicked, newCourse, newSemester));
        saveAndOfferUndo('Imported from PreConnect', () => {
            showSemesters(previous);
            save();
        });
    };

    // ---- Grading scale ----

    // Put a scale on the cards in place, so search and collapsing are left as they are
    const showNewScale = (scale) => {
        state.scale = scale;
        allCourses().forEach(course => {
            showScale(course);
            refreshCourse(course);
        });
        refreshTotals();
    };

    const changeScale = (scale) => {
        if (JSON.stringify(scale) === JSON.stringify(state.scale)) return;
        const previous = state.scale;
        showNewScale(scale);
        saveAndOfferUndo('Grading scale saved', () => {
            showNewScale(previous);
            save();
        });
    };

    // ---- Search ----

    // Only worth the room with something to search through, or while a search is on
    const showSearchBox = () => {
        searchContainer.classList.toggle('has-text', searchInput.value !== '');
        searchContainer.classList.toggle('hidden', state.semesters.length < 2 && !searchInput.value && !currentSearchTerm);
    };

    const clearSearchResults = () => {
        searchInput.value = '';
        currentSearchTerm = '';
        searchContainer.classList.remove('has-text');
        semestersContainer.querySelectorAll('[id^="semester-"], .course-card').forEach(element => element.classList.remove('hidden'));
        showSearchSummary(false);
    };

    // The status region itself is never hidden, or screen readers would miss what appears in it
    const showSearchSummary = (shown) => {
        searchResultsInfo.classList.toggle('empty', !shown);
        byId('results-summary').classList.toggle('hidden', !shown);
        byId('clear-search').classList.toggle('hidden', !shown);
    };

    const performSearch = () => {
        const term = searchInput.value.trim().toLowerCase();
        currentSearchTerm = term;
        if (!term) {
            clearSearchResults();
            return;
        }

        let count = 0;
        state.semesters.forEach(semester => {
            const semesterMatch = currentFilter !== 'course' && semester.name.toLowerCase().includes(term);
            // A matching semester shows all of its courses; otherwise only matching courses show
            let hasCourseMatch = false;
            semester.courses.forEach(course => {
                const courseMatch = currentFilter !== 'semester' && course.name.toLowerCase().includes(term);
                elements.get(course.id).classList.toggle('hidden', !courseMatch && !semesterMatch);
                if (courseMatch) {
                    count++;
                    hasCourseMatch = true;
                }
            });
            if (semesterMatch) count++;
            elements.get(semester.id).classList.toggle('hidden', !semesterMatch && !hasCourseMatch);
            if (hasCourseMatch) semester.collapsed = false;
        });

        showSearchSummary(true);
        byId('results-count').textContent = count;
        byId('search-term').textContent = term;
        // Moving items past hidden ones would be confusing
        isLocked = true;
        updateDragState();
    };

    // ---- Drag and drop ----

    const clearDropMarks = () => {
        document.querySelectorAll('.drag-over-top, .drag-over-bottom')
            .forEach(element => element.classList.remove('drag-over-top', 'drag-over-bottom'));
    };

    // The card to insert before, in reading order; undefined means at the end. Where cards
    // sit side by side, the left or right half of a card decides; in one column, top or bottom.
    const getDragAfterElement = (container, x, y) => {
        if (container.classList.contains('packed')) return packedDragTarget(container, x, y);
        const { width } = container.getBoundingClientRect();
        return [...container.querySelectorAll('.course-card')].find(card => {
            const box = card.getBoundingClientRect();
            if (y < box.top) return true;
            if (y > box.bottom) return false;
            return box.width < width / 1.5 ? x < box.left + box.width / 2 : y < box.top + box.height / 2;
        });
    };

    // Packed columns have no rows: the nearest card in the column under the pointer decides,
    // by its top or bottom half. Below a column's last card is the end of the list.
    const packedDragTarget = (container, x, y) => {
        const bounds = container.getBoundingClientRect();
        const right = x > bounds.left + bounds.width / 2;
        const cards = [...container.querySelectorAll('.course-card')];
        const column = cards.map(card => ({ card, box: card.getBoundingClientRect() }))
            .filter(({ box }) => box.height > 0 && (box.left + box.width / 2 > bounds.left + bounds.width / 2) === right);
        if (!column.length) return undefined;
        const distance = ({ box }) => Math.max(box.top - y, y - box.bottom, 0);
        const nearest = column.reduce((a, b) => distance(b) < distance(a) ? b : a);
        if (nearest === column.at(-1) && y > nearest.box.bottom) return undefined;
        if (y < nearest.box.top + nearest.box.height / 2) return nearest.card;
        return cards[cards.indexOf(nearest.card) + 1];
    };

    const clearCourseDrop = () => {
        semestersContainer.querySelectorAll('.course-drag-over').forEach(element => element.classList.remove('course-drag-over'));
        semestersContainer.querySelectorAll('.drop-slot').forEach(element => element.remove());
    };

    // Shows where the card will go. In packed columns that need not be where "before" is now,
    // so an outline is drawn at the place itself.
    const markCourseDrop = (container, before, dragged) => {
        if (!container.classList.contains('packed')) {
            clearCourseDrop();
            (before ?? container).classList.add('course-drag-over');
            return;
        }
        let slot = semestersContainer.querySelector('.drop-slot');
        if (slot?.parentNode !== container) {
            clearCourseDrop();
            slot = document.createElement('div');
            slot.className = 'drop-slot course-drag-over';
            slot.setAttribute('aria-hidden', 'true');
            container.appendChild(slot);
        }
        const { left, top, width, height } = packing.landing(container, dragged, before);
        Object.assign(slot.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    };

    const moveCourse = (card, container, beforeCard) => {
        if (card === beforeCard) return;
        const course = findCourse(card.dataset.courseId);
        const source = semesterOf(course).courses;
        const target = findSemester(semesterElementOf(container).id).courses;
        source.splice(source.indexOf(course), 1);
        const index = beforeCard ? target.findIndex(other => other.id === beforeCard.dataset.courseId) : target.length;
        target.splice(index, 0, course);
        container.insertBefore(card, beforeCard ?? null);
        updateDragState();
        refreshTotals();
        save();
    };

    const moveSemester = (element, beforeElement) => {
        if (element === beforeElement) return;
        const semester = findSemester(element.id);
        state.semesters.splice(state.semesters.indexOf(semester), 1);
        const index = beforeElement ? state.semesters.findIndex(other => other.id === beforeElement.id) : state.semesters.length;
        state.semesters.splice(index, 0, semester);
        semestersContainer.insertBefore(element, beforeElement);
        updateDragState();
        refreshTotals();
        save();
    };

    // ---- Moving with the buttons ----

    // A disabled button is never clicked, so there is always somewhere to go
    const moveCourseByButton = (course, step) => {
        let semester = semesterOf(course);
        let index = semester.courses.indexOf(course) + step;
        if (index < 0 || index >= semester.courses.length) {
            // Past either end: into the neighbouring semester, at the near side of it
            semester = state.semesters[state.semesters.indexOf(semester) + step];
            semester.collapsed = false;
            index = step < 0 ? semester.courses.length : 0;
        } else if (step > 0) {
            index++; // insert before the course after the neighbour
        }
        const before = semester.courses[index];
        moveCourse(
            elements.get(course.id),
            elements.get(semester.id).querySelector('.courses-container'),
            before ? elements.get(before.id) : null
        );
    };

    // Where an item (a course card or a semester element) now is
    const positionOf = (element) => {
        if (!element.matches('.course-card')) {
            const semester = findSemester(element.id);
            return { item: semester, list: state.semesters, fallback: 'semester', place: '' };
        }
        const course = findCourse(element.dataset.courseId);
        const semester = semesterOf(course);
        return { item: course, list: semester.courses, fallback: 'course', place: ` in ${semester.name.trim() || 'an unnamed semester'}` };
    };

    const announceMove = (element) => {
        const { item, list, fallback, place } = positionOf(element);
        byId('announcer').textContent = `Moved ${item.name.trim() || fallback} `
            + `to position ${list.indexOf(item) + 1} of ${list.length}${place}`;
    };

    const moveByButton = (button) => {
        const step = button.classList.contains('move-up-btn') ? -1 : 1;
        const card = button.closest('.course-card');
        const item = card ?? semesterElementOf(button);
        if (card) {
            moveCourseByButton(findCourse(card.dataset.courseId), step);
        } else {
            moveSemester(item, step < 0 ? item.previousElementSibling : item.nextElementSibling.nextElementSibling);
        }

        announceMove(item);
        item.scrollIntoView?.({ block: 'nearest' });
        // Moving an element drops the focus. At an end, the button pressed is now disabled.
        const opposite = step < 0 ? '.move-down-btn' : '.move-up-btn';
        (button.disabled ? item.querySelector(opposite) : button).focus();
    };

    // Course drag and drop within and between semesters
    const initCourseDragAndDrop = (container) => {
        container.addEventListener('dragstart', (e) => {
            if (isLocked) {
                e.preventDefault();
                return;
            }
            const card = e.target.closest('.course-card');
            draggedCourse = card;
            if (card) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', card.dataset.courseId);
                window.setTimeout(() => {
                    if (draggedCourse === card) card.style.opacity = 0.5;
                }, 0);
            }
        });

        container.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (isLocked || !draggedCourse) return;
            const afterElement = getDragAfterElement(container, e.clientX, e.clientY);
            if (afterElement || container.classList.contains('packed')) markCourseDrop(container, afterElement, draggedCourse);
            else clearCourseDrop();
        });

        // Not on the way from one card to the next, which would make the mark flicker
        container.addEventListener('dragleave', (e) => {
            if (draggedCourse && !container.contains(e.relatedTarget)) clearCourseDrop();
        });

        container.addEventListener('drop', (e) => {
            e.preventDefault();
            if (isLocked || !draggedCourse) return;
            const afterElement = getDragAfterElement(container, e.clientX, e.clientY);
            clearCourseDrop();
            const card = draggedCourse;
            card.style.opacity = '';
            draggedCourse = null;
            moveCourse(card, container, afterElement);
        });

        container.addEventListener('dragend', () => {
            if (draggedCourse) {
                draggedCourse.style.opacity = '';
                draggedCourse = null;
            }
            clearCourseDrop();
        });
    };

    // Which semester the pointer is over, and whether it is past that semester's middle
    const semesterDropTarget = (over, y, dragged) => {
        const target = over && semesterElementOf(over);
        if (!target || !dragged || target === dragged) return null;
        const rect = target.getBoundingClientRect();
        return { target, isAfter: y > rect.top + rect.height / 2 };
    };

    const markSemesterDrop = (drop) => drop.target.classList.add(drop.isAfter ? 'drag-over-bottom' : 'drag-over-top');
    const dropSemester = (element, drop) =>
        moveSemester(element, drop.isAfter ? drop.target.nextElementSibling : drop.target);

    semestersContainer.addEventListener('dragstart', (e) => {
        if (isLocked) {
            e.preventDefault();
            return;
        }
        // Dragging a course must not also drag the semester it sits in
        if (e.target.closest('.course-card')) return;
        const element = semesterElementOf(e.target);
        draggedSemester = element;
        if (element) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', element.id);
            window.setTimeout(() => {
                if (draggedSemester === element) element.style.opacity = 0.5;
            }, 0);
        }
    });

    semestersContainer.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (isLocked) return;
        const drop = semesterDropTarget(e.target, e.clientY, draggedSemester);
        if (drop) {
            clearDropMarks();
            markSemesterDrop(drop);
        }
    });

    semestersContainer.addEventListener('dragleave', clearDropMarks);

    semestersContainer.addEventListener('drop', (e) => {
        e.preventDefault();
        if (isLocked) return;
        const drop = semesterDropTarget(e.target, e.clientY, draggedSemester);
        if (drop) dropSemester(draggedSemester, drop);
        clearDropMarks();
    });

    semestersContainer.addEventListener('dragend', () => {
        if (draggedSemester) {
            draggedSemester.style.opacity = '';
            draggedSemester = null;
        }
        clearDropMarks();
    });

    // ---- Dragging by touch ----
    // HTML5 drag events do not reliably fire for fingers, so the grips use pointer events.

    const DRAG_SLOP = 8; // movement below this is a tap
    const SCROLL_EDGE = 80; // px from the top or bottom where the page starts to scroll
    const SCROLL_SPEED = 18; // px per frame at the very edge

    const clearTouchMarks = () => {
        clearDropMarks();
        clearCourseDrop();
    };

    // Mark what is under the finger and remember what letting go there would do
    const aimTouchDrag = () => {
        const { item, x, y, isCourse } = touchDrag;
        // Not e.target: a captured pointer's events all go to the grip
        const over = document.elementFromPoint(x, y);
        clearTouchMarks();
        touchDrag.drop = null;

        if (!isCourse) {
            const drop = semesterDropTarget(over, y, item);
            if (drop) markSemesterDrop(drop);
            touchDrag.drop = drop;
            return;
        }

        const element = over && semestersContainer.contains(over) && semesterElementOf(over);
        if (!element) return;
        if (findSemester(element.id).collapsed) {
            element.classList.add('course-drag-over');
            touchDrag.drop = { element, before: null };
            return;
        }
        const container = over.closest('.courses-container');
        if (!container) return;
        const before = getDragAfterElement(container, x, y) ?? null;
        markCourseDrop(container, before, item);
        touchDrag.drop = { element, before };
    };

    // Runs every frame, so that the page keeps scrolling under a finger that is holding still
    const autoScroll = () => {
        const { y } = touchDrag;
        const up = SCROLL_EDGE - y;
        const down = y - (window.innerHeight - SCROLL_EDGE);
        const depth = up > 0 ? -up : Math.max(down, 0);
        if (depth) {
            window.scrollBy(0, Math.sign(depth) * Math.ceil(Math.min(Math.abs(depth) / SCROLL_EDGE, 1) * SCROLL_SPEED));
            aimTouchDrag();
        }
        touchDrag.frame = window.requestAnimationFrame(autoScroll);
    };

    const startTouchDrag = () => {
        const { item, handle, y, isCourse } = touchDrag;
        touchDrag.started = true;
        item.style.opacity = 0.5;
        if (!isCourse) {
            // Semesters are taller than a phone, so only their headers are shown meanwhile
            state.semesters.forEach(semester => showCollapsed(semester, true));
            // Room to scroll, so the grip can stay under the finger on a much shorter page
            document.body.style.paddingBottom = '100vh';
            const box = handle.getBoundingClientRect();
            window.scrollBy(0, box.top + box.height / 2 - y);
        }
        touchDrag.frame = window.requestAnimationFrame(autoScroll);
    };

    // Puts the page back as it was, without moving anything. Returns the drag that ended.
    const endTouchDrag = () => {
        const drag = touchDrag;
        if (!drag) return null;
        touchDrag = null;
        drag.listeners.abort();
        if (!drag.started) return drag;

        window.cancelAnimationFrame(drag.frame);
        drag.item.style.opacity = '';
        clearTouchMarks();
        if (!drag.isCourse) {
            document.body.style.paddingBottom = '';
            state.semesters.forEach(semester => showCollapsed(semester, semester.collapsed));
        }
        return drag;
    };

    const cancelTouchDrag = () => {
        const drag = endTouchDrag();
        if (drag?.started && !drag.isCourse) drag.item.scrollIntoView?.({ block: 'start' });
    };

    const dropTouchDrag = () => {
        const { item, drop, started, isCourse } = endTouchDrag();
        if (!started) return;

        const where = () => {
            const { item: moved, list, place } = positionOf(item);
            return `${list.indexOf(moved)}${place}`;
        };
        const from = where();
        if (drop && isCourse) {
            const semester = findSemester(drop.element.id);
            const container = drop.element.querySelector('.courses-container');
            semester.collapsed = false;
            moveCourse(item, container, drop.before);
        } else if (drop) {
            dropSemester(item, drop);
        }
        if (where() !== from) announceMove(item);
        item.scrollIntoView?.({ block: isCourse ? 'nearest' : 'start' });
    };

    semestersContainer.addEventListener('pointerdown', (e) => {
        lastPointerType = e.pointerType;
        const handle = e.target.closest('.drag-handle');
        if (!handle || isLocked || touchDrag || !e.isPrimary || e.pointerType === 'mouse') return;
        e.preventDefault();

        const card = handle.closest('.course-card');
        const listeners = new window.AbortController();
        touchDrag = {
            handle, listeners, item: card ?? semesterElementOf(handle), isCourse: Boolean(card),
            id: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY
        };
        handle.setPointerCapture?.(e.pointerId);

        const follow = (type, action) => handle.addEventListener(type, (event) => {
            if (event.pointerId !== touchDrag.id) return;
            touchDrag.x = event.clientX;
            touchDrag.y = event.clientY;
            action();
        }, { signal: listeners.signal });

        follow('pointermove', () => {
            if (!touchDrag.started) {
                if (Math.hypot(touchDrag.x - touchDrag.startX, touchDrag.y - touchDrag.startY) < DRAG_SLOP) return;
                startTouchDrag();
            }
            aimTouchDrag();
        });
        follow('pointerup', () => {
            if (touchDrag.started) aimTouchDrag();
            dropTouchDrag();
        });
        ['pointercancel', 'lostpointercapture'].forEach(type => handle.addEventListener(type, (event) => {
            if (event.pointerId === touchDrag.id) cancelTouchDrag();
        }, { signal: listeners.signal }));
    });

    // A long press must not also start the browser's own drag or menu: either would end the
    // pointer, or leave a half-started drag behind
    semestersContainer.addEventListener('dragstart', (e) => {
        if (touchDrag || lastPointerType === 'touch' || lastPointerType === 'pen') {
            e.preventDefault();
            e.stopPropagation();
        }
    }, { capture: true });
    document.addEventListener('contextmenu', (e) => {
        if (touchDrag) e.preventDefault();
    });

    // ---- Categories ----

    // A best-of that goes away must not take its weight with it. If a row has none of its
    // own, the category's weight is shared equally, the last row taking the remainder.
    // Returns whether it did.
    const shareWeight = (rows, { weight }) => {
        const total = toNumber(weight);
        if (Number.isNaN(total) || !rows.length || rows.every(row => !Number.isNaN(toNumber(row.weight)))) return false;
        const share = Math.floor((total / rows.length) * 100 + 1e-7) / 100;
        rows.forEach(row => { row.weight = String(share); });
        rows.at(-1).weight = String(Number((total - share * (rows.length - 1)).toFixed(10)));
        return true;
    };

    // New weights in the boxes on screen
    const showWeights = (rows) => rows.forEach(row => {
        elements.get(row.id).querySelector('.component-weight').value = row.weight;
    });

    const afterGroupChange = (course) => {
        layoutComponents(course);
        refreshCourse(course);
        refreshTotals();
        save();
    };

    const removeBestOf = (course, key) => {
        const best = course.bestOf[key];
        if (!best) return;
        const rows = course.components.filter(component => component.group === key);
        const own = rows.map(row => row.weight);
        delete course.bestOf[key];
        const shared = shareWeight(rows, best);
        showWeights(rows);
        afterGroupChange(course);
        if (!shared) return;
        saveAndOfferUndo(`Best ${best.count} no longer applies, so its ${short(toNumber(best.weight))}% is now shared between the ${headingOf(key)}`, () => {
            rows.forEach((row, index) => { row.weight = own[index]; });
            course.bestOf[key] = best;
            showWeights(rows.filter(row => course.components.includes(row)));
            afterGroupChange(course);
        });
    };

    // value is the "Count" choice: 'all' or a number of marks
    const setBestOf = (course, key, value) => {
        if (value === 'all') {
            removeBestOf(course, key);
            return;
        }
        // Starts as the rows' weights added up, so that Total Weight does not jump
        const weights = course.components.filter(component => component.group === key)
            .map(component => toNumber(component.weight)).filter(weight => !Number.isNaN(weight));
        const sum = weights.reduce((total, weight) => total + weight, 0);
        const kept = course.bestOf[key]?.weight ?? (weights.length ? String(Number(sum.toFixed(10))) : '');
        course.bestOf[key] = { count: Number(value), weight: kept };
        afterGroupChange(course);
    };

    const moveToGroup = (course, select) => {
        const id = select.closest('.component-row').dataset.componentId;
        const component = course.components.find(item => item.id === id);
        component.group = select.value;
        afterGroupChange(course);
        select.focus();
        byId('announcer').textContent = `Moved ${component.name.trim() || 'component'} to ${headingOf(component.group)}`;
    };

    const headingOf = (key) => GROUPS.find(group => group[0] === key)[1];

    // From a category's heading: all of it moves, merging with what is there
    const changeCategory = (course, from, to) => {
        const list = course.components;
        const order = list.slice();
        const bestOf = { ...course.bestOf };
        const moved = list.filter(component => component.group === from);
        const there = list.filter(component => component.group === to);
        // The destination's best-of wins. An empty destination takes the source's along.
        const dropped = course.bestOf[from] && (there.length || course.bestOf[to]) ? course.bestOf[from] : null;
        if (course.bestOf[from] && !dropped) course.bestOf[to] = course.bestOf[from];
        delete course.bestOf[from];
        const own = moved.map(component => component.weight);
        const shared = dropped ? shareWeight(moved, dropped) : false;
        showWeights(moved);
        moved.forEach(component => { component.group = to; });
        // After the rows already there, not mixed in among them
        if (there.length) {
            const rest = list.filter(component => !moved.includes(component));
            rest.splice(rest.indexOf(there.at(-1)) + 1, 0, ...moved);
            list.splice(0, list.length, ...rest);
        }

        const show = (key) => {
            afterGroupChange(course);
            const card = elements.get(course.id);
            card.querySelector(`[data-group="${key}"] .group-category`)?.focus({ preventScroll: true });
        };
        show(to);
        let note = '';
        if (dropped) {
            const into = course.bestOf[to];
            note = `. Best ${dropped.count} no longer applies`;
            if (into) note += `: they now count under the Best ${into.count} of ${headingOf(to)}`;
            else if (shared) note += `, so its ${short(toNumber(dropped.weight))}% is now shared between them`;
            else if (moved.length) note += ', so their own weights count again';
            note += '.';
        }
        saveAndOfferUndo(`Moved ${headingOf(from)} to ${headingOf(to)}${note}`, () => {
            moved.forEach((component, index) => {
                component.group = from;
                component.weight = own[index];
            });
            showWeights(moved.filter(component => list.includes(component)));
            // Rows added or deleted since then stay as they are
            const kept = order.filter(component => list.includes(component));
            list.splice(0, list.length, ...kept, ...list.filter(component => !order.includes(component)));
            const restored = Object.keys({ ...bestOf, ...course.bestOf })
                .map(key => [key, (key === from || key === to ? bestOf : course.bestOf)[key]]);
            course.bestOf = Object.fromEntries(restored.filter(([, entry]) => entry));
            setOpen(course, true);
            semesterOf(course).collapsed = false;
            updateDragState();
            show(from);
        });
    };

    // Arrow and letter keys would change a closed list at once, moving the items on every
    // press, so they open the list instead
    semestersContainer.addEventListener('keydown', (e) => {
        const select = e.target;
        if (!select.classList.contains('group-category') || !select.showPicker || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key.length > 1 && !/^(Arrow|Home|End|Page)/.test(e.key)) return;
        e.preventDefault();
        try {
            select.showPicker();
        } catch {
            // Already open, or not allowed: the key simply does nothing
        }
    });

    // ---- Editing ----

    semestersContainer.addEventListener('input', (e) => {
        const input = e.target;
        const semester = findSemester(semesterElementOf(input)?.id);
        if (!semester) return;

        if (input.classList.contains('semester-name')) {
            semester.name = input.value;
            nameSemesterButtons(semester);
        } else {
            const card = input.closest('.course-card');
            const course = card && semester.courses.find(item => item.id === card.dataset.courseId);
            if (!course) return;

            const courseField = Object.keys(COURSE_FIELDS).find(name => input.classList.contains(name));
            const componentField = Object.keys(COMPONENT_FIELDS).find(name => input.classList.contains(name));
            if (courseField) {
                course[COURSE_FIELDS[courseField]] = input.value;
            } else if (input.classList.contains('group-weight')) {
                course.bestOf[input.closest('.component-group').dataset.group].weight = input.value;
            } else if (componentField) {
                const id = input.closest('.component-row').dataset.componentId;
                course.components.find(item => item.id === id)[COMPONENT_FIELDS[componentField]] = input.value;
            } else {
                return; // the target grade and the rest are handled on "change"
            }
            refreshCourse(course);
        }
        refreshTotals();
        save();
    });

    semestersContainer.addEventListener('change', (e) => {
        if (e.target.classList.contains('target-grade')) {
            const course = findCourse(e.target.closest('.course-card').dataset.courseId);
            course.target = e.target.value === targetIn(state.scale, DEFAULT_TARGET) ? '' : e.target.value;
            refreshTarget(course);
            save();
            return;
        }
        if (e.target.classList.contains('group-count')) {
            const course = findCourse(e.target.closest('.course-card').dataset.courseId);
            setBestOf(course, e.target.closest('.component-group').dataset.group, e.target.value);
            return;
        }
        if (e.target.classList.contains('group-category')) {
            const course = findCourse(e.target.closest('.course-card').dataset.courseId);
            changeCategory(course, e.target.closest('.component-group').dataset.group, e.target.value);
            return;
        }
        if (e.target.classList.contains('component-group-select')) {
            moveToGroup(findCourse(e.target.closest('.course-card').dataset.courseId), e.target);
            return;
        }
        if (e.target.classList.contains('count-input')) {
            findCourse(e.target.closest('.course-card').dataset.courseId).retaken = !e.target.checked;
            refreshTotals();
            save();
            return;
        }
    });

    semestersContainer.addEventListener('click', (e) => {
        // While rearranging, the closed line lets the card take the pointer so that it can be
        // dragged (see styles.css), and the click lands on the card's own line
        const button = e.target.closest('button')
            ?? e.target.closest('.rearranging .course-line')?.querySelector('.course-toggle');
        const semesterElement = button && semesterElementOf(button);
        if (!semesterElement) return; // the empty state's buttons have their own handlers
        const semester = findSemester(semesterElement.id);
        const card = button.closest('.course-card');
        const course = card && semester.courses.find(item => item.id === card.dataset.courseId);

        if (button.classList.contains('move-btn')) {
            moveByButton(button);
        } else if (button.classList.contains('course-toggle')) {
            const { top } = card.getBoundingClientRect();
            setOpen(course, !course.open);
            packing.packAll();
            // Opening must not take the card from under the pointer
            const moved = card.getBoundingClientRect().top - top;
            if (course.open && moved) window.scrollBy(0, moved);
        } else if (button.classList.contains('mode-btn') || button.classList.contains('know-grade-btn')) {
            course.mode = course.mode === 'quick' ? 'detailed' : 'quick';
            showMode(course);
            refreshCourse(course);
            refreshTotals();
            save();
            if (button.classList.contains('know-grade-btn')) card.querySelector('.manual-cgpa-input').focus();
        } else if (button.classList.contains('collapse-btn')) {
            setCollapsed(semester, !semester.collapsed);
            updateDragState();
        } else if (button.classList.contains('delete-semester-btn')) {
            removeWithUndo('semester', state.semesters, semester, semester.name || 'semester');
        } else if (button.classList.contains('add-course-btn')) {
            const added = newCourse({ name: 'New Course', credits: '3', components: [], manualCGPA: '', bonusMarks: '0', mode: 'detailed' });
            added.open = true;
            semester.courses.push(added);
            renderCourse(added, elements.get(semester.id).querySelector('.courses-container'));
            updateDragState();
            refreshTotals();
            save();
            const name = elements.get(added.id).querySelector('.course-name');
            name.focus();
            name.select();
        } else if (button.classList.contains('copy-setup-btn')) {
            openCopyDialog(window, { course, semesters: state.semesters, semesterId: semester.id, onAdd: addSetupCourse });
        } else if (button.classList.contains('delete-course-btn')) {
            removeWithUndo('course', semester.courses, course, course.name || 'course');
        } else if (button.classList.contains('add-component-btn')) {
            addComponent(course, card.querySelector('.add-group').value);
            refreshCourse(course);
            refreshTotals();
            save();
        } else if (button.classList.contains('delete-component-btn')) {
            const id = button.closest('.component-row').dataset.componentId;
            const component = course.components.find(item => item.id === id);
            removeWithUndo('component', course.components, component, component.name || 'component');
        }
    });

    // ---- Page controls ----

    byId('add-semester-btn').addEventListener('click', () => {
        const added = newSemester({ name: 'New Semester', courses: [] });
        state.semesters.push(added);
        renderSemester(added);
        updateDragState();
        refreshTotals();
        save();
    });

    byId('sort-btn').addEventListener('click', () => {
        state.semesters.sort(compareSemesters);
        state.semesters.forEach(semester => semestersContainer.appendChild(elements.get(semester.id)));
        updateDragState();
        refreshTotals();
        save();
    });

    const toggleRearranging = () => {
        isLocked = !isLocked;
        if (!isLocked && currentSearchTerm) clearSearchResults();
        updateDragState();
    };
    toggleLockBtn.addEventListener('click', toggleRearranging);
    byId('rearrange-done').addEventListener('click', () => {
        toggleRearranging();
        byId('main-menu-btn').focus({ preventScroll: true });
    });

    collapseAllBtn.addEventListener('click', () => {
        const collapse = !state.semesters.every(semester => semester.collapsed);
        state.semesters.forEach(semester => { semester.collapsed = collapse; });
        updateDragState();
    });

    byId('scale-btn').addEventListener('click', () => {
        const quickPoints = allCourses().filter(course => course.mode === 'quick').map(course => toNumber(course.manualCGPA));
        openScaleDialog(window, state.scale, quickPoints, changeScale);
    });
    byId('report-btn').addEventListener('click', () => openReportDialog(window));
    initPrint({ window, button: byId('print-btn'), read: () => state, now, notify: showNotification });

    byId('export-btn').addEventListener('click', exportData);
    byId('import-btn').addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            importData(e.target.files[0]);
            e.target.value = ''; // so the same file can be chosen again
        }
    });

    byId('import-sheet-btn').addEventListener('click', () => sheetFile.click());
    sheetFile.addEventListener('change', (e) => {
        const [file] = e.target.files;
        if (!file) return;
        importSheet(file);
        e.target.value = ''; // so the same file can be chosen again
    });

    byId('import-preconnect-btn').addEventListener('click', () => openPreconnectDialog(window, {
        current: () => state, onAdd: addFromPreconnect, opener: byId('import-menu-btn'), readQr
    }));

    initConnectSync({ window, button: byId('connect-sync-btn'), opener: byId('import-menu-btn'), importFile: importSheet, chooseSheet: () => sheetFile.click(), notify: showNotification });

    byId('search-btn').addEventListener('click', performSearch);
    searchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') performSearch();
    });
    searchInput.addEventListener('input', showSearchBox);
    byId('clear-search').addEventListener('click', () => {
        clearSearchResults();
        showSearchBox();
    });
    filterOptions.forEach(option => {
        // Keeps the focus in the search box, which is what keeps the filters on screen
        option.addEventListener('mousedown', (e) => e.preventDefault());
        option.addEventListener('click', () => {
            filterOptions.forEach(other => {
                other.classList.toggle('active', other === option);
                other.setAttribute('aria-pressed', String(other === option));
            });
            currentFilter = option.getAttribute('data-filter');
            if (currentSearchTerm) performSearch();
        });
    });

    // ---- Start ----

    const loaded = store.load();
    state.scale = loaded.scale;
    const semesters = loaded.semesters.map(newSemester);
    loadCollapsed(semesters);
    showSemesters(semesters);
    initTheme({ window, storage, onChange: retheme });
    backup.check();
    if (loaded.error) showNotification(loaded.error, false, null, 10000);
    initSharedLinks({ window, semesters: () => state.semesters, onAdd: addSetupCourse, notify: showNotification });
};

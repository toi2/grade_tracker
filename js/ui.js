// Rendering and events. The `state` object is the only source of truth: events change it,
// and the page and saved data are produced from it. Nothing is read back out of the page
// except the value of the control the user just changed.

import {
    averageCGPA, compareSemesters, courseResult, formatCGPA, formatPoints, GRADE_SCALE, isDefaultScale, maxPoints,
    retakeHints, targetNeed, toNumber, weightSummary
} from './grades.js';
import { createStore, exportText, parseData, NewerVersionError } from './store.js';
import { GradeSheetError, mergeSemesters, parseGradeSheet, planImport } from './gradesheet.js';
import { readPdfItems } from './pdf-read.js';
import { openSheetDialog } from './sheet-dialog.js';
import { openScaleDialog } from './scale-dialog.js';
import { initConnectSync } from './connect-sync.js';
import { initInsights } from './insights.js';

const CHART_COLORS = [
    'rgba(79, 70, 229, 0.7)', 'rgba(96, 165, 250, 0.7)', 'rgba(52, 211, 153, 0.7)',
    'rgba(251, 191, 36, 0.7)', 'rgba(248, 113, 113, 0.7)', 'rgba(167, 139, 250, 0.7)'
];

const DEFAULT_TARGET = 'A-';

// The target if the scale has that letter; otherwise A-, or else the third row
const targetIn = (scale, target) => {
    const letters = scale.map(row => row[1]);
    return [target, DEFAULT_TARGET].find(letter => letters.includes(letter)) ?? letters[Math.min(2, letters.length - 1)];
};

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
    if (answer.status === 'final') {
        const result = `All marks are in: your ${answer.percent.toFixed(2)}%`;
        return `${result} is ${answer.met ? '' : 'not '}enough for ${grade}.`;
    }

    let rest = `the remaining ${short(answer.remaining)}%`;
    if (answer.missing) {
        rest += short(answer.missing) === short(answer.remaining)
            ? " (which you haven't added yet)"
            : ` (including ${short(answer.missing)}% you haven't added yet)`;
    }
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
    <i class="fas fa-book-open text-3xl text-gray-700 mb-3" aria-hidden="true"></i>
    <h3 class="text-lg font-semibold text-gray-400">No semesters yet</h3>
    <p class="text-gray-400 text-sm mt-1">Add your first semester to get started</p>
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
            <input type="text" aria-label="Semester name" class="semester-name text-xl font-bold text-gray-200 bg-transparent w-full focus:outline-none focus:ring-0 border-b-2 border-transparent focus:border-indigo-500 transition-all" placeholder="Semester Name">
            <p class="course-count text-xs text-gray-400 hidden"></p>
        </div>
        <div class="text-right shrink-0">
            <p class="text-xs text-gray-400">Semester CGPA</p>
            <p class="text-2xl font-bold semester-cgpa">0.00</p>
        </div>
        <div class="semester-move">${MOVE_CONTROLS}</div>
    </div>
    <div id="body-${semesterId}" class="semester-body">
        <div id="courses-${semesterId}" class="courses-container grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4 mb-3">
        </div>
        <div class="flex justify-end mt-3 space-x-2">
            <button class="add-course-btn btn-secondary text-xs font-medium py-1.5 px-3 rounded-md">Add Course</button>
            <button class="delete-semester-btn btn-danger text-xs font-medium py-1.5 px-3 rounded-md">Delete</button>
        </div>
    </div>
`;

const courseTemplate = (id) => `
    <div class="flex justify-between items-start mb-2">
        <div class="w-full min-w-0">
            <input type="text" aria-label="Course name" class="course-name text-lg font-bold text-gray-200 bg-transparent w-full focus:outline-none focus:ring-0 border-b-2 border-transparent focus:border-indigo-500 transition-all" placeholder="Course Name">
            <div class="flex space-x-2 mt-1 items-center text-gray-400">
                <label class="text-xs font-medium" for="credits-${id}">Credits:</label>
                <input id="credits-${id}" type="number" min="0" step="0.5" inputmode="decimal" class="course-credits input-field w-12 text-xs rounded p-1 text-center">
            </div>
            <div class="bonus-marks-container">
                <label class="bonus-marks-label" for="bonus-${id}">Bonus Marks:</label>
                <input id="bonus-${id}" type="number" min="0" step="0.5" inputmode="decimal" class="bonus-marks-input input-field w-12 text-xs rounded p-1 text-center">
            </div>
        </div>
        <button class="delete-course-btn btn-danger text-xs py-1 px-2 rounded-md ml-2">Delete</button>
    </div>
    <div class="course-move">${MOVE_CONTROLS}</div>

    <div class="retake-row">
        <label class="retake-label">
            <input type="checkbox" class="retaken-input" aria-describedby="retake-note-${id}">
            Retaken later (don't count)
        </label>
        <p id="retake-note-${id}" class="retake-note"></p>
    </div>

    <div class="mode-toggle">
        <span class="mode-label">Detailed</span>
        <label class="switch">
            <input type="checkbox" class="mode-toggle-input" aria-label="Quick Add">
            <span class="slider"></span>
        </label>
        <span class="mode-label">Quick Add</span>
    </div>

    <div class="detailed-mode">
        <div class="flex-grow space-y-2">
            <div class="component-list space-y-1.5">
            </div>
            <button class="add-component-btn btn-secondary text-xs font-medium py-1 px-2 rounded-md w-full">Add Component</button>
        </div>

        <div class="mt-3 border-t border-gray-700 pt-2 grid grid-cols-1 md:grid-cols-2 gap-2 items-center">
            <div class="text-left">
                <p class="text-sm font-medium text-gray-300">Course Grade</p>
                <div class="flex items-baseline space-x-1">
                    <span class="text-lg font-bold grade-display">0.00%</span>
                    <span class="text-md font-bold grade-display-letter">N/A</span>
                    <span class="text-sm font-semibold cgpa-display">(<span class="grade-display-cgpa">0.0</span>)</span>
                </div>
                <p class="text-xs font-medium weight-total mt-1">Total Weight: <span class="font-bold">0%</span></p>
            </div>
            <div class="chart-container">
                <canvas id="chart-${id}" role="img" aria-label="Doughnut chart of this course's weights by category"></canvas>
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
                <span class="quick-max text-xs text-gray-400"></span>
            </div>
            <p class="text-xs text-gray-400 mt-1.5">Use this for previous semesters where you already know your course CGPA</p>
        </div>
    </div>
`;

const COMPONENT_TEMPLATE = `
    <div class="col-span-5">
        <input type="text" placeholder="Name" aria-label="Name" class="component-name input-field w-full text-xs rounded p-1 bg-[#141414]">
    </div>
    <div class="col-span-2">
        <input type="number" inputmode="decimal" placeholder="Score" aria-label="Score" min="0" class="component-score input-field w-full text-xs rounded p-1 text-center bg-[#141414]">
    </div>
    <div class="col-span-2">
        <input type="number" inputmode="decimal" placeholder="Out Of" aria-label="Out of" min="0" class="component-outof input-field w-full text-xs rounded p-1 text-center bg-[#141414]">
    </div>
    <div class="col-span-2">
        <input type="number" inputmode="decimal" placeholder="Wt. %" aria-label="Weight %" min="0" max="100" class="component-weight input-field w-full text-xs rounded p-1 text-center bg-[#141414]">
    </div>
    <div class="col-span-1 text-right">
        <button class="delete-component-btn btn-danger rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">&ndash;</button>
    </div>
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
    'component-weight': 'weight'
};

export const initApp = ({ window, storage, Chart, readPdf = readPdfItems }) => {
    const { document } = window;
    const byId = (id) => document.getElementById(id);

    const semestersContainer = byId('semesters-container');
    const toggleLockBtn = byId('toggle-lock-btn');
    const importFile = byId('import-file');
    const sheetFile = byId('sheet-file');
    const notification = byId('notification');
    const searchInput = byId('search-input');
    const searchResultsInfo = byId('search-results-info');
    const filterOptions = document.querySelectorAll('.filter-option');
    const lockIndicator = document.querySelector('.lock-indicator');
    const collapseAllBtn = byId('collapse-all-btn');

    const store = createStore(storage);
    const updateInsights = initInsights({ window, storage, Chart });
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

    const newComponent = (data = { name: '', score: '', outOf: '', weight: '' }) =>
        ({ ...data, id: newId('component') });

    const newCourse = (data) => ({
        // The "Target grade" choice. Kept in memory only: the store does not save it.
        target: targetIn(state.scale, DEFAULT_TARGET),
        retaken: false,
        ...data,
        id: newId('course'),
        // A loaded course always shows at least one row to type in
        components: data.components.length > 0 ? data.components.map(newComponent) : [newComponent()]
    });

    const newSemester = (data) =>
        ({ name: data.name, id: newId('semester'), courses: data.courses.map(newCourse), collapsed: false });

    const allCourses = () => state.semesters.flatMap(semester => semester.courses);
    const findSemester = (id) => state.semesters.find(semester => semester.id === id);
    const findCourse = (id) => allCourses().find(course => course.id === id);
    const semesterOf = (course) => state.semesters.find(semester => semester.courses.includes(course));

    const semesterElementOf = (element) => element.closest('[id^="semester-"]');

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

    // Save, and report a failure without taking away an Undo button that is showing
    const save = () => {
        const result = store.save(state.semesters, state.scale);
        if (!result.ok) {
            if (pendingUndo) {
                const { label, onUndo } = pendingUndo;
                showNotification(`${label}. ${result.message}`, false, onUndo);
                pendingUndo.label = label; // so the next failure does not repeat the reason
            } else {
                showNotification(result.message, false);
            }
        }
    };

    // Save, then confirm an action that can be undone
    const saveAndOfferUndo = (label, onUndo) => {
        const result = store.save(state.semesters, state.scale);
        showNotification(result.ok ? label : `${label}. ${result.message}`, result.ok, onUndo);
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

    // ---- Updating computed text (never touches the inputs) ----

    const setName = (element, selector, name) => element.querySelector(selector).setAttribute('aria-label', name);

    const nameSemesterButtons = (semester) => {
        const element = elements.get(semester.id);
        const name = semester.name.trim();
        setName(element, '.collapse-btn', `Courses in ${name || 'semester'}`);
        setName(element, '.move-up-btn', named('Move up semester', name));
        setName(element, '.move-down-btn', named('Move down semester', name));
        setName(element, '.delete-semester-btn', named('Delete semester', name));
    };

    const nameCourseButtons = (course) => {
        const card = elements.get(course.id);
        setName(card, '.move-up-btn', named('Move up course', course.name));
        setName(card, '.move-down-btn', named('Move down course', course.name));
        setName(card, '.delete-course-btn', named('Delete course', course.name));
        course.components.forEach(component => {
            setName(elements.get(component.id), '.delete-component-btn', named('Delete component', component.name));
        });
    };

    // Says on the card that it is not counted, or that it looks as if it was retaken
    const showRetakeNotes = () => {
        const hints = retakeHints(state.semesters, state.scale);
        allCourses().forEach(course => {
            const card = elements.get(course.id);
            const hint = hints.get(course);
            let text = '';
            if (course.retaken) text = 'Not counted in your CGPA.';
            else if (hint) text = `${hint.code} is also in ${hint.semester}. If you retook it, tick this so only the latest counts.`;
            card.classList.toggle('not-counted', course.retaken);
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
    };

    const refreshTarget = (course) => {
        const result = elements.get(course.id).querySelector('.target-result');
        const sentence = targetSentence(targetNeed(course, course.target, state.scale), course.target);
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

        const { totalWeight, categories } = weightSummary(course.components);
        const weightTotal = card.querySelector('.weight-total span');
        weightTotal.textContent = `${totalWeight}%`;
        weightTotal.classList.toggle('weight-warning', totalWeight > 100);
        weightTotal.classList.toggle('weight-success', totalWeight === 100);

        refreshTarget(course);

        if (card.chart) {
            card.chart.data.labels = Object.keys(categories);
            card.chart.data.datasets[0].data = Object.values(categories);
            card.chart.update();
        }
    };

    const showMode = (course) => {
        const card = elements.get(course.id);
        card.querySelector('.detailed-mode').classList.toggle('hidden', course.mode === 'quick');
        card.querySelector('.quick-add-mode').classList.toggle('hidden', course.mode !== 'quick');
    };

    // What on a card depends on the scale's letters and maximum
    const showScale = (course) => {
        const card = elements.get(course.id);
        const select = card.querySelector('.target-grade');
        // Letters are the user's own text, so no HTML
        select.replaceChildren(...state.scale.map(([, letter]) => new window.Option(letter, letter)));
        course.target = targetIn(state.scale, course.target);
        select.value = course.target;
        card.querySelector('.manual-cgpa-input').max = String(maxPoints(state.scale));
        card.querySelector('.quick-max').textContent = `/ ${formatPoints(maxPoints(state.scale))}`;
    };

    // ---- Rendering ----

    const showEmptyState = () => {
        if (semestersContainer.children.length === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state rounded-lg';
            emptyState.innerHTML = EMPTY_STATE;
            semestersContainer.appendChild(emptyState);
        }
    };

    const removeEmptyState = () => semestersContainer.querySelector('.empty-state')?.remove();

    const updateDragState = () => {
        // Whatever changed, the drag no longer refers to what is on screen
        endTouchDrag();

        semestersContainer.querySelectorAll('[id^="semester-"], .course-card').forEach(element => {
            element.draggable = !isLocked;
            element.classList.toggle('cursor-grab', !isLocked);
            element.classList.toggle('cursor-default', isLocked);
        });

        const icon = isLocked ? 'fa-lock' : 'fa-lock-open';
        lockIndicator.className = `fas ${icon} lock-indicator text-xs ${isLocked ? '' : 'unlocked'}`;
        toggleLockBtn.querySelector('span').textContent = isLocked ? 'Rearrange' : 'Done';
        toggleLockBtn.classList.toggle('bg-indigo-600', isLocked);
        toggleLockBtn.classList.toggle('bg-gray-600', !isLocked);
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

        collapseAllBtn.classList.toggle('hidden', state.semesters.length === 0);
        collapseAllBtn.textContent = state.semesters.every(semester => semester.collapsed) ? 'Expand all' : 'Collapse all';
        saveCollapsed();
    };

    const renderComponent = (component, list) => {
        const row = document.createElement('div');
        row.className = 'component-row grid grid-cols-12 gap-1 items-center text-xs';
        row.dataset.componentId = component.id;
        row.innerHTML = COMPONENT_TEMPLATE;
        row.querySelector('.component-name').value = component.name;
        row.querySelector('.component-score').value = component.score;
        row.querySelector('.component-outof').value = component.outOf;
        row.querySelector('.component-weight').value = component.weight;
        elements.set(component.id, row);
        list.appendChild(row);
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
                datasets: [{ data: [], backgroundColor: CHART_COLORS, borderColor: '#1a1a1a', borderWidth: 2 }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { boxWidth: 12, padding: 12, font: { size: 9 }, color: '#e5e5e5' }
                    },
                    tooltip: {
                        callbacks: {
                            label: (context) => {
                                let label = context.label || '';
                                if (label) label += ': ';
                                if (context.parsed !== null) label += context.parsed + '%';
                                return label;
                            }
                        }
                    }
                },
                cutout: '60%',
                ...(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? { animation: false } : {})
            }
        });
    };

    const renderCourse = (course, container) => {
        const card = document.createElement('div');
        card.className = 'course-card p-3 rounded-lg flex flex-col cursor-default';
        card.dataset.courseId = course.id;
        card.innerHTML = courseTemplate(course.id);
        card.querySelector('.course-name').value = course.name;
        card.querySelector('.course-credits').value = course.credits;
        card.querySelector('.bonus-marks-input').value = course.bonusMarks;
        card.querySelector('.manual-cgpa-input').value = course.manualCGPA;
        card.querySelector('.mode-toggle-input').checked = course.mode === 'quick';
        card.querySelector('.retaken-input').checked = course.retaken;
        elements.set(course.id, card);
        showScale(course);
        container.appendChild(card);

        const list = card.querySelector('.component-list');
        course.components.forEach(component => renderComponent(component, list));

        showMode(course);
        card.chart = createChart(card);
        refreshCourse(course);
    };

    const renderSemester = (semester) => {
        removeEmptyState();
        const element = document.createElement('div');
        element.id = semester.id;
        element.className = 'bg-[#0a0a0a] p-4 rounded-lg shadow border border-gray-800 cursor-default';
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
        const courseId = element.closest('.course-card')?.dataset.courseId;

        const afterChange = () => {
            const course = courseId && findCourse(courseId);
            if (course) refreshCourse(course);
            showEmptyState();
            updateDragState();
            refreshTotals();
        };

        // So that keyboard users are not dropped back to the top of the page
        const addButton = kind === 'semester'
            ? byId('add-semester-btn')
            : (kind === 'course' ? semesterElementOf(parent) : element.closest('.course-card'))
                .querySelector(`.add-${kind}-btn`);
        const hadFocus = element.contains(document.activeElement);

        list.splice(index, 1);
        element.remove();
        afterChange();
        if (hadFocus) addButton.focus({ preventScroll: true });
        saveAndOfferUndo(`Deleted ${label}`, () => {
            const nextIndex = list.indexOf(next);
            const hasNext = nextIndex !== -1;
            list.splice(hasNext ? nextIndex : list.length, 0, item);
            removeEmptyState();
            parent.insertBefore(element, hasNext ? elements.get(next.id) : null);
            // The delete button cannot take focus inside a semester collapsed since the delete
            const owner = findSemester(semesterElementOf(element)?.id);
            if (owner) owner.collapsed = false;
            afterChange();
            element.querySelector(`.delete-${kind}-btn`).focus({ preventScroll: true });
            save();
        });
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
        };

        reader.onerror = () => showNotification('Error reading file', false);
        reader.readAsText(file);
    };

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
                showSemesters(mergeSemesters(previous, picked.map(
                    ({ replaceIndex, semester }) => ({ replaceIndex, semester: newSemester(semester) })
                )));
                saveAndOfferUndo('Grade sheet imported', () => {
                    showSemesters(previous);
                    save();
                });
            });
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

    // ---- Grading scale ----

    // Put a scale on the cards in place, so search and collapsing are left as they are
    const showNewScale = (scale, targets) => {
        state.scale = scale;
        allCourses().forEach(course => {
            if (targets?.has(course)) course.target = targets.get(course);
            showScale(course);
            refreshCourse(course);
        });
        refreshTotals();
    };

    const changeScale = (scale) => {
        if (JSON.stringify(scale) === JSON.stringify(state.scale)) return;
        const previous = state.scale;
        const targets = new Map(allCourses().map(course => [course, course.target]));
        showNewScale(scale, null);
        saveAndOfferUndo('Grading scale saved', () => {
            showNewScale(previous, targets);
            save();
        });
    };

    // ---- Search ----

    const clearSearchResults = () => {
        searchInput.value = '';
        currentSearchTerm = '';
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
        const { width } = container.getBoundingClientRect();
        return [...container.querySelectorAll('.course-card')].find(card => {
            const box = card.getBoundingClientRect();
            if (y < box.top) return true;
            if (y > box.bottom) return false;
            return box.width < width / 1.5 ? x < box.left + box.width / 2 : y < box.top + box.height / 2;
        });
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
        const clearMarks = () => {
            container.querySelectorAll('.course-card').forEach(card => card.classList.remove('course-drag-over'));
        };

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
            container.querySelector('.course-drag-over')?.classList.remove('course-drag-over');
            afterElement?.classList.add('course-drag-over');
        });

        container.addEventListener('dragleave', () => {
            if (draggedCourse) clearMarks();
        });

        container.addEventListener('drop', (e) => {
            e.preventDefault();
            if (isLocked || !draggedCourse) return;
            const afterElement = getDragAfterElement(container, e.clientX, e.clientY);
            clearMarks();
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
            clearMarks();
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
        semestersContainer.querySelectorAll('.course-drag-over')
            .forEach(element => element.classList.remove('course-drag-over'));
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
        (before ?? container).classList.add('course-drag-over');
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
            } else if (componentField) {
                const id = input.closest('.component-row').dataset.componentId;
                course.components.find(item => item.id === id)[COMPONENT_FIELDS[componentField]] = input.value;
            } else {
                return; // the mode switch and target grade are handled on "change"
            }
            refreshCourse(course);
        }
        refreshTotals();
        save();
    });

    semestersContainer.addEventListener('change', (e) => {
        if (e.target.classList.contains('target-grade')) {
            const course = findCourse(e.target.closest('.course-card').dataset.courseId);
            course.target = e.target.value;
            refreshTarget(course); // nothing to save
            return;
        }
        if (e.target.classList.contains('retaken-input')) {
            findCourse(e.target.closest('.course-card').dataset.courseId).retaken = e.target.checked;
            refreshTotals();
            save();
            return;
        }
        if (!e.target.classList.contains('mode-toggle-input')) return;
        const course = findCourse(e.target.closest('.course-card').dataset.courseId);
        course.mode = e.target.checked ? 'quick' : 'detailed';
        showMode(course);
        refreshCourse(course);
        refreshTotals();
        save();
    });

    semestersContainer.addEventListener('click', (e) => {
        const button = e.target.closest('button');
        if (!button) return;
        const semester = findSemester(semesterElementOf(button).id);
        const card = button.closest('.course-card');
        const course = card && semester.courses.find(item => item.id === card.dataset.courseId);

        if (button.classList.contains('move-btn')) {
            moveByButton(button);
        } else if (button.classList.contains('collapse-btn')) {
            setCollapsed(semester, !semester.collapsed);
            updateDragState();
        } else if (button.classList.contains('delete-semester-btn')) {
            removeWithUndo('semester', state.semesters, semester, semester.name || 'semester');
        } else if (button.classList.contains('add-course-btn')) {
            const added = newCourse({ name: 'New Course', credits: '3', components: [], manualCGPA: '', bonusMarks: '0', mode: 'detailed' });
            semester.courses.push(added);
            renderCourse(added, elements.get(semester.id).querySelector('.courses-container'));
            updateDragState();
            refreshTotals();
            save();
        } else if (button.classList.contains('delete-course-btn')) {
            removeWithUndo('course', semester.courses, course, course.name || 'course');
        } else if (button.classList.contains('add-component-btn')) {
            const added = newComponent();
            course.components.push(added);
            renderComponent(added, card.querySelector('.component-list'));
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

    toggleLockBtn.addEventListener('click', () => {
        isLocked = !isLocked;
        if (!isLocked && currentSearchTerm) clearSearchResults();
        updateDragState();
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

    initConnectSync({ window, button: byId('connect-sync-btn'), importFile: importSheet, chooseSheet: () => sheetFile.click(), notify: showNotification });

    byId('search-btn').addEventListener('click', performSearch);
    searchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') performSearch();
    });
    byId('clear-search').addEventListener('click', clearSearchResults);
    filterOptions.forEach(option => {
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
    if (loaded.error) showNotification(loaded.error, false, null, 10000);
};

// Rendering and events. The `state` object is the only source of truth: events change it,
// and the page and saved data are produced from it. Nothing is read back out of the page
// except the value of the control the user just changed.

import {
    averageCGPA, compareSemesters, courseResult, formatCGPA, GRADE_SCALE, targetNeed, weightSummary
} from './grades.js';
import { createStore, exportText, parseData, NewerVersionError } from './store.js';
import { GradeSheetError, mergeSemesters, parseGradeSheet, planImport } from './gradesheet.js';
import { readPdfItems } from './pdf-read.js';
import { openSheetDialog } from './sheet-dialog.js';
import { initConnectSync } from './connect-sync.js';
import { initInsights } from './insights.js';

const CHART_COLORS = [
    'rgba(79, 70, 229, 0.7)', 'rgba(96, 165, 250, 0.7)', 'rgba(52, 211, 153, 0.7)',
    'rgba(251, 191, 36, 0.7)', 'rgba(248, 113, 113, 0.7)', 'rgba(167, 139, 250, 0.7)'
];

const DEFAULT_TARGET = 'A-';

// Plain numbers for the target sentence: 33.400000000000006 reads as 33.4
const short = (number) => String(Number(number.toFixed(2)));

// One sentence for an answer from targetNeed
const targetSentence = (answer, target) => {
    const article = /^[AF]/.test(target) ? 'an' : 'a';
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
    <i class="fas fa-book-open text-3xl text-gray-700 mb-3"></i>
    <h3 class="text-lg font-semibold text-gray-500">No semesters yet</h3>
    <p class="text-gray-600 text-sm mt-1">Add your first semester to get started</p>
`;

const semesterTemplate = (semesterId) => `
    <div class="flex justify-between items-center mb-3 pb-2 semester-header">
        <div class="flex-grow">
            <input type="text" class="semester-name text-xl font-bold text-gray-200 bg-transparent w-full focus:outline-none focus:ring-0 border-b-2 border-transparent focus:border-indigo-500 transition-all" placeholder="Semester Name">
        </div>
        <div class="text-right">
            <p class="text-xs text-gray-400">Semester CGPA</p>
            <p class="text-2xl font-bold semester-cgpa">0.00</p>
        </div>
    </div>
    <div id="courses-${semesterId}" class="courses-container grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4 mb-3">
    </div>
    <div class="flex justify-end mt-3 space-x-2">
        <button class="add-course-btn btn-secondary text-xs font-medium py-1.5 px-3 rounded-md">Add Course</button>
        <button class="delete-semester-btn btn-danger text-xs font-medium py-1.5 px-3 rounded-md">Delete</button>
    </div>
`;

const courseTemplate = (chartId, targetId) => `
    <div class="flex justify-between items-start mb-2">
        <div class="w-full">
            <input type="text" class="course-name text-lg font-bold text-gray-200 bg-transparent w-full focus:outline-none focus:ring-0 border-b-2 border-transparent focus:border-indigo-500 transition-all" placeholder="Course Name">
            <div class="flex space-x-2 mt-1 items-center text-gray-400">
                <label class="text-xs font-medium">Credits:</label>
                <input type="number" min="0" step="0.5" class="course-credits input-field w-12 text-xs rounded p-1 text-center">
            </div>
            <div class="bonus-marks-container">
                <label class="bonus-marks-label">Bonus Marks:</label>
                <input type="number" min="0" step="0.5" class="bonus-marks-input input-field w-12 text-xs rounded p-1 text-center">
            </div>
        </div>
        <button class="delete-course-btn btn-danger text-xs py-1 px-2 rounded-md">Delete</button>
    </div>

    <div class="mode-toggle">
        <span class="mode-label">Detailed</span>
        <label class="switch">
            <input type="checkbox" class="mode-toggle-input">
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
                <canvas id="${chartId}"></canvas>
            </div>
        </div>

        <div class="target-row mt-2">
            <label class="target-label" for="${targetId}">Target grade</label>
            <select id="${targetId}" class="target-grade input-field text-xs rounded p-1">
                ${GRADE_SCALE.map(([, letter]) => `<option value="${letter}">${letter}</option>`).join('')}
            </select>
            <p class="target-result" aria-live="polite"></p>
        </div>
    </div>

    <div class="quick-add-mode hidden">
        <div class="quick-add-panel">
            <div class="flex items-center space-x-2">
                <label class="text-xs font-medium">Enter Course CGPA:</label>
                <input type="number" step="0.01" min="0" max="4.0" class="manual-cgpa-input input-field w-16 text-xs rounded p-1 text-center">
                <span class="text-xs text-gray-500">/ 4.0</span>
            </div>
            <p class="text-xs text-gray-500 mt-1.5">Use this for previous semesters where you already know your course CGPA</p>
        </div>
    </div>
`;

const COMPONENT_TEMPLATE = `
    <div class="col-span-5">
        <input type="text" placeholder="Name" class="component-name input-field w-full text-xs rounded p-1 bg-[#141414]">
    </div>
    <div class="col-span-2">
        <input type="number" placeholder="Score" min="0" class="component-score input-field w-full text-xs rounded p-1 text-center bg-[#141414]">
    </div>
    <div class="col-span-2">
        <input type="number" placeholder="Out Of" min="0" class="component-outof input-field w-full text-xs rounded p-1 text-center bg-[#141414]">
    </div>
    <div class="col-span-2">
        <input type="number" placeholder="Wt. %" min="0" max="100" class="component-weight input-field w-full text-xs rounded p-1 text-center bg-[#141414]">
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

    const store = createStore(storage);
    const updateInsights = initInsights({ window, storage, Chart });
    const state = { semesters: [] };
    const elements = new Map(); // state id -> element
    let nextId = 0;

    let draggedSemester = null;
    let draggedCourse = null;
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
        target: DEFAULT_TARGET,
        ...data,
        id: newId('course'),
        // A loaded course always shows at least one row to type in
        components: data.components.length > 0 ? data.components.map(newComponent) : [newComponent()]
    });

    const newSemester = (data) => ({ name: data.name, id: newId('semester'), courses: data.courses.map(newCourse) });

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
        const result = store.save(state.semesters);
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
        const result = store.save(state.semesters);
        showNotification(result.ok ? label : `${label}. ${result.message}`, result.ok, onUndo);
        pendingUndo.label = label;
    };

    // ---- Updating computed text (never touches the inputs) ----

    const refreshTotals = () => {
        state.semesters.forEach(semester => {
            elements.get(semester.id).querySelector('.semester-cgpa').textContent = formatCGPA(averageCGPA(semester.courses));
        });
        byId('overall-cgpa').textContent = formatCGPA(averageCGPA(allCourses()));
        updateInsights(state.semesters);
    };

    const refreshTarget = (course) => {
        const result = elements.get(course.id).querySelector('.target-result');
        const sentence = targetSentence(targetNeed(course, course.target), course.target);
        // Only on change, so screen readers do not repeat it on every keystroke
        if (result.textContent !== sentence) result.textContent = sentence;
    };

    const refreshCourse = (course) => {
        const card = elements.get(course.id);
        const { percent, letter, cgpa } = courseResult(course);

        if (course.mode === 'quick') {
            card.querySelector('.manual-cgpa-input').classList.toggle('weight-warning', cgpa === null);
            return;
        }

        // No marks yet: the course is left out of the CGPA instead of counting as 0
        const hasMarks = percent !== null;
        card.querySelector('.grade-display').textContent = hasMarks ? `${percent.toFixed(2)}%` : 'No marks yet';
        card.querySelector('.grade-display-letter').textContent = hasMarks ? letter : '';
        card.querySelector('.grade-display-cgpa').textContent = hasMarks ? cgpa.toFixed(1) : '\u2013';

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
        semestersContainer.querySelectorAll('[id^="semester-"], .course-card').forEach(element => {
            element.draggable = !isLocked;
            element.classList.toggle('cursor-grab', !isLocked);
            element.classList.toggle('cursor-default', isLocked);
        });

        const icon = isLocked ? 'fa-lock' : 'fa-lock-open';
        lockIndicator.className = `fas ${icon} lock-indicator text-xs ${isLocked ? '' : 'unlocked'}`;
        toggleLockBtn.querySelector('span').textContent = isLocked ? 'Unlock Drag' : 'Lock Drag';
        toggleLockBtn.classList.toggle('bg-indigo-600', isLocked);
        toggleLockBtn.classList.toggle('bg-gray-600', !isLocked);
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
                cutout: '60%'
            }
        });
    };

    const renderCourse = (course, container) => {
        const card = document.createElement('div');
        card.className = 'course-card p-3 rounded-lg flex flex-col cursor-default';
        card.dataset.courseId = course.id;
        card.innerHTML = courseTemplate(`chart-${course.id}`, `target-${course.id}`);
        card.querySelector('.course-name').value = course.name;
        card.querySelector('.course-credits').value = course.credits;
        card.querySelector('.bonus-marks-input').value = course.bonusMarks;
        card.querySelector('.manual-cgpa-input').value = course.manualCGPA;
        card.querySelector('.mode-toggle-input').checked = course.mode === 'quick';
        card.querySelector('.target-grade').value = course.target;
        elements.set(course.id, card);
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
    const removeWithUndo = (list, item, label) => {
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

        list.splice(index, 1);
        element.remove();
        afterChange();
        saveAndOfferUndo(`Deleted ${label}`, () => {
            const nextIndex = list.indexOf(next);
            const hasNext = nextIndex !== -1;
            list.splice(hasNext ? nextIndex : list.length, 0, item);
            removeEmptyState();
            parent.insertBefore(element, hasNext ? elements.get(next.id) : null);
            afterChange();
            save();
        });
    };

    // ---- Import and export ----

    const exportData = () => {
        if (state.semesters.length === 0) {
            showNotification('No data to export', false);
            return;
        }
        const link = document.createElement('a');
        link.setAttribute('href', 'data:application/json;charset=utf-8,' + encodeURIComponent(exportText(state.semesters)));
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

            if (state.semesters.length > 0 && !window.confirm('Importing replaces all semesters currently in the tracker. Continue?')) {
                return;
            }

            const previous = state.semesters;
            showSemesters(imported.map(newSemester));
            saveAndOfferUndo('Data imported successfully', () => {
                showSemesters(previous);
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

    // ---- Search ----

    const clearSearchResults = () => {
        searchInput.value = '';
        currentSearchTerm = '';
        semestersContainer.querySelectorAll('[id^="semester-"], .course-card').forEach(element => element.classList.remove('hidden'));
        searchResultsInfo.classList.add('hidden');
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
        });

        searchResultsInfo.classList.remove('hidden');
        byId('results-count').textContent = count;
        byId('search-term').textContent = term;
    };

    // ---- Drag and drop ----

    const clearDropMarks = () => {
        document.querySelectorAll('.drag-over-top, .drag-over-bottom')
            .forEach(element => element.classList.remove('drag-over-top', 'drag-over-bottom'));
    };

    const getDragAfterElement = (container, y) => {
        return [...container.querySelectorAll('.course-card')].reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = y - box.top - box.height / 2;
            return offset < 0 && offset > closest.offset ? { offset, element: child } : closest;
        }, { offset: Number.NEGATIVE_INFINITY }).element;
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
        refreshTotals();
        save();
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
            const afterElement = getDragAfterElement(container, e.clientY);
            container.querySelector('.course-drag-over')?.classList.remove('course-drag-over');
            afterElement?.classList.add('course-drag-over');
        });

        container.addEventListener('dragleave', () => {
            if (draggedCourse) clearMarks();
        });

        container.addEventListener('drop', (e) => {
            e.preventDefault();
            if (isLocked || !draggedCourse) return;
            const afterElement = getDragAfterElement(container, e.clientY);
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
    const semesterDropTarget = (e) => {
        const target = semesterElementOf(e.target);
        if (!target || !draggedSemester || target === draggedSemester) return null;
        const rect = target.getBoundingClientRect();
        return { target, isAfter: e.clientY > rect.top + rect.height / 2 };
    };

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
        const drop = semesterDropTarget(e);
        if (drop) {
            clearDropMarks();
            drop.target.classList.add(drop.isAfter ? 'drag-over-bottom' : 'drag-over-top');
        }
    });

    semestersContainer.addEventListener('dragleave', clearDropMarks);

    semestersContainer.addEventListener('drop', (e) => {
        e.preventDefault();
        if (isLocked) return;
        const drop = semesterDropTarget(e);
        if (drop) {
            const moved = findSemester(draggedSemester.id);
            state.semesters.splice(state.semesters.indexOf(moved), 1);
            const index = state.semesters.findIndex(semester => semester.id === drop.target.id);
            state.semesters.splice(drop.isAfter ? index + 1 : index, 0, moved);
            semestersContainer.insertBefore(draggedSemester, drop.isAfter ? drop.target.nextElementSibling : drop.target);
            refreshTotals();
            save();
        }
        clearDropMarks();
    });

    semestersContainer.addEventListener('dragend', () => {
        if (draggedSemester) {
            draggedSemester.style.opacity = '';
            draggedSemester = null;
        }
        clearDropMarks();
    });

    // ---- Editing ----

    semestersContainer.addEventListener('input', (e) => {
        const input = e.target;
        const semester = findSemester(semesterElementOf(input)?.id);
        if (!semester) return;

        if (input.classList.contains('semester-name')) {
            semester.name = input.value;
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

        if (button.classList.contains('delete-semester-btn')) {
            removeWithUndo(state.semesters, semester, semester.name || 'semester');
        } else if (button.classList.contains('add-course-btn')) {
            const added = newCourse({ name: 'New Course', credits: '3', components: [], manualCGPA: '', bonusMarks: '0', mode: 'detailed' });
            semester.courses.push(added);
            renderCourse(added, elements.get(semester.id).querySelector('.courses-container'));
            updateDragState();
            refreshTotals();
            save();
        } else if (button.classList.contains('delete-course-btn')) {
            removeWithUndo(semester.courses, course, course.name || 'course');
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
            removeWithUndo(course.components, component, component.name || 'component');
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
        refreshTotals();
        save();
    });

    toggleLockBtn.addEventListener('click', () => {
        isLocked = !isLocked;
        updateDragState();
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
            filterOptions.forEach(other => other.classList.remove('active'));
            option.classList.add('active');
            currentFilter = option.getAttribute('data-filter');
            if (currentSearchTerm) performSearch();
        });
    });

    // ---- Start ----

    const loaded = store.load();
    showSemesters(loaded.semesters.map(newSemester));
    if (loaded.error) showNotification(loaded.error, false, null, 10000);
};

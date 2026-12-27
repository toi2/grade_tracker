// The CGPA planner and the CGPA trend, shown above the semesters. It only reads the tracker's
// semesters. Text the user typed is only ever put in with textContent or as a chart label.

import { cgpaTotals, formatCGPA, semesterSortValue, toNumber } from './grades.js';
import { planNeed, trendPoints } from './planner.js';

// The planner's two boxes are kept apart from the grades, which this file never writes
export const PLANNER_KEY = 'gradeTrackerPlanner';

// Told apart by line style and marker shape as well as colour (see the legend in index.html)
const SERIES = [
    { key: 'overall', label: 'Overall CGPA', creditsKey: 'totalCredits', color: '#818cf8', dash: [], point: 'circle', radius: 4 },
    { key: 'gpa', label: 'Semester GPA', creditsKey: 'credits', color: '#d97706', dash: [6, 4], point: 'rectRot', radius: 5 }
];
const TEXT = '#a1a1aa';
const GRID = '#2d2d2d';

const validGoal = (text) => toNumber(text) >= 0 && toNumber(text) <= 4;
const validFurther = (text) => toNumber(text) > 0 && Number.isFinite(toNumber(text));

const amount = (number) => String(Number(number.toFixed(2)));
const creditsText = (number) => `${amount(number)} ${amount(number) === '1' ? 'credit' : 'credits'}`;
// The goal as typed, but always with at least 2 decimals
const goalText = (goal) => Math.abs(goal * 100 - Math.round(goal * 100)) < 1e-7 ? goal.toFixed(2) : String(goal);

const plannerSentence = (totals, goalInput, furtherInput) => {
    const goalOk = validGoal(goalInput);
    const furtherOk = validFurther(furtherInput);
    if (!goalOk && !furtherOk) return 'Enter a goal CGPA from 0 to 4 and the credits you still have to take.';
    if (!goalOk) return 'Enter a goal CGPA from 0 to 4.';
    if (!furtherOk) return 'Enter the credits you still have to take (more than 0).';

    const goal = toNumber(goalInput);
    const further = toNumber(furtherInput);
    const next = `your next ${creditsText(further)}`;
    const answer = planNeed(totals, goal, further);
    if (answer.status === 'safe') {
        return `You are already safe: even 0.00 over ${next} keeps you at ${goalText(goal)} or higher.`;
    }
    if (answer.status === 'impossible') {
        return `${goalText(goal)} is not possible over ${next}: even 4.00 on all of them `
            + `would only take you to ${answer.max.toFixed(2)}.`;
    }
    return `You need an average of ${answer.need.toFixed(2)} over ${next} to reach ${goalText(goal)}.`;
};

const basisSentence = (totals) => totals.credits > 0
    ? `Based on your overall CGPA of ${formatCGPA(totals.points / totals.credits)} over ${creditsText(totals.credits)}, `
        + 'including estimates for courses still in progress.'
    : 'No course has a grade yet, so your goal is the average you need.';

// Short enough for a phone: "Fa 25". The tooltip and table have the full name.
const axisLabel = (name) => {
    const { year, term } = semesterSortValue(name);
    if (year !== null && term) return `${['', 'Sp', 'Su', 'Fa'][term]} ${String(year).slice(-2)}`;
    return name.length > 10 ? `${name.slice(0, 9)}\u2026` : name;
};

// A vertical line through the semester being pointed at
const crosshair = {
    id: 'crosshair',
    beforeDatasetsDraw(chart) {
        const [active] = chart.tooltip?.getActiveElements() ?? [];
        if (!active) return;
        const { ctx, chartArea } = chart;
        ctx.save();
        ctx.strokeStyle = '#52525b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(active.element.x, chartArea.top);
        ctx.lineTo(active.element.x, chartArea.bottom);
        ctx.stroke();
        ctx.restore();
    }
};

// Returns update(semesters), to be called after every change
export const initInsights = ({ window, storage, Chart }) => {
    const { document } = window;
    const byId = (id) => document.getElementById(id);
    const section = byId('insights');
    const goalInput = byId('planner-goal');
    const furtherInput = byId('planner-credits');

    let totals = { credits: 0, points: 0 };
    let points = [];
    let chart = null;
    let drawn = null; // what the table and chart currently show

    // Only on change, so screen readers do not repeat it
    const setText = (id, text) => {
        const element = byId(id);
        if (element.textContent !== text) element.textContent = text;
    };

    const showPlan = () => {
        setText('planner-result', plannerSentence(totals, goalInput.value, furtherInput.value));
        setText('planner-basis', basisSentence(totals));
    };

    try {
        const saved = JSON.parse(storage.getItem(PLANNER_KEY));
        if (typeof saved?.goal === 'string' && validGoal(saved.goal)) goalInput.value = saved.goal;
        if (typeof saved?.credits === 'string' && validFurther(saved.credits)) furtherInput.value = saved.credits;
    } catch {
        // Nothing usable saved, or storage is blocked
    }

    [goalInput, furtherInput].forEach(input => input.addEventListener('input', () => {
        try {
            storage.setItem(PLANNER_KEY, JSON.stringify({ goal: goalInput.value, credits: furtherInput.value }));
        } catch {
            // The boxes still work; they are just not remembered
        }
        showPlan();
    }));

    // Kept here and changed in place, so the one chart can be updated
    const datasets = SERIES.map(series => ({
        label: series.label,
        data: [],
        borderColor: series.color,
        backgroundColor: series.color,
        borderDash: series.dash,
        borderWidth: 2,
        pointStyle: series.point,
        pointRadius: series.radius,
        pointHoverRadius: series.radius + 2,
        pointBorderColor: '#1a1a1a',
        pointBorderWidth: 1,
        clip: false
    }));

    const createChart = (labels, scales) => new Chart(byId('trend-canvas').getContext('2d'), {
        type: 'line',
        data: { labels, datasets },
        plugins: [crosshair],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            ...(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? { animation: false } : {}),
            interaction: { mode: 'index', intersect: false },
            layout: { padding: { top: 8, right: 8 } },
            scales,
            plugins: {
                legend: { display: false }, // drawn in index.html, with the line styles
                tooltip: {
                    usePointStyle: true,
                    callbacks: {
                        title: (items) => points[items[0].dataIndex].name || 'Unnamed semester',
                        label: (item) => {
                            const series = SERIES[item.datasetIndex];
                            const point = points[item.dataIndex];
                            return `${series.label}: ${point[series.key].toFixed(2)} (${creditsText(point[series.creditsKey])})`;
                        }
                    }
                }
            }
        }
    });

    const drawChart = () => {
        const labels = points.map(point => axisLabel(point.name));
        SERIES.forEach((series, index) => {
            datasets[index].data = points.map(point => point[series.key]);
        });
        const lowest = Math.min(...points.flatMap(point => [point.gpa, point.overall]));
        const min = Math.max(0, Math.min(3.5, Math.floor((lowest - 0.2) * 2) / 2));
        const scales = {
            x: { offset: true, grid: { display: false }, ticks: { color: TEXT, font: { size: 11 } } },
            y: {
                min,
                max: 4,
                grid: { color: GRID },
                border: { display: false },
                ticks: { color: TEXT, font: { size: 11 }, stepSize: 0.5, callback: (value) => value.toFixed(1) }
            }
        };
        if (!chart) {
            chart = createChart(labels, scales);
            return;
        }
        chart.data.labels = labels;
        if (chart.options) chart.options.scales.y.min = min;
        chart.update();
    };

    const drawTable = () => {
        const rows = points.map(point => {
            const row = document.createElement('tr');
            const name = document.createElement('th');
            name.scope = 'row';
            name.textContent = point.name || 'Unnamed semester';
            row.appendChild(name);
            [point.gpa.toFixed(2), amount(point.credits), point.overall.toFixed(2), amount(point.totalCredits)]
                .forEach(value => {
                    const cell = document.createElement('td');
                    cell.textContent = value;
                    row.appendChild(cell);
                });
            return row;
        });
        byId('trend-rows').replaceChildren(...rows);
    };

    const showTrend = () => {
        setText('trend-counted', `Credits counted: ${amount(totals.credits)}`);
        const next = JSON.stringify(points);
        if (next === drawn) return;
        drawn = next;

        const enough = points.length >= 2;
        const charted = enough && Boolean(Chart);
        byId('trend-figure').classList.toggle('hidden', !charted);
        byId('trend-table').classList.toggle('hidden', points.length === 0);
        setText('trend-note', !enough
            ? 'The chart appears once 2 semesters have graded courses.'
            : Chart ? '' : 'The chart could not be loaded. The numbers are in the table below.');
        byId('trend-note').classList.toggle('hidden', charted);
        // Without the chart the table is all there is, so show it
        if (enough && !Chart) byId('trend-table').open = true;

        drawTable();
        if (charted) drawChart();
    };

    return (semesters) => {
        section.classList.toggle('hidden', semesters.length === 0);
        totals = cgpaTotals(semesters.flatMap(semester => semester.courses));
        points = trendPoints(semesters);
        showPlan();
        showTrend();
    };
};

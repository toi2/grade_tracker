// Pure maths for the CGPA planner and the trend chart. No DOM access.

import { averageCGPA, cgpaTotals, semesterSortValue } from './grades.js';

// For sums such as (3.7 - 3.3) * 100 that come out a hair above or below the exact value
const FLOAT_NOISE = 1e-7;

// Round to 2 decimals without ever understating a need or overstating what can be reached
const roundUp = (value) => Math.ceil(value * 100 - FLOAT_NOISE) / 100;
const roundDown = (value) => Math.floor(value * 100 + FLOAT_NOISE) / 100;

// The average grade points needed on `further` credits to finish with a CGPA of at least `goal`.
// totals comes from cgpaTotals; goal is 0 to 4 and further is above 0.
// status: 'first' (nothing counted yet), 'needed', 'impossible' (max says how far it can
// get) or 'safe' (the goal holds even with 0.00 on the further credits).
export const planNeed = ({ credits, points }, goal, further) => {
    if (!(credits > 0)) return { status: 'first', need: roundUp(goal) };

    // The same as (goal * (credits + further) - points) / further, but cannot overflow
    const need = goal + (goal * credits - points) / further;
    if (need <= FLOAT_NOISE / 100) return { status: 'safe' };
    if (need > 4 + FLOAT_NOISE / 100) {
        return { status: 'impossible', max: roundDown(4 - (4 * credits - points) / (credits + further)) };
    }
    return { status: 'needed', need: Math.min(roundUp(need), 4) };
};

// One point per semester that has counted courses, oldest first: { name, gpa, credits,
// overall, totalCredits }. Names without a year go last. The semesters are not reordered.
export const trendPoints = (semesters) => {
    // The tracker lists the newest first, so ties and unknown names are read from the bottom up
    const ordered = [...semesters].reverse()
        .filter(semester => cgpaTotals(semester.courses).credits > 0)
        .map(semester => ({ semester, ...semesterSortValue(semester.name) }))
        .sort((a, b) => {
            if (a.year === null || b.year === null) return (a.year === null) - (b.year === null);
            return a.year - b.year || a.term - b.term;
        });

    const included = new Set();
    return ordered.map(({ semester }) => {
        included.add(semester);
        // Summed in tracker order, so the last value is exactly the overall CGPA
        const soFar = semesters.filter(item => included.has(item)).flatMap(item => item.courses);
        return {
            name: semester.name,
            gpa: averageCGPA(semester.courses),
            credits: cgpaTotals(semester.courses).credits,
            overall: averageCGPA(soFar),
            totalCredits: cgpaTotals(soFar).credits
        };
    });
};

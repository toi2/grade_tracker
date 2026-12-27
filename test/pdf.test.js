// Runs a small invented grade sheet PDF through the vendored pdf.js, in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_BYTES, readPdfItems } from '../js/pdf-read.js';
import { parseGradeSheet } from '../js/gradesheet.js';

// A minimal valid PDF. Each page is a list of [x, y from the bottom, text].
const makePdf = (pages) => {
    const escape = text => text.replace(/[\\()]/g, '\\$&');
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
    ];
    pages.forEach((texts, i) => {
        const stream = texts.map(([x, y, text]) => `BT /F1 8 Tf ${x} ${y} Td (${escape(text)}) Tj ET`).join('\n');
        objects.push(
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
            `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
        );
    });

    let pdf = '%PDF-1.4\n';
    const offsets = objects.map((object, i) => {
        const offset = pdf.length;
        pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
        return offset;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    pdf += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([pdf]);
};

const row = (y, code, title, credits, grade, points) =>
    [[51, y, code], [105, y, title], [387, y, credits], [433, y, grade], [510, y, points]];
const head = [[280, 800, 'GRADE SHEET'], [45, 760, 'Course No'], [105, 760, 'Course Title'], [368, 760, 'Credits Earned'],
    [433, 760, 'Grade'], [494, 760, 'Grade Points']];

test('an invented PDF is read and parsed, across pages', async () => {
    const parsed = parseGradeSheet(await readPdfItems(makePdf([
        [...head, [51, 740, 'SEMESTER:'], [108, 740, 'FALL 2031'], ...row(720, 'XYZ101', 'INTRODUCTION TO EXAMPLES', '3.00', 'B+', '3.30')],
        [...head, ...row(740, 'XYZ202', 'SAMPLES (ADVANCED)', '1.50', 'A', '4.00'),
            [51, 720, 'SEMESTER   Credits Attempted 4.50  Credits Earned 4.50  GPA 3.53'],
            [51, 705, 'CUMULATIVE Credits Attempted 4.50  Credits Earned 4.50  CGPA 3.53']]
    ])));
    assert.deepEqual(parsed, {
        semesters: [{
            name: 'Fall 2031',
            courses: [
                { code: 'XYZ101', title: 'INTRODUCTION TO EXAMPLES', credits: 3, grade: 'B+', points: 3.3 },
                { code: 'XYZ202', title: 'SAMPLES (ADVANCED)', credits: 1.5, grade: 'A', points: 4 }
            ],
            officialGpa: 3.53,
            creditsAttempted: 4.5,
            creditsEarned: 4.5
        }],
        officialCgpa: 3.53,
        warnings: []
    });
});

test('empty pages, too many pages and large files are refused', async () => {
    assert.throws(() => parseGradeSheet([]), { code: 'no-text' });
    assert.deepEqual(await readPdfItems(makePdf([[]])), []);
    await assert.rejects(readPdfItems(makePdf(Array(21).fill([]))), { code: 'too-many-pages' });
    await assert.rejects(readPdfItems({ size: MAX_BYTES + 1 }), { code: 'too-large' });
});

test('the vendored pdf.js is an unchanged copy of the pinned package', () => {
    const file = path => readFileSync(new URL(`../${path}`, import.meta.url));
    for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
        assert.ok(file(`vendor/pdfjs/${name}`).equals(file(`node_modules/pdfjs-dist/legacy/build/${name}`)), name);
    }
    assert.ok(file('vendor/pdfjs/LICENSE').equals(file('node_modules/pdfjs-dist/LICENSE')));
});

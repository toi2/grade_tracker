// Reads the positioned text of a PDF with the vendored copy of pdf.js, on this device.
// pdf.js is large, so it is only loaded once a PDF has been chosen.

import { GradeSheetError } from './gradesheet.js';

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_PAGES = 20;

const loadPdfjs = async () => {
    try {
        const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
        return pdfjs;
    } catch (error) {
        throw new GradeSheetError('no-reader', { cause: error });
    }
};

// [{ str, x, y, width, height, page }] with x from the left and y from the top of the page
export const readPdfItems = async (file) => {
    if (file.size > MAX_BYTES) throw new GradeSheetError('too-large');
    const data = new Uint8Array(await file.arrayBuffer());
    const pdfjs = await loadPdfjs();

    // Only text is needed: no fonts, XFA forms, WebAssembly decoders or extra downloads
    const task = pdfjs.getDocument({
        data,
        disableFontFace: true,
        useSystemFonts: false,
        useWorkerFetch: false,
        useWasm: false,
        enableXfa: false,
        verbosity: 0
    });

    try {
        const pdf = await task.promise;
        if (pdf.numPages > MAX_PAGES) throw new GradeSheetError('too-many-pages');

        const items = [];
        for (let number = 1; number <= pdf.numPages; number++) {
            const page = await pdf.getPage(number);
            const viewport = page.getViewport({ scale: 1 });
            const content = await page.getTextContent();
            content.items.forEach(({ str, transform, width, height }) => {
                const [x, y] = viewport.convertToViewportPoint(transform[4], transform[5]);
                items.push({ str, x, y, width, height, page: number });
            });
        }
        return items;
    } catch (error) {
        if (error?.name === 'PasswordException') throw new GradeSheetError('password', { cause: error });
        throw error;
    } finally {
        await task.destroy(); // also stops the worker
    }
};

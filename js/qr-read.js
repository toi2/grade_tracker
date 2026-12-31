// Reads the QR code in a picture, on this device, with the vendored copy of the "qr" package.
// The decoder is only loaded once a picture has been chosen.

import { PreconnectError } from './preconnect.js';

export const MAX_FILE = 15 * 1024 * 1024;
export const MAX_PIXELS = 50e6;
const MAX_SIDE = 4096; // the decoder's own limit

const fail = (kind, message) => {
    throw new PreconnectError(kind, message);
};
const noQr = () => fail('no-qr', 'No QR code was found in that picture. Use a screenshot that shows the whole code, '
    + 'or copy the code and paste it.');
const notPicture = () => fail('not-picture', 'That file could not be opened as a picture.');
const tooLarge = () => fail('too-large', 'That picture is too large. Take a screenshot of the code and choose that.');

// Parts of the picture to try in turn, as [x, y, width, height, longest side to draw it at].
// The whole of it at two sizes, then squares and a middle part, for a small code in a large
// photo or among other things on a screen.
export const attempts = (width, height) => {
    const side = Math.min(width, height);
    const square = (at) => width > height
        ? [Math.round((width - side) * at), 0, side, side, 2400]
        : [0, Math.round((height - side) * at), side, side, 2400];
    const middle = (part) => [
        Math.round(width * (1 - part) / 2), Math.round(height * (1 - part) / 2),
        Math.round(width * part), Math.round(height * part), 2000
    ];
    const whole = (longest) => [0, 0, width, height, longest];
    return [
        whole(MAX_SIDE), whole(1600), whole(1000),
        ...(width === height ? [] : [square(0.5), square(0), square(1), square(0.25), square(0.75)]),
        middle(0.7), middle(0.45)
    ];
};

const loadDecoder = async () => {
    try {
        return (await import('../vendor/qr/decode.js')).decodeQR;
    } catch {
        return fail('no-reader', 'The QR reader could not be loaded. Reload the page and try again, or paste the code.');
    }
};

// The text in an RGBA image, or null
export const decodePixels = (decodeQR, image) => {
    try {
        return decodeQR(image, { effort: 4, timeLimit: 400 });
    } catch {
        return null; // nothing readable
    }
};

// The first attempt that reads. draw(attempt) gives { width, height, data }. The pauses let
// the page repaint between attempts.
export const scan = async (decodeQR, size, draw, pause = () => new Promise(resolve => setTimeout(resolve))) => {
    const tried = new Set();
    for (const attempt of attempts(size.width, size.height)) {
        const [, , width, height, longest] = attempt;
        const scale = Math.min(1, longest / Math.max(width, height));
        // A small picture is the same at several sizes
        const key = [...attempt.slice(0, 4), scale].join();
        if (tried.has(key) || Math.round(width * scale) < 21 || Math.round(height * scale) < 21) continue;
        tried.add(key);
        await pause();
        const text = decodePixels(decodeQR, draw(attempt));
        if (text !== null) return text;
    }
    return noQr();
};

export const readQr = async (window, file) => {
    if (file.size > MAX_FILE) tooLarge();
    if (file.type && !file.type.startsWith('image/')) notPicture();
    const url = window.URL.createObjectURL(file);
    try {
        const image = new window.Image();
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = reject;
            image.src = url;
        }).catch(notPicture);
        const { naturalWidth: width, naturalHeight: height } = image;
        if (!width || !height) notPicture();
        if (width * height > MAX_PIXELS) tooLarge();

        const decodeQR = await loadDecoder();
        const canvas = window.document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        return await scan(decodeQR, { width, height }, ([x, y, w, h, longest]) => {
            const scale = Math.min(1, longest / Math.max(w, h));
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(h * scale);
            // A transparent picture would otherwise be black on black
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
            return context.getImageData(0, 0, canvas.width, canvas.height);
        });
    } finally {
        window.URL.revokeObjectURL(url);
    }
};

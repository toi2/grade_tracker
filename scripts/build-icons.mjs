// Draws the app's icons into icons/, with no dependencies: three rising bars on indigo.
// Run it only after changing the drawing, then `npm run build:sw`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const INDIGO = [79, 70, 229];
const WHITE = [255, 255, 255];
const AMBER = [251, 191, 36];

const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
};

// Is (x, y), from 0 to 1, inside a rectangle with rounded corners?
const rounded = (x, y, left, top, right, bottom, radius) => {
    const dx = Math.max(left + radius - x, 0, x - (right - radius));
    const dy = Math.max(top + radius - y, 0, y - (bottom - radius));
    return x >= left && x <= right && y >= top && y <= bottom && dx * dx + dy * dy <= radius * radius;
};

// The colour at a point, or null for a transparent corner
const colourAt = (x, y, bleed) => {
    // The drawing stays within a circle of radius 0.4, the safe zone of a maskable icon
    if (rounded(x, y, 0.23, 0.53, 0.37, 0.73, 0.03)) return WHITE;
    if (rounded(x, y, 0.43, 0.43, 0.57, 0.73, 0.03)) return WHITE;
    if (rounded(x, y, 0.63, 0.33, 0.77, 0.73, 0.03)) return WHITE;
    if ((x - 0.3) ** 2 + (y - 0.33) ** 2 <= 0.065 ** 2) return AMBER;
    return bleed || rounded(x, y, 0, 0, 1, 1, 0.2) ? INDIGO : null;
};

const SAMPLES = 4; // per pixel, in each direction, to smooth the edges

const png = (size, bleed) => {
    const rows = [];
    for (let y = 0; y < size; y++) {
        const row = Buffer.alloc(1 + size * 4);
        for (let x = 0; x < size; x++) {
            const sum = [0, 0, 0];
            let covered = 0;
            for (let i = 0; i < SAMPLES * SAMPLES; i++) {
                const colour = colourAt(
                    (x + (i % SAMPLES + 0.5) / SAMPLES) / size,
                    (y + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) / size,
                    bleed
                );
                if (!colour) continue;
                covered++;
                colour.forEach((value, channel) => { sum[channel] += value; });
            }
            if (covered) {
                row.set([...sum.map(value => Math.round(value / covered)), Math.round(255 * covered / SAMPLES ** 2)], 1 + x * 4);
            }
        }
        rows.push(row);
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))
    ]);
};

const folder = new URL('../icons/', import.meta.url);
mkdirSync(folder, { recursive: true });
// iOS and maskable icons are cut to shape by the system, so they fill the whole square
for (const [name, size, bleed] of [
    ['favicon.png', 48, false],
    ['icon-192.png', 192, false],
    ['icon-512.png', 512, false],
    ['maskable-512.png', 512, true],
    ['apple-touch-icon.png', 180, true]
]) {
    writeFileSync(new URL(name, folder), png(size, bleed));
}

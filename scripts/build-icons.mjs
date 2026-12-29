// Draws the app's icons into icons/, with no dependencies: a progress ring with a tick, on black.
// Run it only after changing the drawing, then `npm run build:sw`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const WHITE = [255, 255, 255];
const PURPLE = [129, 140, 248];
const TRACK = [63, 63, 70]; // the part of the ring still to do
const TOP = [39, 39, 42]; // the background goes from this, top left, to BOTTOM
const BOTTOM = [9, 9, 11];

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

// How far (x, y) is from the straight line between two points
const fromLine = (x, y, [x1, y1], [x2, y2]) => {
    const along = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2);
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1));
};

const RADIUS = 0.305;
const HALF = 0.05; // half the ring's thickness
const DONE = 0.8; // how much of the ring is filled, clockwise from the top
const TICK = [[0.372, 0.509], [0.466, 0.603], [0.634, 0.418]];
const END = [0.5 + RADIUS * Math.sin(2 * Math.PI * DONE), 0.5 - RADIUS * Math.cos(2 * Math.PI * DONE)];

// The colour at a point, or null for a transparent corner
const colourAt = (x, y, bleed) => {
    // The drawing stays within a circle of radius 0.4, the safe zone of a maskable icon
    if (fromLine(x, y, TICK[0], TICK[1]) <= 0.044 || fromLine(x, y, TICK[1], TICK[2]) <= 0.044) return WHITE;
    // The filled part has round ends
    if (Math.hypot(x - 0.5, y - 0.5 + RADIUS) <= HALF || Math.hypot(x - END[0], y - END[1]) <= HALF) return PURPLE;
    if (Math.abs(Math.hypot(x - 0.5, y - 0.5) - RADIUS) <= HALF) {
        const turn = (Math.atan2(x - 0.5, 0.5 - y) / (2 * Math.PI) + 1) % 1;
        return turn <= DONE ? PURPLE : TRACK;
    }
    if (!bleed && !rounded(x, y, 0, 0, 1, 1, 0.2)) return null;
    return TOP.map((value, channel) => value + (BOTTOM[channel] - value) * (x + y) / 2);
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

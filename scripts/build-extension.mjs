// Builds the browser extension from extension/ into dist/, with no dependencies.
// The source scripts hold a __GT_CONFIG__ placeholder for the addresses they trust.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';

const SOURCE = new URL('../extension/', import.meta.url);
export const SCRIPTS = ['background.js', 'hook.js', 'connect.js', 'tracker.js'];
const ICON_SIZES = [16, 32, 48, 128];

const trackerPages = (base) => [base, `${base}index.html`];

export const RELEASE = {
    connectOrigin: 'https://connect.bracu.ac.bd',
    gradeSheetPage: '/student/grade-sheet',
    pdfPath: '/api/data/document/grade-sheet-web',
    trackers: trackerPages('https://toi2.github.io/grade_tracker/'),
    maxBytes: 10 * 1024 * 1024
};
export const DEV = {
    ...RELEASE,
    trackers: [...RELEASE.trackers, ...trackerPages('http://localhost:8000/'), ...trackerPages('http://127.0.0.1:8000/')]
};

export const render = (name, config) =>
    readFileSync(new URL(name, SOURCE), 'utf8').replace('__GT_CONFIG__', () => JSON.stringify(config));

// Match patterns carry no port (Firefox does not allow one); the scripts check it
const pattern = (address) => {
    const { protocol, hostname, pathname } = new URL(address);
    return `${protocol}//${hostname}${pathname}*`;
};

export const manifest = (browser, config) => {
    const connect = [pattern(`${config.connectOrigin}/`)];
    const tracker = [...new Set(config.trackers.filter(url => url.endsWith('/')).map(pattern))];
    const icons = Object.fromEntries(ICON_SIZES.map(size => [size, `icons/${size}.png`]));
    return {
        manifest_version: 3,
        // Firefox add-ons are limited to 45 characters, so its name is shorter
        name: browser === 'firefox'
            ? 'Grade Tracker Sync for BRACU (unofficial)'
            : 'Grade Tracker Sync for BRACU Connect (unofficial)',
        short_name: 'Grade Sync',
        version: '1.0.0',
        description: 'Sends your Connect grade sheet to the Grade Tracker when you ask. Not a BRAC University product.',
        icons,
        permissions: ['storage'],
        background: browser === 'firefox' ? { scripts: ['background.js'] } : { service_worker: 'background.js' },
        content_scripts: [
            { matches: connect, js: ['hook.js'], run_at: 'document_start', world: 'MAIN' },
            { matches: connect, js: ['connect.js'], run_at: 'document_start' },
            { matches: tracker, js: ['tracker.js'], run_at: 'document_idle' }
        ],
        ...(browser === 'firefox'
            ? {
                browser_specific_settings: {
                    gecko: {
                        id: 'grade-tracker-sync@toi2.github.io',
                        strict_min_version: '128.0',
                        data_collection_permissions: { required: ['none'] }
                    }
                }
            }
            : { minimum_chrome_version: '111' })
    };
};

// ---- Icons: a white down arrow into a tray, on indigo ----

const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
};

const icon = (size) => {
    const inside = (x, y) =>
        (x > 0.43 && x < 0.57 && y > 0.16 && y < 0.5) || // shaft
        (y >= 0.45 && y < 0.67 && Math.abs(x - 0.5) < 0.67 - y) || // head
        (y > 0.72 && y < 0.82 && x > 0.22 && x < 0.78); // tray
    const rows = [];
    for (let y = 0; y < size; y++) {
        const row = Buffer.alloc(1 + size * 4);
        for (let x = 0; x < size; x++) {
            const white = inside((x + 0.5) / size, (y + 0.5) / size);
            row.set(white ? [255, 255, 255, 255] : [79, 70, 229, 255], 1 + x * 4);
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

// ---- A minimal zip, with a fixed date so the same source gives the same file ----

const zip = (files) => {
    const parts = [];
    const directory = [];
    let offset = 0;
    for (const [name, content] of files) {
        const path = Buffer.from(name);
        const packed = deflateRawSync(content);
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0); // version needed
        common.writeUInt16LE(8, 4); // deflate
        common.writeUInt16LE(0x21, 8); // 1 January 1980
        common.writeUInt32LE(crc32(content), 10);
        common.writeUInt32LE(packed.length, 14);
        common.writeUInt32LE(content.length, 18);
        common.writeUInt16LE(path.length, 22);
        const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, path, packed]);
        const entry = Buffer.alloc(46);
        entry.write('PK\x01\x02', 0);
        entry.writeUInt16LE(20, 4);
        common.copy(entry, 6);
        entry.writeUInt32LE(offset, 42);
        directory.push(Buffer.concat([entry, path]));
        parts.push(local);
        offset += local.length;
    }
    const central = Buffer.concat(directory);
    const end = Buffer.alloc(22);
    end.write('PK\x05\x06', 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(central.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, central, end]);
};

export const build = (folder, browser, config) => {
    const files = [
        ['manifest.json', Buffer.from(`${JSON.stringify(manifest(browser, config), null, 2)}\n`)],
        ...SCRIPTS.map(name => [name, Buffer.from(render(name, config))]),
        ...ICON_SIZES.map(size => [`icons/${size}.png`, icon(size)])
    ];
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(join(folder, 'icons'), { recursive: true });
    files.forEach(([name, content]) => writeFileSync(join(folder, name), content));
    return files;
};

export const buildAll = (dist) => {
    for (const browser of ['firefox', 'chrome']) {
        const files = build(join(dist, browser), browser, RELEASE);
        writeFileSync(join(dist, `grade-tracker-sync-${browser}.zip`), zip(files));
        build(join(dist, `${browser}-dev`), browser, DEV);
    }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const dist = fileURLToPath(new URL('../dist', import.meta.url));
    buildAll(dist);
    console.log(`Built into ${dist}`);
}

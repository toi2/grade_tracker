// Writes the files to keep offline, with their hashes, into sw.js. The cache is named after
// all of them and the worker's own code, so any change makes a new cache.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const PAGES = ['index.html', 'manifest.webmanifest', 'styles.css'];
// Everything in these is kept, so a new file cannot be forgotten
const FOLDERS = ['css', 'icons', 'js', 'vendor'];
const NOT_SERVED = /(^|\/)(\.[^/]*|LICENSE)$|\.(md|txt|input\.css)$/;
const BLOCK = /(\/\/ build:sw start\n)[\s\S]*?(\/\/ build:sw end\n)/;

export const precacheFiles = () => [
    ...PAGES,
    ...FOLDERS.flatMap(folder => readdirSync(new URL(`${folder}/`, ROOT), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(fileURLToPath(ROOT), join(entry.parentPath, entry.name)).replaceAll('\\', '/')))
        .filter(path => !NOT_SERVED.test(path))
].sort();

const sha256 = data => createHash('sha256').update(data).digest('base64');

// sw.js as it should be, given its current text
export const buildServiceWorker = (source) => {
    const files = precacheFiles().map(path => [path, `sha256-${sha256(readFileSync(new URL(path, ROOT)))}`]);
    const code = source.replace(BLOCK, '$1$2');
    const name = createHash('sha256').update(JSON.stringify([code, files])).digest('hex').slice(0, 16);
    const lines = files.map(([path, hash]) => `    '${path}': '${hash}'`).join(',\n');
    return code.replace(BLOCK, `$1const CACHE = 'grade-tracker-shell-${name}';\nconst FILES = {\n${lines}\n};\n$2`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const file = new URL('sw.js', ROOT);
    writeFileSync(file, buildServiceWorker(readFileSync(file, 'utf8')));
    const size = precacheFiles().reduce((sum, path) => sum + readFileSync(new URL(path, ROOT)).length, 0);
    console.log(`sw.js: ${precacheFiles().length} files, ${(size / 1024 / 1024).toFixed(2)} MiB to download`);
}

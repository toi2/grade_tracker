// What chat apps and search engines read when the link is shared
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
const { document } = new JSDOM(readFileSync(new URL('index.html', root), 'utf8')).window;
const meta = name => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.content;
const SITE = 'https://toi2.github.io/grade_tracker/';

test('the head describes the page for a link preview', () => {
    assert.equal(document.title, 'Interactive Grade Tracker');
    assert.equal(meta('og:title'), 'Grade Tracker for BRACU students');
    assert.ok(meta('description'));
    assert.equal(meta('og:description'), meta('description'));
    assert.equal(meta('og:type'), 'website');
    assert.equal(meta('og:url'), SITE);
    assert.equal(meta('og:image'), `${SITE}docs/link-preview.png`);
    assert.ok(meta('og:image:alt'));
    assert.equal(meta('twitter:card'), 'summary_large_image');
});

test('the preview image is 1200 by 630 and small enough for chat apps', () => {
    const png = readFileSync(new URL('docs/link-preview.png', root));
    assert.equal(png.toString('latin1', 1, 4), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
    assert.deepEqual([meta('og:image:width'), meta('og:image:height')], ['1200', '630']);
    assert.ok(png.length < 300 * 1024, `${png.length} bytes`);
});

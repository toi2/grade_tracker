import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BACKUP_KEY, createStore, exportText, MESSAGES, NewerVersionError, parseData, STORAGE_KEY, UNREADABLE_KEY
} from '../js/store.js';
import { GRADE_SCALE } from '../js/grades.js';

const fakeStorage = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return {
        data,
        failOn: null,
        getItem: key => data.has(key) ? data.get(key) : null,
        setItem(key, value) {
            if (this.failOn && this.failOn(key)) throw new Error('QuotaExceededError');
            data.set(key, String(value));
        }
    };
};

const V1 = '[ {"name":"Fall 2025","courses":[{"name":"A","credits":3,"components":[{"name":"Final","score":"45","outOf":"","weight":"50"}],"manualCGPA":""},{"name":"Q","credits":"3","components":[],"manualCGPA":"3.0"}]} ]';
const semesters = () => parseData(V1).semesters;

test('version 1 is migrated: mode, bonus marks, blank outOf, strings', () => {
    const [a, q] = semesters()[0].courses;
    assert.equal(a.mode, 'detailed');
    assert.equal(q.mode, 'quick');
    assert.equal(a.bonusMarks, '0');
    assert.equal(a.credits, '3');
    assert.equal(a.components[0].outOf, '50');
    assert.deepEqual(q.components, []);
});

test('version 2 keeps a blank outOf blank and keeps the saved mode', () => {
    const doc = { version: 2, semesters: [{ name: 's', courses: [{ name: 'c', credits: '3', components: [{ name: '', score: '1', outOf: '', weight: '10' }], manualCGPA: '2', bonusMarks: '1', mode: 'detailed' }] }] };
    assert.deepEqual(parseData(JSON.stringify(doc)).semesters, doc.semesters);
});

test('export writes version 2, without ids, and reads back the same', () => {
    const state = semesters();
    state[0].id = 'semester-1';
    state[0].courses[0].id = 'course-1';
    state[0].courses[0].components[0].id = 'component-1';
    const text = exportText(state);
    assert.equal(JSON.parse(text).version, 2);
    assert.ok(!text.includes('"id"'));
    assert.deepEqual(parseData(text).semesters, semesters());
});

test('bad data throws', () => {
    for (const bad of ['oops', '{}', 'null', '5', '"x"', '[null]', '[{"name":"X"}]', '[{"name":"a","courses":[{"components":[3]}]}]',
        '[{"courses":[{"name":{}}]}]', '{"version":2}', '{"version":1,"semesters":[]}', '{"semesters":[]}']) {
        assert.throws(() => parseData(bad), undefined, bad);
    }
    assert.throws(() => parseData('{"version":4,"semesters":[]}'), NewerVersionError);
});

test('loading does not write; the first save backs up the raw version 1 text once', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: V1 });
    const store = createStore(storage);
    const loaded = store.load();
    assert.equal(loaded.error, null);
    assert.equal(storage.data.get(STORAGE_KEY), V1);
    assert.equal(storage.data.size, 1);

    assert.ok(store.save(loaded.semesters).ok);
    assert.equal(storage.data.get(BACKUP_KEY), V1);
    assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).version, 2);
    store.save([]);
    assert.equal(storage.data.get(BACKUP_KEY), V1);
});

test('an existing backup is not overwritten', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: V1, [BACKUP_KEY]: 'first' });
    createStore(storage).save([]);
    assert.equal(storage.data.get(BACKUP_KEY), 'first');
});

test('if the backup cannot be written, the version 1 data is not overwritten', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: V1 });
    storage.failOn = key => key === BACKUP_KEY;
    assert.deepEqual(createStore(storage).save([]), { ok: false, message: MESSAGES.saveFailed });
    assert.equal(storage.data.get(STORAGE_KEY), V1);
});

test('unreadable data is copied aside', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: '[{"name":"X"}]' });
    const loaded = createStore(storage).load();
    assert.deepEqual(loaded, { semesters: [], scale: GRADE_SCALE, error: MESSAGES.unreadable });
    assert.equal(storage.data.get(UNREADABLE_KEY), '[{"name":"X"}]');
});

test('unreadable data that cannot be copied is never overwritten', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: 'oops' });
    storage.failOn = key => key === UNREADABLE_KEY;
    const store = createStore(storage);
    assert.equal(store.load().error, MESSAGES.unreadableNotCopied);
    assert.equal(store.save([]).ok, false);
    assert.equal(storage.data.get(STORAGE_KEY), 'oops');
});

test('newer version is refused and never overwritten', () => {
    const newer = '{"version":4,"semesters":[],"extra":1}';
    const storage = fakeStorage({ [STORAGE_KEY]: newer });
    const store = createStore(storage);
    assert.equal(store.load().error, MESSAGES.newer);
    assert.deepEqual(store.save([]), { ok: false, message: MESSAGES.newer });
    assert.equal(storage.data.get(STORAGE_KEY), newer);
    assert.equal(storage.data.size, 1);
});

test('newer data written after loading (another tab) is not overwritten', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.load();
    storage.data.set(STORAGE_KEY, '{"version":4}');
    assert.equal(store.save([]).ok, false);
    assert.equal(storage.data.get(STORAGE_KEY), '{"version":4}');
});

test('full storage returns a message instead of throwing', () => {
    const storage = fakeStorage();
    storage.failOn = () => true;
    assert.deepEqual(createStore(storage).save([]), { ok: false, message: MESSAGES.saveFailed });
});

test('blocked storage: load and save report it', () => {
    for (const storage of [null, { getItem() { throw new Error('SecurityError'); } }]) {
        const store = createStore(storage);
        assert.deepEqual(store.load(), { semesters: [], scale: GRADE_SCALE, error: MESSAGES.blocked });
        assert.deepEqual(store.save([]), { ok: false, message: MESSAGES.blocked });
    }
});

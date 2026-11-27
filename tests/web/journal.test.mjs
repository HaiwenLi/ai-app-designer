// The journal of the pending records in Node (Task 29): the key it keeps them under, the clear
// of a successful save, and the fingerprint rule that ignores a journal of other bytes.
// journal.mjs and session.mjs touch no DOM, so the conventions test them here, in Node, with
// the storage injected - nothing here needs a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { createSession } from '../../src/web/session.mjs';
import { fixtureBytes, sha256Hex } from '../helpers/env.mjs';
import { journalKey, readJournal, writeJournal, clearJournal } from '../../src/web/journal.mjs';

// A storage with the three methods of localStorage, over a Map: what the tests inject instead
// of a browser's localStorage.
function memoryStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: (key) => map.delete(key),
        size: () => map.size,
    };
}

// The absolute path of a file as an open answer would carry it, built at run time - no path of
// a machine stands in this file's source.
function openedPath(name) {
    return path.join(os.tmpdir(), name);
}

const A_POSITION = [350, 300, 80, 22];
const A_MOVED = [360, 310, 80, 22];

// The session with canvas_app.m open under an absolute path, and one edit made in it, so that
// the pending records are what a journal stores.
async function editedSession(name) {
    const bytes = await fixtureBytes('canvas_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'canvas_app.m',
        path: openedPath(name),
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    const answer = session.applyEdit({ kind: 'setPosition', control: 'A', value: A_MOVED });
    assert.deepEqual(answer, { ok: true });
    return { session, bytes };
}

test('the journal key is made from the absolute path and the fingerprint', async () => {
    const storage = memoryStorage();
    const filePath = openedPath('journal-key-app.m');
    const fingerprint = sha256Hex(Buffer.from('the bytes as opened', 'utf8')).toLowerCase();

    // The key names the journal, the path and the fingerprint, in that order.
    assert.equal(journalKey(filePath, fingerprint), `journal:${filePath}:${fingerprint}`);

    // A record written under the key of a path and a fingerprint is read back under the same
    // key, and under no other.
    const records = [{ kind: 'setPosition', control: 'A', prop: 'Position', value: A_MOVED }];
    writeJournal(storage, journalKey(filePath, fingerprint), records);
    assert.deepEqual(readJournal(storage, journalKey(filePath, fingerprint)), records);
    assert.equal(readJournal(storage, journalKey(openedPath('other-app.m'), fingerprint)), null);
    assert.equal(readJournal(storage, journalKey(filePath, 'a'.repeat(64))), null);

    // A storage of null keeps no journal: nothing is read, nothing written.
    assert.equal(readJournal(null, journalKey(filePath, fingerprint)), null);
    assert.equal(writeJournal(null, journalKey(filePath, fingerprint), records), false);
});

test('a successful save clears the journal', async () => {
    const storage = memoryStorage();
    const { session } = await editedSession('journal-save-app.m');

    // After the edit the records stand in the storage under the key of the file as opened.
    const key = journalKey(session.opened.path, session.opened.sha256);
    writeJournal(storage, key, session.pendingEdits());
    assert.deepEqual(readJournal(storage, key),
        [{ kind: 'setPosition', control: 'A', prop: 'Position', value: A_MOVED }]);

    // The first successful save removes them: the storage holds nothing under the key, and the
    // read of the key answers null.
    clearJournal(storage, key);
    assert.equal(storage.getItem(key), null);
    assert.equal(readJournal(storage, key), null);
});

test('a journal whose fingerprint does not match is ignored', async () => {
    const storage = memoryStorage();
    const { session, bytes } = await editedSession('journal-fp-app.m');

    // The journal stands under the fingerprint of the file as it was opened.
    const key = journalKey(session.opened.path, session.opened.sha256);
    writeJournal(storage, key, session.pendingEdits());

    // The file on disk has other bytes now: the key of the path and the NEW fingerprint names
    // no journal, so an open of the changed file offers nothing and applies nothing. The
    // journal of the old bytes is left as it stands.
    const changedBytes = Buffer.from(bytes).toString('utf8')
        .replace('app.B.Text = \'B\';', 'app.B.Text = \'changed on disk\';');
    const otherKey = journalKey(session.opened.path, sha256Hex(changedBytes).toLowerCase());
    assert.notEqual(otherKey, key);
    assert.equal(readJournal(storage, otherKey), null);
    assert.notEqual(storage.getItem(key), null);
    assert.deepEqual(readJournal(storage, key),
        [{ kind: 'setPosition', control: 'A', prop: 'Position', value: A_MOVED }]);
});

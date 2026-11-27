// The session in Node (Task 22): the history it keeps over the edits, the records it keeps of
// them, and what a save, an open and a revert do to both. session.mjs touches no DOM, so the
// conventions test it here, in Node, on the bytes of canvas_app.m - nothing here needs a gesture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { fixtureBytes, sha256Hex } from '../helpers/env.mjs';

// The session with canvas_app.m open, as the server hands it over: the id, the name, the bytes
// and the hash of the file. The hash is the one sha256Hex answers, in lower case - the case the
// server's own fingerprint carries, and the case planSave compares with.
async function openedSession() {
    const bytes = await fixtureBytes('canvas_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'canvas_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return { session, bytes };
}

// The rectangle of the control NAME, as state().controls holds it.
function rectOf(state, name) {
    return state.controls.find((control) => control.name === name).rect;
}

test('revert throws every record away, and the history with them', async () => {
    const { session } = await openedSession();

    session.applyEdit({ kind: 'setPosition', control: 'A', value: [360, 300, 80, 22] });
    session.applyEdit({ kind: 'setPosition', control: 'B', value: [360, 250, 80, 22] });
    let state = session.state();
    assert.equal(state.dirty, true);
    assert.equal(state.canUndo, true);

    session.revert();
    state = session.state();
    assert.equal(state.dirty, false);
    assert.equal(state.canUndo, false);
    assert.equal(state.canRedo, false);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.deepEqual(rectOf(state, 'B'), [350, 250, 80, 22]);
});

test('a save keeps the history, and an undo after it is a new record', async () => {
    const { session } = await openedSession();

    session.applyEdit({ kind: 'setPosition', control: 'A', value: [360, 300, 80, 22] });
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);
    session.markSaved(plan.bytes, session.opened.sha256, new Date(0));

    let state = session.state();
    assert.equal(state.dirty, false);
    assert.equal(state.canUndo, true);

    assert.deepEqual(session.undo(), { ok: true });
    state = session.state();
    assert.equal(state.dirty, true);

    assert.deepEqual(session.redo(), { ok: true });
    state = session.state();
    assert.equal(state.dirty, false);
});

test('open clears what the last file left', async () => {
    const { session, bytes } = await openedSession();

    session.applyEdit({ kind: 'setPosition', control: 'A', value: [360, 300, 80, 22] });
    const plan = await session.planSave(session.opened.sha256);
    session.markSaved(plan.bytes, session.opened.sha256, new Date(0));

    session.open({
        id: 'f1',
        name: 'canvas_app.m',
        bytes,
        sha256: session.opened.sha256,
    });

    const state = session.state();
    assert.equal(state.dirty, false);
    assert.equal(state.saveTime, null);
    assert.equal(state.canUndo, false);
    assert.equal(state.canRedo, false);
    assert.equal(state.zoom, 1);
});

test('add callback is queued through apply edit', async () => {
    const bytes = await fixtureBytes('mini_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'mini_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });

    const answer = session.applyEdit({
        kind: 'addCallback',
        control: 'NotesArea',
        prop: 'ValueChangedFcn',
    });
    assert.deepEqual(answer, { ok: true });
    const state = session.state();
    assert.equal(state.dirty, true);
    assert.equal(session.pending.size, 1);
    const op = [...session.pending.values()][0];
    assert.equal(op.kind, 'addCallback');
    assert.equal(op.method, 'NotesAreaValueChanged');
});

test('an edit that changes nothing makes no step', async () => {
    const { session } = await openedSession();

    const answer = session.applyEdit({ kind: 'setPosition', control: 'A', value: [350, 300, 80, 22] });
    assert.deepEqual(answer, { ok: true });
    assert.equal(session.state().canUndo, false);
    assert.equal(session.state().dirty, false);
});

test('toggle answers the selection as it stands, as a copy', async () => {
    const { session } = await openedSession();
    const version = session.version;

    const first = session.toggle('A');
    assert.deepEqual(first, ['A']);
    assert.deepEqual(session.state().selection, ['A']);

    first.push('B');
    assert.deepEqual(session.state().selection, ['A']);

    assert.deepEqual(session.toggle('B'), ['A', 'B']);
    assert.deepEqual(session.toggle('A'), ['B']);
    assert.equal(session.version, version);
});

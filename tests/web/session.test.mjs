// The session in Node (Task 22): the history it keeps over the edits, the records it keeps of
// them, and what a save, an open and a revert do to both. session.mjs touches no DOM, so the
// conventions test it here, in Node, on the bytes of canvas_app.m - nothing here needs a gesture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { positionOf } from '../../src/core/rectsOf.mjs';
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

// ===========================================================================
// The draft of a placed control (Task 37b). The page plans the operation with the core's
// makeAddControl and hands it to the session as an edit of its own kind; every later edit of
// the draft folds into that one operation, and the journal carries the operation itself.

// The operation makeAddControl plans for a button dropped on the app root at [90, 71].
const PLACED = {
    kind: 'addControl',
    parent: '',
    position: [40, 60, 100, 22],
    components: [{
        name: 'Button',
        type: 'uibutton',
        variant: 'push',
        props: [{ name: 'Text', value: "'Button'" }],
    }],
};

test('a move and a text edit of a draft fold into its addControl record', async () => {
    const { session } = await openedSession();

    assert.deepEqual(session.applyEdit({ ...PLACED }), { ok: true });
    assert.equal(session.pending.size, 1);
    assert.equal(session.state().dirty, true);
    assert.deepEqual(session.pendingEdits().map((edit) => edit.kind), ['addControl']);

    // the draft is an ordinary control to current()
    const draft = session.current().controls.find((control) => control.name === 'Button');
    assert.equal(draft.type, 'uibutton');
    assert.deepEqual(positionOf(draft), [40, 60, 100, 22]);

    // a drag's setPosition folds: no setPosition record joins the pending list
    assert.deepEqual(session.applyEdit({
        kind: 'setPosition', control: 'Button', value: [70, 90, 100, 22],
    }), { ok: true });
    assert.equal(session.pending.size, 1);
    assert.deepEqual([...session.pending.values()][0].position, [70, 90, 100, 22]);

    // the inspector's setProperty folds into the operation's property list
    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: 'Button', prop: 'Text', value: "'Placed'",
    }), { ok: true });
    assert.equal(session.pending.size, 1);
    const op = [...session.pending.values()][0];
    assert.deepEqual(op.components[0].props, [{ name: 'Text', value: "'Placed'" }]);
    assert.equal(session.pendingEdits().filter((edit) => edit.kind === 'setPosition'
        || edit.kind === 'setProperty').length, 0);
    assert.deepEqual(positionOf(session.current().controls.find((c) => c.name === 'Button')),
        [70, 90, 100, 22]);
});

test('the fold takes one step of the history: undo restores the draft through the same path', async () => {
    const { session } = await openedSession();

    session.applyEdit({ ...PLACED });
    assert.equal(session.state().canUndo, false);       // the placement itself makes no step

    session.applyEdit({ kind: 'setPosition', control: 'Button', value: [70, 90, 100, 22] });
    session.applyEdit({ kind: 'setProperty', control: 'Button', prop: 'Text', value: "'Placed'" });
    assert.equal(session.state().canUndo, true);

    assert.deepEqual(session.undo(), { ok: true });     // the text edit back
    let op = [...session.pending.values()][0];
    assert.deepEqual(op.components[0].props, [{ name: 'Text', value: "'Button'" }]);
    assert.equal(session.pending.size, 1);              // the draft itself remains

    assert.deepEqual(session.undo(), { ok: true });     // the move back
    op = [...session.pending.values()][0];
    assert.deepEqual(op.position, [40, 60, 100, 22]);
    assert.equal(session.pending.size, 1);

    assert.deepEqual(session.redo(), { ok: true });     // the move made again, through the fold
    op = [...session.pending.values()][0];
    assert.deepEqual(op.position, [70, 90, 100, 22]);
});

test('the journal carries the addControl op and round-trips it through applyEdits', async () => {
    const { session, bytes } = await openedSession();
    session.applyEdit({ ...PLACED });
    session.applyEdit({ kind: 'setPosition', control: 'Button', value: [70, 90, 100, 22] });

    const records = JSON.parse(JSON.stringify(session.pendingEdits()));
    assert.equal(records.length, 1);
    assert.equal(records[0].kind, 'addControl');

    const fresh = createSession();
    fresh.open({ id: 'f1', name: 'canvas_app.m', bytes, sha256: session.opened.sha256 });
    assert.deepEqual(fresh.applyEdits(records), { ok: true });
    assert.equal(fresh.pending.size, 1);
    const op = [...fresh.pending.values()][0];
    assert.deepEqual(op, { ...PLACED, position: [70, 90, 100, 22] });
    assert.deepEqual(fresh.pendingEdits(), records);

    const draft = fresh.current().controls.find((control) => control.name === 'Button');
    assert.equal(draft.type, 'uibutton');
    assert.deepEqual(positionOf(draft), [70, 90, 100, 22]);
});

// ===========================================================================
// The local containers' edits (cross-review fixes over Task 4): the undo of a spliced pair
// edit goes back through the pair's own bytes, and a second splice of the same creation
// line refuses until the first edit is applied - with the fixture local_grid_app.m, the
// same way the core tests of the splice read it.
async function openedLocalSession() {
    const bytes = await fixtureBytes('local_grid_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'local_grid_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return { session, bytes };
}

// The line of the model that carries TEXT, or the one that carries FIRST when the edit has
// gone in - the pins read their lines by their bytes, never by a hardcoded number.
function lineWith(session, text) {
    const lines = session.current().lines;
    const at = lines.findIndex((line) => line.includes(text));
    return at < 0 ? null : lines[at];
}

test('undo of a spliced pair edit restores the creation line and drops the record', async () => {
    const { session } = await openedLocalSession();

    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: '$titleLbl', prop: 'Text', value: "'Renamed'",
    }), { ok: true });
    assert.equal(lineWith(session, 'titleLbl = uilabel(gMain'), "            titleLbl = uilabel(gMain, 'Text', 'Renamed');");

    assert.deepEqual(session.undo(), { ok: true });
    assert.equal(lineWith(session, 'titleLbl = uilabel(gMain'), "            titleLbl = uilabel(gMain, 'Text', 'Title');",
        'the paired bytes are the undo\'s before-value');
    assert.equal(session.pending.size, 0, 'nothing stays pending');
    assert.equal(session.state().dirty, false);
});

test('undo of an assignment-backed edit still restores its line', async () => {
    const { session } = await openedLocalSession();

    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: '$titleLbl', prop: 'Layout.Row', value: '2',
    }), { ok: true });
    assert.deepEqual(session.undo(), { ok: true });
    assert.equal(lineWith(session, 'titleLbl.Layout.Row'), '            titleLbl.Layout.Row = 1;');
    assert.equal(session.pending.size, 0);
    assert.equal(session.state().dirty, false);
});

test('a second splice of the same creation line refuses until the first is applied', async () => {
    const { session } = await openedLocalSession();

    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: '$choice', prop: 'Value', value: "'z'",
    }), { ok: true });
    const second = session.applyEdit({
        kind: 'setProperty', control: '$choice', prop: 'Items', value: "{'a', 'c'}",
    });
    assert.equal(second.ok, false, 'the second splice of the creation line refuses');
    assert.match(second.why, /same creation line/);
    assert.equal(lineWith(session, 'choice = uidropdown('),
        "            choice = uidropdown(gMain, 'Items', {'a', 'b'}, 'Value', 'z');",
        'the refused edit changed nothing, the first splice stands');
    assert.equal(session.pending.size, 1);

    // the apply flow unblocks it: the save lands the first splice, and the second edit
    // then goes through the now-saved line
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);
    session.markSaved(plan.bytes, session.opened.sha256, new Date(0));
    assert.equal(session.pending.size, 0);
    const again = session.applyEdit({
        kind: 'setProperty', control: '$choice', prop: 'Items', value: "{'a', 'c'}",
    });
    assert.equal(again.ok, true, `the follow-up edit succeeds: ${again.why}`);
    assert.equal(lineWith(session, 'choice = uidropdown('),
        "            choice = uidropdown(gMain, 'Items', {'a', 'c'}, 'Value', 'z');",
        'both splices stand on the saved line');
});

test('two pending edits on different lines do not interfere', async () => {
    const { session } = await openedLocalSession();

    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: '$gMain', prop: 'RowHeight', value: "{40, '1x'}",
    }), { ok: true });
    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: '$gMain', prop: 'Padding', value: '16',
    }), { ok: true });
    assert.equal(session.pending.size, 2);
    assert.equal(lineWith(session, 'gMain.RowHeight = {40'), "            gMain.RowHeight = {40, '1x'};");
    assert.equal(lineWith(session, 'gMain.Padding'), '            gMain.Padding = 16;');
});

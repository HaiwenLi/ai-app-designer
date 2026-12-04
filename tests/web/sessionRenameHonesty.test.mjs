// G2C2 / F7 (ruling C3): the rename's four honesties. On success the selection moves
// from -> to; the hold check is the delete trio - a pending delete, reparent OR reorder of
// FROM refuses with the standing structural words (the replay would silently skip the
// record a name-keyed migration never re-keys); the trial composes the SAME order that is
// stored (the rename before the non-rename records); and applyOne's
// leavesPropertyAsOpened reads modelForPlanning - the renamed model - not opened.model.
// On the base commit the selection does not move, only a pending delete holds, and the
// leaves check reads opened.model: those pins were proven RED at b67bd7f. session.mjs is
// DOM-free, so the whole trio is pinned here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { fixtureBytes, sha256Hex } from '../helpers/env.mjs';

async function openedSession() {
    const bytes = await fixtureBytes('canvas_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'canvas_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return session;
}

test('a successful rename moves the selection from -> to', async () => {
    const session = await openedSession();
    session.select(['B']);
    const answer = session.renameControl('B', 'B2');
    assert.equal(answer.ok, true, answer.why);
    assert.deepEqual(session.state().selection, ['B2'],
        'the selection follows the renamed control');
});

test('a pending reparent of FROM refuses the rename', async () => {
    const session = await openedSession();
    const moved = session.reparentControl('B', 'Panel');
    assert.equal(moved.ok, true, moved.why);
    const answer = session.renameControl('B', 'B2');
    assert.equal(answer.ok, false, 'the rename must refuse: the replay would skip the reparent');
    assert.equal(answer.why, '该控件在待定的移动中');
});

test('a pending reorder of FROM refuses the rename', async () => {
    const session = await openedSession();
    const reordered = session.reorderControl('B', 'backward');
    assert.equal(reordered.ok, true, reordered.why);
    const answer = session.renameControl('B', 'B2');
    assert.equal(answer.ok, false, 'the rename must refuse: the replay would skip the reorder');
    assert.equal(answer.why, '该控件在待定的排序中');
});

test('a pending delete of FROM still refuses the rename', async () => {
    const session = await openedSession();
    const deleted = session.deleteControl(['B']);
    assert.equal(deleted.ok, true, deleted.why);
    const answer = session.renameControl('B', 'B2');
    assert.equal(answer.ok, false);
    assert.equal(answer.why, '该控件在待定的删除中');
});

test('the stored order is the trialed order: the rename first, the records after', async () => {
    const session = await openedSession();
    const sha256 = session.opened.sha256;

    // a draft (a pending addControl that inserts lines) and a property record on B
    const placed = session.applyEdit({
        kind: 'addControl',
        parent: '',
        position: [500, 500, 80, 22],
        components: [{ name: 'NewButton', type: 'uibutton', variant: '', props: [] }],
    });
    assert.equal(placed.ok, true, placed.why);
    const edited = session.applyEdit({
        kind: 'setProperty', control: 'B', prop: 'Text', value: "'changed'",
    });
    assert.equal(edited.ok, true, edited.why);

    const answer = session.renameControl('B', 'B2');
    assert.equal(answer.ok, true, answer.why);

    // the stored composition: the rename leads, the re-keyed record follows, the draft stays
    const keys = [...session.pending.keys()];
    assert.equal(keys[0], 'rename:B', 'the rename stands before the non-rename records');
    assert.ok(keys.includes('B2:Text'), 'the record was re-keyed onto the new name');
    assert.ok(keys.includes('addControl:NewButton'), 'the draft stayed');

    // the same composition replays at the save: every op applies
    const plan = await session.planSave(sha256);
    assert.equal(plan.ok, true, `the save replays cleanly: ${plan.problems.join('; ')}`);
    const text = Buffer.from(plan.bytes).toString('utf8');
    assert.ok(text.includes("app.B2.Text = 'changed';"), text);
    assert.ok(text.includes('app.NewButton = uibutton(app.UIFigure);'), text);
});

test("applyOne's leaves-as-opened check reads the renamed model", async () => {
    const session = await openedSession();
    const answer0 = session.renameControl('B', 'B2');
    assert.equal(answer0.ok, true, answer0.why);

    // the rename wrote `app.B2.Text = 'B';` (the string is data and keeps its value): on
    // the renamed model the property stands as opened, so the edit adds no record - there
    // is nothing to save beyond the rename. On opened.model the control B2 does not exist
    // and the check would store a redundant record.
    const answer = session.applyEdit({
        kind: 'setProperty', control: 'B2', prop: 'Text', value: "'B'",
    });
    assert.equal(answer.ok, true, answer.why);
    assert.equal(session.pending.has('B2:Text'), false,
        'the edit leaves the property as the renamed model holds it');
    assert.equal(session.pending.size, 1, 'only the rename itself stays pending');
});

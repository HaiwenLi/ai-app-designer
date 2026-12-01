// Bug 3 regression: a property edit planned after a pending rename must not be shifted twice.
// Place a control (a pending addControl that inserts lines), rename an existing control, then
// change the renamed control's text: the setProperty is planned on a model whose line numbers
// count the pending inserts, and replay starts again from the opened file - the earlier
// line-moving operation must shift it once, not twice. On the base commit the edit is refused
// ("the line on disk no longer matches what the operation expects") and the saved text keeps
// the old value. A pending rename with no earlier line-moving op keeps working.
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

async function savedText(session, sha256) {
    const plan = await session.planSave(sha256);
    assert.equal(plan.ok, true, `save has problems: ${plan.problems.join('; ')}`);
    return Buffer.from(plan.bytes).toString('utf8');
}

test('place a control, rename an existing control, then change the renamed control\'s text', async () => {
    const session = await openedSession();
    const sha256 = session.opened.sha256;

    // 1. place a control: a pending addControl whose block inserts lines
    const placed = session.applyEdit({
        kind: 'addControl',
        parent: '',
        position: [500, 500, 80, 22],
        components: [{ name: 'NewButton', type: 'uibutton', variant: '', props: [] }],
    });
    assert.equal(placed.ok, true, placed.why);

    // 2. rename an existing control
    const renamed = session.renameControl('B', 'B2');
    assert.equal(renamed.ok, true, renamed.why);

    // 3. change the renamed control's text
    const edited = session.applyEdit({
        kind: 'setProperty', control: 'B2', prop: 'Text', value: "'changed'",
    });
    assert.equal(edited.ok, true, `the text change was refused: ${edited.why}`);

    // the later save contains the new text
    const text = await savedText(session, sha256);
    assert.ok(text.includes("app.B2.Text = 'changed';"), text);
    assert.ok(!text.includes("app.B2.Text = 'B';"), text);
    // the placed control is still there
    assert.ok(text.includes('app.NewButton = uibutton(app.UIFigure);'), text);
});

test('rename-then-edit with no earlier line-moving op still applies', async () => {
    const session = await openedSession();
    const sha256 = session.opened.sha256;

    const renamed = session.renameControl('B', 'B2');
    assert.equal(renamed.ok, true, renamed.why);
    const edited = session.applyEdit({
        kind: 'setProperty', control: 'B2', prop: 'Text', value: "'changed'",
    });
    assert.equal(edited.ok, true, `the text change was refused: ${edited.why}`);

    const text = await savedText(session, sha256);
    assert.ok(text.includes("app.B2.Text = 'changed';"), text);
});

// Bug fix 2026-11-30 (cursor's defect 3): a property edit planned after a pending rename
// was planned on current() - the model every pending operation replays to - so its line
// already counted the pending inserts, and the full replay shifted it a second time: the
// expect check failed and the edit was refused (place a control, rename an existing
// control, then change the renamed control's text). The planning model is now the
// renames-only replay: a rename moves no line, so the model knows the new name on the
// opened file's line numbers, and the full replay shifts the edit's line once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { literalOf } from '../../src/core/rectsOf.mjs';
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

// The placed control of the session tests: its declaration and creation inserts move
// every later line of the file.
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

test('a text edit planned after a pending rename and a pending insert lands once', async () => {
    const session = await openedSession();

    assert.deepEqual(session.applyEdit({ ...PLACED }), { ok: true });
    assert.deepEqual(session.applyEdit({ kind: 'renameControl', from: 'A', to: 'Z' }), { ok: true });

    // the text of the renamed control, planned after both: it must apply, and the save
    // the pending set replays must carry it
    const answer = session.applyEdit({
        kind: 'setProperty', control: 'Z', prop: 'Text', value: "'renamed'",
    });
    assert.equal(answer.ok, true, answer.ok === false ? answer.why : '');

    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);
    const text = Buffer.from(plan.bytes).toString('utf8');
    assert.ok(text.includes("app.Z.Text = 'renamed';"),
        'the save carries the renamed control new text');
});

test('a rename-then-edit with no earlier line-moving pending op still lands', async () => {
    const session = await openedSession();

    assert.deepEqual(session.applyEdit({ kind: 'renameControl', from: 'A', to: 'Z' }), { ok: true });
    const answer = session.applyEdit({
        kind: 'setProperty', control: 'Z', prop: 'Text', value: "'renamed'",
    });
    assert.equal(answer.ok, true, answer.ok === false ? answer.why : '');

    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);
    assert.ok(Buffer.from(plan.bytes).toString('utf8').includes("app.Z.Text = 'renamed';"));
});

test('a property of a local control is planned on the opened model', async () => {
    // rule 4 re-read for local containers: a synthetic name cannot be renamed, so the
    // renames-only replay never has to plan one - a setProperty on a synthetic name is
    // planned on opened.model, and current() replays it.
    const bytes = await fixtureBytes('local_grid_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'local_grid_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });

    const answer = session.applyEdit({
        kind: 'setProperty', control: '$titleLbl', prop: 'Text', value: "'Renamed'",
    });
    assert.equal(answer.ok, true, answer.ok === false ? answer.why : '');

    // current() replays the pending op: the creation pair now reads 'Renamed'
    const model = session.current();
    const titleLbl = model.controls.find((control) => control.name === '$titleLbl');
    assert.notEqual(titleLbl, undefined);
    assert.equal(literalOf(titleLbl, 'Text'), 'Renamed');

    // planned on opened.model: the op's line is the creation line as the file was opened
    const openedTitleLbl = session.opened.model.controls
        .find((control) => control.name === '$titleLbl');
    const pendingOps = [...session.pending.values()]
        .filter((op) => op !== null && typeof op === 'object' && op.kind === 'setProperty');
    assert.equal(pendingOps.length, 1);
    assert.equal(pendingOps[0].line, openedTitleLbl.createLine);

    // a local container refuses the rename at the press, and nothing rename-shaped
    // joins the pending set
    const rename = session.renameControl('$gMain', 'Grid2');
    assert.equal(rename.ok, false);
    const kinds = [...session.pending.values()]
        .filter((op) => op !== null && typeof op === 'object')
        .map((op) => op.kind);
    assert.ok(!kinds.includes('renameControl'), 'no pending op has kind renameControl');
});

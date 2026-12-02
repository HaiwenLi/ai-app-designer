// The keyboard of the canvas (Task 18): an arrow key moves the selection by 1 px and by 10 px
// with Shift, up towards the top of the app, Esc ends a gesture in progress as a cancelled
// pointer does, and a key whose target is a field, or that comes while a dialog is open, or that
// the canvas does not use, is left to the page. The harness drives the page in headless Edge; the
// server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, screenPoint, pointerEvent, clickElement, pressMove,
    waitForSaveDialog } from '../helpers/page.mjs';

test('an arrow moves the selection 1 px, up towards the top of the app', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    await tool.page.key('ArrowRight');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [351, 300, 80, 22]);

    await tool.page.key('ArrowUp');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [351, 301, 80, 22]);

    await tool.page.key('ArrowDown');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [351, 300, 80, 22]);

    await tool.page.key('ArrowLeft');
    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, false);        // back where the file has it, so no edit is pending
});

test('Shift and an arrow move 10 px', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    await tool.page.key('ArrowRight', { modifiers: ['shift'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 300, 80, 22]);

    await tool.page.key('ArrowDown', { modifiers: ['shift'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 290, 80, 22]);
});

test('an arrow stops at the edge of the parent', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="C"]');

    // C at [31 31 80 22] in the panel: ten px down puts its bottom edge on the panel's drawable
    // area, and a second ten has nothing left to give
    await tool.page.key('ArrowDown', { modifiers: ['shift'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'C'), [31, 21, 80, 22]);

    await tool.page.key('ArrowDown', { modifiers: ['shift'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'C'), [31, 21, 80, 22]);
});

test('Esc cancels a drag in progress', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    const root = await tool.page.box('#appRoot');
    const at = screenPoint(root, 390, 311);          // the centre of A, [350 300 80 22]
    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', at.x, at.y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', at.x + 30, at.y);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"A\"]').style.transform !== ''"), true);

    await tool.page.key('Escape');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"A\"]').style.transform === ''"), true);

    // the pointerup where the pointer stood finds no gesture and records nothing
    await pointerEvent(tool, 'body', 'pointerup', at.x + 30, at.y);
    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
});

test('arrows in a focused field move nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    await clickElement(tool, '#statusX');
    await tool.page.key('ArrowRight');
    await tool.page.key('ArrowRight');

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, false);
});

test('a key the canvas does not use changes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    await tool.page.key('Enter');
    await tool.page.key('a');

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, false);
});

test('a press on the canvas gives the canvas its keys back', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '#statusX');
    await clickElement(tool, '[data-name="A"]');
    await tool.page.key('ArrowRight');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [351, 300, 80, 22]);

    await clickElement(tool, '#statusX');
    const root = await tool.page.box('#appRoot');
    await pressMove(tool, root, '[data-name="A"]', [391, 311], [421, 311]);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"A\"]').style.transform !== ''"), true);

    await tool.page.key('Escape');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"A\"]').style.transform === ''"), true);

    // the release at the place the pointer stood: no gesture is left live, and the cancelled
    // drag records nothing, so A stands where the first arrow left it
    const at = screenPoint(root, 421, 311);
    await pointerEvent(tool, 'body', 'pointerup', at.x, at.y);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [351, 300, 80, 22]);
});

// --- the keys behind a dialog, and the keys during a held drag (the review's G16a and P4):
// the page's dialog guard keeps the shortcuts out of an open dialog, and a Delete or an
// arrow while a gesture is live does nothing - the release of the drag speaks for it.

test('Ctrl+Z and Delete behind an open save dialog do nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);

    await clickElement(tool, '[data-name="A"]');
    await tool.page.key('ArrowRight');          // one pending edit: A at [351 300 80 22]
    assert.equal((await stateOf(tool)).dirty, true);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);

    // The keys behind the open dialog. The undo is the red driver: the shortcut's handler
    // has no dialog guard of its own base, so the step would be taken behind the dialog -
    // the edit undone, the dirty state gone; the guard is what keeps it pending. Delete is
    // the companion: the selection the dialog covers is not deleted.
    await tool.page.key('z', { modifiers: ['ctrl'] });
    await tool.page.key('Delete');

    // The dialog still stands with its one change, the file is untouched, and the edit the
    // dialog was opened on is still pending: no undo ran behind it.
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#dlgSave') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelectorAll('#dlgSave .dlg-change').length"), 1);
    assert.deepEqual(await readFile(tool.filePath), before);
    const behind = await stateOf(tool);
    assert.equal(behind.dirty, true);
    assert.deepEqual(rectOf(behind, 'A'), [351, 300, 80, 22]);

    // 取消 answers, and the page stands as it did behind the dialog.
    await clickElement(tool, '#dlgSaveCancel');
    await tool.page.waitFor("document.querySelector('#dlgSave') === null");
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.deepEqual(rectOf(state, 'A'), [351, 300, 80, 22]);
    assert.deepEqual(state.selection, ['A']);
});

test('an arrow during a held drag moves nothing and the release lands the drag', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    const root = await tool.page.box('#appRoot');
    // The drag holds: a press on A and a move of +30 px, left live.
    await pressMove(tool, root, '[data-name="A"]', [390, 311], [420, 311]);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"A\"]').style.transform !== ''"), true);

    // An arrow while the drag holds: nothing moves and nothing is recorded - the release,
    // not the key, speaks for a held drag.
    await tool.page.key('ArrowRight');
    const mid = await stateOf(tool);
    assert.deepEqual(rectOf(mid, 'A'), [350, 300, 80, 22]);
    assert.equal(mid.dirty, false);

    // The release lands the drag where the pointer says: one step of +30 px.
    const at = screenPoint(root, 420, 311);
    await pointerEvent(tool, 'body', 'pointerup', at.x, at.y);
    const landed = await stateOf(tool);
    assert.deepEqual(rectOf(landed, 'A'), [380, 300, 80, 22]);
    assert.equal(landed.dirty, true);

    // The release's step is the only one of the history: one undo takes A back, and no
    // phantom step of the arrow stands behind it.
    await clickElement(tool, '#btnUndo');
    const undone = await stateOf(tool);
    assert.deepEqual(rectOf(undone, 'A'), [350, 300, 80, 22]);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#btnUndo').disabled"), true);
});

test('Delete during a held drag deletes nothing and the release lands the drag', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    const root = await tool.page.box('#appRoot');
    await pressMove(tool, root, '[data-name="A"]', [390, 311], [420, 311]);

    // Delete while the drag holds: the selection survives, nothing is recorded.
    await tool.page.key('Delete');
    const mid = await stateOf(tool);
    assert.deepEqual(mid.selection, ['A']);
    assert.deepEqual(rectOf(mid, 'A'), [350, 300, 80, 22]);
    assert.equal(mid.dirty, false);

    // The release lands the drag, with nothing of the key behind it.
    const at = screenPoint(root, 420, 311);
    await pointerEvent(tool, 'body', 'pointerup', at.x, at.y);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [380, 300, 80, 22]);
});

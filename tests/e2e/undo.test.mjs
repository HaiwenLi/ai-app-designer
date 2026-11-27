// Undo and redo from the page (Task 22): the two buttons of the toolbar and the three keys -
// Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo - over every gesture and every command, and the
// history of the session behind them. A group is made as Task 21 makes it: the first control a
// plain click, every later one a Ctrl+click. The harness drives the page in headless Edge; the
// server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, screenPoint, pointerEvent, clickElement, clickPoint, dragRect,
    waitForSaveDialog, saveDialogChanges } from '../helpers/page.mjs';

// The centres of canvas_app.m's controls, in file points: A [350 300 80 22] and B [350 250 80 22]
// stand on the app root, Small [150 230 60 22] as well.
const AT_A = [390, 311];
const AT_B = [390, 261];
const AT_SMALL = [180, 241];

// The line the file holds A's Position on, 1-based.
const LINE_A = 26;

test('Ctrl+Z undoes a drag, and Ctrl+Y redoes it', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 300, 80, 22]);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    let state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, false);
    assert.equal(state.status, '已撤销');

    await tool.page.key('y', { modifiers: ['ctrl'] });
    state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 300, 80, 22]);
    assert.equal(state.dirty, true);
});

test('Ctrl+Shift+Z is redo too', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    await tool.page.key('z', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 80, 22]);

    await tool.page.key('z', { modifiers: ['ctrl', 'shift'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 300, 80, 22]);
});

test('撤销 and 重做 follow what there is to do', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    assert.equal(await tool.page.evaluate("document.querySelector('#btnUndo').disabled"), true);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnRedo').disabled"), true);

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnUndo').disabled"), false);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnRedo').disabled"), true);

    await clickElement(tool, '#btnUndo');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 80, 22]);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnUndo').disabled"), true);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnRedo').disabled"), false);

    await clickElement(tool, '#btnRedo');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 300, 80, 22]);
});

test('undo goes back one step at a time', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    await dragRect(tool, root, [360, 300, 80, 22], 10, 0);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [370, 300, 80, 22]);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 300, 80, 22]);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    let state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, false);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnUndo').disabled"), true);
});

test('an edit after an undo leaves nothing to redo', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    await tool.page.key('z', { modifiers: ['ctrl'] });

    await dragRect(tool, root, [350, 300, 80, 22], 0, 10);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 310, 80, 22]);
    assert.equal(await tool.page.evaluate("document.querySelector('#btnRedo').disabled"), true);
});

test('an undo past a save makes a new record', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    await tool.page.key('z', { modifiers: ['ctrl'] });
    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, true);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    assert.deepEqual(await saveDialogChanges(tool), [
        {
            line: LINE_A,
            kind: 'changed',
            old: '            app.A.Position = [360 300 80 22];',
            new: '            app.A.Position = [350 300 80 22];',
        },
    ]);
});

test('a drag of two controls is one step', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'B']);

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);
    let state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 300, 80, 22]);
    assert.deepEqual(rectOf(state, 'B'), [360, 250, 80, 22]);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.deepEqual(rectOf(state, 'B'), [350, 250, 80, 22]);

    await tool.page.key('y', { modifiers: ['ctrl'] });
    state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 300, 80, 22]);
    assert.deepEqual(rectOf(state, 'B'), [360, 250, 80, 22]);
});

test('a resize and an alignment are undone and redone like a drag', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // the east handle of A, at [430 311], dragged twenty px right: the press on the handle, the
    // move on the control (the overlay leaves the page while the gesture is live), the release on
    // the body, which the document hears.
    await clickPoint(tool, root, AT_A);
    const from = screenPoint(root, 430, 311);
    await pointerEvent(tool, '.hh[data-handle="e"]', 'pointerdown', from.x, from.y);
    const to = screenPoint(root, 450, 311);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', to.x, to.y);
    await pointerEvent(tool, 'body', 'pointerup', to.x, to.y);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 100, 22]);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 80, 22]);
    await tool.page.key('y', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 100, 22]);
    await tool.page.key('z', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 80, 22]);

    // then Small picked first, A with Ctrl held, and 左对齐
    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignLeft');
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [150, 300, 80, 22]);

    await tool.page.key('z', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 80, 22]);
    await tool.page.key('y', { modifiers: ['ctrl'] });
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [150, 300, 80, 22]);
});

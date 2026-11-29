// Selecting several controls (Task 21): Ctrl+click and Shift+click toggle a control in and out
// of the selection on the canvas and in the tree, a plain press on a member of the group keeps
// the group and drags it as one, a press on the empty canvas draws a rubber band that selects
// what it fully encloses, a drag of the group snaps by its smallest control, and a press
// anywhere on the canvas takes the palette's mark off. The harness drives the page in headless
// Edge; the server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, screenPoint, dragRect, pressMove, pointerEvent, clickElement, clickPoint } from '../helpers/page.mjs';

// The centres, in file points, of canvas_app.m's controls: A [350 300 80 22], B [350 250 80 22],
// Small [150 230 60 22]; [120 280] is a point of Big [100 200 200 100] outside Small.
const AT_A = [390, 311];
const AT_B = [390, 261];
const AT_SMALL = [180, 241];
const AT_BIG = [120, 280];

test('Ctrl and click adds a control, and takes one out', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'B']);

    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A']);
});

test('Shift and click adds too, and the status bar lists the group', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    await clickPoint(tool, root, AT_B, { modifiers: ['shift'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'B']);
    assert.equal(await tool.page.text('#statusSel'), '已选：A、B');
});

test('a plain press on a control of the group keeps the group, and the drag moves every one', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'B']);

    await dragRect(tool, root, [350, 300, 80, 22], 10, 0);   // from the centre of A, 10 px right

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 300, 80, 22]);
    assert.deepEqual(rectOf(state, 'B'), [360, 250, 80, 22]);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"A\"]').classList.contains('sel')"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"B\"]').classList.contains('sel')"), true);
});

test('the rubber band selects what it fully encloses', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await pressMove(tool, root, '#appRoot', [10, 350], [220, 228]);
    assert.equal(await tool.page.evaluate("document.querySelector('#appRoot .band') !== null"), true);

    const end = screenPoint(root, 220, 228);
    await pointerEvent(tool, '#appRoot', 'pointerup', end.x, end.y);

    const state = await stateOf(tool);
    assert.deepEqual(state.selection, ['Small']);
    assert.equal(await tool.page.evaluate("document.querySelector('#appRoot .band') === null"), true);
});

test('a control the band only crosses is not selected', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await pressMove(tool, root, '#appRoot', [10, 350], [160, 228]);
    const end = screenPoint(root, 160, 228);
    await pointerEvent(tool, '#appRoot', 'pointerup', end.x, end.y);

    assert.deepEqual((await stateOf(tool)).selection, []);
});

test('the tree adds with Ctrl, and selects one without it', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '[data-tree="A"]');
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    await clickElement(tool, '[data-tree="B"]', ['ctrl']);
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'B']);

    await clickElement(tool, '[data-tree="Small"]');
    assert.deepEqual((await stateOf(tool)).selection, ['Small']);
});

test('a drag of the group snaps by its smallest control', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_BIG);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Big', 'A']);

    // a press on Big and 88 px left, dispatched: A is the lead, the smallest, and its centre
    // snaps 2 px onto Big's right edge - the sentence of the snap and one vertical guide
    await pressMove(tool, root, '[data-name="Big"]', [120, 280], [32, 280]);
    const look = await tool.page.evaluate(`(() => ({
        v: document.getElementById('appRoot').querySelectorAll('.gd.v').length,
        h: document.getElementById('appRoot').querySelectorAll('.gd.h').length,
        snap: document.getElementById('statusSnap').textContent,
    }))()`);
    assert.deepEqual([look.v, look.h], [1, 0]);
    assert.equal(look.snap, '吸附 x -2 px · y 0 px');

    const end = screenPoint(root, 32, 280);
    await pointerEvent(tool, '[data-name="Big"]', 'pointerup', end.x, end.y);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'Big'), [10, 200, 200, 100]);
    assert.deepEqual(rectOf(state, 'A'), [260, 300, 80, 22]);
});

test("a click on the empty canvas takes the palette's mark off", async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '.pi.leaf');
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') !== null"), true);

    await clickPoint(tool, root, [550, 100]);                // under no control
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') === null"), true);
});

test('a tab is selected by a click and refuses a drag with a reason', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, [300, 200]);                // the body of First
    assert.deepEqual((await stateOf(tool)).selection, ['First']);

    const from = screenPoint(root, 300, 200);
    const to = screenPoint(root, 330, 200);
    await tool.page.drag(from.x, from.y, to.x, to.y);

    const state = await stateOf(tool);
    assert.equal(state.status, '选项卡不能拖动');
    assert.equal(state.dirty, false);
});

test('a mixed selection is dragged by its movable member, and the tab is said once', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // First (a tab, immovable) and OnFirst (a button on it) selected together.
    await clickPoint(tool, root, [300, 200]);
    const buttonRect = rectOf(await stateOf(tool), 'OnFirst');
    const atButton = [buttonRect[0] + buttonRect[2] / 2, buttonRect[1] + buttonRect[3] / 2];
    await clickPoint(tool, root, atButton, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['First', 'OnFirst']);

    // The sentences the status line hears during the drag, counted on the document.
    await tool.page.evaluate(`(() => {
        window.__statusSaid = [];
        document.addEventListener('designer-status', (event) => window.__statusSaid.push(event.detail));
        return true;
    })()`);
    const tabBefore = rectOf(await stateOf(tool), 'First');
    const groupBefore = rectOf(await stateOf(tool), 'TabGroup');

    // The drag moves the movable member and says the tab's sentence - once, at the first move.
    await dragRect(tool, root, buttonRect, 10, 0);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'OnFirst'), [buttonRect[0] + 10, buttonRect[1], 100, 22]);
    assert.deepEqual(rectOf(state, 'First'), tabBefore);               // the tab keeps its place
    assert.deepEqual(rectOf(state, 'TabGroup'), groupBefore);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '选项卡不能拖动');
    assert.deepEqual(await tool.page.evaluate('window.__statusSaid'), ['选项卡不能拖动']);
});

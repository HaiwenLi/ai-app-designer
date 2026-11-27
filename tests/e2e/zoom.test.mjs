// The zoom of the canvas (Task 19): a file opens at the largest step that fits, Ctrl and the
// wheel take one step of ZOOM_STEPS around the pointer, the canvas scrolls what the zoom
// enlarges, the handles keep their size for the eye, and a drag at 50 % and at 200 % writes
// whole pixels (Review Focus 5). The harness drives the page in headless Edge; the server runs
// in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { fixtureBytes } from '../helpers/env.mjs';
import { stateOf, rectOf, screenPoint, centreOf, dragRect, pressMove, pointerEvent } from '../helpers/page.mjs';

// A moment between two wheel events, so that each is its own gesture.
const moment = () => new Promise((resolve) => setTimeout(resolve, 60));

// The middle of the canvas, where every test that does not name a point puts the pointer.
async function middleOfCanvas(tool) {
    const canvas = await tool.page.box('#canvas');
    return { x: canvas.x + canvas.w / 2, y: canvas.y + canvas.h / 2 };
}

test('Ctrl and the wheel takes one step, around the pointer', async (t) => {
    const tool = await startTool({ fixture: 'BApp.m' });
    t.after(() => tool.close());

    assert.equal((await stateOf(tool)).zoom, 0.75);      // the app is larger than the canvas at 100 %
    assert.equal(await tool.page.text('#statusZoom'), '75 %');

    const root = await tool.page.box('#appRoot');
    const pointer = screenPoint(root, 600, 446, 0.75);   // the scroll the step needs is whole:
                                                         // 600 px across, 452 px down, times 0.25
    await tool.page.wheel(pointer.x, pointer.y, -120, { modifiers: ['ctrl'] });

    const state = await stateOf(tool);
    assert.equal(state.zoom, 1);
    assert.equal(await tool.page.text('#statusZoom'), '100 %');

    const after = await tool.page.box('#appRoot');       // read again: the canvas has scrolled
    const under = {
        x: (pointer.x - after.x) / state.zoom,
        y: (after.h - (pointer.y - after.y)) / state.zoom,
    };
    assert.ok(Math.abs(under.x - 600) <= 0.5, `the file point under the pointer is at x ${under.x}`);
    assert.ok(Math.abs(under.y - 446) <= 0.5, `the file point under the pointer is at y ${under.y}`);
});

test('the wheel the other way takes a step down', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const at = await middleOfCanvas(tool);

    await tool.page.wheel(at.x, at.y, 120, { modifiers: ['ctrl'] });

    const state = await stateOf(tool);
    assert.equal(state.zoom, 0.75);
    assert.equal(await tool.page.text('#statusZoom'), '75 %');
});

test('a drag at 50 % writes whole pixels', async (t) => {           // Review Focus 5
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const at = await middleOfCanvas(tool);

    await tool.page.wheel(at.x, at.y, 120, { modifiers: ['ctrl'] });
    await moment();
    await tool.page.wheel(at.x, at.y, 120, { modifiers: ['ctrl'] });
    assert.equal((await stateOf(tool)).zoom, 0.5);

    const root = await tool.page.box('#appRoot');
    await dragRect(tool, root, [350, 300, 80, 22], 50, 20, 0.5);    // 25 px right, 10 px up the screen

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [400, 320, 80, 22]);
    assert.equal(state.dirty, true);
});

test('a drag at 200 % writes whole pixels', async (t) => {          // Review Focus 5
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const at = await middleOfCanvas(tool);

    for (let step = 0; step < 3; step += 1) {
        await tool.page.wheel(at.x, at.y, -120, { modifiers: ['ctrl'] });
        await moment();
    }
    assert.equal((await stateOf(tool)).zoom, 2);

    const root = await tool.page.box('#appRoot');
    await dragRect(tool, root, [350, 300, 80, 22], 7.5, 0, 2);      // 15 px right on the screen

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [358, 300, 80, 22]);       // 7.5 px of the file, rounded to 8
});

test('an app larger than the canvas opens at the largest step that fits', async (t) => {
    const text = new TextDecoder().decode(await fixtureBytes('canvas_app.m'))
        .replace('app.UIFigure.Position = [100 100 600 400];',
            'app.UIFigure.Position = [100 100 1600 900];');
    const wide = await startTool({ filePath: await writeTempFile('wide_app.m', text) });
    t.after(() => wide.close());
    assert.equal((await stateOf(wide)).zoom, 0.5);
    assert.equal(await wide.page.text('#statusZoom'), '50 %');

    const big = await startTool({ fixture: 'BApp.m' });
    t.after(() => big.close());
    assert.equal((await stateOf(big)).zoom, 0.75);
});

test('an app that fits the canvas opens at 100 %', async (t) => {
    const canvas = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => canvas.close());
    assert.equal((await stateOf(canvas)).zoom, 1);

    const mini = await startTool({ fixture: 'mini_app.m' });
    t.after(() => mini.close());
    assert.equal((await stateOf(mini)).zoom, 1);
});

test('the canvas scrolls what the zoom enlarges', async (t) => {
    const tool = await startTool({ fixture: 'BApp.m' });
    t.after(() => tool.close());
    const at = await middleOfCanvas(tool);

    const scrollOf = () => tool.page.evaluate(`(() => {
        const canvas = document.getElementById('canvas');
        return { across: canvas.scrollWidth, client: canvas.clientWidth };
    })()`);
    const before = await scrollOf();
    assert.ok(before.across <= before.client, JSON.stringify(before));

    await tool.page.wheel(at.x, at.y, -120, { modifiers: ['ctrl'] });

    const after = await scrollOf();
    assert.ok(after.across > after.client, JSON.stringify(after));
});

test('the handles keep their size for the eye', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const at = await middleOfCanvas(tool);

    for (let step = 0; step < 3; step += 1) {
        await tool.page.wheel(at.x, at.y, -120, { modifiers: ['ctrl'] });
        await moment();
    }
    assert.equal((await stateOf(tool)).zoom, 2);

    const root = await tool.page.box('#appRoot');
    const onA = centreOf(root, [350, 300, 80, 22], 2);
    await tool.page.click(onA.x, onA.y);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    const handle = await tool.page.box('#appRoot .hh');
    assert.ok(Math.abs(handle.w - 6) <= 0.5, `the handle is ${handle.w} wide`);
    assert.ok(Math.abs(handle.h - 6) <= 0.5, `the handle is ${handle.h} high`);
});

test('the wheel takes no step while a drag is live', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await pressMove(tool, root, '[data-name="A"]', [390, 311], [420, 311]);   // 30 px right
    const at = screenPoint(root, 420, 311, 1);                                // the place of the pointer
    await tool.page.wheel(at.x, at.y, -120, { modifiers: ['ctrl'] });
    assert.equal((await stateOf(tool)).zoom, 1);
    await pointerEvent(tool, 'body', 'pointerup', at.x, at.y);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [380, 300, 80, 22]);                 // what was dragged is recorded
});

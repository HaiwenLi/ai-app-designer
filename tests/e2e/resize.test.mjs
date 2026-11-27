// Resizing from the page (Task 16): the eight handles of the single selection, a drag on one of
// them that widens, heightens or shrinks the control inside its parent and at ten by ten, and the
// one setPosition the release records - or none, when the resize ends where it started. The
// harness drives the page in headless Edge; the server runs in this process and the fixture in a
// temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { fixtureBytes } from '../helpers/env.mjs';
import { stateOf, rectOf, screenPoint, centreOf, pointerEvent } from '../helpers/page.mjs';

// The lines of TEXT, without their terminators, split as readAppSource splits them.
function linesOf(text) {
    const lines = text.split(/\r\n|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
}

// The terminators of TEXT, in order: two files are the same when their lines and their endings
// are.
function terminatorsOf(text) {
    return text.match(/\r\n|\n/g) ?? [];
}

// Clicks the button SELECTOR names, at the centre of its box.
async function clickButton(tool, selector) {
    const box = await tool.page.box(selector);
    await tool.page.click(box.x + box.w / 2, box.y + box.h / 2);
}

// Selects the control NAME at the centre of RECT, then presses its .hh HANDLE at the file point
// [x y] of ROOT, moves it to the file point [x + dx, y + dy] and releases there - dy counted up
// in the file, down on the screen, as the file counts it. The press goes to the handle, the move
// to the control (the overlay leaves the page while the gesture is live, so the handle can carry
// no move), and the release to the body, which the document hears.
async function dragHandle(tool, root, name, handle, rect, x, y, dx, dy) {
    const on = centreOf(root, rect);
    await tool.page.click(on.x, on.y);
    assert.deepEqual((await stateOf(tool)).selection, [name]);
    const from = screenPoint(root, x, y);
    await pointerEvent(tool, `.hh[data-handle="${handle}"]`, 'pointerdown', from.x, from.y);
    const to = screenPoint(root, x + dx, y + dy);
    await pointerEvent(tool, `[data-name="${name}"]`, 'pointermove', to.x, to.y);
    await pointerEvent(tool, 'body', 'pointerup', to.x, to.y);
}

// The count of the handles the page shows.
async function handleCount(tool) {
    return tool.page.evaluate("document.querySelectorAll('#appRoot .hh').length");
}

test('the east handle widens the control, and the file gets the new width', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await dragHandle(tool, root, 'A', 'e', [350, 300, 80, 22], 430, 311, 20, 0);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 100, 22]);
    assert.equal(state.dirty, true);

    await clickButton(tool, '#btnSave');
    await tool.page.waitFor("document.querySelector('#dlgSave') !== null");
    await clickButton(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const beforeText = before.toString('utf8');
    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(beforeText);
    expected[25] = '            app.A.Position = [350 300 100 22];';
    assert.deepEqual(linesOf(afterText), expected);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(beforeText));
});

test('the south handle moves the bottom edge and leaves the top where it was', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // ten px down the screen: dy -10 in the file
    await dragHandle(tool, root, 'A', 's', [350, 300, 80, 22], 390, 300, 0, -10);

    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 290, 80, 32]);
});

test('the north-west corner keeps the bottom-right corner where it was', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // ten px left and ten px up the screen: dx -10, dy +10 in the file
    await dragHandle(tool, root, 'A', 'nw', [350, 300, 80, 22], 350, 322, -10, 10);

    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [340, 300, 90, 32]);
});

test('a resize stops at ten by ten', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await dragHandle(tool, root, 'A', 'e', [350, 300, 80, 22], 430, 311, -100, 0);

    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [350, 300, 10, 22]);
});

test('a resize stops at the edge of the parent', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // the east handle of C, at [111 42] absolute, dragged 300 px right
    await dragHandle(tool, root, 'C', 'e', [31, 31, 80, 22], 111, 42, 300, 0);

    assert.deepEqual(rectOf(await stateOf(tool), 'C'), [31, 31, 288, 22]);
});

test('a resize that ends where it started changes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const onA = centreOf(root, [350, 300, 80, 22]);
    await tool.page.click(onA.x, onA.y);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);
    const at = screenPoint(root, 430, 311);
    await pointerEvent(tool, '.hh[data-handle="e"]', 'pointerdown', at.x, at.y);
    await pointerEvent(tool, 'body', 'pointerup', at.x, at.y);

    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
});

test('the handles leave while a control is dragged, and come back', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const onA = centreOf(root, [350, 300, 80, 22]);
    await tool.page.click(onA.x, onA.y);
    assert.equal(await handleCount(tool), 8);

    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', onA.x, onA.y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', onA.x + 5, onA.y);
    assert.equal(await handleCount(tool), 0);

    await pointerEvent(tool, 'body', 'pointerup', onA.x + 5, onA.y);
    assert.equal(await handleCount(tool), 8);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [355, 300, 80, 22]);
});

test('a tab shows no handles', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const onFirst = screenPoint(root, 300, 200);
    await tool.page.click(onFirst.x, onFirst.y);

    assert.deepEqual((await stateOf(tool)).selection, ['First']);
    assert.equal(await handleCount(tool), 0);
});

test('the tabs fixture is placed where the file puts it', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'TabGroup'), [20, 20, 460, 260]);
    assert.deepEqual(rectOf(state, 'First'), [21, 21, 458, 235]);
    assert.deepEqual(rectOf(state, 'Second'), [21, 21, 458, 235]);
    assert.deepEqual(rectOf(state, 'OnFirst'), [61, 61, 100, 22]);
    assert.deepEqual(rectOf(state, 'OnSecond'), [221, 141, 100, 22]);
});

test('a control with a fractional size is resized to ten by ten', async (t) => {
    const text = new TextDecoder().decode(await fixtureBytes('canvas_app.m'))
        .replace('            app.A.Position = [350 300 80 22];',
            '            app.A.Position = [350 300 80.6 22];');
    const source = await writeTempFile('fractional_app.m', text);
    const tool = await startTool({ filePath: source });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // the east handle of A, at [430.6 311], dragged 300 px left: the rounding of the clamped
    // delta would make A 9.6 wide, and the clamp's own delta holds it at exactly ten
    await dragHandle(tool, root, 'A', 'e', [350, 300, 80.6, 22], 430.6, 311, -300, 0);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 10, 22]);
    assert.equal(state.dirty, true);
});

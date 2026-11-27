// The snap of a drag (Task 17): an edge within 4 px snaps onto its target, a guide is drawn on
// the canvas while the drag holds, the status bar names the rule and the distance, the switches
// 吸附 and 网格 turn the two rules off and on, and the release lands the control on the snapped
// delta and takes the guides down again. The harness drives the page in headless Edge; the
// server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, centreOf, pointerEvent } from '../helpers/page.mjs';

// The centre of A, [350 300 80 22] in canvas_app.m, as a screen point.
async function centreOfA(tool) {
    const root = await tool.page.box('#appRoot');
    return centreOf(root, [350, 300, 80, 22]);
}

// Presses A at its centre, moves the pointer by [dx, dy] on the screen, and answers the look
// of the page in the middle of the drag: the guides and the snap text.
async function midDragLook(tool, dx, dy) {
    const start = await centreOfA(tool);
    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', start.x, start.y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', start.x + dx, start.y + dy);
    return tool.page.evaluate(`(() => {
        const root = document.getElementById('appRoot');
        const box = root.getBoundingClientRect();
        const v = root.querySelector('.gd.v');
        return {
            v: root.querySelectorAll('.gd.v').length,
            h: root.querySelectorAll('.gd.h').length,
            left: v === null ? null : v.getBoundingClientRect().left - box.left,
            snap: document.getElementById('statusSnap').textContent,
        };
    })()`);
}

// Clicks a check box of the toolbar with a trusted click, as the owner would.
async function clickSwitch(tool, id) {
    const box = await tool.page.box(`#${id}`);
    await tool.page.click(box.x + box.w / 2, box.y + box.h / 2);
}

test('an edge within 4 px snaps, a guide is drawn, and the status bar says the distance', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // A pressed at its centre and moved 88 px left: the centre, 302, is 2 px
    // from Big's right edge (300), so it snaps and a vertical guide marks the line
    const look = await midDragLook(tool, -88, 0);
    assert.equal(look.v, 1);
    assert.equal(look.h, 0);
    assert.equal(look.left, 300);
    assert.equal(look.snap, '吸附 x -2 px · y 0 px');

    // released there: the snapped delta is recorded, the guide is gone and the bar's default
    // is back
    const start = await centreOfA(tool);
    await pointerEvent(tool, 'body', 'pointerup', start.x - 88, start.y);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [260, 300, 80, 22]);
    assert.equal(await tool.page.evaluate(
        "document.getElementById('appRoot').querySelectorAll('.gd').length"), 0);
    assert.equal(await tool.page.evaluate(
        "document.getElementById('statusSnap').textContent"), '网格 10 px · 吸附 4 px');
});

test('5 px away does not snap', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // the centre, 305, is 5 px from 300: beyond the tolerance, the raw delta stands
    const start = centreOf(root, [350, 300, 80, 22]);
    await tool.page.drag(start.x, start.y, start.x - 85, start.y);

    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [265, 300, 80, 22]);
});

test('with 吸附 off nothing snaps within 4 px', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickSwitch(tool, 'swSnap');
    const start = centreOf(root, [350, 300, 80, 22]);
    await tool.page.drag(start.x, start.y, start.x - 88, start.y);

    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [262, 300, 80, 22]);
});

test('with 网格 on the control lands on the grid', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await clickSwitch(tool, 'swSnap');
    await clickSwitch(tool, 'swGrid');

    // A pressed at its centre and moved 84 px left and 7 px up: the left edge, 266,
    // is brought to 270 and the bottom edge, 307, to 310
    const look = await midDragLook(tool, -84, -7);
    assert.equal(look.snap, '网格 x +4 px · y +3 px');

    const start = await centreOfA(tool);
    await pointerEvent(tool, 'body', 'pointerup', start.x - 84, start.y - 7);

    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [270, 310, 80, 22]);
});

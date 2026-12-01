// Bug fix 2026-11-30 (cursor's defect 5): a drag released over the dragged control itself
// took the reparent branch instead of moving - a panel released over itself called
// reparentControl(panel, panel), was refused, and snapped back with no position change,
// and a button-group child released over itself was torn out to an ancestor, because
// parentUnderPointer walks past a button group to the pixel container around it. The
// release over the control's own subtree of the rows the press caught now moves it (a
// zero delta changes nothing, 9.7), and the drop is compared against the control's own
// pixel container, so a child that never left the container around its group moves
// within it (7.8: a drop on a DIFFERENT pixel container is the reparent).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, pointerEvent } from '../helpers/page.mjs';

test('a panel released over itself moves, and keeps its parent', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const box = await tool.page.box('[data-name="Panel"]');
    const x = box.x + box.w / 2, y = box.y + box.h / 2;

    await pointerEvent(tool, '[data-name="Panel"]', 'pointerdown', x, y);
    await pointerEvent(tool, '[data-name="Panel"]', 'pointermove', x + 10, y);
    await pointerEvent(tool, 'body', 'pointerup', x + 10, y);

    const state = await stateOf(tool);
    assert.equal(state.controls.find((control) => control.name === 'Panel').parent, 'UIFigure');
    assert.deepEqual(rectOf(state, 'Panel'), [30, 20, 300, 200]);
});

test('a button-group child released over itself moves within the group', async (t) => {
    const tool = await startTool({ fixture: 'AApp.m' });
    t.after(() => tool.close());
    const before = rectOf(await stateOf(tool), 'MIdt');
    const box = await tool.page.box('[data-name="MIdt"]');
    const x = box.x + box.w / 2, y = box.y + box.h / 2;

    await pointerEvent(tool, '[data-name="MIdt"]', 'pointerdown', x, y);
    await pointerEvent(tool, '[data-name="MIdt"]', 'pointermove', x + 8, y);
    await pointerEvent(tool, 'body', 'pointerup', x + 8, y);

    const state = await stateOf(tool);
    const midt = state.controls.find((control) => control.name === 'MIdt');
    assert.equal(midt.parent, 'MethodGroup');
    const after = rectOf(state, 'MIdt');
    assert.equal(after[0] > before[0], true, 'the child moved with the drag');
    assert.equal(after[1], before[1]);
    assert.deepEqual([after[2], after[3]], [before[2], before[3]]);
});

test('a drop onto a different pixel container is still the reparent', async (t) => {
    // the guard must not swallow the real reparent: a root-level button dropped onto the
    // panel joins it (7.8), the placement's own parentUnderPointer rule
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const box = await tool.page.box('[data-name="A"]');
    const panel = await tool.page.box('[data-name="Panel"]');
    const x = box.x + box.w / 2, y = box.y + box.h / 2;
    const px = panel.x + panel.w / 2, py = panel.y + panel.h / 2;

    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', x, y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', px, py);
    await pointerEvent(tool, 'body', 'pointerup', px, py);

    const state = await stateOf(tool);
    assert.equal(state.controls.find((control) => control.name === 'A').parent, 'Panel');
});

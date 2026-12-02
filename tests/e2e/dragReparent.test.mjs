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

test('a drag after the drop adds its delta exactly - no double inset', async (t) => {
    // Review P1: while the reparent is pending the press-time rows already sit under the
    // new parent, so the second drag's value arrives in Panel's frame and the fold must
    // write it as it stands. At base foldIntoReparent rebases it again - the titled
    // panel's 21 px inset applied a second time. Written by the Task 8 implementer; its
    // execution is the coordinator's gate.
    //
    // Frames and the drag's shape, derived from canvas_app.m (the arithmetic is in the
    // task report): state().controls[].rect - what rectOf reads - is the ABSOLUTE rect
    // table row in app-root pixels (sessionLayout's placement), while the FILE stores a
    // child's Position from its parent's drawable origin. The root's drawable origin is
    // [0 0]; titled Panel [20 20 300 200] holds [1 1] in its own frame (the 1 px border;
    // the 20 px title band comes off the height) - [21 21] absolute, spanning x [21 319],
    // y [21 200]. A opens at [350 300 80 22], absolute = file at the root, so the drop's
    // re-expressed file Position [329 279 80 22] keeps the absolute spot [350 300 80 22]:
    // A now sits OUTSIDE its new parent's drawable area, the shape the Cursor report's
    // scenario has. The drag clamp (clampDelta) zeroes a delta that takes a control
    // FURTHER OUT - a +10 in x would clamp to 0 and endDrag returns at its zero-delta
    // guard - while a delta BACK IN is allowed, and no snap target stands within the
    // 4 px tolerance of this drag's features. So the second drag is -30 in x: the raw
    // delta survives snap and clamp as [-30 0].
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const box = await tool.page.box('[data-name="A"]');
    const panel = await tool.page.box('[data-name="Panel"]');
    const x = box.x + box.w / 2, y = box.y + box.h / 2;
    const px = panel.x + panel.w / 2, py = panel.y + panel.h / 2;

    // the drop: A joins Panel, the file Position re-expressed ([350-21, 300-21]),
    // the absolute spot kept - endDrag's reparent branch returns before any edit
    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', x, y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', px, py);
    await pointerEvent(tool, 'body', 'pointerup', px, py);
    const dropped = await stateOf(tool);
    assert.equal(dropped.controls.find((control) => control.name === 'A').parent, 'Panel');
    assert.deepEqual(rectOf(dropped, 'A'), [350, 300, 80, 22]);

    // a second drag of -30 in x, released over A itself (its own pixel container holds):
    // the move folds into the pending reparent. filePositionOf through the CURRENT
    // layout gives the FILE [299 279 80 22] = [350-30-21, 300-21] - the dropped
    // [329 279] plus the delta, EXACTLY, no second inset (at base the fold rebases it
    // again and the file lands [278 258 80 22])
    const moved = await tool.page.box('[data-name="A"]');
    const mx = moved.x + moved.w / 2, my = moved.y + moved.h / 2;
    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', mx, my);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', mx - 30, my);
    await pointerEvent(tool, 'body', 'pointerup', mx - 30, my);

    // the absolute twin: [299+21, 279+21] = [320 300 80 22] - the dropped [350 300]
    // plus the delta (at base the inset strikes twice and the spot lands [299 279 80 22])
    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [320, 300, 80, 22]);
    assert.equal(state.controls.find((control) => control.name === 'A').parent,
        'Panel', 'the second drag moved within Panel, it did not reparent again');
});

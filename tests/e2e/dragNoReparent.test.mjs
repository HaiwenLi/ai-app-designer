// Bug 5 regression: releasing a drag must move, not reparent, when nothing says otherwise.
//   (1) a panel drag whose release is still over that panel is not reparentControl(panel,
//       panel); the panel moves, and a drag that ends where it started changes nothing;
//   (2) a control parented to a uibuttongroup, released over itself, is not reparented to an
//       ancestor pixel container or the figure just because parentUnderPointer walked past
//       the button group.
// Spec v2 7.8: a drop on a different pixel-positioning container becomes the reparent; a drop
// anywhere else moves as today. Spec v1 9.7: a drag that ends where it started changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, centreOf, screenPoint, rectOf } from '../helpers/page.mjs';

// A panel on the root and a toggle button in a button group inside the panel.
const BG_APP = `classdef bg_app < matlab.apps.AppBase
    properties (Access = public)
        UIFigure
        Panel
        Group
        TB
    end
    methods (Access = public)
        function createComponents(app)
            app.UIFigure = uifigure('Visible','off');
            app.UIFigure.Position = [100 100 600 400];
            app.Panel = uipanel(app.UIFigure);
            app.Panel.Position = [20 20 400 300];
            app.Group = uibuttongroup(app.Panel);
            app.Group.Position = [20 20 200 100];
            app.TB = uitogglebutton(app.Group);
            app.TB.Position = [10 10 80 22];
            app.TB.Text = 'T';
        end
    end
end
`;

test('(1) a panel drag whose release is still over that panel moves; it is not reparented onto itself', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    const panelRect = rectOf(await stateOf(tool), 'Panel');

    // release still over the panel itself (not over a child, not on another container)
    const from = screenPoint(root, 250, 180);       // inside Panel [20 20 300 200], outside C
    const to = screenPoint(root, 270, 190);         // still inside Panel
    await tool.page.drag(from.x, from.y, to.x, to.y);

    const state = await stateOf(tool);
    // no refusal of reparent-onto-self; the panel applied the move
    assert.ok(!/不能把|不能移入|不能把 Panel/.test(state.status ?? ''), `refused: ${state.status}`);
    const after = rectOf(state, 'Panel');
    assert.ok(Math.abs(after[0] - panelRect[0]) + Math.abs(after[1] - panelRect[1]) > 0
        || state.dirty === true, `panel neither moved nor recorded: ${JSON.stringify(state)}`);
    // still on the app root, not reparented
    assert.ok(state.controls.find((c) => c.name === 'Panel').parent !== 'Panel');
});

test('(1b) a drag that ends where it started changes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const at = screenPoint(root, 250, 180);
    await tool.page.drag(at.x, at.y, at.x, at.y);

    const state = await stateOf(tool);
    assert.equal(state.dirty, false, `nothing changed: ${state.status}`);
});

test('(2) a button-group child released over itself is not reparented to an ancestor', async (t) => {
    const filePath = await writeTempFile('bg_app.m', BG_APP);
    const tool = await startTool({ filePath });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const tbRect = rectOf(await stateOf(tool), 'TB');
    const groupParentBefore = (await stateOf(tool)).controls.find((c) => c.name === 'TB').parent;

    const at = centreOf(root, tbRect);
    await tool.page.drag(at.x, at.y, at.x, at.y);   // release over itself, zero delta

    const state = await stateOf(tool);
    const tb = state.controls.find((c) => c.name === 'TB');
    assert.ok(tb !== undefined, 'TB still exists');
    assert.equal(tb.parent, groupParentBefore, `TB was reparented to ${tb.parent}`);
    assert.notEqual(tb.parent, 'Panel', 'not torn out of its button group to an ancestor');
    assert.notEqual(tb.parent, 'UIFigure', 'not torn out of its button group to the figure');
    assert.equal(state.dirty, false, `a zero-delta drag changed nothing: ${state.status}`);
});

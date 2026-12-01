// R2 + R1 regressions (the re-review's findings), at the gesture level:
// R2 - a release over the dragged control's own subtree is a move. The subtree guard
// (chainHolds) was trimmed to the control itself during verification, so a panel
// released over its own CHILD was refused a reparent onto itself and the move was
// swallowed - and a grandchild release fell the same way. Both pinned here: the child
// release on canvas_app's Panel over C, the grandchild release on a fixture written
// for the two-level chain (a panel, a panel in it, a label in that).
// R1 - a tab-hosted group child dropped on its sibling stays in its group and moves:
// the drop resolves to the shown tab (the walk now answers it), not the app root, so
// the comparison sees the control's own pixel container and the move applies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, rectOf, pointerEvent, screenPoint } from '../helpers/page.mjs';

async function dragTo(tool, name, targetName) {
    const box = await tool.page.box(`[data-name="${name}"]`);
    const target = await tool.page.box(`[data-name="${targetName}"]`);
    const x = box.x + box.w / 2, y = box.y + box.h / 2;
    const tx = target.x + target.w / 2, ty = target.y + target.h / 2;
    await pointerEvent(tool, `[data-name="${name}"]`, 'pointerdown', x, y);
    await pointerEvent(tool, `[data-name="${name}"]`, 'pointermove', tx, ty);
    await pointerEvent(tool, 'body', 'pointerup', tx, ty);
}

async function dragFromPointTo(tool, name, fromFile, targetName) {
    const root = await tool.page.box('#appRoot');
    const view = await stateOf(tool);
    const from = screenPoint(root, fromFile[0], fromFile[1], view.zoom);
    const target = await tool.page.box(`[data-name="${targetName}"]`);
    const tx = target.x + target.w / 2, ty = target.y + target.h / 2;
    await pointerEvent(tool, `[data-name="${name}"]`, 'pointerdown', from.x, from.y);
    await pointerEvent(tool, `[data-name="${name}"]`, 'pointermove', tx, ty);
    await pointerEvent(tool, 'body', 'pointerup', tx, ty);
}

test('a panel released over its own child moves, and keeps its parent', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = rectOf(await stateOf(tool), 'Panel');

    // the release lands on C, the panel's own child: the drop never left the panel
    await dragTo(tool, 'Panel', 'C');

    const state = await stateOf(tool);
    assert.equal(state.controls.find((control) => control.name === 'Panel').parent, 'UIFigure');
    const after = rectOf(state, 'Panel');
    assert.notDeepEqual(after, before, 'the panel moved with the drag');
    assert.deepEqual([after[2], after[3]], [before[2], before[3]]);
});

// The two-level chain of its own: a panel holding a panel holding a label. (AApp's
// Panel_1 has no pressable free spot - its sibling panels overlap it everywhere.)
const SUBTREE_APP = [
    'classdef subtree_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel1',
    '        Panel2',
    '        DeepLabel',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.Panel1 = uipanel(app.UIFigure);',
    '            app.Panel1.Position = [40 40 500 300];',
    '            app.Panel2 = uipanel(app.Panel1);',
    '            app.Panel2.Position = [20 20 300 180];',
    '            app.DeepLabel = uilabel(app.Panel2);',
    '            app.DeepLabel.Position = [10 10 120 22];',
    "            app.DeepLabel.Text = 'deep';",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('a panel released over its own grandchild moves, and keeps its parent', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('subtree_app.m', SUBTREE_APP) });
    t.after(() => tool.close());
    const state0 = await stateOf(tool);
    const before = rectOf(state0, 'Panel1');
    const panel = rectOf(state0, 'Panel1');

    // the press spot is Panel1's own right band, clear of its child Panel2; the release
    // lands on DeepLabel, two levels deep in the dragged control's own subtree
    const from = [panel[0] + panel[2] - 40, panel[1] + Math.floor(panel[3] / 2)];
    await dragFromPointTo(tool, 'Panel1', from, 'DeepLabel');

    const state = await stateOf(tool);
    assert.equal(state.controls.find((control) => control.name === 'Panel1').parent, 'UIFigure');
    const after = rectOf(state, 'Panel1');
    assert.notDeepEqual(after, before, 'the panel moved with the drag');
    assert.deepEqual([after[2], after[3]], [before[2], before[3]]);
});

test('a tab-hosted group child dropped on its sibling stays in the group and moves', async (t) => {
    const tool = await startTool({ fixture: 'AApp.m' });
    t.after(() => tool.close());
    const before = rectOf(await stateOf(tool), 'MIdt');

    // the release lands on MFpdt, a sibling radio of the same button group on MainTab:
    // the drop stayed inside the tab, so the child moves within its group (at the base
    // commit the drop resolved to the app root and the child was torn out of both)
    await dragTo(tool, 'MIdt', 'MFpdt');

    const state = await stateOf(tool);
    const midt = state.controls.find((control) => control.name === 'MIdt');
    assert.equal(midt.parent, 'MethodGroup');
    const after = rectOf(state, 'MIdt');
    assert.notDeepEqual(after, before, 'the radio moved with the drag');
    assert.deepEqual([after[2], after[3]], [before[2], before[3]]);
});

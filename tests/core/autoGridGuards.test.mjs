// The guards on auto-placed children (slice A, Task 6): Layout and Position edits of an
// autoPlaced control refuse with the dedicated sentences (core English), canMove answers
// false while the file fact stays readable, and the drag refusal says the Chinese auto
// sentence - never the no-Position-line one the old code said for a child that HAS a
// Position line. Reorder and reparent of an app-bound auto child stay ALLOWED: the
// reorder re-places the child (the creation sequence is the placement), the reparent
// splices the creation line's parent and writes no Position and no Layout line. The old
// refusals stay: a '$' name and an explicit grid child still refuse, the local refusals
// still first. Nothing is evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import {
    makeOp,
    makeReorderControl,
    makeReparentControl,
} from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { canMove, positionOf } from '../../src/core/rectsOf.mjs';
import { refusalFor } from '../../src/web/gestures.mjs';
import { autoCellsOf } from '../../src/web/sessionLayout.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The model of the auto-placement fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('auto_grid_app.m'), 'auto_grid_app.m');
    return parseComponents(src);
}

// The model of a small app written here, in the array-of-lines style the other core tests
// use.
function modelOf(lines) {
    const src = readAppSource(new TextEncoder().encode(lines.join('\n')), 'inline app');
    return parseComponents(src);
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((entry) => entry.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

// An app-bound auto child that DOES carry a Position line - the file writes one, MATLAB's
// grid wins at run time, and the render places by cell (the fixture's $posChild shape,
// without the '$').
const POS_LINES = [
    'classdef pos_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Grid = uigridlayout(app.UIFigure, [1 1]);',
    '            app.Pos = uilabel(app.Grid);',
    '            app.Pos.Position = [5 6 70 18];',
    '        end',
    '    end',
    'end',
    '',
];

// An app-bound explicit grid child, for the grid-placed reorder refusal a '$' name cannot
// reach (the local refusal stays first).
const CELL_LINES = [
    'classdef cell_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Grid = uigridlayout(app.UIFigure, [1 1]);',
    '            app.Cell = uilabel(app.Grid);',
    '            app.Cell.Layout.Row = 1;',
    '            app.Cell.Layout.Column = 1;',
    '        end',
    '    end',
    'end',
    '',
];

// An app-bound auto child created INSIDE a local grid: the "created in the local
// container" refusal stays ahead of the lifted missing-Position one.
const LOCAL_GRID_LINES = [
    'classdef local_grid_child_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            g = uigridlayout(app.UIFigure, [1 1]);',
    '            app.Inner = uilabel(g);',
    '        end',
    '    end',
    'end',
    '',
];

// A one-row two-cell grid with two auto children, no Layout and no Position: the creation
// sequence is the placement, so the reorder re-places.
const REORDER_LINES = [
    'classdef reorder_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Grid = uigridlayout(app.UIFigure, [1 2]);',
    "            app.One = uilabel(app.Grid, 'Text', 'One');",
    "            app.Two = uilabel(app.Grid, 'Text', 'Two');",
    '        end',
    '    end',
    'end',
    '',
];

// A reparent target beside an auto child: the parent splice is the whole edit.
const REPARENT_LINES = [
    'classdef reparent_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Grid = uigridlayout(app.UIFigure, [1 2]);',
    "            app.One = uilabel(app.Grid, 'Text', 'One');",
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [10 10 200 150];',
    '        end',
    '    end',
    'end',
    '',
];

// A reparent target beside an auto child that CARRIES a Position line (the fixture's
// $posChild shape, app-bound): a Position line does not block autoPlaced, only a Layout
// line does - and the reparent is still the creation-line parent splice alone, the
// child's own Position line is not rebased, it stays byte-identical.
const POS_REPARENT_LINES = [
    'classdef pos_reparent_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Grid = uigridlayout(app.UIFigure, [1 2]);',
    "            app.Pos = uilabel(app.Grid, 'Text', 'Pos');",
    '            app.Pos.Position = [5 6 70 18];',
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [10 10 200 150];',
    '        end',
    '    end',
    'end',
    '',
];

test('Layout and Position edits of an auto child refuse', async () => {
    const m = await fixtureModel();

    // the dedicated Layout sentence, both dimensions, before the no-line path
    for (const dim of ['Layout.Row', 'Layout.Column']) {
        const [op, reason] = makeOp(m, 'setProperty', '$autoA', dim, '2');
        assert.deepEqual(op, [], `the op was planned: ${reason}`);
        assert.equal(reason,
            'the control $autoA is auto-placed by MATLAB, so the file has no Layout line to edit');
    }

    // a Text edit of the same child still plans
    const [textOp, textWhy] = makeOp(m, 'setProperty', '$autoA', 'Text', "'Z'");
    assert.notDeepEqual(textOp, [], `the Text edit was refused: ${textWhy}`);
    assert.equal(textWhy, '');

    // the '$' check of setPosition stays first: the local sentence, never the auto one
    const [localOp, localWhy] = makeOp(m, 'setPosition', '$posChild', [1, 2, 30, 16], '');
    assert.deepEqual(localOp, [], `the op was planned: ${localWhy}`);
    assert.equal(localWhy,
        'the control $posChild is a local container, so its Position cannot be edited');

    // an app-bound auto child refuses with the auto sentence - before the finite-numbers
    // check (an invalid quadruple still says the auto sentence) and before the plan
    const p = modelOf(POS_LINES);
    for (const quadruple of [[1, 2, 30, 16], [1, 2]]) {
        const [posOp, posWhy] = makeOp(p, 'setPosition', 'Pos', quadruple, '');
        assert.deepEqual(posOp, [], `the op was planned: ${posWhy}`);
        assert.equal(posWhy,
            'the control Pos is auto-placed by MATLAB, so its Position cannot be edited');
    }

    // the drag gates: canMove false while the file fact stays readable
    const pos = controlOf(p, 'Pos');
    assert.equal(canMove(pos), false, 'the auto child cannot be dragged');
    assert.deepEqual(positionOf(pos), [5, 6, 70, 18]);

    // the drag refusal says the Chinese auto sentence for both, never the
    // no-Position-line one the old code answered for a child that has a Position line
    assert.equal(refusalFor([pos]), '控件 Pos 由 MATLAB 自动放置，位置不能在此修改');
    assert.equal(refusalFor([controlOf(m, '$posChild')]),
        '控件 $posChild 由 MATLAB 自动放置，位置不能在此修改');
    assert.notEqual(refusalFor([pos]), '此控件没有 Position 行，不能拖动');
    assert.notEqual(refusalFor([controlOf(m, '$posChild')]), '此控件没有 Position 行，不能拖动');

    // the mixed selection (the live drag passes multi-control lists): the auto child's
    // sentence wins even when the grid-placed child is listed first - refusalFor checks
    // autoPlaced before gridPlaced regardless of the list's order
    assert.equal(refusalFor([controlOf(m, '$mixSpan'), controlOf(m, '$autoA')]),
        '控件 $autoA 由 MATLAB 自动放置，位置不能在此修改');
});

test('reorder of an app-bound auto child re-places it', () => {
    const m = modelOf(REORDER_LINES);
    const cellOf = (scan, name) => {
        const hit = scan.cells.find((entry) => entry.name === name);
        assert.ok(hit !== undefined, `the scan holds a cell for ${name}`);
        return [hit.row, hit.column];
    };

    // before the edit: One takes the first cell, Two the second
    const before = autoCellsOf(m, controlOf(m, 'Grid'), 1, 2);
    assert.deepEqual(cellOf(before, 'One'), [1, 1]);
    assert.deepEqual(cellOf(before, 'Two'), [1, 2]);

    const [op, reason] = makeReorderControl(m, 'One', 'forward');
    assert.notEqual(op, null, `the reorder was refused: ${reason}`);
    assert.equal(reason, '');

    const [model2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);

    // the cells follow the creation sequence: Two first, One second
    const m2 = parseComponents(model2.src);
    const after = autoCellsOf(m2, controlOf(m2, 'Grid'), 1, 2);
    assert.deepEqual(cellOf(after, 'Two'), [1, 1]);
    assert.deepEqual(cellOf(after, 'One'), [1, 2]);

    const text = model2.lines.join('\n');
    assert.ok(!text.includes('One.Layout'), 'no Layout line was written for One');
    assert.ok(!text.includes('Two.Layout'), 'no Layout line was written for Two');
});

test('the old refusals stay', async () => {
    const m = await fixtureModel();

    const [reorderOp, reorderWhy] = makeReorderControl(m, '$autoA', 'forward');
    assert.equal(reorderOp, null, `the reorder was planned: ${reorderWhy}`);
    assert.equal(reorderWhy, 'the control $autoA is a local container, so it cannot be reordered');

    // the grid-placed refusal stays; a '$' name cannot reach it (the local refusal stays
    // first, the order this task's Interfaces keep), so it is pinned on an app-bound
    // explicit child, and $mixSpan is pinned with the local sentence it actually gets
    const c = modelOf(CELL_LINES);
    const [cellOp, cellWhy] = makeReorderControl(c, 'Cell', 'forward');
    assert.equal(cellOp, null, `the reorder was planned: ${cellWhy}`);
    assert.equal(cellWhy,
        'the control Cell is placed by a grid, so it has no position of its own');
    const [spanOp, spanWhy] = makeReorderControl(m, '$mixSpan', 'forward');
    assert.equal(spanOp, null, `the reorder was planned: ${spanWhy}`);
    assert.equal(spanWhy, 'the control $mixSpan is a local container, so it cannot be reordered');

    // the reparent's local refusal stays first for a '$' name ...
    const [reparentOp, reparentWhy] = makeReparentControl(m, '$autoA', 'UIFigure');
    assert.equal(reparentOp, null, `the reparent was planned: ${reparentWhy}`);
    assert.equal(reparentWhy,
        'the control $autoA is a local container, so it cannot be reparented');

    // ... and the "created in the local container" refusal stays ahead of the lifted
    // missing-Position one: an app-bound auto child of a local grid still cannot leave it
    const inLocal = modelOf(LOCAL_GRID_LINES);
    const [innerOp, innerWhy] = makeReparentControl(inLocal, 'Inner', '');
    assert.equal(innerOp, null, `the reparent was planned: ${innerWhy}`);
    assert.equal(innerWhy,
        'the control Inner is created in the local container $g, so its parent cannot be rewritten');
});

test('reparent of an app-bound auto child splices the parent only', () => {
    const m = modelOf(REPARENT_LINES);

    const [op, reason] = makeReparentControl(m, 'One', 'Panel');
    assert.notEqual(op, null, `the reparent was refused: ${reason}`);
    assert.equal(reason, '');

    const [model2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);

    const text = model2.lines.join('\n');
    assert.ok(text.includes("app.One = uilabel(app.Panel, 'Text', 'One');"),
        'the creation line names the new parent');
    assert.ok(!text.includes('One.Position'), 'no Position line was written');
    assert.ok(!text.includes('One.Layout'), 'no Layout line was written');

    // the same splice for an auto child that CARRIES a Position line (POS_REPARENT_LINES,
    // the fixture's $posChild shape app-bound): a Position line does not block autoPlaced,
    // so the planner plans - and the edit is still the creation-line parent splice alone,
    // the child's own Position line is never rebased, it stays byte-identical
    const p = modelOf(POS_REPARENT_LINES);
    const [posOp, posWhy] = makeReparentControl(p, 'Pos', 'Panel');
    assert.notEqual(posOp, null, `the reparent was refused: ${posWhy}`);
    assert.equal(posWhy, '');

    const [posModel2, posReport] = applyOps(p, posOp);
    assert.equal(posReport.applied[0], true);

    const posText = posModel2.lines.join('\n');
    assert.ok(posText.includes("app.Pos = uilabel(app.Panel, 'Text', 'Pos');"),
        'the creation line names the new parent');
    assert.ok(posText.includes('            app.Pos.Position = [5 6 70 18];'),
        'the Position line survives byte-identical, with its indentation');
});

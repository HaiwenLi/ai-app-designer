// The layout of the auto-placement fixture: the auto-placed children carry their computed
// cell and a rectangle, a Position on a grid child loses to the cell, the growth says one
// line through the grid's channel, and a grown explicit span places where an ungrown one
// does not. Everything here runs through the one layoutOf, with the solve in the smoke
// probe's shape - gridParamsOf per uigridlayout, the stand-in measure [80, 22]. Nothing is
// evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { layoutOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { lineOfMessage } from '../../src/web/diagnostics.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The model of the auto-placement fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('auto_grid_app.m'), 'auto_grid_app.m');
    return parseComponents(src);
}

// The Source of a little app file written here as text. The reader takes bytes, so the text
// becomes the bytes directly and nothing is written.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((c) => c.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

// The layout entry called NAME, with a message that says so when it is missing.
function entryOf(layout, name) {
    const entry = layout.controls.find((control) => control.name === name);
    assert.ok(entry !== undefined, `the layout holds an entry for ${name}`);
    return entry;
}

// The solve in the smoke probe's shape: every uigridlayout that has a row of the rough run
// is solved from it, with the stand-in measure [80, 22] for the faces the browser would
// measure.
function solveOf() {
    return (model, roughRows) => {
        const answers = new Map();
        for (const grid of model.controls) {
            if (grid.type !== 'uigridlayout') continue;
            const row = roughRows.find((entry) => entry.name === grid.name);
            if (row === undefined) continue;
            answers.set(grid.name, solveGrid(gridParamsOf(grid, row, model), () => [80, 22]));
        }
        return answers;
    };
}

// One placement of MODEL, no tab picked: the shape layoutOf answers the page.
function layoutOfModel(model) {
    return layoutOf(model, new Map(), solveOf());
}

test('auto children render in order and a Position does not', async () => {
    const m = await fixtureModel();
    const layout = layoutOfModel(m);

    const autoA = entryOf(layout, '$autoA');
    const autoB = entryOf(layout, '$autoB');
    const autoC = entryOf(layout, '$autoC');
    const autoD = entryOf(layout, '$autoD');
    assert.deepEqual(autoA.cell, [1, 1]);
    assert.deepEqual(autoB.cell, [1, 2]);
    assert.deepEqual(autoC.cell, [2, 1]);
    assert.deepEqual(autoD.cell, [2, 2]);
    for (const entry of [autoA, autoB, autoC, autoD]) {
        assert.equal(entry.onCanvas, true, `${entry.name} is on the canvas`);
        assert.ok(entry.rect !== null, `${entry.name} has a rectangle`);
    }
    assert.ok(autoA.rect[0] < autoB.rect[0], '$autoA lies left of $autoB');
    assert.ok(autoA.rect[1] > autoC.rect[1], '$autoA lies above $autoC (y up)');
    // placedByGrid gates the drag's placement rows, so the autoPlaced arm needs its own pin.
    assert.equal(autoA.placedByGrid, true, '$autoA, auto-placed, counts as placed by its grid');

    const posChild = entryOf(layout, '$posChild');
    assert.deepEqual(posChild.cell, [1, 1]);
    assert.equal(posChild.onCanvas, true);
    assert.notDeepEqual(posChild.rect, [5, 6, 70, 18]);
    assert.notDeepEqual(posChild.rect, [0, 0, 0, 0]);
    // The autoPlaced branch must win the branch order over the literal Position: the rect is
    // the grid-solved cell [1, 1] rectangle (w 100, h 80, the grid's own lists), not the
    // Position quadruple translated into absolute pixels.
    assert.deepEqual(posChild.rect, [280, 80, 100, 80]);

    const mixSpan = entryOf(layout, '$mixSpan');
    assert.equal(mixSpan.cell, null);
    assert.equal(mixSpan.placedByGrid, true);

    const held = entryOf(layout, '$held');
    assert.equal(held.onCanvas, false);
    assert.equal(held.cell, null);

    const line = layout.diagnostics.find((text) =>
        text.includes('$held') && text.includes('没有 Position 行'));
    assert.ok(line !== undefined, 'the diagnostics say $held has no Position line');
    // The suppression arm keeps the Position-less autos off the per-control line: the
    // non-literal $held is the fixture's one child that says it.
    assert.ok(layout.diagnostics.every((text) =>
        !text.includes('没有 Position 行') || text.includes('$held')),
    'no auto child says the Position line; $held alone does');
});

test('the tab group in the grid is on the canvas', async () => {
    const m = await fixtureModel();
    const layout = layoutOfModel(m);

    const tg = entryOf(layout, '$tg');
    const tabLabel = entryOf(layout, '$tabLabel');
    assert.deepEqual(tg.cell, [1, 1]);
    assert.equal(tg.onCanvas, true);
    assert.equal(tabLabel.onCanvas, true);
    // The bounded nested propagation: the label sits in the tab of the grid-placed group,
    // so its rectangle comes from the solved cell, not the first-pass zero placeholder.
    assert.ok(tabLabel.rect !== null, '$tabLabel has a rectangle');
    assert.notDeepEqual(tabLabel.rect, [0, 0, 0, 0], '$tabLabel is not at the placeholder');
    assert.ok(tabLabel.rect[2] > 0 && tabLabel.rect[3] > 0, '$tabLabel has a non-zero rectangle');
});

test('the growth sentence uses the grid channel', async () => {
    const m = await fixtureModel();
    const layout = layoutOfModel(m);

    const growth = '$gGrow：子控件多于格子，MATLAB 运行时会使网格增长';
    const approximate = '$gGrow：网格使用 fit 或 1x，大小为近似值';
    assert.ok(layout.diagnostics.includes(growth), 'the growth sentence is among the diagnostics');
    assert.ok(layout.diagnostics.includes(approximate),
        'the grid that also grew keeps its approximate sentence');
    assert.ok(!layout.diagnostics.some((line) =>
        line.startsWith('$gAuto') && line.includes('子控件多于格子')),
    '$gAuto, whose children fit, says no growth');

    const grid = controlOf(m, '$gGrow');
    assert.equal(lineOfMessage(growth, m), grid.createLine,
        'the growth sentence reads its line from the grid it names');

    // A grid whose sizes cannot be computed fails its solve: the failed-solve branch has
    // already continued, so the growth sentence must not appear, though the two autos
    // overflowed the one cell and the grid genuinely grew. The non-literal RowHeight (a
    // variable, as the fixture spells one) is what leaves the rows list a size that is
    // none of number, 'fit' or '1x'.
    const failed = parseComponents(sourceOf([
        'classdef HeldApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Grid.RowHeight = someRow;',
        '            app.A = uilabel(app.Grid);',
        '            app.B = uilabel(app.Grid);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const failedLayout = layoutOfModel(failed);
    assert.ok(failedLayout.diagnostics.some((text) =>
        text.startsWith('Grid：') && text.includes('不可计算')),
    'the grid whose sizes cannot be computed says its own line');
    assert.ok(!failedLayout.diagnostics.some((text) => text.includes('子控件多于格子')),
    'a failed grid does not also say it grew');
    for (const name of ['A', 'B']) {
        const entry = entryOf(failedLayout, name);
        assert.equal(entry.rect, null, `${name} has no rectangle on a failed grid`);
        assert.equal(entry.cell, null, `${name} has no computed cell on a failed grid`);
    }
});

test('a grown explicit span gets a rectangle and an ungrown one does not', () => {
    // The [1 1] grid whose autos grow the rows by one: the explicit row-2 span places
    // against the grown rows, sharing its cell with the auto that grew into it.
    const grown = parseComponents(sourceOf([
        'classdef GrownApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [1 1]);',
        '            app.E = uilabel(app.Grid);',
        '            app.E.Layout.Row = 2;',
        '            app.E.Layout.Column = 1;',
        '            app.A = uilabel(app.Grid);',
        '            app.B = uilabel(app.Grid);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const grownLayout = layoutOfModel(grown);
    const eGrown = entryOf(grownLayout, 'E');
    const bGrown = entryOf(grownLayout, 'B');
    assert.ok(eGrown.rect !== null, 'app.E places against the grown rows');
    assert.ok(bGrown.rect !== null, 'app.B places in the row the autos grew');

    // The [2 2] grid whose explicit row-5 span nothing grows: app.E stays unplaced, the
    // auto app.A places, and no grid says it grew.
    const ungrown = parseComponents(sourceOf([
        'classdef OutApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [2 2]);',
        '            app.E = uilabel(app.Grid);',
        '            app.E.Layout.Row = 5;',
        '            app.E.Layout.Column = 1;',
        '            app.A = uilabel(app.Grid);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const ungrownLayout = layoutOfModel(ungrown);
    const eUngrown = entryOf(ungrownLayout, 'E');
    const aUngrown = entryOf(ungrownLayout, 'A');
    assert.equal(eUngrown.rect, null, 'app.E, row 5 of two rows, has no rectangle');
    assert.ok(aUngrown.rect !== null, 'app.A places in the grid as it stands');
    assert.ok(!ungrownLayout.diagnostics.some((line) => line.includes('子控件多于格子')),
        'no grid says it grew');
});

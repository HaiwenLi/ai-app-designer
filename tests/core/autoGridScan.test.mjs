// The scan of slice A (Task 3): autoCellsOf walks a grid's children in the model's creation
// order and gives every autoPlaced child MATLAB's next free cell - left to right, then top to
// bottom - while an explicit Layout span is reserved the moment the walk reaches it. A grid
// whose cells run out grows by rows of '1x' - never by columns - and the grown row count is
// what gridParamsOf appends '1x' entries for. An out-of-range explicit span occupies nothing
// while the walk holds, yet keeps its literal span in gridChildrenOf, so the final rows list
// places it once an auto's growth covers it; the overlap stays legal. A partial line reads
// the missing dimension as 1 and is not auto, and a non-literal Layout line occupies nothing
// and is returned by neither the scan nor the children, for nothing from the file is
// evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { autoCellsOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';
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

// The scan as pairs the assertions read: [name, row, column] in walk order.
function cellsOf(model, grid, rowCount, columnCount) {
    return autoCellsOf(model, grid, rowCount, columnCount).cells
        .map((cell) => [cell.name, cell.row, cell.column]);
}

test('an all-auto grid fills left to right, then down', async () => {
    const m = await fixtureModel();
    const grid = controlOf(m, '$gAuto');

    const scan = autoCellsOf(m, grid, 2, 2);
    assert.deepEqual(cellsOf(m, grid, 2, 2), [
        ['$autoA', 1, 1],
        ['$autoB', 1, 2],
        ['$autoC', 2, 1],
        ['$autoD', 2, 2],
    ]);
    assert.equal(scan.rowCount, 2, 'a full 2 by 2 walk needs no growth');

    const params = gridParamsOf(grid, { w: 200, h: 160 }, m);
    assert.deepEqual(params.rows, [40, 40]);
    assert.deepEqual(params.columns, [80, 80]);

    for (const cell of scan.cells) {
        const child = params.children.find((c) => c.name === cell.name);
        assert.ok(child !== undefined, `${cell.name} is in the children list`);
        assert.deepEqual([child.row, child.column], [cell.row, cell.column],
            `${cell.name} carries the same cell in the children list`);
    }
});

test('an explicit span is reserved as the walk reaches it', async () => {
    const m = await fixtureModel();
    const grid = controlOf(m, '$gMix');

    // mixSpan takes row 1 across both columns first; the autos continue below it.
    assert.deepEqual(cellsOf(m, grid, 2, 2), [
        ['$mixA', 2, 1],
        ['$mixB', 2, 2],
    ]);
    const children = gridParamsOf(grid, { w: 200, h: 160 }, m).children;
    const span = children.find((c) => c.name === '$mixSpan');
    assert.ok(span !== undefined, '$mixSpan is in the children list');
    assert.deepEqual([span.row, span.column], [1, [1, 2]]);

    // inline: auto A, then B explicit at row 1 column 2, then auto C - B's cell is reserved
    // when the walk passes it, so C goes to the next free cell, row 2 column 1.
    const inline = parseComponents(sourceOf([
        'classdef MixApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [2 2]);',
        '            app.A = uilabel(app.Grid);',
        '            app.B = uilabel(app.Grid);',
        '            app.B.Layout.Row = 1;',
        '            app.B.Layout.Column = 2;',
        '            app.C = uilabel(app.Grid);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const small = controlOf(inline, 'Grid');
    assert.deepEqual(cellsOf(inline, small, 2, 2), [
        ['A', 1, 1],
        ['C', 2, 1],
    ]);
    const childB = gridParamsOf(small, { w: 200, h: 160 }, inline).children
        .find((c) => c.name === 'B');
    assert.ok(childB !== undefined, 'app.B is in the children list');
    assert.deepEqual([childB.row, childB.column], [1, 2]);
    assert.deepEqual(gridParamsOf(small, { w: 200, h: 160 }, inline).children
        .map((c) => c.name), ['A', 'B', 'C'],
        'the children list holds the creation order, auto and explicit children merged');
});

test('a full grid grows by rows of 1x', async () => {
    const m = await fixtureModel();
    const grid = controlOf(m, '$gGrow');

    const scan = autoCellsOf(m, grid, 1, 2);
    assert.deepEqual(cellsOf(m, grid, 1, 2), [
        ['$growA', 1, 1],
        ['$growB', 1, 2],
        ['$growC', 2, 1],
    ]);
    assert.equal(scan.rowCount, 2, 'the third label opens a second row');
    assert.equal(scan.cells.find((c) => c.name === '$growC').column, 1,
        'the overflow child takes column 1 of the new row');

    const params = gridParamsOf(grid, { w: 200, h: 160 }, m);
    assert.deepEqual(params.rows, ['1x', '1x']);
    assert.deepEqual(params.columns, [40, 40], 'columns never grow');
});

test('an out-of-range explicit span does not grow the grid', () => {
    const m = parseComponents(sourceOf([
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
    const grid = controlOf(m, 'Grid');

    const scan = autoCellsOf(m, grid, 2, 2);
    assert.deepEqual(cellsOf(m, grid, 2, 2), [['A', 1, 1]],
        'row 5 lies outside the two rows, so the span occupies nothing');
    assert.equal(scan.rowCount, 2, 'a span that does not fit grows nothing');

    const childE = gridParamsOf(grid, { w: 200, h: 160 }, m).children
        .find((c) => c.name === 'E');
    assert.ok(childE !== undefined, 'app.E stays in the children list');
    assert.equal(childE.row, 5, 'app.E keeps its literal span');
});

test('an out-of-range explicit span places against rows an auto overflow grew', () => {
    const m = parseComponents(sourceOf([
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
    const grid = controlOf(m, 'Grid');

    const scan = autoCellsOf(m, grid, 1, 1);
    assert.deepEqual(cellsOf(m, grid, 1, 1), [
        ['A', 1, 1],
        ['B', 2, 1],
    ]);
    assert.equal(scan.rowCount, 2, 'the second auto grows the grid by one row');

    const children = gridParamsOf(grid, { w: 200, h: 160 }, m).children;
    assert.equal(children.find((c) => c.name === 'E').row, 2,
        'app.E is placed against the grown rows');
    assert.equal(children.find((c) => c.name === 'B').row, 2,
        'the overlap of app.E and app.B is the result, not a refusal');
});

test('a partial child keeps column 1 and is not auto', () => {
    const m = parseComponents(sourceOf([
        'classdef PartialApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [2 2]);',
        '            app.Part = uilabel(app.Grid);',
        '            app.Part.Layout.Row = 1;',
        '            app.A = uilabel(app.Grid);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const grid = controlOf(m, 'Grid');

    assert.deepEqual(cellsOf(m, grid, 2, 2), [['A', 1, 2]],
        'only app.A is auto; the missing column of app.Part reads as 1, so app.A follows at column 2');
    const children = gridParamsOf(grid, { w: 200, h: 160 }, m).children;
    const part = children.find((c) => c.name === 'Part');
    assert.ok(part !== undefined, 'app.Part is in the children list');
    assert.deepEqual([part.row, part.column], [1, 1]);
});

test('a non-literal Layout line occupies nothing', async () => {
    const m = await fixtureModel();
    const held = controlOf(m, '$gHeld');

    const scan = autoCellsOf(m, held, 1, 1);
    assert.deepEqual(scan.cells, [], '$held is no cell of the grid');
    assert.deepEqual(gridParamsOf(held, { w: 200, h: 160 }, m).children, [],
        '$held is no child of the grid');

    const both = parseComponents(sourceOf([
        'classdef BothApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Both = uilabel(app.Grid);',
        '            app.Both.Layout.Column = 1;',
        '            app.Both.Layout.Row = someRow;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const grid = controlOf(both, 'Grid');
    assert.deepEqual(gridParamsOf(grid, { w: 200, h: 160 }, both).children, [],
        'a variable on Layout.Row places nothing, for nothing is evaluated');
});

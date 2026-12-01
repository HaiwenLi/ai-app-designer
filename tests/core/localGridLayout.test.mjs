// The grid parameters and the canvas of the local containers (Task 3): a grid's size matrix
// is the base of '1x' lines the file's RowHeight and ColumnWidth overlay by index, a paired
// constructor Padding is a literal the one literal reading sees, and the fixture's local
// grids, their children and the other tab stand in the session's placement - the solved cell
// of a numeric grid, a later non-literal that is not evaluated, and a tab nothing shows
// until showTab names it. Nothing of a file's text is ever evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { createSession } from '../../src/web/session.mjs';
import { gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { fixtureBytes, sha256Hex } from '../helpers/env.mjs';

// The model of the grid-idiom fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('local_grid_app.m'), 'local_grid_app.m');
    return parseComponents(src);
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((c) => c.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

// The session with SOURCE opened, the bytes read the way the server reads a file.
function sessionOf(text, measure) {
    const bytes = new TextEncoder().encode(text);
    const session = createSession({ measure });
    session.open({
        id: 'f1',
        name: 'local_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return session;
}

const CELLS_APP = [
    'classdef LocalCellsApp < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 200 100];',
    '            g = uigridlayout(app.UIFigure, [2 2]);',
    '            g.RowHeight = {20, 30};',
    '            g.ColumnWidth = {40, 50};',
    '            g.Padding = 0;',
    '            g.RowSpacing = 0;',
    '            g.ColumnSpacing = 0;',
    '            a = uilabel(g);',
    '            a.Layout.Row = 1;',
    '            a.Layout.Column = 1;',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test("the fixture's main grid overlays the size matrix", async () => {
    const m = await fixtureModel();
    const answer = gridParamsOf(controlOf(m, '$gMain'), { w: 380, h: 280 }, m);

    assert.deepEqual(answer.rows, [25, '1x', '1x'],
        "the {25, '1x'} list overlays the first two of the matrix's three rows");
    assert.deepEqual(answer.columns, ['fit', '1x']);
    assert.equal(answer.padding, 8);
    assert.equal(answer.rowSpacing, 6);
    assert.equal(answer.columnSpacing, 4);
    assert.ok(answer.rows.every((size) => size !== null),
        'the missingHeights line is not the effective list');
});

test('a paired Padding overrides METRICS', async () => {
    const m = await fixtureModel();
    const answer = gridParamsOf(controlOf(m, '$gInner'), { w: 180, h: 60 }, m);

    assert.equal(answer.padding, 0, 'the constructor pair is a literal numberPropOf reads');
    assert.deepEqual(answer.rows, ['1x']);
    assert.deepEqual(answer.columns, ['1x', '1x']);
});

test('a grid with no size matrix is unchanged', async () => {
    const src = readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m');
    const m = parseComponents(src);
    const answer = gridParamsOf(controlOf(m, 'GridLayout'), { w: 800, h: 600 }, m);

    assert.deepEqual(answer.rows, ['1x', '1x']);
    assert.deepEqual(answer.columns, ['1x']);
});

test('a numeric local grid places a child at the solved cell', () => {
    const session = sessionOf(CELLS_APP, () => [22, 22]);
    const state = session.state();

    const a = state.controls.find((c) => c.name === '$a');
    assert.ok(a !== undefined, 'the local label is a control of the session');
    // Content height 100, the first row 20 high at the top, y up: the cell's bottom is 80,
    // the first column 40 wide at the left, padding 0, the grid fills the figure.
    assert.deepEqual(a.rect, [0, 80, 40, 20]);
    assert.equal(a.onCanvas, true);
});

test('a later non-literal is not evaluated', async () => {
    const text = [
        'classdef RebindApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = {10};',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = later;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const src = readAppSource(new TextEncoder().encode(text));
    const m = parseComponents(src);

    const first = gridParamsOf(controlOf(m, '$g'), { w: 100, h: 100 }, m);
    assert.deepEqual(first.rows, [10],
        'the later assignment belongs to the second binding, not to this grid');

    const session = sessionOf(text, () => [22, 22]);
    assert.ok(session.state().diagnostics.some((line) =>
        line.startsWith('$g$2') && line.includes('网格行列的大小不可计算')),
    session.state().diagnostics.join(' / '));
});

test('the other tab is not drawn until showTab', async () => {
    const bytes = await fixtureBytes('local_grid_app.m');
    const session = createSession({ measure: () => [80, 22] });
    session.open({
        id: 'f1',
        name: 'local_grid_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });

    const before = session.state();
    assert.equal(before.controls.find((c) => c.name === '$titleLbl').onCanvas, true);
    assert.equal(before.controls.find((c) => c.name === '$rebound').onCanvas, false);

    session.showTab('$tabs', '$otherTab');
    const after = session.state();
    assert.equal(after.controls.find((c) => c.name === '$titleLbl').onCanvas, false);
    assert.equal(after.controls.find((c) => c.name === '$rebound').onCanvas, true);
});

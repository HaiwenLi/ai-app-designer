// The grid solver on the page (Task 34): the controls a uigridlayout places are drawn at their
// solved cells, a click selects one and a drag refuses, a grid that uses fit or 1x says one
// diagnostic, and a grid whose size is a variable puts its children off the canvas. The harness
// drives the page in headless Edge; the server runs in this process and the app in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, rectOf, dragRect, clickPoint } from '../helpers/page.mjs';

// The temp app: one uigridlayout on the figure, padding and spacings the defaults,
// RowHeight {80, 'fit'} and ColumnWidth {100, '1x'}, a label in (1, 1) and a button in (2, 2).
// The figure is 800x600, so the grid's drawable area is 780x580 at (10, 10), and the solver's
// hand-computed cells are: row 1 is 80 high with its top at 500 (y up), row 2 takes the
// button's natural height 22 with its top at 468; column 1 is 100 wide, column 2 shares the
// 780 - 10 - 100 = 670 that is left. Lbl lands at [10 510 100 80], Btn at [120 478 670 22].
// ROWHEIGHT is the RowHeight cell's text: 'fit' in three tests, a variable in the fourth.
function gridApp(rowHeight) {
    return ['classdef grid_cells_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Grid',
        '        Lbl',
        '        Btn',
        '        H',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        '            app.H = 90;',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 800 600];',
        '            app.Grid = uigridlayout(app.UIFigure);',
        `            app.Grid.RowHeight = ${rowHeight};`,
        "            app.Grid.ColumnWidth = {100, '1x'};",
        '            app.Lbl = uilabel(app.Grid);',
        "            app.Lbl.Text = 'Name';",
        '            app.Lbl.Layout.Row = 1;',
        '            app.Lbl.Layout.Column = 1;',
        '            app.Btn = uibutton(app.Grid);',
        "            app.Btn.Text = 'Push';",
        '            app.Btn.Layout.Row = 2;',
        '            app.Btn.Layout.Column = 2;',
        '        end',
        '    end',
        'end', ''].join('\n');
}

const LBL_RECT = [10, 510, 100, 80];
const BTN_RECT = [120, 478, 670, 22];

test('the controls a grid places are drawn at their cells', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('grid_cells_app.m', gridApp("{80, 'fit'}")) });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'Lbl'), LBL_RECT);
    assert.deepEqual(rectOf(state, 'Btn'), BTN_RECT);      // the cell's height is the face's 22, not the row's leftover
    assert.deepEqual(rectOf(state, 'Grid'), [0, 0, 800, 600]);
    assert.equal(state.controls.find((c) => c.name === 'Lbl').onCanvas, true);
    assert.equal(state.controls.find((c) => c.name === 'Btn').onCanvas, true);
    const box = await tool.page.box('[data-name="Lbl"]');
    const root = await tool.page.box('#appRoot');
    assert.deepEqual([box.x - root.x, box.y - root.y, box.w, box.h], [10, 10, 100, 80]);    // y counted from the top: 600 - 510 - 80
    assert.equal(await tool.page.evaluate("document.querySelector('[data-name=\"Btn\"]') !== null"), true);
    assert.ok(!state.diagnostics.some((d) => d.includes('此版本不绘制由网格布局放置的控件')),
        state.diagnostics.join(' / '));                    // the aggregate line is gone
});

test('a click selects a placed control and a drag refuses with the sentence', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('grid_cells_app.m', gridApp("{80, 'fit'}")) });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    const before = await readFile(tool.filePath, 'utf8');

    await clickPoint(tool, root, [LBL_RECT[0] + LBL_RECT[2] / 2, LBL_RECT[1] + LBL_RECT[3] / 2]);
    assert.deepEqual((await stateOf(tool)).selection, ['Lbl']);
    const row = await tool.page.evaluate(`(() => {
        const el = document.querySelector('#inspector [data-insp-prop="Row"]');
        return el === null ? null
            : { value: el.querySelector('input[data-insp-editor="Row"]')?.value ?? '', text: el.textContent };
    })()`);
    assert.ok(row !== null, 'the inspector holds the grid row');
    assert.equal(row.value, '1', 'the 行 field shows the cell the file writes');

    await dragRect(tool, root, LBL_RECT, 10, 10);
    const state = await stateOf(tool);
    assert.equal(state.status, '此控件由网格布局放置');
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'Lbl'), LBL_RECT);
    assert.equal(await readFile(tool.filePath, 'utf8'), before);
});

test('a grid with fit or 1x says one diagnostic', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('grid_cells_app.m', gridApp("{80, 'fit'}")) });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    const lines = state.diagnostics.filter((d) => d.includes('网格使用 fit 或 1x'));
    assert.deepEqual(lines, ['Grid：网格使用 fit 或 1x，大小为近似值']);
});

test('a grid whose size is a variable puts its children off the canvas with a diagnostic', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('grid_var_app.m', gridApp('{80, app.H}')) });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    assert.equal(state.controls.find((c) => c.name === 'Lbl').rect, null);
    assert.equal(state.controls.find((c) => c.name === 'Btn').rect, null);
    assert.equal(await tool.page.evaluate("document.querySelector('[data-name=\"Lbl\"]') === null"), true);
    assert.equal(await tool.page.evaluate("document.querySelector('[data-name=\"Btn\"]') === null"), true);
    assert.ok(state.diagnostics.includes('Grid：网格行列的大小不可计算，其子控件不绘制'),
        state.diagnostics.join(' / '));
});

// The auto-placement fixture on the page (Task 5): the auto children render on the canvas
// with their computed cells, and the inspector shows those cells read-only - 行 and 列 carry
// the integers and the reason, and neither row takes an editor. The drag and the save are
// Task 8's. The harness drives the page in headless Edge; the server runs in this process
// and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

test('auto children are on the canvas with their cells', async (t) => {
    const tool = await startTool({ fixture: 'auto_grid_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    const entry = (name) => state.controls.find((control) => control.name === name);

    for (const name of ['$autoA', '$autoB', '$autoC', '$autoD', '$tg', '$tabLabel', '$posChild']) {
        assert.equal(entry(name).onCanvas, true, `${name} renders on the canvas`);
    }
    assert.deepEqual(entry('$autoA').cell, [1, 1], 'the walk gave $autoA the first cell');
    assert.deepEqual(entry('$growC').cell, [2, 1], 'the grown grid placed $growC in the new row');
    assert.deepEqual(entry('$posChild').cell, [1, 1]);
    assert.notDeepEqual(entry('$posChild').rect, [5, 6, 70, 18],
        'the Position line loses to the computed cell');
    assert.equal(entry('$held').onCanvas, false,
        'the non-literal Layout stays unplaced');
});

test('the inspector shows the computed cell read-only', async (t) => {
    const tool = await startTool({ fixture: 'auto_grid_app.m' });
    t.after(() => tool.close());

    const rowOf = (prop) => tool.page.evaluate(`((prop) => {
        const el = document.querySelector('#inspector [data-insp-prop="' + prop + '"]');
        if (el === null) return null;
        const ro = el.querySelector('[data-insp-readonly]');
        const note = el.querySelector('.inote');
        return {
            ro: ro === null ? '' : ro.textContent,
            input: el.querySelector('input[data-insp-editor]') !== null,
            note: note === null ? null : note.textContent,
        };
    })(${JSON.stringify(prop)})`);

    await clickElement(tool, '#tree [data-tree="$mixA"]');

    const row = await rowOf('Row');
    assert.ok(row !== null, 'the inspector holds the 行 row');
    assert.equal(row.ro, '2', 'the computed row is shown');
    assert.equal(row.input, false, 'the computed cell takes no editor');
    assert.equal(row.note, 'MATLAB 自动放置，文件中没有 Layout 行');

    const col = await rowOf('Column');
    assert.ok(col !== null, 'the inspector holds the 列 row');
    assert.equal(col.ro, '1', 'the computed column is shown');
    assert.equal(col.input, false, 'the computed column takes no editor');
    assert.equal(col.note, 'MATLAB 自动放置，文件中没有 Layout 行');

    await clickElement(tool, '#tree [data-tree="$autoB"]');
    const autoBRow = await rowOf('Row');
    assert.equal(autoBRow.ro, '1', '$autoB sits in row 1');
    assert.equal(autoBRow.input, false, '$autoB\'s row takes no editor');
    const autoBCol = await rowOf('Column');
    assert.equal(autoBCol.ro, '2', '$autoB sits in column 2');
    assert.equal(autoBCol.input, false, '$autoB\'s column takes no editor');
});

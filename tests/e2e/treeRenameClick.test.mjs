// The tree's rename editor owns its clicks (the M2b slice, ruling C3): a click inside the
// .tree-rename input does not reach the row's click handler - no select/reveal runs under the
// editor, and the editor keeps the focus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

test('a click inside the rename editor does not select the row', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // The inline editor opens on the row's double-click, the way the owner starts it.
    await tool.page.evaluate(
        "document.querySelector('[data-tree=\"C\"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"C\"] input.tree-rename') !== null"), true,
        'the row became an input');

    // Nothing is selected yet, and the editor holds the focus.
    assert.deepEqual((await stateOf(tool)).selection, []);

    // A click inside the editor - the way a click that moves the caret is.
    await clickElement(tool, '[data-tree="C"] input.tree-rename');

    // The row's click handler did not run: no selection was made, the editor still stands,
    // and it keeps the focus.
    assert.deepEqual((await stateOf(tool)).selection, []);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"C\"] input.tree-rename') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.activeElement === document.querySelector('[data-tree=\"C\"] input.tree-rename')"), true);
});

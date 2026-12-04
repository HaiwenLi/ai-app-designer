// The discard reload goes through the page's openFile hook (M2a, ruling C3): with pending
// edits and a file changed on disk, choosing 放弃 in the reload ask reloads the way
// loadFromDisk does - the page-level open side effects fire, the reload diagnostics clear,
// the status says 已重新加载, and the changed file's bytes load. The page is driven in
// headless Edge; the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, linesOf, clickElement, dragRect, waitForReloadDialog } from '../helpers/page.mjs';

const A_RECT = [350, 300, 80, 22];
const B_LINE = '            app.B.Text = \'B\';';
const B_LINE_ALT = '            app.B.Text = \'beta\';';

async function dragA(tool) {
    await dragRect(tool, await tool.page.box('#appRoot'), A_RECT, 10, 10);
}

test('放弃 reloads through the page open: the status, the clean diagnostics, the disk bytes', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 310, 80, 22], 'the edit is pending');

    const text = await readFile(tool.filePath, 'utf8');
    assert.ok(text.includes(B_LINE), 'missing line');
    await writeFile(tool.filePath, text.replace(B_LINE, B_LINE_ALT), 'utf8');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadDiscard');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const state = await stateOf(tool);
    assert.equal(state.status, '已重新加载', 'the status of the reload through the hook');
    assert.deepEqual(rectOf(state, 'A'), A_RECT, 'the pending edit is gone');
    assert.equal(state.diagnostics.some((line) => line.includes('跳过')), false,
        state.diagnostics.join(' / '));
    const onDisk = linesOf(await readFile(tool.filePath, 'utf8'));
    assert.equal(onDisk.find((line) => line.includes('app.B.Text')), B_LINE_ALT,
        'the changed file\'s bytes loaded');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgReload') === null"), true);
});

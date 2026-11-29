// Reload when the file changes on disk (Task 28): silent follow, 重新应用 / 放弃 / 取消, F5.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, linesOf, clickElement, dragRect,
    waitForReloadDialog } from '../helpers/page.mjs';

const DRAG_DX = 10;
const DRAG_DY = 10;
const A_RECT = [350, 300, 80, 22];
const B_LINE = '            app.B.Text = \'B\';';
const B_LINE_ALT = '            app.B.Text = \'beta\';';

async function dragA(tool) {
    await dragRect(tool, await tool.page.box('#appRoot'), A_RECT, DRAG_DX, DRAG_DY);
}

async function replaceLine(filePath, from, to) {
    const text = await readFile(filePath, 'utf8');
    assert.ok(text.includes(from), `missing line: ${from}`);
    await writeFile(filePath, text.replace(from, to), 'utf8');
}

test('with no pending edit the canvas follows the file', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    assert.deepEqual(rectOf(await stateOf(tool), 'B'), [350, 250, 80, 22]);

    await replaceLine(tool.filePath,
        '            app.B.Position = [350 250 80 22];',
        '            app.B.Position = [400 250 80 22];');
    await tool.page.waitFor('window.designer.state().controls.find((c) => c.name === "B").rect[0] === 400', 6000);

    assert.deepEqual(rectOf(await stateOf(tool), 'B'), [400, 250, 80, 22]);
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgReload') === null"), true);
});

test('with pending edits 重新应用 keeps what still matches', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 310, 80, 22]);

    await replaceLine(tool.filePath, B_LINE, B_LINE_ALT);
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadReapply');
    await tool.page.waitFor("document.querySelector('#dlgReload') === null");

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 310, 80, 22]);
    assert.equal(state.dirty, true);
    assert.ok(!state.diagnostics.some((line) => line.includes('已跳过')), state.diagnostics.join(' / '));
});

test('重新应用 skips a record whose line changed', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    await replaceLine(tool.filePath,
        '            app.A.Position = [350 300 80 22];',
        '            app.A.Position = [100 100 80 22];');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadReapply');
    await tool.page.waitFor('window.designer.state().diagnostics.some((l) => l.includes("跳过"))');

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [100, 100, 80, 22]);
    assert.equal(state.dirty, false);
    assert.ok(state.diagnostics.some((line) => line.includes('A') && line.includes('跳过')),
        state.diagnostics.join(' / '));
});

test('放弃 reloads without the edits', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    await replaceLine(tool.filePath, B_LINE, B_LINE_ALT);
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadDiscard');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);
    const onDisk = linesOf(await readFile(tool.filePath, 'utf8'));
    assert.equal(onDisk.find((line) => line.includes('app.B.Text')), B_LINE_ALT);
});

test('取消 leaves everything', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    await replaceLine(tool.filePath, B_LINE, B_LINE_ALT);
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadCancel');
    await tool.page.waitFor("document.querySelector('#dlgReload') === null");

    assert.equal((await stateOf(tool)).dirty, true);

    // The poll must not ask again while the dismissed disk hash stands: instead of waiting
    // out a fixed clock, count the poll's own stat calls and require one full tick past the
    // cancel that brings no dialog back - the conditional form of the old 3500 ms wait.
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        window.__statCount = 0;
        window.fetch = (route, options) => {
            if (String(route).includes('/stat')) window.__statCount += 1;
            return realFetch(route, options);
        };
        return true;
    })()`);
    await tool.page.evaluate('window.__statBase = window.__statCount');
    await tool.page.waitFor('window.__statCount > window.__statBase', 8000);
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgReload') === null"), true);

    await replaceLine(tool.filePath, B_LINE_ALT, "            app.B.Text = 'third';");
    await waitForReloadDialog(tool);
});

test('F5 with pending asks', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    await tool.page.key('F5');
    await waitForReloadDialog(tool);
    assert.ok(await tool.page.evaluate(
        "document.querySelector('#dlgReload').textContent.includes('重新应用')"));
});
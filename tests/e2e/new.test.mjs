// The toolbar's 新建 (Task 43, the amendment of 2026-11-29): beside 打开, running the empty
// state's own New flow - the same save-mode dialog, the same refusals, the new file opened -
// with the reload path's 重新应用/放弃 ask when edits are pending. The real /api/dialog route
// runs through the stand-in script (the technique of blank.test.mjs's round trips); no fetch
// answer is stubbed and the native dialog is never opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, waitForReloadDialog } from '../helpers/page.mjs';
import { blankAppBytes } from '../../src/core/blankTemplate.mjs';

// The stand-in dialog script (tests/helpers/dialog-stub.ps1): the server starts it the way it
// starts the real one, and it answers the path the environment variable names - nothing at all
// when the variable is unset, the native dialog's word for 取消.
const DIALOG_STUB = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'helpers', 'dialog-stub.ps1');

async function freshPath(tool, name) {
    return path.join(tool.folder, name);
}

// The refusal the toolbar flow left on the diagnostics line.
async function diagText(tool) {
    return tool.page.text('#diag');
}

test('the toolbar 新建 writes the template, registers it and opens it', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    const fresh = await freshPath(tool, 'Toolbar1.m');
    process.env.DESIGNER_DIALOG_STUB_PATH = fresh;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });

    await clickElement(tool, '#btnNew');
    await tool.page.waitFor("window.designer.state().name === 'Toolbar1.m'");

    // The server wrote the template and registered it: the page opened the answer, the figure
    // stands in the tree, and the file leads the session's recent list.
    assert.deepEqual([...(await readFile(fresh))], [...blankAppBytes('Toolbar1')]);
    const state = await stateOf(tool);
    assert.equal(state.empty, false);
    assert.equal(state.controls.length, 1);
    assert.equal(state.controls[0].name, 'UIFigure');
    assert.equal(state.controls[0].type, 'uifigure');
    assert.deepEqual(state.recents, ['Toolbar1.m', 'canvas_app.m']);
    assert.equal(state.dirty, false);
});

test('the toolbar 新建 refuses a name that exists', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    process.env.DESIGNER_DIALOG_STUB_PATH = tool.filePath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });
    const before = await readFile(tool.filePath);

    await clickElement(tool, '#btnNew');
    await tool.page.waitFor("document.querySelector('#diag').textContent.includes('文件已存在，没有写入')");

    assert.equal((await stateOf(tool)).name, 'canvas_app.m');
    assert.deepEqual([...(await readFile(tool.filePath))], [...before],
        'the file on disk is byte-identical');
});

test('the toolbar 新建 asks when edits are pending', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    // A pending edit: select A and nudge it, the toolbar crop's own way of getting dirty. The
    // file's bytes on disk are the baseline the whole test leaves untouched.
    const before = await readFile(tool.filePath);
    await clickElement(tool, '[data-name="A"]');
    await tool.page.key('ArrowRight');
    assert.equal((await stateOf(tool)).dirty, true);

    const fresh = await freshPath(tool, 'Toolbar3.m');
    process.env.DESIGNER_DIALOG_STUB_PATH = fresh;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });

    // 重新应用 keeps the records and cancels the flow: no dialog, no write, the edit stands.
    await clickElement(tool, '#btnNew');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadReapply');
    await tool.page.waitFor("document.querySelector('#dlgReload') === null");
    assert.equal((await stateOf(tool)).name, 'canvas_app.m');
    assert.equal((await stateOf(tool)).dirty, true);
    await assert.rejects(access(fresh), 'the refused flow wrote nothing');

    // 放弃 lets the flow run on: the save ask, then the template. The pending records never
    // reach a file - the new file's open replaces the session (the G2C2 ruling: no premature
    // revert, so a cancel at the save dialog loses nothing).
    await clickElement(tool, '#btnNew');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadDiscard');
    await tool.page.waitFor("window.designer.state().name === 'Toolbar3.m'");

    assert.deepEqual([...(await readFile(fresh))], [...blankAppBytes('Toolbar3')]);
    assert.equal((await stateOf(tool)).dirty, false);
    assert.deepEqual([...(await readFile(tool.filePath))], [...before],
        'the nudge was never saved to the file it was made in');
});

test('a cancelled dialog writes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const fresh = await freshPath(tool, 'Toolbar4.m');

    // The stand-in runs with the variable unset, so the dialog round trip answers 取消. The
    // pass-through counter waits for the round trip's own completion instead of a fixed clock;
    // every route but the count goes through untouched.
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        window.__dialogDone = 0;
        window.fetch = (route, options) => {
            const call = realFetch(route, options);
            if (String(route).includes('/api/dialog')) {
                call.then(() => { window.__dialogDone += 1; }, () => {});
            }
            return call;
        };
        return true;
    })()`);
    const before = await readFile(tool.filePath);

    await clickElement(tool, '#btnNew');
    await tool.page.waitFor('window.__dialogDone >= 1');

    assert.equal((await stateOf(tool)).name, 'canvas_app.m');
    assert.equal((await stateOf(tool)).dirty, false);
    await assert.rejects(access(fresh), 'nothing was written');
    assert.deepEqual([...(await readFile(tool.filePath))], [...before]);
});

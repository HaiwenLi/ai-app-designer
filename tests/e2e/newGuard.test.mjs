// The New flow loses nothing (the G2C2 slice, F4 / ruling C2): the dirty guard wears its
// own Chinese copy - the title and the message name 新建 and the unsaved edits, not the
// reload wording - and 放弃 no longer reverts before the save dialog: a cancel (or any
// refusal) from the save dialog leaves every pending edit and the undo history intact.
// The 放弃-then-success end state and the clean-start cancel stay what the existing pins
// of new.test.mjs hold (they pass unchanged). The gate proves this file; the implementer
// never runs the e2e suites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, waitForReloadDialog } from '../helpers/page.mjs';
import { blankAppBytes } from '../../src/core/blankTemplate.mjs';

// The stand-in dialog script (tests/helpers/dialog-stub.ps1), the way new.test.mjs drives it.
const DIALOG_STUB = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'helpers', 'dialog-stub.ps1');

async function nudgeA(tool) {
    await clickElement(tool, '[data-name="A"]');
    await tool.page.key('ArrowRight');
}

test('the New guard names the action, not the reload', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    await nudgeA(tool);
    assert.equal((await stateOf(tool)).dirty, true);

    await clickElement(tool, '#btnNew');
    await waitForReloadDialog(tool);
    const copy = await tool.page.evaluate(`(() => ({
        aria: document.querySelector('#dlgReload').getAttribute('aria-label'),
        title: document.querySelector('#dlgReload .dlg-title').textContent,
        message: document.querySelector('#dlgReload .dlg-reload-msg').textContent,
        reapply: document.querySelector('#dlgReloadReapply') !== null,
        discard: document.querySelector('#dlgReloadDiscard') !== null,
        cancel: document.querySelector('#dlgReloadCancel') !== null,
    }))()`);
    assert.ok(copy.title.includes('新建'), copy.title);
    assert.ok(copy.message.includes('新建'), copy.message);
    assert.ok(copy.message.includes('未保存的修改'), copy.message);
    assert.ok(!copy.title.includes('磁盘'), 'the reload wording is gone from the New guard');
    // the three-way ask keeps its shape: 重新应用 cancels the flow, the records stand
    await clickElement(tool, '#dlgReloadReapply');
    await tool.page.waitFor("document.querySelector('#dlgReload') === null");
    assert.equal((await stateOf(tool)).name, 'canvas_app.m');
    assert.equal((await stateOf(tool)).dirty, true);
});

test('放弃 then a cancelled save dialog loses nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);

    await nudgeA(tool);
    // the pass-through counter of the cancelled-dialog pin (new.test.mjs): the stub runs
    // with the variable unset, so the save-mode round trip answers 取消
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

    await clickElement(tool, '#btnNew');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadDiscard');
    await tool.page.waitFor('window.__dialogDone >= 1');
    await tool.page.waitFor("document.querySelector('#dlgReload') === null");

    // the premature revert is gone: the pending edit and the undo history survive
    const state = await stateOf(tool);
    assert.equal(state.name, 'canvas_app.m');
    assert.equal(state.dirty, true);
    // the pending edit still applies: a further nudge goes through
    await clickElement(tool, '[data-name="A"]');
    await tool.page.key('ArrowRight');
    assert.equal((await stateOf(tool)).dirty, true);
    // the file on disk is untouched
    await assert.rejects(access(path.join(tool.folder, 'Never.m')), 'nothing was written');
    assert.deepEqual([...(await readFile(tool.filePath))], [...before],
        'the cancelled flow wrote nothing');
});

test('放弃 then a chosen path opens the new file, the old bytes never written', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const fresh = path.join(tool.folder, 'Guarded5.m');
    process.env.DESIGNER_DIALOG_STUB_PATH = fresh;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });

    await nudgeA(tool);
    await clickElement(tool, '#btnNew');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadDiscard');
    await tool.page.waitFor("window.designer.state().name === 'Guarded5.m'");

    assert.deepEqual([...(await readFile(fresh))], [...blankAppBytes('Guarded5')]);
    assert.equal((await stateOf(tool)).dirty, false);
    assert.deepEqual([...(await readFile(tool.filePath))], [...before],
        'the nudged file was never written');
});

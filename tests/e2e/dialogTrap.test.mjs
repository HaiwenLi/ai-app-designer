// The dialogs' Tab traps and the import report's modal guards (the M2b slice, rulings C1 and
// C2): a Tab - or a Shift+Tab - never leaves a dialog, and an activeElement that is not one of
// the dialog's focusables is taken to the first (Shift+Tab: the last) instead of letting the
// key escape to the page behind. The import report answers the same trap, and its Esc is
// stopped: no handler outside the report sees the key. The empty state stands in for the
// confirm asks here - the one trap helper serves every site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool } from '../helpers/tool.mjs';
import { clickElement } from '../helpers/page.mjs';

// The stand-in dialog script (tests/helpers/dialog-stub.ps1), the technique of import.test.mjs:
// the real /api/dialog route answers the path the environment variable names; the native dialog
// is never opened.
const DIALOG_STUB = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'helpers', 'dialog-stub.ps1');

// The single-page import mock, the import.test.mjs one: its report carries skipped and
// unmapped lines, so the report that opens is the real one.
const INV_MOCK = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<title>import mock</title>',
    '<style>',
    '    html { scrollbar-width: none; }',
    '    ::-webkit-scrollbar { width: 0; height: 0; }',
    '    html, body { margin: 0; }',
    '    .win { position: relative; width: 100vw; height: 100vh; box-sizing: border-box;',
    '           border: 1px solid #000; }',
    '    .el { position: absolute; }',
    '</style>',
    '</head>',
    '<body>',
    '<div class="win" data-m-root>',
    '    <div class="el" data-m-type="uitabgroup" data-m-name="TabGroup" data-m-box="root"',
    '         style="left:0;top:0;width:100%;height:100%"></div>',
    '    <div class="el" data-m-type="uibutton" data-m-name="MockButton"',
    '         style="left:40px;top:60px;width:90px;height:28px"></div>',
    '    <div class="el" data-m-type="uigauge" data-m-name="Gauge"',
    '         style="left:40px;top:150px;width:60px;height:60px"></div>',
    '</div>',
    '</body>',
    '</html>',
    '',
].join('\n');

// A page with no file, so the empty state stands (blank.test.mjs's technique): a fresh marker
// goes into the QUERY, not the hash, and the boot mark tells the new document from the old.
let emptyCount = 0;

async function openEmptyPage(tool) {
    await tool.page.evaluate('sessionStorage.clear()');
    emptyCount += 1;
    const url = `${tool.origin}/?empty=${emptyCount}#token=${tool.token}`;
    await tool.page.evaluate('window.__bootMark = 1');
    await tool.page.evaluate(`location.href = ${JSON.stringify(url)}`);
    await tool.page.waitFor("typeof window.designer !== 'undefined' && window.__bootMark === undefined");
    await tool.page.evaluate('window.designer.ready');
    await tool.page.waitFor("document.querySelector('#emptyState') !== null");
}

// The active element is taken outside the dialog's focusables: the button that holds the focus
// is blurred, and the body is what stays.
async function blurActive(tool) {
    await tool.page.evaluate('document.activeElement.blur()');
    assert.equal(await tool.page.evaluate('document.activeElement === document.body'), true);
}

test('a Tab from a non-button activeElement traps inside the empty state', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    await openEmptyPage(tool);
    await blurActive(tool);

    // The first Tab takes the first focusable of the dialog, not the page behind it.
    await tool.page.key('Tab');
    assert.equal(await tool.page.evaluate('document.activeElement.id'), 'emptyNew');

    // The second takes the second; the key never lands on a toolbar button.
    await tool.page.key('Tab');
    assert.equal(await tool.page.evaluate('document.activeElement.id'), 'emptyOpen');
});

test('a Shift+Tab from the first focusable wraps to the last', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    await openEmptyPage(tool);

    // The 打开 button holds the focus (index 1); a Shift+Tab steps back to the first
    // focusable, 新建空白应用, and the next wraps to the last, 打开.
    await tool.page.key('Tab', { modifiers: ['shift'] });
    assert.equal(await tool.page.evaluate('document.activeElement.id'), 'emptyNew');

    await tool.page.key('Tab', { modifiers: ['shift'] });
    assert.equal(await tool.page.evaluate('document.activeElement.id'), 'emptyOpen');
});

test('the import report is a modal: Tab stays inside and its Esc reaches nothing else', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const mockPath = path.join(tool.folder, 'InvMock.html');
    await fs.writeFile(mockPath, INV_MOCK, 'utf8');

    process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH = mockPath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH; });

    await clickElement(tool, '#btnImport');
    await tool.page.waitFor("document.querySelector('#dlgImport') !== null");
    await tool.page.waitFor("window.designer.state().name === 'InvMock.m'");

    // The report's one button holds the focus, and a Tab - from inside or from a blurred
    // element - stays on it.
    assert.equal(await tool.page.evaluate('document.activeElement.id'), 'dlgImportOk');
    await blurActive(tool);
    await tool.page.key('Tab');
    assert.equal(await tool.page.evaluate('document.activeElement.id'), 'dlgImportOk');

    // A listener above the document stands for the page behind: the report's Esc is stopped,
    // and the report alone closes.
    await tool.page.evaluate(`(() => {
        window.__pageSawEscape = false;
        window.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') window.__pageSawEscape = true;
        });
        return true;
    })()`);
    await tool.page.key('Escape');
    await tool.page.waitFor("document.querySelector('#dlgImport') === null");
    assert.equal(await tool.page.evaluate('window.__pageSawEscape'), false);
});

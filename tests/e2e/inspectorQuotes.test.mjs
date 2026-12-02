// Bug fix 2026-11-30 (cursor's defect 2): the inspector's stripQuotes took every leading
// and trailing quote, so the MATLAB literal '''' (one quote character) showed as the
// empty string and '''hello' (a quote then hello) showed as hello - and a no-op Enter
// committed the damaged value. The unwrap now takes exactly one pair of wrapping quotes
// and the doubled quotes inside become one, so both literals round-trip back to
// themselves through quoteMatlab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement, waitForSaveDialog } from '../helpers/page.mjs';

// L1's Text is one quote character; L2's is a quote then hello; L3's carries a leading and
// a trailing space (P3, the review-fixes slice).
const APP = [
    'classdef quote_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        L1',
    '        L2',
    '        L3',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.L1 = uilabel(app.UIFigure);',
    '            app.L1.Position = [100 200 200 100];',
    "            app.L1.Text = '''';",
    '            app.L2 = uilabel(app.UIFigure);',
    '            app.L2.Position = [100 60 200 100];',
    "            app.L2.Text = '''hello';",
    '            app.L3 = uilabel(app.UIFigure);',
    '            app.L3.Position = [100 320 200 60];',
    "            app.L3.Text = ' hello ';",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

async function textInput(tool) {
    return tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        return input ? input.value : null;
    })()`);
}

test('a one-quote literal shows as one quote, and a no-op Enter keeps the file clean', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('quote_app.m', APP) });
    t.after(() => tool.close());

    await clickElement(tool, '[data-name="L1"]');
    assert.equal(await textInput(tool), "'");

    // the unchanged input commits back to the same literal: nothing becomes dirty, and a
    // save would carry the byte the file already holds
    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    assert.equal((await stateOf(tool)).dirty, false);
});

test('a leading-quote literal keeps its leading quote in the field', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('quote_app.m', APP) });
    t.after(() => tool.close());

    await clickElement(tool, '[data-name="L2"]');
    assert.equal(await textInput(tool), "'hello");
});

// P3 (the review-fixes slice): a typed literal keeps its spaces. The opened value is
// ' hello '; the leg types ' hi ' - the same shape, a different value - so the edit
// genuinely applies: a re-type of the opened value is a no-op the session folds away
// (leavesPropertyAsOpened is trim-compared), nothing would stay pending, and a save
// would answer 没有要保存的修改 with no dialog. The Enter commit wraps the field text
// as typed (no trim before the quotes), the save writes the spaces to the file, and a
// reopen shows them again. At base the trim saves 'hi' and this leg is red. First
// execution is the coordinator's gate.
test('a typed literal keeps its spaces through an Enter, a save, and a reopen', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('quote_app.m', APP) });
    t.after(() => tool.close());

    await clickElement(tool, '[data-name="L3"]');
    assert.equal(await textInput(tool), ' hello ');

    // ' hi ' typed in and committed with Enter, the place.test.mjs way
    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        input.focus();
        input.value = ' hi ';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        return true;
    })()`);
    assert.equal(await textInput(tool), ' hi ');
    assert.equal((await stateOf(tool)).dirty, true);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    // The tool again, on the file as saved: the copy startTool makes of it is the save's bytes.
    const reopen = await startTool({ filePath: tool.filePath });
    t.after(() => reopen.close());
    await clickElement(reopen, '[data-name="L3"]');
    assert.equal(await textInput(reopen), ' hi ');
});

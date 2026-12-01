// Bug fix 2026-11-30 (cursor's defect 2): the inspector's stripQuotes took every leading
// and trailing quote, so the MATLAB literal '''' (one quote character) showed as the
// empty string and '''hello' (a quote then hello) showed as hello - and a no-op Enter
// committed the damaged value. The unwrap now takes exactly one pair of wrapping quotes
// and the doubled quotes inside become one, so both literals round-trip back to
// themselves through quoteMatlab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

// L1's Text is one quote character; L2's is a quote then hello.
const APP = [
    'classdef quote_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        L1',
    '        L2',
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

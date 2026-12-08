// Gemini Round 4: browser-only movement and inspector regressions. The crafted app is written
// to a temp folder by the harness; no repository fixture is changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import {
    stateOf, rectOf, clickElement, waitForSaveDialog, saveDialogChanges,
} from '../helpers/page.mjs';

const APP = [
    'classdef round4_web_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '        Btn',
    '        FactoryBtn',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [40 40 300 200];',
    '            app.Btn = uilabel(app.Panel);',
    '            app.Btn.Position = [20 20 80 22];',
    '            app.Btn.FontSize = 12;',
    '            app.Btn.HorizontalAlignment = "left";',
    '            app.Btn.Tooltip = computeTooltipWithAnExtremelyLongFunctionNameThatCannotFitTheInspectorValueColumn(app);',
    '            g = uigridlayout(app.UIFigure, [1 1]);',
    '            app.FactoryBtn = app.makeButton(g);',
    '            app.FactoryBtn.ButtonPushedFcn = createCallbackFcn(app, @FactoryButtonPushedWithAnExtremelyLongCallbackNameThatMustWrapInsideTheInspector, true);',
    '        end',
    '        function b = makeButton(p)',
    "            b = uibutton(p, 'Layout.Row', 1, 'Layout.Column', 1, 'Tooltip', 'This factory-provided tooltip is deliberately long enough to wrap inside the inspector value column without overlapping its neighbors');",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

async function toolOf(t) {
    const tool = await startTool({ filePath: await writeTempFile('round4_web_app.m', APP) });
    t.after(() => tool.close());
    return tool;
}

test('nudging a selected parent and child moves the child only through its parent', async (t) => {
    const tool = await toolOf(t);
    await clickElement(tool, '[data-tree="Panel"]');
    await clickElement(tool, '[data-tree="Btn"]', ['ctrl']);
    const before = await stateOf(tool);
    assert.deepEqual(before.selection, ['Panel', 'Btn']);
    const panelBefore = rectOf(before, 'Panel');
    const buttonBefore = rectOf(before, 'Btn');

    await tool.page.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowRight', bubbles: true
    }))`);
    await tool.page.waitFor(`window.designer.state().controls.find((row) => row.name === 'Panel').rect[0] !== ${panelBefore[0]}`);
    const after = await stateOf(tool);
    const panelAfter = rectOf(after, 'Panel');
    const buttonAfter = rectOf(after, 'Btn');
    assert.equal(panelAfter[0] - panelBefore[0], 1);
    assert.equal(buttonAfter[0] - buttonBefore[0], 1,
        'the child inherits one pixel, never a second edit of its own');
    assert.equal(panelAfter[1], panelBefore[1]);
    assert.equal(buttonAfter[1], buttonBefore[1]);
});

test('factory-derived Layout Row and Column are visible read-only values', async (t) => {
    const tool = await toolOf(t);
    await clickElement(tool, '[data-tree="FactoryBtn"]');
    const values = await tool.page.evaluate(`(() => ['Row', 'Column'].map((prop) => {
        const row = document.querySelector('#inspector .arow.attr[data-insp-prop="' + prop + '"]');
        const value = row?.querySelector('.pv .ro');
        return { prop, text: value?.textContent ?? '', reason: row?.querySelector('.inote')?.textContent ?? '' };
    }))()`);
    assert.deepEqual(values.map((row) => row.text), ['1', '1'], JSON.stringify(values));
    assert.ok(values.every((row) => row.reason.includes('工厂方法派生')));
});

test('an enum edit preserves the file double-quote delimiter', async (t) => {
    const tool = await toolOf(t);
    await clickElement(tool, '[data-tree="Btn"]');
    await clickElement(tool, '#inspector [data-insp-editor="HorizontalAlignment"]');
    await tool.page.waitFor("document.querySelector('#inspector .dd-list') !== null");
    await clickElement(tool, '#inspector .dd-list .dd-item:nth-child(2)');
    assert.equal((await stateOf(tool)).dirty, true);
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    assert.equal(changes.length, 1, JSON.stringify(changes));
    assert.ok(changes[0].new.includes('HorizontalAlignment = "center";'), changes[0].new);
});

test('an inspector refusal note wraps in the value column, not over the input', async (t) => {
    const tool = await toolOf(t);
    await clickElement(tool, '[data-tree="Btn"]');
    const note = await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'FontSize');
        input.value = 'abc';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        const row = input.closest('.arow.attr');
        const err = row.querySelector('.inote.err');
        if (!err) return null;
        const box = row.getBoundingClientRect();
        return {
            parent: err.parentElement.className,
            basis: err.style.flexBasis,
            bottomOverflow: err.getBoundingClientRect().bottom - box.bottom,
            rightOverflow: err.getBoundingClientRect().right - box.right,
        };
    })()`);
    assert.ok(note !== null);
    assert.equal(note.parent, 'pv');
    assert.equal(note.basis, '100%');
    assert.ok(note.bottomOverflow <= 1, JSON.stringify(note));
    assert.ok(note.rightOverflow <= 1, JSON.stringify(note));
});

test('a long read-only inspector value wraps inside its row', async (t) => {
    const tool = await toolOf(t);
    await clickElement(tool, '[data-tree="FactoryBtn"]');
    const geometry = await tool.page.evaluate(`(() => {
        const row = document.querySelector('#inspector .arow.attr[data-insp-prop="ButtonPushedFcn"]');
        const value = row.querySelector('.pv .ro');
        const box = row.getBoundingClientRect();
        const rect = value.getBoundingClientRect();
        return {
            whiteSpace: getComputedStyle(value).whiteSpace,
            text: value.textContent,
            bottomOverflow: rect.bottom - box.bottom,
            rightOverflow: rect.right - box.right,
        };
    })()`);
    assert.match(geometry.text, /FactoryButtonPushedWithAnExtremelyLongCallbackName/);
    assert.equal(geometry.whiteSpace, 'normal');
    assert.ok(geometry.bottomOverflow <= 1, JSON.stringify(geometry));
    assert.ok(geometry.rightOverflow <= 1, JSON.stringify(geometry));
});

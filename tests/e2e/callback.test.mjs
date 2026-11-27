// Add callback from the inspector (Task 26): binding line, empty method, refusals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement, waitForSaveDialog, saveDialogChanges } from '../helpers/page.mjs';

test('添加回调 writes the binding and the empty method', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    await tool.page.evaluate(`(() => {
        document.querySelector('[data-tree="Tab1"]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.querySelector('[data-tree="NotesArea"]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    const before = await readFile(tool.filePath, 'utf8');
    const clicked = await tool.page.evaluate(`(() => {
        const btn = [...document.querySelectorAll('#inspector button')]
            .find((el) => el.textContent === '添加回调');
        if (!btn) return false;
        btn.click();
        return true;
    })()`);
    assert.equal(clicked, true);
    assert.equal((await stateOf(tool)).dirty, true);
    assert.equal(await readFile(tool.filePath, 'utf8'), before, 'the file on disk is unchanged before save');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    const joined = changes.map((entry) => entry.new).join('\n');
    assert.ok(joined.includes('NotesArea.ValueChangedFcn = createCallbackFcn'),
        'the save lists the binding line');
    assert.ok(joined.includes('function NotesAreaValueChanged(app, event)'),
        'the save lists the empty method');
    assert.ok(changes.some((entry) => String(entry.new).trim() === ''),
        'the method body line is empty');
    assert.ok(changes.every((entry) => entry.kind === 'added' && entry.old === ''),
        `every addCallback line is an added row with no old text: ${JSON.stringify(changes)}`);
});

test('a second 添加回调 lands after the first, both marked added', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    await tool.page.evaluate(`(() => {
        document.querySelector('[data-tree="NotesArea"]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    // the first callback: ValueChangedFcn
    await tool.page.evaluate(`(() => {
        [...document.querySelectorAll('#inspector button')]
            .find((el) => el.title === 'NotesAreaValueChanged').click();
    })()`);
    assert.equal((await stateOf(tool)).dirty, true);
    // the second callback: ValueChangingFcn, the same control's other unbound callback
    await tool.page.waitFor(`[...document.querySelectorAll('#inspector button')]
        .some((el) => el.title === 'NotesAreaValueChanging')`);
    await tool.page.evaluate(`(() => {
        [...document.querySelectorAll('#inspector button')]
            .find((el) => el.title === 'NotesAreaValueChanging').click();
    })()`);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    assert.ok(changes.every((entry) => entry.kind === 'added' && entry.old === ''),
        `every line is an added row with no old text: ${JSON.stringify(changes)}`);
    const news = changes.map((entry) => entry.new);
    const first = news.indexOf('        function NotesAreaValueChanged(app, event)');
    const second = news.indexOf('        function NotesAreaValueChanging(app, event)');
    assert.notEqual(first, -1, 'the save lists the first empty method');
    assert.notEqual(second, -1, 'the save lists the second empty method');
    assert.ok(first < second, `the first method stands above the second: ${news.join(' | ')}`);
    const b1 = news.findIndex((line) => line.includes('NotesArea.ValueChangedFcn = createCallbackFcn'));
    const b2 = news.findIndex((line) => line.includes('NotesArea.ValueChangingFcn = createCallbackFcn'));
    assert.ok(b1 !== -1, 'the save lists the first binding line');
    assert.ok(b2 !== -1, 'the save lists the second binding line');
    assert.ok(b1 < b2, 'the bindings stand in the order of the clicks');
});

test('a name that exists is refused', async (t) => {
    const text = [
        'classdef exists_e2e_app < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.SelectedTextArea = uitextarea(app.UIFigure);',
        "            app.SelectedTextArea.Value = {'a'};",
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function SelectedTextAreaValueChanged(app, event)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const tool = await startTool({
        filePath: await writeTempFile('exists_e2e_app.m', text),
    });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath, 'utf8');
    await tool.page.evaluate(`(() => {
        document.querySelector('[data-tree="SelectedTextArea"]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    const result = await tool.page.evaluate(`(() => {
        const btn = document.querySelector('#inspector button');
        if (!btn) return { pressed: false, msg: 'no button' };
        btn.click();
        const note = document.querySelector('#inspector .inote.err');
        return { pressed: true, msg: note ? note.textContent : btn.title };
    })()`);
    assert.equal((await stateOf(tool)).dirty, false);
    assert.equal(await readFile(tool.filePath, 'utf8'), before);
    assert.ok(result.msg.includes('SelectedTextAreaValueChanged2'),
        `the field shows the suggestion: ${result.msg}`);
});
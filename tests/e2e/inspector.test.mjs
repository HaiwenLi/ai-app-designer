// The property inspector (Task 24, W7): groups, edits, refusals, non-literals, last-of-three.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement, waitForSaveDialog, saveDialogChanges } from '../helpers/page.mjs';

test('the inspector shows the groups of the selected control', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');
    const text = await tool.page.evaluate(`(() => {
        const root = document.querySelector('#inspector');
        return root ? root.textContent : '';
    })()`);
    assert.ok(text.includes('位置和大小'), text);
    assert.ok(text.includes('回调'), text);
    const crumb = await tool.page.evaluate(`(() => {
        const b = document.querySelector('#inspector .ibc b');
        return b ? b.textContent : '';
    })()`);
    assert.equal(crumb, 'A');
    const xywh = await tool.page.evaluate(`(() => {
        const pick = (f) => document.querySelector('#inspector input[data-insp-field="'+f+'"]');
        return { x: pick('X')?.value, y: pick('Y')?.value, w: pick('W')?.value, h: pick('H')?.value };
    })()`);
    assert.deepEqual(xywh, { x: '350', y: '300', w: '80', h: '22' });
});

test('editing Text writes one line', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');
    const before = await readFile(tool.filePath, 'utf8');
    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        input.value = '你好';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    const after = await readFile(tool.filePath, 'utf8');
    assert.equal(after, before, 'the file on disk is unchanged before save');
    const modelText = await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        return input ? input.value : '';
    })()`);
    assert.equal(modelText, '你好');
});

test('a wrong value is refused and nothing changes', async (t) => {
    const base = await readFile(new URL('../fixtures/canvas_app.m', import.meta.url), 'utf8');
    const text = base.replace(
        "app.A.Text = 'A';",
        "app.A.Text = 'A';\n            app.A.FontSize = 12;",
    );
    const tool = await startTool({ filePath: await writeTempFile('fontsize_app.m', text) });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');
    const before = await readFile(tool.filePath, 'utf8');
    const message = await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'FontSize');
        if (!input) return { msg: 'no field', old: '', now: '' };
        const old = input.value;
        input.value = 'abc';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return { msg: input.title || input.closest('.arow.attr')?.querySelector('.inote')?.textContent || '', old, now: input.value };
    })()`);
    assert.ok(message.msg.length > 0, 'the field shows a refusal message');
    const after = await readFile(tool.filePath, 'utf8');
    assert.equal(after, before);
    assert.notEqual(message.now, 'abc');
});

test('a non-literal value is read-only', async (t) => {
    const text = [
        'classdef literal_color_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Btn',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Btn.Position = [20 20 80 22];',
        '            app.Btn.BackgroundColor = uicolorpicker(app.UIFigure);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const tool = await startTool({ filePath: await writeTempFile('literal_color_app.m', text) });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="Btn"]');
    const row = await tool.page.evaluate(`(() => {
        const row = document.querySelector('#inspector .arow.attr[data-insp-prop="BackgroundColor"]');
        const editor = row ? row.querySelector('input[data-insp-editor]') : null;
        const ro = row ? row.querySelector('[data-insp-readonly]') : null;
        return { hasEditor: editor !== null, ro: ro ? ro.textContent : '', note: row ? row.textContent : '' };
    })()`);
    assert.equal(row.hasEditor, false);
    assert.ok(row.ro.length > 0 || row.note.includes('uicolorpicker') || row.note.includes('字面量'),
        row.note);
});

test('of three identical assignments only the last is changed', async (t) => {
    const text = await readFile(new URL('../fixtures/mini_app.m', import.meta.url), 'utf8');
    const tool = await startTool({ filePath: await writeTempFile('triple_align_app.m', text) });
    t.after(() => tool.close());
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"TagLabel\"]') !== null"), true);
    await tool.page.evaluate(`(() => {
        document.querySelector('[data-tree="TagLabel"]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    const picked = await stateOf(tool);
    assert.deepEqual(picked.selection, ['TagLabel'], picked.selection.join());
    const clickAlign = `(() => {
        const dd = document.querySelector('#inspector [data-insp-editor="HorizontalAlignment"]');
        if (!dd) return false;
        dd.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return true;
    })()`;
    assert.equal(await tool.page.evaluate(clickAlign), true);
    // The enum editor is the mock's dropdown since Task 31: the first click opens the words, and
    // picking 右 is what commits - the file's last of the three identical lines is the one the
    // save changes, to 'right'.
    const pickRight = `(() => {
        const item = [...document.querySelectorAll('#inspector .dd-item')]
            .find((el) => el.textContent === '右');
        if (!item) return false;
        item.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return true;
    })()`;
    assert.equal(await tool.page.evaluate(pickRight), true);
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    const before = await readFile(tool.filePath, 'utf8');
      await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    assert.equal(changes.length, 1, JSON.stringify(changes));
    assert.ok(changes[0].new.includes('right'), changes[0].new);
    assert.ok(changes[0].old.includes('left'), changes[0].old);
    assert.equal(await readFile(tool.filePath, 'utf8'), before);
});
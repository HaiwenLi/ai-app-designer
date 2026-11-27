// The diagnostics line and list (Task 27): count, a click opens every note with its line number,
// and the tree header names how many controls the file has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

test('the line shows the count', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    const caption = await tool.page.text('#diag b');
    assert.equal(caption, `▸ 诊断 (${state.diagnostics.length})`);
    assert.ok(state.diagnostics.length > 0, state.diagnostics.join(' / '));
});

test('a click opens the list with line numbers', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    const lineTexts = await tool.page.evaluate(`[...document.querySelectorAll('#diag > span')]
        .map((el) => el.textContent)`);
    assert.ok(lineTexts.length > 0, 'the line shows the first messages');
    assert.deepEqual(lineTexts, state.diagnostics.slice(0, lineTexts.length));

    await clickElement(tool, '#diag b');
    assert.equal(await tool.page.evaluate("document.getElementById('diagList').hidden === false"), true);
    const rows = await tool.page.evaluate(`[...document.querySelectorAll('#diagList .diag-row')].map((row) => ({
        line: row.querySelector('.lm')?.textContent ?? '',
        text: row.querySelector('.dm')?.textContent ?? '',
    }))`);
    assert.equal(rows.length, state.diagnostics.length);
    for (const row of rows) {
        assert.ok(/^\d+$/.test(row.line), `expected a line number, got ${JSON.stringify(row)}`);
    }
    const repeated = rows.find((row) => row.text.startsWith('属性被重复赋值'));
    assert.ok(repeated, 'expected a repeated-assignment file note');
    assert.equal(repeated.line, '61', 'file note line comes from fileNotesOf, not embedded text');
    assert.deepEqual(rows.slice(0, lineTexts.length).map((row) => row.text), lineTexts);

    await clickElement(tool, '#diag b');
    assert.equal(await tool.page.evaluate("document.getElementById('diagList').hidden === true"), true);
});

test('Escape closes the list', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '#diag b');
    assert.equal(await tool.page.evaluate("document.getElementById('diagList').hidden === false"), true);
    await tool.page.key('Escape');
    assert.equal(await tool.page.evaluate("document.getElementById('diagList').hidden === true"), true);
});

test('the tree header shows the control count', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    const n = state.controls.length;
    assert.equal(await tool.page.text('#cmpCount'), `${n} 个`);
});
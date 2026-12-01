// The diagnostics line and list (Task 27): count, a click opens every note with its line number,
// and the tree header names how many controls the file has. Task 7 caps the page at five shown
// texts with a 还有 N 条 row for the rest, while the caption keeps the raw count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { presentDiagnostics, lineOfMessage } from '../../src/web/diagnostics.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The lineOf the page itself uses: lineOfMessage against the parse model of the same bytes
// the page opened, with no pending edit to replay.
async function lineOfOfFixture(name) {
    const src = readAppSource(await fixtureBytes(name), name);
    const model = parseComponents(src);
    return (message) => lineOfMessage(message, model);
}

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
    const pres = presentDiagnostics(state.diagnostics, await lineOfOfFixture('mini_app.m'));

    const lineTexts = await tool.page.evaluate(`[...document.querySelectorAll('#diag > span')]
        .map((el) => el.textContent)`);
    assert.ok(lineTexts.length > 0, 'the line shows the first messages');
    assert.ok(lineTexts.length <= 5, `the line caps at five shown, got ${lineTexts.length}`);
    assert.deepEqual(lineTexts, pres.shown.map((entry) => entry.text));

    await clickElement(tool, '#diag b');
    assert.equal(await tool.page.evaluate("document.getElementById('diagList').hidden === false"), true);
    const rows = await tool.page.evaluate(`[...document.querySelectorAll('#diagList .diag-row')].map((row) => ({
        line: row.querySelector('.lm')?.textContent ?? '',
        text: row.querySelector('.dm')?.textContent ?? '',
    }))`);
    const shownRows = pres.shown.map((entry) => ({ line: String(entry.line), text: entry.text }));
    if (pres.rest > 0) {
        assert.equal(rows.length, pres.shown.length + 1);
        const footer = rows[rows.length - 1];
        assert.equal(footer.text, `还有 ${pres.rest} 条`);
        assert.equal(footer.line, '');
        assert.deepEqual(rows.slice(0, pres.shown.length), shownRows);
    } else {
        assert.deepEqual(rows, shownRows);
    }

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
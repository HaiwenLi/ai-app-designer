// The diagnostics line and list (Task 27): count, a click opens every note with its line number,
// and the tree header names how many controls the file has. Task 7 caps the page at five shown
// texts with a 还有 N 条 row for the rest, while the caption keeps the raw count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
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

// The open path resets what the previous file's open left (G17b): a file whose open produces
// diagnostics, then a clean one - the second file's diagnostics area is empty, not the first
// file's notes sitting over it. The clean file reaches the page's one open path
// (openFileAnswer) the way a boot open does: a second launch record navigated in the same
// tab, the reopen technique of open.test.mjs - a fresh query marker goes into the QUERY, not
// the hash (a hash-only change is a same-document navigation that never reopens the page),
// the fragment carries the token and the file id, and the handshake stores and strips it.
test('a clean file opened after a file with diagnostics leaves the diagnostics area empty', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());

    // The first file's open produces diagnostics - the count test above proves mini_app.m does.
    const first = await stateOf(tool);
    assert.ok(first.diagnostics.length > 0, first.diagnostics.join(' / '));

    // The clean file registers on the same server, the way startTool registers its fixture.
    const target = path.join(tool.folder, 'canvas_app.m');
    await fs.writeFile(target, await fixtureBytes('canvas_app.m'));
    const answer = await fetch(`${tool.origin}/api/open`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': tool.token },
        body: JSON.stringify({ path: target }),
    });
    assert.equal(answer.status, 200);
    const opened = await answer.json();
    assert.equal(typeof opened.id, 'string');

    // The same tab navigates to the second launch record: the marker in the query, the pair
    // in the fragment.
    const url = `${tool.origin}/?clean=1#token=${tool.token}&file=${opened.id}`;
    await tool.page.evaluate('window.__bootMark = 1');
    await tool.page.evaluate(`location.href = ${JSON.stringify(url)}`);
    await tool.page.waitFor("typeof window.designer !== 'undefined' && window.__bootMark === undefined");
    await tool.page.evaluate('window.designer.ready');

    // The clean file stands open, and the diagnostics area is empty.
    const second = await stateOf(tool);
    assert.equal(second.name, 'canvas_app.m');
    assert.deepEqual(second.diagnostics, []);
    assert.equal(await tool.page.evaluate("document.getElementById('diag').children.length"), 0);
});
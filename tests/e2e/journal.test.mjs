// The journal across a page reopen (Task 29): the offer of 恢复未保存的修改 / 丢弃 on open,
// the replay through the path of an edit, the clear of a save and of 丢弃, and the fingerprint
// rule that ignores a journal of other bytes. The page is reopened with a navigate to a fresh
// URL, answering the browser's own prompt when pending edits hold it (design 9.10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, clickElement, clickPoint, dragRect, waitForSaveDialog } from '../helpers/page.mjs';
import { sha256Hex } from '../helpers/env.mjs';
import { journalKey } from '../../src/web/journal.mjs';

const A_RECT = [350, 300, 80, 22];
const A_MOVED = [360, 310, 80, 22];
const B_LINE = '            app.B.Text = \'B\';';
const B_LINE_ALT = '            app.B.Text = \'beta\';';

async function dragA(tool) {
    const root = await tool.page.box('#appRoot');
    await dragRect(tool, root, A_RECT, 10, 10);
}

// The key the page keeps the journal under: the absolute path of the open file and the
// fingerprint of the bytes the caller read - the fingerprint in the lower-case hex the
// server's own fingerprint carries.
async function keyOf(tool, bytes) {
    return journalKey(tool.filePath, sha256Hex(bytes).toLowerCase());
}

function readStorage(tool, key) {
    return tool.page.evaluate(`localStorage.getItem(${JSON.stringify(key)})`);
}

// The URL a reopen navigates to. Every call puts a fresh marker in the QUERY, not the hash: a
// hash-only change is a same-document navigation that never reopens the page, and an identical
// URL answers at once without navigating at all. A different query forces a real navigation.
// The page reads token and file from the hash.
let reopenCount = 0;

function reopenUrl(tool) {
    reopenCount += 1;
    return `${tool.origin}/?journal=${reopenCount}#token=${tool.token}&file=${tool.id}`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A reopen of the page. The navigation is driven through the page: the navigate helper waits
// for location.href to equal its argument, which the page's one-time handshake makes false for
// a fragment URL. With pending edits the browser's own prompt holds THAT navigation until it
// is answered (design 9.10) - the owner accepts leaving. Without pending the navigation goes
// through at once and the answer loop ends on its own. The boot mark tells the new document
// from the old one, which has window.designer already; it is asked for only while no prompt
// stands, since the page does not answer while its own prompt does.
async function reopen(tool) {
    const url = reopenUrl(tool);
    await tool.page.evaluate('window.__bootMark = 1');
    tool.page.evaluate(`location.href = ${JSON.stringify(url)}`).catch(() => {});
    for (let attempt = 0; attempt < 20; attempt += 1) {
        if (!(await tool.page.dialog(true))) {
            try {
                await tool.page.waitFor("typeof window.designer !== 'undefined' && window.__bootMark === undefined", 100);
                return;
            } catch {
                // the new document is not up yet; a prompt may stand in the next round
            }
        }
        await sleep(100);                              // accepted the prompt: the navigation goes on
    }
    await tool.page.waitFor("typeof window.designer !== 'undefined' && window.__bootMark === undefined");
}

test('the journal is offered on open', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    assert.equal((await stateOf(tool)).dirty, true);

    // After the edit the pending records stand in the storage under the key of the path and
    // the fingerprint of the file as opened.
    const key = await keyOf(tool, await readFile(tool.filePath));
    assert.notEqual(await readStorage(tool, key), null);

    // The page is reopened on the same bytes: the offer appears.
    await reopen(tool);
    await tool.page.waitFor("document.querySelector('#dlgJournal') !== null");
    assert.ok(await tool.page.evaluate(
        "document.querySelector('#dlgJournal').textContent.includes('恢复未保存的修改')"));
    assert.equal((await stateOf(tool)).dirty, false);      // nothing applied before the choice
});

test('恢复 replays the edits', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    await reopen(tool);
    await tool.page.waitFor("document.querySelector('#dlgJournal') !== null");

    await clickElement(tool, '#dlgJournalReplay');
    await tool.page.waitFor('window.designer.state().dirty === true');

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), A_MOVED);
    assert.equal(state.dirty, true);
});

test('丢弃 clears the journal', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    await reopen(tool);
    await tool.page.waitFor("document.querySelector('#dlgJournal') !== null");

    await clickElement(tool, '#dlgJournalDiscard');
    await tool.page.waitFor("document.querySelector('#dlgJournal') === null");

    // The second open offers nothing: the journal is gone, the file stands as opened.
    await reopen(tool);
    await tool.page.evaluate('window.designer.ready');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgJournal') === null"), true);
    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);

    // And the storage holds nothing under the key any more.
    const key = await keyOf(tool, await readFile(tool.filePath));
    assert.equal(await readStorage(tool, key), null);
});

test('a successful save removes the journal', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    const key = await keyOf(tool, await readFile(tool.filePath));
    assert.notEqual(await readStorage(tool, key), null);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    assert.equal(await readStorage(tool, key), null);
});

test('a fingerprint mismatch is ignored', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    const bytes = await readFile(tool.filePath);
    const key = await keyOf(tool, bytes);
    assert.notEqual(await readStorage(tool, key), null);

    // The file on disk changes under the page's pending edit; the page is reopened at once, so
    // the reopen reads the changed bytes and never sees the page's own reload question.
    const text = await readFile(tool.filePath, 'utf8');
    assert.ok(text.includes(B_LINE), `missing line: ${B_LINE}`);
    await writeFile(tool.filePath, text.replace(B_LINE, B_LINE_ALT), 'utf8');
    await reopen(tool);

    // The journal stands under the fingerprint of the old bytes; the open of the changed file
    // offers nothing and applies nothing.
    await tool.page.evaluate('window.designer.ready');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgJournal') === null"), true);
    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);
    assert.equal(state.dirty, false);

    // The journal of the old bytes is left as it stands.
    assert.notEqual(await readStorage(tool, key), null);
});

test('Esc keeps the journal for the next open', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await dragA(tool);
    const key = await keyOf(tool, await readFile(tool.filePath));
    await reopen(tool);
    await tool.page.waitFor("document.querySelector('#dlgJournal') !== null");

    // Esc answers keep: nothing is applied, and the journal stays.
    await tool.page.key('Escape');
    await tool.page.waitFor("document.querySelector('#dlgJournal') === null");
    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);
    assert.notEqual(await readStorage(tool, key), null);

    // An announce that changes no model - a selection of a control - leaves the kept journal
    // standing; it must not be cleared by the empty pending set.
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, [390, 311]);      // the centre of A: a selection, no edit
    assert.deepEqual((await stateOf(tool)).selection, ['A']);
    assert.notEqual(await readStorage(tool, key), null);

    // A refresh with nothing pending reads the same bytes again: the model does not change and
    // the keep stands. The refresh is done when the status line says it reloaded.
    await tool.page.key('F5');
    await tool.page.waitFor("window.designer.state().status === '已重新加载'");
    assert.notEqual(await readStorage(tool, key), null);
    await clickPoint(tool, root, [390, 311]);      // a selection after the refresh, same rule
    assert.deepEqual((await stateOf(tool)).selection, ['A']);
    assert.notEqual(await readStorage(tool, key), null);

    // The next open offers the kept journal again.
    await reopen(tool);
    await tool.page.waitFor("document.querySelector('#dlgJournal') !== null");
});

// Gemini Round 5: real-Edge lifecycle, coordinate and event-order regressions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, clickPoint, pointerEvent, dragRect, waitForSaveDialog } from '../helpers/page.mjs';
import { journalKey } from '../../src/web/journal.mjs';
import { sha256Hex } from '../helpers/env.mjs';

const A_RECT = [350, 300, 80, 22];
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
async function openOnServer(tool, filePath) {
  const answer = await fetch(`${tool.origin}/api/open`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-designer-token': tool.token },
    body: JSON.stringify({ path: filePath }),
  });
  const body = await answer.json();
  assert.equal(answer.status, 200, JSON.stringify(body));
  return body;
}
function keydown(field, key) {
  field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

test('W6: opening B while A saves cannot clear B journal or re-read B as A', async (t) => {
  const tool = await startTool({ fixture: 'canvas_app.m' });
  t.after(() => tool.close());
  const bPath = path.join(tool.folder, 'mini_app.m');
  await fs.copyFile(path.join(repo, 'tests', 'fixtures', 'mini_app.m'), bPath);
  const bAnswer = await openOnServer(tool, bPath);
  const bBytes = await fs.readFile(bPath);
  const bKey = journalKey(bPath, sha256Hex(bBytes).toLowerCase());
  await tool.page.evaluate(`localStorage.setItem(${JSON.stringify(bKey)}, JSON.stringify([
    { kind: 'setProperty', control: 'NotesArea', prop: 'Text', value: "'recovered'" }
  ]))`);

  const root = await tool.page.box('#appRoot');
  await dragRect(tool, root, A_RECT, 10, 10);
  await tool.page.evaluate(`(() => {
    const file = ${JSON.stringify(bAnswer)};
    const realFetch = window.fetch.bind(window);
    window.__saveCalls = 0;
    window.__saveDone = false;
    let release = null;
    window.__releaseSave = () => { if (release !== null) { const run = release; release = null; run(); } };
    window.fetch = (route, options) => {
      if (route === '/api/dialog') {
        return Promise.resolve({ ok: true, json: async () => ({ path: file.path, file }) });
      }
      if (route === '/api/file/${tool.id}/save') {
        window.__saveCalls += 1;
        return new Promise((resolve) => {
          release = async () => {
            const answer = await realFetch(route, options);
            window.__saveDone = true;
            resolve(answer);
          };
        });
      }
      return realFetch(route, options);
    };
    return true;
  })()`);

  await clickElement(tool, '#btnSave');
  await waitForSaveDialog(tool);
  await clickElement(tool, '#dlgSaveOk');
  await tool.page.waitFor('window.__saveCalls === 1');
  await clickElement(tool, '#btnOpen');
  await tool.page.waitFor("window.designer.state().name === 'mini_app.m'");
  await tool.page.waitFor("document.querySelector('#dlgJournal') !== null");
  await tool.page.key('Escape');             // keep B's journal for the next open
  await tool.page.evaluate('window.__releaseSave()');
  await tool.page.waitFor('window.__saveDone === true');
  await tool.page.evaluate('new Promise((resolve) => setTimeout(resolve, 30))');

  const savedJournal = await tool.page.evaluate(`localStorage.getItem(${JSON.stringify(bKey)})`);
  assert.notEqual(savedJournal, null, 'A save must not clear the journal under B key');
  assert.match(savedJournal, /recovered/);
  assert.equal((await stateOf(tool)).name, 'mini_app.m');
  assert.deepEqual(await fs.readFile(bPath), bBytes, 'B disk bytes never change');
});

test('W7: the place outline follows the pointer after the canvas scrolls', async (t) => {
  const tool = await startTool({ fixture: 'BApp.m', width: 900, height: 500 });
  t.after(() => tool.close());
  const scroll = await tool.page.evaluate(`(() => {
    const canvas = document.querySelector('#canvas');
    canvas.scrollLeft = 120;
    canvas.scrollTop = 90;
    return { left: canvas.scrollLeft, top: canvas.scrollTop,
      width: canvas.scrollWidth, height: canvas.scrollHeight,
      clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight };
  })()`);
  assert.ok(scroll.left > 0 && scroll.top > 0, `canvas must scroll: ${JSON.stringify(scroll)}`);
  const leaf = await tool.page.box('[data-kind="uibutton"]');
  const canvas = await tool.page.box('#canvas');
  const at = { x: canvas.x + canvas.w * 0.65, y: canvas.y + canvas.h * 0.55 };
  await pointerEvent(tool, '[data-kind="uibutton"]', 'pointerdown', leaf.x + leaf.w / 2, leaf.y + leaf.h / 2);
  await pointerEvent(tool, '#canvas', 'pointermove', at.x, at.y);
  const outline = await tool.page.box('.place-outline');
  assert.ok(Math.abs(outline.x + outline.w / 2 - at.x) < 1.5,
    `scrolled outline center: ${JSON.stringify(outline)} vs ${JSON.stringify(at)}`);
  assert.ok(Math.abs(outline.y + outline.h / 2 - at.y) < 1.5,
    `scrolled outline center: ${JSON.stringify(outline)} vs ${JSON.stringify(at)}`);
  await pointerEvent(tool, '#canvas', 'pointercancel', at.x, at.y);
});

test('W8: Enter validation error survives the ensuing blur redraw', async (t) => {
  const tool = await startTool({ fixture: 'canvas_app.m' });
  t.after(() => tool.close());
  const root = await tool.page.box('#appRoot');
  await clickPoint(tool, root, [A_RECT[0] + A_RECT[2] / 2, A_RECT[1] + A_RECT[3] / 2]);
  await tool.page.waitFor('window.designer.state().selection.length === 1');
  await tool.page.evaluate(`(() => {
    const field = document.querySelector('#inspector [data-insp-field="X"]');
    field.focus();
    field.value = 'abc';
    ${keydown.toString()}
    keydown(field, 'Enter');
    return true;
  })()`);
  await tool.page.evaluate('new Promise((resolve) => setTimeout(resolve, 40))');
  const error = await tool.page.evaluate(`(() => {
    const field = document.querySelector('#inspector [data-insp-field="X"]');
    const row = field === null ? null : field.closest('.arow.attr');
    return { fieldError: field !== null && field.classList.contains('err'),
      note: row === null ? '' : row.querySelector('.inote.err')?.textContent ?? '' };
  })()`);
  assert.equal(error.fieldError, true, JSON.stringify(error));
  assert.notEqual(error.note, '', 'the validation note must survive Enter -> blur');
});

test('W9: Escape closes only the top import report, then diagnostics on the next Escape', async (t) => {
  const tool = await startTool({ fixture: 'mini_app.m' });
  t.after(() => tool.close());
  const current = await (await fetch(`${tool.origin}/api/file/${tool.id}`, {
    headers: { 'x-designer-token': tool.token },
  })).json();
  await clickElement(tool, '#diag b');
  await tool.page.waitFor("document.querySelector('#diagList').hidden === false");
  await tool.page.evaluate(`(() => {
    const file = ${JSON.stringify(current)};
    const realFetch = window.fetch.bind(window);
    window.fetch = (route, options) => {
      if (route === '/api/dialog') {
        return Promise.resolve({ ok: true, json: async () => ({ path: 'mock', ticket: 't' }) });
      }
      if (route === '/api/import') {
        return Promise.resolve({ ok: true, json: async () => ({ path: file.path, file,
          report: { states: ['Main'], mapped: {}, skipped: [], unmapped: [] } }) });
      }
      return realFetch(route, options);
    };
    return true;
  })()`);
  await clickElement(tool, '#btnImport');
  await tool.page.waitFor("document.querySelector('#dlgImport') !== null");
  await tool.page.waitFor("document.querySelector('#diagList').hidden === false");

  await tool.page.key('Escape');
  await tool.page.waitFor("document.querySelector('#dlgImport') === null");
  assert.equal(await tool.page.evaluate("document.querySelector('#diagList').hidden"), false,
    'the first Escape must not close diagnostics behind the modal');
  await tool.page.key('Escape');
  await tool.page.waitFor("document.querySelector('#diagList').hidden === true");
});

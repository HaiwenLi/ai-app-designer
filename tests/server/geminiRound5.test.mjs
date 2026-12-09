// Gemini Round 5: server lifecycle, mock scanning and launcher contract regressions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../src/server/server.mjs';
import { browserUrlIsLegal } from '../../src/launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('S1: concurrent close calls share the full close operation', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'round5-close-'));
  const stateFile = path.join(folder, 'state.json');
  const server = await startServer({ port: 0, stateFile });
  const first = server.close();
  const second = server.close();
  assert.equal(second, first, 'close must return one memoized promise');
  await Promise.all([first, second]);
  await assert.rejects(fs.stat(stateFile), { code: 'ENOENT' });
  await fs.rm(folder, { recursive: true, force: true });
});



test('S4: bind failure has the documented StartFailed code', async () => {
  const first = await startServer({ port: 0, stateFile: null });
  try {
    await assert.rejects(startServer({ port: first.port, stateFile: null }), { code: 'StartFailed' });
  } finally {
    await first.close();
  }
});



test('S8: only TCP ports 1..65535 are legal', () => {
  assert.equal(browserUrlIsLegal('http://127.0.0.1:0/'), false);
  assert.equal(browserUrlIsLegal('http://127.0.0.1:65536/'), false);
  assert.equal(browserUrlIsLegal('http://127.0.0.1:1/'), true);
  assert.equal(browserUrlIsLegal('http://127.0.0.1:65535/'), true);
});



test('S2: mock scanner handles script comments, prefixes and quoted greater-than', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'round5-mock-'));
  const mock = path.join(folder, 'StateMock.html');
  const html = `<!doctype html><html><head><style>
    .win{position:relative;width:400px;height:300px}.group{position:absolute;left:10px;top:10px;width:380px;height:280px}
    .tab{position:absolute;inset:0}.button{position:absolute;left:20px;top:20px;width:100px;height:30px}
    </style></head><body>
    <div class="win" data-m-root><div class="group" data-m-type="uitabgroup" data-m-name="Tabs">
      <div class="tab" data-m-type="uitab" data-m-name="Main" data-m-note="1 > 0"><div class="button" data-m-type="uibutton" data-m-name="Run"></div></div>
    </div></div>
    <div x-data-m-type="uitab" data-m-name="PrefixFake"></div>
    <script>const x = '<!--'; const y = '<div data-m-type="uitab" data-m-name="ScriptFake">';</script>
    </body></html>`;
  await fs.writeFile(mock, html);
  const server = await startServer({ port: 0, stateFile: null,
    dialogScript: path.join(root, 'tests/helpers/dialog-stub.ps1') });
  try {
    process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH = mock;
    const dialog = await fetch(`${server.origin}/api/dialog`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
      body: JSON.stringify({ mode: 'import' }) });
    const ticket = (await dialog.json()).ticket;
    const response = await fetch(`${server.origin}/api/import`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
      body: JSON.stringify({ ticket }) });
    const answer = await response.json();
    assert.equal(answer.error, undefined, JSON.stringify(answer));
    assert.deepEqual(answer.report.states, ['Main']);
  } finally {
    delete process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH;
    await server.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
});

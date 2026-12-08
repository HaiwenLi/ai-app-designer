// Gemini Round 4: server/launcher/tool regressions. Real temporary files and loopback HTTP
// exercise the lifecycle; injected IO makes the backup race deterministic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, importTarget } from '../../src/server/server.mjs';
import { measureMock } from '../../src/server/measureMock.mjs';
import { saveAppFile } from '../../src/server/save.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIALOG_STUB = path.join(repo, 'tests', 'helpers', 'dialog-stub.ps1');

async function folderOf(t, prefix = 'gemini-r4-server-') {
    const { folder, cleanup } = await makeTempFolder(prefix);
    t.after(cleanup);
    return folder;
}

async function serverOf(t, options = {}) {
    const server = await startServer({ port: 0, ...options });
    t.after(() => server.close());
    return server;
}

async function post(server, route, body = {}) {
    return fetch(`${server.origin}${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
        body: JSON.stringify(body),
    });
}

async function dialogTicket(t, server, mode, filePath) {
    const key = mode === 'import' ? 'DESIGNER_DIALOG_STUB_IMPORT_PATH' : 'DESIGNER_DIALOG_STUB_PATH';
    process.env[key] = filePath;
    t.after(() => { delete process.env[key]; });
    const response = await post(server, '/api/dialog', { mode });
    assert.equal(response.status, 200);
    const answer = await response.json();
    assert.equal(answer.path, filePath);
    return answer.ticket;
}

const MOCK = [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><style>',
    'html,body{margin:0;width:100%;height:100%;overflow:hidden}',
    '.win{position:relative;width:100vw;height:100vh}',
    '.group{position:absolute;left:10px;top:10px;width:400px;height:250px}',
    '.tab{position:absolute;inset:0}.button{position:absolute;left:20px;top:20px;width:100px;height:30px}',
    '</style></head><body>',
    '<!-- <div data-m-type="uitab" data-m-name="CommentFake"></div> -->',
    '<div class="win" data-m-root>',
    '  <div class="group" data-m-type="uitabgroup" data-m-name="Tabs">',
    '    <div class="tab" data-m-type="uitab" data-m-name="Main" data-m-title="Main">',
    '      <div class="button" data-m-type="uibutton" data-m-name="Run"></div>',
    '    </div>',
    '  </div>',
    '</div>',
    '<script>const fake = \'<div data-m-type="uitab" data-m-name="ScriptFake"></div>\';</script>',
    '<style>.fake{content:\'<div data-m-type="uitab" data-m-name="StyleFake"></div>\'}</style>',
    '</body></html>',
    '',
].join('\n');

test('close unlinks only the state file still owned by its token', async (t) => {
    const folder = await folderOf(t);
    const stateFile = path.join(folder, 'server.json');
    const server = await startServer({ port: 0, token: 'old-token', stateFile });
    const newer = JSON.stringify({ port: 45678, token: 'new-token', pid: 99999 });
    await fs.writeFile(stateFile, newer);
    await server.close();
    assert.equal(await fs.readFile(stateFile, 'utf8'), newer);
});

test('importTarget rejects empty names and either path separator', async (t) => {
    const folder = await folderOf(t);
    const mock = path.join(folder, 'mock.html');
    for (const name of ['', '..\\evil', 'sub\\evil', '../evil', 'sub/evil', null, undefined]) {
        assert.equal(importTarget(mock, name), null, String(name));
    }
    assert.equal(importTarget(mock, 'GoodApp'), path.join(folder, 'GoodApp.m'));
});

test('an unmatched API route cannot fall through to static file routing', async (t) => {
    const server = await serverOf(t);
    const response = await fetch(`${server.origin}/api/app.css`, {
        headers: { 'x-designer-token': server.token },
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { code: 'NotFound' });
    const source = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
    assert.match(source, /if \(isApi\) return notFound\(res\);/);
});

test('routeNew translates only the two source errors and rethrows all others', async () => {
    const source = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
    assert.match(source, /if \(err\?\.code === 'SourceNotUtf8'\)/);
    assert.match(source, /if \(err\?\.code === 'SourceHasSyntaxError'\)/);
    const newRoute = source.slice(source.indexOf('async function routeNew'), source.indexOf('async function routeImport'));
    assert.match(newRoute, /throw err;/);
});

test('mock state discovery ignores comments, script and style bodies', async (t) => {
    const folder = await folderOf(t);
    const mock = path.join(folder, 'StateMock.html');
    await fs.writeFile(mock, MOCK);
    const server = await serverOf(t, { dialogScript: DIALOG_STUB });
    const ticket = await dialogTicket(t, server, 'import', mock);
    const response = await post(server, '/api/import', { ticket });
    const answer = await response.json();
    assert.equal(response.status, 200);
    assert.equal(answer.error, undefined, JSON.stringify(answer));
    assert.equal(answer.path, path.join(folder, 'StateMock.m'));
    assert.deepEqual(answer.report.states, ['Main']);
    const generated = await fs.readFile(answer.path, 'utf8');
    assert.match(generated, /Main/);
    assert.doesNotMatch(generated, /CommentFake|ScriptFake|StyleFake/);
});

test('measureMock rejects a directory before launching a browser', async (t) => {
    const folder = await folderOf(t);
    await assert.rejects(measureMock(folder, ['main']), /the mock path is not a file/);
});

test('measureMock keeps __proto__ as an own state entry, not a prototype mutation', async (t) => {
    const folder = await folderOf(t);
    const mock = path.join(folder, 'ProtoMock.html');
    await fs.writeFile(mock, MOCK);
    const answer = await measureMock(mock, ['__proto__'], { width: 800, height: 600 });
    assert.equal(Object.hasOwn(answer.states, '__proto__'), true);
    assert.equal(Object.getPrototypeOf(answer.states), Object.prototype);
    assert.ok(Array.isArray(answer.states.__proto__));
});

test('a backup EEXIST retries atomically with an exclusive copy and a new name', async (t) => {
    const folder = await folderOf(t);
    const target = path.join(folder, 'app.m');
    const original = Buffer.from('old bytes\n');
    const replacement = Buffer.from('new bytes\n');
    await fs.writeFile(target, original);
    const now = new Date(2026, 11, 8, 12, 0, 0);
    const copies = [];
    const io = {
        ...fs,
        async copyFile(src, destination, flags) {
            copies.push({ destination, flags });
            if (copies.length === 1) {
                // Another writer claims the name after any existence probe but before the copy.
                await fs.copyFile(src, destination);
                throw Object.assign(new Error('the test injected a backup race'), { code: 'EEXIST' });
            }
            return fs.copyFile(src, destination, flags);
        },
    };
    const result = await saveAppFile({ path: target, bytes: original }, replacement, {
        now: () => now, io,
    });
    assert.equal(result.ok, true, result.message);
    assert.equal(copies.length, 2);
    assert.ok(copies.every((call) => call.flags === fs.constants.COPYFILE_EXCL));
    assert.match(result.backupPath, /-2\.ai-app-designer\.bak$/);
    assert.deepEqual(await fs.readFile(result.backupPath), original);
    assert.deepEqual(await fs.readFile(target), replacement);
});

test('fingerprinting happens before any backup can be orphaned', async () => {
    const source = await fs.readFile(path.join(repo, 'src', 'server', 'save.mjs'), 'utf8');
    const hash = source.indexOf('await fingerprint(newBytes)');
    const backup = source.indexOf('await io.copyFile(src.path, candidate');
    assert.notEqual(hash, -1);
    assert.notEqual(backup, -1);
    assert.ok(hash < backup, 'a fingerprint throw must happen before the first backup copy');
});

test('Windows process fallbacks never resolve system binaries through PATH', async () => {
    const launch = await fs.readFile(path.join(repo, 'src', 'launch.mjs'), 'utf8');
    const measure = await fs.readFile(path.join(repo, 'src', 'server', 'measureMock.mjs'), 'utf8');
    assert.match(launch, /process\.env\.COMSPEC/);
    assert.doesNotMatch(launch, /: 'cmd\.exe'/);
    assert.match(launch, /cmd\.exe cannot be located/);
    assert.match(measure, /if \(!systemRoot\) return Promise\.resolve\(\);/);
    assert.doesNotMatch(measure, /: 'taskkill\.exe'/);
});

test('PowerShell error and cleanup guards stay explicit', async () => {
    const dialog = await fs.readFile(path.join(repo, 'src', 'server', 'dialog.ps1'), 'utf8');
    const focus = await fs.readFile(path.join(repo, 'tools', 'with_focus_log.ps1'), 'utf8');
    assert.match(dialog, /\$ErrorActionPreference = 'Stop'/);
    assert.match(focus, /GetUnresolvedProviderPathFromPSPath\(\$Log\)/);
    assert.match(focus, /GetUnresolvedProviderPathFromPSPath\(\$Command\)/);
    assert.match(focus, /Receive-Job \$job -ErrorAction Continue/);
    assert.match(focus, /if \(Test-Path -LiteralPath \$Log\)/);
});

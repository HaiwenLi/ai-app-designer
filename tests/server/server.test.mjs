// The local server (Task 10): the route table of the plan, the token, the launcher's rule for
// /api/open, and the static files. Every test makes its own folder with makeTempFolder and starts
// a server on port 0; both are closed on every way out. The dialog itself is never run: it is a
// window, and a test only proves that it is refused without the token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../src/server/server.mjs';
import { saveAppFile } from '../../src/server/save.mjs';
import { blankAppBytes } from '../../src/core/blankTemplate.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function aclOf(filePath) {
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
    if (!systemRoot) throw new Error('SystemRoot is not set; icacls.exe cannot be located');
    const icacls = path.join(systemRoot, 'System32', 'icacls.exe');
    const out = spawnSync(icacls, [filePath], { windowsHide: true, encoding: 'utf8' });
    if (out.error) throw out.error;
    if (out.status !== 0) {
        throw new Error(`icacls failed with exit code ${out.status}: ${String(out.stderr).trim()}`);
    }
    return out.stdout;
}

// ===========================================================================
// A fresh folder of the test's own, removed after the test.
async function tempFolder(t, prefix = '') {
    const { folder, cleanup } = await makeTempFolder(prefix);
    t.after(cleanup);
    return folder;
}

// ===========================================================================
// A server of the test's own on port 0, closed after the test.
async function serverOn(t, options = {}) {
    const server = await startServer({ port: 0, ...options });
    t.after(() => server.close());
    return server;
}

// ===========================================================================
// A copy of the fixture app in FOLDER, as { path, bytes }.
async function appIn(folder, name = 'mini_app.m') {
    const target = path.join(folder, name);
    const bytes = Buffer.from(await fixtureBytes('mini_app.m'));
    await fs.writeFile(target, bytes);
    return { path: target, bytes };
}

// ===========================================================================
// POST ROUTE with a JSON body and the server's token, unless TOKEN is null or another value.
async function post(server, route, body, { token = server.token, origin } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token !== null) headers['x-designer-token'] = token;
    if (origin !== undefined) headers.origin = origin;
    return fetch(`${server.origin}${route}`, {
        method: 'POST',
        headers,
        body: body === undefined ? '' : JSON.stringify(body),
    });
}

// ===========================================================================
// GET ROUTE with the server's token, unless TOKEN is null.
async function get(server, route, token = server.token) {
    const headers = {};
    if (token !== null) headers['x-designer-token'] = token;
    return fetch(`${server.origin}${route}`, { headers });
}

// The SHA-256 of the bytes in lowercase hex, as the server answers it.
function hashOf(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

// ===========================================================================
test('health answers without the token', async (t) => {
    const server = await serverOn(t);

    const response = await get(server, '/api/health', null);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, pid: process.pid });
});

// ===========================================================================
test('an API call without the token gets 403 and nothing', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);

    const response = await post(server, '/api/open', { path: app.path }, { token: 'wrong-token' });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { code: 'NoToken' });

    // The ids are f1, f2, ... in the order the server registers a file, and a refused call
    // registers nothing: had it registered, the file it would have made would be f1.
    const stat = await get(server, '/api/file/f1/stat');
    assert.equal(stat.status, 404);
    assert.deepEqual(await stat.json(), { code: 'NotFound' });
});

// ===========================================================================
test('opens a file and returns its bytes and hash', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);

    const response = await post(server, '/api/open', { path: app.path });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.id, /^f\d+$/);
    assert.equal(body.name, 'mini_app.m');
    assert.equal(body.size, app.bytes.length);
    assert.deepEqual([...Buffer.from(body.bytes, 'base64')], [...app.bytes]);
    assert.equal(body.sha256, hashOf(app.bytes));
});

// ===========================================================================
test('opens a file whose path holds Chinese characters', async (t) => {
    const folder = await tempFolder(t, '中文 目录-');
    const server = await serverOn(t);
    const app = await appIn(folder, '我的 app.m');

    const response = await post(server, '/api/open', { path: app.path });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.name, '我的 app.m');
    assert.equal(body.size, app.bytes.length);
    assert.deepEqual([...Buffer.from(body.bytes, 'base64')], [...app.bytes]);
    assert.equal(body.sha256, hashOf(app.bytes));
});

// ===========================================================================
test('refuses a path that is not an absolute path to an .m file', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const text = path.join(folder, 'notes.txt');
    await fs.writeFile(text, Buffer.from('x = 1;\n', 'utf8'));
    const missing = path.join(folder, 'missing.m');

    for (const candidate of ['mini_app.m', text, missing]) {
        const response = await post(server, '/api/open', { path: candidate });
        assert.equal(response.status, 400, candidate);
        assert.deepEqual(await response.json(), { code: 'NotAFile' }, candidate);
    }
});

// ===========================================================================
test('refuses a file that is not UTF-8', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const bad = path.join(folder, 'bad.m');
    await fs.writeFile(bad, Buffer.from([104, 105, 255, 254, 10]));      // 'hi', then two invalid bytes

    const response = await post(server, '/api/open', { path: bad });
    assert.equal(response.status, 415);
    assert.deepEqual(await response.json(), { code: 'NotUtf8' });

    const stat = await get(server, '/api/file/f1/stat');
    assert.equal(stat.status, 404);
});

// ===========================================================================
test('refuses a file the gate refuses, with the line', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const bad = path.join(folder, 'bad.m');
    await fs.writeFile(bad, Buffer.from('x = 1;\nif x\n', 'utf8'));

    const response = await post(server, '/api/open', { path: bad });
    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), { code: 'SourceHasSyntaxError', line: 2 });

    const stat = await get(server, '/api/file/f1/stat');
    assert.equal(stat.status, 404);
});

// ===========================================================================
test('open is for the launcher alone', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);

    // a page's POST always carries an Origin header; the launcher's fetch carries none
    const response = await post(server, '/api/open', { path: app.path }, { origin: 'http://127.0.0.1:1' });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { code: 'NotTheLauncher' });

    const stat = await get(server, '/api/file/f1/stat');
    assert.equal(stat.status, 404);
});

// ===========================================================================
test('stat tells the hash of the file on disk, and that the file is gone', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);
    const opened = await (await post(server, '/api/open', { path: app.path })).json();

    const response = await get(server, `/api/file/${opened.id}/stat`);
    assert.equal(response.status, 200);
    const body = await response.json();
    const disk = await fs.stat(app.path);
    assert.equal(body.sha256, hashOf(app.bytes));
    assert.equal(body.size, app.bytes.length);
    assert.equal(body.mtimeMs, disk.mtimeMs);

    await fs.unlink(app.path);
    const gone = await get(server, `/api/file/${opened.id}/stat`);
    assert.equal(gone.status, 404);
    assert.deepEqual(await gone.json(), { code: 'NotFound' });
});

// ===========================================================================
test('save writes through the server and makes the backup', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);
    const opened = await (await post(server, '/api/open', { path: app.path })).json();

    const newBytes = Buffer.from(
        app.bytes.toString('utf8').replace('StartButton.FontSize = 13', 'StartButton.FontSize = 14'),
        'utf8');
    const response = await post(server, `/api/file/${opened.id}/save`, {
        bytes: newBytes.toString('base64'),
        expectedSha256: opened.sha256,
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.sha256, hashOf(newBytes));
    assert.equal(typeof body.savedAt, 'string');
    assert.equal(Number.isNaN(Date.parse(body.savedAt)), false);
    assert.match(path.basename(body.backupPath), /^mini_app\.\d{8}-\d{6}\.ai-app-designer\.bak$/);

    assert.deepEqual([...await fs.readFile(app.path)], [...newBytes]);
    assert.deepEqual([...await fs.readFile(body.backupPath)], [...app.bytes]);
    assert.equal((await fs.readdir(folder)).length, 2);
});

// ===========================================================================
test('save with a hash the server did not hand out is refused, and writes nothing', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);
    const opened = await (await post(server, '/api/open', { path: app.path })).json();
    const before = await fs.readFile(app.path);
    const listing = (await fs.readdir(folder)).sort();

    const newBytes = Buffer.from('classdef changed_app\nend\n', 'utf8');
    const response = await post(server, `/api/file/${opened.id}/save`, {
        bytes: newBytes.toString('base64'),
        expectedSha256: 'f'.repeat(64),
    });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { code: 'FileChanged' });
    assert.deepEqual([...await fs.readFile(app.path)], [...before]);
    assert.deepEqual((await fs.readdir(folder)).sort(), listing);
});

// ===========================================================================
test('a save whose bytes are empty or not base64 that decodes back is refused, and writes nothing', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);
    const opened = await (await post(server, '/api/open', { path: app.path })).json();
    const before = await fs.readFile(app.path);
    const listing = (await fs.readdir(folder)).sort();

    const cases = [
        ['', 'empty'],
        ['!!!!', 'a character base64 does not know'],
        ['YWJjZA', 'a text whose decoding differs from its encoding'],   // 'abcd' re-encodes with the padding
    ];
    for (const [bytes, what] of cases) {
        const response = await post(server, `/api/file/${opened.id}/save`, {
            bytes,
            expectedSha256: opened.sha256,
        });
        assert.equal(response.status, 400, what);
        assert.deepEqual(await response.json(), { code: 'BadBytes' }, what);
        assert.deepEqual([...await fs.readFile(app.path)], [...before], what);
        assert.deepEqual((await fs.readdir(folder)).sort(), listing, what);
    }
});

// ===========================================================================
test('serves the page and the core modules, and nothing else', async (t) => {
    const server = await serverOn(t);

    const page = await fetch(`${server.origin}/`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('content-type'), 'text/html');
    assert.equal(page.headers.get('cache-control'), 'no-store');

    const response = await fetch(`${server.origin}/core/readAppSource.mjs`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/javascript');
    assert.deepEqual(
        [...Buffer.from(await response.arrayBuffer())],
        [...await fs.readFile(path.join(repo, 'src', 'core', 'readAppSource.mjs'))]);

    for (const route of ['/src/server/server.mjs', '/../.gitignore', '/core/../server/server.mjs']) {
        const missing = await fetch(`${server.origin}${route}`);
        assert.equal(missing.status, 404, route);
    }
});

// ===========================================================================
test('a static path with an encoded segment is not served', async (t) => {
    const server = await serverOn(t);

    const response = await fetch(`${server.origin}/core/..%2f..%2fserver%2fserver.mjs`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { code: 'NotFound' });
});

// ===========================================================================
test('the file is read again by the id it was opened under', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);
    const opened = await (await post(server, '/api/open', { path: app.path })).json();

    const response = await get(server, `/api/file/${opened.id}`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.id, opened.id);
    assert.equal(body.name, 'mini_app.m');
    assert.equal(body.size, app.bytes.length);
    assert.equal(body.sha256, opened.sha256);
    assert.deepEqual([...Buffer.from(body.bytes, 'base64')], [...app.bytes]);
});

// ===========================================================================
// Cursor S2: routeFileGet assigned entry.bytes BEFORE it awaited the entry's fingerprint, so
// a save that ran inside that gap carrying the OLD hash passed the hash check, and its disk
// compare then matched the external bytes already published on entry.bytes - the stale
// payload silently replaced the external edit and the save answered ok. The fingerprint is
// now awaited before either assignment; the seam is refreshEntry, the extracted update the
// route calls, whose fingerprint a test can hang to cross the gap deterministically. (The
// save below is made exactly as routeFileSave makes it: the entry's bytes as opened, and the
// hash the page still carries.)
test('a save crossing the refresh with the old hash is refused, never ok with stale bytes', async (t) => {
    const { refreshEntry: seam } = await import('../../src/server/server.mjs');
    assert.equal(typeof seam, 'function', 'refreshEntry: the extracted refresh update is exported');

    const folder = await tempFolder(t);
    const app = await appIn(folder);
    const openedSha = hashOf(app.bytes);
    const externalBytes = Buffer.from(                  // the agent's edit, on disk since open
        `${app.bytes.toString('utf8')}% the agent was here\n`, 'utf8');
    await fs.writeFile(app.path, externalBytes);

    // the entry while its refresh sits inside the fingerprint await
    const entry = { path: app.path, bytes: app.bytes, sha256: openedSha };
    let wakeTheFingerprint;
    const gate = new Promise((resolve) => { wakeTheFingerprint = resolve; });
    const pending = seam(entry, { bytes: externalBytes }, () => gate);

    // the page saves here: it carries the hash the server handed out at open, and the stale
    // payload it built against the bytes the server handed out at open
    const pagePayload = Buffer.from(
        app.bytes.toString('utf8').replace('StartButton.FontSize = 13', 'StartButton.FontSize = 14'),
        'utf8');
    assert.equal(entry.sha256, openedSha, 'the entry still carries the hash the page was given');
    const result = await saveAppFile({ path: entry.path, bytes: entry.bytes }, pagePayload);

    assert.equal(result.ok, false, 'the stale save is refused, never ok');
    assert.equal(result.code, 'FileChanged');

    wakeTheFingerprint(hashOf(externalBytes));
    await pending;
    assert.equal(entry.sha256, hashOf(externalBytes), 'the refresh still completes with the disk bytes');
    assert.deepEqual([...await fs.readFile(app.path)], [...externalBytes], 'the external edit survives');
});

// ===========================================================================
test('writes its state file at start and removes it at close', async (t) => {
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');
    const server = await serverOn(t, { stateFile });

    const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
    assert.equal(state.port, server.port);
    assert.equal(state.token, server.token);
    assert.equal(state.pid, process.pid);
    assert.equal(typeof state.startedAt, 'string');
    assert.equal(Number.isNaN(Date.parse(state.startedAt)), false);

    await server.close();
    await assert.rejects(fs.stat(stateFile), { code: 'ENOENT' });
});

test('the state file ACL does not grant Users or Everyone', async (t) => {
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');
    const server = await serverOn(t, { stateFile });

    const listing = aclOf(stateFile);
    assert.doesNotMatch(listing, /BUILTIN\\Users/i);
    assert.doesNotMatch(listing, /\bEveryone\b/i);
    const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
    assert.equal(state.token, server.token);
});

// ===========================================================================
test('the dialog is refused without the token', async (t) => {
    const server = await serverOn(t);

    const response = await post(server, '/api/dialog', undefined, { token: null });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { code: 'NoToken' });
});

// The stand-in dialog script the seam names (Task 38's review round): the real /api/dialog
// route starts it the way it starts the native script, and it answers the path the
// environment variable names. It never shows anything.
const DIALOG_STUB = path.join(repo, 'tests', 'helpers', 'dialog-stub.ps1');

// One save- or import-mode dialog round trip through the stand-in, answering the ticket
// /api/new and /api/import will accept. The env var is restored after the test.
async function dialogTicket(t, server, mode, filePath) {
    const key = mode === 'import' ? 'DESIGNER_DIALOG_STUB_IMPORT_PATH' : 'DESIGNER_DIALOG_STUB_PATH';
    process.env[key] = filePath;
    t.after(() => { delete process.env[key]; });
    const response = await post(server, '/api/dialog', { mode });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.path, filePath);
    assert.match(body.ticket, /^[0-9a-f]{48}$/);
    return body.ticket;
}

test('the dialog answers the save path without reading or registering', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const fresh = path.join(folder, 'Stub1.m');          // a path nothing has created yet

    process.env.DESIGNER_DIALOG_STUB_PATH = fresh;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });

    // The save mode answers the path plus a one-shot ticket: nothing is read, nothing is
    // registered - the write and the registration are /api/new's, so a fresh path is not
    // an error here.
    const save = await post(server, '/api/dialog', { mode: 'save' });
    assert.equal(save.status, 200);
    const saveBody = await save.json();
    assert.equal(saveBody.path, fresh);
    assert.match(saveBody.ticket, /^[0-9a-f]{48}$/);

    // The save answer registered nothing.
    const registered = await get(server, '/api/file/f1');
    assert.equal(registered.status, 404);

    // The open mode stands as it was: the same answer goes through readOpened, and a fresh
    // path comes back as the error answer, as it always did.
    const open = await post(server, '/api/dialog', undefined);
    assert.equal(open.status, 200);
    assert.deepEqual(await open.json(), { path: fresh, error: { code: 'NotAFile' } });
});

test('a new file whose class does not match its path is refused', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const target = path.join(folder, 'Other.m');
    const ticket = await dialogTicket(t, server, 'save', target);

    const response = await post(server, '/api/new',
        { ticket, bytes: Buffer.from(blankAppBytes('Blank1')).toString('base64') });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'ClassMismatch' });
    await assert.rejects(fs.stat(target), 'nothing was written');
});

test('a new file is written for an uppercase .M when the stem matches', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const target = path.join(folder, 'Upper.M');
    const ticket = await dialogTicket(t, server, 'save', target);

    const response = await post(server, '/api/new',
        { ticket, bytes: Buffer.from(blankAppBytes('Upper')).toString('base64') });
    assert.equal(response.status, 200);
    const answer = await response.json();
    assert.equal(answer.name, 'Upper.M');
    assert.deepEqual([...(await fs.readFile(target))], [...blankAppBytes('Upper')]);
});

test('a new file opens under a banner that is not a lone marker', async (t) => {
    // The D1 alignment at the server path: '%{ a note' is a comment line, so the reader answers
    // the class name and the stem matches. At base the lenient marker rule swallowed the
    // classdef, the name was '', and this same request was refused ClassMismatch.
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const target = path.join(folder, 'Banner1.m');
    const ticket = await dialogTicket(t, server, 'save', target);
    const content = Buffer.concat([Buffer.from('%{ a note\r\n'), Buffer.from(blankAppBytes('Banner1'))]);

    const response = await post(server, '/api/new',
        { ticket, bytes: content.toString('base64') });

    assert.equal(response.status, 200, 'the class name below the banner is read');
    assert.deepEqual([...(await fs.readFile(target))], [...content], 'the file is written as sent');
});

test('a new file refuses a relative path', async (t) => {
    const server = await serverOn(t);

    const response = await post(server, '/api/new',
        { path: 'relative.m', bytes: Buffer.from(blankAppBytes('relative')).toString('base64') });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'NoTicket' });
});

// P2: a token holder must not name a create path. The page's writer used to send the
// dialog's path back; that shape is now refused, even when the class name would match.
test('a new file without a dialog ticket is refused', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const target = path.join(folder, 'Ticket1.m');

    const response = await post(server, '/api/new',
        { path: target, bytes: Buffer.from(blankAppBytes('Ticket1')).toString('base64') });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'NoTicket' });
    await assert.rejects(fs.stat(target), 'nothing was written');
});

test('a new file with the save-mode ticket is written', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const target = path.join(folder, 'Ticket2.m');
    const ticket = await dialogTicket(t, server, 'save', target);

    const response = await post(server, '/api/new',
        { ticket, bytes: Buffer.from(blankAppBytes('Ticket2')).toString('base64') });
    assert.equal(response.status, 200);
    const answer = await response.json();
    assert.equal(answer.name, 'Ticket2.m');
    assert.deepEqual([...(await fs.readFile(target))], [...blankAppBytes('Ticket2')]);
});

test('a spent save-mode ticket cannot create a second file', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const target = path.join(folder, 'Once.m');
    const ticket = await dialogTicket(t, server, 'save', target);

    const first = await post(server, '/api/new',
        { ticket, bytes: Buffer.from(blankAppBytes('Once')).toString('base64') });
    assert.equal(first.status, 200);
    await fs.unlink(target);

    const replay = await post(server, '/api/new',
        { ticket, bytes: Buffer.from(blankAppBytes('Once')).toString('base64') });
    assert.equal(replay.status, 400);
    assert.deepEqual(await replay.json(), { code: 'BadTicket' });
    await assert.rejects(fs.stat(target), 'the spent ticket wrote nothing');
});

test('an import without a dialog ticket is refused', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const mockPath = path.join(folder, 'TicketMock.html');

    const response = await post(server, '/api/import', { mockPath });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'NoTicket' });
});

test('a save-mode ticket cannot import', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const mockPath = path.join(folder, 'WrongMode.html');
    const ticket = await dialogTicket(t, server, 'save', mockPath);

    const response = await post(server, '/api/import', { ticket });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'BadTicket' });
});

test('a new file writes the ticket path, not a free path in the body', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t, { dialogScript: DIALOG_STUB });
    const chosen = path.join(folder, 'FromTicket.m');
    const decoy = path.join(folder, 'FromBody.m');
    const ticket = await dialogTicket(t, server, 'save', chosen);

    const response = await post(server, '/api/new', {
        ticket,
        path: decoy,
        bytes: Buffer.from(blankAppBytes('FromTicket')).toString('base64'),
    });
    assert.equal(response.status, 200);
    assert.deepEqual([...(await fs.readFile(chosen))], [...blankAppBytes('FromTicket')]);
    await assert.rejects(fs.stat(decoy), 'the free path in the body was not written');
});

// A GET whose Host header is set by the caller, not by fetch (fetch forbids Host).
function getWithHost(server, route, hostHeader) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: '127.0.0.1',
            port: server.port,
            path: route,
            method: 'GET',
            setHost: false,
            headers: { Host: hostHeader },
        }, async (res) => {
            const chunks = [];
            for await (const chunk of res) chunks.push(chunk);
            let body = null;
            try {
                body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            } catch {
                body = null;
            }
            resolve({ status: res.statusCode, body });
        });
        req.on('error', reject);
        req.end();
    });
}

test('a request whose Host is not the loopback is refused', async (t) => {
    const server = await serverOn(t);
    const response = await getWithHost(server, '/api/health', 'evil.example');
    assert.equal(response.status, 403);
    assert.deepEqual(response.body, { code: 'BadHost' });
});

test('an internal error does not send the OS message to the client', async (t) => {
    const folder = await tempFolder(t);
    const script = path.join(folder, 'fail-dialog.ps1');
    await fs.writeFile(script, 'exit 1\n');
    const server = await serverOn(t, { dialogScript: script });

    const response = await post(server, '/api/dialog', { mode: 'save' });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { code: 'InternalError' });
});

test('restrictStateFile checks icacls status on SID removal', async () => {
    const src = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
    const start = src.indexOf('async function restrictStateFile');
    const end = src.indexOf('function runIcacls');
    assert.ok(start !== -1 && end > start);
    const body = src.slice(start, end);
    assert.match(body, /runIcacls\(icacls, \[filePath, '\/remove'/);
    assert.equal(/spawnSync\(icacls, \[filePath, '\/remove'/.test(body), false);
});

test('InternalError JSON has no message field', async () => {
    const src = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
    assert.match(src, /sendJson\(res, 500, \{ code: 'InternalError' \}\)/);
    assert.equal(
        /sendJson\(res, 500, \{ code: 'InternalError', message:/.test(src),
        false,
        'InternalError still forwards messageOf to the client',
    );
    assert.equal(
        /return refuse\(messageOf\(err\)\)/.test(src),
        false,
        'import still forwards OS errors on ImportFailed',
    );
});

// ===========================================================================
// Request hardening (review fixes, task 6). At base the URL constructor ran OUTSIDE the
// handler's try, so a request target it refuses fell to the catch-all as 500 InternalError;
// the token was compared with !==, a comparison a wrong guess can time; and the import's
// write target was path.join of the plan's className with no containment check.
// ---------------------------------------------------------------------------
// http.request sends PATH verbatim in the request line, so 'http://' - a special-scheme URL
// with an empty host, which the URL constructor refuses - reaches the handler whole, the way
// a forged request would. fetch cannot send it: it validates the URL itself.
test('a request target the URL constructor refuses is answered 400 BadRequest, and the handler lives on', async (t) => {
    const server = await serverOn(t);

    const bad = await getWithHost(server, 'http://', `127.0.0.1:${server.port}`);
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.body, { code: 'BadRequest' });

    const after = await get(server, '/api/health', null);
    assert.equal(after.status, 200);
});

// ---------------------------------------------------------------------------
test('a wrong-length token and a missing token answer 403 NoToken, a right one is let through', async (t) => {
    const folder = await tempFolder(t);
    const server = await serverOn(t);
    const app = await appIn(folder);

    // The route's contract through the comparison: every wrong value - wrong text, wrong
    // length on either side, header absent - is the same 403, and the right one passes.
    const short = await post(server, '/api/open', { path: app.path }, { token: server.token.slice(0, -2) });
    assert.equal(short.status, 403);
    assert.deepEqual(await short.json(), { code: 'NoToken' });

    const long = await post(server, '/api/open', { path: app.path }, { token: `${server.token}00` });
    assert.equal(long.status, 403);
    assert.deepEqual(await long.json(), { code: 'NoToken' });

    const absent = await post(server, '/api/open', { path: app.path }, { token: null });
    assert.equal(absent.status, 403);
    assert.deepEqual(await absent.json(), { code: 'NoToken' });

    const right = await post(server, '/api/open', { path: app.path });
    assert.equal(right.status, 200);
    assert.match((await right.json()).id, /^f\d+$/);
});

// ---------------------------------------------------------------------------
test('the token is compared in constant time, not with !==', async () => {
    const src = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
    assert.match(src, /!tokenMatches\(req\.headers\['x-designer-token'\]/);
    assert.match(src, /crypto\.timingSafeEqual\(/);
});

// ---------------------------------------------------------------------------
// planFromRects builds its className with classNameFromStem, which keeps only [A-Za-z0-9_]:
// no plan can honestly carry a className that escapes the mock folder, and a fake one must
// not be forced through the planner. The containment decision is therefore extracted as
// importTarget and pinned directly with the escaping names.
test('importTarget refuses an escaping className and keeps a plain one beside the mock', async (t) => {
    const { importTarget } = await import('../../src/server/server.mjs');
    const folder = await tempFolder(t);
    const mockPath = path.join(folder, 'mock.html');

    for (const className of [
        `..${path.sep}evil`,
        `sub${path.sep}evil`,
        `..${path.sep}..${path.sep}evil`,
    ]) {
        assert.equal(importTarget(mockPath, className), null, className);
    }

    assert.equal(importTarget(mockPath, 'ImportedApp'), path.join(folder, 'ImportedApp.m'));
});

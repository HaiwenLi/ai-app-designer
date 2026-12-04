// The M3 hardening pins: the state file is restricted before it sits at its path, a %2F in a
// segment cannot change the route shape, /api/health verifies the token like every other API
// route, the save queue prunes its own settled tail, and the server's entry point closes down
// on SIGINT/SIGTERM. The structural pins follow the suite's existing source-reading pattern;
// the behavioral pins use the same startServer-on-port-0 seam as server.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../src/server/server.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const serverSource = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');

// ===========================================================================
// A fresh folder of the test's own, removed after the test.
async function tempFolder(t, prefix = 'm3-') {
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
// A copy of the fixture app in FOLDER, opened through /api/open, as its id.
async function openApp(t) {
    const { folder, cleanup } = await makeTempFolder('m3-');
    t.after(cleanup);
    const target = path.join(folder, 'mini_app.m');
    await fs.writeFile(target, Buffer.from(await fixtureBytes('mini_app.m')));
    const server = await serverOn(t);
    const answer = await fetch(`${server.origin}/api/open`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
        body: JSON.stringify({ path: target }),
    });
    assert.equal(answer.status, 200);
    return { server, id: (await answer.json()).id };
}

// The icacls report of FILE_PATH, as the existing ACL test reads it.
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
test('the state file never appears at its path before it is restricted', async (t) => {
    // Structural: the write goes to a temporary beside the target, the temporary is the
    // thing restrictStateFile restricts, and the rename carries it over the target.
    assert.match(serverSource, /fs\.rename\(/, 'the state file must reach its path by a rename');
    assert.equal(
        /fs\.writeFile\(\s*stateFile[,)]/.test(serverSource),
        false,
        'the state file must not be written directly at its final path',
    );

    // Behavioral: the file a running server leaves at the path carries the restriction.
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');
    const server = await startServer({ port: 0, stateFile });
    t.after(() => server.close());
    const report = aclOf(stateFile);
    assert.equal(/Everyone/i.test(report), false, `Everyone must hold no grant: ${report}`);
    assert.equal(/BUILTIN\\Users/i.test(report), false, `Users must hold no grant: ${report}`);
    assert.equal(/Authenticated Users/i.test(report), false, `Authenticated Users must hold no grant: ${report}`);
});

// ===========================================================================
test('a %2F inside a segment cannot change the route shape', async (t) => {
    const { server, id } = await openApp(t);
    const headers = { 'x-designer-token': server.token };

    // The file route takes one segment for the id: an encoded slash must stay inside it,
    // so this reaches the file route and misses, not the stat route and hits.
    const answer = await fetch(`${server.origin}/api/file/${encodeURIComponent(id + '/') }stat`, { headers });
    assert.equal(answer.status, 404);
    assert.deepEqual(await answer.json(), { code: 'NotFound' });

    // A segment decodeURIComponent refuses is still a 400.
    const bad = await fetch(`${server.origin}/api/%`, { headers });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { code: 'BadRequest' });
});

// ===========================================================================
test('/api/health verifies the token like every other API route', async (t) => {
    const server = await serverOn(t);

    const absent = await fetch(`${server.origin}/api/health`);
    assert.equal(absent.status, 403);
    assert.deepEqual(await absent.json(), { code: 'NoToken' });

    const wrong = await fetch(`${server.origin}/api/health`, {
        headers: { 'x-designer-token': `${server.token}00` },
    });
    assert.equal(wrong.status, 403);
    assert.deepEqual(await wrong.json(), { code: 'NoToken' });

    const right = await fetch(`${server.origin}/api/health`, {
        headers: { 'x-designer-token': server.token },
    });
    assert.equal(right.status, 200);
    assert.deepEqual(await right.json(), { ok: true, pid: process.pid });
});

// ===========================================================================
test('a save queue key is removed once its own tail settles', () => {
    assert.match(
        serverSource,
        /saveQueues\.delete\(/,
        'a settled tail must leave the map, or one entry lives for the server whole life',
    );
});

// ===========================================================================
test('the server closes and unlinks its state file on SIGINT and SIGTERM', () => {
    for (const signal of ['SIGINT', 'SIGTERM']) {
        assert.match(
            serverSource,
            new RegExp(`['"]${signal}['"]`),
            `the server's entry point must handle ${signal}`,
        );
    }
    assert.match(
        serverSource,
        /process\.on\(\s*['"]SIG(?:INT|TERM)['"]\s*,/,
        'the handlers must be installed on the process',
    );
});

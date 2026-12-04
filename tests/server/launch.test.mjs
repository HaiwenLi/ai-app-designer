// The entry point (Task 11): launch reads the server's state file, asks health, reuses a server
// that answers, starts one otherwise, opens the file through /api/open and gives the browser a URL
// with the token and the file. No browser is opened here: a recorder stands in for the real one,
// and the last test runs the real server script as a child process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, escapeForCmd } from '../../src/launch.mjs';
import { startServer } from '../../src/server/server.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const serverScript = path.join(repo, 'src', 'server', 'server.mjs');

// ===========================================================================
// A fresh folder of the test's own, removed after the test.
async function tempFolder(t, prefix = 'launch-') {
    const { folder, cleanup } = await makeTempFolder(prefix);
    t.after(cleanup);
    return folder;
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
// Records each URL the launcher would have opened.
function recorder() {
    const urls = [];
    return {
        urls,
        open: async (url) => {
            urls.push(url);
        },
    };
}

// ===========================================================================
// The in-process startServer of Task 10, with a server on port 0 that is closed after the test.
function trackedStart(t) {
    const servers = [];
    t.after(async () => {
        for (const server of servers) await server.close();
    });
    return async (options) => {
        const server = await startServer({ port: 0, ...options });
        servers.push(server);
        return server;
    };
}

// ===========================================================================
// The state file the server wrote, parsed.
async function stateOf(stateFile) {
    return JSON.parse(await fs.readFile(stateFile, 'utf8'));
}

// ===========================================================================
// Waits for STATE_FILE to name a port, at most TIMEOUT_MS.
async function waitForState(stateFile, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
            if (Number.isInteger(state.port)) return state;
        } catch {
            // not written yet
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`the state file "${stateFile}" did not appear`);
}

// ===========================================================================
test('starts a server, opens the file and gives the browser a URL with the token and the file', async (t) => {
    const folder = await tempFolder(t);
    const app = await appIn(folder);
    const stateFile = path.join(folder, 'server.json');
    const browser = recorder();

    const result = await launch({
        file: app.path,
        stateFile,
        startServer: trackedStart(t),
        openBrowser: browser.open,
    });

    assert.equal(result.reused, false);
    assert.match(result.id, /^f\d+$/);
    const state = await stateOf(stateFile);
    assert.equal(result.url, `http://127.0.0.1:${state.port}/#token=${state.token}&file=${result.id}`);
    assert.deepEqual(browser.urls, [result.url]);

    const parsed = new URL(result.url);
    assert.equal(parsed.searchParams.get('token'), null, 'the token must not travel in the query');
    assert.equal(new URLSearchParams(parsed.hash.replace(/^#/, '')).get('token'), state.token);

    const answer = await fetch(`http://127.0.0.1:${state.port}/api/file/${result.id}`, {
        headers: { 'x-designer-token': state.token },
    });
    assert.equal(answer.status, 200);
    const body = await answer.json();
    assert.deepEqual(Buffer.from(body.bytes, 'base64'), app.bytes);
});

// ===========================================================================
test('reuses a server that answers', async (t) => {
    const folder = await tempFolder(t);
    const app = await appIn(folder);
    const stateFile = path.join(folder, 'server.json');

    const first = await launch({
        file: app.path,
        stateFile,
        startServer: trackedStart(t),
        openBrowser: recorder().open,
    });
    const second = await launch({
        file: app.path,
        stateFile,
        startServer: async () => {
            throw new Error('a server was started although one answers');
        },
        openBrowser: recorder().open,
    });

    assert.equal(second.reused, true);
    assert.equal(new URL(second.url).port, new URL(first.url).port);
});

// ===========================================================================
test('the state file of a dead server is replaced', async (t) => {
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');

    // A port nothing listens on: a server's port, observed and then given up.
    const probe = await startServer({ port: 0 });
    const deadPort = probe.port;
    await probe.close();
    await fs.writeFile(stateFile, JSON.stringify({
        port: deadPort,
        token: 'dead',
        pid: 1,
        startedAt: new Date().toISOString(),
    }));

    const result = await launch({
        stateFile,
        startServer: trackedStart(t),
        openBrowser: recorder().open,
    });

    assert.equal(result.reused, false);
    const state = await stateOf(stateFile);
    assert.notEqual(state.port, deadPort);
    const answer = await fetch(`http://127.0.0.1:${state.port}/api/health`, {
        headers: { 'x-designer-token': state.token },
    });
    assert.equal(answer.status, 200);
});

// ===========================================================================
test('without a file the URL carries the token only in the fragment', async (t) => {
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');
    const browser = recorder();

    const result = await launch({
        stateFile,
        startServer: trackedStart(t),
        openBrowser: browser.open,
    });

    assert.equal(result.id, null);
    const state = await stateOf(stateFile);
    assert.equal(result.url, `http://127.0.0.1:${state.port}/#token=${state.token}`);
    assert.equal(new URL(result.url).search, '');
    assert.deepEqual(browser.urls, [result.url]);
});

// ===========================================================================
test('a file that does not exist is an error, and no browser is opened', async (t) => {
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');
    const missing = path.join(folder, 'missing_app.m');
    const browser = recorder();

    await assert.rejects(
        launch({
            file: missing,
            stateFile,
            startServer: trackedStart(t),
            openBrowser: browser.open,
        }),
        (err) => {
            assert.equal(typeof err.message, 'string');
            assert.ok(err.message.includes(missing), `the message names the file: ${err.message}`);
            return true;
        });

    assert.deepEqual(browser.urls, []);
});

// ===========================================================================
// The argument cmd.exe takes (G1): the fragment's & would split the `cmd /c start` command line
// - the browser would open without the file part and `file=<id>` would run as a command (G1) -
// so the URL goes through escapeForCmd, which puts cmd's own escape (^) in front of every cmd
// command-line metacharacter (& | < > ^): cmd undoes it, and `start` receives the URL whole.
// defaultOpenBrowser itself stays untested - its own doc comment says a test never calls it.
test('the browser argument survives cmd.exe: the & cannot split, the rest passes through', () => {
    const url = 'http://127.0.0.1:3000/#token=abc123&file=f1';
    const escaped = escapeForCmd(url);
    // No bare & may reach the cmd.exe line: every & stands right behind cmd's escape caret.
    assert.ok(!/(^|[^^])&/.test(escaped), `a bare & must not reach the cmd.exe line: ${escaped}`);
    // cmd.exe puts every escaped character back, so the browser's URL is the one launch built.
    assert.equal(escaped.replaceAll('^', ''), url);

    // A URL without any cmd metacharacter - a no-file launch's fragment - passes unchanged.
    const plain = 'http://127.0.0.1:3000/#token=abc123';
    assert.equal(escapeForCmd(plain), plain);

    // The whole set escapeForCmd covers, one escape each, ^ escaped too so it cannot eat the
    // character that follows it.
    assert.equal(escapeForCmd('a&b|c<d>e^f'), 'a^&b^|c^<d^>e^^f');
});

// ===========================================================================
test('the real entry point starts a server that answers health', async (t) => {
    const { folder, cleanup } = await makeTempFolder('launch-');
    const stateFile = path.join(folder, 'server.json');
    const child = spawn(process.execPath, [serverScript], {
        env: { ...process.env, DESIGNER_STATE_FILE: stateFile },
        windowsHide: true,
        stdio: 'ignore',
    });
    t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) {
            let timer;
            const exited = new Promise((resolve) => child.once('exit', resolve));
            const timeout = new Promise((resolve) => {
                timer = setTimeout(resolve, 5000);
            });
            child.kill();
            await Promise.race([exited, timeout]);
            clearTimeout(timer);
        }
    });
    t.after(() => fs.rm(stateFile, { force: true }));
    t.after(cleanup);

    const state = await waitForState(stateFile);
    const answer = await fetch(`http://127.0.0.1:${state.port}/api/health`, {
        headers: { 'x-designer-token': state.token },
    });
    assert.equal(answer.status, 200);
    const body = await answer.json();
    assert.equal(body.ok, true);
});

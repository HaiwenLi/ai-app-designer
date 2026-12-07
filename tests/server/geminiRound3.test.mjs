// The Gemini round-3 server/launcher pins: startServer refuses a non-string or empty token
// (a short non-empty token stays legal - no minimum length), the state file is empty when its
// ACL is restricted and the icacls grant names a qualified user, readStateFile refuses an
// out-of-range port, openFile bounds its fetch, and the measureMock child reports spawn
// errors instead of crashing on an unhandled 'error' event. Structural pins follow the
// suite's existing source-reading pattern; the behavioral pins use the startServer and
// launch seams.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from '../../src/server/server.mjs';
import { launch, browserUrlIsLegal } from '../../src/launch.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const serverSource = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
const launchSource = await fs.readFile(path.join(repo, 'src', 'launch.mjs'), 'utf8');
const measureSource = await fs.readFile(path.join(repo, 'src', 'server', 'measureMock.mjs'), 'utf8');

// ===========================================================================
// A fresh folder of the test's own, removed after the test.
async function tempFolder(t, prefix = 'r3-') {
    const { folder, cleanup } = await makeTempFolder(prefix);
    t.after(cleanup);
    return folder;
}

// ===========================================================================
// F14: startServer refuses a token that is not a non-empty string. An empty token made the
// missing-header check match it, so every request authenticated. A short NON-empty token is
// legal and must stay legal - there is no minimum-length contract.
test('startServer refuses a non-string or empty token, but keeps a short one', async (t) => {
    // The attempt is settled by hand so a server the un-fixed code starts is closed again
    // and cannot keep the event loop (and the suite) alive.
    async function attempt(options) {
        const outcome = await startServer(options).then(
            (server) => ({ server }),
            (err) => ({ err }),
        );
        if (outcome.server) await outcome.server.close();
        return outcome;
    }
    for (const bad of ['', 42]) {
        const outcome = await attempt({ port: 0, token: bad });
        assert.ok(outcome.err, `the token ${JSON.stringify(bad)} must not start a server`);
        assert.match(String(outcome.err.message), /token/);
    }

    // Control: a short non-empty token works and authenticates.
    const server = await startServer({ port: 0, token: 'k' });
    t.after(() => server.close());
    const wrong = await fetch(`${server.origin}/api/health`);
    assert.equal(wrong.status, 403);
    const right = await fetch(`${server.origin}/api/health`, {
        headers: { 'x-designer-token': 'k' },
    });
    assert.equal(right.status, 200);
});

// ===========================================================================
// F13: on Windows the temporary state file is empty when its ACL is restricted, and the
// icacls grant names the qualified user. Structural: the payload must not be written before
// restrictStateFile has run on the empty temporary.
test('the state file is restricted before any token sits in it, with a qualified user', () => {
    // The Windows branch creates an empty temporary, restricts it, and only then writes
    // the payload - in that order.
    assert.match(
        serverSource,
        /fs\.writeFile\(temporary, '', \{ flag: 'wx' \}\)[\s\S]{0,200}?restrictStateFile\(temporary\)[\s\S]{0,200}?fs\.writeFile\(temporary, payload\)/,
        'the token must reach the temporary only after restrictStateFile has run on it',
    );
    // The icacls grant qualifies the bare username with USERDOMAIN when it is set.
    assert.match(
        serverSource,
        /USERDOMAIN/,
        'the icacls grant must use the domain-qualified user name',
    );
});

// ===========================================================================
// F15: readStateFile refuses a port above 65535. Behavioral through the launch seam: a
// state file naming port 70000 must not be treated as a live server, so launch starts a
// fresh one instead of pointing the browser at an impossible origin.
test('launch ignores a state file whose port is out of range', async (t) => {
    const folder = await tempFolder(t);
    const stateFile = path.join(folder, 'server.json');
    await fs.writeFile(stateFile, JSON.stringify({ port: 70000, token: 'stale', pid: 1 }));

    const started = [];
    const answer = await launch({
        stateFile,
        startServer: ({ stateFile: named }) => {
            started.push(named);
            return {
                port: 59999,
                token: 'fresh',
                origin: 'http://127.0.0.1:59999',
            };
        },
        openBrowser: async () => {},
        fetchImpl: async () => ({ status: 200, json: async () => ({ ok: true }) }),
    });
    assert.deepEqual(started, [stateFile], 'an out-of-range port must not count as a live server');
    assert.equal(answer.reused, false);
    assert.equal(answer.url, 'http://127.0.0.1:59999/#token=fresh');
});

// ===========================================================================
// F15: openFile bounds its /api/open fetch. Structural: the fetch inside openFile must
// carry a timeout signal - healthAnswers already has one, so the pin reads openFile's own
// body.
test('the launcher bounds its open call with a timeout signal', () => {
    const openFile = /async function openFile\([\s\S]*?\n\}/.exec(launchSource);
    assert.ok(openFile, 'openFile must still exist');
    assert.match(
        openFile[0],
        /AbortSignal\.timeout\(/,
        'the /api/open fetch must carry a timeout signal',
    );
});

// ===========================================================================
// F15: defaultOpenBrowser never runs in a test - it opens a browser - so the URL gate and
// the ComSpec/SystemRoot lookup are pinned structurally, and the gate itself is the
// exported pure predicate tested directly below.
test('defaultOpenBrowser validates its URL and resolves cmd.exe from the system', () => {
    assert.match(
        launchSource,
        /if \(!browserUrlIsLegal\(url\)\)/,
        'the browser spawn must be gated by the exported URL predicate',
    );
    assert.match(launchSource, /ComSpec/, 'cmd.exe must come from ComSpec');
    assert.match(launchSource, /System32/, 'cmd.exe must fall back under SystemRoot');
});

// ===========================================================================
// F15: the predicate accepts exactly what launch builds - loopback origin plus an optional
// URLSearchParams fragment - and nothing wider.
test('browserUrlIsLegal accepts the URLs launch builds and nothing wider', () => {
    assert.equal(browserUrlIsLegal('http://127.0.0.1:3456/#token=abc123&file=f1'), true);
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/'), true);
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=b+c'), true,        "'+' is URLSearchParams' space");
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=b*c'), true,        "'*' passes URLSearchParams raw");
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=%20b'), true,       'a percent triplet');
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=%2Fb'), true,       'a percent triplet, either case');

    assert.equal(browserUrlIsLegal('http://localhost:80/#t=1'), false,         'a foreign host');
    assert.equal(browserUrlIsLegal('https://127.0.0.1:80/'), false,            'a foreign scheme');
    assert.equal(browserUrlIsLegal('file:///tmp/x.m'), false,           'a foreign file scheme');
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/x/y#z'), false,        'more than the one path');
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=%COMSPEC%'), false, 'a naked % naming an environment variable');
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=%2'), false,        'a partial percent triplet');
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=%zz'), false,       'a non-hex triplet');
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=1&b=%'), false,     'a trailing bare %');
    assert.equal(browserUrlIsLegal('javascript:alert(1)'), false);
    assert.equal(browserUrlIsLegal('http://127.0.0.1:80/#a=b#c'), false,       'a second #');
    assert.equal(browserUrlIsLegal(undefined), false,                          'not a string');
});

// ===========================================================================
// F16, narrowed then restored: a measureMock spawn that fails must reject the measure
// instead of crashing the process. On Windows the spawn of an unusable executable throws
// synchronously inside measureMock's try (measured: `Error: spawn UNKNOWN`), so the
// rejection is prompt today; the async 'error'-event capture covers every other failure
// shape - POSIX ENOENT and any deferred spawn error - which the poll re-checks and throws.
// Behavioral, through EDGE_PATH: a file that is not a real executable passes findEdge but
// fails at spawn. The probe runs in a child node process so a crash cannot take the suite
// down.
test('a measureMock spawn failure rejects instead of crashing', async (t) => {
    const folder = await tempFolder(t);
    const fake = path.join(folder, 'msedge.exe');
    await fs.writeFile(fake, 'this is not a Win32 executable');
    const mock = path.join(folder, 'mini_app.m');
    await fs.writeFile(mock, 'component B\r\nend');

    const probe = [
        `const { measureMock } = await import(${JSON.stringify(pathToFileURL(path.join(repo, 'src', 'server', 'measureMock.mjs')).href)});`,
        `try { await measureMock(${JSON.stringify(mock)}, ['']); process.stdout.write('RESOLVED'); }`,
        'catch (err) { process.stdout.write("REJECTED: " + err.message); }',
    ].join('\n');
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
        env: { ...process.env, EDGE_PATH: fake },
    });
    assert.equal(
        out.status, 0,
        `the probe must survive the spawn failure (status ${out.status}): ${String(out.stderr).slice(0, 400)}`,
    );
    assert.match(String(out.stdout), /^REJECTED: |^RESOLVED/,
        'measureMock must settle on its own instead of crashing');
    assert.match(String(out.stdout), /^REJECTED: /, 'a spawn failure must reject the measure');
});

// ===========================================================================
// F16 structural pins: a signal-killed child counts as exited, the kill tree carries the
// child for the POSIX fallback and uses SystemRoot's taskkill, the target URL is built with
// URL so the state hash is encoded, and temp cleanup never masks the measure's own error.
test('measureMock pins: signal exit, kill tree, URL hash, cleanup', () => {
    assert.match(measureSource, /signalCode !== null/,
        'a child killed by a signal must count as exited');
    // The check must live in the port poll itself: childExited elsewhere does not stop
    // readDebuggingPort from stalling to its deadline on a signal-terminated Edge.
    const portPoll = /async function readDebuggingPort\([\s\S]*?\n\}/.exec(measureSource);
    assert.ok(portPoll, 'readDebuggingPort must still exist');
    assert.match(portPoll[0], /child\.exitCode !== null \|\| child\.signalCode !== null/,
        'the port poll must treat a signal-terminated child as gone');
    assert.match(portPoll[0], /Edge exited \(\$\{child\.exitCode \?\? child\.signalCode\}\)/,
        'the poll exit error must name the code or the signal');
    assert.match(measureSource, /killTree\(child\.pid, child\)/,
        'killTree must receive the child for the POSIX kill fallback');
    assert.match(measureSource, /process\.platform !== 'win32'/,
        'the taskkill tree kill must be gated to Windows with a POSIX fallback');
    assert.match(measureSource, /taskkill/,
        'the tree kill must use taskkill');
    assert.match(measureSource, /new URL\(url\)/,
        'the target URL must be built with URL so the state hash is encoded');
    assert.match(measureSource, /\.hash = state/,
        'the state must go into the URL as its hash');
    // Async spawn failures reach the measure as its own error, not a start timeout or an
    // unhandled 'error' event.
    assert.match(measureSource, /child\.on\(\s*'error'/,
        'the measurer must capture the child error event');
    assert.match(measureSource, /readDebuggingPort\([\s\S]{0,150}?\(\)\s*=>\s*spawnError\)/,
        'the port poll must be handed the captured spawn error');
    assert.match(measureSource, /if \(spawnError !== null\) throw spawnError;/,
        'a captured spawn error must throw out of the poll immediately');
    // The temp-folder cleanup must log its last failure, never throw out of the finally.
    const removeFolder = /async function removeFolder\(\)[\s\S]*?\n    \}/.exec(measureSource);
    assert.ok(removeFolder, 'removeFolder must still exist');
    assert.equal(/throw err/.test(removeFolder[0]), false,
        'a temp cleanup failure must not replace the measure error');
    assert.match(removeFolder[0], /console\.error/, 'the cleanup failure must be reported');
});

// ===========================================================================
// F17 structural pins: the save-queue tail entry is removed even when the save threw, and
// issueTicket prunes the expired tickets it walks past.
test('save-queue cleanup survives a rejection and tickets are pruned', () => {
    assert.match(
        serverSource,
        /try \{\s*await mine;\s*\} finally \{[\s\S]{0,800}?saveQueues\.delete\(/,
        'a save that threw must still leave the queue map',
    );
    const issue = /function issueTicket\([\s\S]*?\n    \}/.exec(serverSource);
    assert.ok(issue, 'issueTicket must still exist');
    assert.match(issue[0], /tickets\.delete\(/,
        'issueTicket must prune expired tickets instead of growing forever');
});

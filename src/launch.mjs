// The entry point of the tool (Task 11): designer.cmd runs this file, and a test imports `launch`.
// It reuses a local server that answers, starts one detached otherwise, opens the file through
// the server and gives the default browser a URL with the token and the file. The page itself is
// the server's static file; nothing here reads or writes an app file.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverScript = path.join(repoRoot, 'src', 'server', 'server.mjs');

// The launcher asks health at most 500 ms per call, and gives a server it starts 10 s to answer.
const HEALTH_TIMEOUT_MS = 500;
const START_TIMEOUT_MS = 10000;
const POLL_INTERVAL_MS = 50;

/**
 * launch({ file = null, stateFile, startServer = detachedServer, openBrowser = defaultOpenBrowser,
 *          fetchImpl = fetch }): Promise<{ url, reused, id }>
 *
 * The server of Task 10 writes `{ port, token, pid, startedAt }` to stateFile when it starts. launch
 * reads that file and asks `GET http://127.0.0.1:<port>/api/health` with a 500 ms timeout; a server
 * that answers is reused (`reused: true`) and nothing is started. Otherwise launch calls
 * `startServer({ stateFile })` - by default detachedServer, which starts `node src/server/server.mjs`
 * detached with `windowsHide: true` and `stdio: 'ignore'` and the state file's path in
 * DESIGNER_STATE_FILE - and waits at most 10 s for the state file and for health.
 *
 * With a file, launch resolves it to an absolute path and opens it through `POST /api/open`, with
 * the token in the header x-designer-token, as every call of the API sends it. The answer's id goes
 * in the URL's fragment. launch answers `{ url, reused, id }` where url is
 * `http://127.0.0.1:<port>/#token=<token>&file=<id>`; without a file the fragment is
 * `#token=<token>` only. The token stays in the fragment so the HTTP request of the page
 * does not carry it. It calls openBrowser(url) only after the server answered, and awaits it.
 *
 * Errors:
 *   StartFailed   no server answered health within 10 s of starting one
 *   OpenFailed    the server refused the file; the message names the file and the server's answer
 *                 (not absolute, not ending .m, not a file, not UTF-8, a syntax error)
 * In both cases openBrowser is not called.
 *
 * The default state file of designer.cmd is defaultStateFile(): `%LOCALAPPDATA%\ai-app-designer\
 * server.json`.
 */
export async function launch({
    file = null,
    stateFile,
    startServer = detachedServer,
    openBrowser = defaultOpenBrowser,
    fetchImpl = fetch,
} = {}) {
    if (typeof stateFile !== 'string' || stateFile === '') {
        throw Object.assign(new Error('launch needs the path of the server\'s state file'), {
            code: 'StartFailed',
        });
    }

    let server = await serverThatAnswers(stateFile, fetchImpl);
    const reused = server !== null;
    if (server === null) {
        // The server writes the state file; its folder must exist before it starts.
        await fs.mkdir(path.dirname(path.resolve(stateFile)), { recursive: true });
        const started = await startServer({ stateFile });
        server = started !== null && typeof started === 'object'
                && typeof started.origin === 'string'
            ? { port: started.port, token: started.token, origin: started.origin }
            : null;
        server = await waitForServer(server, stateFile, fetchImpl);
    }

    let id = null;
    if (file !== null) {
        const resolved = path.resolve(file);
        id = await openFile(server, resolved, fetchImpl);
    }

    const hash = new URLSearchParams({ token: server.token });
    if (id !== null) hash.set('file', id);
    const url = `${server.origin}/#${hash.toString()}`;
    await openBrowser(url);
    return { url, reused, id };
}

/**
 * The default state file of the tool: `%LOCALAPPDATA%\ai-app-designer\server.json`.
 */
export function defaultStateFile() {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'ai-app-designer', 'server.json');
}

/**
 * detachedServer({ stateFile }) starts `node src/server/server.mjs` as a detached child with
 * `windowsHide: true` and `stdio: 'ignore'`, and the state file's path in DESIGNER_STATE_FILE. It
 * does not wait for the server: launch waits for the state file and health. Answers undefined.
 */
export function detachedServer({ stateFile }) {
    const child = spawn(process.execPath, [serverScript], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
        env: { ...process.env, DESIGNER_STATE_FILE: path.resolve(stateFile) },
    });
    // A spawn failure - an executable that does not exist, for one - is an 'error' event with
    // no listener, which crashes the process; report it instead and let launch time out.
    child.on('error', (err) => {
        console.error(`the server could not be started: ${messageOf(err)}`);
    });
    child.unref();
}

/**
 * defaultOpenBrowser(url) hands URL to the default browser through `cmd.exe /d /c start "" <url>`,
 * detached with `windowsHide: true`, and does not wait: the browser's tab is the only window the
 * tool ever opens, and the owner opened it. The URL goes through escapeForCmd first, so cmd.exe
 * cannot split the command line at the & the fragment builds. A test never calls this.
 */
export function defaultOpenBrowser(url) {
    // The launcher builds exactly one URL shape: its loopback origin plus the token
    // fragment. Anything else must not reach cmd.exe - the URL is cmd's command line, and
    // a foreign string there is an injection attempt, however it came about. A test never
    // calls this; the check throws before any browser is touched.
    if (!browserUrlIsLegal(url)) {
        throw new Error('refusing to open a browser at an unexpected URL');
    }
    // cmd.exe comes from the environment the machine itself names: ComSpec first, then the
    // SystemRoot fallback - never a bare name resolved from whatever is on PATH.
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
    const cmdExe = process.env.ComSpec || process.env.COMSPEC || (systemRoot ? path.join(systemRoot, 'System32', 'cmd.exe') : '');
    if (!cmdExe) {
        throw new Error('ComSpec and SystemRoot are not set; cmd.exe cannot be located');
    }
    const child = spawn(cmdExe, ['/d', '/c', 'start', '', escapeForCmd(url)], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
    });
    // As with the server spawn: a failed spawn is an 'error' event, and without a listener
    // the error would take the launcher down. The tab not opening is the symptom enough.
    child.on('error', (err) => {
        console.error(`the browser could not be started: ${messageOf(err)}`);
    });
    child.unref();
}

/**
 * escapeForCmd(arg) answers arg in the form cmd.exe does not split: every one of cmd's
 * command-line metacharacters (& | < > ^) gets cmd's own escape (^) in front, and cmd.exe puts
 * the character back before `start` sees it - without one, `start "" <url>` with the fragment's
 * `&file=<id>` splits at the &, the browser opens without the file part, and `file=<id>` runs as
 * a command. ^ escapes itself, so a literal caret cannot eat the character that follows it.
 * cmd's percent expansion runs before the caret phase and escapeForCmd cannot cover it; it is
 * safe today because the fragment is built from a hex token and an `f<counter>` id, so
 * URLSearchParams never emits a `%`, and browserUrlIsLegal refuses any fragment that carries
 * a naked `%` before the URL ever reaches cmd.
 */
export function escapeForCmd(arg) {
    return arg.replace(/[&|<>^]/g, (ch) => `^${ch}`);
}

// True when URL is exactly the shape launch builds: the loopback origin the server bound
// (http://127.0.0.1:<port>/), optionally followed by one '#' fragment over the
// URLSearchParams alphabet - letters, digits, = & . _ ~ + * - and percent-encoded triplets
// (% plus two hex digits, either case) for everything URLSearchParams escaped, '+' included
// as the space it encodes. Exported for its test alone; a test never opens a browser.
// Refused: a foreign host or scheme, more than the single '/' path, a naked '%' (cmd
// expands %VAR% before escapeForCmd runs, so %COMSPEC% in a fragment is an injection
// attempt, not text), and a partial percent triplet like %2 or %zz.
const browserUrlPattern = /^http:\/\/127\.0\.0\.1:(\d+)\/(?:#(?:[A-Za-z0-9=&._~+*-]|%[0-9A-Fa-f]{2})*)?$/;

export function browserUrlIsLegal(url) {
    if (typeof url !== 'string') return false;
    const hit = browserUrlPattern.exec(url);
    if (hit === null) return false;
    if ((url.match(/%/g)?.length ?? 0) > 1) return false;
    const port = Number(hit[1]);
    return Number.isInteger(port) && port >= 1 && port <= 65535;
}

// ===========================================================================
// The state file's server when it answers health within 500 ms, null when the file is absent or
// malformed or nothing answers there.
async function serverThatAnswers(stateFile, fetchImpl) {
    const state = await readStateFile(stateFile);
    if (state === null) return null;
    const origin = `http://127.0.0.1:${state.port}`;
    const healthy = await healthAnswers(origin, state.token, fetchImpl, HEALTH_TIMEOUT_MS);
    return healthy ? { port: state.port, token: state.token, origin } : null;
}

// ===========================================================================
// The server that answers health within START_TIMEOUT_MS: STARTED when it is known, otherwise the
// state file as the detached server writes it, read again on every round because a stale file may
// name the dead server until the child replaces it. Throws StartFailed when none answers in time.
async function waitForServer(started, stateFile, fetchImpl) {
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
        let server = started;
        if (server === null) {
            const state = await readStateFile(stateFile);
            if (state !== null) {
                server = { port: state.port, token: state.token, origin: `http://127.0.0.1:${state.port}` };
            }
        }
        if (server !== null) {
            const wait = Math.max(1, Math.min(HEALTH_TIMEOUT_MS, deadline - Date.now()));
            if (await healthAnswers(server.origin, server.token, fetchImpl, wait)) return server;
        }
        await sleep(POLL_INTERVAL_MS);
    }
    throw Object.assign(
        new Error(`no server answered health within ${START_TIMEOUT_MS / 1000} s of starting it`),
        { code: 'StartFailed' });
}

// ===========================================================================
// The state file's contents when it is a JSON object naming a port and a token, null otherwise.
async function readStateFile(stateFile) {
    let text;
    try {
        text = await fs.readFile(stateFile, 'utf8');
    } catch {
        return null;
    }
    let state;
    try {
        state = JSON.parse(text);
    } catch {
        return null;
    }
    if (state === null || typeof state !== 'object') return null;
    if (!Number.isInteger(state.port) || state.port <= 0 || state.port > 65535) return null;
    if (typeof state.token !== 'string' || state.token === '') return null;
    return state;
}

// ===========================================================================
// True when GET ORIGIN/api/health answers 200 { ok: true } within TIMEOUT_MS.
async function healthAnswers(origin, token, fetchImpl, timeoutMs) {
    try {
        const answer = await fetchImpl(`${origin}/api/health`, {
            headers: { 'x-designer-token': token },
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (answer.status !== 200) return false;
        const body = await answer.json();
        return body !== null && typeof body === 'object' && body.ok === true;
    } catch {
        return false;
    }
}

// ===========================================================================
// Opens RESOLVED through POST /api/open and answers the id the server registered. Throws
// OpenFailed, naming the file, when the server refuses it.
async function openFile(server, resolved, fetchImpl) {
    let answer;
    try {
        answer = await fetchImpl(`${server.origin}/api/open`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-designer-token': server.token,
            },
            body: JSON.stringify({ path: resolved }),
            // The server answers when it answers; a launcher that waits forever on a wedged
            // server hangs the whole open. Ten seconds is far beyond every normal answer.
            signal: AbortSignal.timeout(10000),
        });
    } catch (err) {
        throw Object.assign(
            new Error(`the file "${resolved}" cannot be opened: ${messageOf(err)}`),
            { code: 'OpenFailed' });
    }
    const body = await answer.json().catch(() => null);
    if (answer.status !== 200) {
        const reason = body !== null && typeof body === 'object' && typeof body.code === 'string'
            ? body.code + (Number.isInteger(body.line) ? ` (line ${body.line})` : '')
            : `the server answered ${answer.status}`;
        throw Object.assign(
            new Error(`the file "${resolved}" cannot be opened: ${reason}`),
            { code: 'OpenFailed', status: answer.status, reason: body });
    }
    if (body === null || typeof body !== 'object' || typeof body.id !== 'string') {
        throw Object.assign(
            new Error(`the file "${resolved}" cannot be opened: the server's answer has no id`),
            { code: 'OpenFailed', status: answer.status });
    }
    return body.id;
}

// ===========================================================================
// Waits a little; between two health calls.
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ===========================================================================
// The message of an error, or the value itself when it is not an Error.
function messageOf(err) {
    if (err !== null && typeof err === 'object' && typeof err.message === 'string' && err.message !== '') {
        return err.message;
    }
    return String(err);
}

// ===========================================================================
// designer.cmd runs this file; a test imports it and starts nothing.
async function main() {
    const file = process.argv[2] ?? null;
    const { url } = await launch({ file, stateFile: defaultStateFile() });
    console.log(url);
}

if (import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? '')).href) {
    main().catch((err) => {
        console.error(`designer: ${messageOf(err)}`);
        process.exitCode = 1;
    });
}

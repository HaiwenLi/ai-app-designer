// The measurer (Task 8, design 7.1 stage 2): the tool's own headless Edge, one navigation per
// declared state, one rect table per state. Rects out, nothing else - this module maps nothing
// and converts nothing; the pure core consumes the tables.
//
// The launch knowledge is the end-to-end harness's (tests/helpers/edge.mjs), carried
// production-side: Edge is spawned headless with a throw-away profile folder (so it can never
// hand the page to the owner's running Edge) and a debugging port the system picks; the port is
// read from DevToolsActivePort in the profile folder, the page's socket is found through
// /json/list, and the DevTools protocol is spoken over Node's own WebSocket - no package, no
// visible window, windowsHide keeps a console from appearing. Unlike the harness, no
// device-metrics override is applied: the window size IS the mechanism here, because the
// viewport fact this module bakes in is a fact about --window-size.
//
// THE VIEWPORT COMPENSATION, and the choice: measured by the html2matlab spike on this machine's
// Edge (Edge 158, 2026-11-25), under --headless a --window-size of WxH gives a page laid out at
// (W-24)x(H-92) - the window keeps 24 horizontal and 92 vertical pixels for itself. This module
// compensates the SPAWN SIZE: it asks for (W+24)x(H+92) when it wants a WxH layout, then reads
// the page's inner size back and fails the run with both numbers when it is not exactly WxH. A
// machine whose Edge does not match the measured fact must fail loudly here, never lay mocks out
// at a silently wrong size. (The spike also proved headless Edge steals no focus, so nothing
// here touches focus.)
//
// THE READER'S RULE: every rect is a true DOCUMENT rect. getBoundingClientRect is
// viewport-relative, so each rect is read as getBoundingClientRect PLUS window.scrollX/scrollY -
// the element's laid-out place in the document, never the clipped or scrolled viewport's version
// of it - and then reported relative to the root's content box (the [data-m-root] element's
// border inset), top-left origin, y down, CSS pixels, rounded to three decimals. ROOT
// coordinates: the conversion to file frames belongs to the pure core, not here. An element the
// browser did not render (display:none, or inside a page that is not shown) is still listed, with
// the rect [0, 0, 0, 0] - present in every state's table, visibly nothing, so the core can name
// the element it skips as hidden in every state.
//
// THE ANNOTATION CONTRACT (design 11.2, the spike's own vocabulary): every [data-m-type] element
// is an entry, the mapped containers included, in document order; the root itself is the origin
// of every rect and joins a table only when it carries data-m-type. An entry is exactly
//
//     { type, name?, variant?, title?, group?, value?, rect: [x, y, w, h] }
//
// - type from data-m-type; name, variant, title and group passed through from data-m-name,
// data-m-variant, data-m-title and data-m-group when declared; value from data-m-value, else
// data-m-checked, when either is declared. data-m-box="root" and data-m-join are honored because
// they shape the rect itself, as the contract declares: a data-m-box="root" element's rect is the
// root's content box, and a data-m-join element's rect is its rect unioned with every listed
// selector's rendered rect (the spike's label-joining rule; zero-size parts are skipped, and a
// part whose selector does not parse is skipped too).
//
// THE STATES: each state is one navigation, addressed by the mock's own URL-hash convention - the
// first state is a full load of file://<mock>#<state>, the later ones fragment navigations of the
// same document, and the page's own script shows the page the hash names. The reader runs after
// the hashchange handler has settled (one macrotask after the new hash is visible). An empty
// state name navigates to the mock without a hash.
//
// THE SCROLLBAR REFUSAL: a visible scrollbar eats layout - the spike refused a run whose document
// overflowed, because the scrollbar would have narrowed every rect silently. This module refuses
// the run for the narrowing itself, which is the exact condition: when the document's client size
// differs from the window's inner size. A mock that hides its scrollbars may overflow the
// document freely; the rects stay exact.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findEdge } from '../../tools/edge.mjs';

// The window chrome this machine's headless Edge keeps for itself: a --window-size of WxH lays
// the page out at (W-24)x(H-92). Measured by the html2matlab spike (Edge 158, 2026-11-25).
const CHROME = { width: 24, height: 92 };

const START_TIMEOUT_MS = 10000;
const COMMAND_TIMEOUT_MS = 30000;
const POLL_MS = 25;

// The harness's flags, plus the compensated window size and the port the system picks.
const flags = (folder, width, height) => [
    '--headless',
    '--disable-gpu',
    '--force-device-scale-factor=1',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-component-update',
    `--user-data-dir=${folder}`,
    `--window-size=${width},${height}`,
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    'about:blank',
];

// The in-page reader, sent as one expression and answered by value. It waits one macrotask so
// the hashchange handler of the state just navigated to has settled, then reads. See the doc
// block for the rules; the JSON it answers is { ok, error?, entries, viewport, layout }.
const READER = `(async () => {
    await new Promise((settle) => { setTimeout(settle, 0); });
    const root = document.querySelector('[data-m-root]');
    if (root === null) {
        return { ok: false, error: 'no element carries data-m-root' };
    }
    const round3 = (v) => { return Math.round(v * 1000) / 1000; };
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const rootRect = root.getBoundingClientRect();
    const originX = rootRect.left + root.clientLeft + scrollX;
    const originY = rootRect.top + root.clientTop + scrollY;
    const rectOf = (element) => {
        const r = element.getBoundingClientRect();
        return [round3(r.left + scrollX - originX), round3(r.top + scrollY - originY),
            round3(r.width), round3(r.height)];
    };
    const rootBox = () => {
        return [0, 0, round3(root.clientWidth), round3(root.clientHeight)];
    };
    const boxOf = (element) => {
        if (element.getAttribute('data-m-box') === 'root') {
            return rootBox();
        }
        let box = rectOf(element);
        const join = element.getAttribute('data-m-join');
        if (join !== null) {
            const union = (a, b) => {
                const left = Math.min(a[0], b[0]);
                const top = Math.min(a[1], b[1]);
                return [left, top,
                    round3(Math.max(a[0] + a[2], b[0] + b[2]) - left),
                    round3(Math.max(a[1] + a[3], b[1] + b[3]) - top)];
            };
            for (const part of join.split(',')) {
                let other = null;
                try {
                    other = document.querySelector(part.trim());
                } catch {
                    other = null;      // a part whose selector does not parse is skipped, not fatal
                }
                if (other === null) { continue; }
                const otherBox = rectOf(other);
                if (otherBox[2] === 0 && otherBox[3] === 0) { continue; }
                box = union(box, otherBox);
            }
        }
        return box;
    };
    const entries = [];
    for (const element of document.querySelectorAll('[data-m-type]')) {
        const rendered = element.getClientRects().length > 0;
        const entry = { type: element.getAttribute('data-m-type') };
        const carried = [['data-m-name', 'name'], ['data-m-variant', 'variant'],
            ['data-m-title', 'title'], ['data-m-group', 'group']];
        for (const pair of carried) {
            const word = element.getAttribute(pair[0]);
            if (word !== null && word !== '') { entry[pair[1]] = word; }
        }
        const declared = element.getAttribute('data-m-value') !== null
            ? element.getAttribute('data-m-value')
            : element.getAttribute('data-m-checked');
        if (declared !== null) { entry.value = declared; }
        entry.rect = rendered ? boxOf(element) : [0, 0, 0, 0];
        entries.push(entry);
    }
    return {
        ok: true,
        entries: entries,
        viewport: [window.innerWidth, window.innerHeight],
        layout: [document.documentElement.clientWidth, document.documentElement.clientHeight],
    };
})()`;

/**
 * TABLES = await measureMock(MOCKPATH, STATES, OPTIONS) measures an annotated mock in headless
 * Edge and answers `{ states: { [name]: entry[] } }` - one rect table per declared state, each
 * entry `{ type, name?, variant?, title?, group?, value?, rect: [x, y, w, h] }` as the doc block
 * above describes. MOCKPATH is the path of the mock's .html file; it is read by the browser, and
 * this module never writes it. STATES is the list of state names, in the order to navigate them;
 * each is addressed by the mock's own hash convention (#<state>).
 *
 * OPTIONS:
 *   width / height   the layout viewport to ask for, in CSS pixels; the default is 1320x1000,
 *                    the size the spike proved the owner's mock fits inside. The spawn asks for
 *                    (W+24)x(H+92) - see THE VIEWPORT COMPENSATION above - and verifies.
 *   env              the environment findEdge reads; the default is process.env.
 *
 * The run fails - with the Edge process stopped and its profile folder removed - when the mock
 * file is missing, a state is not a string or is declared twice, Edge cannot be started, the
 * page declares no root, the read-back viewport is not exactly WxH (the compensation's
 * verification), a scrollbar eats layout, or the page's own read failed. Nothing of the mock's
 * geometry is computed here beyond the contract's own rect rules: this module maps nothing and
 * converts nothing.
 */
export async function measureMock(mockPath, states, options = {}) {
    if (!Array.isArray(states) || states.length === 0) {
        throw new Error('measureMock needs at least one declared state');
    }
    const seen = new Set();
    for (const state of states) {
        if (typeof state !== 'string') {
            throw new Error('measureMock: a state must be a string naming the mock\'s page');
        }
        if (seen.has(state)) {
            throw new Error(`measureMock: the state ${JSON.stringify(state)} is declared twice`);
        }
        seen.add(state);
    }
    const width = options.width ?? 1320;
    const height = options.height ?? 1000;
    let mockStat;
    try {
        mockStat = await fs.stat(mockPath);
    } catch {
        throw new Error(`measureMock: the mock file does not exist: ${mockPath}`);
    }
    if (!mockStat.isFile()) {
        throw new Error(`measureMock: the mock path is not a file: ${mockPath}`);
    }

    let folder = null;
    let child = null;
    let socket = null;
    let closed = false;
    let lastId = 0;
    const pending = new Map();

    function send(method, params = {}) {
        if (socket === null || socket.readyState !== 1) {
            return Promise.reject(new Error(`the DevTools socket is not open (${method})`));
        }
        const id = lastId + 1;
        lastId = id;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`DevTools did not answer ${method} within ${COMMAND_TIMEOUT_MS} ms`));
            }, COMMAND_TIMEOUT_MS);
            pending.set(id, { resolve, reject, timer });
            socket.send(JSON.stringify({ id, method, params }));
        });
    }

    function receive(event) {
        let message;
        try {
            message = JSON.parse(event.data);
        } catch {
            return;
        }
        if (typeof message.id !== 'number') return;      // an event, not an answer
        const entry = pending.get(message.id);
        if (!entry) return;
        pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) {
            entry.reject(new Error(`${message.error.message} (${message.error.code})`));
        } else {
            entry.resolve(message.result ?? {});
        }
    }

    function failPending(reason) {
        for (const [id, entry] of pending) {
            clearTimeout(entry.timer);
            entry.reject(new Error(reason));
            pending.delete(id);
        }
    }

    async function evaluate(expression) {
        const result = await send('Runtime.evaluate', {
            expression,
            returnByValue: true,
            awaitPromise: true,
        });
        if (result.exceptionDetails) {
            const details = result.exceptionDetails;
            throw new Error(details.exception?.description ?? details.text ?? 'the expression threw');
        }
        return result.result ? result.result.value : undefined;
    }

    async function waitFor(expression, timeoutMs = 10000) {
        const deadline = Date.now() + timeoutMs;
        let last = null;
        while (Date.now() < deadline) {
            try {
                const value = await evaluate(expression);
                if (value) return value;
            } catch (err) {
                last = err;
            }
            await sleep(POLL_MS);
        }
        throw new Error(`the page did not satisfy ${JSON.stringify(expression)} within ${timeoutMs} ms`
            + (last === null ? '' : `: ${last.message}`));
    }

    async function navigate(url) {
        await send('Page.navigate', { url });
        await waitFor(`document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`);
    }

    async function close() {
        if (closed) return;
        closed = true;
        const open = socket;
        socket = null;
        if (open !== null) {
            try {
                open.close();
            } catch {
                // already closing
            }
        }
        failPending('the page was closed');
        await stopChild();
        await removeFolder();
    }

    // A child counts as exited once Node knows how it ended - by code or by signal. The
    // exitCode-only check missed a child terminated by a signal and treated it as running.
    const childExited = () => child !== null && (child.exitCode !== null || child.signalCode !== null);

    async function stopChild() {
        if (child === null || child.pid === undefined || childExited()) return;
        child.kill();
        if (await waitForExit(3000)) {
            await sleep(200);         // let the children of the browser go too
            return;
        }
        await killTree(child.pid, child);
        await waitForExit(3000);
    }

    function waitForExit(timeoutMs) {
        if (childExited()) return Promise.resolve(true);
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(childExited()), timeoutMs);
            child.once('exit', () => {
                clearTimeout(timer);
                resolve(true);
            });
        });
    }

    async function removeFolder() {
        if (folder === null) return;
        for (let attempt = 0; attempt < 50; attempt += 1) {
            try {
                await fs.rm(folder, { recursive: true, force: true });
                return;
            } catch (err) {
                if (attempt === 49) {
                    // Never a throw: close() runs in the finally of measureMock, and a
                    // throw here would replace the run's own - far more telling - error.
                    // A leftover temp folder the next run cannot reclaim is the lesser loss.
                    console.error(`measureMock temp cleanup failed: ${err.message}`);
                    return;
                }
                await sleep(100);
            }
        }
    }

    try {
        folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-app-designer-measure-'));
        child = spawn(findEdge(options.env ?? process.env),
            flags(folder, width + CHROME.width, height + CHROME.height), {
                windowsHide: true,
                // All three stdio ignored: nothing here reads Edge's output, and a piped
                // stderr nobody drains would block the child once its own pipe filled.
                stdio: 'ignore',
            });
        // A spawn that fails asynchronously - the common ENOENT shape on POSIX, and any
        // other deferred CreateProcess failure - is an 'error' event; left unlistened it
        // crashes the process. The capture is checked on every port poll, so the measure
        // rejects with the spawn's own error instead of stalling to the start timeout.
        // (A Windows failure of an unusable executable usually throws synchronously below,
        // which the try already rejects - the listener covers every other shape.)
        let spawnError = null;
        child.on('error', (err) => { spawnError = err; });
        const port = await readDebuggingPort(path.join(folder, 'DevToolsActivePort'), child, () => spawnError);
        socket = await openSocket(await findPageSocket(port));
        socket.addEventListener('message', receive);
        socket.addEventListener('close', () => failPending('the DevTools socket closed'));
        await send('Page.enable');
        await send('Runtime.enable');
        // No device-metrics override: the compensated window size is the whole mechanism.

        const url = pathToFileURL(mockPath).href;
        const tables = {};
        for (const state of states) {
            // The hash goes through URL, not string concatenation: URL encodes the state
            // the way the browser will, so a state with a space or a non-ASCII letter
            // still matches location.href and does not stall the navigation wait.
            const target = new URL(url);
            if (state !== '') target.hash = state;
            await navigate(target.href);
            const read = await evaluate(READER);
            if (!read || read.ok !== true) {
                throw new Error(`the mock's page failed the read: ${read && read.error ? read.error : 'no answer'}`);
            }
            if (read.viewport[0] !== width || read.viewport[1] !== height) {
                throw new Error('the layout viewport is '
                    + `${read.viewport[0]}x${read.viewport[1]}, not the ${width}x${height} asked for: `
                    + `the spawn used --window-size=${width + CHROME.width},${height + CHROME.height}, the `
                    + `window chrome this machine's Edge is measured to keep being ${CHROME.width} horizontal `
                    + `and ${CHROME.height} vertical pixels`);
            }
            if (read.layout[0] !== read.viewport[0] || read.layout[1] !== read.viewport[1]) {
                throw new Error('a scrollbar eats layout: the document lays out at '
                    + `${read.layout[0]}x${read.layout[1]} inside a ${read.viewport[0]}x${read.viewport[1]} `
                    + 'viewport, so every rect would be silently narrowed; hide the mock\'s scrollbars '
                    + 'or enlarge the viewport');
            }
            Object.defineProperty(tables, state, {
                value: read.entries, enumerable: true, writable: true, configurable: true,
            });
        }
        return { states: tables };
    } finally {
        await close();
    }
}

// ===========================================================================
// The port Edge wrote in DevToolsActivePort, polled until it is there or the deadline passes.
// GETSPAWNERROR answers the spawn's captured 'error' event, or null; when it answers an
// error the poll throws it immediately - the spawn failed, no port is ever coming.
async function readDebuggingPort(file, child, getSpawnError = () => null) {
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
        const spawnError = getSpawnError();
        if (spawnError !== null) throw spawnError;
        // A child that ended by a signal counts as gone too: without the signalCode arm a
        // signal-terminated Edge before DevToolsActivePort would stall here to the full
        // deadline while childExited elsewhere already knows better.
        if (child.exitCode !== null || child.signalCode !== null) {
            throw new Error(`Edge exited (${child.exitCode ?? child.signalCode}) before it opened its debugging port`);
        }
        let text = null;
        try {
            text = await fs.readFile(file, 'utf8');
        } catch {
            text = null;
        }
        if (text !== null) {
            const port = Number(text.split(/\r?\n/, 1)[0]);
            if (Number.isInteger(port) && port > 0) return port;
        }
        await sleep(POLL_MS);
    }
    throw new Error(`Edge did not write DevToolsActivePort within ${START_TIMEOUT_MS} ms`);
}

// ===========================================================================
// The webSocketDebuggerUrl of the entry of type 'page', from GET /json/list. The list holds
// background pages first, so the first entry is not the page.
async function findPageSocket(port) {
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
        try {
            const remaining = Math.max(1, deadline - Date.now());
            const answer = await fetch(`http://127.0.0.1:${port}/json/list`, {
                signal: AbortSignal.timeout(remaining),
            });
            if (answer.ok) {
                const list = await answer.json();
                const page = list.find((entry) => entry.type === 'page'
                    && typeof entry.webSocketDebuggerUrl === 'string' && entry.webSocketDebuggerUrl !== '');
                if (page) return page.webSocketDebuggerUrl;
            }
        } catch {
            // the endpoint is not up yet
        }
        await sleep(POLL_MS);
    }
    throw new Error(`no page entry answered on the debugging port within ${START_TIMEOUT_MS} ms`);
}

// ===========================================================================
// A WebSocket to URL, open and ready to send.
function openSocket(url) {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(url);
        const timer = setTimeout(() => {
            try {
                socket.close();
            } catch {
                // already closing
            }
            reject(new Error(`the DevTools socket did not open within ${START_TIMEOUT_MS} ms`));
        }, START_TIMEOUT_MS);
        socket.addEventListener('open', () => {
            clearTimeout(timer);
            resolve(socket);
        }, { once: true });
        socket.addEventListener('error', (event) => {
            clearTimeout(timer);
            reject(new Error(`the DevTools socket did not open: ${event.message ?? 'error'}`));
        }, { once: true });
    });
}

// ===========================================================================
// The process tree of PID, forced, when the browser did not stop on its own. CHILD is the
// child itself, for the non-Windows fallback where no tree kill exists and a hard kill of
// the browser process is all that can be done.
function killTree(pid, child = null) {
    if (process.platform !== 'win32') {
        try { child?.kill('SIGKILL'); } catch { /* the child is already gone */ }
        return Promise.resolve();
    }
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
    if (!systemRoot) return Promise.resolve();
    const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe');
    return new Promise((resolve) => {
        const killer = spawn(taskkill, ['/PID', String(pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
        });
        killer.once('error', () => resolve());
        killer.once('close', () => resolve());
    });
}

// ===========================================================================
// Waits a little; between two polls.
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

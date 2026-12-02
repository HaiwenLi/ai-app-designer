// One headless Edge, driven over the DevTools protocol (Task 12). The tests are the only place a
// page is exercised, and this is the only way they get at it: no package, no browser window, no
// fixed debugging port. Node 24's own WebSocket and fetch speak the protocol.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findEdge } from '../../tools/edge.mjs';

// The flags of the spike's headless runner that still apply, plus the throw-away profile, a port
// the system picks, and the blank page to start. `windowsHide` keeps a console from appearing.
const FLAGS = (folder) => [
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
    '--remote-debugging-port=0',
    'about:blank',
];

const START_TIMEOUT_MS = 10000;
const COMMAND_TIMEOUT_MS = 30000;
const POLL_MS = 25;
const MODIFIER_BITS = { alt: 1, ctrl: 2, meta: 4, shift: 8 };

// The named keys a test presses, by key name, with the browser's code and virtual key.
const NAMED_KEYS = {
    Escape: { code: 'Escape', virtualKey: 27 },
    Enter: { code: 'Enter', virtualKey: 13 },
    Backspace: { code: 'Backspace', virtualKey: 8 },
    Delete: { code: 'Delete', virtualKey: 46 },
    Tab: { code: 'Tab', virtualKey: 9 },
    ' ': { code: 'Space', virtualKey: 32 },
    ArrowLeft: { code: 'ArrowLeft', virtualKey: 37 },
    ArrowUp: { code: 'ArrowUp', virtualKey: 38 },
    ArrowRight: { code: 'ArrowRight', virtualKey: 39 },
    ArrowDown: { code: 'ArrowDown', virtualKey: 40 },
    Home: { code: 'Home', virtualKey: 36 },
    End: { code: 'End', virtualKey: 35 },
    PageUp: { code: 'PageUp', virtualKey: 33 },
    PageDown: { code: 'PageDown', virtualKey: 34 },
};

/**
 * PAGE = await launchEdge({ width = 1600, height = 1000, env = process.env }) starts one headless
 * Edge with a fresh profile folder under os.tmpdir(), connects to the socket of its `page` entry,
 * sets the viewport to WIDTH x HEIGHT at scale 1, and answers PAGE:
 *
 *   viewport(): Promise<[number, number]>       the page's inner size, in CSS pixels
 *   navigate(url)                               Page.navigate, and waits for that document to load
 *   dialog(accept)                              Page.handleJavaScriptDialog - answers a dialog the
 *                                               page opened (a beforeunload prompt holds the
 *                                               navigation until it is answered); false when no
 *                                               dialog is open
 *   waitFor(expression, timeoutMs = 10000)      retries the expression until it answers truthy
 *   evaluate(expression): Promise<any>          Runtime.evaluate, promises awaited, by value
 *   box(selector): Promise<{ x, y, w, h }>      getBoundingClientRect, in viewport CSS pixels
 *   text(selector): Promise<string>             textContent, trimmed
 *   click(x, y, { modifiers = [] })             a trusted left click; 'ctrl', 'shift', 'alt'
 *   wheel(x, y, deltaY, { modifiers = [] })     a trusted wheel event - Input.dispatchMouseEvent
 *                                               of type mouseWheel - with the modifiers of click
 *   drag(x0, y0, x1, y1, { steps = 8, paceMs = 0 })  a trusted left drag in STEPS moves, PACE_MS
 *                                                    between two moves (0: as fast as the
 *                                                    protocol takes them)
 *   key(key, { modifiers = [] })                'ArrowLeft', 'Escape', 's', ...
 *   screenshot(clip?): Promise<Uint8Array>      a PNG of the viewport; with a
 *                                               { x, y, w, h } clip, of that rectangle
 *                                               alone, which may reach past the viewport
 *   close(): Promise<void>                      kills Edge and removes the profile folder
 *
 * ENV is what findEdge reads, so a test can name a folder that does not exist.
 *
 * The debugging port is 0, so the system picks it; the port and the browser's address are read
 * from DevToolsActivePort in the profile folder, and the page's socket is the webSocketDebuggerUrl
 * of the entry whose type is 'page' - the list holds background pages first. Every wait has a
 * bound, the opening of the socket and the fetch of the list no less than the rest. close() is
 * idempotent and is also run when launchEdge itself fails - before the profile folder is made, at
 * findEdge, at spawn, or at any wait after: after it, no Edge is running and the folder is gone.
 */
export async function launchEdge({ width = 1600, height = 1000, env = process.env } = {}) {
    let folder = null;
    let child = null;
    let spawnError = null;
    let stderr = '';
    let socket = null;
    let closed = false;
    let lastId = 0;
    const pending = new Map();

    // --- the protocol ----------------------------------------------------------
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

    // --- one round trip of the page ---------------------------------------------
    async function evaluate(expression) {
        const result = await send('Runtime.evaluate', {
            expression,
            returnByValue: true,
            awaitPromise: true,
            userGesture: true,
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

    // The answer to a dialog the page opened - the beforeunload prompt of a page with pending
    // edits among them: the prompt holds the navigation until it is answered, so a navigate to
    // a guarded page stalls until the test answers it through here. ACCEPT is what the answer
    // would be (true accepts leaving). False when no dialog is open, so that a caller may
    // answer blind; the command error is turned into that answer.
    async function dialog(accept) {
        try {
            await send('Page.handleJavaScriptDialog', { accept });
            return true;
        } catch {
            return false;
        }
    }

    async function viewport() {
        const size = await evaluate('[window.innerWidth, window.innerHeight]');
        return [size[0], size[1]];
    }

    async function box(selector) {
        const rect = await evaluate(`(() => {
            const element = document.querySelector(${JSON.stringify(selector)});
            if (element === null) return null;
            const r = element.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
        })()`);
        if (rect === null) throw new Error(`no element matches ${JSON.stringify(selector)}`);
        return rect;
    }

    async function text(selector) {
        const value = await evaluate(`(() => {
            const element = document.querySelector(${JSON.stringify(selector)});
            return element === null ? null : element.textContent;
        })()`);
        if (value === null) throw new Error(`no element matches ${JSON.stringify(selector)}`);
        return value.trim();
    }

    async function click(x, y, { modifiers = [] } = {}) {
        const bits = modifierBits(modifiers);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers: bits });
        await send('Input.dispatchMouseEvent', {
            type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1, modifiers: bits,
        });
        await send('Input.dispatchMouseEvent', {
            type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1, modifiers: bits,
        });
    }

    // A trusted wheel event at X, Y, as click's modifiers name them. A deltaY of -120 is one
    // step of the wheel up, 120 one step down, as the page's Ctrl handler reads them. deltaX
    // goes with it: the protocol refuses a mouseWheel event without both. The compositor
    // applies a wheel's scroll asynchronously - the dispatch returns first, and a scrollTop
    // read taken immediately after races it - so the call awaits two animation frames: the
    // scroll has landed when wheel() returns.
    async function wheel(x, y, deltaY, { modifiers = [] } = {}) {
        await send('Input.dispatchMouseEvent', {
            type: 'mouseWheel', x, y, deltaX: 0, deltaY, modifiers: modifierBits(modifiers),
        });
        await evaluate('new Promise((resolve) => requestAnimationFrame(() => ' +
            'requestAnimationFrame(resolve)))');
    }

    async function drag(x0, y0, x1, y1, { steps = 8, paceMs = 0 } = {}) {
        const count = Math.max(1, Math.trunc(steps));
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 });
        await send('Input.dispatchMouseEvent', {
            type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1,
        });
        for (let step = 1; step <= count; step += 1) {
            const x = x0 + ((x1 - x0) * step) / count;
            const y = y0 + ((y1 - y0) * step) / count;
            await send('Input.dispatchMouseEvent', {
                type: 'mouseMoved', x, y, button: 'left', buttons: 1,
            });
            // A pace between the moves, so a test can stretch a drag across a real window of
            // time (Task 35's fps reads the frames of about one second of dragging); 0 delivers
            // the moves as fast as the protocol takes them.
            if (paceMs > 0 && step < count) await sleep(paceMs);
        }
        await send('Input.dispatchMouseEvent', {
            type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1,
        });
    }

    async function key(name, { modifiers = [] } = {}) {
        const bits = modifierBits(modifiers);
        const named = NAMED_KEYS[name];
        const printable = name.length === 1;
        const code = named ? named.code : printable ? printableCode(name) : name;
        const virtualKey = named ? named.virtualKey : printable ? name.toUpperCase().charCodeAt(0) : 0;
        const text = printable && (bits & (MODIFIER_BITS.alt | MODIFIER_BITS.ctrl | MODIFIER_BITS.meta)) === 0
            ? name
            : undefined;
        const common = {
            key: name,
            code,
            windowsVirtualKeyCode: virtualKey,
            nativeVirtualKeyCode: virtualKey,
            modifiers: bits,
        };
        await send('Input.dispatchKeyEvent', text === undefined
            ? { type: 'rawKeyDown', ...common }
            : { type: 'keyDown', ...common, text });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
    }

    // Without CLIP: a PNG of the whole viewport, as the launch sized it. With CLIP
    // ({ x, y, w, h } in CSS pixels): a PNG of that rectangle alone - the surface is laid
    // out again past the viewport, so a clip may reach below the fold (the reference build
    // of Task 31 crops the mock's chrome this way).
    async function screenshot(clip) {
        const rect = clip === undefined
            ? { x: 0, y: 0, width, height }
            : { x: clip.x, y: clip.y, width: clip.w, height: clip.h };
        const result = await send('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
            captureBeyondViewport: clip === undefined ? false : true,
            clip: { ...rect, scale: 1 },
        });
        return new Uint8Array(Buffer.from(result.data, 'base64'));
    }

    // --- shutting down -----------------------------------------------------------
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

    async function stopChild() {
        if (child === null || child.pid === undefined || child.exitCode !== null) return;
        child.kill();
        if (await waitForExit(3000)) {
            await sleep(200);         // let the children of the browser go too
            return;
        }
        await killTree(child.pid);
        await waitForExit(3000);
    }

    function waitForExit(timeoutMs) {
        if (child.exitCode !== null) return Promise.resolve(true);
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(child.exitCode !== null), timeoutMs);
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
                if (attempt === 49) throw err;
                await sleep(100);
            }
        }
    }

    // --- start ---------------------------------------------------------------
    try {
        folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-app-designer-edge-'));
        child = spawn(findEdge(env), FLAGS(folder), {
            windowsHide: true,
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        child.once('error', (err) => { spawnError = err; });
        child.stderr?.setEncoding('utf8');
        child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
        const port = await readDebuggingPort(path.join(folder, 'DevToolsActivePort'), child,
            () => stderr, () => spawnError);
        const socketUrl = await findPageSocket(port);
        socket = await openSocket(socketUrl);
        socket.addEventListener('message', receive);
        socket.addEventListener('close', () => failPending('the DevTools socket closed'));
        await send('Page.enable');
        await send('Runtime.enable');
        await send('Emulation.setDeviceMetricsOverride', {
            width, height, deviceScaleFactor: 1, mobile: false,
        });
        return { viewport, navigate, dialog, waitFor, evaluate, box, text, click, wheel, drag, key, screenshot, close };
    } catch (err) {
        await close();
        throw err;
    }
}

// ===========================================================================
// The port Edge wrote in DevToolsActivePort, polled until it is there or the deadline passes.
async function readDebuggingPort(file, child, stderrOf, failureOf) {
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
        const failure = failureOf();
        if (failure !== null) {
            throw new Error(`Edge could not be started: ${failure.message}`);
        }
        if (child.exitCode !== null) {
            throw new Error(`Edge exited with code ${child.exitCode} before it opened its debugging port`
                + (stderrOf() === '' ? '' : `: ${stderrOf()}`));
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
// The bit field CDP takes for the modifiers of a trusted input event.
function modifierBits(modifiers) {
    let bits = 0;
    for (const modifier of modifiers) bits |= MODIFIER_BITS[String(modifier).toLowerCase()] ?? 0;
    return bits;
}

// The code of a one-character key, as a keyboard event reports it.
function printableCode(character) {
    if (/[a-z]/i.test(character)) return `Key${character.toUpperCase()}`;
    if (/[0-9]/.test(character)) return `Digit${character}`;
    return character;
}

// ===========================================================================
// The process tree of PID, forced, when the browser did not stop on its own.
function killTree(pid) {
    return new Promise((resolve) => {
        const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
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

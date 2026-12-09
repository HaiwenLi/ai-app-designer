// The local server of the tool (Task 10): one HTTP server on 127.0.0.1, the only way the page
// reaches a file. It reads and writes only the .m files it opened itself, by an absolute path, and
// nothing here evaluates text that came from a file.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readAppSource } from '../core/readAppSource.mjs';
import { fingerprint } from '../core/fingerprint.mjs';
import { parseComponents } from '../core/parseComponents.mjs';
import { validateSave } from '../core/validateSave.mjs';
import { generateApp, planFromRects } from '../core/mockImport.mjs';
import { measureMock } from './measureMock.mjs';
import { saveAppFile } from './save.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const webFolder = path.join(root, 'src', 'web');
const coreFolder = path.join(root, 'src', 'core');
const dialogScript = path.join(root, 'src', 'server', 'dialog.ps1');

// The largest request body a call may carry. An app file of the owner's is tens of kilobytes; the
// limit only keeps a runaway client from exhausting the server's memory.
const MAX_BODY = 64 * 1024 * 1024;

// The content type of the static files, by extension. Anything else is served as bytes.
const CONTENT_TYPES = {
    '.mjs': 'text/javascript',
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
};

/**
 * SERVER = startServer({ port = 0, token = <24 random bytes in hex>, stateFile = null,
 * dialogScript = null }) starts the local server and answers when it is listening on
 * 127.0.0.1. SERVER is `{ port, token, origin, close() }`: the port it got (0 asks the system
 * for a free one), the token every API call must send, 'http://127.0.0.1:<port>' for the page,
 * and close(), which stops the server and removes the state file. With a stateFile the server
 * writes `{ port, token, pid, startedAt }` there at start, restricts the ACL so Users and
 * Everyone cannot read it, and removes it in close(); the launcher (Task 11) reads it. Nothing
 * is written to the file system otherwise. A dialogScript
 * names a stand-in for the native dialog script, for tests: it is started the same way, and a
 * test's stub answers a fixed path without showing anything.
 *
 * The token travels in the header x-designer-token. A call of the API without it is answered
 * `403 { code: 'NoToken' }` and nothing else happens; only the static files are answered
 * without it. Every API answer is JSON.
 *
 *   GET  /api/health                 200 { ok: true, pid }                   (with the token)
 *   POST /api/open   { path }        200 { id, name, size, sha256, bytes }   (bytes in base64)
 *                                    400 { code: 'NotAFile' }   not absolute, not ending .m, not a file
 *                                    415 { code: 'NotUtf8' }
 *                                    422 { code: 'SourceHasSyntaxError', line }
 *                                    403 { code: 'NotTheLauncher' }   the call carries an Origin header
 *   GET  /api/file/:id               the answer of open, read again, under the same id
 *   GET  /api/file/:id/stat          200 { sha256, size, mtimeMs } / 404 { code: 'NotFound' }
 *   POST /api/file/:id/save { bytes, expectedSha256 }
 *                                    400 { code: 'BadBytes' }   bytes is empty, or not base64 text
 *                                        that decodes and encodes back to itself; nothing is touched
 *                                    200 { ok: true, sha256, backupPath, savedAt }
 *                                    409 { code: 'FileChanged' }
 *                                    500 { code: 'SaveFailed', step, message }
 *   POST /api/dialog                 200 { path, ticket }                 the save mode (Task 38)
 *                                        and the import mode (Task 10): the path the owner
 *                                        chose, plus a one-shot ticket /api/new and
 *                                        /api/import will accept. The write and the
 *                                        registration stay on those routes.
 *                                    200 { path, file }                  the open mode, the file
 *                                        read and registered
 *                                    200 { path: null }                  the dialog was cancelled
 *                                    200 { path, error }                 the open mode's answer the
 *                                        tool cannot open
 *   POST /api/new    { ticket, bytes } 200 the open answer of the file it wrote (Task 38)
 *                                    400 { code: 'NoTicket' }               no ticket in the body
 *                                    400 { code: 'BadTicket' }              unknown, spent, expired,
 *                                        or a ticket the save-mode dialog did not issue
 *                                    400 { code: 'NotAbsolute' }            the ticket's path is not
 *                                        absolute
 *                                    400 { code: 'BadBytes' }               bytes is not base64 text
 *                                    400 { code: 'SourceHasSyntaxError', line }
 *                                    400 { code: 'ClassMismatch' }          the base name is not the
 *                                        bytes' class name (the .m extension either case)
 *                                    409 { code: 'Exists' }                 the file exists; nothing
 *                                        is written (wx, so a race cannot overwrite)
 *                                    415 { code: 'NotUtf8' }
 *                                    500 { code: 'WriteFailed' }
 *   POST /api/import { ticket, states? }
 *                                    200 { path, file, report }   the generated app (Task 10,
 *                                        design 7.1a): the mock is read read-only, measured
 *                                        (measureMock), planned and generated
 *                                        (planFromRects + generateApp), gated by validateSave,
 *                                        and only then written beside the mock as
 *                                        <className>.m - never over an existing file - and
 *                                        registered the way an open registers it. report is the
 *                                        plan's generation report (D8), which the page shows
 *                                        once and keeps nowhere. STATES, when given, names the
 *                                        mock's states to measure; when absent they are read
 *                                        from the mock's own uitab names - a mock without
 *                                        tabs measures once, with no hash
 *                                    200 { path: null, error: { code: 'Exists' } }   the
 *                                        target exists; nothing is written
 *                                    200 { path: null, error: { code: 'ImportFailed',
 *                                        message } }   the read, the measure, the plan, the
 *                                        gate or the write failed
 *                                    400 { code: 'NoTicket' }    no ticket in the body
 *                                    400 { code: 'BadTicket' }   unknown, spent, expired, or
 *                                        not an import-mode ticket
 *                                    400 { code: 'NotAbsolute' }   the ticket's path is not absolute
 *                                    400 { code: 'BadRequest' }   the body is not
 *                                        { ticket, states? } with a non-empty string state
 *                                        each
 *   GET  /, /<file>, /core/<file>    the static files: src/web/index.html for /, a file directly
 *                                    under src/web/ for /<file>, a file directly under src/core/
 *                                    for /core/<file>. Nothing below those two folders and no '..'
 *                                    is served; anything else is 404. Every static answer is
 *                                    Cache-Control: no-store, so a page never runs a stale module.
 *
 * The rule of /api/open (spec 9.1): the page cannot make the server touch a path the server did
 * not open itself. A page's POST always carries an Origin header and Node's fetch - the caller the
 * launcher uses - never does, so a call that carries one is answered 403 NotTheLauncher BEFORE its
 * body is read, and nothing is registered. The page's way to a path is /api/dialog, where the
 * server takes the path from the dialog the owner answered.
 *
 * The server remembers, for each id, the path and the bytes it last handed out (at open, at a
 * read, at a save). A save whose expectedSha256 is not the hash of those bytes is 409 FileChanged:
 * the page works on a view the server does not know. Otherwise it calls saveAppFile({ path, bytes },
 * newBytes), and the answer's sha256 is the hash of the bytes in the file afterwards.
 *
 * Ids are f1, f2, ... in the order the server registers a file - opaque strings a URL fragment can
 * carry. Opening a path again makes a new id. A save's bytes travel in base64, as open's do.
 *
 * Errors:
 *   StartFailed   the port cannot be bound, or the state file cannot be written; the server is
 *                 closed again before the error is thrown. With a stateFile the server
 *                 writes `{ port, token, pid, startedAt }` to a temporary beside it,
 *                 restricts the temporary's ACL so Users and Everyone cannot read it, and
 *                 only then renames it over the state file's path - the file the launcher
 *                 reads never sits there unrestricted - and removes it in close().
 *   BadHost       the Host header is not 127.0.0.1 (with or without this port) or [::1]; 403
 *                 before the token is read. InternalError is 500 { code } with no message.
 *
 * See also readAppSource, fingerprint, saveAppFile.
 */
export async function startServer({
    port = 0,
    token = crypto.randomBytes(24).toString('hex'),
    stateFile = null,
    dialogScript: dialogScriptOption = null,
} = {}) {
    // The token is the only thing gating every API route: an empty one matched the
    // missing-header check (String(undefined) === ''), authenticating every anonymous
    // call. Refuse a token that is not a non-empty string; there is no minimum length -
    // any non-empty token is a legal choice (random production tokens are 48 hex).
    if (typeof token !== 'string' || token === '') {
        throw new Error('startServer requires a token that is a non-empty string');
    }
    const files = new Map();
    let nextId = 1;
    // One-shot tickets the save/import dialog issues. A token holder cannot name a create
    // path: /api/new and /api/import take only a ticket this map still holds, matching mode,
    // not yet expired. Consumed on first use, even when the write later refuses.
    const tickets = new Map();
    const TICKET_TTL_MS = 5 * 60 * 1000;
    // The dialog script a /api/dialog ask starts: the real one, or the stand-in a test named.
    const script = dialogScriptOption ?? dialogScript;

    function issueTicket(chosen, mode) {
        // The walk prunes the tickets it passes that have expired: without it every
        // issued-but-never-redeemed ticket sat in the map for the server's whole life.
        const now = Date.now();
        for (const [key, row] of tickets) {
            if (now > row.expiresAt) tickets.delete(key);
        }
        const ticket = crypto.randomBytes(24).toString('hex');
        tickets.set(ticket, { path: chosen, mode, expiresAt: now + TICKET_TTL_MS });
        return ticket;
    }

    function takeTicket(ticket, mode) {
        if (typeof ticket !== 'string' || ticket === '') return { error: 'NoTicket' };
        const row = tickets.get(ticket);
        if (!row) return { error: 'BadTicket' };
        tickets.delete(ticket);
        if (row.mode !== mode || Date.now() > row.expiresAt) return { error: 'BadTicket' };
        return { path: row.path };
    }

    // --- reading a path the server may open ------------------------------------
    async function readOpened(filePath) {
        const notAFile = { error: { status: 400, body: { code: 'NotAFile' } } };
        if (typeof filePath !== 'string' || filePath === '' || !path.isAbsolute(filePath)
                || path.extname(filePath).toLowerCase() !== '.m') {
            return notAFile;
        }
        const resolved = path.resolve(filePath);
        let info;
        try {
            info = await fs.stat(resolved);
        } catch {
            return notAFile;
        }
        if (!info.isFile()) return notAFile;
        let bytes;
        try {
            bytes = await fs.readFile(resolved);
        } catch {
            return notAFile;
        }
        try {
            readAppSource(bytes, resolved);
        } catch (err) {
            if (err.code === 'SourceNotUtf8') {
                return { error: { status: 415, body: { code: 'NotUtf8' } } };
            }
            if (err.code === 'SourceHasSyntaxError') {
                return { error: { status: 422, body: { code: 'SourceHasSyntaxError', line: err.line } } };
            }
            throw err;
        }
        return { path: resolved, bytes };
    }

    // Register an opened file under the next id and answer both. The entry also carries the
    // key its saves serialize through: the file's realpath, not the caller's spelling. Two
    // opens of one file under two casings (or two drive-letter spellings) resolve to one
    // file, and their overlapping saves must take turns through one queue - path.resolve
    // keeps the casing the caller used, so it cannot be the key. A realpath failure is
    // exotic for a file that was just opened and read; its resolved spelling stands in.
    async function register(opened) {
        let queueKey;
        try {
            queueKey = await fs.realpath(opened.path);
        } catch {
            queueKey = opened.path;
        }
        const entry = { path: opened.path, queueKey, bytes: opened.bytes, sha256: await fingerprint(opened.bytes) };
        const id = `f${nextId}`;
        nextId += 1;
        files.set(id, entry);
        return { id, entry };
    }

    // The answer of open, for an entry the server remembers. The absolute path stands in the
    // answer, so that the page can keep a journal of the pending edits under the key the file
    // has on disk (design 9.10) - the launcher's open, the page's read by id and the dialog's
    // answer alike.
    function openAnswer(id, entry) {
        return {
            id,
            name: path.basename(entry.path),
            path: entry.path,
            size: entry.bytes.length,
            sha256: entry.sha256,
            bytes: Buffer.from(entry.bytes).toString('base64'),
        };
    }

    // --- one request ------------------------------------------------------------
    async function handle(req, res) {
        if (!hostIsLoopback(req)) return sendJson(res, 403, { code: 'BadHost' });
        let rawSegments;
        try {
            // The URL constructor inside the try: a request target it refuses is a bad
            // request, the same answer as a segment decodeURIComponent refuses.
            rawSegments = new URL(req.url, 'http://127.0.0.1').pathname.split('/');
        } catch {
            return sendJson(res, 400, { code: 'BadRequest' });
        }
        // The segments decode AFTER the split: an encoded %2F stays inside its segment and
        // cannot become a route boundary. A segment the decode refuses is a bad request.
        let seg;
        try {
            seg = rawSegments.filter((part) => part !== '').map((part) => decodeURIComponent(part));
        } catch {
            return sendJson(res, 400, { code: 'BadRequest' });
        }

        // --- the token ----------------------------------------------------------
        const isApi = seg[0] === 'api';
        if (isApi && !tokenMatches(req.headers['x-designer-token'], token)) {
            return sendJson(res, 403, { code: 'NoToken' });
        }

        if (isApi && seg.length === 2 && seg[1] === 'health') return routeHealth(req, res);
        if (isApi && req.method === 'POST' && seg.length === 2 && seg[1] === 'open') return routeOpen(req, res, seg);
        if (isApi && req.method === 'GET' && seg.length === 3 && seg[1] === 'file') return routeFileGet(req, res, seg);
        if (isApi && req.method === 'GET' && seg.length === 4 && seg[1] === 'file' && seg[3] === 'stat') return routeFileStat(req, res, seg);
        if (isApi && req.method === 'POST' && seg.length === 4 && seg[1] === 'file' && seg[3] === 'save') return routeFileSave(req, res, seg);
        if (isApi && req.method === 'POST' && seg.length === 2 && seg[1] === 'dialog') return routeDialog(req, res, seg);
        if (isApi && req.method === 'POST' && seg.length === 2 && seg[1] === 'new') return routeNew(req, res, seg);
        if (isApi && req.method === 'POST' && seg.length === 2 && seg[1] === 'import') return routeImport(req, res, seg);
        if (isApi) return notFound(res);
        return routeStatic(req, res, seg);
    }

    // --- GET /api/health --------------------------------------------------------
    async function routeHealth(req, res) {
        if (req.method !== 'GET') return notFound(res);
        return sendJson(res, 200, { ok: true, pid: process.pid });
    }

    // --- POST /api/open ------------------------------------------------------
    async function routeOpen(req, res, seg) {
        // The launcher's call alone: a page's call carries an Origin header, and the body is
        // not read for it. Nothing is registered.
        if (req.headers.origin !== undefined) {
            return sendJson(res, 403, { code: 'NotTheLauncher' });
        }
        const body = await readJson(req);
        const opened = await readOpened(body !== null && typeof body === 'object' ? body.path : undefined);
        if (opened.error) return sendJson(res, opened.error.status, opened.error.body);
        const { id, entry } = await register(opened);
        return sendJson(res, 200, openAnswer(id, entry));
    }

    // --- GET /api/file/:id -----------------------------------------------------
    async function routeFileGet(req, res, seg) {
        const entry = files.get(seg[2]);
        if (!entry) return notFound(res);
        const opened = await readOpened(entry.path);
        if (opened.error) {
            if (opened.error.body.code === 'NotAFile') return notFound(res);
            return sendJson(res, opened.error.status, opened.error.body);
        }
        await refreshEntry(entry, opened);
        return sendJson(res, 200, openAnswer(seg[2], entry));
    }

    // --- GET /api/file/:id/stat ------------------------------------------------
    async function routeFileStat(req, res, seg) {
        const entry = files.get(seg[2]);
        if (!entry) return notFound(res);
        let bytes;
        let info;
        try {
            info = await fs.stat(entry.path);
            bytes = await fs.readFile(entry.path);
        } catch {
            return notFound(res);
        }
        if (!info.isFile()) return notFound(res);
        return sendJson(res, 200, {
            sha256: await fingerprint(bytes),
            size: bytes.length,
            mtimeMs: info.mtimeMs,
        });
    }

    // --- POST /api/file/:id/save -----------------------------------------------
    // One save of one path at a time: the sha check, the replace and the entry update are
    // one critical section, so of two overlapping saves of a path the later answers
    // FileChanged - it sees the entry the first save left, or (a second entry of the same
    // path, two tabs of one file) the disk the first save renamed - and a save that
    // answered ok is the bytes on the disk, or the backup a later ok save took. The GET
    // route refreshes an entry's bytes and hash outside this section (its own
    // pre-existing shape): the disk compare inside every save stays the backstop, so the
    // worst interleave leaves an entry stale against the disk and the next save answers
    // FileChanged until the page reloads - never a wrong write.
    const saveQueues = new Map();    // a file's realpath -> the tail promise of its saves in flight
    async function routeFileSave(req, res, seg) {
        const entry = files.get(seg[2]);
        if (!entry) return notFound(res);
        const body = await readJson(req);
        if (body === null || typeof body.bytes !== 'string' || typeof body.expectedSha256 !== 'string') {
            throw badRequest();
        }
        if (!isBase64Text(body.bytes)) return sendJson(res, 400, { code: 'BadBytes' });
        const newBytes = Buffer.from(body.bytes, 'base64');
        const run = async () => {
            if (body.expectedSha256 !== entry.sha256) {
                return sendJson(res, 409, { code: 'FileChanged' });
            }
            const result = await saveAppFile({ path: entry.path, bytes: entry.bytes }, newBytes);
            if (!result.ok) {
                if (result.code === 'FileChanged') return sendJson(res, 409, { code: 'FileChanged' });
                return sendJson(res, 500, {
                    code: 'SaveFailed',
                    step: result.step,
                    message: result.message,
                });
            }
            entry.bytes = newBytes;
            entry.sha256 = result.sha256;
            return sendJson(res, 200, {
                ok: true,
                sha256: result.sha256,
                backupPath: result.backupPath,
                savedAt: new Date().toISOString(),
            });
        };
        const tail = saveQueues.get(entry.queueKey) ?? Promise.resolve();
        const mine = tail.then(run, run);
        const settled = mine.then(() => {}, () => {});
        saveQueues.set(entry.queueKey, settled);
        try {
            await mine;
        } finally {
            // This entry stands in the map only while it is the queue's end: once it has settled
            // and no later save chained behind it, the key goes, so one quiet file leaves no
            // entry behind for the server whole life. The finally keeps a save that threw -
            // the await rejects and routeFileSave errors out - from leaving the key behind too.
            if (saveQueues.get(entry.queueKey) === settled) saveQueues.delete(entry.queueKey);
        }
    }

    // --- POST /api/dialog --------------------------------------------------------
    async function routeDialog(req, res, seg) {
        // An empty body is the open ask the page has always made; { mode: 'save' } asks for
        // the SaveFileDialog the New flow of Task 38 takes, { mode: 'import' } for the mock
        // ask the import of Task 10 takes.
        const body = await readJson(req);
        const mode = body !== null && typeof body === 'object'
                && (body.mode === 'save' || body.mode === 'import')
            ? body.mode : 'open';
        const chosen = await showDialog(mode, script);
        if (chosen === null) return sendJson(res, 200, { path: null });
        if (mode !== 'open') {
            // The save/import answer is the path plus a one-shot ticket: there is nothing
            // to read and nothing to register yet - the write and the registration are
            // POST /api/new's and POST /api/import's. A fresh path is answered as it is
            // and a refused one at the writer. The ticket is the only way those writers
            // will accept this path.
            return sendJson(res, 200, { path: chosen, ticket: issueTicket(chosen, mode) });
        }
        const opened = await readOpened(chosen);
        if (opened.error) return sendJson(res, 200, { path: chosen, error: opened.error.body });
        const { id, entry } = await register(opened);
        return sendJson(res, 200, { path: chosen, file: openAnswer(id, entry) });
    }

    // --- POST /api/new -----------------------------------------------------------
    // The write a New file takes (Task 38, design 7.7): the page sends the ticket the
    // save-mode dialog answered and the skeleton template's bytes. New only ever creates a
    // file: an existing file is refused with nothing written (wx), and a path whose base
    // name is not the bytes' class name is refused too. Otherwise the file is written and
    // registered the way an open registers it, and the open answer goes back. A free path
    // in the body is ignored: the path comes from the ticket.
    async function routeNew(req, res, seg) {
        const body = await readJson(req);
        if (body === null || typeof body !== 'object' || typeof body.bytes !== 'string') {
            throw badRequest();
        }
        const taken = takeTicket(body.ticket, 'save');
        if (taken.error) return sendJson(res, 400, { code: taken.error });
        if (!isBase64Text(body.bytes)) return sendJson(res, 400, { code: 'BadBytes' });
        // A relative path would resolve against the server's working directory; the dialog
        // only ever answers an absolute path, and a ticket that somehow does not is refused
        // the same way a free relative path used to be.
        if (!path.isAbsolute(taken.path)) return sendJson(res, 400, { code: 'NotAbsolute' });
        const resolved = path.resolve(taken.path);
        const content = Buffer.from(body.bytes, 'base64');
        let src;
        try {
            src = readAppSource(new Uint8Array(content), resolved);
        } catch (err) {
            if (err?.code === 'SourceNotUtf8') return sendJson(res, 415, { code: 'NotUtf8' });
            if (err?.code === 'SourceHasSyntaxError') {
                return sendJson(res, 400, {
                    code: 'SourceHasSyntaxError',
                    line: Number.isInteger(err.line) ? err.line : undefined,
                });
            }
            throw err;
        }
        // The base name must be the bytes' class name; the extension is checked without its
        // case, the way readOpened spells it, so a dialog answer of .M is not refused.
        const base = path.basename(resolved);
        const ext = path.extname(base);
        if (ext.toLowerCase() !== '.m'
                || base.slice(0, base.length - ext.length) !== src.className) {
            return sendJson(res, 400, { code: 'ClassMismatch' });
        }
        try {
            await fs.writeFile(resolved, content, { flag: 'wx' });
        } catch (err) {
            if (err !== null && typeof err === 'object' && err.code === 'EEXIST') {
                return sendJson(res, 409, { code: 'Exists' });
            }
            return sendJson(res, 500, { code: 'WriteFailed' });
        }
        const { id, entry } = await register({ path: resolved, bytes: new Uint8Array(content) });
        return sendJson(res, 200, openAnswer(id, entry));
    }

    // --- POST /api/import ----------------------------------------------------------
    // The import a mock takes (Task 10, design 7.1a): the dialog's import mode answered a
    // ticket, and this route does the rest of the pipeline in one order - read the mock
    // read-only, measure it, plan and generate, gate the generated text, and only then
    // write - so a refusal anywhere leaves nothing on disk. The target is the generated
    // app's own name beside the mock; an existing file is refused outright, the way New
    // refuses one: the import never overwrites (wx). The states to measure are the call's
    // or, absent, read-only from the mock's own uitab names; the refusals travel the open
    // mode's error channel - { path: null, error } at 200 - so the page says why. A free
    // mockPath in the body is ignored: the path comes from the ticket.
    async function routeImport(req, res, seg) {
        const body = await readJson(req);
        if (body === null || typeof body !== 'object') {
            throw badRequest();
        }
        if (body.states !== undefined
                && (!Array.isArray(body.states) || body.states.length === 0
                    || !body.states.every((state) => typeof state === 'string' && state !== ''))) {
            throw badRequest();
        }
        const taken = takeTicket(body.ticket, 'import');
        if (taken.error) return sendJson(res, 400, { code: taken.error });
        // A relative path would resolve against the server's working directory; the dialog
        // only ever answers an absolute path.
        if (!path.isAbsolute(taken.path)) return sendJson(res, 400, { code: 'NotAbsolute' });
        const refuse = (message) => sendJson(res, 200, {
            path: null,
            error: { code: 'ImportFailed', message },
        });
        const mockPath = path.resolve(taken.path);
        if (path.extname(mockPath).toLowerCase() !== '.html') {
            return refuse('the mock must be an .html file');
        }
        let mockBytes;
        try {
            mockBytes = await fs.readFile(mockPath);
        } catch {
            return refuse('the mock file does not exist or cannot be read');
        }
        const states = body.states ?? statesOfMock(mockBytes);
        let tables;
        try {
            tables = await measureMock(mockPath, states);
        } catch (err) {
            console.error(`import measure failed: ${messageOf(err)}`);
            return refuse('the mock could not be measured');
        }
        let plan;
        try {
            plan = planFromRects(tables, path.basename(mockPath, path.extname(mockPath)));
        } catch (err) {
            console.error(`import plan failed: ${messageOf(err)}`);
            return refuse('the mock could not be planned');
        }
        const target = importTarget(mockPath, plan.className);
        if (target === null) throw badRequest();
        const content = Buffer.from(generateApp(plan), 'utf8');
        let src;
        try {
            src = readAppSource(new Uint8Array(content), target);
        } catch (err) {
            console.error(`import generate failed: ${messageOf(err)}`);
            return refuse('the generated app could not be read');
        }
        // The one save path: the generated file is gated exactly as a save of it would be -
        // the model of its own text against its own bytes, no pending operations.
        const gate = validateSave(parseComponents(src), [], new Uint8Array(content));
        if (!gate.ok) {
            return refuse(`the save gate refused the generated app: `
                + `${gate.problems[0]?.message ?? 'no reason given'}`);
        }
        try {
            await fs.writeFile(target, content, { flag: 'wx' });
        } catch (err) {
            if (err !== null && typeof err === 'object' && err.code === 'EEXIST') {
                return sendJson(res, 200, { path: null, error: { code: 'Exists' } });
            }
            return refuse('the generated app could not be written');
        }
        const { id, entry } = await register({ path: target, bytes: new Uint8Array(content) });
        return sendJson(res, 200, { path: target, file: openAnswer(id, entry), report: plan.report });
    }

    // --- the static files ------------------------------------------------------
    async function routeStatic(req, res, seg) {
        if (req.method !== 'GET') return notFound(res);
        const file = staticFileFor(seg);
        if (file === null) return notFound(res);
        let bytes;
        try {
            bytes = await fs.readFile(file);
        } catch {
            return notFound(res);
        }
        res.writeHead(200, {
            'Content-Type': contentTypeOf(file),
            'Cache-Control': 'no-store',
        });
        res.end(bytes);
    }

    const server = http.createServer((req, res) => {
        handle(req, res).catch((err) => {
            if (res.headersSent) {
                res.destroy();
                return;
            }
            if (err !== null && typeof err === 'object' && err.code === 'BadRequest') {
                sendJson(res, 400, { code: 'BadRequest' });
                return;
            }
            console.error(`InternalError: ${messageOf(err)}`);
            sendJson(res, 500, { code: 'InternalError' });
        });
    });

    await new Promise((resolve, reject) => {
        const onError = (err) => {
            server.off('listening', onListening);
            reject(Object.assign(
                new Error(`the port ${port} cannot be bound: ${messageOf(err)}`, { cause: err }),
                { code: 'StartFailed' }));
        };
        const onListening = () => {
            server.off('error', onError);
            resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, '127.0.0.1');
    });

    const actualPort = server.address().port;
    const origin = `http://127.0.0.1:${actualPort}`;

    if (stateFile !== null) {
        // The file never appears at its path unrestricted: the state is written to a
        // temporary beside the target, the temporary is the thing that gets restricted, and
        // the rename - atomic - carries it over the target. So whatever a reader on a
        // multi-user machine sees at the path always carries the restriction.
        const temporary = `${stateFile}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        const payload = JSON.stringify({
            port: actualPort,
            token,
            pid: process.pid,
            startedAt: new Date().toISOString(),
        });
        try {
            if (process.platform === 'win32') {
                // The temporary is created EMPTY, restricted, and only then filled: the
                // token never sits in a file whose ACL still lets other local accounts
                // read it - the window between the write and the icacls run is empty.
                await fs.writeFile(temporary, '', { flag: 'wx' });
                await restrictStateFile(temporary);
                await fs.writeFile(temporary, payload);
            } else {
                await fs.writeFile(temporary, payload, { mode: 0o600, flag: 'wx' });
                await restrictStateFile(temporary);
            }
            await fs.rename(temporary, stateFile);
        } catch (err) {
            await fs.unlink(temporary).catch(() => {});
            await new Promise((resolve) => {
                server.close(() => resolve());
                server.closeAllConnections?.();
            });
            throw Object.assign(
                new Error(`the state file "${stateFile}" cannot be written: ${messageOf(err)}`),
                { code: 'StartFailed' });
        }
    }

    let closePromise = null;
    function close() {
        if (closePromise !== null) return closePromise;
        closePromise = (async () => {
            await new Promise((resolve) => {
                server.close(() => resolve());
                server.closeAllConnections?.();
            });
            if (stateFile !== null) {
                try {
                    const raw = await fs.readFile(stateFile, 'utf8');
                    const current = JSON.parse(raw);
                    if (current && typeof current === 'object' && current.token === token) {
                        await fs.unlink(stateFile);
                    }
                } catch (err) {
                    if (err !== null && typeof err === 'object' && err.code !== 'ENOENT' && !(err instanceof SyntaxError)) {
                        throw err;
                    }
                }
            }
        })();
        return closePromise;
    }

    return { port: actualPort, token, origin, close };
}

// ===========================================================================
// The refresh's entry update (Cursor S2), extracted from routeFileGet so a test can cross
// its await. The fingerprint is awaited BEFORE either assignment: an entry must never be
// seen holding the new bytes beside the old hash. In the old order (bytes assigned first,
// the hash awaited second) a save that ran inside the gap carrying the OLD hash passed the
// hash check and its disk compare matched the external bytes already published - the stale
// payload replaced the external edit and the save answered ok. FINGERPRINTFN is the server's
// fingerprint; a test hangs it to hold the gap open. Exported for that test alone.
export async function refreshEntry(entry, opened, fingerprintFn = fingerprint) {
    const sha256 = await fingerprintFn(opened.bytes);
    entry.bytes = opened.bytes;
    entry.sha256 = sha256;
}

// ===========================================================================
// The import's write target (review fixes, task 6): the generated app's own name beside the
// mock, or null when the plan's className would carry the write outside the mock's own
// directory - a separator or a .. in it, refused by comparing the target's directory with
// the mock's. planFromRects sanitizes the stem today, so the planner cannot produce such a
// name; the decision lives in this helper so a future planner change cannot turn the
// import's one write into a path traversal. Exported for its test alone.
export function importTarget(mockPath, className) {
    if (typeof className !== 'string' || className === '' || /[\\/]/.test(className)) return null;
    const target = path.join(path.dirname(mockPath), `${className}.m`);
    if (path.dirname(target) !== path.dirname(mockPath)) return null;
    return target;
}

// ===========================================================================
// Restrict STATEFILE so only the owner can read and write it. On Windows, grant the current
// user, drop inherited ACEs, and remove the well-known Everyone / Users / Authenticated Users
// SIDs. Elsewhere chmod 0600.
async function restrictStateFile(filePath) {
    if (process.platform !== 'win32') {
        await fs.chmod(filePath, 0o600);
        return;
    }
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
    if (!systemRoot) {
        throw new Error('SystemRoot is not set; icacls.exe cannot be located');
    }
    const icacls = path.join(systemRoot, 'System32', 'icacls.exe');
    // The grant names the user the way icacls resolves it best: domain-qualified when the
    // process runs under a domain account, where the bare user name can be ambiguous.
    const rawUser = os.userInfo().username;
    const user = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${rawUser}` : rawUser;
    runIcacls(icacls, [filePath, '/grant:r', `${user}:(R,W)`]);
    runIcacls(icacls, [filePath, '/inheritance:r']);
    for (const sid of ['*S-1-1-0', '*S-1-5-32-545', '*S-1-5-11']) {
        runIcacls(icacls, [filePath, '/remove', sid]);
    }
}

function runIcacls(icacls, args) {
    const out = spawnSync(icacls, args, { windowsHide: true, encoding: 'utf8' });
    if (out.error) throw out.error;
    if (out.status !== 0) {
        throw new Error(`icacls failed with exit code ${out.status}: ${String(out.stderr).trim()}`);
    }
}

// ===========================================================================
// The static file a GET of SEG names, or null when the route is not one of the three. Only a file
// directly under src/web or src/core is served: no folder below them and no '..'.
function staticFileFor(seg) {
    if (seg.length === 0) return safeJoin(webFolder, 'index.html');
    if (seg[0] === 'core') {
        if (seg.length !== 2) return null;
        return safeJoin(coreFolder, seg[1]);
    }
    if (seg.length !== 1) return null;
    return safeJoin(webFolder, seg[0]);
}

// ===========================================================================
// True when the header's value is the server's token: the two utf8 buffers are compared in
// constant time, so a wrong guess of the right length cannot read the true token's prefix off
// the comparison's duration. Unequal lengths answer false here before the compare - the
// compare itself throws on unequal lengths - and that early answer is faster, so a
// wrong-length guess does learn the true token's length; the length alone is harmless, and the
// route answers every miss the same NoToken. A repeated header arrives as an array; String
// flattens it, and any value but the token misses.
function tokenMatches(headerValue, token) {
    const given = Buffer.from(String(headerValue ?? ''), 'utf8');
    const expected = Buffer.from(token, 'utf8');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// True when REQ arrived with Host naming this loopback listener. DNS rebinding sends a
// foreign Host to 127.0.0.1; the token still gates writes, and this pin keeps health and
// static files off that path too.
function hostIsLoopback(req) {
    const host = req.headers.host;
    if (typeof host !== 'string' || host === '') return false;
    const port = req.socket.localPort;
    return host === '127.0.0.1' || host === `127.0.0.1:${port}`
        || host === '[::1]' || host === `[::1]:${port}`;
}

// The file FOLDER/NAME when NAME is one plain file name inside FOLDER, null otherwise.
function safeJoin(folder, name) {
    if (name === '' || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
        return null;
    }
    const file = path.resolve(folder, name);
    return path.dirname(file) === path.resolve(folder) ? file : null;
}

// ===========================================================================
// True when TEXT is base64 that decodes and encodes back to itself, and is not empty: the page's
// client writes that form, and any other text would reach the file as bytes it never named.
function isBase64Text(text) {
    if (text === '') return false;
    const bytes = Buffer.from(text, 'base64');
    return bytes.length > 0 && bytes.toString('base64') === text;
}

// ===========================================================================
// The states a mock declares, read-only from its bytes (Task 10): the data-m-name of every
// data-m-type="uitab" tag, in document order - the same names the mock's own hash convention
// addresses its pages by, and the order measureMock walks them in. A mock without tabs answers
// [''], the one state whose navigation is the plain file URL: the single-page mock's own full
// load. The scan is tag-scoped - only the text between '<' and '>' is read - and nothing of the
// mock is ever evaluated. A uitab without a name cannot be navigated to, so it names no state;
// the names are left to measureMock's duplicate refusal.
function statesOfMock(mockBytes) {
    const text = Buffer.from(mockBytes).toString('utf8')
        .replace(/<!--[\s\S]*?-->|<(script|style)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>/gi, '');
    const states = [];
    for (const tag of text.match(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g) ?? []) {
        if (tag.startsWith('</') || tag.startsWith('<!')) continue;
        const inner = tag.slice(1, tag.endsWith('/>') ? -2 : -1);
        const spaceAt = inner.search(/\s/);
        if (spaceAt < 0) continue;
        const attrPart = inner.slice(spaceAt);
        let typeVal = '';
        let nameVal = '';
        const attrRe = /\s+([A-Za-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let m;
        while ((m = attrRe.exec(attrPart)) !== null) {
            const attrName = m[1].toLowerCase();
            const attrValue = m[2] ?? m[3] ?? m[4] ?? '';
            if (attrName === 'data-m-type') typeVal = attrValue;
            else if (attrName === 'data-m-name') nameVal = attrValue;
        }
        if (typeVal === 'uitab' && nameVal !== '') states.push(nameVal);
    }
    if (states.length === 0) states.push('');
    return states;
}

// ===========================================================================
// The content type of the static file at FILE.
function contentTypeOf(file) {
    return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

// ===========================================================================
// The whole body of REQ as UTF-8 text; a body over MAX_BODY is refused as a bad request.
async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) throw badRequest();
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
}

// ===========================================================================
// The JSON body of REQ, null when the body is empty; a body that is not JSON is a bad request.
async function readJson(req) {
    const text = await readBody(req);
    if (text === '') return null;
    try {
        return JSON.parse(text);
    } catch {
        throw badRequest();
    }
}

// ===========================================================================
// The error a malformed call answers with.
function badRequest() {
    return Object.assign(
        new Error('the request body is not the JSON this call expects'),
        { code: 'BadRequest' });
}

// ===========================================================================
// Answer STATUS with BODY as JSON.
function sendJson(res, status, body) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
}

// ===========================================================================
// Answer 404 NotFound as JSON.
function notFound(res) {
    return sendJson(res, 404, { code: 'NotFound' });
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
// The server runs only when server.mjs is the script node was started with; a test that imports
// this module starts nothing. The launcher starts it with DESIGNER_STATE_FILE naming the state
// file, and reads the port and the token from there.
async function main() {
    const named = process.env.DESIGNER_STATE_FILE;
    if (typeof named !== 'string' || named === '') {
        throw new Error('DESIGNER_STATE_FILE is not set; the server has nowhere to write its state');
    }
    const stateFile = path.resolve(named);
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    const server = await startServer({ stateFile });
    // The detached server dies on a console signal like every other process; a kill that
    // bypasses these handlers still leaves the stale file, and the launcher replaces it.
    function closeOnSignal() {
        server.close().catch(() => {});
    }
    process.on('SIGINT', closeOnSignal);
    process.on('SIGTERM', closeOnSignal);
}

if (import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? '')).href) {
    main().catch((err) => {
        console.error(`the server failed to start: ${messageOf(err)}`);
        process.exitCode = 1;
    });
}

// ===========================================================================
// The path the owner chose in the native Open dialog - or, when MODE is 'save', in the native
// Save dialog the New flow of Task 38 takes - or null when the dialog was cancelled. It is a
// window: it is started only here, only when the page asked for it, through Windows PowerShell
// found from %SystemRoot%, with the console window hidden. SCRIPT is the script to start: the
// real dialog.ps1, or the stand-in a test named in startServer's dialogScript option.
async function showDialog(mode = 'open', script = dialogScript) {
    const systemRoot = process.env.SystemRoot || process.env.SYSTEMROOT;
    if (!systemRoot) throw new Error('SystemRoot is not set; Windows PowerShell cannot be located');
    const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(powershell,
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, mode],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let errors = '';
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { errors += chunk; });
    const code = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
    });
    if (code !== 0) throw new Error(`the dialog exited with ${code}: ${errors.trim()}`);
    const chosen = Buffer.concat(out).toString('utf8').replace(/\r?\n$/, '');
    return chosen === '' ? null : chosen;
}

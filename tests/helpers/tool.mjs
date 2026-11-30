// The one place an end-to-end test gets a tool (Task 12): the server in this process, the fixture
// copied to a temp folder, and one headless Edge on the page. Nothing here opens a window, starts
// MATLAB or writes outside the temp folder.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../src/server/server.mjs';
import { makeTempFolder } from './tmp.mjs';
import { fixtureBytes } from './env.mjs';
import { launchEdge } from './edge.mjs';

const TOKEN = 'e2e-token';

// The folders writeTempFile made. startTool removes the one holding a filePath it opened, so the
// pair leaves nothing behind.
const writtenFolders = new Set();

/**
 * PATH = await writeTempFile(NAME, TEXT) makes a fresh folder under os.tmpdir(), writes TEXT there
 * as NAME in UTF-8, and answers the file's path. A test passes that path to startTool as filePath.
 *
 * The file is left for startTool to copy; the folder is removed when the startTool given that path
 * closes. A caller that never gives the path to startTool owns the folder.
 */
export async function writeTempFile(name, text) {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-app-designer-file-'));
    const file = path.join(folder, name);
    await fs.writeFile(file, text, 'utf8');
    writtenFolders.add(folder);
    return file;
}

/**
 * TOOL = await startTool({ fixture = 'mini_app.m', filePath = null,
 *                          width = 1600, height = 1000, dialogScript = null }) opens one fixture
 * in one headless Edge:
 *
 *   1. a fresh folder under os.tmpdir() receives the fixture's bytes as tests/fixtures/<fixture>,
 *      or the file filePath names, copied under its own basename;
 *   2. startServer({ port: 0, token: 'e2e-token' }) starts the local server in this process -
 *      with dialogScript named, that stand-in replaces the native dialog script, so a POST
 *      /api/dialog answers the path the stand-in was given without ever showing anything;
 *   3. the copy is opened through POST /api/open from Node, with the token in x-designer-token and
 *      no Origin header, as the launcher does;
 *   4. launchEdge({ width, height }) starts one headless Edge, which is driven to the launch
 *      record - `${origin}/#token=e2e-token&file=<id>`, the URL the launcher prints - and the
 *      harness waits for window.designer.ready.
 *
 * TOOL is `{ page, origin, token, id, filePath, folder, server, close() }`: the Page of the
 * harness, the server's origin, the token and the file id parsed from the launch record, the
 * copy's path (the
 * file the server reads and saves), the temp folder, the server itself - so that a test can
 * close it and see what the page says when the server is gone - and close(), which kills Edge,
 * closes the server and removes the folder - including the folder writeTempFile made for
 * filePath. close() is idempotent and is run on every way out, including a failure while
 * starting; every step of its cleanup runs even when an earlier step throws, and the first
 * error, if there is one, is thrown after the last step has run.
 */
export async function startTool({ fixture = 'mini_app.m', filePath = null,
    width = 1600, height = 1000, dialogScript = null } = {}) {
    const { folder, cleanup } = await makeTempFolder('ai-app-designer-e2e-');
    const fileFolder = filePath === null ? null : path.dirname(filePath);
    let server = null;
    let page = null;
    let closed = false;

    async function close() {
        if (closed) return;
        closed = true;
        let failure = null;

        async function step(action) {
            try {
                await action();
            } catch (err) {
                if (failure === null) failure = err;
            }
        }

        await step(async () => {
            if (page !== null) await page.close();
        });
        await step(async () => {
            if (server !== null) await server.close();
        });
        await step(cleanup);
        await step(async () => {
            if (fileFolder !== null && writtenFolders.has(fileFolder)) {
                writtenFolders.delete(fileFolder);
                await fs.rm(fileFolder, { recursive: true, force: true });
            }
        });
        if (failure !== null) throw failure;
    }

    try {
        const name = filePath === null ? fixture : path.basename(filePath);
        const target = path.join(folder, name);
        if (filePath === null) {
            await fs.writeFile(target, await fixtureBytes(fixture));
        } else {
            await fs.copyFile(filePath, target);
        }

        server = await startServer({
            port: 0,
            token: TOKEN,
            ...(dialogScript === null ? {} : { dialogScript }),
        });
        const answer = await fetch(`${server.origin}/api/open`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-designer-token': TOKEN },
            body: JSON.stringify({ path: target }),
        });
        const opened = await answer.json().catch(() => null);
        if (answer.status !== 200 || opened === null || typeof opened.id !== 'string') {
            throw new Error(`the test could not open ${name}: the server answered ${answer.status}`
                + (opened === null ? '' : ` ${opened.code ?? ''}`.trimEnd()));
        }

        // The launch record - the URL the launcher prints, the one-time hand-off in its
        // fragment - is built and parsed once, here: the harness is the out-of-band driver,
        // and the token and the file id it answers come from this record, never from the
        // page's location.hash, which the page's one-time handshake empties after the first
        // load. The boot drives the navigation through the page, because the navigate helper
        // waits for location.href to equal its argument - an equality the handshake makes
        // false for a fragment URL; the load and the waits after it are otherwise the
        // helper's.
        const launchUrl = `${server.origin}/#token=${TOKEN}&file=${opened.id}`;
        const handoff = new URLSearchParams(new URL(launchUrl).hash.replace(/^#/, ''));
        page = await launchEdge({ width, height });
        await page.evaluate(`location.href = ${JSON.stringify(launchUrl)}`);
        await page.waitFor("typeof window.designer !== 'undefined'");
        await page.evaluate('window.designer.ready');

        return {
            page,
            origin: server.origin,
            token: handoff.get('token'),
            id: handoff.get('file'),
            filePath: target,
            folder,
            server,
            close,
        };
    } catch (err) {
        try {
            await close();
        } catch {
            // close ran every step; the launch error is the one that explains the failure
        }
        throw err;
    }
}

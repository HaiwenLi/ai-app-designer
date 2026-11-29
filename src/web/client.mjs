// The page's way to the server (Task 12). Every call carries the token in x-designer-token; the
// server answers JSON, and an answer that is not 2xx becomes an error with the answer's code and
// message, so the page never has to look at a status itself.

// The ten seconds a call that waits on a file gets before it is given up on.
const TIMEOUT_MS = 10000;

// How often the page polls stat for an open file (Task 28 reload).
export const STAT_POLL_MS = 2000;

/**
 * CLIENT = createClient({ token, fetchImpl = fetch, timeoutMs = 10000 }) answers the page's calls
 * of the local server, as the page makes them from its own origin:
 *
 *   health()                            GET  /api/health
 *   open(path)                          POST /api/open   { path }
 *   file(id)                            GET  /api/file/:id
 *   stat(id)                            GET  /api/file/:id/stat
 *   save(id, bytes, expectedSha256)     POST /api/file/:id/save   { bytes, expectedSha256 }
 *                                       bytes is a Uint8Array (or already base64 text)
 *   dialog()                            POST /api/dialog
 *
 * Each answers the parsed JSON of a 2xx answer. The answers that name an opened file - open,
 * file, and the dialog's `file` field - carry `path`, the file's absolute path, beside `name`:
 * the page keeps the journal of the pending edits under that path (design 9.10). Any other
 * answer throws an Error with `code` and
 * `message` taken from the answer ({ code, message } - the server's body), plus `status`, and
 * `line` when the body carries one (SourceHasSyntaxError). A body that is not JSON answers null
 * on 2xx and the HTTP status as the code otherwise.
 *
 * stat and save wait on a file the owner may have moved: they give up after ten seconds and throw
 * an error whose code is 'Timeout', so the page can say that the server did not answer instead of
 * waiting for ever.
 *
 * The two options are for the tests in Node, which need a fetch of their own and a time of
 * their own. The page passes the token and a call-time fetchImpl wrapper - (input, init) =>
 * fetch(input, init) - so every call reads window.fetch at the moment it runs, and a test can
 * wrap window.fetch on the live page (the open failure's stub and the reload poll's counter
 * do); it passes no timeout of its own and gets the ten seconds. A fetch that
 * never answers is given up on whatever the time is - the call is given up on, not the fetch.
 *
 * fetch is the page's own: nothing is imported from node:, and nothing is written anywhere.
 */
export function createClient({ token, fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
    const tokenHeaders = { 'x-designer-token': token ?? '' };

    async function request(route, options = {}) {
        const answer = await fetchImpl(route, {
            ...options,
            headers: { ...tokenHeaders, ...(options.headers ?? {}) },
        });
        let body = null;
        try {
            body = await answer.json();
        } catch {
            body = null;
        }
        if (!answer.ok) {
            const code = body !== null && typeof body.code === 'string' ? body.code : `Http${answer.status}`;
            const message = body !== null && typeof body.message === 'string'
                ? body.message
                : body !== null && typeof body.code === 'string'
                    ? body.code
                    : `the server answered ${answer.status}`;
            const error = Object.assign(new Error(message), {
                code,
                status: answer.status,
            });
            if (body !== null && Number.isInteger(body.line)) error.line = body.line;
            throw error;
        }
        return body;
    }

    // The time a call that waits on a file gets; after that it is given up on. The call is given
    // up on, not the fetch: a fetch that never answers - or that answers nothing the browser can
    // see - is left behind, and the error the caller gets is the timeout's.
    async function requestInTime(route, options) {
        const controller = new AbortController();
        let timer = null;
        let timedOut = false;
        const guard = new Promise((_, reject) => {
            timer = setTimeout(() => {
                timedOut = true;
                controller.abort();
                reject(timeoutError(route));
            }, timeoutMs);
        });
        try {
            return await Promise.race([request(route, { ...options, signal: controller.signal }), guard]);
        } catch (err) {
            if (timedOut) throw timeoutError(route);
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    // The error of a call that was given up on: the code is 'Timeout', so the page can say that
    // the server did not answer.
    function timeoutError(route) {
        return Object.assign(
            new Error(`the server did not answer ${route} within ${timeoutMs / 1000} seconds`),
            { code: 'Timeout' });
    }

    return {
        health: () => request('/api/health'),
        open: (path) => request('/api/open', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path }),
        }),
        file: (id) => request(`/api/file/${encodeURIComponent(id)}`),
        stat: (id) => requestInTime(`/api/file/${encodeURIComponent(id)}/stat`),
        save: (id, bytes, expectedSha256) => requestInTime(`/api/file/${encodeURIComponent(id)}/save`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ bytes: toBase64(bytes), expectedSha256 }),
        }),
        dialog: (options = {}) => request('/api/dialog', options.mode === undefined
            ? { method: 'POST' }
            : {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ mode: options.mode }),
            }),

        // The write a New file takes (Task 38): the path the save-mode dialog answered and the
        // template's bytes. The server refuses an existing file and a base name that is not the
        // bytes' class name, then registers the file the way an open registers it.
        newFile: (newPath, bytes) => requestInTime('/api/new', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: newPath, bytes: toBase64(bytes) }),
        }),

        // The import a mock takes (Task 10): the path the import-mode dialog answered, and the
        // state list when the page names one. The server measures the mock - a headless Edge
        // run that may take what it takes - so this call carries no timeout, the way dialog
        // does not.
        importMock: (mockPath, states) => request('/api/import', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(states === undefined ? { mockPath } : { mockPath, states }),
        }),
    };
}

// The base64 text of BYTES, as the server's { bytes } fields carry it.
function toBase64(bytes) {
    if (typeof bytes === 'string') return bytes;
    let binary = '';
    const chunk = 0x2000;
    for (let start = 0; start < bytes.length; start += chunk) {
        binary += String.fromCharCode(...bytes.subarray(start, start + chunk));
    }
    return btoa(binary);
}

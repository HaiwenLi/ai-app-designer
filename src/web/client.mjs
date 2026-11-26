// The page's way to the server (Task 12). Every call carries the token in x-designer-token; the
// server answers JSON, and an answer that is not 2xx becomes an error with the answer's code and
// message, so the page never has to look at a status itself.

// The ten seconds a call that waits on a file gets before it is given up on.
const TIMEOUT_MS = 10000;

/**
 * CLIENT = createClient({ token }) answers the page's calls of the local server, as the page makes
 * them from its own origin:
 *
 *   health()                            GET  /api/health
 *   open(path)                          POST /api/open   { path }
 *   file(id)                            GET  /api/file/:id
 *   stat(id)                            GET  /api/file/:id/stat
 *   save(id, bytes, expectedSha256)     POST /api/file/:id/save   { bytes, expectedSha256 }
 *                                       bytes is a Uint8Array (or already base64 text)
 *   dialog()                            POST /api/dialog
 *
 * Each answers the parsed JSON of a 2xx answer. Any other answer throws an Error with `code` and
 * `message` taken from the answer ({ code, message } - the server's body), plus `status`, and
 * `line` when the body carries one (SourceHasSyntaxError). A body that is not JSON answers null
 * on 2xx and the HTTP status as the code otherwise.
 *
 * stat and save wait on a file the owner may have moved: they give up after ten seconds and throw
 * an error whose code is 'Timeout', so the page can say that the server did not answer instead of
 * waiting for ever.
 *
 * fetch is the page's own: nothing is imported from node:, and nothing is written anywhere.
 */
export function createClient({ token } = {}) {
    const tokenHeaders = { 'x-designer-token': token ?? '' };

    async function request(route, options = {}) {
        const answer = await fetch(route, {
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

    // The ten seconds a call that waits on a file gets; after that it is given up on.
    async function requestInTime(route, options) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            return await request(route, { ...options, signal: controller.signal });
        } catch (err) {
            if (controller.signal.aborted) {
                throw Object.assign(
                    new Error(`the server did not answer ${route} within ${TIMEOUT_MS / 1000} seconds`),
                    { code: 'Timeout' });
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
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
        dialog: () => request('/api/dialog', { method: 'POST' }),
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

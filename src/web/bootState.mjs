// The boot's storage decision, taken once and tested in Node (S3): given the fragment's params
// and the pair the session storage already holds, what the page runs on after boot and what
// storage holds after it. The module touches no DOM and no storage - app.mjs reads and writes
// sessionStorage around it - so a test can call it with plain objects.

/**
 * BOOT = bootState(PARAMS, STORED) is the one decision the one-time launcher handshake takes.
 * PARAMS is the fragment's URLSearchParams; STORED is what the session storage holds, as
 * { token, fileId } with null for an absent key. BOOT is
 *
 *   { token, fileId, store } - the pair the page runs on, and what storage holds after the boot:
 *
 *   - a fragment token WITH a file: the page runs on the pair from the fragment, and storage
 *     holds both (store = { token, fileId });
 *   - a fragment token WITHOUT a file: the page runs on the new token and no file, and storage
 *     holds the new token with the file id CLEARED (store.fileId = null, the boot's remove of
 *     designer-file) - a new launch in the same tab must not reopen the tab's previous file
 *     under the new token, where a later save would write that file (S3);
 *   - no token at all: the page reads the stored pair back (an absent token is ''), and storage
 *     is left alone (store = null).
 */
export function bootState(params, stored) {
    if (!params.has('token')) {
        const held = stored !== null && typeof stored === 'object' ? stored : {};
        return {
            token: typeof held.token === 'string' ? held.token : '',
            fileId: typeof held.fileId === 'string' && held.fileId !== '' ? held.fileId : null,
            store: null,
        };
    }
    const token = params.get('token') ?? '';
    // C4: a `file=` with an empty value is absent - the file id is null, never '', so the
    // page never asks for GET /api/file/.
    const fileId = params.has('file') && params.get('file') !== '' ? params.get('file') : null;
    return {
        token,
        fileId,
        store: { token, fileId },
    };
}

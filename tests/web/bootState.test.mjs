// The boot's storage decision (S3): given the fragment's params and the pair the session
// storage already holds, what the page runs on after boot and what storage holds after it.
// bootState.mjs touches no DOM and no storage, so the conventions test it here, in Node, with
// plain objects - the same way client.test.mjs tests client.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootState } from '../../src/web/bootState.mjs';

// The fragment's params, the way the boot reads them: URLSearchParams over the hash without #.
function params(fragment) {
    return new URLSearchParams(fragment);
}

// ===========================================================================
// The S3 defect: a fragment that carries the token but no file used to leave the stored
// designer-file standing, so the tab reopened its PREVIOUS file under the new token - and a
// later save wrote that file. The decision clears it instead.
test('a token without a file clears the file the storage held', () => {
    const boot = bootState(params('token=t2'), { token: 't1', fileId: 'f1' });

    // The page runs on the new token and no file; storage holds the new token and no file id
    // (a null fileId is the boot's remove of designer-file).
    assert.deepEqual(boot, {
        token: 't2',
        fileId: null,
        store: { token: 't2', fileId: null },
    });
});

// ===========================================================================
test('a token with a file stores both', () => {
    const boot = bootState(params('token=t2&file=f9'), { token: 't1', fileId: 'f1' });

    assert.deepEqual(boot, {
        token: 't2',
        fileId: 'f9',
        store: { token: 't2', fileId: 'f9' },
    });
});

// ===========================================================================
test('no token at all leaves the stored pair alone', () => {
    const boot = bootState(params(''), { token: 't1', fileId: 'f1' });

    // The page reads the pair back from storage; storage is untouched (store: null).
    assert.deepEqual(boot, { token: 't1', fileId: 'f1', store: null });
});

// ===========================================================================
test('no token and nothing stored stands empty, and storage is untouched', () => {
    const boot = bootState(params(''), { token: null, fileId: null });

    assert.deepEqual(boot, { token: '', fileId: null, store: null });
});

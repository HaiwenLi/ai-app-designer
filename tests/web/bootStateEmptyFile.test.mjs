// The boot's empty-file rule (M2a, ruling C4): a fragment's `file=` with an EMPTY value is
// absent - the file id is null, never '', so the page never asks for GET /api/file/ (the 404
// the diagnostics used to show). The four fragment shapes, tested in Node the way
// bootState.test.mjs tests the rest of the decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootState } from '../../src/web/bootState.mjs';

function params(fragment) {
    return new URLSearchParams(fragment);
}

// ===========================================================================
test('a token with an EMPTY file= stands for no file: the id is null, never empty', () => {
    const boot = bootState(params('token=t2&file='), { token: 't1', fileId: 'f1' });

    assert.deepEqual(boot, {
        token: 't2',
        fileId: null,
        store: { token: 't2', fileId: null },
    });
});

// ===========================================================================
test('a token with a file keeps the value', () => {
    const boot = bootState(params('token=t2&file=f9'), { token: 't1', fileId: 'f1' });

    assert.deepEqual(boot, {
        token: 't2',
        fileId: 'f9',
        store: { token: 't2', fileId: 'f9' },
    });
});

// ===========================================================================
test('a token without a file param keeps the id null', () => {
    const boot = bootState(params('token=t2'), { token: 't1', fileId: 'f1' });

    assert.deepEqual(boot, {
        token: 't2',
        fileId: null,
        store: { token: 't2', fileId: null },
    });
});

// ===========================================================================
test('no token at all reads the stored pair alone', () => {
    const boot = bootState(params(''), { token: 't1', fileId: 'f1' });

    assert.deepEqual(boot, { token: 't1', fileId: 'f1', store: null });
});

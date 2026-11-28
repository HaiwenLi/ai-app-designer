// The client in Node (Task 22): the calls that wait on a file give up after their time, and an
// answer that is not 2xx becomes an error with the answer's own code and status. client.mjs
// touches no DOM and imports nothing from node:, so the conventions test it here, in Node, with
// a fetch of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createClient } from '../../src/web/client.mjs';

test('stat gives up after the timeout', async () => {
    const client = createClient({
        token: 'test-token',
        timeoutMs: 20,
        fetchImpl: () => new Promise(() => {}),        // never answers
    });

    await assert.rejects(client.stat('f1'), { code: 'Timeout' });
});

test('save gives up after the timeout too', async () => {
    const client = createClient({
        token: 'test-token',
        timeoutMs: 20,
        fetchImpl: () => new Promise(() => {}),        // never answers
    });

    await assert.rejects(
        client.save('f1', new Uint8Array([1, 2, 3]), 'abc'), { code: 'Timeout' });
});

test('an answer that is not 2xx throws the code and the status of the answer', async () => {
    const client = createClient({
        token: 'test-token',
        fetchImpl: async () => ({
            ok: false,
            status: 409,
            json: async () => ({ code: 'FileChanged' }),
        }),
    });

    await assert.rejects(client.stat('f1'), { code: 'FileChanged', status: 409 });
});

test('dialog asks the seam, newFile posts the path and the bytes', async () => {
    const calls = [];
    const client = createClient({
        token: 'test-token',
        fetchImpl: async (route, options) => {
            calls.push({ route, options });
            return { ok: true, json: async () => ({}) };
        },
    });

    await client.dialog();
    await client.dialog({ mode: 'save' });
    await client.newFile(path.join('somewhere', 'Blank1.m'), new Uint8Array([1, 2, 3]));

    // The open ask is the bodyless POST the page has always made.
    assert.deepEqual(calls[0], {
        route: '/api/dialog',
        options: { method: 'POST', headers: { 'x-designer-token': 'test-token' } },
    });
    // The save ask carries the mode as the JSON body.
    assert.deepEqual(calls[1], {
        route: '/api/dialog',
        options: {
            method: 'POST',
            headers: { 'x-designer-token': 'test-token', 'content-type': 'application/json' },
            body: JSON.stringify({ mode: 'save' }),
        },
    });
    // The writer carries the path and the base64 bytes, the way save does. It goes through
    // the guarded call, whose fetch options also carry the abort signal.
    assert.equal(calls[2].route, '/api/new');
    assert.equal(calls[2].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[2].options.body),
        { path: path.join('somewhere', 'Blank1.m'), bytes: 'AQID' });
});

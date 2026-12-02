// Bug 4 regression: two saves of one path can both succeed and the later rename drops the
// earlier bytes. Saves of one path must be serialized: the sha check, the replace, and the
// entry update are one critical section. Of two overlapping saves with the same expectedSha256
// exactly one answers ok; the loser answers FileChanged, not ok. A save that returned ok is
// the bytes on disk, or the backup taken by a later ok save. Two tabs on the same path (two
// opened ids of one file) are enough.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer } from '../../src/server/server.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

async function post(server, route, body) {
    return fetch(`${server.origin}${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
        body: JSON.stringify(body),
    });
}

// A server of the test's own, a copy of mini_app.m in a folder of its own, and a path name.
async function setup(t) {
    const { folder, cleanup } = await makeTempFolder('saveConcurrency');
    t.after(cleanup);
    const server = await startServer({ port: 0 });
    t.after(() => server.close());
    const target = path.join(folder, 'mini_app.m');
    await fs.writeFile(target, Buffer.from(await fixtureBytes('mini_app.m')));
    return { server, target };
}

function editedBytes(original, needle, replacement) {
    return Buffer.from(original.toString('utf8').replace(needle, replacement), 'utf8');
}

test('two overlapping saves of one id: one ok, one FileChanged, disk holds the winner', async (t) => {
    const { server, target } = await setup(t);
    const opened = await (await post(server, '/api/open', { path: target })).json();
    const original = await fs.readFile(target);

    const a = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 14');
    const b = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 15');
    const bodyOf = (newBytes) => ({ bytes: newBytes.toString('base64'), expectedSha256: opened.sha256 });

    const [ra, rb] = await Promise.all([
        post(server, `/api/file/${opened.id}/save`, bodyOf(a)),
        post(server, `/api/file/${opened.id}/save`, bodyOf(b)),
    ]);
    const results = [{ res: ra, bytes: a }, { res: rb, bytes: b }];
    const statuses = results.map((r) => r.res.status).sort();
    assert.deepEqual(statuses, [200, 409], `expected one ok and one FileChanged, got ${statuses}`);

    const winner = results.find((r) => r.res.status === 200);
    const loser = results.find((r) => r.res.status === 409);
    assert.equal(await loser.res.json().then((j) => j.code), 'FileChanged');
    const winnerBody = await winner.res.json();
    assert.equal(winnerBody.ok, true);

    // a save that returned ok is the bytes on disk
    const onDisk = await fs.readFile(target);
    assert.deepEqual([...onDisk], [...winner.bytes], 'the final bytes are the winner\'s bytes');

    // the backup taken by the later ok save is the pre-save file or the earlier ok bytes,
    // never silently losing the earlier save's bytes
    const backup = await fs.readFile(winnerBody.backupPath);
    const earlier = [...backup];
    assert.ok(
        earlier.join(',') === [...original].join(',') || earlier.join(',') === [...onDisk].join(','),
        'backup is pre-save or later-ok bytes');
});

test('two tabs on the same path (two ids, one file): the loser answers FileChanged', async (t) => {
    const { server, target } = await setup(t);
    const tab1 = await (await post(server, '/api/open', { path: target })).json();
    const tab2 = await (await post(server, '/api/open', { path: target })).json();
    assert.notEqual(tab1.id, tab2.id);
    const original = await fs.readFile(target);

    const a = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 14');
    const b = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 15');
    const [ra, rb] = await Promise.all([
        post(server, `/api/file/${tab1.id}/save`, { bytes: a.toString('base64'), expectedSha256: tab1.sha256 }),
        post(server, `/api/file/${tab2.id}/save`, { bytes: b.toString('base64'), expectedSha256: tab2.sha256 }),
    ]);
    const statuses = [ra.status, rb.status].sort();
    assert.deepEqual(statuses, [200, 409], `expected one ok and one FileChanged, got ${statuses}`);

    const okRes = ra.status === 200 ? ra : rb;
    const okBytes = ra.status === 200 ? a : b;
    assert.deepEqual([...await fs.readFile(target)], [...okBytes], 'disk holds the winner\'s bytes');
    assert.equal((await okRes.json()).ok, true);
});

// ===========================================================================
// Cursor S1: the save queue was keyed by entry.path, and path.resolve keeps the caller's
// spelling, so two opens of one file under two casings made two queues and two overlapping
// saves both answered ok, one payload lost. One real temp file, opened twice: the two opens
// still make two ids, but their saves must take turns through the one queue the file's
// realpath names - of the two exactly one answers ok, and the disk holds its bytes. The pin
// drives BOTH issue orders, which tab's save is issued first included: a tail parked under
// the caller-cased spelling while the lookup reads the realpath serializes one order and
// races the other.

test('two opens of one file under two casings save through one queue, in both issue orders', async (t) => {
    for (const [order, firstTabOf, secondTabOf] of [
        ['the disk-cased tab first', (tabs) => tabs.diskCased, (tabs) => tabs.otherCased],
        ['the other-cased tab first', (tabs) => tabs.otherCased, (tabs) => tabs.diskCased],
    ]) {
        const { server, target } = await setup(t);
        const otherCasing = path.join(path.dirname(target), 'MINI_APP.M');
        const diskCased = await (await post(server, '/api/open', { path: target })).json();
        const otherCased = await (await post(server, '/api/open', { path: otherCasing })).json();
        const tabs = { diskCased, otherCased };
        assert.equal(diskCased.sha256, otherCased.sha256, `${order}: the two spellings name one file`);
        assert.notEqual(diskCased.id, otherCased.id, order);
        const original = await fs.readFile(target);

        const a = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 14');
        const b = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 15');
        // the two saves are issued back-to-back; which tab is named first is the issue order,
        // and a stagger would let the disk-compare backstop refuse the second save and mask
        // the race this pin exists to catch
        const [ra, rb] = await Promise.all([
            post(server, `/api/file/${firstTabOf(tabs).id}/save`,
                { bytes: a.toString('base64'), expectedSha256: firstTabOf(tabs).sha256 }),
            post(server, `/api/file/${secondTabOf(tabs).id}/save`,
                { bytes: b.toString('base64'), expectedSha256: secondTabOf(tabs).sha256 }),
        ]);

        const statuses = [ra.status, rb.status].sort();
        assert.deepEqual(statuses, [200, 409], `${order}: expected one ok and one FileChanged, got ${statuses}`);
        const loser = ra.status === 200 ? rb : ra;
        assert.deepEqual(await loser.json(), { code: 'FileChanged' }, order);
        const okBytes = ra.status === 200 ? a : b;
        assert.deepEqual([...await fs.readFile(target)], [...okBytes],
            `${order}: disk holds the winner's bytes`);
    }
});

test('a second save after a first completed with stale sha is FileChanged', async (t) => {
    const { server, target } = await setup(t);
    const opened = await (await post(server, '/api/open', { path: target })).json();
    const original = await fs.readFile(target);
    const a = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 14');
    const b = editedBytes(original, 'StartButton.FontSize = 13', 'StartButton.FontSize = 15');

    const first = await post(server, `/api/file/${opened.id}/save`, { bytes: a.toString('base64'), expectedSha256: opened.sha256 });
    assert.equal(first.status, 200);
    // second still names the original sha, which is no longer current
    const second = await post(server, `/api/file/${opened.id}/save`, { bytes: b.toString('base64'), expectedSha256: opened.sha256 });
    assert.equal(second.status, 409);
    assert.deepEqual(await second.json(), { code: 'FileChanged' });
    assert.deepEqual([...await fs.readFile(target)], [...a]);
});

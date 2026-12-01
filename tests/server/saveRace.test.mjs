// Bug fix 2026-11-30 (cursor's defect 4): two overlapping saves of one path could both
// pass the sha check before either renamed, so both answered ok and the later rename
// dropped the earlier caller's bytes (a backup of the pre-save file was all that was
// left of them). The sha check, the replace and the entry update are now one critical
// section per path: of two overlapping saves exactly one answers ok, and the loser
// answers FileChanged - through the entry the winner left (one entry, two requests) or
// through the disk the winner renamed (two tabs: two entries of one path).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer } from '../../src/server/server.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

const FIRST = (base) => base.replace("app.A.Text = 'A';", "app.A.Text = 'first';");
const SECOND = (base) => base.replace("app.A.Text = 'A';", "app.A.Text = 'second';");

async function openedCopy(t) {
    const { folder, cleanup } = await makeTempFolder('save-race-');
    t.after(cleanup);
    const target = path.join(folder, 'canvas_app.m');
    const bytes = Buffer.from(await fixtureBytes('canvas_app.m'));
    await fs.writeFile(target, bytes);
    const server = await startServer({ port: 0 });
    t.after(() => server.close());
    const open = async () => {
        const response = await fetch(`${server.origin}/api/open`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
            body: JSON.stringify({ path: target }),
        });
        return response.json();
    };
    return { target, base: bytes.toString('utf8'), server, open };
}

function save(server, entry, text, sha) {
    return fetch(`${server.origin}/api/file/${entry.id}/save`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': server.token },
        body: JSON.stringify({
            bytes: Buffer.from(text, 'utf8').toString('base64'),
            expectedSha256: sha,
        }),
    });
}

test('two tabs, two entries of one path: one save ok, the loser FileChanged', async (t) => {
    const { target, base, server, open } = await openedCopy(t);
    const a = await open();
    const b = await open();
    assert.equal(b.sha256, a.sha256);

    const [ra, rb] = await Promise.all([
        save(server, a, FIRST(base), a.sha256),
        save(server, b, SECOND(base), a.sha256),
    ]);

    assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
    const loser = ra.status === 200 ? rb : ra;
    assert.deepEqual(await loser.json(), { code: 'FileChanged' });

    // the disk holds the winner's bytes, and they are the bytes the winner sent
    const disk = await fs.readFile(target, 'utf8');
    assert.equal(disk, ra.status === 200 ? FIRST(base) : SECOND(base));
});

test('two overlapping saves of one entry: the later sees the winner update', async (t) => {
    const { target, base, server, open } = await openedCopy(t);
    const a = await open();

    const [ra, rb] = await Promise.all([
        save(server, a, FIRST(base), a.sha256),
        save(server, a, SECOND(base), a.sha256),
    ]);

    assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
    const loser = ra.status === 200 ? rb : ra;
    assert.deepEqual(await loser.json(), { code: 'FileChanged' });

    const disk = await fs.readFile(target, 'utf8');
    assert.equal(disk, ra.status === 200 ? FIRST(base) : SECOND(base));
});

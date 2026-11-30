// Q3: one helper reads a row's drawable origin, so a titled panel's 21 px
// inset cannot drift between clamp, resize, place, gestures and reparent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('a titled panel drawable origin is the outer origin plus the 1 px border', async () => {
    const { drawableOriginOf, drawableAreaOf } = await import('../../src/core/drawable.mjs');
    const panel = {
        name: 'Panel', x: 20, y: 20, w: 300, h: 200,
        drawX: 21, drawY: 21, drawW: 298, drawH: 179,
    };
    assert.deepEqual(drawableOriginOf(panel), [21, 21]);
    assert.deepEqual(drawableAreaOf(panel), { x: 21, y: 21, w: 298, h: 179 });
});

test('a row without draw fields uses its outer origin', async () => {
    const { drawableOriginOf, drawableAreaOf } = await import('../../src/core/drawable.mjs');
    const row = { name: 'C', x: 10, y: 20, w: 80, h: 22 };
    assert.deepEqual(drawableOriginOf(row), [10, 20]);
    assert.deepEqual(drawableAreaOf(row), { x: 10, y: 20, w: 80, h: 22 });
});

test('a missing row is the origin [0, 0]', async () => {
    const { drawableOriginOf, drawableAreaOf } = await import('../../src/core/drawable.mjs');
    assert.deepEqual(drawableOriginOf(undefined), [0, 0]);
    assert.equal(drawableAreaOf(undefined), null);
});

test('callers do not re-derive a row drawable area of their own', async () => {
    const callers = [
        ['src/core/rectsOf.mjs', /function drawableOf\s*\(/],
        ['src/core/resizeRect.mjs', /function drawableOf\s*\(/],
        ['src/web/commands.mjs', /function drawableArea\s*\(/],
        ['src/web/sessionOps.mjs', /function drawOriginOfParent\s*\(/],
        ['src/web/gestures.mjs', /export function drawableAreaOf\s*\(/],
    ];
    for (const [rel, local] of callers) {
        const src = await readFile(path.join(root, rel), 'utf8');
        assert.match(src, /drawable\.mjs/, `${rel} does not import drawable.mjs`);
        assert.equal(local.test(src), false, `${rel} still defines a local drawable reader`);
    }
    const place = await readFile(path.join(root, 'src/core/place.mjs'), 'utf8');
    assert.match(place, /drawable\.mjs/, 'place.mjs does not import drawable.mjs');
    assert.match(place, /drawableAreaOf/, 'place.mjs does not call drawableAreaOf');
    assert.match(place, /drawableOriginOf/, 'place.mjs does not call drawableOriginOf');
});

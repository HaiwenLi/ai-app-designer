// clampDelta (Task 14): a move of a selection stays inside its parents' drawable areas. The
// rows are the ones controlRects gives out - absolute, a container's draw area included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampDelta } from '../../src/core/rectsOf.mjs';

const rows = [
    { name: '$root', x: 0, y: 0, w: 600, h: 400 },
    { name: 'Panel', parent: '', x: 20, y: 20, w: 300, h: 200, drawX: 21, drawY: 21, drawW: 298, drawH: 179 },   // the rows as controlRects gives them out: absolute
    { name: 'A', parent: '', x: 350, y: 300, w: 80, h: 22 },
    { name: 'B', parent: '', x: 350, y: 250, w: 80, h: 22 },
    { name: 'C', parent: 'Panel', x: 31, y: 31, w: 80, h: 22 },
];

test('a control stops where it touches the edge of its parent', () => {
    assert.deepEqual(clampDelta(rows, ['C'], [-50, 0]), [-10, 0]);       // the left border of the panel, not its outer edge
    assert.deepEqual(clampDelta(rows, ['C'], [0, 200]), [0, 147]);       // under the title band: the content area ends at 21 + 179
    assert.deepEqual(clampDelta(rows, ['C'], [0, -100]), [0, -10]);      // the bottom border of the panel, not its outer edge
    assert.deepEqual(clampDelta(rows, ['A'], [500, 500]), [170, 78]);    // the figure's child stops at the app root
    assert.deepEqual(clampDelta(rows, ['A'], [-500, -500]), [-350, -300]);
    assert.deepEqual(clampDelta(rows, ['B', 'C'], [500, 500]), [170, 128]);   // a whole selection: the shortest allowed move - here B's, at the app root
    assert.deepEqual(clampDelta(rows, ['A'], [10, -5]), [10, -5]);       // nothing to shorten
});

test('a delta that is not two finite numbers answers zero', () => {
    assert.deepEqual(clampDelta(rows, ['A'], [Number.NaN, 1]), [0, 0]);
    assert.deepEqual(clampDelta(rows, ['A'], [1]), [0, 0]);
});

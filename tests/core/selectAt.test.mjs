// selectAt_test.m, ported (Task 14): hit testing and the rubber band, pure geometry. No figure
// is created here: selectAt and selectInBand are pure computation on a rect table and their tests
// run everywhere. The hand-made tables mirror the shape rectsOf and controlRects produce: one row
// per control in app-root pixels, plus the '$root' row and the figure's stand-in row (parent '',
// the root's own rectangle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectAt } from '../../src/core/selectAt.mjs';
import { selectInBand } from '../../src/core/selectInBand.mjs';

test('the smallest control under the point wins', () => {
    const rects = sampleTable();

    // the point lies in Button (3000 px), Panel (200000 px) and GridLayout
    // (307200 px): the smallest area wins (design 7.4)
    assert.deepEqual(selectAt(rects, [50, 30]), 'Button');

    // a point on Button's right edge is inside: containment counts edges
    assert.deepEqual(selectAt(rects, [120, 30]), 'Button');

    // a point only in the bigger controls
    assert.deepEqual(selectAt(rects, [300, 200]), 'Panel');

    // a grid-placed control is drawn and selectable (only dragging and
    // resizing are refused); it is the smallest thing under the point
    assert.deepEqual(selectAt(rects, [310, 310]), 'Tag');
});

test('a point outside everything gives empty', () => {
    const rects = sampleTable();

    // outside the app root on the right and below the bottom
    assert.deepEqual(selectAt(rects, [650, 470]), '');
    assert.deepEqual(selectAt(rects, [-1, 10]), '');
});

test('the background is never a selection', () => {
    // A click on canvas that no selectable control covers gives '': the '$root' row and the
    // figure's stand-in row are excluded by the rule, so clicking empty background starts a
    // rubber band instead of selecting the app root (design 7.4).
    const rects = emptyTable();
    rects.push(row('$root', '', 0, 0, 400, 300, false));
    rects.push(row('UIFigure', '', 0, 0, 400, 300, false));
    rects.push(row('Panel', 'UIFigure', 20, 20, 100, 80, false));

    // inside the root and the figure's stand-in, but under no control
    assert.deepEqual(selectAt(rects, [200, 200]), '');
    assert.deepEqual(selectAt(rects, [10, 10]), '');

    // the control itself still answers
    assert.deepEqual(selectAt(rects, [70, 60]), 'Panel');
});

test('the root and the figure stand in are excluded but not the grid', () => {
    // The exclusion rule: '$root' itself, plus any row whose parent is '' and whose rectangle
    // equals the root's. The root grid layout fills the app root too, so its rectangle also
    // equals the root's, but its parent is the figure's name and not '' - it stays selectable.
    // This test pins that the empty parent is what singles the figure out.
    const rects = sampleTable();

    // the points are inside '$root', the figure stand-in and the grid, all three sharing the
    // root rectangle, and under nothing else: only the grid is selectable (Panel ends at x 510,
    // y 410; Tag is at 300..360)
    assert.deepEqual(selectAt(rects, [600, 100]), 'GridLayout');
    assert.deepEqual(selectAt(rects, [600, 450]), 'GridLayout');
});

test('the band returns only the fully enclosed', () => {
    const rects = sampleTable();

    // Button [20 20 100 30] and Label [20 60 200 20] lie fully inside;
    // Panel [10 10 500 400] sticks out and must not be selected
    assert.deepEqual(selectInBand(rects, [15, 15, 210, 70]), ['Button', 'Label']);

    // one pixel short: Label's right edge (220) is outside (219), Button
    // still fits; enclosure is all or nothing
    assert.deepEqual(selectInBand(rects, [15, 15, 204, 70]), ['Button']);
});

test('the band never selects the root or the figure', () => {
    const rects = sampleTable();

    // a band over the whole canvas encloses every selectable control, and
    // neither '$root' nor the figure's stand-in comes back
    assert.deepEqual(selectInBand(rects, [0, 0, 640, 480]),
        ['GridLayout', 'Panel', 'Button', 'Label', 'Tag']);
});

test('a band that encloses nothing gives no names', () => {
    const rects = sampleTable();

    const names = selectInBand(rects, [550, 20, 80, 60]);
    assert.equal(names.length, 0);

    // a band wholly outside the app root
    const outside = selectInBand(rects, [-100, -100, 50, 50]);
    assert.equal(outside.length, 0);
});

// ===========================================================================
// One hand-made rect table in app-root pixels.
function sampleTable() {
    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 640, 480, false));
    rel.push(row('UIFigure', '', 0, 0, 640, 480, false));
    rel.push(row('GridLayout', 'UIFigure', 0, 0, 640, 480, false));
    rel.push(row('Panel', 'UIFigure', 10, 10, 500, 400, false));
    rel.push(row('Button', 'Panel', 20, 20, 100, 30, false));
    rel.push(row('Label', 'Panel', 20, 60, 200, 20, false));
    rel.push(row('Tag', 'GridLayout', 300, 300, 60, 25, true));
    return rel;
}

// ===========================================================================
function emptyTable() {
    return [];
}

// ===========================================================================
function row(name, parent, x, y, w, h, gridPlaced) {
    return { name, parent, x, y, w, h, gridPlaced };
}

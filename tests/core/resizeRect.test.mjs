// resizeRect (Task 16): one handle drag on one rect, pure geometry - ported from v1's
// resizeRect_test.m. No figure is created here: uid.resizeRect is pure computation on one row of
// the rect table. THE FRAME, which the tests must pin: the rect table is in MATLAB's convention,
// [x y w h] with y from the bottom and the drag delta dy positive up. 'n' is therefore the TOP
// edge (y + h) and 's' the BOTTOM edge (y): dragging the north handle grows the height and never
// moves the origin, and dragging the south handle moves the origin's y and shrinks the height.
// The two tests at the end are the page's own: clampResizeDelta is what the gesture calls with
// the pointer's delta before resizeRect, so that a live drag never meets a refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resizeRect, clampResizeDelta } from '../../src/core/resizeRect.mjs';

// One row of a rect table: [100 100 80 40], not grid-placed.
function mover() {
    return { name: 'Mover', parent: 'Panel', x: 100, y: 100, w: 80, h: 40, gridPlaced: false };
}

test('south east keeps the top left fixed', () => {
    const r = mover();
    const [out, reason] = resizeRect(r, 'se', [5, 3]);

    assert.equal(reason, '');
    assert.equal(out.x, 100, 'se never moves the origin x');
    assert.equal(out.w, 85);
    // in the bottom-up frame se drags the BOTTOM edge, so y moves and the top edge stays
    // exactly where it was
    assert.equal(out.y, 103);
    assert.equal(out.h, 37);
    assert.equal(out.y + out.h, r.y + r.h, 'the top edge is fixed');
});

test('north west keeps the bottom right fixed', () => {
    const r = mover();
    const [out, reason] = resizeRect(r, 'nw', [2, 4]);

    assert.equal(reason, '');
    assert.equal(out.x, 102);
    assert.equal(out.w, 78);
    assert.equal(out.h, 44);
    // nw drags the top edge, so the origin's y never moves
    assert.equal(out.y, 100, 'nw never moves the origin y');
    assert.equal(out.x + out.w, r.x + r.w, 'the right edge is fixed');
    assert.equal(out.y, r.y, 'the bottom edge is fixed');
});

test('north changes only the height', () => {
    const r = mover();
    const [out, reason] = resizeRect(r, 'n', [0, 5]);

    assert.equal(reason, '');
    assert.equal(out.h, 45, 'the top edge rises by the delta');
    assert.equal(out.x, r.x);
    assert.equal(out.y, r.y, 'the bottom edge never moves');
    assert.equal(out.w, r.w);
});

test('east changes only the width', () => {
    const r = mover();
    const [out, reason] = resizeRect(r, 'e', [7, 0]);

    assert.equal(reason, '');
    assert.equal(out.w, 87);
    assert.equal(out.x, r.x);
    assert.equal(out.y, r.y);
    assert.equal(out.h, r.h);
});

test('north and south never move the width, even by a sideways delta', () => {
    // The vertical handles are not west or east handles: a pointer's jitter along x must
    // leave the width byte-identical, exactly as the doc's table promises ('n' grows the
    // height and never the width).
    let r = mover();
    let [out, reason] = resizeRect(r, 'n', [7, 5]);
    assert.equal(reason, '');
    assert.equal(out.w, r.w, 'n never moves the width');
    assert.equal(out.h, 45);
    assert.equal(out.x, r.x);
    assert.equal(out.y, r.y);

    r = mover();
    [out, reason] = resizeRect(r, 's', [-6, 6]);
    assert.equal(reason, '');
    assert.equal(out.w, r.w, 's never moves the width');
    assert.equal(out.x, r.x, 's moves y, never x');
    assert.equal(out.y, 106);
    assert.equal(out.h, 34);
});

test('a row that is not there is refused, not a TypeError', () => {
    // A null or missing row is a caller mistake like a bad delta or handle: a refusal in
    // the reason channel, never a throw.
    let [out, reason] = resizeRect(null, 'n', [0, 5]);
    assert.notEqual(reason, '', 'a null row answers a refusal');
    assert.equal(out, null, 'a refused resize returns the input unchanged');

    [out, reason] = resizeRect(undefined, 'se', [5, 5]);
    assert.notEqual(reason, '');
    assert.equal(out, undefined);
});

test('south west and the corners keep their opposites fixed', () => {
    // s drags the bottom edge: y moves, the top edge is fixed
    let r = mover();
    let [out, reason] = resizeRect(r, 's', [0, 6]);
    assert.equal(reason, '');
    assert.equal(out.y, 106);
    assert.equal(out.h, 34);
    assert.equal(out.x, r.x);
    assert.equal(out.w, r.w);
    assert.equal(out.y + out.h, r.y + r.h);

    // w drags the left edge: x moves, the right edge is fixed
    r = mover();
    [out, reason] = resizeRect(r, 'w', [4, 0]);
    assert.equal(reason, '');
    assert.equal(out.x, 104);
    assert.equal(out.w, 76);
    assert.equal(out.y, r.y);
    assert.equal(out.h, r.h);
    assert.equal(out.x + out.w, r.x + r.w);

    // ne keeps the bottom-left corner fixed
    r = mover();
    [out, reason] = resizeRect(r, 'ne', [3, 2]);
    assert.equal(reason, '');
    assert.equal(out.w, 83);
    assert.equal(out.h, 42);
    assert.equal(out.x, r.x);
    assert.equal(out.y, r.y);

    // sw keeps the top-right corner fixed
    r = mover();
    [out, reason] = resizeRect(r, 'sw', [3, -2]);
    assert.equal(reason, '');
    assert.equal(out.x, 103);
    assert.equal(out.w, 77);
    assert.equal(out.y, 98);
    assert.equal(out.h, 42);
    assert.equal(out.x + out.w, r.x + r.w);
    assert.equal(out.y + out.h, r.y + r.h);
});

test('a result below ten by ten is refused', () => {
    // one pixel below the minimum in the width
    let r = mover();
    let [out, reason] = resizeRect(r, 'e', [-71, 0]);
    assert.notEqual(reason, '', 'a width of 9 is smaller than 10');
    assert.deepEqual(out, r, 'a refused resize returns the input unchanged');

    // one pixel below the minimum in the height
    r = mover();
    [out, reason] = resizeRect(r, 'n', [0, -31]);
    assert.notEqual(reason, '', 'a height of 9 is smaller than 10');
    assert.deepEqual(out, r);
});

test('exactly ten by ten is allowed', () => {
    // 10 by 10 is the minimum, not a refusal: 'smaller than' is strict
    let r = mover();
    let [out, reason] = resizeRect(r, 'e', [-70, 0]);
    assert.equal(reason, '');
    assert.equal(out.w, 10);

    r = mover();
    [out, reason] = resizeRect(r, 'n', [0, -30]);
    assert.equal(reason, '');
    assert.equal(out.h, 10);
});

test('a grid placed rect is refused with the exact reason', () => {
    const r = mover();
    r.gridPlaced = true;
    const [out, reason] = resizeRect(r, 'se', [5, 5]);

    assert.equal(reason, 'the control is placed by a grid');
    assert.deepEqual(out, r, 'a refused resize returns the input unchanged');
});

test('an unknown handle is refused', () => {
    const r = mover();
    let [out, reason] = resizeRect(r, 'north', [5, 5]);
    assert.notEqual(reason, '');
    assert.deepEqual(out, r);

    [out, reason] = resizeRect(r, 'x', [5, 5]);
    assert.notEqual(reason, '');
    assert.deepEqual(out, r);
});

test('a wrong delta shape is refused', () => {
    const r = mover();
    let [out, reason] = resizeRect(r, 'se', [1, 2, 3]);
    assert.notEqual(reason, '');
    assert.deepEqual(out, r);

    [out, reason] = resizeRect(r, 'se', 'nope');
    assert.notEqual(reason, '');
    assert.deepEqual(out, r);
});

test('a zero delta returns the input with an empty reason', () => {
    // The chosen contract: a drag that ends where it started returns the input and NO reason -
    // the reason channel means refusal only, and the caller reads 'nothing changed' from the
    // zero delta (design 7.4, acceptance A9).
    const r = mover();
    const [out, reason] = resizeRect(r, 'se', [0, 0]);

    assert.equal(reason, '');
    assert.deepEqual(out, r);
});

const rows = [
    { name: '$root', x: 0, y: 0, w: 600, h: 400 },
    { name: 'Panel', parent: '', x: 20, y: 20, w: 300, h: 200, drawX: 21, drawY: 21, drawW: 298, drawH: 179 },
    { name: 'A', parent: '', x: 350, y: 300, w: 80, h: 22 },
    { name: 'C', parent: 'Panel', x: 31, y: 31, w: 80, h: 22 },
    { name: 'D', parent: 'Panel', x: 400, y: 30, w: 80, h: 22 },      // wholly right of the panel's content area, which ends at 319
];

test('a resize stops at the edge of the parent and at ten by ten', () => {
    assert.deepEqual(clampResizeDelta(rows, 'C', 'e', [300, 0]), [208, 0]);      // C's right edge stops at the content area's, 319
    assert.deepEqual(clampResizeDelta(rows, 'C', 'w', [-30, 0]), [-10, 0]);      // its left edge stops at the border, 21
    assert.deepEqual(clampResizeDelta(rows, 'C', 'n', [0, 300]), [0, 147]);      // its top edge stops under the title band, 200
    assert.deepEqual(clampResizeDelta(rows, 'C', 's', [0, -100]), [0, -10]);     // its bottom edge stops at the border, 21
    assert.deepEqual(clampResizeDelta(rows, 'A', 'e', [-100, 0]), [-70, 0]);     // ten wide is the smallest
    assert.deepEqual(clampResizeDelta(rows, 'A', 'n', [0, -30]), [0, -12]);      // and ten high
    assert.deepEqual(clampResizeDelta(rows, 'A', 'se', [500, -500]), [170, -300]);   // the figure's child stops at the app root
    assert.deepEqual(clampResizeDelta(rows, 'A', 'nw', [-500, 500]), [-350, 78]);
    assert.deepEqual(clampResizeDelta(rows, 'A', 'e', [10, -5]), [10, -5]);      // nothing to shorten
});

test('a control wholly outside its parent is not pushed further out, and a bad argument answers zero', () => {
    assert.deepEqual(clampResizeDelta(rows, 'D', 'e', [20, 0]), [0, 0]);
    assert.deepEqual(clampResizeDelta(rows, 'D', 'w', [-20, 0]), [-20, 0]);      // the left edge may still move: the control goes no further out
    assert.deepEqual(clampResizeDelta(rows, 'A', 'north', [5, 5]), [0, 0]);
    assert.deepEqual(clampResizeDelta(rows, 'Nope', 'e', [5, 0]), [0, 0]);
    assert.deepEqual(clampResizeDelta(rows, 'A', 'e', [Number.NaN, 0]), [0, 0]);
    assert.deepEqual(clampResizeDelta('not a table', 'A', 'e', [5, 0]), [0, 0]);
});

test('a delta that is not two finite numbers answers zero, wherever the bounds lie', () => {
    const straddling = [...rows, { name: 'E', parent: 'Panel', x: 15, y: 31, w: 80, h: 22 }];   // its left edge, 15, is left of the content area's, 21
    assert.deepEqual(clampResizeDelta(straddling, 'E', 'w', [Number.NaN, 0]), [0, 0]);
    assert.deepEqual(clampResizeDelta(straddling, 'E', 'w', [5]), [0, 0]);
    assert.deepEqual(clampResizeDelta(straddling, 'E', 'w', [Number.POSITIVE_INFINITY, 0]), [0, 0]);
    assert.deepEqual(clampResizeDelta(straddling, 'E', 'w', [5, 0]), [6, 0]);                     // two finite numbers are clamped, as ever
});

// distributeRects_test.m, ported (Task 20): even gaps along an axis, the outer two kept,
// refusals. No figure is created here: distributeRects is pure computation on a rect table and
// its tests run everywhere. Every table below is hand-made in app-root pixels with the fields
// controlRects defines, and the coordinates are bottom-up, y growing upward, as everywhere in
// the app-root frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distributeRects } from '../../src/core/distributeRects.mjs';

test('horizontal equalises the gaps', () => {
    // First is [30 40 50 20] (right edge 80), Second [100 80 40 30] (right
    // 140), Third [250 150 60 40] (right 310). The span is 30 to 310, the
    // widths sum to 150, so each of the two gaps becomes (280 - 150)/2 = 65
    // and Second lands at 30 + 50 + 65 = 145.
    const rects = distTable();
    const [out, reason] = distributeRects(rects, ['First', 'Second', 'Third'], 'horizontal');

    assert.equal(reason, '');
    assert.equal(at(out, 'First', 'x'), 30);           // the left outer stays
    assert.equal(at(out, 'Third', 'x'), 250);          // the right outer stays
    assert.equal(at(out, 'Second', 'x'), 145);

    const gap1 = at(out, 'Second', 'x') - (at(out, 'First', 'x') + at(out, 'First', 'w'));
    const gap2 = at(out, 'Third', 'x') - (at(out, 'Second', 'x') + at(out, 'Second', 'w'));
    assert.equal(gap1, gap2);                          // the two gaps are equally wide
    assert.equal(gap1, 65);

    // only the middle control's x changed
    assert.equal(at(out, 'Second', 'y'), 80);
    assert.equal(at(out, 'Second', 'w'), 40);
    assert.equal(at(out, 'Second', 'h'), 30);
});

test('vertical equalises the gaps', () => {
    // Bottoms 40, 80, 150 and tops 60, 110, 190. The span is 40 to 190, the
    // heights sum to 90, so each gap becomes (150 - 90)/2 = 30 and Second
    // lands at 40 + 20 + 30 = 90. First and Third keep their y.
    const rects = distTable();
    const [out, reason] = distributeRects(rects, ['First', 'Second', 'Third'], 'vertical');

    assert.equal(reason, '');
    assert.equal(at(out, 'First', 'y'), 40);           // the lower outer stays
    assert.equal(at(out, 'Third', 'y'), 150);          // the upper outer stays
    assert.equal(at(out, 'Second', 'y'), 90);

    const gap1 = at(out, 'Second', 'y') - (at(out, 'First', 'y') + at(out, 'First', 'h'));
    const gap2 = at(out, 'Third', 'y') - (at(out, 'Second', 'y') + at(out, 'Second', 'h'));
    assert.equal(gap1, gap2);                          // the two gaps are equally wide
    assert.equal(gap1, 30);

    assert.equal(at(out, 'Second', 'x'), 100);         // x never changes
});

test('two selected are refused', () => {
    // Two controls leave one gap with nothing to equalise.
    const rects = distTable();

    const [out, reason] = distributeRects(rects, ['First', 'Second'], 'horizontal');
    assert.equal(reason, 'at least three controls are needed to distribute');
    assert.deepEqual(out, rects);                      // the input comes back unchanged

    const [, reasonOne] = distributeRects(rects, ['First'], 'horizontal');
    assert.equal(reasonOne, 'at least three controls are needed to distribute');
});

test('different parents are refused with the exact reason', () => {
    // First and Second sit in Panel, Outsider is a child of the app root.
    const rects = distTable();
    const [out, reason] = distributeRects(rects, ['First', 'Second', 'Outsider'], 'horizontal');

    assert.equal(reason, 'the selected controls are in different parents');
    assert.deepEqual(out, rects);
});

test('a grid placed selection is refused', () => {
    // A grid child is never moved (design 7.4), and distribution moves
    // controls.
    const rects = distTable();
    const grid = rects.find((row) => row.name === 'Third');
    grid.gridPlaced = true;

    const [out, reason] = distributeRects(rects, ['First', 'Second', 'Third'], 'vertical');
    assert.equal(reason, 'a selected control is placed by a grid');
    assert.deepEqual(out, rects);
});

test('unselected rows come back unchanged', () => {
    const rects = distTable();
    const [out] = distributeRects(rects, ['First', 'Second', 'Third'], 'horizontal');

    const keep = out.filter((row) => !['First', 'Second', 'Third'].includes(row.name));
    const were = rects.filter((row) => !['First', 'Second', 'Third'].includes(row.name));
    assert.deepEqual(keep, were);
    assert.equal(out.length, rects.length);            // the table keeps its shape
});

test('an unknown axis and an empty selection are refused', () => {
    const rects = distTable();

    const [out, reason] = distributeRects(rects, ['First', 'Second', 'Third'], 'diagonal');
    assert.equal(reason, 'unknown axis');
    assert.deepEqual(out, rects);

    const [, reasonEmpty] = distributeRects(rects, [], 'horizontal');
    assert.equal(reasonEmpty, 'no control is selected');
});

// The M4b #14 refusal (design C2): one selected control holding both outer edges - the
// least near edge and the greatest far edge - refuses, the table unchanged, on both axes.
test('a selection whose one control spans both outer edges is refused', () => {
    const rects = [
        distTable()[0],
        { name: 'Wide', parent: '$root', x: 0, y: 0, w: 200, h: 20, gridPlaced: false },
        { name: 'B', parent: '$root', x: 50, y: 0, w: 10, h: 20, gridPlaced: false },
        { name: 'C', parent: '$root', x: 100, y: 0, w: 10, h: 20, gridPlaced: false },
    ];
    for (const axis of ['horizontal', 'vertical']) {
        const [out, reason] = distributeRects(rects, ['Wide', 'B', 'C'], axis);
        assert.equal(reason, 'one selected control spans both outer edges');
        assert.deepEqual(out, rects, 'the table comes back unchanged');
    }
});

// ===========================================================================
// The shared table of the distribute tests.
//
// $root is [0 0 400 300]; Panel is [20 20 360 260], a child of the root. First is [30 40 50
// 20] (right 80, top 60); Second is [100 80 40 30] (right 140, top 110); Third is [250 150
// 60 40] (right 310, top 190). The three are children of Panel; Outsider is a child of the
// app root. Along x the gaps are 20 and 110; along y they are 20 and 40 - neither pair is
// equal, so both axes have something to equalise.
function distTable() {
    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 400, 300, false));
    rel.push(row('Panel', '', 20, 20, 360, 260, false));
    rel.push(row('First', 'Panel', 30, 40, 50, 20, false));
    rel.push(row('Second', 'Panel', 100, 80, 40, 30, false));
    rel.push(row('Third', 'Panel', 250, 150, 60, 40, false));
    rel.push(row('Outsider', '', 300, 10, 50, 30, false));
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

// ===========================================================================
// One field of the row called NAME.
function at(rects, name, field) {
    return rects.find((row) => row.name === name)[field];
}

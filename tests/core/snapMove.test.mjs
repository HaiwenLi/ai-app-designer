// snapMove (Task 17): snapping, the parent clamp and the refusals, pure geometry - ported from
// v1's snapMove_test.m. No figure is created here: snapMove is pure computation on a rect table.
// Every table below is hand-made in app-root pixels with the fields controlRects defines, and
// every delta is [dx dy] with dy positive up, as the pointer layer reports it.
// The four tests of dragDelta at the end are the page's own: dragDelta is the one place where
// the delta of a drag is decided - the grid first, the snap second, clampDelta third - and the
// gesture layer calls it with exactly these rules, so the rule is tested here in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapMove, dragDelta } from '../../src/core/snapMove.mjs';

// ===========================================================================
// The shared table of the snap tests.
//
// $root is [0 0 400 300] and Panel [20 20 360 260] (centre 200, 150). Mover is [40 40 100 50]:
// left 40, centre x 90, right 140, bottom 40, centre y 65, top 90.
function snapTable() {
    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 400, 300, false));
    rel.push(row('Panel', '', 20, 20, 360, 260, false));
    rel.push(row('Mover', 'Panel', 40, 40, 100, 50, false));
    return rel;
}

function emptyTable() {
    return [];
}

function row(name, parent, x, y, w, h, gridPlaced) {
    return { name, parent, x, y, w, h, gridPlaced };
}

test('an edge within tolerance snaps exactly', () => {
    const rects = snapTable();
    rects.push(row('Anchor', 'Panel', 110, 200, 120, 40, false));

    // the moved left edge sits at 108, the anchor's left edge at 110: 2 px
    // away, within the tolerance of 4, and it snaps exactly onto it
    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [68, 0], 4);

    assert.equal(dx, 70, 'the left edge lands on 110, not 108');
    assert.equal(dy, 0);
    assert.equal(reason, '');
    assert.equal(guides.length, 1);
    assert.equal(guides[0].dir, 'v');
    assert.equal(guides[0].pos, 110);
});

test('five pixels away does not snap and the tolerance is an argument', () => {
    const rects = snapTable();
    rects.push(row('Anchor', 'Panel', 110, 200, 120, 40, false));

    // the moved left edge sits at 105, 5 px from the anchor's left edge
    // (110): beyond the plan's tolerance of 4, nothing snaps
    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [65, 0], 4);
    assert.equal(dx, 65);
    assert.equal(dy, 0);
    assert.equal(guides.length, 0);
    assert.equal(reason, '');

    // the same 5 px gap with a tolerance of 6 does snap: the tolerance
    // comes in as an argument, and 4 is the caller's choice
    const [dx2] = snapMove(rects, 'Mover', [65, 0], 6);
    assert.equal(dx2, 70);
});

test('vertical centres snap', () => {
    const rects = snapTable();
    rects.push(row('Anchor', 'Panel', 150, 140, 70, 70, false));

    // the mover's centre x (183 after the raw delta) is 2 px from the
    // anchor's centre x (185): the centres align and a vertical guide
    // marks the shared line
    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [93, 0], 4);

    assert.equal(dx, 95);
    assert.equal(dy, 0);
    assert.equal(reason, '');
    assert.equal(guides.length, 1);
    assert.equal(guides[0].dir, 'v');
    assert.equal(guides[0].pos, 185);
});

test('horizontal centres snap', () => {
    // Anchor [150 30 70 30] has its centre y at 45; the mover's centre y
    // (43 after the raw delta) is 2 px away, and no other pair is within
    // the tolerance, so the centres align and a horizontal guide marks the
    // shared line.
    const rects = snapTable();
    rects.push(row('Anchor', 'Panel', 150, 30, 70, 30, false));

    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [0, -22], 4);

    assert.equal(dx, 0);
    assert.equal(dy, -20, 'the centre y lands on 45');
    assert.equal(reason, '');
    assert.equal(guides.length, 1);
    assert.equal(guides[0].dir, 'h');
    assert.equal(guides[0].pos, 45);
});

test('the parents centre snaps', () => {
    // The parent contributes its centre as a snap target (design 7.4);
    // Panel is [20 20 360 260], so its centre is (200, 150).
    const rects = snapTable();

    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [108, 0], 4);
    assert.equal(dx, 110, 'the mover centres on the parent x');
    assert.equal(dy, 0);
    assert.equal(reason, '');
    assert.equal(guides.length, 1);
    assert.equal(guides[0].dir, 'v');
    assert.equal(guides[0].pos, 200);

    const [dx2, dy2, guides2, reason2] = snapMove(rects, 'Mover', [0, 83], 4);
    assert.equal(dx2, 0);
    assert.equal(dy2, 85, 'the mover centres on the parent y');
    assert.equal(reason2, '');
    assert.equal(guides2.length, 1);
    assert.equal(guides2[0].dir, 'h');
    assert.equal(guides2[0].pos, 150);
});

test('a grid placed control is refused with the exact reason', () => {
    const rects = snapTable();
    const mover = rects.find((r) => r.name === 'Mover');
    mover.gridPlaced = true;

    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [30, 10], 4);

    assert.equal(reason, 'the control is placed by a grid');
    assert.equal(dx, 0, 'a refused move carries the zero delta');
    assert.equal(dy, 0);
    assert.equal(guides.length, 0);
});

test('a move across the parents edge is refused', () => {
    // The clamp uses the parent's row of the table - its outer rectangle
    // (the header of snapMove says why). Panel is [20 20 360 260]:
    // its right edge is 380 and its top edge 280.
    const rects = snapTable();

    // far past the right edge
    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [280, 0], 4);
    assert.ok(reason !== '');
    assert.equal(dx, 0);
    assert.equal(dy, 0);
    assert.equal(guides.length, 0);

    // past the left edge
    const reasonLeft = snapMove(rects, 'Mover', [-30, 0], 4)[3];
    assert.ok(reasonLeft !== '');

    // past the bottom edge
    const reasonDown = snapMove(rects, 'Mover', [0, -25], 4)[3];
    assert.ok(reasonDown !== '');

    // touching an edge is still inside: the top edge lands exactly on 280
    const [dxTop, dyTop, guidesTop, reasonTop] = snapMove(rects, 'Mover', [0, 190], 4);
    assert.equal(reasonTop, '');
    assert.deepEqual([dxTop, dyTop], [0, 190]);
    assert.equal(guidesTop.length, 0);

    // a child of the app root (parent '') is clamped against the '$root'
    // row: x may not go below 0
    const rootTable = emptyTable();
    rootTable.push(row('$root', '', 0, 0, 400, 300, false));
    rootTable.push(row('Mover', '', 10, 10, 50, 50, false));
    const reasonRoot = snapMove(rootTable, 'Mover', [-15, 0], 4)[3];
    assert.ok(reasonRoot !== '');
});

test('a zero delta is allowed and draws no guide', () => {
    const rects = snapTable();
    rects.push(row('Anchor', 'Panel', 42, 40, 100, 50, false));

    // a drag that ends where it started changes nothing (design 7.4), even
    // with a snap target two pixels away
    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [0, 0], 4);

    assert.equal(dx, 0);
    assert.equal(dy, 0);
    assert.equal(guides.length, 0);
    assert.equal(reason, '');
});

test('a move far from any target returns the input delta', () => {
    const rects = snapTable();
    rects.push(row('Anchor', 'Panel', 250, 200, 60, 40, false));

    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [30, 20], 4);

    assert.equal(dx, 30);
    assert.equal(dy, 20);
    assert.equal(guides.length, 0);
    assert.equal(reason, '');
});

test('a control of another parent is no snap target', () => {
    // Only the other controls IN THE SAME PARENT snap (design 7.4). The
    // anchor sits in PanelB, 3 px from the mover's moved edge, and must
    // not pull it: PanelA and PanelB are different parents.
    const rects = emptyTable();
    rects.push(row('$root', '', 0, 0, 400, 300, false));
    rects.push(row('PanelA', '', 0, 0, 200, 300, false));
    rects.push(row('PanelB', '', 200, 0, 200, 300, false));
    rects.push(row('Mover', 'PanelA', 40, 40, 100, 50, false));
    rects.push(row('Anchor', 'PanelB', 46, 40, 100, 50, false));

    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [3, 0], 4);

    assert.equal(dx, 3, 'a foreign-parent control never snaps');
    assert.equal(dy, 0);
    assert.equal(guides.length, 0);
    assert.equal(reason, '');
});

// ===========================================================================
// dragDelta, the function the page adds: the delta of a drag in one pure
// function, its rules in order - the grid, the snap, the clamp.

const unit = [
    { name: '$root', parent: '', x: 0, y: 0, w: 400, h: 300, gridPlaced: false, drawX: 0, drawY: 0, drawW: 400, drawH: 300 },
    { name: 'Mover', parent: '', x: 40, y: 40, w: 100, h: 50, gridPlaced: false },      // left 40, centre x 90, right 140
    { name: 'Anchor', parent: '', x: 200, y: 40, w: 60, h: 50, gridPlaced: false },     // left 200, centre x 230, right 260
    { name: 'Tiny', parent: '', x: 50, y: 150, w: 20, h: 20, gridPlaced: false },
];
const off = { snap: false, grid: false };
const snapOnly = { snap: true, grid: false };

test('the delta of a drag is the raw one when no switch is on, and stops at the parent', () => {
    assert.deepEqual(dragDelta(unit, ['Mover'], [157, 0], off), { delta: [157, 0], guides: [], by: '', correction: [0, 0] });
    assert.deepEqual(dragDelta(unit, ['Mover'], [300, 0], off), { delta: [260, 0], guides: [], by: '', correction: [0, 0] });      // the right edge stops at 400
    assert.deepEqual(dragDelta(unit, ['Mover', 'Tiny'], [300, 0], off), { delta: [260, 0], guides: [], by: '', correction: [0, 0] });
});

test('the grid comes first and the snap second, and the last rule that moved the lead is named', () => {
    assert.deepEqual(dragDelta(unit, ['Mover'], [157, 0], snapOnly),
        { delta: [160, 0], guides: [{ dir: 'v', pos: 200 }], by: 'snap', correction: [3, 0] });           // the left edge, 197, lands on Anchor's
    assert.deepEqual(dragDelta(unit, ['Mover'], [157, 0], { snap: false, grid: true }),
        { delta: [160, 0], guides: [], by: 'grid', correction: [3, 0] });                                 // the grid brings 197 to 200
    assert.deepEqual(dragDelta(unit, ['Mover'], [157, 0], { snap: true, grid: true }),
        { delta: [160, 0], guides: [], by: 'grid', correction: [3, 0] });                                 // the grid got there first: nothing is left to snap
});

test('the lead is the smallest control of the group, and a zero delta is zero', () => {
    assert.deepEqual(dragDelta(unit, ['Mover', 'Tiny'], [148, 0], snapOnly),
        { delta: [150, 0], guides: [{ dir: 'v', pos: 200 }], by: 'snap', correction: [2, 0] });           // Tiny's left edge, 198, snaps
    assert.deepEqual(dragDelta(unit, ['Mover'], [148, 0], snapOnly),
        { delta: [148, 0], guides: [], by: '', correction: [0, 0] });                                      // Mover alone is 8 px from anything
    assert.deepEqual(dragDelta(unit, ['Mover'], [0, 0], { snap: true, grid: true }),
        { delta: [0, 0], guides: [], by: '', correction: [0, 0] });
});

test('a centre of the lead snaps to the edge of a sibling, as in v1', () => {
    assert.deepEqual(dragDelta(unit, ['Mover'], [-37, 0], snapOnly),
        { delta: [-40, 0], guides: [{ dir: 'v', pos: 50 }], by: 'snap', correction: [-3, 0] });          // the centre, 53, lands on Tiny's left edge, 50
    assert.deepEqual(dragDelta(unit, ['Mover'], [0, 88], snapOnly),
        { delta: [0, 85], guides: [{ dir: 'h', pos: 150 }], by: 'snap', correction: [0, -3] });           // the centre, 153, on Tiny's bottom edge, 150
});

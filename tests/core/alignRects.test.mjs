// alignRects_test.m, ported (Task 20): alignment on the group's box, against the parent,
// refusals. No figure is created here: alignRects is pure computation on a rect table and its
// tests run everywhere. Every table below is hand-made in app-root pixels with the fields
// controlRects defines, and the coordinates are bottom-up, y growing upward, as everywhere in
// the app-root frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignRects } from '../../src/core/alignRects.mjs';

test('left puts every left edge on the leftmost', () => {
    // The group Alpha/Beta/Gamma has left edges 40, 120 and 260: every left
    // edge lands on 40, the leftmost one. Alpha is the leftmost already and
    // keeps its position.
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'left');

    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'x'), 40);          // the leftmost stays
    assert.equal(at(out, 'Beta', 'x'), 40);
    assert.equal(at(out, 'Gamma', 'x'), 40);
    assert.equal(at(out, 'Beta', 'y'), 120);          // y never changes
    assert.equal(at(out, 'Gamma', 'y'), 40);
    assert.deepEqual([at(out, 'Alpha', 'w'), at(out, 'Beta', 'w'), at(out, 'Gamma', 'w')],
        [60, 80, 100]);                                // w never changes
});

test('hcenter centres each on the groups centre line', () => {
    // Left edges 40, 120, 260 and right edges 100, 200, 360: the group's
    // centre line is (40 + 360)/2 = 200, and each rect centres on it with
    // x = 200 - w/2.
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'hcenter');

    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'x'), 170);          // 200 - 30
    assert.equal(at(out, 'Beta', 'x'), 160);           // 200 - 40
    assert.equal(at(out, 'Gamma', 'x'), 150);          // 200 - 50
    assert.deepEqual([at(out, 'Alpha', 'y'), at(out, 'Beta', 'y'), at(out, 'Gamma', 'y')],
        [220, 120, 40]);                               // y never changes
});

test('right puts every right edge on the greatest', () => {
    // Right edges 100, 200, 360: every right edge lands on 360, so Gamma,
    // which owns it, keeps its position and the others move.
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'right');

    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'x'), 300);          // 360 - 60
    assert.equal(at(out, 'Beta', 'x'), 280);           // 360 - 80
    assert.equal(at(out, 'Gamma', 'x'), 260);          // the greatest right edge stays
});

test('bottom puts every bottom edge on the lowest', () => {
    // Bottom edges 220, 120, 40: every bottom edge lands on 40, so Gamma
    // keeps its position.
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'bottom');

    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'y'), 40);
    assert.equal(at(out, 'Beta', 'y'), 40);
    assert.equal(at(out, 'Gamma', 'y'), 40);           // the lowest bottom edge stays
    assert.equal(at(out, 'Alpha', 'x'), 40);           // x never changes
});

test('vcenter centres each on the groups centre line', () => {
    // Bottom edges 220, 120, 40 and top edges 240, 160, 100: the group's
    // centre line is (40 + 240)/2 = 140, and each rect centres on it with
    // y = 140 - h/2. Beta already sits on the line and keeps its position.
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'vcenter');

    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'y'), 130);          // 140 - 10
    assert.equal(at(out, 'Beta', 'y'), 120);           // already centred
    assert.equal(at(out, 'Gamma', 'y'), 110);          // 140 - 30
    assert.equal(at(out, 'Beta', 'x'), 120);           // x never changes
});

test('top puts every top edge on the highest', () => {
    // Top edges 240, 160, 100: every top edge lands on 240, so Alpha, which
    // owns it, keeps its position.
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'top');

    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'y'), 220);          // the highest top edge stays
    assert.equal(at(out, 'Beta', 'y'), 200);           // 240 - 40
    assert.equal(at(out, 'Gamma', 'y'), 180);          // 240 - 60
    assert.deepEqual([at(out, 'Alpha', 'x'), at(out, 'Beta', 'x'), at(out, 'Gamma', 'x')],
        [40, 120, 260]);                               // x never changes
});

test('unselected rows come back unchanged', () => {
    // After a command that moves the three selected controls, the root, the
    // panel and the outsider row are the rows they were, byte for byte.
    const rects = alignTable();
    const [out] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'left');

    const keep = out.filter((row) => !['Alpha', 'Beta', 'Gamma'].includes(row.name));
    const were = rects.filter((row) => !['Alpha', 'Beta', 'Gamma'].includes(row.name));
    assert.deepEqual(keep, were);
    assert.equal(out.length, rects.length);            // the table keeps its shape
});

test('one selected control aligns against its parent', () => {
    // Panel is [20 20 360 260], so its edges are 20 and 380 across and 20
    // and 280 up, its centre is (200, 150). Alpha is 60 by 20.
    const rects = alignTable();

    // hcentres it in the parent: x = 200 - 60/2
    const [out, reason] = alignRects(rects, ['Alpha'], 'hcenter');
    assert.equal(reason, '');
    assert.equal(at(out, 'Alpha', 'x'), 170);
    assert.equal(at(out, 'Alpha', 'y'), 220);          // y is not touched by hcenter

    // left moves it to the parent's left edge
    const [out2, reason2] = alignRects(rects, ['Alpha'], 'left');
    assert.equal(reason2, '');
    assert.equal(at(out2, 'Alpha', 'x'), 20);

    // and the other four commands against the parent's other edges
    const [out3] = alignRects(rects, ['Alpha'], 'right');
    assert.equal(at(out3, 'Alpha', 'x'), 320);         // 380 - 60

    const [out4] = alignRects(rects, ['Alpha'], 'bottom');
    assert.equal(at(out4, 'Alpha', 'y'), 20);

    const [out5] = alignRects(rects, ['Alpha'], 'vcenter');
    assert.equal(at(out5, 'Alpha', 'y'), 140);         // 20 + (260 - 20)/2

    const [out6] = alignRects(rects, ['Alpha'], 'top');
    assert.equal(at(out6, 'Alpha', 'y'), 260);         // 280 - 20

    // a child of the app root (parent '') aligns against the '$root' row:
    // the root's centre line is x = 200 and Panel already sits on it
    const [out7, reason7] = alignRects(rects, ['Panel'], 'hcenter');
    assert.equal(reason7, '');
    assert.equal(at(out7, 'Panel', 'x'), 20);          // already centred on the root
});

test('different parents are refused with the exact reason', () => {
    // Alpha sits in Panel, Outsider is a child of the app root: the two
    // parents differ and the design refuses the command (7.5).
    const rects = alignTable();
    const [out, reason] = alignRects(rects, ['Alpha', 'Outsider'], 'left');

    assert.equal(reason, 'the selected controls are in different parents');
    assert.deepEqual(out, rects);                      // the input comes back unchanged
});

test('a grid placed selection is refused', () => {
    // A grid child is never moved (design 7.4), and alignment moves controls.
    const rects = alignTable();
    const grid = rects.find((row) => row.name === 'Gamma');
    grid.gridPlaced = true;

    const [out, reason] = alignRects(rects, ['Alpha', 'Beta', 'Gamma'], 'left');
    assert.equal(reason, 'a selected control is placed by a grid');
    assert.deepEqual(out, rects);

    const [, reasonOne] = alignRects(rects, ['Gamma'], 'left');
    assert.equal(reasonOne, 'a selected control is placed by a grid');
});

test('an unknown command is refused', () => {
    const rects = alignTable();

    const [out, reason] = alignRects(rects, ['Alpha'], 'middle');
    assert.equal(reason, 'unknown command');
    assert.deepEqual(out, rects);

    const [, reasonNotCommand] = alignRects(rects, ['Alpha'], 42);
    assert.equal(reasonNotCommand, 'unknown command');
});

test('an unknown selected name is refused', () => {
    const rects = alignTable();

    const [out, reason] = alignRects(rects, ['Alpha', 'Nope'], 'left');
    assert.equal(reason, 'a selected control is not on the canvas');
    assert.deepEqual(out, rects);
});

test('an empty selection is refused', () => {
    const rects = alignTable();

    const [out, reason] = alignRects(rects, [], 'left');
    assert.equal(reason, 'no control is selected');
    assert.deepEqual(out, rects);

    const [, reasonNotList] = alignRects(rects, 5, 'left');
    assert.equal(reasonNotList, 'the selection is not a list of names');
});

// ===========================================================================
// The shared table of the align tests.
//
// $root is [0 0 400 300]; Panel is [20 20 360 260], a child of the root, so its edges are
// 20 and 380 across, 20 and 280 up and its centre is (200, 150). Alpha is [40 220 60 20]
// (left 40, right 100, centre x 70; bottom 220, top 240, centre y 230); Beta is [120 120 80
// 40] (left 120, right 200, centre x 160; bottom 120, top 160, centre y 140); Gamma is
// [260 40 100 60] (left 260, right 360, centre x 310; bottom 40, top 100, centre y 70). The
// three are children of Panel; Outsider is a child of the app root.
function alignTable() {
    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 400, 300, false));
    rel.push(row('Panel', '', 20, 20, 360, 260, false));
    rel.push(row('Alpha', 'Panel', 40, 220, 60, 20, false));
    rel.push(row('Beta', 'Panel', 120, 120, 80, 40, false));
    rel.push(row('Gamma', 'Panel', 260, 40, 100, 60, false));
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

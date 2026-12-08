// The grid solver (Task 34): the pure function that sizes a uigridlayout's rows and columns.
// Every expectation here is computed by hand; the measure is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveGrid } from '../../src/core/grid.mjs';

// A measure stub: the child's name maps to a natural [w, h]; an unknown child is [10, 10].
function measureOf(sizes) {
    return (name) => sizes[name] ?? [10, 10];
}

test('numeric rows and columns are exact', () => {
    const answer = solveGrid({
        rows: [80, 120],
        columns: [100],
        width: 100,
        height: 280,
        padding: 0,
        rowSpacing: 0,
        columnSpacing: 0,
        children: [{ name: 'A', row: 1, column: 1 }],
    }, measureOf({}));
    // y up: the first row is the top row, so its top is 280 - 80 = 200; the second follows.
    assert.deepEqual(answer.rows, [{ top: 200, height: 80 }, { top: 80, height: 120 }]);
    assert.deepEqual(answer.columns, [{ left: 0, width: 100 }]);
    assert.equal(answer.approximate, false);
    assert.equal(answer.failed, undefined);
});

test('fit takes the natural size of the children', () => {
    const answer = solveGrid({
        rows: ['fit'],
        columns: ['1x'],
        width: 200,
        height: 300,
        padding: 0,
        rowSpacing: 0,
        columnSpacing: 0,
        children: [
            { name: 'B', row: 1, column: 1 },       // measures 22 high
            { name: 'C', row: 1, column: 1 },       // measures 30 high
        ],
    }, measureOf({ B: [22, 22], C: [10, 30] }));
    // the greatest natural height of the row's children wins: 30, and 1x takes the rest.
    assert.deepEqual(answer.rows, [{ top: 270, height: 30 }]);
    assert.deepEqual(answer.columns, [{ left: 0, width: 200 }]);
    assert.equal(answer.approximate, true);
});

test('1x shares what is left equally', () => {
    const answer = solveGrid({
        rows: ['1x'],
        columns: [100, '1x', '1x'],
        width: 400,
        height: 100,
        padding: 10,
        rowSpacing: 10,
        columnSpacing: 10,
        children: [],
    }, measureOf({}));
    // What is left is 400 - 2·10 of padding - 2·10 of spacing (three columns make two gaps)
    // - 100 exact = 260, so each 1x takes 130. Content width 380: lefts 0, 110, 250.
    assert.deepEqual(answer.columns, [
        { left: 0, width: 100 },
        { left: 110, width: 130 },
        { left: 250, width: 130 },
    ]);
    // the one 1x row takes the content height whole: 100 - 2·10 = 80, top 0 in the content box.
    assert.deepEqual(answer.rows, [{ top: 0, height: 80 }]);
});

test('a remainder goes to the last 1x', () => {
    const answer = solveGrid({
        rows: ['1x'],
        columns: [100, '1x', '1x'],
        width: 401,
        height: 100,
        padding: 10,
        rowSpacing: 10,
        columnSpacing: 10,
        children: [],
    }, measureOf({}));
    // What is left is 401 - 20 - 20 - 100 = 261: 130 a share, the 1 that no share absorbs
    // to the last 1x, which takes 131.
    assert.deepEqual(answer.columns, [
        { left: 0, width: 100 },
        { left: 110, width: 130 },
        { left: 250, width: 131 },
    ]);
});

test('padding and the spacings come off before 1x shares', () => {
    const answer = solveGrid({
        rows: ['1x', '1x'],
        columns: ['1x'],
        width: 500,
        height: 300,
        padding: 15,
        rowSpacing: 7,
        columnSpacing: 3,
        children: [],
    }, measureOf({}));
    // The content height is 300 - 2·15 = 270; one spacing of 7 between two rows leaves 263;
    // a share is floor(263 / 2) = 131 and the 1 left goes to the last 1x, which takes 132.
    // y up: the first row's top is 270 - 131 = 139, and 139 - 7 - 132 puts the second at 0.
    assert.deepEqual(answer.rows, [{ top: 139, height: 131 }, { top: 0, height: 132 }]);
    // the content width is 500 - 30 = 470, all of it the one 1x column.
    assert.deepEqual(answer.columns, [{ left: 0, width: 470 }]);
    assert.equal(answer.approximate, true);
});

test('a child spans rows or columns', () => {
    const answer = solveGrid({
        rows: ['fit', 40],
        columns: ['1x'],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 0,
        columnSpacing: 0,
        children: [
            { name: 'D', row: [1, 2], column: 1 },  // the span reaches into the fit row
            { name: 'E', row: 2, column: 1 },       // lives in the numeric row alone
        ],
    }, measureOf({ D: [50, 30], E: [10, 22] }));
    // D spans rows 1 and 2, but the numeric 40 already covers its 30: the fit row grows not.
    // y up: the fit row's top is 200 - 0 = 200, and the numeric row sits below it at 160.
    assert.deepEqual(answer.rows, [{ top: 200, height: 0 }, { top: 160, height: 40 }]);
});

// ===========================================================================
// Sequential multi-track fit sizing (design 2026-12-08): a spanning child repairs only its
// deficit, once, over the fit tracks it spans, in the order the caller listed the children.

test('a multi-track fit span distributes only its deficit', () => {
    const answer = solveGrid({
        rows: ['fit', 'fit'],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // spans both rows, 62 high
            { name: 'One', row: 1, column: 1 },
            { name: 'Two', row: 2, column: 1 },
        ],
    }, measureOf({ Field: [50, 62], One: [10, 16], Two: [10, 16] }));
    // The baselines are 16 a row; the span occupies 16 + 16 + 10 of spacing = 42, so the
    // deficit 62 - 42 = 20 splits equally: 26 a row.
    assert.deepEqual(answer.rows.map((line) => line.height), [26, 26]);

    const uneven = solveGrid({
        rows: ['fit', 'fit'],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Button', row: 1, column: 1 },       // 22 high
            { name: 'Label', row: 2, column: 1 },        // 16 high
        ],
    }, measureOf({ Field: [50, 62], Button: [60, 22], Label: [10, 16] }));
    // The baselines are 22 and 16; the span occupies 48, the deficit 14 splits 7 a row.
    assert.deepEqual(uneven.rows.map((line) => line.height), [29, 23]);

    const reversed = solveGrid({
        rows: ['fit', 'fit'],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Label', row: 1, column: 1 },        // 16 high
            { name: 'Button', row: 2, column: 1 },       // 22 high
        ],
    }, measureOf({ Field: [50, 62], Button: [60, 22], Label: [10, 16] }));
    // The markers swapped rows, so the baselines are 16 and 22 and the answer mirrors.
    assert.deepEqual(reversed.rows.map((line) => line.height), [23, 29]);
});

test('overlapping multi-track fit spans repair in child order', () => {
    const sizes = { rows: ['fit', 'fit', 'fit'], columns: [100] };
    const frame = {
        ...sizes,
        width: 100,
        height: 300,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
    };
    const measures = { Button: [60, 22], Top: [10, 16], Bottom: [10, 16], A: [50, 62], B: [40, 62] };
    const answer = solveGrid({
        ...frame,
        children: [
            { name: 'Button', row: 1, column: 1 },
            { name: 'Top', row: 2, column: 1 },
            { name: 'Bottom', row: 3, column: 1 },
            { name: 'A', row: [1, 2], column: 1 },       // 62 high
            { name: 'B', row: [2, 3], column: 1 },       // 62 high
        ],
    }, measureOf(measures));
    // A repairs first: 22+16+10 occupied, +7 a row -> 29, 23. Then B sees 23+16+10 = 49,
    // and its deficit 13 splits 6.5 a row.
    assert.deepEqual(answer.rows.map((line) => line.height), [29, 29.5, 22.5]);

    const reversed = solveGrid({
        ...frame,
        children: [
            { name: 'Button', row: 1, column: 1 },
            { name: 'Top', row: 2, column: 1 },
            { name: 'Bottom', row: 3, column: 1 },
            { name: 'B', row: [2, 3], column: 1 },       // 62 high, created first now
            { name: 'A', row: [1, 2], column: 1 },       // 62 high
        ],
    }, measureOf(measures));
    // B repairs first: 16+16+10 occupied, +10 a row -> 22, 26, 26. Then A sees 22+26+10
    // = 58, and its deficit 4 splits 2 a row.
    assert.deepEqual(reversed.rows.map((line) => line.height), [24, 28, 26]);
});

test('fixed tracks and spacing reduce a multi-track fit deficit', () => {
    const answer = solveGrid({
        rows: [50, 'fit'],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Label', row: 2, column: 1 },        // 16 high
        ],
    }, measureOf({ Field: [50, 62], Label: [10, 16] }));
    // The span occupies 50 + 16 + 10 = 76, more than the 62: nothing to repair.
    assert.deepEqual(answer.rows.map((line) => line.height), [50, 16]);

    const tight = solveGrid({
        rows: [10, 'fit'],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Label', row: 2, column: 1 },        // 16 high
        ],
    }, measureOf({ Field: [50, 62], Label: [10, 16] }));
    // The span occupies 10 + 16 + 10 = 36, the deficit 26 grows the fit row from 16 to 42.
    assert.deepEqual(tight.rows.map((line) => line.height), [10, 42]);

    const noFit = solveGrid({
        rows: [10, 50],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // spans, but no fit track to grow
            { name: 'Label', row: 2, column: 1 },
        ],
    }, measureOf({ Field: [50, 62], Label: [10, 16] }));
    assert.deepEqual(noFit.rows.map((line) => line.height), [10, 50]);
});

test('a span containing 1x leaves fit at its single-track baseline', () => {
    const answer = solveGrid({
        rows: ['fit', '1x'],
        columns: [100],
        width: 100,
        height: 500,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Top', row: 1, column: 1 },          // 16 high
            { name: 'Bottom', row: 2, column: 1 },
        ],
    }, measureOf({ Field: [50, 62], Top: [10, 16], Bottom: [10, 16] }));
    // The 1x row supplies the flexible extent, so the fit row keeps its 16 baseline and
    // 1x takes 500 - 16 - 10 = 474.
    assert.deepEqual(answer.rows.map((line) => line.height), [16, 474]);

    const small = solveGrid({
        rows: ['fit', '1x'],
        columns: [100],
        width: 100,
        height: 40,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Top', row: 1, column: 1 },          // 16 high
            { name: 'Bottom', row: 2, column: 1 },
        ],
    }, measureOf({ Field: [50, 62], Top: [10, 16], Bottom: [10, 16] }));
    // What is left clamps at zero: 1x takes 40 - 16 - 10 = 14.
    assert.deepEqual(small.rows.map((line) => line.height), [16, 14]);

    const flipped = solveGrid({
        rows: ['1x', 'fit'],
        columns: [100],
        width: 100,
        height: 500,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Top', row: 1, column: 1 },
            { name: 'Bottom', row: 2, column: 1 },       // 16 high
        ],
    }, measureOf({ Field: [50, 62], Top: [10, 16], Bottom: [10, 16] }));
    assert.deepEqual(flipped.rows.map((line) => line.height), [474, 16]);

    const flippedSmall = solveGrid({
        rows: ['1x', 'fit'],
        columns: [100],
        width: 100,
        height: 40,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Field', row: [1, 2], column: 1 },   // 62 high
            { name: 'Top', row: 1, column: 1 },
            { name: 'Bottom', row: 2, column: 1 },       // 16 high
        ],
    }, measureOf({ Field: [50, 62], Top: [10, 16], Bottom: [10, 16] }));
    assert.deepEqual(flippedSmall.rows.map((line) => line.height), [14, 16]);
});

test('duplicate multi-track spans do not grow twice', () => {
    const answer = solveGrid({
        rows: ['fit', 'fit'],
        columns: [100],
        width: 100,
        height: 200,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Button', row: 1, column: 1 },       // 22 high
            { name: 'Label', row: 2, column: 1 },        // 16 high
            { name: 'First', row: [1, 2], column: 1 },   // 62 high
            { name: 'Second', row: [1, 2], column: 1 },  // 62 high, the same span again
        ],
    }, measureOf({ Button: [60, 22], Label: [10, 16], First: [50, 62], Second: [50, 62] }));
    // The first span repairs to 29, 23; the second occupies 29 + 23 + 10 = 62 already,
    // so its deficit is zero and nothing grows again.
    assert.deepEqual(answer.rows.map((line) => line.height), [29, 23]);
});

test('multi-track fit shares one measurement across both axes', () => {
    let calls = 0;
    const measure = (name) => {
        calls += 1;
        return { Area: [62, 62] }[name] ?? [10, 10];
    };
    const answer = solveGrid({
        rows: ['fit', 'fit'],
        columns: ['fit', 'fit'],
        width: 62,
        height: 62,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 10,
        children: [{ name: 'Area', row: [1, 2], column: [1, 2] }],
    }, measure);
    // Each axis occupies 0 + 0 + 10 = 10, the deficit 52 splits 26 a track on both axes.
    assert.deepEqual(answer.rows.map((line) => line.height), [26, 26]);
    assert.deepEqual(answer.columns.map((line) => line.width), [26, 26]);
    // The per-solve memo answers the one measurement for both axes: one call, no more.
    assert.equal(calls, 1);
});

test('invalid multi-track measurements add no fit deficit', () => {
    const good = { Good: [62, 62] };
    const frame = {
        rows: ['fit', 'fit', 'fit'],
        columns: [100],
        width: 100,
        height: 300,
        padding: 0,
        rowSpacing: 10,
        columnSpacing: 0,
        children: [
            { name: 'Bad', row: [1, 2], column: 1 },     // measures nothing usable
            { name: 'Good', row: [2, 3], column: 1 },    // 62 high
        ],
    };
    const nullAnswer = solveGrid(frame, measureOf({ ...good, Bad: null }));
    // Bad's null adds nothing; Good repairs rows 2 and 3 from occupied 10 by +26 each.
    assert.deepEqual(nullAnswer.rows.map((line) => line.height), [0, 26, 26]);

    const malformedAnswer = solveGrid(frame, measureOf({ ...good, Bad: [42] }));
    // Bad's malformed one-number measure adds nothing either; the answer stands without NaN.
    assert.deepEqual(malformedAnswer.rows.map((line) => line.height), [0, 26, 26]);
    assert.equal(malformedAnswer.rows.some((line) => Number.isNaN(line.height)), false);
});

test('a size that is none of the three fails the grid', () => {
    const answer = solveGrid({
        rows: [80, 'auto'],                        // a variable's stand-in: none of the three
        columns: [100],
        width: 100,
        height: 280,
        padding: 0,
        rowSpacing: 0,
        columnSpacing: 0,
        children: [{ name: 'A', row: 1, column: 1 }],
    }, measureOf({}));
    assert.equal(answer.failed, true);
    assert.equal(typeof answer.reason, 'string');
    assert.equal(answer.rows, undefined);
    assert.equal(answer.columns, undefined);
    assert.equal(answer.approximate, undefined);
});

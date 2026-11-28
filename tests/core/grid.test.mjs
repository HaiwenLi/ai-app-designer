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
    // D spans rows 1 and 2, so its 30 measures into the fit row; E's 22 does not.
    // y up: the fit row's top is 200 - 30 = 170, and the numeric row sits below it at 130.
    assert.deepEqual(answer.rows, [{ top: 170, height: 30 }, { top: 130, height: 40 }]);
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

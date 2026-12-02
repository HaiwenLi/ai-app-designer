// Defect C3 (the reader-coerced grid index): sessionLayout.mjs's gridIndexOf keeps only a
// finite number or a length-2 pair, so a Layout.Row the reader coerced - the vector [1],
// the logical true - answers null and gridChildrenOf skips the child: the control is not
// drawn, while a bare 1 draws. MATLAB treats [1] and true as row 1: src/core/
// parseComponents.mjs's toGridValue already answers it that way (gridNumber reads Layout.Row
// through it, and that is what marks the control grid-placed), so the pin here is the
// parity: through gridParamsOf's children - the deepest exported seam that reaches
// gridIndexOf - [1] with a numeric Column is placed in the solver's row 1, true behaves as
// 1, false as 0, and the number and the span the reader already owned keep their answers.
// The literals stand in the shapes literalInfo gives the model: a vector is an array of one
// row, so [1] is [[1]]; a logical is a boolean.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridParamsOf } from '../../src/web/sessionLayout.mjs';

// The one-grid model the pins read: a uigridlayout of M x N '1x' cells and one explicit
// child, with PROP the child's Layout.Row literal as literalInfo stores it.
function oneChildModel(rowLiteral, columnLiteral, gridSize) {
    const grid = {
        name: 'G',
        type: 'uigridlayout',
        parent: 'Fig',
        gridSize,
        props: [],
        args: [],
    };
    const child = {
        name: 'Btn',
        type: 'uibutton',
        parent: 'G',
        autoPlaced: false,
        props: [
            { name: 'Layout.Row', isLiteral: true, literal: rowLiteral, line: 6 },
            { name: 'Layout.Column', isLiteral: true, literal: columnLiteral, line: 7 },
        ],
        args: [],
    };
    return { controls: [grid, child], unowned: [] };
}

// The children gridParamsOf hands the solver, one entry { name, row, column } or none.
function childrenOf(rowLiteral, columnLiteral, gridSize) {
    const model = oneChildModel(rowLiteral, columnLiteral, gridSize);
    return gridParamsOf(model.controls[0], { w: 440, h: 320 }, model).children
        .filter((child) => child.name === 'Btn');
}

test('a Row of [1] with a numeric Column is placed in the solver\'s row 1', () => {
    assert.deepEqual(childrenOf([[1]], 1, [1, 1]), [{ name: 'Btn', row: 1, column: 1 }]);
});

test('a Row of true behaves as 1', () => {
    assert.deepEqual(childrenOf(true, 2, [1, 2]), [{ name: 'Btn', row: 1, column: 2 }]);
});

test('a Row of false coerces as 0, the way toGridValue answers it', () => {
    assert.deepEqual(childrenOf(false, 1, [1, 1]), [{ name: 'Btn', row: 0, column: 1 }]);
});

test('a bare number keeps its answer and a span keeps its pair', () => {
    assert.deepEqual(childrenOf(1, 1, [1, 1]), [{ name: 'Btn', row: 1, column: 1 }]);
    assert.deepEqual(childrenOf([[1, 2]], 1, [2, 1]), [{ name: 'Btn', row: [1, 2], column: 1 }]);
});

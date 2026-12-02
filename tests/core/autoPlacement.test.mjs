// The autoPlaced flag of slice A (Task 2): a control whose parent names a uigridlayout of
// the model and whose file assigns it no Layout.Row line and no Layout.Column line - literal
// or not - carries autoPlaced true, while gridPlaced, row and column keep today's formulas,
// so an auto child stays gridPlaced false with NaN row and column. A partial line (one of
// the two dimensions only) and a variable on a Layout line are not auto-placement. Nothing
// here is evaluated: the non-literal Layout line is read from the model's unowned list, the
// way gridIndexOf reads it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The model of the auto-placement fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('auto_grid_app.m'), 'auto_grid_app.m');
    return parseComponents(src);
}

// The Source of a little app file written here as text. The reader takes bytes, so the text
// becomes the bytes directly and nothing is written.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((c) => c.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

test("the fixture's auto children are flagged and carry no cell", async () => {
    const m = await fixtureModel();

    // the eleven children the file leaves to MATLAB's auto-placement
    const auto = ['$autoA', '$autoB', '$autoC', '$autoD', '$mixA', '$mixB',
        '$growA', '$growB', '$growC', '$tg', '$posChild'];
    for (const name of auto) {
        const control = controlOf(m, name);
        assert.equal(control.autoPlaced, true, `${name} is auto-placed`);
        assert.equal(control.gridPlaced, false, `${name} is not grid-placed`);
        assert.ok(Number.isNaN(control.row), `${name} keeps no row number`);
        assert.ok(Number.isNaN(control.column), `${name} keeps no column number`);
    }

    const span = controlOf(m, '$mixSpan');
    assert.equal(span.autoPlaced, false, 'an explicit span is not auto-placed');
    assert.equal(span.gridPlaced, true, 'an explicit span is grid-placed');

    const held = controlOf(m, '$held');
    assert.equal(held.autoPlaced, false, 'a variable on Layout.Row is not auto-placed');
    assert.equal(held.gridPlaced, false, 'a variable on Layout.Row places nothing');

    for (const name of ['$gAuto', '$mainTab', '$tabLabel', 'UIFigure']) {
        assert.equal(controlOf(m, name).autoPlaced, false, `${name} is not auto-placed`);
    }

    for (const control of m.controls) {
        assert.equal(typeof control.autoPlaced, 'boolean',
            `${control.name} carries a boolean autoPlaced`);
    }
});

test('a partial line is not auto-placement', () => {
    const m = parseComponents(sourceOf([
        'classdef PartialApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [2 2]);',
        '            app.Part = uilabel(app.Grid);',
        '            app.Part.Layout.Row = 1;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const part = controlOf(m, 'Part');
    assert.equal(part.autoPlaced, false, 'one of the two lines is not auto-placement');
    assert.equal(part.gridPlaced, true, "today's gridPlaced stands on the one literal line");
});

test('a variable on Layout.Row is not auto-placement', async () => {
    // the fixture's $held is the case: the parent is a grid of the model, but the line
    // assigns a variable, so nothing is evaluated and no flag is set
    const m = await fixtureModel();
    assert.equal(controlOf(m, '$held').autoPlaced, false,
        'the held label is not auto-placed');

    const both = parseComponents(sourceOf([
        'classdef BothApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Grid = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Both = uilabel(app.Grid);',
        '            app.Both.Layout.Column = 1;',
        '            app.Both.Layout.Row = someRow;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const control = controlOf(both, 'Both');
    assert.equal(control.autoPlaced, false, 'a variable on Layout.Row is not auto-placement');
    assert.equal(control.gridPlaced, true, 'the literal column still places the control');
});

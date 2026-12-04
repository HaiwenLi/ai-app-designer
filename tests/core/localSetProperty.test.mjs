// The literal properties of the local containers (Task 4): makeSetProperty writes the file's
// own left-hand side - the variable head for an assignment, or a splice of one creation pair -
// so the bytes app.$ never appear; Layout.Row and Layout.Column are ordinary property edits;
// and a size list counts as a literal for RowHeight and ColumnWidth. Nothing of a value's
// text is ever evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TextEncoder } from 'node:util';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The model of the grid-idiom fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('local_grid_app.m'), 'local_grid_app.m');
    return parseComponents(src);
}

// The model of an app the test writes itself, in the shape sourceOf builds.
function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text)));
}

// The number of the line that carries TEXT, 1 based - the tests find their lines by their
// text, never by a hardcoded number.
function lineOf(model, text) {
    const at = model.lines.findIndex((line) => line.includes(text));
    assert.ok(at >= 0, `the file carries a line with ${text}`);
    return at;
}

// The line's own indent, the bytes every rewrite keeps.
function indentOf(line) {
    return /^[ \t]*/.exec(line)[0];
}

test('an assignment uses the variable, not app.$name', async () => {
    const m = await fixtureModel();

    const [op, reason] = makeOp(m, 'setProperty', '$gMain', 'RowHeight', "{30, '1x'}");
    assert.equal(reason, '', `the mixed cell is a literal for RowHeight: ${reason}`);

    const at = lineOf(m, "gMain.RowHeight = {25, '1x'}");
    const line = m.lines[at];
    const indent = indentOf(line);
    assert.equal(op.line, at + 1);
    // byte discipline: the rewritten line is the old line with only the value swapped
    assert.equal(op.expect, indent + "gMain.RowHeight = {25, '1x'};");
    assert.equal(op.text, indent + "gMain.RowHeight = {30, '1x'};");
    assert.ok(!op.text.includes('app.$'), 'no written line ever carries app.$');
});

test('a constructor pair is spliced', async () => {
    const m = await fixtureModel();

    const [op, reason] = makeOp(m, 'setProperty', '$titleLbl', 'Text', "'Renamed'");
    assert.equal(reason, '');

    const at = lineOf(m, 'titleLbl = uilabel(gMain,');
    const line = m.lines[at];
    const indent = indentOf(line);
    assert.equal(op.line, at + 1, 'the operation anchors on the creation line');
    // byte discipline: the indent, the head, the other pair and the terminator all stay -
    // only the one quoted value changes
    assert.equal(op.expect, indent + "titleLbl = uilabel(gMain, 'Text', 'Title');");
    assert.equal(op.text, indent + "titleLbl = uilabel(gMain, 'Text', 'Renamed');");
    assert.ok(!op.text.includes('app.$'), 'no written line ever carries app.$');
});

test('Value and a span commit', async () => {
    const m = await fixtureModel();

    // the paired Value of the creation line splices, the style word stays
    let at = lineOf(m, 'valueField = uieditfield(gMain,');
    let line = m.lines[at];
    let indent = indentOf(line);
    const [valueOp, valueReason] = makeOp(m, 'setProperty', '$valueField', 'Value', '4');
    assert.equal(valueReason, '');
    assert.equal(valueOp.line, at + 1);
    assert.equal(valueOp.expect, indent + "valueField = uieditfield(gMain, 'numeric', 'Value', 3);");
    assert.equal(valueOp.text, indent + "valueField = uieditfield(gMain, 'numeric', 'Value', 4);");
    assert.ok(!valueOp.text.includes('app.$'));

    // Layout.Row is an ordinary property edit: one line, the shared cell not mentioned
    at = lineOf(m, 'titleLbl.Layout.Row = 1');
    line = m.lines[at];
    indent = indentOf(line);
    const [rowOp, rowReason] = makeOp(m, 'setProperty', '$titleLbl', 'Layout.Row', '2');
    assert.equal(rowReason, '');
    assert.equal(rowOp.line, at + 1);
    assert.equal(rowOp.text, indent + 'titleLbl.Layout.Row = 2;');
    assert.ok(!rowOp.text.includes('Column'), 'the edit does not mention the shared cell');
    assert.ok(!rowOp.text.includes('app.$'));
});

test('a non-literal constructor value has no edit', async () => {
    const m = await fixtureModel();

    const [op, reason] = makeOp(m, 'setProperty', '$exprBtn', 'Text', "'X'");
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
});

// The splice finds a pair by its position, never by its name bytes alone: a name sits where
// a name slot sits, and a value that merely reads the same never takes it (review fix a).
test('a pair name matches at its own slot, never at a value slot', () => {
    // the real 'FontSize', 12 pair stands behind a 'FontSize' that is a value of Text
    const m = modelOf([
        'classdef PairSlotsApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            w = uibutton(app.UIFigure, 'Text', 'FontSize', 'FontSize', 12);",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));

    const [op, reason] = makeOp(m, 'setProperty', '$w', 'FontSize', '14');
    assert.equal(reason, '', `the real pair splices: ${reason}`);
    assert.equal(op.expect, "            w = uibutton(app.UIFigure, 'Text', 'FontSize', 'FontSize', 12);");
    assert.equal(op.text, "            w = uibutton(app.UIFigure, 'Text', 'FontSize', 'FontSize', 14);",
        'only the 12 changes');
    assert.ok(!op.text.includes('app.$'));
});

test('a name-equal value never takes the name slot', () => {
    // three 'FontSize' strings: Text's value, the name itself, and the pair's own value -
    // the value after the name is the one that changes, the earlier bytes stay
    const m = modelOf([
        'classdef NameSlotsApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            w = uibutton(app.UIFigure, 'Text', 'FontSize', 'FontSize', 'FontSize');",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));

    const [op, reason] = makeOp(m, 'setProperty', '$w', 'FontSize', "'Z'");
    assert.equal(reason, '', `the pair splices: ${reason}`);
    assert.equal(op.expect, "            w = uibutton(app.UIFigure, 'Text', 'FontSize', 'FontSize', 'FontSize');");
    assert.equal(op.text, "            w = uibutton(app.UIFigure, 'Text', 'FontSize', 'FontSize', 'Z');",
        "the pair's value changes, Text's value keeps its bytes");
});

// A later unowned statement with the file's own variable head shadows the edited line the
// same way an app-bound head does (review fix b).
test('a later local assignment shadows the edited literal and is refused', () => {
    const m = modelOf([
        'classdef LaterLocalApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = {10};',
        '            g.RowHeight = later;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));

    const [op, reason] = makeOp(m, 'setProperty', '$g', 'RowHeight', '{20}');
    assert.equal(op.length, 0, 'the shadowed edit is refused');
    assert.match(reason, /later/, 'the reason names the later statement');
    assert.match(reason, /RowHeight/);
});

test('a local edit without a later assignment goes through', () => {
    const m = modelOf([
        'classdef PlainLocalApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = {10};',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));

    const [op, reason] = makeOp(m, 'setProperty', '$g', 'RowHeight', '{20}');
    assert.equal(reason, '', `the unshadowed edit goes through: ${reason}`);
    assert.equal(op.text, '            g.RowHeight = {20};');
    assert.ok(!op.text.includes('app.$'));
});

// The plan's Inspector row: overlap is NOT refused - two occupants of one cell keep their
// own lines. Pinned here because the review found no test asserting it (the fix round's
// fifth finding).
test('two occupants of one cell are not refused', async () => {
    const m = await fixtureModel();

    // $valueField moves into $choice's cell (2, 2): no refusal, and the file's own line
    // changes - the other occupant keeps its line untouched
    const [op, reason] = makeOp(m, 'setProperty', '$valueField', 'Layout.Column', '2');
    assert.equal(reason, '', `the shared cell is not refused: ${reason}`);
    const at = lineOf(m, 'valueField.Layout.Column = 1');
    assert.equal(op.line, at + 1);
    assert.equal(op.text, indentOf(m.lines[at]) + 'valueField.Layout.Column = 2;');

    const [out, report] = applyOps(m, [op]);
    assert.deepEqual(report.applied, [true], 'the overlap edit applies');
    const choiceAt = lineOf(m, 'choice.Layout.Column');
    assert.ok(out.lines[choiceAt].includes('choice.Layout.Column = 2;'),
        'the other occupant keeps its own line');
});


// ===========================================================================
// The cross-review fix round (ruling C2): the setProperty splice of a value written with
// double quotes succeeds. At base the arg scanner took only the apostrophe, so the planner
// answered "no line that assigns the property Text"; the scanner skips a double-quoted
// string now, the "" doubling rule and no transpose test, and the existing readers read.

test('a setProperty splice splices a double-quoted value', () => {
    const source = [
        'classdef sample_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        G',
        '        L',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.G = uigridlayout(app.UIFigure);',
        "            app.L = uilabel(app.G, 'Text', \"Hi, there\");",
        '        end',
        '    end',
        'end',
        '',
    ];
    const m = parseComponents(readAppSource(new TextEncoder().encode(source.join('\n'))));
    const [op, reason] = makeOp(m, 'setProperty', 'L', 'Text', "'Bye now'");
    assert.equal(reason, '');
    assert.equal(op.kind, 'setProperty');
    const [out, report] = applyOps(m, [op]);
    assert.deepEqual(report.applied, [true]);
    assert.equal(out.lines.find((l) => l.includes('app.L = uilabel')),
        "            app.L = uilabel(app.G, 'Text', 'Bye now');");
});

// v1's tests/applyOps_test.m: planning one edit of a model and replaying it. Nothing is written to
// a file - applyOps answers a new model and the model given is never changed - and nothing of a
// file's text is ever evaluated. addCallback is Task 26; PORTED.md names the rows.
// v1 wrote its little apps into a temporary folder; the reader takes bytes, so the text becomes
// bytes with the UTF-8 encoder and no file is touched. v1's writeApp has no port for that reason:
// its helper here is sourceOf.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { corpusCopy, skipWithout, fixtureBytes } from '../helpers/env.mjs';

test('set property rewrites exactly one line', async () => {
    const m = await readFixtureModel();

    const [op, reason] = makeOp(m, 'setProperty', 'StartButton', 'FontSize', '14');
    assert.equal(reason, '');
    assert.equal(op.kind, 'setProperty');
    assert.equal(op.line, m.lines.indexOf('    app.StartButton.FontSize = 13;') + 1,
        'the operation names the line of the assignment');
    assert.equal(op.expect, '    app.StartButton.FontSize = 13;');
    assert.equal(op.text, '    app.StartButton.FontSize = 14;');

    const [m2, report] = applyOps(m, op);
    assert.ok(report.applied[0]);
    assert.equal(m2.lines.filter((line, k) => line !== m.lines[k]).length, 1,
        'exactly one line of the file differs');
    assert.equal(m2.lines[op.line - 1], '    app.StartButton.FontSize = 14;');
    assert.equal(report.skipped.length, 0);
});

test('operation is skipped when the target moved', async () => {
    const m = await readFixtureModel();

    const [op] = makeOp(m, 'setProperty', 'StartButton', 'FontSize', '14');
    // the file was changed outside the tool after the operation was made
    m.lines[op.line - 1] = '    app.StartButton.FontSize = 99;';

    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], false);
    assert.equal(report.skipped.length, 1);
    assert.equal(report.skipped[0].opIndex, 1);
    assert.match(report.skipped[0].reason, /no longer matches/);
    assert.deepEqual(m2.lines, m.lines, 'no line changed');
});

test('two operations on one line both apply', async () => {
    // After an operation is applied its expected text becomes its own new text, so a second
    // operation on the same line still applies instead of being skipped as a line that no longer
    // matches.

    const m = await readFixtureModel();

    const [op1] = makeOp(m, 'setProperty', 'StartButton', 'FontSize', '14');
    const [op2] = makeOp(m, 'setProperty', 'StartButton', 'FontSize', '15');
    assert.equal(op1.line, op2.line, 'both operations name the same line');
    assert.equal(op1.expect, op2.expect);

    const [m2, report] = applyOps(m, [op1, op2]);
    assert.deepEqual(report.applied, [true, true]);
    assert.equal(m2.lines[op1.line - 1], '    app.StartButton.FontSize = 15;',
        'the second operation wins, as the later edit');
});

test('anchor is the last of three identical assignments', async () => {
    // The fixture assigns HorizontalAlignment three times in a row with the same text. The
    // operation must land on the third line, by line number and never by matching text, and the
    // first two lines must stay untouched.

    const m = await readFixtureModel();

    const label = m.controls.find((control) => control.name === 'TagLabel');
    const props = label.props.filter((prop) => prop.name === 'HorizontalAlignment');
    assert.equal(props.length, 3);
    assert.equal(new Set(props.map((prop) => prop.valueText)).size, 1,
        'the three assignments carry the same text, so text cannot tell them apart');

    const [op, reason] = makeOp(m, 'setProperty', 'TagLabel', 'HorizontalAlignment', "'right'");
    assert.equal(reason, '');
    assert.equal(op.line, props[2].line, 'the anchor is the last assignment, by line number');

    const [m2, report] = applyOps(m, op);
    assert.ok(report.applied[0]);
    assert.equal(m2.lines[props[2].line - 1],
        "            app.TagLabel.HorizontalAlignment = 'right';");
    assert.equal(m2.lines[props[0].line - 1], m.lines[props[0].line - 1],
        'the first assignment is untouched');
    assert.equal(m2.lines[props[1].line - 1], m.lines[props[1].line - 1],
        'the second assignment is untouched');
});

test('make op refuses unsafe operations', async () => {
    const m = await readFixtureModel();

    // a value that is not a literal
    let [op, reason] = makeOp(m, 'setProperty', 'TagLabel', 'Text', 'someIconPath');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
    assert.match(reason, /literal/);

    // a control with no Position line
    [op, reason] = makeOp(m, 'setPosition', 'StartButton', [10, 10, 100, 20], '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
    assert.match(reason, /Position/);

    // a control that a grid places
    [op, reason] = makeOp(m, 'setPosition', 'TagLabel', [1, 1, 5, 5], '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
    assert.match(reason, /grid/);

    // the geometry of a grid-placed control is read-only, its other properties stay editable
    [op, reason] = makeOp(m, 'setProperty', 'TagLabel', 'Layout.Row', '2');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
    assert.match(reason, /read-only/);
    [op, reason] = makeOp(m, 'setProperty', 'TagLabel', 'Text', "'tag'");
    assert.notEqual(op.length, 0, 'an ordinary property of a grid-placed control is editable');
    assert.equal(reason, '');

    // a position that is not four finite numbers
    [op, reason] = makeOp(m, 'setPosition', 'Axes', [10, 10, 100], '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');

    [op, reason] = makeOp(m, 'addCallback', 'StartButton', 'ButtonPushedFcn', '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');

    // a control the file does not create
    [op, reason] = makeOp(m, 'setProperty', 'Nope', 'Text', "'x'");
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');

    // a kind that is not one of the three
    [op, reason] = makeOp(m, 'deleteControl', 'TagLabel', '', '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
});

test('edit is refused when a later statement overrides it', () => {
    // The real app writes a literal UIFigure.Position at line 806 and centers it with round(...)
    // at lines 1193-1194. Editing the literal would change the file and never the window, so the
    // operation must be refused.

    const m = parseComponents(sourceOf([
        'classdef LaterOverrideApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 300 200];',
        '            app.UIFigure.Position = round([100 100 300 200]);',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function UnusedFcn(app, event)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    let [op, reason] = makeOp(m, 'setPosition', 'UIFigure', [10, 10, 300, 200], '');
    assert.equal(op.length, 0, 'a position the app overrides is refused');
    assert.notEqual(reason, '');
    assert.match(reason, /later/, 'the reason names the later statement');
    assert.match(reason, /Position/);

    [op, reason] = makeOp(m, 'setProperty', 'UIFigure', 'Position', '[10 10 300 200]');
    assert.equal(op.length, 0, 'the same rule holds for setProperty of Position');
    assert.notEqual(reason, '');
    assert.match(reason, /later/);
});

test('numbers are written without float noise, and the opened model is not changed', async () => {
    const model = parseComponents(readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m'));
    const [op, why] = makeOp(model, 'setPosition', 'Axes', [220.1 + 0.2, 420, 300, 200], '');
    assert.equal(why, '');
    assert.equal(applyOps(model, op)[0].src.lines[71], '            app.Axes.Position = [220.3 420 300 200];');
    assert.equal(model.src.lines[71], '            app.Axes.Position = [220 420 300 200];');
});

test('on the OTF app an edit of UIFigure.Position is refused, because later lines override it', async (t) => {
    const copy = await corpusCopy('ot'); if (!copy) return skipWithout(t, 'ot');
    t.after(copy.cleanup);
    const model = parseComponents(readAppSource(copy.bytes, copy.path));
    const [, why] = makeOp(model, 'setPosition', 'UIFigure', [10, 20, 1193, 962], '');
    assert.notEqual(why, '');
    assert.match(why, /119[34]/);                  // the overriding line is named
});

test('add callback inserts binding and method', async () => {
    const m = await readFixtureModel();

    const [op, reason] = makeOp(m, 'addCallback', 'NotesArea', 'ValueChangedFcn', '');
    assert.equal(reason, '');
    assert.equal(op.kind, 'addCallback');
    assert.equal(op.method, 'NotesAreaValueChanged');

    const notes = m.controls.find((control) => control.name === 'NotesArea');
    const lastPropLine = Math.max(...notes.props.map((prop) => prop.line));
    assert.equal(op.line, lastPropLine,
        'the binding is anchored on the last property line of the control');
    assert.equal(op.text,
        '            app.NotesArea.ValueChangedFcn = createCallbackFcn(app, @NotesAreaValueChanged, true);');

    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);

    const bindingAt = m2.lines.indexOf(op.text);
    assert.equal(bindingAt + 1, lastPropLine + 1,
        'the binding line follows the last property line');

    const lastMethod = m.methods.find((method) => method.name === 'StartButtonButtonPushedFcn');
    const comment = '        % Value changed function: NotesArea';
    const commentAt = m2.lines.indexOf(comment);
    assert.notEqual(commentAt, -1, 'the comment line of the method is there');
    assert.equal(m2.lines[commentAt - 1], m.lines[lastMethod.endLine - 1],
        'the method stands at the end of the callbacks block');
    assert.equal(m2.lines[commentAt + 1], '        function NotesAreaValueChanged(app, event)');
    assert.equal(m2.lines[commentAt + 2], '            ',
        'the body of the method stays empty');
    assert.equal(m2.lines[commentAt + 3], '        end');
    assert.equal(m2.lines[commentAt + 4], m.lines[lastMethod.endLine],
        'the line that followed the callbacks block still follows the method');

    const method2 = m2.methods.filter((method) => method.name === 'NotesAreaValueChanged');
    assert.equal(method2.length, 1, 'the new method is in the model');
    assert.deepEqual(method2[0].body, ['            ']);
});

test('callback method goes beside the callbacks', () => {
    const text = [
        'classdef LaterMethodApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            app.B = uibutton(app.UIFigure, 'Text', 'x');",
        '            app.L = uiaxes(app.UIFigure);',
        '            app.L.Position = [10 10 200 100];',
        '            app.B.ButtonPushedFcn = createCallbackFcn(app, @BButtonPushed, true);',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function BButtonPushed(app, event)',
        '        end',
        '    end',
        '    methods (Access = public)',
        '        function delete(app)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(sourceOf(text));

    const [op, reason] = makeOp(m, 'addCallback', 'L', 'ButtonDownFcn', '');
    assert.equal(reason, '');
    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);

    const comment = '        % Button down function: L';
    const commentAt = m2.lines.indexOf(comment);
    assert.notEqual(commentAt, -1, 'the comment line of the method is there');

    const lastCallback = m2.methods.find((method) => method.name === 'BButtonPushed');
    assert.equal(commentAt, lastCallback.endLine,
        'the method starts right after the last callback method');

    const deleteAt = m2.lines.indexOf('        function delete(app)');
    assert.notEqual(deleteAt, -1);
    assert.ok(commentAt + 3 < deleteAt,
        'the new method stands before delete(app), not after it');
    assert.equal(m2.lines[commentAt + 3], '        end',
        'the new method ends before the next method starts');
});

test('add callback follows the creation line when there are no properties', () => {
    const text = [
        'classdef BareApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Bare = uibutton(app.UIFigure);',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function UnusedFcn(app, event)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(sourceOf(text));

    const bare = m.controls.find((control) => control.name === 'Bare');
    assert.equal(bare.props.length, 0, 'the fixture control has no property lines');

    const [op, reason] = makeOp(m, 'addCallback', 'Bare', 'ButtonPushedFcn', '');
    assert.equal(reason, '');
    assert.equal(op.line, bare.createLine,
        'the binding is anchored on the creation line');

    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);
    assert.equal(m2.lines[bare.createLine], op.text,
        'the binding line follows the creation line');
    assert.equal(m2.lines[bare.createLine + 1], m.lines[bare.createLine],
        'and the next line still follows it');
});

test('later operations shift after an insertion', async () => {
    const m = await readFixtureModel();

    const [op1] = makeOp(m, 'addCallback', 'NotesArea', 'ValueChangedFcn', '');
    const [op2] = makeOp(m, 'setProperty', 'ListBox', 'Items', "{'x', 'y'}");
    assert.ok(op2.line > op1.line,
        'the fixture places the Items line after the binding anchor');

    const [m2, report] = applyOps(m, [op1, op2]);
    assert.deepEqual(report.applied, [true, true]);
    assert.equal(m2.lines[op2.line], "            app.ListBox.Items = {'x', 'y'};",
        'the property line moved one line down, past the inserted binding');
});

test('on the OTF app an edit of UIFigure.Icon is refused, because an unowned block assigns it', async (t) => {
    const copy = await corpusCopy('ot'); if (!copy) return skipWithout(t, 'ot');
    t.after(copy.cleanup);
    const model = parseComponents(readAppSource(copy.bytes, copy.path));
    const [op, why] = makeOp(model, 'setProperty', 'UIFigure', 'Icon', "'x.png'");
    assert.deepEqual(op, []);
    assert.match(why, /no line that assigns/);     // v1's testAdvVariableValue: no line the reader owns assigns Icon
});

// v1's readFixtureModel: the model of the fixture app. The bytes come from the committed fixture;
// a run that reads them is asynchronous.
async function readFixtureModel() {
    return parseComponents(readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m'));
}

// v1's writeApp without the file: the reader takes bytes, so the text of the little app becomes
// bytes with the UTF-8 encoder readAppSource decodes with. No temporary folder is made or removed.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

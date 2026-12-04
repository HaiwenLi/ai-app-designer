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
import { makeOp, makeDeleteControl, makeRenameControl } from '../../src/core/makeOp.mjs';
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

    // the row of a grid-placed control is an ordinary property edit (design 7.1), the
    // Position refusal above keeps its sentence, and the other properties stay editable
    [op, reason] = makeOp(m, 'setProperty', 'TagLabel', 'Layout.Row', '2');
    assert.notEqual(op.length, 0);
    assert.equal(reason, '');
    assert.ok(op.text.includes('app.TagLabel.Layout.Row = 2'), op.text);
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
    // Decision N (Task 38): the class has no callback method, so the close-request function
    // gives the new method its place; this text pins the binding line's anchor only.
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
        '        % Close function',
        '        function UIFigureCloseRequest(app, event)',
        '            delete(app)',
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

test('two add callbacks land in the order they replay', () => {
    // Two pending addCallback records - the state a second 添加回调 click leaves - replay on the
    // file as opened. The anchor of the empty method must be the callbacks block as the replay
    // has left it, so the second method lands after the first, never above it.
    const text = [
        'classdef TwoCallbacksApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.T = uitextarea(app.UIFigure);',
        "            app.T.Value = {'a'};",
        '            app.T.ValueChangedFcn = createCallbackFcn(app, @TValueChanged, true);',
        "            app.B = uibutton(app.UIFigure, 'Text', 'x');",
        '            app.B.Position = [10 10 100 22];',
        '            app.L = uiaxes(app.UIFigure);',
        '            app.L.Position = [10 10 200 100];',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function TValueChanged(app, event)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(sourceOf(text));

    const [op1, reason1] = makeOp(m, 'addCallback', 'L', 'ButtonDownFcn', '');
    const [op2, reason2] = makeOp(m, 'addCallback', 'B', 'ButtonPushedFcn', '');
    assert.equal(reason1, '');
    assert.equal(reason2, '');

    const [m2, report] = applyOps(m, [op1, op2]);
    assert.deepEqual(report.applied, [true, true], JSON.stringify(report.skipped));

    // each binding line sits after the last property line of its own control, as before
    const lPos = m2.lines.indexOf('            app.L.Position = [10 10 200 100];');
    const bPos = m2.lines.indexOf('            app.B.Position = [10 10 100 22];');
    assert.equal(m2.lines.indexOf(op1.text), lPos + 1,
        'the binding of L follows the last property line of L');
    assert.equal(m2.lines.indexOf(op2.text), bPos + 1,
        'the binding of B follows the last property line of B');

    // the two empty methods stand in the order of the operations, after the last real callback
    const lastReal = m.methods[m.methods.length - 1];
    const c1 = m2.lines.indexOf('        % Button down function: L');
    const c2 = m2.lines.indexOf('        % Button pushed function: B');
    assert.notEqual(c1, -1, 'the comment of the first new method is there');
    assert.notEqual(c2, -1, 'the comment of the second new method is there');
    assert.ok(c1 > lastReal.endLine - 1, 'the first new method stands after the last real callback');
    assert.ok(c1 < c2, 'the first operation method stands above the second');
    assert.equal(m2.lines[c1 + 1], '        function LButtonDown(app, event)');
    assert.equal(m2.lines[c1 + 3], '        end');
    assert.equal(m2.lines[c2 + 1], '        function BButtonPushed(app, event)');
    assert.equal(m2.lines[c2 + 3], '        end');
});

test('two add callbacks of one control keep both binding lines in order', () => {
    // Both operations anchor on the same last property line; the second binding belongs after the
    // first, and the second method after the first method.
    const text = [
        'classdef TwoPropsApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.N = uitextarea(app.UIFigure);',
        "            app.N.Value = {'a'};",
        '            app.N.FontSize = 12;',
        '            app.Old = uilistbox(app.UIFigure);',
        '            app.Old.ValueChangedFcn = createCallbackFcn(app, @OldValueChanged, true);',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function OldValueChanged(app, event)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(sourceOf(text));

    const [op1] = makeOp(m, 'addCallback', 'N', 'ValueChangedFcn', '');
    const [op2] = makeOp(m, 'addCallback', 'N', 'ValueChangingFcn', '');
    assert.equal(op1.line, op2.line, 'both bindings anchor on the same last property line');

    const [m2, report] = applyOps(m, [op1, op2]);
    assert.deepEqual(report.applied, [true, true], JSON.stringify(report.skipped));

    const lastProp = Math.max(...m.controls.find((control) => control.name === 'N')
        .props.map((prop) => prop.line));
    assert.equal(m2.lines.indexOf(op1.text), lastProp,
        'the first binding follows the last property line');
    assert.equal(m2.lines.indexOf(op2.text), lastProp + 1,
        'the second binding follows the first');
    const c1 = m2.lines.indexOf('        % Value changed function: N');
    const c2 = m2.lines.indexOf('        % Value changing function: N');
    assert.notEqual(c1, -1, 'the comment of the first new method is there');
    assert.notEqual(c2, -1, 'the comment of the second new method is there');
    assert.ok(c1 < c2, 'the methods stand in the order of the operations');
});

test('add control operation is skipped when its fields are missing', async () => {
    // an addControl operation carries kind, parent, position and components - the fields
    // makeAddControl makes. Anything else is skipped with its reason, and nothing is written.
    const m = await readFixtureModel();

    const [m2, report] = applyOps(m, { kind: 'addControl', parent: '', position: [1, 2, 3, 4] });
    assert.equal(report.applied[0], false);
    assert.equal(report.skipped.length, 1);
    assert.match(report.skipped[0].reason, /makeAddControl/);
    assert.deepEqual(m2.lines, m.lines);
});

test('a replayed add callback without a callback or a close-request function is skipped', () => {
    // Decision N's replay-side safety net (Task 38): the press refuses this class already, but
    // an operation that reaches the replay anyway is skipped with its reason - and, because
    // the anchor is resolved before the binding line is inserted, the skipped operation
    // leaves the lines untouched.
    const text = [
        'classdef NoAnchorApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.B = uibutton(app.UIFigure);',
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

    const control = m.controls.find((entry) => entry.name === 'B');
    const op = {
        kind: 'addCallback',
        control: 'B',
        prop: 'ButtonPushedFcn',
        line: control.createLine,
        expect: m.lines[control.createLine - 1],
        text: '            app.B.ButtonPushedFcn = createCallbackFcn(app, @BButtonPushed, true);',
        method: 'BButtonPushed',
    };

    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], false);
    assert.equal(report.skipped.length, 1);
    assert.match(report.skipped[0].reason, /no callback method and no close-request function/);
    assert.deepEqual(m2.lines, m.lines, 'the skipped operation wrote nothing');
});

test('a shifted expect-carrying operation falls back to its recorded line', () => {
    // The replay shifts a later operation's line when an earlier operation of the same batch
    // removes lines above it, and a rename in the same batch rewrites the target line's text.
    // The expect check must fall back to the line the operation was RECORDED at (the base the
    // replay carries on every operation), where the opened text still stands in the original
    // lines - and never validate against the original text of the shifted line, which is a
    // different line of the file.
    const text = [
        'classdef ReplayShiftApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Old',
        '        Target',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Old = uibutton(app.UIFigure);',
        '            app.Target = uiaxes(app.UIFigure);',
        '            app.Target.Position = [10 20 300 200];',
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

    // 1. the delete removes a control declared above the target, so the target's line shifts up
    const [delOp, delReason] = makeDeleteControl(m, ['Old']);
    assert.equal(delReason, '');
    // 2. the rename rewrites the target line itself, so the live text stops matching the expect
    const [renameOp, renameReason] = makeRenameControl(m, 'Target', 'Moved');
    assert.equal(renameReason, '');
    // 3. the operation under test: its expect is the OPENED text of the target line, recorded
    // before the rename rewrote it
    const [op, why] = makeOp(m, 'setPosition', 'Target', [10, 30, 300, 200], '');
    assert.equal(why, '');
    assert.equal(op.line, m.lines.indexOf('            app.Target.Position = [10 20 300 200];') + 1,
        'the operation is recorded on the line the file was opened with');
    assert.equal(op.expect, '            app.Target.Position = [10 20 300 200];');

    const [m2, report] = applyOps(m, [delOp, renameOp, op]);
    assert.deepEqual(report.applied, [true, true, true], JSON.stringify(report.skipped));

    // The op applies at the line the delete shifted it to, writing the text it recorded. That
    // text was planned before the rename, so it carries the old token - the later edit wins on
    // the shared line, the way 'two operations on one line both apply' pins.
    const appliedAt = m2.lines.indexOf('            app.Target.Position = [10 30 300 200];');
    assert.notEqual(appliedAt, -1, 'the recorded text is written at the shifted line');
    assert.ok(appliedAt + 1 < op.line, 'the line the operation lands on shifted up by the delete');
});

// The continuation fixture both continuation pins use: Button's Position spans a `...`
// continuation, the reader joins it into one statement and stores it.
const CONTINUATION_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Button',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Button = uibutton(app.UIFigure);',
    "            app.Button.Text = 'Run';",
    '            app.Button.Position = [30 40 ...',
    '                100 22];',
    '        end',
    '    end',
    'end',
    '',
];

test('a Position written across continuation lines refuses the value edit', () => {
    // The review round's re-rule, the same honest refusal the reparent planner makes: the
    // apply replaces ONE physical line, so a Position statement the reader joined across
    // `...` continuation lines would keep its old fragments behind the rewritten line -
    // the planner refuses instead of planning that corruption. The scope is the
    // continuation case alone: every other property of the same control still edits, and
    // a single-line Position still plans (the real-fixture tests pin that).
    const m = parseComponents(sourceOf(CONTINUATION_LINES.join('\n')));

    const [op, reason] = makeOp(m, 'setProperty', 'Button', 'Position', '[10 30 100 22]');
    assert.equal(op.length, 0);
    assert.equal(reason,
        'the Position of Button is written across continuation lines, so it must '
            + 'stand on one line before it can be edited');

    const [textOp, textReason] = makeOp(m, 'setProperty', 'Button', 'Text', "'Go'");
    assert.notEqual(textOp.length, 0);
    assert.equal(textReason, '');
});

test('a Position written across continuation lines refuses the position edit', () => {
    // The same re-rule at makeSetPosition (the horizontal review's finding): the drag, the
    // resize, the nudge and the typed position all land here, and the apply replaces ONE
    // physical line - the corruption the setProperty check above refuses, from this
    // planner too. The sentence is the edited tail of the same two-sentence family.
    const m = parseComponents(sourceOf(CONTINUATION_LINES.join('\n')));

    const [op, reason] = makeOp(m, 'setPosition', 'Button', [10, 30, 100, 22]);
    assert.equal(op.length, 0);
    assert.equal(reason,
        'the Position of Button is written across continuation lines, so it must '
            + 'stand on one line before it can be edited');
});

// The shared-line app: the calib shape the multi-statement-lines slice reads, both props
// on ONE line.
const SHARED_LINE_APP = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Grid',
    '        Btn',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Grid = uigridlayout(app.UIFigure);',
    '            app.Btn = uibutton(app.Grid);',
    '            app.Btn.Layout.Row = 1; app.Btn.Layout.Column = [2 4];',
    '        end',
    '    end',
    'end',
    '',
];

test('an edit of a prop that shares its line with another statement refuses', () => {
    // The multi-statement-lines slice (ruling Q3): the reader now lands both props of the
    // calib line, but the apply replaces ONE physical line, so an edit of either prop
    // would take the neighbor statement's bytes with it - the write side refuses, the
    // continuation refusal's family and wording style. The refusal alone keeps the
    // newly-owned lines byte-stable, for they left the unowned guard.
    const m = parseComponents(sourceOf(SHARED_LINE_APP.join('\n')));

    const [op, reason] = makeOp(m, 'setProperty', 'Btn', 'Layout.Row', '2');
    assert.equal(op.length, 0);
    assert.equal(reason,
        'the Layout.Row of Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be edited');

    const [columnOp, columnReason] = makeOp(m, 'setProperty', 'Btn', 'Layout.Column', '3');
    assert.equal(columnOp.length, 0, 'the neighbor prop refuses the same way');
    assert.equal(columnReason,
        'the Layout.Column of Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be edited');
});

// The shared-line Position app: the Position and the Text on ONE line, both parts owned -
// the shape the fix round's setPosition and reparent refusals protect.
const SHARED_POSITION_APP = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '        Btn',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Btn = uibutton(app.Panel);',
    "            app.Btn.Text = 'Ok';",
    '            app.Btn.Position = [10 10 100 22]; app.Btn.Tag = \'a\';',
    '        end',
    '    end',
    'end',
    '',
];

test('a setPosition edit of a shared-line Position refuses', () => {
    // The fix round: the drag, the resize, the nudge and the typed position all land at
    // makeSetPosition, and the apply replaces ONE physical line - a Position that shares
    // its line with another statement would take the neighbor's bytes with it. The planner
    // refuses, the continuation refusal's family and wording.
    const m = parseComponents(sourceOf(SHARED_POSITION_APP.join('\n')));

    const [op, reason] = makeOp(m, 'setPosition', 'Btn', [1, 2, 3, 4]);
    assert.equal(op.length, 0);
    assert.equal(reason,
        'the Position of Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be edited');
});

test('a continuation whose first line carries a trailing comment refuses the position edit', () => {
    // The reader joins the statement: its scan hits the `...` before the `%`, so the comment
    // after the continuation never breaks the join. The planner's anchor is the raw physical
    // line, though, and that line's trailing comment may carry a `]` - a bracket in a comment
    // is not code. At base the bracket heuristic saw that `]`, answered "not a continuation"
    // and planned the single-line rewrite, which would leave `100 22];` behind for the syntax
    // gate to refuse the save. The heuristic must judge the line's code.
    const lines = CONTINUATION_LINES.slice();
    lines[11] = '            app.Button.Position = [30 40 ... % keep [px]';
    const m = parseComponents(sourceOf(lines.join('\n')));

    const [op, reason] = makeOp(m, 'setPosition', 'Button', [10, 30, 100, 22]);
    assert.equal(op.length, 0);
    assert.equal(reason,
        'the Position of Button is written across continuation lines, so it must '
            + 'stand on one line before it can be edited');

    // The same `]` in a comment on a single-line Position is not a continuation: the statement
    // sits on one line and the edit still plans, comment preserved.
    const single = CONTINUATION_LINES.slice();
    single[11] = '            app.Button.Position = [30 40 100 22]; % keep [px]';
    single.splice(12, 1);
    const m2 = parseComponents(sourceOf(single.join('\n')));

    const [plainOp, plainReason] = makeOp(m2, 'setPosition', 'Button', [10, 30, 100, 22]);
    assert.equal(plainReason, '');
    assert.ok(plainOp.text.endsWith('; % keep [px]'), 'the trailing comment is kept');
});

test('a single-line Position without a semicolon is not a continuation', () => {
    // The bracket heuristic's standing skip, held by construction against the comment strip
    // above: a closed bracketed value on one physical line, merely missing its semicolon, is
    // still one line. The planner rewrites it to the one-line shape instead of refusing.
    // Green at base by design - the fix must not erode it.
    const lines = CONTINUATION_LINES.slice();
    lines[11] = '            app.Button.Position = [30 40 100 22]';
    lines.splice(12, 1);
    const m = parseComponents(sourceOf(lines.join('\n')));

    const [op, reason] = makeOp(m, 'setPosition', 'Button', [10, 30, 100, 22]);
    assert.equal(reason, '');
    assert.equal(op.line, 12);
    assert.equal(op.text, '            app.Button.Position = [10 30 100 22];');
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

test('the flip reads a creation line that carries the idiom and a trailing comment', () => {
    // D2's reachable makeOp shape. The creation line carries [num2str(i) '/'] in one argument
    // and a trailing comment. At base the whitespace-skipping scan read the idiom's closing
    // quote as a string opener and swallowed the comment, so lineCallArgs failed on the tail
    // and the planner refused with "no line that assigns the property Position". The
    // whitespace-sensitive rule cuts the comment, the span scan finds the pair, and the splice
    // keeps every other byte of the line - the idiom and the comment included.
    const m = parseComponents(sourceOf([
        'classdef IdiomSpliceApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            app.Label = uilabel(app.UIFigure, 'Text', [num2str(i) '/'], 'Position', [1 2 3 4]); % note",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const [op, reason] = makeOp(m, 'setProperty', 'Label', 'Position', '[5 6 7 8]');
    assert.equal(reason, '', 'the pair is reachable once the comment is cut');
    assert.equal(op.text,
        "            app.Label = uilabel(app.UIFigure, 'Text', [num2str(i) '/'], 'Position', [5 6 7 8]); % note",
        'the splice changes the one value and keeps the idiom and the comment');

    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);
    assert.equal(m2.lines[op.line - 1], op.text);
});

// ===========================================================================
// The factory-RHS slice: a factory-created control's property edit rides the owned prop
// line - the unchanged machinery of any control (the write-path probe, pinned).
const FACTORY_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        FactoryLabel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    "            app.FactoryLabel = app.makeLabel(app.UIFigure, 'text');",
    "            app.FactoryLabel.Tag = 'x';",
    '        end',
    '',
    '        function l = makeLabel(parent, text)',
    '            l = uilabel(parent);',
    '            l.Text = text;',
    '        end',
    '    end',
    'end',
    '',
];

test('a property edit of a factory-created control rewrites the owned prop line alone', () => {
    const m = parseComponents(readAppSource(new TextEncoder().encode(FACTORY_LINES.join('\n')), 'factory app'));
    const [op, reason] = makeOp(m, 'setProperty', 'FactoryLabel', 'Tag', "'y'");
    assert.equal(reason, '');
    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);
    assert.equal(m2.lines[13], "            app.FactoryLabel.Tag = 'y';");
    assert.equal(m2.lines.length, m.lines.length, 'no other line moved');
    assert.ok(m2.lines[12] !== m2.lines[13], 'the creation line keeps its own bytes');
});

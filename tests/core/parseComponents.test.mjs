// The reader of an app class: the figure, the controls, their properties and callbacks, the axes
// labels, the methods and the statements the tool does not own - and the value parser that reads
// a property's text. Nothing of a file's text is ever evaluated: no eval, no Function, the text
// is only read. Task 5 ports v1's parseComponents_test.m; Task 6 adds the rest of this file's
// tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { literalInfo } from '../../src/core/literalInfo.mjs';
import { positionOf } from '../../src/core/rectsOf.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { fixtureBytes } from '../helpers/env.mjs';
import { kindOf } from '../../src/core/kinds.mjs';

test('the literal parser accepts the literals', () => {
    const number = literalInfo('13');
    assert.ok(number.isLiteral);
    assert.equal(number.value, 13);
    assert.equal(literalInfo('-2.5').value, -2.5);
    assert.equal(literalInfo('1e3').value, 1000);

    assert.ok(literalInfo("'text'").isLiteral);
    assert.equal(literalInfo("'text'").value, 'text');
    assert.equal(literalInfo("'it''s'").value, "it's", 'a doubled quote is one quote');

    assert.ok(literalInfo("{'a','b'}").isLiteral);
    assert.deepEqual(literalInfo("{'a','b'}").value, ['a', 'b']);

    assert.ok(literalInfo('[1 2 3]').isLiteral);
    assert.deepEqual(literalInfo('[1 2 3]').value, [[1, 2, 3]]);
    assert.ok(literalInfo('[1 2; 3 4]').isLiteral);
    assert.deepEqual(literalInfo('[1 2; 3 4]').value, [[1, 2], [3, 4]]);

    assert.ok(literalInfo('true').isLiteral);
    assert.ok(literalInfo('true').value);
    assert.ok(literalInfo('false').isLiteral);
    assert.ok(!literalInfo('false').value);

    // Inf and NaN are numbers, not variables
    assert.ok(literalInfo('Inf').isLiteral);
    assert.equal(literalInfo('Inf').value, Infinity);
    assert.ok(literalInfo('-Inf').isLiteral);
    assert.equal(literalInfo('-Inf').value, -Infinity);
    assert.ok(literalInfo('NaN').isLiteral);
    assert.ok(Number.isNaN(literalInfo('NaN').value));
    assert.ok(literalInfo('[0,inf]').isLiteral);
    assert.deepEqual(literalInfo('[0,inf]').value, [[0, Infinity]]);

    assert.equal(literalInfo('13').reason, '', 'a literal has no reason');
});

test('a Position written across continuation lines answers its numbers', () => {
    // Deliberately green at base (a regression guard): nothing reachable builds a line break
    // inside a value's text. The reader joins the parts of a statement with a space, so this
    // Position's value text carries no line break, and literalInfo needs no line-break
    // tolerance. Read end to end, the way the page reads it, the four numbers answer through
    // positionOf.
    const text = [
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
        '            app.Button.Position = [30 40 ...',
        '                100 22];',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(sourceOf(text));
    const button = m.controls.find((control) => control.name === 'Button');
    const prop = button.props.find((entry) => entry.name === 'Position');
    assert.doesNotMatch(prop.valueText, /[\r\n]/, 'the joined value text carries no line break');
    assert.deepEqual(positionOf(button), [30, 40, 100, 22]);
});

test('the numbers answer what Number answers', () => {
    // Number reads a plain decimal form exactly, where the hand parse can drift one ulp across
    // the exponent. The hand parse stays only for what Number refuses; Inf and NaN answer
    // through their own named arm, which Number cannot express.
    assert.equal(literalInfo('1.23e-5').value, Number('1.23e-5'));
    assert.equal(literalInfo('1.1e-1').value, Number('1.1e-1'),
        'the exponent answers the number the text spells, not one ulp off it');
    assert.equal(literalInfo('.5').value, 0.5);
    assert.equal(literalInfo('1.').value, 1);
    assert.equal(literalInfo('+2').value, 2);
    assert.equal(literalInfo('Inf').value, Infinity, 'the named Inf answers through its own arm');
});

test('the literal parser refuses everything else', () => {
    const info = literalInfo('someIconPath');
    assert.ok(!info.isLiteral);
    assert.notEqual(info.reason, '');
    assert.equal(info.reason, 'the value is a variable');
    assert.equal(info.value.length, 0, 'a value that is not a literal has no value');

    const call = literalInfo('createCallbackFcn(app, @M, true)');
    assert.ok(!call.isLiteral);
    assert.equal(call.reason, 'the value is a function call');

    const round = literalInfo('round([1 2])');
    assert.ok(!round.isLiteral);
    assert.notEqual(round.reason, '');

    const empty = literalInfo('');
    assert.ok(!empty.isLiteral);
    assert.notEqual(empty.reason, '');
});

test('the literal parser never runs the text', () => {
    // str2num('x; system(''whoami'')') would run a command. Nothing here may run anything: the
    // text is only read.
    const info = literalInfo("x; system('whoami')");
    assert.ok(!info.isLiteral);
    assert.notEqual(info.reason, '');

    const call = literalInfo("system('whoami')");
    assert.ok(!call.isLiteral);
    assert.equal(call.reason, 'the value is a function call');
});

test('the fixture has the expected counts', async () => {
    const [m, expected] = await readFixture();

    assert.equal(m.controls.length, expected.controlCount);
    assert.equal(m.methods.length, expected.methodCount);
    assert.equal(m.unowned.length, expected.unownedCount);
    assert.equal(m.axesLabels.length, expected.axesLabelCount);
    assert.equal(m.problems.length, expected.problemCount);

    const propCount = m.controls.reduce((count, c) => count + c.props.length, 0);
    assert.equal(propCount, expected.propCount, 'the number of properties');
    const callbackCount = m.controls.reduce((count, c) => count + c.callbacks.length, 0);
    assert.equal(callbackCount, expected.callbackCount, 'the number of callbacks');
    const placed = m.controls.filter((c) => c.gridPlaced).length;
    assert.equal(placed, expected.gridPlacedCount, 'the number of grid placed controls');

    assert.deepEqual(m.unowned.map((u) => u.kind).sort(), [...expected.unownedKinds].sort());
    assert.deepEqual(m.problems.map((p) => p.kind).sort(), [...expected.problemKinds].sort());
    assert.deepEqual(m.axesLabels.map((a) => a.kind).sort(), [...expected.axesLabelKinds].sort());
});

test('the controls are the ones the fixture creates', async () => {
    const [m, expected] = await readFixture();

    assert.deepEqual(m.controls.map((c) => c.name), expected.controlNames);
    assert.deepEqual(m.controls.map((c) => c.type), expected.controlTypes);
    assert.deepEqual(m.controls.map((c) => c.parent), expected.controlParents);

    const kinds = [...new Set(m.controls.map((c) => c.type))];
    assert.equal(kinds.length, expected.kindCount,
        'the fixture holds thirteen kinds, the figure, the grid and the tab group apart');
    for (const kind of expected.kinds) {
        assert.ok(kinds.includes(kind), `the fixture holds a ${kind}`);
    }
});

test('the figure has no parent', async () => {
    const [m] = await readFixture();

    const figureControls = m.controls.filter((c) => c.name === 'UIFigure');
    assert.equal(figureControls.length, 1);
    assert.equal(figureControls[0].type, 'uifigure');
    assert.equal(figureControls[0].parent, '', 'the figure is the root of the app');
});

test('the creation arguments are recorded', async () => {
    const [m] = await readFixture();

    const figureControl = m.controls.find((c) => c.name === 'UIFigure');
    assert.equal(figureControl.args.length, 1, 'the figure is created with one argument');
    assert.equal(figureControl.args[0].name, 'Visible');
    assert.equal(figureControl.args[0].valueText, "'off'");
    assert.ok(figureControl.args[0].isLiteral);
    assert.equal(figureControl.args[0].literal, 'off');

    const label = m.controls.find((c) => c.name === 'TagLabel');
    assert.equal(label.args.length, 0, 'a control that is created without arguments has none');
});

test('the lines and the terminators give the text back', async () => {
    const [m, , src] = await readFixture();

    assert.equal(m.lines.length, src.terminators.length, 'the model has one line per terminator');
    assert.equal(m.lines, src.lines, 'the model shares the lines of the source, it does not copy them');
    let joined = '';
    for (let k = 0; k < m.lines.length; k += 1) {
        joined += m.lines[k] + src.terminators[k];
    }
    assert.equal(joined, src.text, 'the lines joined with the terminators are the text of the file');
});

test('the lines carry no line endings', async () => {
    const [m] = await readFixture();

    const hasEnding = m.lines.map((line) => /[\r\n]/.test(line));
    assert.ok(!hasEnding.some(Boolean), 'a line of the model carries no line ending');
});

test('the source is kept unchanged', async () => {
    const [m, , src] = await readFixture();

    assert.deepEqual(m.src, src, 'the model carries the source as it is');
});

test('the triple assignment keeps every assignment', async () => {
    const [m] = await readFixture();

    const label = m.controls.find((c) => c.name === 'TagLabel');
    const props = label.props.filter((p) => p.name === 'HorizontalAlignment');
    assert.equal(props.length, 3, 'the property is assigned three times');
    assert.equal(props.at(-1).assignmentCount, 3, 'every assignment says that there are three');
    assert.equal(props.at(-1).valueText, "'left'",
        'the value of the file is kept as it is written, quotes and all');
    assert.equal(props[0].valueText, "'left'");

    const lines = props.map((p) => p.line);
    assert.equal(new Set(lines).size, 3, 'every assignment has its own line');
    assert.ok(props.at(-1).line > props[0].line, 'the last assignment is the effective one');
    assert.equal(props.at(-1).line, Math.max(...lines), 'the effective assignment is the last one in the file');
});

test('the last assignment is the effective one', () => {
    // The fixture assigns the same property three times with the same text, so the rule is
    // proved here with two assignments that differ.
    const m = parseComponents(sourceOf([
        'classdef LastApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        "            app.Label.Text = 'first';",
        "            app.Label.Text = 'second';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    const props = label.props.filter((p) => p.name === 'Text');
    assert.equal(props.length, 2);
    assert.equal(props.at(-1).valueText, "'second'", 'the last assignment is the effective value');
    assert.equal(props.at(-1).assignmentCount, 2);
    assert.ok(props.at(-1).line > props[0].line);
});

test('the unowned statements keep their lines', async () => {
    const [m] = await readFixture();

    assert.equal(m.unowned.length, 2, 'the value that is not a literal and the splash statement');

    const icon = m.unowned[0];
    assert.equal(icon.kind, 'notLiteral');
    assert.equal(icon.reason, 'the value is a variable');
    assert.equal(icon.line, icon.endLine, 'the value that is not a literal is over one line');
    assert.equal(icon.text, m.lines[icon.line - 1], 'the unowned statement is the line of the file, byte for byte');

    const splash = m.unowned[1];
    assert.equal(splash.kind, 'statement');
    assert.equal(splash.endLine, splash.line + 1, 'the splash statement is over two lines');
    assert.equal(splash.text, m.lines[splash.line - 1] + '\n' + m.lines[splash.endLine - 1],
        'the text of an unowned statement holds all of its lines');
});

test('a value that is not a literal is unowned', () => {
    // The icon of the real app is like this: the value is not a literal, so the line is never
    // touched.
    const m = parseComponents(sourceOf([
        'classdef IconApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '            app.Label.Icon = someIconPath;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    const props = label.props.filter((p) => p.name === 'Icon');
    assert.equal(props.length, 0, 'a value that is not a literal is not a property');

    const unowned = m.unowned.filter((u) => u.kind === 'notLiteral');
    assert.equal(unowned.length, 1, 'the line is kept, never dropped');
    assert.equal(unowned[0].reason, 'the value is a variable');
    assert.equal(unowned[0].text, m.lines[unowned[0].line - 1]);
});

test('a statement in a block is unowned', () => {
    // The icon of the real app stands in an if. Every statement of a block is unowned, so the
    // block is never touched.
    const m = parseComponents(sourceOf([
        'classdef BlockApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '            if true',
        "                app.Label.Text = 'inside';",
        '            end',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    assert.equal(label.props.length, 0, 'a property that stands in a block is not a property');
    assert.equal(m.unowned.length, 3, 'the if, the statement in it and the end are unowned');
    assert.ok(m.unowned.some((u) => u.kind === 'nested'), 'the statement in the block is nested');
});

test('an assignment operator is not an assignment', () => {
    const m = parseComponents(sourceOf([
        'classdef CompareApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        "            app.Label.Text == 'x';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    assert.equal(label.props.length, 0, "'==' is not an assignment");
    assert.equal(m.unowned.length, 1);
});

test('a block comment is skipped', () => {
    // A block comment may hold anything, and the reader must not see it.
    const m = parseComponents(sourceOf([
        'classdef CommentApp < matlab.apps.AppBase',
        '    %{',
        '    this is a comment, and this line is not code:',
        '    app.NotAControl = uilabel(app.UIFigure);',
        '    %}',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '            %{',
        '            app.NotAControlEither = uilabel(app.UIFigure);',
        '            %}',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    assert.equal(m.controls.length, 2, 'the lines in the block comments are not code');
    assert.ok(!m.controls.some((c) => c.name === 'NotAControl'));
    assert.ok(!m.controls.some((c) => c.name === 'NotAControlEither'));
});

test('a %{ with a note after it is a line comment', () => {
    // MATLAB, and syntaxCheck.mjs with it, read a line that carries more than the opening
    // marker alone as a line comment: the code after it still parses. The reader opened a
    // block there and swallowed every line that followed.
    const m = parseComponents(sourceOf([
        'classdef NoteApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '            %{ a note',
        "            app.Label.Tag = 'kept';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    assert.ok(label !== undefined, 'the label is a control');
    const tag = propOf(m, 'Label', 'Tag');
    assert.ok(tag !== undefined, 'the code after the note line still parses');
    assert.equal(tag.literal, 'kept');
});

test('a %} with a note inside a block does not close it', () => {
    // The block ends at the line that is the marker alone, whitespace apart: a line that
    // carries a note after the closing marker is still inside the block. The reader closed the
    // block on any line holding the marker and read the lines behind it as code.
    const m = parseComponents(sourceOf([
        'classdef BlockApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '            %{',
        '            %} a note',
        '            app.Ghost = uilabel(app.UIFigure);',
        '            %}',
        "            app.Label.Tag = 'kept';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    assert.ok(m.controls.some((c) => c.name === 'Label'), 'the label is a control');
    assert.ok(!m.controls.some((c) => c.name === 'Ghost'),
        'the line behind the noted marker is still inside the block');
    const tag = propOf(m, 'Label', 'Tag');
    assert.ok(tag !== undefined, 'the code after the block still parses');
    assert.equal(tag.literal, 'kept');
});

test('a nested block hides its tail until the outer marker', () => {
    // MATLAB block comments nest (the live probe, x=0 y=0 z=1): a lone %{ inside an open block
    // deepens it, and the flat toggle that closed at the inner %} read the tail as code. The
    // Ghost line between the inner %} and the outer %} is still comment.
    const m = parseComponents(sourceOf([
        'classdef NestedApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '            %{',
        '            %{',
        '            %}',
        '            app.Ghost = uilabel(app.UIFigure);',
        '            %}',
        "            app.Label.Tag = 'kept';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    assert.ok(m.controls.some((c) => c.name === 'Label'), 'the label is a control');
    assert.ok(!m.controls.some((c) => c.name === 'Ghost'),
        'the line behind the inner %} is still inside the outer block');
    const tag = propOf(m, 'Label', 'Tag');
    assert.ok(tag !== undefined, 'the code after the outer %} still parses');
    assert.equal(tag.literal, 'kept');
});

test('a doubled quote keeps the text of the file', () => {
    const m = parseComponents(sourceOf([
        'classdef QuoteApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        "            app.Label.Tag = 'it''s';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    const props = label.props.filter((p) => p.name === 'Tag');
    assert.equal(props.length, 1, 'the value is a literal');
    assert.equal(props[0].valueText, "'it''s'", 'the text of the file keeps the doubled quote');
    assert.equal(props[0].literal, "it's", 'the value of the string has one quote');
});

test('the problems report the repeated assignment', async () => {
    const [m] = await readFixture();

    const repeated = m.problems.filter((p) => p.kind === 'repeatedAssignment');
    assert.equal(repeated.length, 1, 'the repetition is reported once');
    assert.notEqual(repeated[0].message, '');

    const label = m.controls.find((c) => c.name === 'TagLabel');
    const props = label.props.filter((p) => p.name === 'HorizontalAlignment');
    assert.equal(repeated[0].line, props[0].line, 'the repetition is reported at the first assignment');
    assert.ok(repeated[0].message.includes('3'), 'the message says how many assignments there are');
});

test('the axes label is read', async () => {
    const [m] = await readFixture();

    assert.equal(m.axesLabels.length, 1, 'the axes title is read');
    const label = m.axesLabels[0];
    assert.equal(label.control, 'Axes');
    assert.equal(label.kind, 'title');
    assert.equal(label.text, 'Plot');
    assert.equal(label.line, m.lines.indexOf("            title(app.Axes, 'Plot');") + 1);

    assert.ok(!m.problems.some((p) => p.kind === 'axesLabel'), 'the axes title is not a problem');
    assert.ok(!m.unowned.some((u) => u.text.includes('title(app.Axes')), 'the axes title is not unowned');
});

test('the callback binding is read', async () => {
    const [m] = await readFixture();

    const startButton = m.controls.find((c) => c.name === 'StartButton');
    assert.equal(startButton.callbacks.length, 1);
    assert.equal(startButton.callbacks[0].prop, 'ButtonPushedFcn');
    assert.equal(startButton.callbacks[0].method, 'StartButtonButtonPushedFcn');
    const bindingLine = m.lines.indexOf(
        '            app.StartButton.ButtonPushedFcn = createCallbackFcn(app, @StartButtonButtonPushedFcn, true);') + 1;
    assert.equal(startButton.callbacks[0].line, bindingLine);
});

test('the methods are found', async () => {
    const [m, expected] = await readFixture();

    assert.deepEqual(m.methods.map((method) => method.name), expected.methodNames);
    const method = m.methods[0];
    assert.ok(method.startLine < method.endLine);
    assert.deepEqual(method.body, m.lines.slice(method.startLine, method.endLine - 1),
        'the body of the method is the lines of the file');
    assert.equal(method.body.length, 0, 'the callback method of the fixture is empty');
});

test('the grid placed control is flagged', async () => {
    const [m, expected] = await readFixture();

    const placed = m.controls.filter((c) => c.gridPlaced);
    assert.equal(placed.length, expected.gridPlacedCount);

    const group = m.controls.find((c) => c.name === 'TabGroup');
    assert.ok(group.gridPlaced);
    assert.equal(group.row, 1);
    assert.equal(group.column, 1);

    // a span is a vector, not a number
    const label = m.controls.find((c) => c.name === 'TagLabel');
    assert.ok(label.gridPlaced, 'a control with a Layout.Row is placed by a grid');
    assert.deepEqual(label.row, [1, 2], 'the span is kept as it is');
    assert.equal(label.row.length, 2);
    assert.ok(Number.isNaN(label.column), 'a control with no Layout.Column has none');

    const button = m.controls.find((c) => c.name === 'StartButton');
    assert.ok(!button.gridPlaced, 'a control in pixels is not placed by a grid');
    assert.ok(Number.isNaN(button.row));
    assert.ok(Number.isNaN(button.column));
});

test('the indent of a control is the indent of its creation line', async () => {
    const [m] = await readFixture();

    for (const control of m.controls) {
        const expectedIndent = /^[ \t]*/.exec(m.lines[control.createLine - 1])[0];
        assert.equal(control.indent, expectedIndent,
            `the indent of ${control.name} is the indent of its creation line`);
    }
});

test('an oddly indented property is still read', async () => {
    const [m] = await readFixture();

    const fourSpaces = m.lines.indexOf('    app.StartButton.FontSize = 13;') + 1;
    assert.ok(fourSpaces > 0, 'the fixture holds a property line with four spaces');
    let prop = propOf(m, 'StartButton', 'FontSize');
    assert.equal(prop.line, fourSpaces, 'the property line with four spaces is read as a property');
    assert.equal(prop.valueText, '13');

    const noSpaces = m.lines.indexOf('app.NotesArea.FontSize = 12;') + 1;
    assert.ok(noSpaces > 0, 'the fixture holds a property line with no indent');
    prop = propOf(m, 'NotesArea', 'FontSize');
    assert.equal(prop.line, noSpaces, 'the property line with no indent is read as a property');
    assert.equal(prop.valueText, '12');
});

test('a callback body is never read as a control', () => {
    // A callback body holds lines of the same shape as a creation. Only the statements inside
    // createComponents are controls.
    const m = parseComponents(sourceOf([
        'classdef BodyApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Label = uilabel(app.UIFigure);',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function LabelButtonPushedFcn(app, event)',
        '            app.input_path_2d = uigetdir();',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    assert.equal(m.controls.length, 2, 'the line in the callback body is not a control');
    assert.ok(!m.controls.some((c) => c.name === 'input_path_2d'));
    assert.ok(!m.controls.some((c) => c.name === 'uigetdir'));
});

test('a method body keeps every line', () => {
    const m = parseComponents(sourceOf([
        'classdef BodyLinesApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function BodyFcn(app, event)',
        '            first();',
        '            second();',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const method = m.methods.find((entry) => entry.name === 'BodyFcn');
    assert.ok(method);
    assert.deepEqual(method.body, ['            first();', '            second();'],
        'the body keeps every line, not only the first');
    assert.ok(Array.isArray(method.body), 'the body is the cellstr the model interface promises');
});

test('a file without create components has no controls', () => {
    const m = parseComponents(sourceOf([
        'classdef NoComponentsApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function runIt(app)',
        "            disp('hello');",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    assert.equal(m.controls.length, 0);
    assert.equal(m.unowned.length, 0);
    assert.equal(m.methods.length, 1, 'the other method is still a method');
    const structure = m.problems.filter((p) => p.kind === 'structure');
    assert.equal(structure.length, 1, 'the missing method is reported');
});

// The model of the fixture, the counts it must have, and its source. v1 called the fixture
// function mini_app_expected; here the expectation file is read as a source and its assignments
// are read with literalInfo, so the fixture and the test still change together.
async function readFixture() {
    const expectedSrc = readAppSource(await fixtureBytes('mini_app_expected.m'), 'mini_app_expected.m');
    const expected = expectedOf(expectedSrc);
    const src = readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m');
    return [parseComponents(src), expected, src];
}

// The values that a fixture file assigns to its `expected` object, as a plain object.
function expectedOf(src) {
    const expected = {};
    const lines = src.lines;
    for (let k = 0; k < lines.length; k += 1) {
        let text = lines[k];
        while (/\.\.\.\s*$/.test(text) && k + 1 < lines.length) {
            k += 1;
            text = `${text.slice(0, text.lastIndexOf('...'))} ${lines[k]}`;
        }
        const assignment = /^\s*expected\.([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.*?);\s*$/.exec(text);
        if (!assignment) continue;
        const info = literalInfo(assignment[2]);
        if (!info.isLiteral) {
            throw new Error(`the fixture assigns ${assignment[1]} a value that is not a literal`);
        }
        expected[assignment[1]] = info.value;
    }
    return expected;
}

// The last property of one control that carries one name.
function propOf(m, controlName, propName) {
    const control = m.controls.find((c) => c.name === controlName);
    const props = control.props.filter((p) => p.name === propName);
    return props[props.length - 1];
}

// The Source of a little app file written here as text. v1 wrote the text to a temporary file
// because readAppSource took a path; the reader takes bytes, so the text becomes the bytes
// directly and nothing is written.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

test('a double-quoted statement survives the shared scan', () => {
    // Task DQ1's parser-level pin, trued by DQ3 (design ruling Q4): the " literal rides
    // splitCode's shared scan, and since DQ3 the value layer reads it too, so the statement
    // lands as a property with its literal value - the end-to-end pin DQ3 owns.
    const m = parseComponents(sourceOf([
        'classdef QuoteApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        '            app.Label = uilabel(app.UIFigure);',
        '            app.Label.Text = "50% done";',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((c) => c.name === 'Label');
    const textProps = label ? label.props.filter((p) => p.name === 'Text') : [];
    assert.equal(textProps.length, 1, 'the " literal is a property value since DQ3');
    assert.equal(textProps[0].valueText, '"50% done"', 'the property keeps its full valueText');
    assert.equal(textProps[0].isLiteral, true, 'the property is a literal');
    assert.equal(textProps[0].literal, '50% done', 'the value is the text between the quotes');
    assert.equal(m.unowned.length, 0, 'the statement is owned, not unowned');
});

test('a double-quoted literal answers the way the single-quoted one does', () => {
    // Task DQ3's literalInfo-level pins (design ruling Q4): since DQ3 the value layer reads
    // the " literal with the same rules as ' - "5" is a literal with the string value '5'
    // gives, and the "" doubling inside "a""b" is one literal quote, so the value is a"b -
    // the same RULE both kinds follow ('a''b' answers a'b by the same doubling).
    assert.deepEqual(literalInfo('"5"'), literalInfo("'5'"));
    assert.equal(literalInfo('"5"').isLiteral, true);
    assert.equal(literalInfo('"5"').value, '5');
    assert.equal(literalInfo('"a""b"').isLiteral, true);
    assert.equal(literalInfo('"a""b"').value, 'a"b');
    assert.equal(literalInfo("'a''b'").value, "a'b");
});

test('the transpose flip keeps the concatenation idiom out of the argument tail', () => {
    // D2's red pin at the parser level. The whitespace-skipping transpose rule read the quote
    // that follows the space in [num2str(i) '/'] as an operator, then entered the string scan
    // at the string's CLOSING quote, so the call's tail leaked into the argument text: at base
    // the Text argument read [num2str(i) '/']). MATLAB tests the character immediately before
    // the quote, so the quote after the space opens the string, the quote after the slash
    // closes it, and the argument text is exactly the concatenation.
    const m = parseComponents(sourceOf([
        'classdef IdiomArgApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Label',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            app.Label = uilabel(app.UIFigure, 'Text', [num2str(i) '/']);",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const label = m.controls.find((control) => control.name === 'Label');
    const textArg = label.args.find((arg) => arg.name === 'Text');
    assert.equal(textArg.valueText, "[num2str(i) '/']",
        'the argument is the concatenation, not the call tail the mis-scan carried in');
    assert.equal(textArg.isLiteral, false, 'the idiom is not a literal, as before');
});

// A two-statement app on a grid: the shared line is the calib shape the slice owns.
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
].join('\n');

test('a line whose every statement is ownable lands all its props', () => {
    // The multi-statement-lines slice, ruling Q1 (D-a): the calib line holds two owned
    // shapes, so both props land on the control, sharing the line number, and the line
    // leaves the unowned list.
    const m = parseComponents(sourceOf(SHARED_LINE_APP));
    const btn = m.controls.find((control) => control.name === 'Btn');
    assert.ok(btn, 'the button is owned');
    const row = btn.props.find((prop) => prop.name === 'Layout.Row');
    const column = btn.props.find((prop) => prop.name === 'Layout.Column');
    assert.ok(row && column, 'both props landed');
    assert.equal(row.valueText, '1');
    assert.equal(column.valueText, '[2 4]');
    assert.equal(row.line, 12, 'the props share the line number');
    assert.equal(column.line, 12);
    assert.equal(btn.row, 1);
    assert.ok(btn.gridPlaced, 'the cell is read from the landed props');
    assert.equal(m.unowned.length, 0, 'the line is no longer one unowned entry');
});

test('a string-valued prop on a multi-statement line lands its true literal', () => {
    // The fix round: the parts' values read the file's TRUE text (the raw scan is its own
    // splitStatements pass), never the string-blanked code - at the committed base the
    // Text of this line landed blanked, where the file says 'Ok'.
    const text = SHARED_LINE_APP
        .replace('            app.Btn.Layout.Row = 1; app.Btn.Layout.Column = [2 4];',
            "            app.Btn.Text = 'Ok'; app.Btn.Position = [10 10 100 22];");
    const m = parseComponents(sourceOf(text));
    const btn = m.controls.find((control) => control.name === 'Btn');
    const text_ = btn.props.find((prop) => prop.name === 'Text');
    assert.ok(text_, 'the Text prop landed');
    assert.equal(text_.valueText, "'Ok'", 'the value is the file true text');
    assert.equal(text_.literal, 'Ok', 'the literal is the true string');
    const pos = btn.props.find((prop) => prop.name === 'Position');
    assert.deepEqual(pos.literal.flat(), [10, 10, 100, 22]);
    assert.equal(m.unowned.length, 0);
});

test('a line with an unownable statement stays one unowned entry', () => {
    // Ruling Q1 (D-b): all-or-nothing. The variable l binds no tracked control, so both
    // statements of the line are unownable; the line stays ONE unowned entry whose text is
    // the whole line - count and span unchanged from base.
    const text = SHARED_LINE_APP
        .replace('            app.Btn.Layout.Row = 1; app.Btn.Layout.Column = [2 4];',
            '            l.Layout.Row = 1; l.Layout.Column = 1;');
    const m = parseComponents(sourceOf(text));
    const entries = m.unowned.filter((entry) => entry.text.includes('l.Layout.Row = 1'));
    assert.equal(entries.length, 1, 'the line is one unowned entry, not two');
    assert.ok(entries[0].text.includes('l.Layout.Column = 1'),
        'the entry text is the whole line');
    assert.equal(entries[0].line, entries[0].endLine, 'the span is the line, unchanged');
});

// ===========================================================================
// The factory-RHS shape (the factory-RHS slice, FA1): app.X = app.m(...), where app.m names
// a METHOD of the class, owns the control X with the type 'unknown' - the tool owns the
// NAME without claiming the TYPE. The boundary is the methods list: a call to a name that
// is not a class method is never a factory creation.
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

test('a factory-RHS creation owns an unknown-type control; the boundary is the methods list', () => {
    const m = parseComponents(readAppSource(new TextEncoder().encode(FACTORY_LINES.join('\n')), 'factory app'));
    const label = m.controls.find((c) => c.name === 'FactoryLabel');
    assert.ok(label, 'the factory-RHS creation owns the control (red at base: kind statement, no control)');
    // the supported makeLabel body projects its real type now (design Q3): the unknown type
    // remains only for unsupported factory bodies
    assert.equal(label.type, 'uilabel');
    assert.equal(label.parent, 'UIFigure');
    assert.equal(label.createLine, 13);
    assert.ok(!m.unowned.some((entry) => entry.line === 13), 'the creation line leaves unowned');
    // the unknown type is the literal 'unknown': KINDS lacks it, so kindOf answers null
    assert.equal(kindOf('unknown'), null);
});

test('a call to a name that is not a class method is never a factory creation', () => {
    // the boundary fixture: idt_presets is a function, not a method of the class - both
    // lines stay unowned 'statement' exactly as at base (a green guard)
    const boundary = FACTORY_LINES.slice();
    boundary[12] = '            app.NotFactory = idt_presets();';
    boundary[13] = '            p = idt_presets();';
    const m = parseComponents(readAppSource(new TextEncoder().encode(boundary.join('\n')), 'boundary app'));
    assert.equal(m.controls.find((c) => c.name === 'NotFactory'), undefined);
    const entry = m.unowned.find((e) => e.line === 13);
    assert.ok(entry, 'the non-method app-bound call stays unowned');
    assert.equal(entry.kind, 'statement');
    const bare = m.unowned.find((e) => e.line === 14);
    assert.ok(bare, 'the bare local call stays unowned');
    assert.equal(bare.kind, 'statement');
});

test('a later property line of a factory-created control lands its prop and fires no unknownControl', () => {
    const m = parseComponents(readAppSource(new TextEncoder().encode(FACTORY_LINES.join('\n')), 'factory app'));
    const label = m.controls.find((c) => c.name === 'FactoryLabel');
    assert.ok(label, 'the control exists (red at base)');
    const tag = label.props.find((p) => p.name === 'Tag');
    assert.ok(tag, 'the Tag prop lands on the control (red at base: the unknownControl problem fires)');
    assert.equal(tag.valueText, "'x'");
    assert.equal(tag.line, 14);
    assert.ok(!m.problems.some((p) => p.kind === 'unknownControl'), 'no unknownControl problem fires');
});


// ===========================================================================
// The cross-review fix round (ruling C2): the double-quote gates open at the readers that
// already carry both quotes. A cell of double-quoted strings is a literal cell, and a
// creation pair written with double quotes lands its name - no new string-reading logic,
// the gates open, the existing readers read.

test('a cell of double-quoted strings is a literal cell of strings', () => {
    // At base the cell reader took only the apostrophe, so {"one", "two"} refused with "the
    // cell holds something that is not a string".
    const info = literalInfo('{"one", "two"}');
    assert.equal(info.isLiteral, true);
    assert.deepEqual(info.value, ['one', 'two']);
    assert.equal(info.reason, '');
});

test('a creation pair written with double quotes lands its name', () => {
    // At base the pair {"Text", "Hi"} read as two positional values with no names. The name
    // gate (literalName / isLiteralString) accepts either quote now, so the pair lands as
    // the named pair the apostrophe form has always made.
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
        '            app.L = uilabel(app.G, "Text", "Hi");',
        '        end',
        '    end',
        'end',
        '',
    ];
    const m = parseComponents(readAppSource(new TextEncoder().encode(source.join('\n'))));
    const l = m.controls.find((c) => c.name === 'L');
    assert.ok(l, 'the control lands');
    assert.deepEqual(l.args, [{
        name: 'Text', valueText: '"Hi"', isLiteral: true, literal: 'Hi', paired: true,
    }]);
});

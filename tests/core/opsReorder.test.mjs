// Task 4 of version 2: the reorderControl op - the planner (makeReorderControl), the block
// group reader (opsSpans.blockGroup) and the applyOps case that moves a control's block GROUP
// past the neighbouring sibling's whole group. A block group is the container's own block plus
// its descendants' (parent-then-child order preserved inside), so a panel never lands after
// its children - a file that would error at run time. The moved block's own lines are
// untouched; the line shift runs over the methods machinery. Nothing touches a file: the
// fixture is a small app written here, in the array-of-lines style the other core tests use,
// and the moved-to text is asserted as the exact lines. Design 7.5: the file's creation
// sequence is MATLAB's paint order; first among siblings refuses backward, last refuses
// forward; a grid-placed control and a tab refuse with the standing words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { makeReorderControl, makeOp, makeDeleteControl } from '../../src/core/makeOp.mjs';
import { blockGroup } from '../../src/core/opsSpans.mjs';

// Siblings under UIFigure, in creation order: ButtonOne, PanelOne (holding InnerButton),
// ButtonTwo, TabGroup, GridLayout. ButtonOne and ButtonTwo bind the methods defined below, so
// a callback sits on each side of the panel's group. TabOne has no Position line of its own
// (its place is its group's) and GridLabel is placed by GridLayout's grid.
const APP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        ButtonOne',
    '        PanelOne',
    '        InnerButton',
    '        ButtonTwo',
    '        TabGroup',
    '        TabOne',
    '        GridLayout',
    '        GridLabel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 640 480];',
    '',
    '            % Create ButtonOne',
    '            app.ButtonOne = uibutton(app.UIFigure);',
    "            app.ButtonOne.Text = 'One';",
    '            app.ButtonOne.Position = [20 440 100 22];',
    '            app.ButtonOne.ButtonPushedFcn = createCallbackFcn(app, @ButtonOnePushed, true);',
    '',
    '            % Create PanelOne',
    '            app.PanelOne = uipanel(app.UIFigure);',
    "            app.PanelOne.Title = 'Panel';",
    '            app.PanelOne.Position = [20 140 260 280];',
    '',
    '            % Create InnerButton',
    '            app.InnerButton = uibutton(app.PanelOne);',
    "            app.InnerButton.Text = 'Inner';",
    '            app.InnerButton.Position = [20 220 100 22];',
    '',
    '            % Create ButtonTwo',
    '            app.ButtonTwo = uibutton(app.UIFigure);',
    "            app.ButtonTwo.Text = 'Two';",
    '            app.ButtonTwo.Position = [20 100 100 22];',
    '            app.ButtonTwo.ButtonPushedFcn = createCallbackFcn(app, @ButtonTwoPushed, true);',
    '',
    '            % Create TabGroup',
    '            app.TabGroup = uitabgroup(app.UIFigure);',
    '            app.TabGroup.Position = [300 140 180 120];',
    '',
    '            % Create TabOne',
    '            app.TabOne = uitab(app.TabGroup);',
    "            app.TabOne.Title = 'One';",
    '',
    '            % Create GridLayout',
    '            app.GridLayout = uigridlayout(app.UIFigure);',
    '            app.GridLayout.Position = [300 20 180 100];',
    '',
    '            % Create GridLabel',
    '            app.GridLabel = uilabel(app.GridLayout);',
    '            app.GridLabel.Layout.Row = 1;',
    '            app.GridLabel.Layout.Column = 1;',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function ButtonOnePushed(app, event)',
    "            disp('one');",
    '        end',
    '',
    '        function ButtonTwoPushed(app, event)',
    "            disp('two');",
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after ButtonTwo moves backward past the previous sibling's WHOLE group - the
// panel's group carries InnerButton, so ButtonTwo lands between ButtonOne's block and the
// panel's comment. The blank line before the moved group goes with it, and the blank line
// after the neighbour's group stays behind as the new separation.
const APP_AFTER_BACKWARD = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        ButtonOne',
    '        PanelOne',
    '        InnerButton',
    '        ButtonTwo',
    '        TabGroup',
    '        TabOne',
    '        GridLayout',
    '        GridLabel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 640 480];',
    '',
    '            % Create ButtonOne',
    '            app.ButtonOne = uibutton(app.UIFigure);',
    "            app.ButtonOne.Text = 'One';",
    '            app.ButtonOne.Position = [20 440 100 22];',
    '            app.ButtonOne.ButtonPushedFcn = createCallbackFcn(app, @ButtonOnePushed, true);',
    '',
    '            % Create ButtonTwo',
    '            app.ButtonTwo = uibutton(app.UIFigure);',
    "            app.ButtonTwo.Text = 'Two';",
    '            app.ButtonTwo.Position = [20 100 100 22];',
    '            app.ButtonTwo.ButtonPushedFcn = createCallbackFcn(app, @ButtonTwoPushed, true);',
    '',
    '            % Create PanelOne',
    '            app.PanelOne = uipanel(app.UIFigure);',
    "            app.PanelOne.Title = 'Panel';",
    '            app.PanelOne.Position = [20 140 260 280];',
    '',
    '            % Create InnerButton',
    '            app.InnerButton = uibutton(app.PanelOne);',
    "            app.InnerButton.Text = 'Inner';",
    '            app.InnerButton.Position = [20 220 100 22];',
    '',
    '            % Create TabGroup',
    '            app.TabGroup = uitabgroup(app.UIFigure);',
    '            app.TabGroup.Position = [300 140 180 120];',
    '',
    '            % Create TabOne',
    '            app.TabOne = uitab(app.TabGroup);',
    "            app.TabOne.Title = 'One';",
    '',
    '            % Create GridLayout',
    '            app.GridLayout = uigridlayout(app.UIFigure);',
    '            app.GridLayout.Position = [300 20 180 100];',
    '',
    '            % Create GridLabel',
    '            app.GridLabel = uilabel(app.GridLayout);',
    '            app.GridLabel.Layout.Row = 1;',
    '            app.GridLabel.Layout.Column = 1;',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function ButtonOnePushed(app, event)',
    "            disp('one');",
    '        end',
    '',
    '        function ButtonTwoPushed(app, event)',
    "            disp('two');",
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The mirror: ButtonOne moves forward past the next sibling's WHOLE group - the panel's group
// again - and lands between InnerButton's block and ButtonTwo's comment.
const APP_AFTER_FORWARD = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        ButtonOne',
    '        PanelOne',
    '        InnerButton',
    '        ButtonTwo',
    '        TabGroup',
    '        TabOne',
    '        GridLayout',
    '        GridLabel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 640 480];',
    '',
    '            % Create PanelOne',
    '            app.PanelOne = uipanel(app.UIFigure);',
    "            app.PanelOne.Title = 'Panel';",
    '            app.PanelOne.Position = [20 140 260 280];',
    '',
    '            % Create InnerButton',
    '            app.InnerButton = uibutton(app.PanelOne);',
    "            app.InnerButton.Text = 'Inner';",
    '            app.InnerButton.Position = [20 220 100 22];',
    '',
    '            % Create ButtonOne',
    '            app.ButtonOne = uibutton(app.UIFigure);',
    "            app.ButtonOne.Text = 'One';",
    '            app.ButtonOne.Position = [20 440 100 22];',
    '            app.ButtonOne.ButtonPushedFcn = createCallbackFcn(app, @ButtonOnePushed, true);',
    '',
    '            % Create ButtonTwo',
    '            app.ButtonTwo = uibutton(app.UIFigure);',
    "            app.ButtonTwo.Text = 'Two';",
    '            app.ButtonTwo.Position = [20 100 100 22];',
    '            app.ButtonTwo.ButtonPushedFcn = createCallbackFcn(app, @ButtonTwoPushed, true);',
    '',
    '            % Create TabGroup',
    '            app.TabGroup = uitabgroup(app.UIFigure);',
    '            app.TabGroup.Position = [300 140 180 120];',
    '',
    '            % Create TabOne',
    '            app.TabOne = uitab(app.TabGroup);',
    "            app.TabOne.Title = 'One';",
    '',
    '            % Create GridLayout',
    '            app.GridLayout = uigridlayout(app.UIFigure);',
    '            app.GridLayout.Position = [300 20 180 100];',
    '',
    '            % Create GridLabel',
    '            app.GridLabel = uilabel(app.GridLayout);',
    '            app.GridLabel.Layout.Row = 1;',
    '            app.GridLabel.Layout.Column = 1;',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function ButtonOnePushed(app, event)',
    "            disp('one');",
    '        end',
    '',
    '        function ButtonTwoPushed(app, event)',
    "            disp('two');",
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after PanelOne moves backward past ButtonOne: the child's block follows the
// container's, parent then child, and everything else stands.
const APP_AFTER_PANEL_BACKWARD = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        ButtonOne',
    '        PanelOne',
    '        InnerButton',
    '        ButtonTwo',
    '        TabGroup',
    '        TabOne',
    '        GridLayout',
    '        GridLabel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 640 480];',
    '',
    '            % Create PanelOne',
    '            app.PanelOne = uipanel(app.UIFigure);',
    "            app.PanelOne.Title = 'Panel';",
    '            app.PanelOne.Position = [20 140 260 280];',
    '',
    '            % Create InnerButton',
    '            app.InnerButton = uibutton(app.PanelOne);',
    "            app.InnerButton.Text = 'Inner';",
    '            app.InnerButton.Position = [20 220 100 22];',
    '',
    '            % Create ButtonOne',
    '            app.ButtonOne = uibutton(app.UIFigure);',
    "            app.ButtonOne.Text = 'One';",
    '            app.ButtonOne.Position = [20 440 100 22];',
    '            app.ButtonOne.ButtonPushedFcn = createCallbackFcn(app, @ButtonOnePushed, true);',
    '',
    '            % Create ButtonTwo',
    '            app.ButtonTwo = uibutton(app.UIFigure);',
    "            app.ButtonTwo.Text = 'Two';",
    '            app.ButtonTwo.Position = [20 100 100 22];',
    '            app.ButtonTwo.ButtonPushedFcn = createCallbackFcn(app, @ButtonTwoPushed, true);',
    '',
    '            % Create TabGroup',
    '            app.TabGroup = uitabgroup(app.UIFigure);',
    '            app.TabGroup.Position = [300 140 180 120];',
    '',
    '            % Create TabOne',
    '            app.TabOne = uitab(app.TabGroup);',
    "            app.TabOne.Title = 'One';",
    '',
    '            % Create GridLayout',
    '            app.GridLayout = uigridlayout(app.UIFigure);',
    '            app.GridLayout.Position = [300 20 180 100];',
    '',
    '            % Create GridLabel',
    '            app.GridLabel = uilabel(app.GridLayout);',
    '            app.GridLabel.Layout.Row = 1;',
    '            app.GridLabel.Layout.Column = 1;',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function ButtonOnePushed(app, event)',
    "            disp('one');",
    '        end',
    '',
    '        function ButtonTwoPushed(app, event)',
    "            disp('two');",
    '        end',
    '',
    '    end',
    'end',
    '',
];

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'sample app'));
}

test('blockGroup answers the whole group span - the container plus its descendants', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the pinned interface: a leaf is its own block, a container spans its children too
    assert.deepEqual(blockGroup(m, 'ButtonOne'), { firstLine: 23, lastLine: 27 },
        'a leaf is its own creation block');
    assert.deepEqual(blockGroup(m, 'PanelOne'), { firstLine: 29, lastLine: 37 },
        'the container spans its own block and its child block, the blank between included');
    assert.deepEqual(blockGroup(m, 'UIFigure'), { firstLine: 19, lastLine: 60 },
        'the app root is every control ancestor, so its group is the whole creation sequence');
    assert.deepEqual(blockGroup(m, 'TabOne'), { firstLine: 49, lastLine: 51 });

    // a name the file does not create, and a group with a hole in it, answer the empty span
    assert.deepEqual(blockGroup(m, 'GhostButton'), { firstLine: 0, lastLine: 0 });
});

test('backward moves a control past the previous sibling WHOLE group, exact text', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [op, reason] = makeReorderControl(m, 'ButtonTwo', 'backward');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'reorderControl', name: 'ButtonTwo', direction: 'backward' },
        'the op is the plain JSON-able triple the design pins');

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);

    // the exact file text: ButtonTwo lands before the panel's GROUP (panel + child together),
    // not merely before the panel's own block
    assert.deepEqual(m2.lines, APP_AFTER_BACKWARD.slice(0, -1),
        'every line of the file is byte-exact after the move');
    assert.equal(serializeModel(m2), APP_AFTER_BACKWARD.join('\n'));

    // the landed position, in terms of the neighbours
    const at = (line) => m2.lines.indexOf(line);
    const two = at('            % Create ButtonTwo');
    assert.ok(two > at('            app.ButtonOne.ButtonPushedFcn'),
        'ButtonTwo stands after ButtonOne block');
    assert.ok(two < at('            % Create PanelOne'),
        'ButtonTwo stands before the panel whole group, child included');

    // the moved block own lines are byte-identical, and the block takes its leading blank
    assert.deepEqual(m2.lines.slice(two - 1, two + 5), m.lines.slice(37, 43),
        'the unit travels byte for byte, its leading blank line included');
    assert.ok(!serializeModel(m2).includes('\n\n\n'), 'no double blank stands anywhere');
});

test('forward is the mirror of backward, exact text', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [op, reason] = makeReorderControl(m, 'ButtonOne', 'forward');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'reorderControl', name: 'ButtonOne', direction: 'forward' });

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);

    assert.deepEqual(m2.lines, APP_AFTER_FORWARD.slice(0, -1),
        'the mirror move is byte-exact too');
    assert.equal(serializeModel(m2), APP_AFTER_FORWARD.join('\n'));

    const at = (line) => m2.lines.indexOf(line);
    const one = at('            % Create ButtonOne');
    assert.ok(one > at('            app.InnerButton.Position = [20 220 100 22];'),
        'ButtonOne stands after the panel whole group, child included');
    assert.ok(one < at('            % Create ButtonTwo'),
        'ButtonOne stands before ButtonTwo');
    assert.ok(!serializeModel(m2).includes('\n\n\n'), 'no double blank stands anywhere');
});

test('a container move carries its child block, parent then child', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [op, reason] = makeReorderControl(m, 'PanelOne', 'backward');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'reorderControl', name: 'PanelOne', direction: 'backward' },
        'the op names the container alone; the group is found at apply');

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);

    // parent-then-child order survives: the child block follows the container block directly
    assert.deepEqual(m2.lines, APP_AFTER_PANEL_BACKWARD.slice(0, -1),
        'the exact file text after the container move');
    const at = (line) => m2.lines.indexOf(line);
    const panel = at('            % Create PanelOne');
    const inner = at('            % Create InnerButton');
    const one = at('            % Create ButtonOne');
    assert.ok(panel < inner && inner < one, 'panel, child, then the sibling it stepped past');
    assert.deepEqual(m2.lines.slice(inner - 1, inner + 4), ['', m.lines[33], m.lines[34], m.lines[35], m.lines[36]],
        'the child block follows the container block over exactly one blank line');

    // the moved group own lines are byte-identical: the ten lines from the panel comment
    // through the child Position line, extracted from the result, are the original 29..37
    assert.deepEqual(m2.lines.slice(panel, panel + 9), m.lines.slice(28, 37),
        'the moved block own lines travel byte for byte');
    assert.ok(!serializeModel(m2).includes('\n\n\n'), 'no double blank stands anywhere');
});

test('both method bodies stand and a later operation anchor shifts with the move', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // a callback sits on each side of the moved group: ButtonOne above, ButtonTwo below
    const [op] = makeReorderControl(m, 'PanelOne', 'backward');
    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);

    assert.deepEqual(m2.methods, m.methods,
        'the method records stand - the shift runs over them and nets zero here');
    const pushed = m2.methods.find((method) => method.name === 'ButtonOnePushed');
    assert.deepEqual(pushed.body, ["            disp('one');"], 'the first body is intact');
    assert.equal(m2.lines[pushed.startLine - 1], '        function ButtonOnePushed(app, event)',
        'the record still points at its function line');
    const second = m2.methods.find((method) => method.name === 'ButtonTwoPushed');
    assert.deepEqual(second.body, ["            disp('two');"], 'the second body is intact');
    assert.equal(m2.lines[36],
        '            app.ButtonOne.ButtonPushedFcn = createCallbackFcn(app, @ButtonOnePushed, true);',
        'the binding above the move travels with its block, byte-identical');
    assert.equal(m2.lines[42],
        '            app.ButtonTwo.ButtonPushedFcn = createCallbackFcn(app, @ButtonTwoPushed, true);',
        'the binding below the move never moved, byte-identical');

    // a later operation of the same replay is anchored where it was recorded; the move shifts
    // its anchor. PanelOne forward carries its group PAST ButtonTwo, so ButtonTwo's Text line
    // (recorded at 41) must be found at 31 when the setProperty replays.
    const [move] = makeReorderControl(m, 'PanelOne', 'forward');
    const [edit] = makeOp(m, 'setProperty', 'ButtonTwo', 'Text', "'Deux'");
    const [m3, replay] = applyOps(m, [JSON.parse(JSON.stringify(move)), edit]);
    assert.deepEqual(replay.applied, [true, true], 'both operations apply, in order');
    assert.equal(m3.lines[30], "            app.ButtonTwo.Text = 'Deux';",
        'the edit lands on the moved line at its new place');
    assert.equal(m3.lines[31], '            app.ButtonTwo.Position = [20 100 100 22];',
        'the rest of the block travels untouched');
});

test('first among siblings refuses backward, last refuses forward, with reasons', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [opFirst, reasonFirst] = makeReorderControl(m, 'ButtonOne', 'backward');
    assert.equal(opFirst, null);
    assert.equal(reasonFirst,
        "the control ButtonOne is already the first of its parent's children, "
            + 'so it cannot move backward');

    const [opLast, reasonLast] = makeReorderControl(m, 'GridLayout', 'forward');
    assert.equal(opLast, null);
    assert.equal(reasonLast,
        "the control GridLayout is already the last of its parent's children, "
            + 'so it cannot move forward');

    // the app root itself, a ghost, and a direction that is neither forward nor backward
    const [opRoot, reasonRoot] = makeReorderControl(m, 'UIFigure', 'backward');
    assert.equal(opRoot, null);
    assert.equal(reasonRoot, 'the control UIFigure is the app root itself, so the reorder is refused');

    const [opGhost, reasonGhost] = makeReorderControl(m, 'GhostButton', 'backward');
    assert.equal(opGhost, null);
    assert.equal(reasonGhost,
        'the file does not create a control called GhostButton, so no operation can name it');

    const [opWay, reasonWay] = makeReorderControl(m, 'ButtonTwo', 'sideways');
    assert.equal(opWay, null);
    assert.equal(reasonWay, "the reorder must be given the direction 'forward' or 'backward'");
});

test('a grid-placed control and a tab refuse with the standing words', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // a grid-placed control: its place is the grid's
    const [opGrid, reasonGrid] = makeReorderControl(m, 'GridLabel', 'backward');
    assert.equal(opGrid, null);
    assert.equal(reasonGrid,
        'the control GridLabel is placed by a grid, so it has no position of its own');

    // a tab: the file holds no Position line for it, its place is its group's
    const [opTab, reasonTab] = makeReorderControl(m, 'TabOne', 'forward');
    assert.equal(opTab, null);
    assert.equal(reasonTab, 'the control TabOne has no Position line');
});

test('validateSave accepts the reordered file', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the whole gate, the re-read comparison included: the re-parsed creation order is the
    // moved one
    const [op] = makeReorderControl(m, 'PanelOne', 'backward');
    const report = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(report.problems, []);
    assert.equal(report.ok, true);
});

test('the apply re-checks on the lines as they stand now', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // a name the file does not create: the whole operation is skipped, every line stands
    const [m2, report] = applyOps(m,
        { kind: 'reorderControl', name: 'GhostButton', direction: 'backward' });
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped.length, 1);
    assert.match(report.skipped[0].reason, /GhostButton/);
    assert.match(report.skipped[0].reason, /skipped/);
    assert.deepEqual(m2.lines, APP_LINES.slice(0, -1), 'a skipped reorder leaves every line');

    // an op without the fields the planner makes is skipped with the shape reason
    const [m3, replay] = applyOps(m, { kind: 'reorderControl', name: 'ButtonTwo' });
    assert.deepEqual(replay.applied, [false]);
    assert.match(replay.skipped[0].reason, /does not carry the fields makeReorderControl makes/);
    assert.deepEqual(m3.lines, APP_LINES.slice(0, -1));

    // in-order replay: the delete takes the recorded neighbour out, so the reorder skips -
    // the sibling it must step past is gone, and the file keeps the delete result alone
    const [deleteOp] = makeDeleteControl(m, ['PanelOne']);
    const [moveOp] = makeReorderControl(m, 'ButtonTwo', 'backward');
    const [m4, both] = applyOps(m, [deleteOp, JSON.parse(JSON.stringify(moveOp))]);
    assert.deepEqual(both.applied, [true, false]);
    assert.equal(both.skipped.length, 1);
    assert.match(both.skipped[0].reason, /PanelOne/);
    assert.match(both.skipped[0].reason, /skipped/);
    for (const line of m4.lines) {
        assert.ok(!line.includes('PanelOne'), 'the delete result stands, the move skipped');
    }
});

test('a CRLF file with no final newline keeps its EOLs and final-newline state', () => {
    // the trailing '' of APP_LINES stands for the final newline, so the CRLF fixture drops it
    const crlfText = APP_LINES.slice(0, -1).join('\r\n');
    assert.ok(!crlfText.endsWith('\n'), 'the fixture has no final newline');
    const m = modelOf(crlfText);
    assert.equal(m.src.finalNewline, false);
    assert.equal(m.src.dominantEol, '\r\n');

    const [op] = makeReorderControl(m, 'ButtonTwo', 'backward');
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);

    const text = serializeModel(m2);
    assert.equal(text, APP_AFTER_BACKWARD.slice(0, -1).join('\r\n'),
        'the untouched lines keep their CRLF terminators, byte for byte');
    assert.ok(!text.endsWith('\n'), 'the final-newline state is kept');
    for (const t of m2.src.terminators) {
        assert.ok(t === '\r\n' || t === '', `no line ending was invented: ${JSON.stringify(t)}`);
    }
    assert.equal(m2.src.terminators[m2.src.terminators.length - 1], '',
        'the last line still carries the empty terminator');
});

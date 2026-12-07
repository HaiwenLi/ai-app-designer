// Task 3 of version 2: the reparentControl op - the planner (makeReparentControl) and the
// applyOps case that rewrites a control's parent argument and its Position line: the old
// Position is re-expressed in the app root's frame, then in the new parent's drawable frame -
// the same frame math the canvas draws with (rectsOf + controlRects), applied to writing. The
// creation block STAYS in its sequence (App Designer exports keep the creations flat): no line
// moves, the block's line count does not change. Nothing touches a file: the fixture is a small
// app written here, in the array-of-lines style the other core tests use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { makeReparentControl, positionText } from '../../src/core/makeOp.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';
import { rebasedPosition } from '../../src/core/place.mjs';

// Button sits in PanelA; the move under test carries it into PanelB, which overlaps PanelA so
// the rebased numbers stay positive. TabGroup holds TabOne (a tab is a pixel parent the move
// accepts, and a moved tab itself has no Position line of its own to rebase - refused);
// GridLayout holds GridLabel by Layout.Row and Layout.Column (a grid-placed control's place is
// the grid's).
const APP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        PanelA',
    '        PanelB',
    '        TabGroup',
    '        TabOne',
    '        GridLayout',
    '        GridLabel',
    '        Button',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            % Create PanelA',
    '            app.PanelA = uipanel(app.UIFigure);',
    "            app.PanelA.Title = 'A';",
    '            app.PanelA.Position = [20 20 200 240];',
    '',
    '            % Create PanelB',
    '            app.PanelB = uipanel(app.UIFigure);',
    "            app.PanelB.Title = 'B';",
    '            app.PanelB.Position = [40 30 220 240];',
    '',
    '            % Create TabGroup',
    '            app.TabGroup = uitabgroup(app.UIFigure);',
    '            app.TabGroup.Position = [280 180 180 120];',
    '',
    '            % Create TabOne',
    '            app.TabOne = uitab(app.TabGroup);',
    "            app.TabOne.Title = 'One';",
    '',
    '            % Create GridLayout',
    '            app.GridLayout = uigridlayout(app.UIFigure);',
    '            app.GridLayout.Position = [280 20 180 140];',
    '',
    '            % Create GridLabel',
    '            app.GridLabel = uilabel(app.GridLayout);',
    '            app.GridLabel.Layout.Row = 1;',
    '            app.GridLabel.Layout.Column = 1;',
    '',
    '            % Create Button',
    '            app.Button = uibutton(app.PanelA);',
    "            app.Button.Text = 'Run';",
    '            app.Button.Position = [30 40 100 22];',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after Button moves from PanelA to PanelB: the creation line's parent argument and
// the Position line take the new frame; every other byte stands.
const APP_AFTER_MOVE = APP_LINES.slice();
APP_AFTER_MOVE[49] = '            app.Button = uibutton(app.PanelB);';
APP_AFTER_MOVE[51] = '            app.Button.Position = [10 30 100 22];';

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'sample app'));
}

test('the move from panel A to panel B carries the parent arg and the rebased Position', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // both frames, computed from the model the way the canvas draws them (rectsOf + controlRects):
    //   PanelA absolute (20, 20), titled - drawable origin (20 + 1, 20 + 1) = (21, 21)
    //   PanelB absolute (40, 30), titled - drawable origin (40 + 1, 30 + 1) = (41, 31)
    //   Button: Position [30 40 100 22] measured from PanelA's drawable origin
    //           -> absolute (21 + 30, 21 + 40) = (51, 61), the size carried through
    //   re-expressed in PanelB's frame: (51 - 41, 61 - 31) = (10, 30) -> [10 30 100 22]
    const frames = controlRects(rectsOf(m));
    const drawOf = (name) => {
        const row = frames.find((entry) => entry.name === name);
        return [row.drawX, row.drawY];
    };
    assert.deepEqual(drawOf('PanelA'), [21, 21], 'PanelA drawable origin, the test frame');
    assert.deepEqual(drawOf('PanelB'), [41, 31], 'PanelB drawable origin, the test frame');
    const button = frames.find((entry) => entry.name === 'Button');
    assert.deepEqual([button.x, button.y, button.w, button.h], [51, 61, 100, 22],
        'Button absolute in the root frame, the test frame');

    const [op, reason] = makeReparentControl(m, 'Button', 'PanelB');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'reparentControl', name: 'Button', parent: 'PanelB' },
        'the op is the plain JSON-able pair the design pins - the Position is computed at apply');

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);

    // the two rewritten lines, the exact bytes both ways
    assert.equal(m2.lines[49], '            app.Button = uibutton(app.PanelB);',
        'the creation line takes the new parent argument');
    assert.equal(m2.lines[51], '            app.Button.Position = [10 30 100 22];',
        'the Position line is the old position re-expressed in the new frame');

    // the creation block does not move: the line count stands, the lines before and after the
    // block are byte-identical, and the Text line inside it keeps its bytes
    assert.equal(m2.lines.length, m.lines.length, 'the reparent adds and removes no line');
    assert.deepEqual(m2.lines.slice(0, 48), m.lines.slice(0, 48),
        'every line before the block is byte-identical');
    assert.equal(m2.lines[50], m.lines[50], 'the Text line inside the block keeps its bytes');
    assert.deepEqual(m2.lines.slice(52), m.lines.slice(52),
        'every line after the block is byte-identical');

    assert.equal(serializeModel(m2), APP_AFTER_MOVE.join('\n'));
});

test('a move to the app root re-expresses the Position in the root frame', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // Button absolute (51, 61) - the arithmetic above; the root's drawable origin is (0, 0),
    // so the file Position is the absolute rectangle itself: [51 61 100 22]
    const [op, reason] = makeReparentControl(m, 'Button', '$root');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'reparentControl', name: 'Button', parent: '' },
        'the op names the figure with the empty parent, as makeAddControl writes it');

    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);
    assert.equal(m2.lines[49], '            app.Button = uibutton(app.UIFigure);',
        'the parent argument takes the figure name');
    assert.equal(m2.lines[51], '            app.Button.Position = [51 61 100 22];',
        'the root frame Position');

    // the save gate takes the root move too (H1): the intended parent of '' is the figure's
    // name, the same resolution the addControl case of the gate makes, so the rewritten
    // creation line re-parses to the intended parent
    const gate = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(gate.problems, []);
    assert.equal(gate.ok, true);
});

test('a move onto a tab is accepted and re-expresses the Position in the tab frame', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the tab frame, computed from the model the way the canvas draws it:
    //   TabGroup absolute (280, 180), its drawable origin (280 + 0, 180 + 0) = (280, 180)
    //   TabOne: the tab row [1 1 178 95] in the group's frame, drawable origin (0, 0) in it
    //           -> absolute drawable origin (280 + 1, 180 + 1) = (281, 181)
    //   Button absolute (51, 61) - the arithmetic of the panel-move test
    //   re-expressed in the tab frame: (51 - 281, 61 - 181) = (-230, -120) -> [-230 -120 100 22]
    //   the rebase never clamps: the true rect stands even when it lands outside the tab
    const frames = controlRects(rectsOf(m));
    const tab = frames.find((entry) => entry.name === 'TabOne');
    assert.deepEqual([tab.drawX, tab.drawY, tab.w, tab.h], [281, 181, 178, 95],
        'TabOne absolute rect and drawable origin, the test frame');

    const [op, reason] = makeReparentControl(m, 'Button', 'TabOne');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'reparentControl', name: 'Button', parent: 'TabOne' },
        'a tab is in the accepting set - makeAddControl parent rules, tabs included');

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);
    assert.equal(m2.lines[49], '            app.Button = uibutton(app.TabOne);',
        'the creation line takes the tab as the parent argument');
    assert.equal(m2.lines[51], '            app.Button.Position = [-230 -120 100 22];',
        'the Position line is the old position re-expressed in the tab frame');
    assert.equal(m2.lines.length, m.lines.length, 'the reparent adds and removes no line');

    // the re-read gate takes the tab parent too
    const gate = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(gate.problems, []);
    assert.equal(gate.ok, true);
});

test('the refusals name the standing words', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the grid as the new parent
    const [opGrid, reasonGrid] = makeReparentControl(m, 'Button', 'GridLayout');
    assert.equal(opGrid, null);
    assert.equal(reasonGrid,
        'the parent GridLayout is not a container that positions its children by pixels, '
            + 'so the reparent is refused');

    // a parent that does not exist
    const [opGhostParent, reasonGhostParent] = makeReparentControl(m, 'Button', 'GhostPanel');
    assert.equal(opGhostParent, null);
    assert.equal(reasonGhostParent,
        'the file has no control GhostPanel to place the control in, so the reparent is refused');

    // a control that does not exist
    const [opGhost, reasonGhost] = makeReparentControl(m, 'GhostButton', 'PanelB');
    assert.equal(opGhost, null);
    assert.equal(reasonGhost,
        'the file does not create a control called GhostButton, so no operation can name it');

    // a control placed by a grid: its place is the grid's
    const [opGridChild, reasonGridChild] = makeReparentControl(m, 'GridLabel', 'PanelB');
    assert.equal(opGridChild, null);
    assert.equal(reasonGridChild,
        'the control GridLabel is placed by a grid, so it has no position of its own');

    // a tab as the moved control: the file holds no Position line for it, its place is the
    // group's
    const [opTabMoved, reasonTabMoved] = makeReparentControl(m, 'TabOne', 'PanelB');
    assert.equal(opTabMoved, null);
    assert.equal(reasonTabMoved, 'the control TabOne has no Position line');

    // into itself: the file would error at run time and the frames would cycle
    const [opSelf, reasonSelf] = makeReparentControl(m, 'PanelA', 'PanelA');
    assert.equal(opSelf, null);
    assert.equal(reasonSelf,
        'the parent PanelA is the control PanelA itself or one of its descendants, '
            + 'so the reparent is refused');
});

test('validateSave accepts the reparented file', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the rebase passes the whole gate, the re-read comparison included
    const [op] = makeReparentControl(m, 'Button', 'PanelB');
    const report = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(report.problems, []);
    assert.equal(report.ok, true);
});

test('the apply re-checks the parent on the lines as they stand now', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // an op handed over directly whose parent the file does not hold: the whole operation is
    // skipped and every line stands
    const [m2, report] = applyOps(m,
        { kind: 'reparentControl', name: 'Button', parent: 'GhostPanel' });
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped.length, 1);
    assert.match(report.skipped[0].reason, /GhostPanel/);
    assert.match(report.skipped[0].reason, /skipped/);
    assert.deepEqual(m2.lines, APP_LINES.slice(0, -1),
        'a skipped reparent leaves every line as it was');
});

test('a CRLF file with no final newline keeps its EOLs and final-newline state', () => {
    // the trailing '' of APP_LINES stands for the final newline, so the CRLF fixture drops it
    const crlfText = APP_LINES.slice(0, -1).join('\r\n');
    assert.ok(!crlfText.endsWith('\n'), 'the fixture has no final newline');
    const m = modelOf(crlfText);
    assert.equal(m.src.finalNewline, false);
    assert.equal(m.src.dominantEol, '\r\n');

    const [op] = makeReparentControl(m, 'Button', 'PanelB');
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);

    const text = serializeModel(m2);
    assert.equal(text, APP_AFTER_MOVE.slice(0, -1).join('\r\n'),
        'the untouched lines keep their CRLF terminators, byte for byte');
    assert.ok(!text.endsWith('\n'), 'the final-newline state is kept');
    for (const t of m2.src.terminators) {
        assert.ok(t === '\r\n' || t === '', `no line ending was invented: ${JSON.stringify(t)}`);
    }
    assert.equal(m2.src.terminators[m2.src.terminators.length - 1], '',
        'the last line still carries the empty terminator');
});

test('a rebased Position that is a dirty binary fraction saves through the gate', () => {
    // Button Position [30.1 40 100 22] in PanelA: the rebase (21 + 30.1) - 41 lands on the
    // dirty binary fraction 10.100000000000001, the way 0.1 + 0.2 lands beside 0.3. The
    // apply writes the line with positionText's compact form, so the gate's intended
    // Position text must be positionText too - not the raw join with every binary digit.
    const lines = APP_LINES.slice();
    lines[51] = '            app.Button.Position = [30.1 40 100 22];';
    const m = modelOf(lines.join('\n'));

    // the same frames the panel-move test pins
    const frames = controlRects(rectsOf(m));
    const drawOf = (name) => {
        const row = frames.find((entry) => entry.name === name);
        return [row.drawX, row.drawY];
    };
    assert.deepEqual(drawOf('PanelA'), [21, 21], 'PanelA drawable origin, the test frame');
    assert.deepEqual(drawOf('PanelB'), [41, 31], 'PanelB drawable origin, the test frame');

    // the fixture is the case itself: the raw join and positionText spell the rebased
    // rectangle differently
    const [position] = rebasedPosition(m, 'Button', 'PanelB');
    assert.deepEqual(position, [10.100000000000001, 30, 100, 22],
        'the rebased rectangle carries the dirty binary fraction');
    assert.notEqual(`[${position.join(' ')}]`, positionText(position),
        'the raw join and positionText differ, the spelling the gate got wrong');

    const [op] = makeReparentControl(m, 'Button', 'PanelB');
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);
    assert.equal(m2.lines[51], '            app.Button.Position = [10.1 30 100 22];',
        'the written line is positionText of the rebased rectangle');

    // the gate answers ok: its intended Position text is what the line was written with
    const gate = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(gate.problems, []);
    assert.equal(gate.ok, true);
});

test('a shared-line Position refuses the reparent at the press', () => {
    // The fix round (ruling Q3): the apply's rebase rewrites the Position line in place,
    // so a Position that shares its line with another statement refuses - the neighbor's
    // bytes would ride the rewrite's tail groups. The sentence is the shared-line
    // refusal's reparented tail.
    const lines = APP_LINES.slice();
    const idx = lines.indexOf('            app.Button.Position = [30 40 100 22];');
    assert.ok(idx > 0, 'the fixture carries the single-line Position');
    lines[idx] = "            app.Button.Position = [30 40 100 22]; app.Button.Tag = 'a';";
    const m = modelOf(lines.join('\n'));
    const [op, reason] = makeReparentControl(m, 'Button', 'PanelB');
    assert.equal(op, null);
    assert.equal(reason,
        'the Position of Button shares its line with another statement, so it must '
            + 'stand on its own line before it can be reparented');
});

test('a Position written across continuation lines refuses at the press', () => {
    // The reader joins a `...` continuation into one statement, so it stores the Position
    // and the rebase is computable - but no single physical line carries it, and the apply
    // rewrites ONE line (the re-rule of the review round). The planner refuses here, with
    // the honest words, so nothing is planned and nothing is applied.
    const lines = APP_LINES.slice();
    lines[51] = '            app.Button.Position = [30 40 ...';
    lines.splice(52, 0, '                100 22];');
    const m = modelOf(lines.join('\n'));

    // the reader stored the multi-line statement as one Position prop: this is the case
    // the refusal is for, not a control the reader never read
    const stored = m.controls.find((entry) => entry.name === 'Button')
        .props.find((prop) => prop.name === 'Position');
    assert.deepEqual(stored.literal.flat(), [30, 40, 100, 22],
        'the reader stores the continuation Position');

    const [op, reason] = makeReparentControl(m, 'Button', 'PanelB');
    assert.equal(op, null);
    assert.equal(reason,
        'the Position of Button is written across continuation lines, so it must '
            + 'stand on one line before it can be reparented');

    // the refusal is the continuation's alone: the same move from the single-line
    // Position fixture still plans
    const single = modelOf(APP_LINES.join('\n'));
    const [plainOp, plainReason] = makeReparentControl(single, 'Button', 'PanelB');
    assert.equal(plainReason, '');
    assert.deepEqual(plainOp, { kind: 'reparentControl', name: 'Button', parent: 'PanelB' });
});

// ===========================================================================
// The factory-RHS slice: reparenting a factory-created control REFUSES - the move would
// rewrite the parent argument inside a call the tool does not own. The refusal joins the
// reparent refusal family, the verb 'reparented'.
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

test('reparenting a factory-created control refuses with the family sentence', () => {
    const m = modelOf(FACTORY_LINES.join('\n'));
    assert.ok(m.controls.some((c) => c.name === 'FactoryLabel'),
        'the control exists in the model');
    const [op, reason] = makeReparentControl(m, 'FactoryLabel', '$root');
    assert.equal(op, null);
    // the factory refusal is design-ruled (Q6): whether the reader typed the control
    // ('unknown') or projected it from a supported factory body, the parent argument of its
    // creation call is never rewritten, and the sentence stays exactly the base one
    assert.equal(reason,
        'the control FactoryLabel is created by a call the tool does not own, so it cannot be reparented');
});

// ===========================================================================
// The cursor round-2 fix (ruling C2): the reparent reads neighborLine. At base the reparent
// of the second control on a two-creation line refused with the lying skip - the planner
// said "has no Position line" and the replay skipped with the same false words - sending the
// user hunting a Position line that is not the problem. Both refuse now with the shared-line
// family's reparented sentence.

const TWO_CREATION_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        P',
    '        Btn',
    '        Lbl',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.P = uipanel(app.UIFigure);',
    '            app.Btn = uibutton(app.P); app.Lbl = uilabel(app.P);',
    '            app.Btn.Position = [10 20 30 40];',
    '            app.P.Position = [1 1 400 300];',
    '        end',
    '    end',
    'end',
    '',
];

const SHARED_SENTENCE = 'the control Lbl shares its line with another statement, '
    + 'so it must stand on its own line before it can be reparented';

test('reparenting the second control of a two-creation line refuses with the family sentence', () => {
    // Red at base: the planner answered "the control Lbl has no Position line".
    const m = modelOf(TWO_CREATION_LINES.join('\n'));
    const [op, reason] = makeReparentControl(m, 'Lbl', 'P');
    assert.equal(op, null);
    assert.equal(reason, SHARED_SENTENCE);
});

test('the replay skips the two-creation reparent with the same words', () => {
    // Red at base: the skip said "the control Lbl has no Position line in the file as it
    // stands now" - the lying skip dies.
    const m = modelOf(TWO_CREATION_LINES.join('\n'));
    const [m2, report] = applyOps(m, [{ kind: 'reparentControl', name: 'Lbl', parent: 'P' }]);
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped[0].reason, SHARED_SENTENCE);
    assert.equal(m2.lines.length, m.lines.length, 'no line moved');
});

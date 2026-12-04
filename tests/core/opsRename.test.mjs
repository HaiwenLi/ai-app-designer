// Task 2 of version 2: the renameControl op - the planner (makeRenameControl) and the applyOps
// case that rewrites a control's name everywhere the tool's OWNED regions hold it: the
// declaration, the creation lines, and every app.<Old> reference in the creation block including
// the owned read-only lines such as title(app.Old, ...). The callback METHOD names and their
// binding comments keep the old name (App Designer's own behaviour, decision D3). A reference the
// owned regions cannot reach - a method body's - refuses the WHOLE rename, no partial rewrite
// (Review Focus 3). Nothing touches a file: the fixture is a small app written here, in the
// array-of-lines style the other core tests use, and the renamed text is asserted as exact lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { makeRenameControl } from '../../src/core/makeOp.mjs';

// OldAxes is the renamed control: its block holds the creation, the owned read-only title line,
// the Position and a binding to @OldAxesPushed (the method keeps its name). OldButton is refused
// as a new name (taken). ExtraProp is a declared property no control carries. GhostButton's
// callback body references app.OldButton - an UNOWNED reference, so OldButton's rename refuses
// the whole way.
const APP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        ExtraProp',
    '        OldAxes',
    '        OldButton',
    '        GhostButton',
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
    '            % Create OldAxes',
    '            app.OldAxes = uiaxes(app.UIFigure);',
    "            title(app.OldAxes, 'Trend')",
    '            app.OldAxes.Position = [20 20 300 200];',
    '            app.OldAxes.ButtonPushedFcn = createCallbackFcn(app, @OldAxesPushed, true);',
    '',
    '            % Create OldButton',
    '            app.OldButton = uibutton(app.UIFigure);',
    "            app.OldButton.Text = 'Run';",
    '            app.OldButton.Position = [340 160 100 22];',
    '',
    '            % Create GhostButton',
    '            app.GhostButton = uibutton(app.UIFigure);',
    "            app.GhostButton.Text = 'Ghost';",
    '            app.GhostButton.Position = [340 60 100 22];',
    '            app.GhostButton.ButtonPushedFcn = createCallbackFcn(app, @GhostButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        % button pushed function: OldAxes',
    '        function OldAxesPushed(app, event)',
    '        end',
    '',
    '        % button pushed function: GhostButton',
    '        function GhostButtonPushed(app, event)',
    "            app.OldButton.Text = 'Boo';",
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after OldAxes -> NewAxes: the declaration, the creation, the title line, the Position
// and the binding's app.OldAxes all take the new name; the Create comment, the method name and
// the binding comment above it keep the old one. Nothing else moved.
const APP_AFTER_RENAME = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        ExtraProp',
    '        NewAxes',
    '        OldButton',
    '        GhostButton',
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
    '            % Create OldAxes',
    '            app.NewAxes = uiaxes(app.UIFigure);',
    "            title(app.NewAxes, 'Trend')",
    '            app.NewAxes.Position = [20 20 300 200];',
    '            app.NewAxes.ButtonPushedFcn = createCallbackFcn(app, @OldAxesPushed, true);',
    '',
    '            % Create OldButton',
    '            app.OldButton = uibutton(app.UIFigure);',
    "            app.OldButton.Text = 'Run';",
    '            app.OldButton.Position = [340 160 100 22];',
    '',
    '            % Create GhostButton',
    '            app.GhostButton = uibutton(app.UIFigure);',
    "            app.GhostButton.Text = 'Ghost';",
    '            app.GhostButton.Position = [340 60 100 22];',
    '            app.GhostButton.ButtonPushedFcn = createCallbackFcn(app, @GhostButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        % button pushed function: OldAxes',
    '        function OldAxesPushed(app, event)',
    '        end',
    '',
    '        % button pushed function: GhostButton',
    '        function GhostButtonPushed(app, event)',
    "            app.OldButton.Text = 'Boo';",
    '        end',
    '',
    '    end',
    'end',
    '',
];

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'sample app'));
}

test('the rename takes the owned references and keeps the method names', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [op, reason] = makeRenameControl(m, 'OldAxes', 'NewAxes');
    assert.equal(reason, '');
    assert.deepEqual(op, { kind: 'renameControl', from: 'OldAxes', to: 'NewAxes' },
        'the op is the plain JSON-able pair the design pins');

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);

    // the line count does not change: the rewrite is in place
    assert.equal(m2.lines.length, m.lines.length, 'the rename adds and removes no line');

    // the owned lines take the new name, the exact lines both ways
    assert.equal(m2.lines[5], '        NewAxes', 'the declaration takes the new name');
    assert.equal(m2.lines[19], '            app.NewAxes = uiaxes(app.UIFigure);',
        'the creation line takes the new name');
    assert.equal(m2.lines[20], "            title(app.NewAxes, 'Trend')",
        'the owned read-only title line takes the new name');
    assert.equal(m2.lines[21], '            app.NewAxes.Position = [20 20 300 200];',
        'the Position line takes the new name');
    assert.equal(m2.lines[22],
        '            app.NewAxes.ButtonPushedFcn = createCallbackFcn(app, @OldAxesPushed, true);',
        'the binding takes the new name but keeps the method name');

    // the method names and their binding comments keep the old name (decision D3)
    assert.equal(m2.lines[18], '            % Create OldAxes',
        'the Create comment carries no app. reference and keeps the old name');
    assert.equal(m2.lines[40], '        % button pushed function: OldAxes',
        'the binding comment above the method keeps the old name');
    assert.equal(m2.lines[41], '        function OldAxesPushed(app, event)',
        'the callback method keeps its name');

    // everything else is byte-identical
    assert.deepEqual(m2.lines, APP_AFTER_RENAME.slice(0, -1),
        'every line outside the rewritten tokens is byte-identical');
    assert.equal(serializeModel(m2), APP_AFTER_RENAME.join('\n'));
});

test('the name rules refuse a keyword, a bad identifier and a taken name', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // a keyword refuses with the standing shape
    const [opKw, reasonKw] = makeRenameControl(m, 'OldButton', 'while');
    assert.equal(opKw, null);
    assert.equal(reasonKw, 'the name while is a MATLAB keyword, so the rename is refused');

    // a name that is not an identifier refuses
    const [opId, reasonId] = makeRenameControl(m, 'OldButton', '2ndButton');
    assert.equal(opId, null);
    assert.equal(reasonId, 'the name 2ndButton is not a legal MATLAB identifier, so the rename is refused');

    // a name a control already holds refuses
    const [opCtrl, reasonCtrl] = makeRenameControl(m, 'OldButton', 'GhostButton');
    assert.equal(opCtrl, null);
    assert.equal(reasonCtrl, 'the name GhostButton is taken in the file, so the rename is refused');

    // a name a method holds refuses
    const [opMethod, reasonMethod] = makeRenameControl(m, 'OldButton', 'OldAxesPushed');
    assert.equal(opMethod, null);
    assert.equal(reasonMethod, 'the name OldAxesPushed is taken in the file, so the rename is refused');

    // a name a declared property holds refuses - even when no control carries it
    const [opProp, reasonProp] = makeRenameControl(m, 'OldButton', 'ExtraProp');
    assert.equal(opProp, null);
    assert.equal(reasonProp, 'the name ExtraProp is taken in the file, so the rename is refused');

    // a name that appears as app.<New> anywhere in the file refuses, unowned included
    const [opApp, reasonApp] = makeRenameControl(m, 'OldAxes', 'OldButton');
    assert.equal(opApp, null);
    assert.equal(reasonApp, 'the name OldButton is taken in the file, so the rename is refused');

    // a control the file does not create refuses with the standing shape
    const [opGhost, reasonGhost] = makeRenameControl(m, 'Ghost', 'NewName');
    assert.equal(opGhost, null);
    assert.match(reasonGhost, /does not create a control called Ghost/);
});

test('an unowned reference refuses the whole rename and nothing is rewritten', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // GhostButtonPushed's body references app.OldButton at line 47 - a region the rename does
    // not own - so renaming OldButton refuses WHOLE, with the line named
    const [op, reason] = makeRenameControl(m, 'OldButton', 'RunButton');
    assert.equal(op, null, 'no partial rewrite is planned');
    assert.match(reason, /app\.OldButton/);
    assert.match(reason, /line 47/);
    assert.match(reason, /refused/);

    // the file stands byte-identical afterwards: the planner wrote nothing
    assert.deepEqual(m.lines, APP_LINES.slice(0, -1),
        'a refused rename leaves every line as it was');

    // and the apply case re-checks the same rule at apply: handing the op over directly skips
    // the whole operation and the lines stay byte-identical
    const [m2, report] = applyOps(m, { kind: 'renameControl', from: 'OldButton', to: 'RunButton' });
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped.length, 1);
    assert.match(report.skipped[0].reason, /app\.OldButton/);
    assert.match(report.skipped[0].reason, /line 47/);
    assert.deepEqual(m2.lines, APP_LINES.slice(0, -1),
        'the apply case refuses the whole rewrite too - no partial rewrite');
});

test('a CRLF file with no final newline keeps its EOLs and final-newline state', () => {
    // the trailing '' of APP_LINES stands for the final newline, so the CRLF fixture drops it
    const crlfText = APP_LINES.slice(0, -1).join('\r\n');
    assert.ok(!crlfText.endsWith('\n'), 'the fixture has no final newline');
    const m = modelOf(crlfText);
    assert.equal(m.src.finalNewline, false);
    assert.equal(m.src.dominantEol, '\r\n');

    const [op] = makeRenameControl(m, 'OldAxes', 'NewAxes');
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);

    const text = serializeModel(m2);
    assert.equal(text, APP_AFTER_RENAME.slice(0, -1).join('\r\n'),
        'the untouched lines keep their CRLF terminators, byte for byte');
    assert.ok(!text.endsWith('\n'), 'the final-newline state is kept');
    for (const t of m2.src.terminators) {
        assert.ok(t === '\r\n' || t === '', `no line ending was invented: ${JSON.stringify(t)}`);
    }
    assert.equal(m2.src.terminators[m2.src.terminators.length - 1], '',
        'the last line still carries the empty terminator');
});

test('validateSave accepts the renamed file', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the rename passes the whole gate, the re-read comparison included
    const [op] = makeRenameControl(m, 'OldAxes', 'NewAxes');
    const report = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(report.problems, []);
    assert.equal(report.ok, true);
});


// ===========================================================================
// The cross-review fix round (ruling C1): the rename of a control on the two-creation line
// refuses. At base the rename of Lbl died in the false sentence "the file does not create a
// control called Lbl" while the model owned it, and the rename of Btn would rewrite the
// shared line. Both refuse now, the shared-line refusal's renamed tail.

const TWO_CREATION_RENAME_APP = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Grid',
    '        Btn',
    '        Lbl',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Grid = uigridlayout(app.UIFigure);',
    '            app.Btn = uibutton(app.Grid); app.Lbl = uilabel(app.Grid);',
    "            app.Btn.Text = 'Ok';",
    "            app.Lbl.Text = 'Hi';",
    '        end',
    '    end',
    'end',
    '',
];

test('a rename on the two-creation line refuses, both directions', () => {
    const m = parseComponents(readAppSource(new TextEncoder().encode(TWO_CREATION_RENAME_APP.join('\n'))));
    const [, lblReason] = makeRenameControl(m, 'Lbl', 'Lbl2');
    assert.equal(lblReason,
        'the control Lbl shares its line with another statement, so it must '
            + 'stand on its own line before it can be renamed');
    const [, btnReason] = makeRenameControl(m, 'Btn', 'Btn2');
    assert.equal(btnReason,
        'the control Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be renamed');
});

// Task 1 of version 2: the deleteControl op - the planner (makeDeleteControl), the shared span
// reader (opsSpans.controlSpans) and the applyOps case that takes a control - or a container
// with its descendants - out of the file byte-exactly elsewhere. Nothing touches a file: the
// fixture is a small app written here, in the array-of-lines style the other core tests use,
// and the post-delete text is asserted as the exact remaining lines. Design 7.2 and decision
// D2: solely-owned callback methods go with their controls, a method a survivor still binds
// keeps (G16, V3), a sole method the file references outside the set's bindings refuses the
// whole delete with a reason naming the line, and the blank line immediately before each
// removed block goes with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { makeDeleteControl } from '../../src/core/makeOp.mjs';
import { controlSpans } from '../../src/core/opsSpans.mjs';

// A small classdef, two panels: LeftPanel holds InnerPanel (its child) with DeepButton, and
// SoloButton; RightPanel holds SharedButton and KeepButton, both binding the SAME method, so
// the method is shared and survives SharedButton's delete with its survivor KeepButton (V3).
const APP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        LeftPanel',
    '        InnerPanel',
    '        RightPanel',
    '        SoloButton',
    '        DeepButton',
    '        SharedButton',
    '        KeepButton',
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
    '            % Create LeftPanel',
    '            app.LeftPanel = uipanel(app.UIFigure);',
    '            app.LeftPanel.Position = [10 10 300 440];',
    '',
    '            % Create InnerPanel',
    '            app.InnerPanel = uipanel(app.LeftPanel);',
    '            app.InnerPanel.Position = [10 10 280 200];',
    '',
    '            % Create DeepButton',
    '            app.DeepButton = uibutton(app.InnerPanel);',
    "            app.DeepButton.Text = 'Deep';",
    '            app.DeepButton.Position = [10 160 100 22];',
    '            app.DeepButton.ButtonPushedFcn = createCallbackFcn(app, @DeepButtonPushed, true);',
    '',
    '            % Create SoloButton',
    '            app.SoloButton = uibutton(app.LeftPanel);',
    "            app.SoloButton.Text = 'Solo';",
    '            app.SoloButton.Position = [10 220 100 22];',
    '            app.SoloButton.ButtonPushedFcn = createCallbackFcn(app, @SoloButtonPushed, true);',
    '',
    '            % Create RightPanel',
    '            app.RightPanel = uipanel(app.UIFigure);',
    '            app.RightPanel.Position = [320 10 300 440];',
    '',
    '            % Create SharedButton',
    '            app.SharedButton = uibutton(app.RightPanel);',
    "            app.SharedButton.Text = 'Shared';",
    '            app.SharedButton.Position = [10 360 100 22];',
    '            app.SharedButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '',
    '            % Create KeepButton',
    '            app.KeepButton = uibutton(app.RightPanel);',
    "            app.KeepButton.Text = 'Keep';",
    '            app.KeepButton.Position = [10 320 100 22];',
    '            app.KeepButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function SoloButtonPushed(app, event)',
    '        end',
    '',
    '        function DeepButtonPushed(app, event)',
    '        end',
    '',
    '        function SharedButtonPushed(app, event)',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after SoloButton's delete: its declaration (line 8), its whole block with the blank
// line before it, and its sole method with the blank before it - everything else untouched.
const APP_AFTER_SOLO = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        LeftPanel',
    '        InnerPanel',
    '        RightPanel',
    '        DeepButton',
    '        SharedButton',
    '        KeepButton',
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
    '            % Create LeftPanel',
    '            app.LeftPanel = uipanel(app.UIFigure);',
    '            app.LeftPanel.Position = [10 10 300 440];',
    '',
    '            % Create InnerPanel',
    '            app.InnerPanel = uipanel(app.LeftPanel);',
    '            app.InnerPanel.Position = [10 10 280 200];',
    '',
    '            % Create DeepButton',
    '            app.DeepButton = uibutton(app.InnerPanel);',
    "            app.DeepButton.Text = 'Deep';",
    '            app.DeepButton.Position = [10 160 100 22];',
    '            app.DeepButton.ButtonPushedFcn = createCallbackFcn(app, @DeepButtonPushed, true);',
    '',
    '            % Create RightPanel',
    '            app.RightPanel = uipanel(app.UIFigure);',
    '            app.RightPanel.Position = [320 10 300 440];',
    '',
    '            % Create SharedButton',
    '            app.SharedButton = uibutton(app.RightPanel);',
    "            app.SharedButton.Text = 'Shared';",
    '            app.SharedButton.Position = [10 360 100 22];',
    '            app.SharedButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '',
    '            % Create KeepButton',
    '            app.KeepButton = uibutton(app.RightPanel);',
    "            app.KeepButton.Text = 'Keep';",
    '            app.KeepButton.Position = [10 320 100 22];',
    '            app.KeepButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function DeepButtonPushed(app, event)',
    '        end',
    '',
    '        function SharedButtonPushed(app, event)',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after SharedButton's delete: its declaration (line 10) and its whole block with the
// blank line before it are gone; the shared method SharedButtonPushed STAYS - the survivor
// KeepButton still binds it (V3) - and everything else is byte-identical.
const APP_AFTER_SHARED = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        LeftPanel',
    '        InnerPanel',
    '        RightPanel',
    '        SoloButton',
    '        DeepButton',
    '        KeepButton',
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
    '            % Create LeftPanel',
    '            app.LeftPanel = uipanel(app.UIFigure);',
    '            app.LeftPanel.Position = [10 10 300 440];',
    '',
    '            % Create InnerPanel',
    '            app.InnerPanel = uipanel(app.LeftPanel);',
    '            app.InnerPanel.Position = [10 10 280 200];',
    '',
    '            % Create DeepButton',
    '            app.DeepButton = uibutton(app.InnerPanel);',
    "            app.DeepButton.Text = 'Deep';",
    '            app.DeepButton.Position = [10 160 100 22];',
    '            app.DeepButton.ButtonPushedFcn = createCallbackFcn(app, @DeepButtonPushed, true);',
    '',
    '            % Create SoloButton',
    '            app.SoloButton = uibutton(app.LeftPanel);',
    "            app.SoloButton.Text = 'Solo';",
    '            app.SoloButton.Position = [10 220 100 22];',
    '            app.SoloButton.ButtonPushedFcn = createCallbackFcn(app, @SoloButtonPushed, true);',
    '',
    '            % Create RightPanel',
    '            app.RightPanel = uipanel(app.UIFigure);',
    '            app.RightPanel.Position = [320 10 300 440];',
    '',
    '            % Create KeepButton',
    '            app.KeepButton = uibutton(app.RightPanel);',
    "            app.KeepButton.Text = 'Keep';",
    '            app.KeepButton.Position = [10 320 100 22];',
    '            app.KeepButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function SoloButtonPushed(app, event)',
    '        end',
    '',
    '        function DeepButtonPushed(app, event)',
    '        end',
    '',
    '        function SharedButtonPushed(app, event)',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after LeftPanel's delete: the container and its three descendants go, their four
// declarations, their two sole methods with the blanks before them; SharedButtonPushed stays -
// its binders (SharedButton, KeepButton) are survivors.
const APP_AFTER_LEFTPANEL = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        RightPanel',
    '        SharedButton',
    '        KeepButton',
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
    '            % Create RightPanel',
    '            app.RightPanel = uipanel(app.UIFigure);',
    '            app.RightPanel.Position = [320 10 300 440];',
    '',
    '            % Create SharedButton',
    '            app.SharedButton = uibutton(app.RightPanel);',
    "            app.SharedButton.Text = 'Shared';",
    '            app.SharedButton.Position = [10 360 100 22];',
    '            app.SharedButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '',
    '            % Create KeepButton',
    '            app.KeepButton = uibutton(app.RightPanel);',
    "            app.KeepButton.Text = 'Keep';",
    '            app.KeepButton.Position = [10 320 100 22];',
    '            app.KeepButton.ButtonPushedFcn = createCallbackFcn(app, @SharedButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function SharedButtonPushed(app, event)',
    '        end',
    '',
    '    end',
    'end',
    '',
];

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'sample app'));
}

test('delete of a sole-callback control removes its declaration, block and method byte-exactly', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the shared span reader, before anything is deleted: the pinned interface Task 4 builds on
    const spans = controlSpans(m, 'SoloButton');
    assert.deepEqual(spans.declarationLines, [8]);
    assert.deepEqual(spans.blockLines, [36, 37, 38, 39, 40],
        'the block is the comment above the creation line, the creation, the properties, the binding');
    assert.deepEqual(spans.bindingLines, [40]);
    assert.deepEqual(spans.methodNames, ['SoloButtonPushed']);

    const [op, reason] = makeDeleteControl(m, ['SoloButton']);
    assert.equal(reason, '');
    assert.equal(op.kind, 'deleteControl');
    assert.deepEqual(op.names, ['SoloButton'], 'a leaf delete names no descendants');

    // the op is plain JSON-able and survives a round-trip before it is applied
    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);
    assert.deepEqual(m2.lines, APP_AFTER_SOLO.slice(0, -1),
        'every line outside the touched spans is byte-identical');
    assert.equal(serializeModel(m2), APP_AFTER_SOLO.join('\n'));

    // the taken unit: the blank line before the removed block went with it, so no double blank
    // stands where the block was (the blank before DeepButton's comment, then DeepButton's
    // binding, then RightPanel's unit)
    const text = serializeModel(m2);
    assert.ok(!text.includes('\n\n\n'), 'the removed block takes its leading blank line');
    assert.ok(text.includes("            app.DeepButton.ButtonPushedFcn = createCallbackFcn(app, @DeepButtonPushed, true);\n\n            % Create RightPanel"),
        'exactly one blank line stands between the surviving blocks');
});

test('a shared callback survives the delete of one of its binders', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [op, reason] = makeDeleteControl(m, ['SharedButton']);
    assert.equal(reason, '', 'a shared method refuses nothing - it keeps with its survivor (D2)');
    assert.equal(op.kind, 'deleteControl');
    assert.deepEqual(op.names, ['SharedButton'], 'a leaf delete names no descendants');

    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);
    assert.deepEqual(m2.lines, APP_AFTER_SHARED.slice(0, -1),
        'the shared method and the survivor\'s binding remain, everything else byte-identical');
    assert.equal(serializeModel(m2), APP_AFTER_SHARED.join('\n'));

    // V3's sentence, spelled out: the shared method's block and the survivor's binding line
    // remain, the deleted control's lines are gone, and the re-read verifies the file
    const text = serializeModel(m2);
    assert.ok(text.includes('            app.KeepButton.ButtonPushedFcn = '
        + 'createCallbackFcn(app, @SharedButtonPushed, true);'),
        'the survivor\'s binding line remains');
    assert.ok(text.includes('        function SharedButtonPushed(app, event)'),
        'the shared method\'s block remains');
    assert.ok(!text.includes('app.SharedButton'), 'the deleted control\'s lines are gone');
    const reportSave = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(reportSave.problems, []);
    assert.equal(reportSave.ok, true);

    // a name the file does not create, and an empty set, refuse too
    const [op2, reason2] = makeDeleteControl(m, ['Ghost']);
    assert.equal(op2, null);
    assert.match(reason2, /does not create a control called Ghost/);
    const [op3, reason3] = makeDeleteControl(m, []);
    assert.equal(op3, null);
    assert.notEqual(reason3, '');
});

test('a sole callback referenced outside the set\'s bindings refuses the delete', () => {
    // the undecided split - the ONLY callback refusal the design knows (7.2, D2). SoloButton's
    // method is sole, but DeepButtonPushed's body calls it: the reference sits in text the
    // delete does not touch, so the split cannot be decided from the file.
    const splitLines = APP_LINES.slice();
    splitLines.splice(66, 0, '            SoloButtonPushed(app, event);');
    const m = modelOf(splitLines.join('\n'));

    const [op, reason] = makeDeleteControl(m, ['SoloButton']);
    assert.equal(op, null, 'nothing is planned when the split cannot be decided');
    assert.match(reason, /SoloButtonPushed/);
    assert.match(reason, /referenced at line 67/,
        'the reason names the line the delete does not touch');
});

test('a container delete names its descendants and removes the whole group byte-exactly', () => {
    const m = modelOf(APP_LINES.join('\n'));

    const [op, reason] = makeDeleteControl(m, ['LeftPanel']);
    assert.equal(reason, '');
    assert.deepEqual(op.names, ['LeftPanel', 'InnerPanel', 'DeepButton', 'SoloButton'],
        'the descendants join the set, parent before child');

    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);
    assert.deepEqual(m2.lines, APP_AFTER_LEFTPANEL.slice(0, -1),
        'the group goes and everything outside it is byte-identical');
    assert.equal(serializeModel(m2), APP_AFTER_LEFTPANEL.join('\n'));
});

test('the blank line before each removed block goes with it', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // DeepButton's block is preceded by the blank after InnerPanel's block and followed by the
    // blank before SoloButton's block: deleting it must leave exactly one blank standing
    const [op] = makeDeleteControl(m, ['DeepButton']);
    const [m2] = applyOps(m, op);
    const at = m2.lines.indexOf('            app.InnerPanel.Position = [10 10 280 200];');
    assert.deepEqual(m2.lines.slice(at, at + 3), [
        '            app.InnerPanel.Position = [10 10 280 200];',
        '',
        '            % Create SoloButton',
    ], 'the removed block takes the blank before it and leaves the blank after the next block alone');
});

test('a CRLF file with no final newline keeps its EOLs and final-newline state outside the touched spans', () => {
    // the trailing '' of APP_LINES stands for the final newline, so the CRLF fixture drops it
    const crlfText = APP_LINES.slice(0, -1).join('\r\n');
    assert.ok(!crlfText.endsWith('\n'), 'the fixture has no final newline');
    const m = modelOf(crlfText);
    assert.equal(m.src.finalNewline, false);
    assert.equal(m.src.dominantEol, '\r\n');

    const [op] = makeDeleteControl(m, ['SoloButton']);
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true]);

    const text = serializeModel(m2);
    assert.equal(text, APP_AFTER_SOLO.slice(0, -1).join('\r\n'),
        'the untouched lines keep their CRLF terminators, byte for byte');
    assert.ok(!text.endsWith('\n'), 'the final-newline state is kept');
    for (const t of m2.src.terminators) {
        assert.ok(t === '\r\n' || t === '', `no line ending was invented: ${JSON.stringify(t)}`);
    }
    assert.equal(m2.src.terminators[m2.src.terminators.length - 1], '',
        'the last line still carries the empty terminator');
});

test('validateSave accepts the post-delete file', () => {
    const m = modelOf(APP_LINES.join('\n'));

    // the sole-callback delete passes the whole gate, the re-read comparison included
    const [op] = makeDeleteControl(m, ['SoloButton']);
    const report = validateSave(m, [op], m.src.bytes);
    assert.deepEqual(report.problems, []);
    assert.equal(report.ok, true);

    // the container group delete does too
    const [opGroup] = makeDeleteControl(m, ['LeftPanel']);
    const reportGroup = validateSave(m, [opGroup], m.src.bytes);
    assert.deepEqual(reportGroup.problems, []);
    assert.equal(reportGroup.ok, true);
});

// ===========================================================================
// The factory-RHS slice: deleting a factory-created control removes the creation line and
// its prop lines - the same machinery as any control (the write-path probe, pinned).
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

function factoryModel() {
    return parseComponents(readAppSource(new TextEncoder().encode(FACTORY_LINES.join('\n')), 'factory app'));
}

test('deleting a factory-created control removes its creation line and its prop lines', () => {
    const m = factoryModel();
    assert.ok(m.controls.some((c) => c.name === 'FactoryLabel'), 'the control exists (red at base: no control)');
    const [op, reason] = makeDeleteControl(m, ['FactoryLabel']);
    assert.equal(reason, '');
    const [m2, report] = applyOps(m, JSON.parse(JSON.stringify(op)));
    assert.deepEqual(report.applied, [true]);
    assert.equal(report.skipped.length, 0);
    const text = m2.lines.join('\n');
    assert.ok(!text.includes('app.FactoryLabel'), 'the creation line and its prop lines go');
    assert.ok(text.includes('app.UIFigure = uifigure'), 'the rest of the file stands');
});


// ===========================================================================
// The cross-review fix round (ruling C1): the two-creation line and the mixed-props line.
// A structural delete whose target lines carry a NEIGHBOR's statement refuses - the
// shared-line refusal's family and verbs. Same-control statements that share a line are
// not neighbors: the delete works there exactly as before (pinned above by the calib
// shapes' own tests).

const TWO_CREATION_APP = [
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

test('a delete on the two-creation line refuses, both directions', () => {
    // At base the delete of Btn took the shared line out and destroyed Lbl's creation with
    // it, and the delete of Lbl died in the replay with the false sentence "the control Lbl
    // does not exist in the file as it stands now". Both refuse now, the shared-line
    // refusal's deleted tail.
    const m = parseComponents(readAppSource(new TextEncoder().encode(TWO_CREATION_APP.join('\n'))));

    const [btnOp, btnReason] = makeDeleteControl(m, ['Btn']);
    assert.equal(btnOp, null);
    assert.equal(btnReason,
        'the control Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');

    const [lblOp, lblReason] = makeDeleteControl(m, ['Lbl']);
    assert.equal(lblOp, null);
    assert.equal(lblReason,
        'the control Lbl shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');
});

test('the replay net skips a two-creation delete with the same words', () => {
    // The apply case is the safety net: a hand-built delete of Lbl (whose creation is the
    // shared line's second statement) skips - never the false "does not exist" sentence,
    // and never a line taken out.
    const m = parseComponents(readAppSource(new TextEncoder().encode(TWO_CREATION_APP.join('\n'))));
    const [m2, report] = applyOps(m, [{ kind: 'deleteControl', names: ['Lbl'] }]);
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped[0].reason,
        'the control Lbl shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');
    assert.equal(m2.lines.length, m.lines.length, 'no line moved');
});

const MIXED_PROPS_APP = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        A',
    '        B',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.A = uibutton(app.UIFigure);',
    '            app.A.Layout.Row = 1; app.B.Layout.Column = 2;',
    '            app.B = uilabel(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a delete whose block line carries a neighbor prop refuses', () => {
    // At base the delete of A took the mixed line out and destroyed B's Layout assignment
    // with it. The delete refuses now: the neighbor's bytes are not the delete's to take.
    const m = parseComponents(readAppSource(new TextEncoder().encode(MIXED_PROPS_APP.join('\n'))));
    const [op, reason] = makeDeleteControl(m, ['A']);
    assert.equal(op, null);
    assert.equal(reason,
        'the control A shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');
});

// ===========================================================================
// The cursor round-2 fix (ruling C1): the `...` continuation used to defeat the neighbor
// net - the reader's join makes a continued line one statement, so a continued two-creation
// line and a continued unowned if-head shared no line with anyone and the delete applied,
// leaving the orphan continuation behind (the file no longer parses). The scan now joins the
// continuations first (the way parseComponents joins them) and then splits the JOINED text
// with matlabLex's splitStatements, so the hidden statement names its line. A single
// continued creation stays ONE statement - its delete behaves exactly as at base (a green
// guard, the bytes pinned).

const CONT_TWO_CREATION_APP = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Btn',
    '        Lbl',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure); app.Lbl = uilabel(app.UIFigure, ...',
    "                'Text', 'Hi');",
    '        end',
    '    end',
    'end',
    '',
];

test('a delete on the continued two-creation line refuses', () => {
    // At base the delete of Btn planned and applied, took the shared line out and left the
    // orphan continuation behind - the file stopped parsing (SourceHasSyntaxError). The
    // joined split makes the second creation a statement of its own and the neighbor fires.
    const m = parseComponents(readAppSource(new TextEncoder().encode(CONT_TWO_CREATION_APP.join('\n'))));

    const [op, reason] = makeDeleteControl(m, ['Btn']);
    assert.equal(op, null);
    assert.equal(reason,
        'the control Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');

    const [m2, report] = applyOps(m, [{ kind: 'deleteControl', names: ['Btn'] }]);
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped[0].reason,
        'the control Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');
    assert.equal(m2.lines.length, m.lines.length, 'no line moved');
});

test('a delete whose block line hides an unowned if-head refuses', () => {
    // At base the if-head statement read as the control's own (the whole line one statement),
    // the delete took the line out and left the if's `x = 1;` and `end` dangling behind. The
    // joined split makes the if a statement of its own and the delete refuses.
    const app = [
        'classdef sample_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Btn',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Btn.Position = [10 20 30 40]; if true ...',
        '                x = 1;',
        '            end',
        '        end',
        '    end',
        'end',
        '',
    ];
    const m = parseComponents(readAppSource(new TextEncoder().encode(app.join('\n'))));
    const [op, reason] = makeDeleteControl(m, ['Btn']);
    assert.equal(op, null);
    assert.equal(reason,
        'the control Btn shares its line with another statement, so it must '
            + 'stand on its own line before it can be deleted');
});

test('a single continued creation still deletes, the whole statement', () => {
    // The green guard of ruling C1, carried into the orphan-delete slice: the join must
    // never turn every `...` line into a neighbour - a single continued creation is one
    // statement. Its delete removes the WHOLE statement span (both physical lines, the
    // span the reader's own statement model computes), never only the creation line with
    // the orphan continuation left behind - the file still parses after the delete.
    const app = [
        'classdef sample_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Btn',
        '        Lbl',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Btn = uibutton(app.UIFigure, ...',
        "                'Text', 'Ok');",
        '            app.Lbl = uilabel(app.UIFigure);',
        '        end',
        '    end',
        'end',
        '',
    ];
    const m = parseComponents(readAppSource(new TextEncoder().encode(app.join('\n'))));
    const [op, reason] = makeDeleteControl(m, ['Btn']);
    assert.notEqual(op, null, reason);
    const [m2, report] = applyOps(m, [op]);
    assert.deepEqual(report.applied, [true]);
    const remains = m2.lines.join('\n');
    assert.equal(remains, [
        'classdef sample_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Lbl',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Lbl = uilabel(app.UIFigure);',
        '        end',
        '    end',
        'end',
    ].join('\n'));
    assert.equal(remains.includes("'Text'"), false, 'no orphan continuation stays');
    // the saved bytes re-read clean
    parseComponents(readAppSource(new TextEncoder().encode(m2.lines.join('\n'))));
});

test('a single NON-continued creation deletes one line, as at base', () => {
    // The second green guard of the orphan-delete slice: a creation with no continuation
    // keeps the base span (one line) - the whole-statement extension touches only the
    // continued shape.
    const app = [
        'classdef sample_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Btn',
        '        Lbl',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Lbl = uilabel(app.UIFigure);',
        '        end',
        '    end',
        'end',
        '',
    ];
    const m = parseComponents(readAppSource(new TextEncoder().encode(app.join('\n'))));
    const [op, reason] = makeDeleteControl(m, ['Btn']);
    assert.notEqual(op, null, reason);
    const [m2, report] = applyOps(m, [op]);
    assert.deepEqual(report.applied, [true]);
    assert.equal(m2.lines.join('\n'), [
        'classdef sample_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Lbl',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Lbl = uilabel(app.UIFigure);',
        '        end',
        '    end',
        'end',
    ].join('\n'));
});

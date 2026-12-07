// The write-safety pins of the factory-DISPLAY slice (design ruling Q6): an internal
// factory control refuses every planner arm with the exact internal sentence; a
// derived-only property refuses with the exact derived sentence; a real later property
// keeps its normal line rewrite; the replay skips hand-crafted internal-target ops and
// reserved identities in code before any byte moves, while a string literal keeps the
// reserved-looking text as data; the existing local-factory sentences stay byte-identical.
// English comments, no machine paths.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp, makeDeleteControl, makeRenameControl, makeReparentControl, makeReorderControl } from '../../src/core/makeOp.mjs';
import { makeAddControl } from '../../src/core/place.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';

function modelOf(lines) {
    const src = readAppSource(new TextEncoder().encode(lines.join('\n')), 'inline app');
    return parseComponents(src);
}

// The 1-based line that carries SNIPPET, with a message that says so when it is missing.
function lineOf(lines, snippet) {
    const at = lines.findIndex((line) => line.includes(snippet));
    assert.ok(at >= 0, `the app carries the line ${snippet}`);
    return at + 1;
}

// A supported app: two assigned makeRow results ($row with a derived-only RowHeight, $row2
// with a real later ColumnSpacing override), and one ignored-return sectionCaption call
// whose three internal controls carry the reserved identities.
const APP_LINES = [
    'classdef factory_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            g = uigridlayout(app.UIFigure, [1 1]);',
    '            row = app.makeRow(app.UIFigure);',
    '            row2 = app.makeRow(app.UIFigure, 40);',
    '            row2.ColumnSpacing = 6;',
    "            app.sectionCaption(g, 'General');",
    '        end',
    '',
    '        function r = makeRow(parent, h)',
    '            if nargin < 2',
    '                h = 26;',
    '            end',
    '            r = uigridlayout(parent, [1 3]);',
    '            r.RowHeight = h;',
    '            r.ColumnSpacing = 8;',
    '            r.Padding = 0;',
    '        end',
    '',
    '        function sectionCaption(parent, txt)',
    '            box = uigridlayout(parent, [2 1]);',
    '            cap = uilabel(box);',
    '            cap.Text = txt;',
    "            cap.FontWeight = 'bold';",
    '            cap.Layout.Row = 1;',
    '            cap.Layout.Column = 1;',
    '            rule = uilabel(box);',
    '            rule.BackgroundColor = [0.8 0.8 0.8];',
    '            rule.Layout.Row = 2;',
    '            rule.Layout.Column = 1;',
    '        end',
    '    end',
    'end',
    '',
];

const MODEL = modelOf(APP_LINES);

// The call line the sectionCaption identities embed, per ruling Q2.
const CAPTION_LINE = lineOf(APP_LINES, "app.sectionCaption(g, 'General');");

// The first internal control of the projected caption subtree, and its exact sentence.
function internalControlOf(model) {
    const control = model.controls.find((entry) => entry.factory !== undefined
        && entry.factory.internal === true);
    assert.ok(control !== undefined, 'the model holds an internal factory control');
    return control;
}

function internalSentenceOf(model) {
    const control = internalControlOf(model);
    return `the control ${control.name} belongs to the factory call at line `
        + `${control.factory.callLine}, so it cannot be edited as a standalone control`;
}

// Lazy factory-dependent names/sentences (T3-F1): nothing at module scope asserts on a
// projected control, so the base RED run counts every test instead of aborting at load.
function capName() {
    return internalControlOf(MODEL).name;
}

function internalSentence() {
    return internalSentenceOf(MODEL);
}

test('the exact internal sentence refuses every planner arm on an internal factory control', () => {
    const internal = internalSentence();
    assert.match(capName(), /^\$factory@\d+\$sectionCaption\$/);
    // the property arms through makeOp: setProperty, setPosition and addCallback
    for (const [kind, arg, value] of [
        ['setProperty', 'Text', "'X'"],
        ['setPosition', [1, 2, 3, 4], undefined],
        ['addCallback', 'ButtonPushed', undefined],
    ]) {
        const [op, reason] = makeOp(MODEL, kind, capName(), arg, value);
        assert.deepEqual(op, [], `${kind} plans no op`);
        assert.equal(reason, internal, `${kind} says the exact internal sentence`);
    }
    // the structural arms
    assert.deepEqual(makeDeleteControl(MODEL, [capName()]), [null, internal]);
    assert.deepEqual(makeRenameControl(MODEL, capName(), 'Renamed'), [null, internal]);
    assert.deepEqual(makeReparentControl(MODEL, capName(), '$root'), [null, internal]);
    assert.deepEqual(makeReorderControl(MODEL, capName(), 'forward'), [null, internal]);
    // the add-child arm: a drop into the internal container refuses with the same sentence
    const [added, addReason] = makeAddControl(MODEL, {
        type: 'uibutton', parent: capName(), point: [20, 20],
    });
    assert.equal(added, null);
    assert.equal(addReason, internal);
    // the reparent-into-parent arm: a move INTO the internal container refuses with it
    assert.deepEqual(makeReparentControl(MODEL, '$row2', capName()), [null, internal]);
});

test('a derived-only property refuses with the exact derived sentence', () => {
    const derived = `the property RowHeight of $row is derived from factory method makeRow, `
        + 'so it has no direct call-site assignment to edit';
    const [op, reason] = makeOp(MODEL, 'setProperty', '$row', 'RowHeight', '30');
    assert.deepEqual(op, []);
    assert.equal(reason, derived);
});

test('a real later property still plans and applies its normal line rewrite', () => {
    const [op, reason] = makeOp(MODEL, 'setProperty', '$row2', 'ColumnSpacing', '12');
    assert.equal(reason, '');
    assert.equal(op.kind, 'setProperty');
    const at = lineOf(APP_LINES, 'row2.ColumnSpacing = 6;');
    assert.equal(op.line, at);
    assert.equal(op.expect, APP_LINES[at - 1]);
    const [replayed, report] = applyOps(MODEL, op);
    assert.equal(report.skipped.length, 0);
    assert.equal(replayed.lines[at - 1], '            row2.ColumnSpacing = 12;');
});

test('hand-crafted replay of internal-target ops skips with the exact sentence, byte-identical', () => {
    const at = lineOf(APP_LINES, "app.sectionCaption(g, 'General');");
    const expect = MODEL.lines[at - 1];
    const ops = [
        { kind: 'setProperty', control: capName(), prop: 'Text', line: at, expect, text: `${expect}` },
        { kind: 'setPosition', control: capName(), prop: 'Position', line: at, expect, text: `${expect}` },
        { kind: 'addCallback', control: capName(), prop: 'ButtonPushed', line: at, expect,
            text: `${expect}`, method: 'newMethod' },
        { kind: 'deleteControl', names: [capName()] },
        { kind: 'renameControl', from: capName(), to: 'Renamed' },
        { kind: 'reparentControl', name: capName(), parent: '$root' },
        { kind: 'reparentControl', name: '$row2', parent: capName() },
        { kind: 'reorderControl', name: capName(), direction: 'forward' },
        { kind: 'addControl', parent: capName(), position: [20, 20, 60, 20],
            components: [{ name: 'Btn1', type: 'uibutton', variant: '', props: [] }] },
    ];
    for (let i = 0; i < ops.length; i += 1) {
        const [replayed, report] = applyOps(MODEL, ops[i]);
        assert.deepEqual(replayed.lines, MODEL.lines, `op ${i} leaves the source byte-identical`);
        assert.equal(report.applied[0], false, `op ${i} applies nothing`);
        const hit = report.skipped.find((entry) => entry.opIndex === 1);
        assert.ok(hit !== undefined, `op ${i} skips`);
        assert.equal(hit.reason, internalSentence(), `op ${i} says the exact internal sentence`);
    }
});

test('a delete set holding a local ancestor with a projected descendant keeps the local sentence', () => {
    // T3-C2: the delete's closure of the local grid carries the projected caption
    // subtree, but the set-order rule answers the GIVEN name first - the standing
    // local-container sentence, byte-identically, planner and replay both
    const local = 'the control $g is a local container, so it cannot be deleted';
    assert.deepEqual(makeDeleteControl(MODEL, ['$g']), [null, local]);
    const [replayed, report] = applyOps(MODEL, { kind: 'deleteControl', names: ['$g'] });
    assert.deepEqual(replayed.lines, MODEL.lines, 'the replay leaves the source byte-identical');
    assert.equal(report.applied[0], false);
    const hit = report.skipped.find((entry) => entry.opIndex === 1);
    assert.ok(hit !== undefined, 'the replay skips');
    assert.equal(hit.reason, local, 'the replay says the same standing local sentence');
});

test('a reserved identity in code text refuses; inside a string it stays data', () => {
    const reserved = `$factory@${CAPTION_LINE}$sectionCaption$cap`;
    const at = lineOf(APP_LINES, 'row2.ColumnSpacing = 6;');
    const expect = MODEL.lines[at - 1];
    // in CODE the reserved identity is always a fabrication - the sentence names the line
    // the identity itself carries
    const codeOp = {
        kind: 'setProperty', control: '$row2', prop: 'ColumnSpacing', line: at, expect,
        text: `${reserved}.ColumnSpacing = 12;`,
    };
    const [codeReplay, codeReport] = applyOps(MODEL, codeOp);
    assert.deepEqual(codeReplay.lines, MODEL.lines);
    assert.equal(codeReport.applied[0], false);
    const codeHit = codeReport.skipped.find((entry) => entry.opIndex === 1);
    assert.equal(codeHit.reason, `the control ${reserved} belongs to the factory call at line `
        + `${CAPTION_LINE}, so it cannot be edited as a standalone control`);
    // inside a STRING the same text is data - the literal edit applies
    const dataOp = {
        kind: 'setProperty', control: '$row2', prop: 'ColumnSpacing', line: at, expect,
        text: `            row2.ColumnSpacing = '${reserved}';`,
    };
    const [dataReplay, dataReport] = applyOps(MODEL, dataOp);
    assert.equal(dataReport.applied[0], true);
    assert.equal(dataReplay.lines[at - 1], `            row2.ColumnSpacing = '${reserved}';`);
});

test('the existing local-factory delete and reparent sentences stay byte-identical', () => {
    // the local grid the caption call hangs on keeps the standing sentences - the factory
    // guards never reach past them
    assert.deepEqual(
        makeDeleteControl(MODEL, ['$g']),
        [null, 'the control $g is a local container, so it cannot be deleted']);
    assert.deepEqual(
        makeReparentControl(MODEL, '$g', '$root'),
        [null, 'the control $g is a local container, so it cannot be reparented']);
    assert.deepEqual(
        makeReparentControl(MODEL, '$row2', '$g'),
        [null, 'the control $row2 is a local container, so it cannot be reparented']);
    assert.deepEqual(
        makeReparentControl(MODEL, 'UIFigure', '$g'),
        [null, 'the parent $g is a local container, so a control cannot be moved into it']);
    const [added, addReason] = makeAddControl(MODEL, {
        type: 'uibutton', parent: '$g', point: [20, 20],
    });
    assert.equal(added, null);
    assert.equal(addReason, 'the parent $g is a local container, so a new control cannot be placed in it');
});

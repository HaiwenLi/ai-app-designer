// The gemini round-2 core corruption family (F1/F5/F6/F8), pinned test-first. Rulings
// C1-C4 of .superpowers/sdd/2026-12-04-gemini-round2-core/design.md: a code tail after the
// last top-level ';' is its OWN statement (F1), a continued property refuses the one-line
// edit for every prop and a continued creation's delete takes its whole run (F5), a '...'
// outside a quoted string is the line's comment start (F6), and a reorder refuses on a
// shared line at the planner and at the replay (F8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commentStart, codePartOf, splitStatements } from '../../src/core/matlabLex.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { makeOp, makeDeleteControl, makeReorderControl } from '../../src/core/makeOp.mjs';
import { reasonToChinese as inspectorZh } from '../../src/web/inspector.mjs';
import { reasonToChinese as statusbarZh } from '../../src/web/statusbar.mjs';
import { structuralRefusalZh } from '../../src/web/gestures.mjs';

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'sample app'));
}

// F1 - the semicolonless two-creation line, the unit and the end-to-end truth.
const TWO_CREATION = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        A',
    '        B',
    '    end',
    '',
    '    methods (Access = private)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.A = uibutton(app.UIFigure); app.B = uilabel(app.UIFigure)',
    '            app.A.Position = [10 10 100 22]; app.B.Position = [10 40 100 22];',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('splitStatements keeps a code tail as its own statement', () => {
    assert.deepEqual(splitStatements('A; B'), ['A;', ' B'], 'a code tail splits, C1');
    assert.deepEqual(splitStatements('A; B; % c'), ['A;', ' B; % c'],
        'the comment rides the tail statement, C1');
    assert.deepEqual(splitStatements('A; % c'), ['A; % c'],
        'a comment-only tail glues onto the last statement, C1');
    assert.deepEqual(splitStatements('A;'), ['A;'], 'a plain statement stays alone');
    assert.deepEqual(splitStatements('x = 1 ...'), ['x = 1 ...'],
        'a continued line stays the one statement');
    assert.deepEqual(splitStatements("a = 1; b = '...'; c = 2"),
        ['a = 1;', " b = '...';", ' c = 2'],
        'a ... inside a quoted string is not a cut and not a continuation');
});

test('a semicolonless two-creation line parses to two controls and each delete refuses', () => {
    const model = modelOf(TWO_CREATION);
    assert.deepEqual(model.controls.map((control) => control.name), ['UIFigure', 'A', 'B'],
        'both creations of the semicolonless line are controls, C1');
    const [opA, whyA] = makeDeleteControl(model, ['A']);
    assert.equal(opA, null, 'the delete of A refuses');
    assert.equal(whyA, 'the control A shares its line with another statement, so it must '
        + 'stand on its own line before it can be deleted');
    const [opB, whyB] = makeDeleteControl(model, ['B']);
    assert.equal(opB, null, 'the delete of B refuses');
    assert.equal(whyB, 'the control B shares its line with another statement, so it must '
        + 'stand on its own line before it can be deleted');
});

// F5 - continued properties: the generic refusal and the whole-run delete.
const CONTINUED_PROP = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        D',
    '    end',
    '',
    '    methods (Access = private)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.D = uidropdown(app.UIFigure);',
    "            app.D.Items = {'a', ...",
    "                'b'};",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('a continued non-Position property refuses the one-line edit, naming the prop', () => {
    const model = modelOf(CONTINUED_PROP);
    const [op, why] = makeOp(model, 'setProperty', 'D', 'Items', "{'c'}");
    assert.deepEqual(op, [], 'the edit refuses, C2');
    assert.equal(why, 'the Items of D is written across continuation lines, so it must '
        + 'stand on one line before it can be edited');
});

const CONTINUED_CREATION = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        E',
    '        F',
    '    end',
    '',
    '    methods (Access = private)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    "            app.E = uibutton(app.UIFigure, ...",
    "                'Text', 'hi');",
    '            app.E.Position = [10 20 100 22];',
    "            app.E.Text = 'there';",
    '            app.F = uilabel(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('the delete of a continued creation takes its whole run and the re-read is clean', () => {
    const model = modelOf(CONTINUED_CREATION);
    const [op, why] = makeDeleteControl(model, ['E']);
    assert.notEqual(op, null, `the delete plans: ${why}`);
    const [m2, report] = applyOps(model, [op]);
    assert.equal(report.applied[0], true, `the delete applies: ${JSON.stringify(report.skipped)}`);
    const reread = modelOf(m2.lines.join('\n'));
    assert.equal(reread.controls.some((control) => control.name === 'E'), false,
        'E is gone, C2');
    assert.equal(reread.unowned.some((entry) => /app\.E\./.test(entry.text)), false,
        'no orphaned property line of E is left behind, C2');
    assert.equal(reread.controls.some((control) => control.name === 'F'), true,
        'the neighbor below the run survives');
});

// F6 - '...' is a comment start, and the positionSpansContinuationLines bypass closes.
const CONTINUED_POSITION = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        B',
    '    end',
    '',
    '    methods (Access = private)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.B = uilabel(app.UIFigure);',
    '            app.B.Position = [10 10 ... ] note',
    '                100 22];',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test("commentStart treats a '...' outside a quoted string as the comment start", () => {
    assert.equal(commentStart('a = 1 ... x', 0), 6, 'the dots cut, C3');
    assert.equal(commentStart("s = 'a ... b'; % c", 0), 15,
        'a ... inside a quoted string does not cut, the % does');
    assert.equal(codePartOf('x = 1; % note ... tail'), 'x = 1; ',
        'a % before the dots still cuts first');
});

test('the dots-comment bypass refuses the position edit of a continued Position', () => {
    const model = modelOf(CONTINUED_POSITION);
    const [op, why] = makeOp(model, 'setPosition', 'B', [1, 2, 30, 22]);
    assert.deepEqual(op, [], 'the one-line position edit refuses, C3');
    assert.equal(why, 'the Position of B is written across continuation lines, so it must '
        + 'stand on one line before it can be edited');
});

// F8 - the reorder refuses on a shared line, at the planner and at the replay.
test('the reorder of a shared-line control refuses at the planner and at the replay', () => {
    const model = modelOf(TWO_CREATION);
    const sentence = (name) => `the control ${name} shares its line with another statement, `
        + 'so it must stand on its own line before it can be reordered';
    for (const name of ['A', 'B']) {
        const [op, why] = makeReorderControl(model, name, 'forward');
        assert.equal(op, null, `the planner refuses the reorder of ${name}`);
        assert.equal(why, sentence(name));
        const [, report] = applyOps(model, [{ kind: 'reorderControl', name, direction: 'forward' }]);
        assert.equal(report.applied[0], false, `the replay skips the reorder of ${name}`);
        assert.equal(report.skipped[0]?.reason, sentence(name));
    }
});

// The zh pairs: the generic continuation refusal on the two live edit surfaces, and the
// reorder shared-line refusal on the structural belt. The Position sentence's zh stays
// byte-identical.
test('the new refusal sentences map to Chinese on every surface that can speak them', () => {
    const generic = 'the Items of D is written across continuation lines, so it must '
        + 'stand on one line before it can be edited';
    assert.equal(inspectorZh(generic), '控件 D 的 Items 跨行书写，须写成一行后才能修改');
    assert.equal(statusbarZh(generic), '控件 D 的 Items 跨行书写，须写成一行后才能修改');
    assert.equal(structuralRefusalZh('the control A shares its line with another statement, '
        + 'so it must stand on its own line before it can be reordered'),
        '控件 A 与其他语句同行，须独占一行后才能重排');
    // the Position sentence's zh pair is untouched, byte for byte
    const position = 'the Position of One is written across continuation lines, so it must '
        + 'stand on one line before it can be edited';
    assert.equal(inspectorZh(position), '控件 One 的 Position 跨行书写，须写成一行后才能修改');
    assert.equal(statusbarZh(position), '控件 One 的 Position 跨行书写，须写成一行后才能修改');
});

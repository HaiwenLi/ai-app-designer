// Gemini Round 4: regression pins for the companion core patch. Every app is an in-memory
// source; no fixture bytes are written and no MATLAB expression is evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import {
    makeOp, makeDeleteControl, makeRenameControl, makeReparentControl,
} from '../../src/core/makeOp.mjs';
import { makeAddControl } from '../../src/core/place.mjs';
import { spansInLines } from '../../src/core/opsSpans.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { sizeList, sizeListLiteral } from '../../src/core/rectsOf.mjs';

function modelOf(lines) {
    return parseComponents(readAppSource(new TextEncoder().encode(lines.join('\n')), 'inline app'));
}

function controlOf(model, name) {
    const control = model.controls.find((entry) => entry.name === name);
    assert.ok(control !== undefined, `the model holds ${name}`);
    return control;
}

function factoryModel(callLine, methodLines) {
    return modelOf([
        'classdef FactoryRound4 < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Grid',
        '        OtherPanel',
        '        Btn',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 600 400];',
        '            app.Grid = uigridlayout(app.UIFigure, [2 2]);',
        '            app.OtherPanel = uipanel(app.UIFigure);',
        '            app.OtherPanel.Position = [300 40 200 200];',
        `            ${callLine}`,
        '        end',
        ...methodLines,
        '    end',
        'end',
        '',
    ]);
}

function buttonApp(afterCreation = []) {
    return modelOf([
        'classdef ButtonRound4 < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Btn',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 600 400];',
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Btn.Position = [20 20 80 22];',
        ...afterCreation,
        '        end',
        '    end',
        'end',
        '',
    ]);
}

for (const [name, methodLines] of [
    ['a second statement on the creation line', [
        '        function b = makeButton(p)',
        '            b = uibutton(p); badSideEffect();',
        '        end',
    ]],
    ['a trailing property expression', [
        '        function b = makeButton(p)',
        '            b = uibutton(p).Text;',
        '        end',
    ]],
    ['code sharing the factory closing line', [
        '        function b = makeButton(p)',
        '            b = uibutton(p);',
        '            b.Position = [1 1 80 22]; end',
    ]],
]) {
    test(`factory projection fails closed for ${name}`, () => {
        const m = factoryModel('app.Btn = app.makeButton(app.UIFigure);', methodLines);
        assert.equal(controlOf(m, 'Btn').type, 'unknown');
        assert.equal(controlOf(m, 'Btn').factory, undefined);
    });
}

test('a non-literal cosmetic factory input is omitted without rejecting the control', () => {
    const m = factoryModel('app.Btn = app.makeButton(app.UIFigure, computedText());', [
        '        function b = makeButton(p, txt)',
        "            b = uibutton(p, 'Text', txt);",
        '        end',
    ]);
    const btn = controlOf(m, 'Btn');
    assert.equal(btn.type, 'uibutton');
    assert.equal(btn.args.some((arg) => arg.paired && arg.name === 'Text'), false);
});

test('a factory cell size with an empty inner slot is not projected', () => {
    const m = factoryModel("app.Btn = app.makeGrid(app.UIFigure, {'a', , 'b'});", [
        '        function g = makeGrid(p, values)',
        '            g = uigridlayout(p, [numel(values) 1]);',
        '        end',
    ]);
    assert.equal(controlOf(m, 'Btn').type, 'unknown');
});

test('the last repeated derived Layout pair wins', () => {
    const m = factoryModel('app.Btn = app.makeButton(app.Grid);', [
        '        function b = makeButton(p)',
        "            b = uibutton(p, 'Layout.Row', 1, 'Layout.Column', 1, ...",
        "                'Layout.Row', 2, 'Layout.Column', 2);",
        '        end',
    ]);
    const btn = controlOf(m, 'Btn');
    assert.equal(btn.type, 'uibutton');
    assert.equal(btn.row, 2);
    assert.equal(btn.column, 2);
});

test('size readers reject trailing code after a cell', () => {
    assert.equal(sizeListLiteral("repmat({'fit'} + bad, 1, 3)"), null);
    const m = modelOf([
        'classdef SizeRound4 < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        "            g.RowHeight = {'fit'} + bad;",
        '        end',
        '    end',
        'end',
        '',
    ]);
    assert.deepEqual(sizeList(m, controlOf(m, '$g'), 'RowHeight'), [null]);
});

test('an out-of-range child on the perpendicular axis does not measure or inflate fit', () => {
    const measured = [];
    const answer = solveGrid({
        rows: ['fit'], columns: ['fit'], width: 500, height: 500,
        padding: 0, rowSpacing: 0, columnSpacing: 0,
        children: [
            { name: 'Ghost', row: 2, column: 1 },
            { name: 'Real', row: 1, column: 1 },
        ],
    }, (name) => {
        measured.push(name);
        return name === 'Ghost' ? [500, 300] : [40, 20];
    });
    assert.deepEqual(measured, ['Real']);
    assert.deepEqual(answer.rows.map((row) => row.height), [20]);
    assert.deepEqual(answer.columns.map((column) => column.width), [40]);
});

test('delete preserves an arbitrary call and rename refuses its outside reference', () => {
    const m = buttonApp(['            configure(app.Btn);']);
    const [del, delReason] = makeDeleteControl(m, ['Btn']);
    assert.equal(delReason, '');
    const [deleted, report] = applyOps(m, del);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));
    assert.ok(deleted.lines.some((line) => line === '            configure(app.Btn);'));

    const [rename, reason] = makeRenameControl(m, 'Btn', 'Run');
    assert.equal(rename, null);
    assert.match(reason, /outside the regions the rename owns/);
});

test('an @end function handle is not a createComponents block closer', () => {
    const lines = [
        'classdef HandleRound4 < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Handler = @end;',
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Btn.Position = [20 20 80 22];',
        '        end',
        '    end',
        'end',
    ];
    const spans = spansInLines(lines, 'Btn');
    assert.equal(spans.createLineCount, 1);
    assert.equal(spans.createLine, 6);
    assert.equal(spans.blockEnd, 7);
});

test('a block-comment creation cannot cause a false reparent cycle', () => {
    const m = modelOf([
        'classdef ReparentRound4 < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        A',
        '        B',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            %{',
        '            app.B = uipanel(app.A);',
        '            %}',
        '            app.A = uipanel(app.UIFigure);',
        '            app.A.Position = [20 20 100 100];',
        '            app.B = uipanel(app.UIFigure);',
        '            app.B.Position = [200 20 100 100];',
        '        end',
        '    end',
        'end',
        '',
    ]);
    const [op, reason] = makeReparentControl(m, 'A', 'B');
    assert.equal(reason, '');
    const [, report] = applyOps(m, op);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));
});

test('the reparent replay net refuses an assigned factory control', () => {
    const m = buttonApp();
    controlOf(m, 'UIFigure').parent = '';
    const other = modelOf([
        'classdef ReplayRound4 < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        OtherPanel',
        '        Btn',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.OtherPanel = uipanel(app.UIFigure);',
        '            app.OtherPanel.Position = [200 20 100 100];',
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Btn.Position = [20 20 80 22];',
        '        end',
        '    end',
        'end',
        '',
    ]);
    const [op, reason] = makeReparentControl(other, 'Btn', 'OtherPanel');
    assert.equal(reason, '');
    controlOf(other, 'Btn').factory = { method: 'makeButton', callLine: op.line, internal: false };
    const [, report] = applyOps(other, op);
    assert.equal(report.applied[0], false);
    assert.match(report.skipped[0].reason, /created by a call the tool does not own/);
});

test('a creation-line property edit splices the last repeated pair', () => {
    const m = modelOf([
        'classdef PairRound4 < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Btn',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            app.Btn = uibutton(app.UIFigure, 'Text', 'first', 'Text', 'second');",
        '        end',
        '    end',
        'end',
        '',
    ]);
    const [op, reason] = makeOp(m, 'setProperty', 'Btn', 'Text', "'changed'");
    assert.equal(reason, '');
    const [changed, report] = applyOps(m, op);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));
    assert.ok(changed.lines.includes(
        "            app.Btn = uibutton(app.UIFigure, 'Text', 'first', 'Text', 'changed');"));
});

test('a block-comment creation is never the insertion anchor', () => {
    const m = modelOf([
        'classdef AnchorRound4 < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 600 400];',
        '            %{',
        '            app.Ghost = uibutton(app.UIFigure);',
        '            %}',
        '        end',
        '    end',
        'end',
        '',
    ]);
    const [op, reason] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: '', point: [100, 100],
    });
    assert.equal(reason, '');
    const [changed, report] = applyOps(m, op);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));
    const created = changed.lines.findIndex((line) => line.includes('app.Button = uibutton'));
    const comment = changed.lines.findIndex((line) => line.trim() === '%{');
    assert.ok(created >= 0 && comment >= 0);
    assert.ok(created < comment, 'the new block lands before the block comment, not inside it');
});

test('a forged model without a controls array refuses instead of throwing', () => {
    const [op, reason] = makeAddControl({ controls: null }, {
        type: 'uibutton', variant: 'push', parent: '$factory@7$makeButton$b', point: [100, 100],
    });
    assert.equal(op, null);
    assert.equal(reason,
        'the parent $factory@7$makeButton$b is a local container, so a new control cannot be placed in it');
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeAddControl, addControlNameTaken } from '../../src/core/place.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';

const enc = (text) => new TextEncoder().encode(text);
const parse = (lines) => {
    const src = readAppSource(enc(lines.join('\n') + '\n'), 'ConvApp.m');
    return { src, model: parseComponents(src) };
};

test('C1: compound expressions after callArguments closing paren are not owned', () => {
    const { model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        Btn matlab.ui.control.Button',
        '        Ax matlab.ui.control.UIAxes',
        '    end',
        '    methods (Access = private)',
        '        function cb(app, event)',
        '        end',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Ax = uiaxes(app.UIFigure);',
        '            app.Btn = uibutton(app.UIFigure) + 1;',
        "            title(app.Ax, 'Hi') + 1;",
        '            uibutton(app.UIFigure) + 1;',
        '            app.Ax.ButtonPushedFcn = createCallbackFcn(app, @cb, true) + 1;',
        '        end',
        '    end',
        'end',
    ]);
    assert.deepEqual(model.controls.map((c) => c.name), ['UIFigure', 'Ax']);
    assert.equal(model.axesLabels.length, 0);
    assert.equal(model.controls[1].callbacks.length, 0);
    assert.ok(model.unowned.length >= 4);
});

test('C2: methods/properties variable assignment inside createComponents does not open a class section', () => {
    const { model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        Btn matlab.ui.control.Button',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            methods = 1;',
        '            properties = 2;',
        '            app.Btn = uibutton(app.UIFigure);',
        '        end',
        '    end',
        'end',
    ]);
    assert.deepEqual(model.controls.map((c) => c.name), ['UIFigure', 'Btn']);
});

test('C3: closeRequestAnchor does not insert a new callback inside a %{ ... %} block comment', () => {
    const { src, model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        Btn matlab.ui.control.Button',
        '    end',
        '    methods (Access = private)',
        '        %{',
        '        Block comment above close request',
        '        %}',
        '        function UIFigureCloseRequest(app, event)',
        '            delete(app)',
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Btn = uibutton(app.UIFigure);',
        '        end',
        '    end',
        'end',
    ]);
    const [op, reason] = makeOp(model, 'addCallback', 'Btn', 'ButtonPushedFcn');
    assert.ok(op !== null, reason);
    const check = validateSave(model, [op], src.bytes);
    assert.equal(check.ok, true, JSON.stringify(check.problems));
});

test('C4: addControlLines normalizes op.parent === "$root" to figure name', () => {
    const { src, model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 480];',
        '        end',
        '    end',
        'end',
    ]);
    const [baseOp] = makeAddControl(model, { type: 'uibutton', parent: '', point: [20, 20] });
    const rootOp = { ...baseOp, parent: '$root' };
    const [out, report] = applyOps(model, [rootOp]);
    assert.equal(report.applied[0], true);
    assert.ok(out.lines.some((l) => l.includes('uibutton(app.UIFigure)')));
    assert.equal(out.lines.some((l) => l.includes('app.$root')), false);
    const check = validateSave(model, [rootOp], src.bytes);
    assert.equal(check.ok, true, JSON.stringify(check.problems));
});

test('C5: addControl anchors at top level rather than inside a nested if block when figure exists', () => {
    const { src, model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        Btn matlab.ui.control.Button',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 480];',
        '            if true',
        '                app.Btn = uibutton(app.UIFigure);',
        '                app.Btn.Position = [10 10 100 30];',
        '            end',
        '        end',
        '    end',
        'end',
    ]);
    const [op, reason] = makeAddControl(model, { type: 'uibutton', parent: '', point: [20, 20] });
    assert.ok(op !== null, reason);
    const check = validateSave(model, [op], src.bytes);
    assert.equal(check.ok, true, JSON.stringify(check.problems));
});

test('C6: descendantCycleInLines catches parent-child cycles through local containers', () => {
    const { model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        P1 matlab.ui.container.Panel',
        '        P2 matlab.ui.container.Panel',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 480];',
        '            app.P1 = uipanel(app.UIFigure);',
        '            app.P1.Position = [10 10 300 300];',
        '            g = uigridlayout(app.P1, [1 1]);',
        '            app.P2 = uipanel(g);',
        '            app.P2.Position = [10 10 100 100];',
        '        end',
        '    end',
        'end',
    ]);
    const [, report] = applyOps(model, [{ kind: 'reparentControl', name: 'P1', parent: 'P2' }]);
    assert.equal(report.applied[0], false);
});

test('C7: replay rejects MATLAB reserved keywords in addControlNameTaken and renameControl', () => {
    const { model } = parse([
        'classdef ConvApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        Btn matlab.ui.control.Button',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Btn = uibutton(app.UIFigure);',
        '        end',
        '    end',
        'end',
    ]);
    assert.equal(addControlNameTaken(model.lines, model.methods, 'if'), true);
    const [, report] = applyOps(model, [{ kind: 'renameControl', from: 'Btn', to: 'if' }]);
    assert.equal(report.applied[0], false);
});

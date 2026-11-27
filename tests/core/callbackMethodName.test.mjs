// v1's tests/callbackMethodName_test.m: App Designer style callback method names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TextEncoder } from 'node:util';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { callbackMethodName } from '../../src/core/callbackMethodName.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';

test('the name is the control plus the stripped property', () => {
    assert.deepEqual(callbackMethodName('SelectedTextArea', 'ValueChangedFcn'), [
        'SelectedTextAreaValueChanged', '',
    ]);
    assert.deepEqual(callbackMethodName('startButton', 'ButtonPushedFcn'), [
        'startButtonButtonPushed', '',
    ]);
    assert.deepEqual(callbackMethodName('NotesArea', 'ValueChangedFcn'), [
        'NotesAreaValueChanged', '',
    ]);
});

test('a name that is not a legal identifier is refused', () => {
    let [name, reason] = callbackMethodName('Selected TextArea', 'ValueChangedFcn');
    assert.equal(name, '');
    assert.notEqual(reason, '');
    assert.match(reason, /identifier/);

    [name, reason] = callbackMethodName('btn-1', 'ButtonPushedFcn');
    assert.equal(name, '');
    assert.notEqual(reason, '');
});

test('a keyword is refused', () => {
    let [name, reason] = callbackMethodName('whil', 'eFcn');
    assert.equal(name, '');
    assert.notEqual(reason, '');
    assert.match(reason, /keyword/);

    [name, reason] = callbackMethodName('', 'endFcn');
    assert.equal(name, '');
    assert.notEqual(reason, '');
});

test('a name that already exists is refused with a suggestion', () => {
    const text = [
        'classdef ExistsApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.SelectedTextArea = uitextarea(app.UIFigure);',
        "            app.SelectedTextArea.Value = {'a'};",
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function SelectedTextAreaValueChanged(app, event)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(readAppSource(new TextEncoder().encode(text), 'ExistsApp.m'));

    const [op, reason] = makeOp(m, 'addCallback', 'SelectedTextArea', 'ValueChangedFcn');
    assert.ok(Array.isArray(op) && op.length === 0);
    assert.notEqual(reason, '');

    const suggestion = 'SelectedTextAreaValueChanged2';
    assert.ok(reason.includes(suggestion), 'the refusal suggests a name that does not exist yet');
    assert.equal(m.methods.some((method) => method.name === suggestion), false,
        'the suggested name is free in the class');
    assert.equal(m.controls.some((control) => control.name === suggestion), false,
        'the suggested name is free among the properties too');
});
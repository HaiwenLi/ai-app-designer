// The blank app template (Task 38, the shelved design's 7.7): the text the tool writes for a
// New file, the bytes the page builds from it, and the identifier rule the page refuses on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import {
    blankAppTemplate, blankAppBytes, classNameIsLegal,
} from '../../src/core/blankTemplate.mjs';

test('the template reads as one control, the figure', () => {
    const text = blankAppTemplate('Blank1');

    // readAppSource runs the tool's own syntax gate: a throw here fails the test.
    const src = readAppSource(new TextEncoder().encode(text), 'Blank1.m');
    assert.equal(src.className, 'Blank1', 'the classdef line and the constructor carry the name');
    assert.equal(src.hadBom, false, 'the text carries no byte-order mark');

    const model = parseComponents(src);
    assert.equal(model.controls.length, 1, 'the template creates exactly one control');
    assert.equal(model.controls[0].name, 'UIFigure');
    assert.equal(model.controls[0].type, 'uifigure');
    assert.equal(model.problems.length, 0, JSON.stringify(model.problems));
    assert.equal(model.unowned.length, 0, JSON.stringify(model.unowned));
    assert.deepEqual(
        model.methods.map((method) => method.name),
        // the constructor `function app = Blank1` is an output form without an argument
        // list: the reader names it, as it names every declaration form
        ['startupFcn', 'UIFigureCloseRequest', 'Blank1', 'delete'],
        'createComponents aside, the skeleton methods are there');
});

test('the bytes are UTF-8 without a byte-order mark, CRLF, with a final newline', () => {
    const bytes = blankAppBytes('Blank1');

    assert.equal(bytes.length > 3, true);
    assert.equal(bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191, false,
        'the bytes start with no byte-order mark');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    assert.ok(text.includes('classdef Blank1 < matlab.apps.AppBase'));
    assert.ok(/\r\n/.test(text), 'the file uses CRLF line endings');
    assert.equal(/(?<!\r)\n/.test(text), false, 'no line ends with a bare LF');
    assert.deepEqual([bytes[bytes.length - 2], bytes[bytes.length - 1]], [13, 10],
        'the file ends with a final newline');
});

test('a base name that is not a legal MATLAB identifier is refused', () => {
    // The same rule the page applies before it builds the bytes: a letter first, letters,
    // digits and underscores after - so a Chinese or spaced name never reaches the writer.
    assert.equal(classNameIsLegal('Blank1'), true);
    assert.equal(classNameIsLegal('App_2'), true);
    assert.equal(classNameIsLegal('a'), true);

    assert.equal(classNameIsLegal('新建应用'), false);
    assert.equal(classNameIsLegal('my app'), false);
    assert.equal(classNameIsLegal('1App'), false);
    assert.equal(classNameIsLegal('_App'), false);
    assert.equal(classNameIsLegal('btn-1'), false);
    assert.equal(classNameIsLegal('app.m'), false);
    assert.equal(classNameIsLegal(''), false);
    assert.equal(classNameIsLegal(null), false);
    assert.equal(classNameIsLegal(undefined), false);
});

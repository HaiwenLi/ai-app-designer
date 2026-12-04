// The deferred Gemini reader edges of slice M4a, each pinned at its own level: the failed
// number read rewinds (ruling C1), splitCode fabricates no closing quote (C2), class-section
// calls and dot/@ end tokens move no block depth (C3), same-line locals classify sequentially
// with a tentative map (C4), parameterless function declarations name their method (C5), the
// light scans ride the shared block-comment stepper and opener rule (C6), the mixed size list
// takes one closed cell and string-aware comments only (C7), and a string cell takes comma,
// semicolon or whitespace separators (C8). The controls named by the brief are marked
// CONTROLS: they pass at the base too and keep the ruled behavior from regressing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readNumberToken, splitCode } from '../../src/core/matlabLex.mjs';
import { syntaxCheck } from '../../src/core/syntaxCheck.mjs';
import { readAppSource, sourceBytes } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { literalInfo } from '../../src/core/literalInfo.mjs';
import { sizeListLiteral } from '../../src/core/rectsOf.mjs';
import { spansInLines } from '../../src/core/opsSpans.mjs';
import { findAddControlAnchors } from '../../src/core/place.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

function sourceOf(text) {
    return readAppSource(Buffer.from(text, 'utf8'), 'app.m');
}

function controlNames(model) {
    return model.controls.map((control) => control.name);
}

// --- edge 1: the failed number read rewinds (C1) -----------------------------
test('a lone dot, +. and -. rewind to the original offset', () => {
    assert.deepEqual(readNumberToken('.', 0), ['', 0]);
    assert.deepEqual(readNumberToken('+.', 0), ['', 0]);
    assert.deepEqual(readNumberToken('-.', 0), ['', 0]);
    assert.deepEqual(readNumberToken('x +.', 2), ['', 2]);
});

test('CONTROLS: valid numeric forms read as before', () => {
    assert.deepEqual(readNumberToken('1.', 0), ['1.', 2]);
    assert.deepEqual(readNumberToken('.5', 0), ['.5', 2]);
    assert.deepEqual(readNumberToken('Inf', 0), ['Inf', 3]);
    assert.deepEqual(readNumberToken('NaN', 0), ['NaN', 3]);
    assert.deepEqual(readNumberToken('1e3', 0), ['1e3', 3]);
    assert.deepEqual(readNumberToken('-2.5e-3', 0), ['-2.5e-3', 7]);
    assert.deepEqual(readNumberToken('12', 0), ['12', 2]);
});

// --- edge 2: splitCode fabricates no closing quote (C2) ----------------------
test('an unterminated single-quoted string keeps rawCode exact and fabricates no closer', () => {
    const split = splitCode("x = 'abc");
    assert.equal(split.unterminated, true);
    assert.equal(split.rawCode, "x = 'abc");
    assert.equal(split.code, "x = '   ");
});

test('an unterminated double-quoted string keeps rawCode exact and fabricates no closer', () => {
    const split = splitCode('y = "ab');
    assert.equal(split.unterminated, true);
    assert.equal(split.rawCode, 'y = "ab');
    assert.equal(split.code, 'y = "  ');
});

test('CONTROLS: closed strings mask code and keep rawCode as before', () => {
    const single = splitCode("x = 'ab'");
    assert.equal(single.unterminated, false);
    assert.equal(single.code, "x = '  '");
    assert.equal(single.rawCode, "x = 'ab'");
    const double = splitCode('x = "ab" % tail');
    assert.equal(double.unterminated, false);
    assert.equal(double.code, 'x = "  " ');
    assert.equal(double.rawCode, 'x = "ab" ');
    assert.equal(double.comment, '% tail');
});

test('the gate still reports an unterminated string under the no-closer contract', () => {
    const [ok, messages] = syntaxCheck("x = 'abc\n");
    assert.equal(ok, false);
    assert.equal(messages[0].message, 'the string opened at this line is never closed');
});

// --- edge 3: class-section calls and dot/@ end tokens (C3) -------------------
const sectionCallApp = [
    'classdef A < matlab.apps.AppBase',
    '    properties',
    '        Btn',
    '        Lbl',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            app.Fig = uifigure(app);',
    '            p = properties(app);',
    '            app.Btn = uibutton(app.Fig);',
    '            app.Lbl = uilabel(app.Fig);',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('properties(app) as a call inflates no block depth in the reader', () => {
    const model = parseComponents(sourceOf(sectionCallApp));
    assert.deepEqual(controlNames(model), ['Btn', 'Lbl']);
});

const dotEndApp = [
    'classdef A < matlab.apps.AppBase',
    '    properties',
    '        Btn',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            app.Btn = uibutton(app.Fig);',
    '            s.end = 1;',
    '            f = @end;',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('end after a dot or an @ closes no block in the gate or the reader', () => {
    const source = sourceOf(dotEndApp);          // readAppSource gates through syntaxCheck
    const model = parseComponents(source);
    assert.deepEqual(controlNames(model), ['Btn']);
});

test('CONTROLS: a real end still closes its block', () => {
    const [ok, messages] = syntaxCheck('x = 1;\nend\n');
    assert.equal(ok, false);
    assert.equal(messages[0].message, 'this end closes no open block');
    const [okTwo] = syntaxCheck('classdef A\n    properties\n        X\n    end\nend\n');
    assert.equal(okTwo, true);
});

test('CONTROLS: real class sections still open blocks for the gate', () => {
    const [ok, messages] = syntaxCheck(
        'classdef A\n    properties\n        X\nend\n');
    assert.equal(ok, false);
    // the properties block closes with the one end; the classdef stays open
    assert.match(messages[0].message, /classdef block opened at this line is never closed/);
});

// --- edge 4: sequential same-line locals with tentative rollback (C4) --------
const sequentialApp = [
    'classdef A < matlab.apps.AppBase',
    '    properties',
    '        Fig',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            g = uigridlayout(app.Fig); b = uibutton(g);',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('a same-line creation is a tracked parent for the next part of the line', () => {
    const model = parseComponents(sourceOf(sequentialApp));
    const grid = model.controls.find((control) => control.name === '$g');
    const button = model.controls.find((control) => control.name === '$b');
    assert.ok(grid, 'the grid is owned');
    assert.ok(button, 'the button after it on the line sees the grid');
    assert.equal(button.parent, '$g');
});

const demoteApp = [
    'classdef A < matlab.apps.AppBase',
    '    properties',
    '        Fig',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            g = uigridlayout(app.Fig); b = uibutton(g); x = mystery(b);',
    '            c = uilabel(b);',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('a demoted line keeps only the whole-line fallback, never the tentative locals', () => {
    const model = parseComponents(sourceOf(demoteApp));
    // the joined whole-line fallback owns the grid alone; the tentative button never leaks,
    // and the label below never resolves a parent the line did not commit
    assert.deepEqual(controlNames(model), ['$g']);
    assert.ok(model.unowned.some((entry) => entry.kind === 'unresolvedParent'),
        'the label whose parent never resolved is honest about it');
});

// --- edge 5 (#6): parameterless function declarations (C5) -------------------
const parameterlessApp = [
    'classdef A < matlab.apps.AppBase',
    '    properties',
    '        X',
    '        Y',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            app.X = app.helper();',
    '            app.Y = app.build();',
    '        end',
    '        function helper',
    '        end',
    '        function out = build',
    '            out = 1;',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('parameterless function declarations, with and without an output, name their method', () => {
    const model = parseComponents(sourceOf(parameterlessApp));
    assert.deepEqual(controlNames(model), ['X', 'Y']);
    assert.equal(model.controls[0].type, 'unknown');
    assert.equal(model.controls[1].type, 'unknown');
});

test('CONTROLS: argument-list forms keep their names', () => {
    const text = [
        'classdef A < matlab.apps.AppBase',
        '    properties',
        '        X',
        '    end',
        '    methods',
        '        function createComponents(app)',
        '            app.X = app.make();',
        '        end',
        '        function make(app)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const model = parseComponents(sourceOf(text));
    assert.deepEqual(controlNames(model), ['X']);
});

// --- edge 6 (#7): the light scans ride the shared stepper and opener rule (C6)
const spanAppLines = [
    'classdef A < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        Btn',
    '        Extra',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            spmd',
    '                app.Btn = uibutton(app.Fig);',
    '            end',
    '            app.Btn.Text = \'x\';',
    '%{',
    '            end',
    '            function fake',
    '            properties',
    '            if',
    '%}',
    '            app.Btn.Text = \'y\';',
    '        end',
    '    end',
    'end',
    '',
];

test('spmd nests and a nested block comment moves no span in opsSpans', () => {
    const spans = spansInLines(spanAppLines, 'Btn');
    assert.equal(spans.createLineCount, 1);
    assert.equal(spans.createLine, 9);
    assert.equal(spans.blockStart, 9);
    // the run ends at the spmd's own end: a statement that is not the control's ends it,
    // so the span is what the base reader kept whenever the scan is not truncated
    assert.equal(spans.blockEnd, 9);
});

test('the place scan ignores comment nesting and counts spmd', () => {
    const anchors = findAddControlAnchors(spanAppLines, []);
    assert.ok(anchors !== null, 'the anchor survives the comment block and the spmd');
    assert.equal(anchors.components, 9, 'the anchor sits at the creation line');
});

const commentPropertiesLines = [
    'classdef A < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        Btn',
    '%{',
    '        end',
    '        function fake',
    '%}',
    '        Extra',
    '    end',
    '    methods',
    '        function createComponents(app)',
    '            app.Btn = uibutton(app.Fig);',
    '        end',
    '    end',
    'end',
    '',
];

test('a nested block comment inside properties hides its fake end', () => {
    const anchors = findAddControlAnchors(commentPropertiesLines, []);
    assert.ok(anchors !== null);
    // the last declaration of the public block is the line after the comment block, so the
    // fake end inside the comment closed nothing
    assert.equal(anchors.properties, 8);
});

test('a nested block comment hides a fake createComponents before the real one', () => {
    // the fake method and creation inside the nested %{ %} comment must not be chosen as
    // the start: both light scans ride the shared stepper from the very first line
    const fakeLines = [
        'classdef A < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        Btn',
        '    end',
        '    methods',
        '%{',
        '%{',
        '        function createComponents(app)',
        '            app.Btn = uibutton(app.Fig);',
        '%}',
        '%}',
        '        function createComponents(app)',
        '            app.Btn = uibutton(app.Fig);',
        "            app.Btn.Text = 'x';",
        '        end',
        '    end',
        'end',
        '',
    ];
    const spans = spansInLines(fakeLines, 'Btn');
    assert.equal(spans.createLineCount, 1);
    assert.equal(spans.createLine, 13, 'the REAL creation line, never the commented one');
    assert.equal(spans.blockStart, 13);
    assert.equal(spans.blockEnd, 14, 'the run reaches the real Text line');
    const anchors = findAddControlAnchors(fakeLines, []);
    assert.ok(anchors !== null);
    assert.equal(anchors.components, 14, 'the anchor sits after the REAL creation block');
});

// --- edge 7 (#8): sizeListLiteral takes one cell and string-aware comments (C7)
test('a trailing operator or identifier rejects the mixed size list', () => {
    assert.equal(sizeListLiteral("{25,'1x'} + foo"), null);
    assert.equal(sizeListLiteral("{25,'1x'} foo"), null);
    assert.equal(sizeListLiteral("{25}{'1x'}"), null, 'exactly one outer cell, never two');
});

test('a valid cell keeps its sizes when a comment follows, even with braces inside', () => {
    assert.deepEqual(sizeListLiteral("{25,'1x'} % ends with }"), [25, '1x']);
    assert.deepEqual(sizeListLiteral("{25,'1x'}  "), [25, '1x']);
});

test('a percent inside a string is content, not a comment', () => {
    assert.deepEqual(sizeListLiteral("{25,'50%'} % tail }"), [25, '50%']);
});

test('CONTROLS: the plain mixed cell and the refusals stay as they were', () => {
    assert.deepEqual(sizeListLiteral("{25, '1x'}"), [25, '1x']);
    assert.equal(sizeListLiteral('25'), null);
    assert.equal(sizeListLiteral("{25,'1x'"), null);
});

// --- edge 8 (#9): string-cell separators (C8) --------------------------------
test('a string cell takes semicolon and whitespace separators', () => {
    const semi = literalInfo("{'a'; 'b'}");
    assert.equal(semi.isLiteral, true);
    assert.deepEqual(semi.value, ['a', 'b']);
    const space = literalInfo("{'a' 'b'}");
    assert.equal(space.isLiteral, true);
    assert.deepEqual(space.value, ['a', 'b']);
});

test('zero characters between different-quote strings is no separator, not a literal', () => {
    // C8 allows comma, semicolon or whitespace between elements - never zero characters:
    // {'a'"b"} has no separator at all, so the cell is not closed
    const info = literalInfo('{\'a\'"b"}');
    assert.equal(info.isLiteral, false);
    assert.equal(info.reason, 'the cell is not closed');
});

test('CONTROLS: comma separators and the honest refusals stay', () => {
    const comma = literalInfo("{'a','b'}");
    assert.equal(comma.isLiteral, true);
    assert.deepEqual(comma.value, ['a', 'b']);
    assert.equal(literalInfo("{'a', 5}").isLiteral, false);
    assert.equal(literalInfo("{'a").isLiteral, false);
    assert.equal(literalInfo("{'a' x}").isLiteral, false);
    assert.equal(literalInfo("{'a'; 'b'} x").isLiteral, false);
});

// --- the fixtures still round-trip byte for byte (C10) -----------------------
const fixtureNames = [
    'AApp.m', 'BApp.m', 'auto_grid_app.m', 'canvas_app.m', 'local_grid_app.m',
    'mini_app.m', 'mini_app_expected.m', 'tabs_app.m', 'tall_app.m',
];

for (const name of fixtureNames) {
    test(`the fixture ${name} parses and serializes byte-identical`, async () => {
        const bytes = await fixtureBytes(name);
        const src = readAppSource(bytes, name);
        parseComponents(src);
        const text = serializeModel({ src });
        assert.equal(text, src.text, 'the lines joined are the text of the file');
        assert.deepEqual([...sourceBytes(src)], [...bytes], 'the bytes are the bytes read');
    });
}

// Bug 1 regression: renameControl must rewrite only the control name, never the class token.
// declarationLine writes either "Name<pad>matlab.ui.control.X" (typed) or
// "Name<pad>% matlab.ui.control.X" (comment). A control whose name is the class's last
// identifier (Button, Label, Panel, TabGroup, UIAxes, ...) must not have its class token
// rewritten. On a declaration line only the first whole-word name at the start of the code
// part is replaced; the class token in the typed column and in the comment stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';

function appWith(declarationLine, creation, type) {
    return [
        'classdef sample_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        declarationLine,
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        `            app.${creation} = ${type}(app.UIFigure);`,
        '        end',
        '',
        '    end',
        'end',
    ].join('\n');
}

function rename(lines, from, to) {
    const source = readAppSource(new TextEncoder().encode(lines), 'sample_app.m');
    const model = parseComponents(source);
    const [renamed, report] = applyOps(model, { kind: 'renameControl', from, to });
    assert.equal(report.applied[0], true, `rename was skipped: ${JSON.stringify(report.skipped)}`);
    return renamed.lines;
}

test('typed declaration: renaming TabGroup keeps matlab.ui.container.TabGroup', () => {
    const lines = appWith(
        '        TabGroup   matlab.ui.container.TabGroup',
        'TabGroup', 'uitabgroup');
    const out = rename(lines, 'TabGroup', 'Pages');
    const decl = out.find((line) => /^\s*Pages\b/.test(line));
    assert.ok(decl !== undefined, `no renamed declaration in:\n${out.join('\n')}`);
    assert.ok(decl.includes('matlab.ui.container.TabGroup'),
        `class token was rewritten: ${decl}`);
    assert.ok(!decl.includes('matlab.ui.container.Pages'), `class token renamed: ${decl}`);
    // the creation line follows the new name; the class constructor is untouched
    assert.ok(out.includes('            app.Pages = uitabgroup(app.UIFigure);'),
        out.join('\n'));
    assert.ok(!out.some((line) => line.includes('uitabgroup2')), out.join('\n'));
});

test('comment declaration: class token in the comment stays', () => {
    const lines = appWith(
        '        Button   % matlab.ui.control.Button',
        'Button', 'uibutton');
    const out = rename(lines, 'Button', 'OKButton');
    const decl = out.find((line) => /^\s*OKButton\b/.test(line));
    assert.ok(decl !== undefined, `no renamed declaration in:\n${out.join('\n')}`);
    assert.ok(decl.includes('% matlab.ui.control.Button'), `comment class token rewritten: ${decl}`);
    assert.ok(!decl.includes('matlab.ui.control.OKButton'), `comment class token renamed: ${decl}`);
    assert.ok(out.includes('            app.OKButton = uibutton(app.UIFigure);'), out.join('\n'));
});

test('bare declaration with no class token renames just the name', () => {
    const lines = appWith('        Panel', 'Panel', 'uipanel');
    const out = rename(lines, 'Panel', 'Box');
    assert.ok(out.some((line) => /^\s*Box\s*$/.test(line)), out.join('\n'));
    assert.ok(!out.some((line) => /^\s*Panel\s*$/.test(line)), out.join('\n'));
    assert.ok(out.includes('            app.Box = uipanel(app.UIFigure);'), out.join('\n'));
});

test('a class token equal to the name is not renamed when name is not the class column', () => {
    // control named Button, class token matlab.ui.control.Button in a typed column
    const lines = appWith('        Button  matlab.ui.control.Button', 'Button', 'uibutton');
    const out = rename(lines, 'Button', 'PressMe');
    const decl = out.find((line) => /^\s*PressMe\b/.test(line));
    assert.ok(decl !== undefined, out.join('\n'));
    assert.ok(decl.includes('matlab.ui.control.Button'), `class token rewritten: ${decl}`);
});

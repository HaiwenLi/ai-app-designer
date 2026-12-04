// G2C2 / INVARIANTS 6 (ruling C4): the rename rewrite is code-scoped and string-aware. Both
// the block rewrite and the outside-reference probe see only code parts, outside quoted
// strings: a string literal keeps app.Old as data, a trailing comment keeps it as the comment
// does, and an app.Old inside a string outside the block is not a reference. The
// declaration-line first-word rule stands. On the base commit the whole physical line is
// scanned and rewritten, so the string/comment pins refuse; the pins were proven RED at
// b67bd7f.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { makeRenameControl } from '../../src/core/makeOp.mjs';
import { renameAppTokens } from '../../src/web/sessionValues.mjs';

// StringApp carries its own name as data: the block line assigns Text the string
// 'app.StringApp', and a trailing comment names it again. StringsApp (another control) has
// no further mention; GhostApp's only outside mention sits inside a string in a method body.
const APP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        StringApp',
    '        GhostApp',
    '        BareApp',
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
    '            % Create StringApp',
    '            app.StringApp = uilabel(app.UIFigure);',
    "            app.StringApp.Text = 'app.StringApp'; % app.StringApp",
    '            app.StringApp.Position = [20 20 300 40];',
    '',
    '            % Create GhostApp',
    '            app.GhostApp = uibutton(app.UIFigure);',
    "            app.GhostApp.Text = 'app.StringApp is data here';",
    '            app.GhostApp.Position = [20 80 300 22];',
    '',
    '            % Create BareApp',
    '            app.BareApp = uibutton(app.UIFigure);',
    '            app.BareApp.Position = [20 130 300 22];',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        function GhostAppPushed(app, event)',
    "            disp('app.StringApp was pushed');",
    '        end',
    '',
    '        function BareAppPushed(app, event)',
    "            app.BareApp.Text = 'Boo';",
    '        end',
    '',
    '    end',
    'end',
    '',
];

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'sample app'));
}

function renamedLines(controls, from, to) {
    const [op, reason] = makeRenameControl(modelOf(APP_LINES.join('\n')), from, to);
    assert.equal(reason, '', `the rename was refused: ${reason}`);
    const [m2, report] = applyOps(modelOf(APP_LINES.join('\n')), op);
    assert.deepEqual(report.applied, [true]);
    return m2.lines.slice();
}

test('the block rewrite touches the reference, not the string, not the comment', () => {
    const lines = renamedLines(APP_LINES, 'StringApp', 'RenamedApp');
    const at = lines.findIndex((line) => line.includes('RenamedApp.Text'));
    assert.ok(at > 0, 'the Text line kept its position');
    assert.equal(lines[at], "            app.RenamedApp.Text = 'app.StringApp'; % app.StringApp",
        'the string literal and the trailing comment keep app.StringApp as data');
});

test("a rename whose only outside mention sits inside a string succeeds", () => {
    // disp names app.StringApp - inside a string, outside the block: data, not a reference.
    const lines = renamedLines(APP_LINES, 'StringApp', 'RenamedApp');
    const disp = lines.find((line) => line.includes('disp('));
    assert.equal(disp, "            disp('app.StringApp was pushed');",
        'no line of the method body moved or was rewritten');
});

test('a real outside reference still refuses the whole rename', () => {
    const [op, reason] = makeRenameControl(modelOf(APP_LINES.join('\n')), 'BareApp', 'MovedApp');
    assert.equal(op, null);
    assert.ok(reason.includes('an app.BareApp reference sits at line 42, outside the regions'),
        reason);
});

test('renameAppTokens follows the same code-scoped, string-aware rule', () => {
    const text = "app.StringApp.Text = 'app.StringApp'; % app.StringApp";
    assert.equal(renameAppTokens(text, 'StringApp', 'RenamedApp'),
        "app.RenamedApp.Text = 'app.StringApp'; % app.StringApp");
    // a line with no outside-string mention is rewritten whole
    assert.equal(renameAppTokens('app.StringApp.Position = [20 20 300 40];', 'StringApp', 'RenamedApp'),
        'app.RenamedApp.Position = [20 20 300 40];');
});

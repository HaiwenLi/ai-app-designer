// G2C2 / F2 (ruling C1): the bool editor speaks the file's own vocabulary. The checkbox's
// checked state derives from the value ('on', true or 1 checked; 'off', false or 0 not), the
// write-back preserves the current literal's kind - a string literal writes 'on'/'off',
// everything else true/false, an unset property the tool's own (the table's) vocabulary - and
// the canvas's isVisible treats false and 0 as hidden the way it treats 'off'. On the base
// commit the derivation reads lit.value === true alone, so the helper's table and the
// Visible = false layout pins refuse; the pins were proven RED at b67bd7f.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boolCheckedOf, boolWriteOf } from '../../src/web/inspector.mjs';
import { layoutOf } from '../../src/web/sessionLayout.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';

test("boolCheckedOf reads the file's own on/off vocabulary", () => {
    assert.equal(boolCheckedOf("'on'"), true);
    assert.equal(boolCheckedOf("'off'"), false);
    assert.equal(boolCheckedOf('true'), true);
    assert.equal(boolCheckedOf('false'), false);
    assert.equal(boolCheckedOf('1'), true);
    assert.equal(boolCheckedOf('0'), false);
    // not a literal, or nothing there: the checkbox rests unchecked
    assert.equal(boolCheckedOf('state'), false);
    assert.equal(boolCheckedOf(''), false);
    assert.equal(boolCheckedOf(null), false);
});

test('boolWriteOf preserves the current literal kind, an unset takes the table vocabulary', () => {
    // a string literal keeps the string vocabulary - the pair splice writes 'Visible', 'on'
    assert.equal(boolWriteOf("'off'", true), "'on'");
    assert.equal(boolWriteOf("'on'", false), "'off'");
    // everything else writes the logicals
    assert.equal(boolWriteOf('true', false), 'false');
    assert.equal(boolWriteOf('false', true), 'true');
    assert.equal(boolWriteOf('0', true), 'true');
    assert.equal(boolWriteOf('1', false), 'false');
    // unset (or a non-literal): the tool's own vocabulary, the table's
    assert.equal(boolWriteOf(null, true), 'true');
    assert.equal(boolWriteOf(null, false), 'false');
    assert.equal(boolWriteOf('', true), 'true');
});

// A control created with Visible = false must hide on the canvas exactly like one created
// with Visible = 'off'; Visible = 'on' and an unset Visible stay visible.
const VIS_LINES = [
    'classdef vis_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        OffLabel',
    '        FalseLabel',
    '        ZeroLabel',
    '        OnLabel',
    '        PlainLabel',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.OffLabel = uilabel(app.UIFigure);',
    "            app.OffLabel.Visible = 'off';",
    '            app.OffLabel.Position = [20 300 80 22];',
    '            app.FalseLabel = uilabel(app.UIFigure);',
    '            app.FalseLabel.Visible = false;',
    '            app.FalseLabel.Position = [20 250 80 22];',
    '            app.ZeroLabel = uilabel(app.UIFigure);',
    '            app.ZeroLabel.Visible = 0;',
    '            app.ZeroLabel.Position = [20 200 80 22];',
    '            app.OnLabel = uilabel(app.UIFigure);',
    "            app.OnLabel.Visible = 'on';",
    '            app.OnLabel.Position = [20 150 80 22];',
    '            app.PlainLabel = uilabel(app.UIFigure);',
    '            app.PlainLabel.Position = [20 100 80 22];',
    '        end',
    '    end',
    'end',
    '',
];

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'vis app'));
}

test('the canvas hides false and 0 the way it hides off', () => {
    const layout = layoutOf(modelOf(VIS_LINES.join('\n')), new Map());
    const visibleOf = (name) => layout.controls.find((entry) => entry.name === name).visible;
    assert.equal(visibleOf('OffLabel'), false);
    assert.equal(visibleOf('FalseLabel'), false);
    assert.equal(visibleOf('ZeroLabel'), false);
    assert.equal(visibleOf('OnLabel'), true);
    assert.equal(visibleOf('PlainLabel'), true);
});

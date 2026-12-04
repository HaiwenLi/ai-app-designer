// The pure geometry of the rect table (Task 13): v1's controlRects_test.m ported to JS, then
// the drawable area of a titled panel measured from the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rectsOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

test('the root row is unchanged', () => {

    const out = controlRects(sampleTable());

    const root = out.filter((r) => r.name === '$root');
    assert.equal(root.length, 1);
    assert.equal(root[0].parent, '');
    assert.deepEqual([root[0].x, root[0].y], [0, 0], 'the root row is the origin');
    assert.deepEqual([root[0].w, root[0].h], [800, 600]);
    assert.equal(root[0].gridPlaced, false);

});

test('every child origin carries its parents offset', () => {

    const out = controlRects(sampleTable());

    // a child of the app root: the root row's origin is added
    assert.deepEqual(rectOf(out, 'Panel'), [20, 30, 200, 150]);
    // a child of Panel: Panel's origin is added
    assert.deepEqual(rectOf(out, 'Child'), [30, 45, 50, 40]);
    // a child of Child: the whole chain up to the root is added
    assert.deepEqual(rectOf(out, 'GrandChild'), [35, 50, 10, 10]);
    // a parent named '$root' is the root row like an empty parent name
    assert.deepEqual(rectOf(out, 'SecondPanel'), [40, 50, 100, 80]);

});

test('the sizes and the flag are carried through', () => {

    const out = controlRects(sampleTable());

    assert.equal(out[2].gridPlaced, true, 'the grid flag of Child is carried through');
    assert.equal(out[1].gridPlaced, false);
    assert.deepEqual(rectOf(out, 'GrandChild'), [35, 50, 10, 10],
        'the sizes are sizes: only the origins move');

    // the table keeps its fields, its shape and its order
    assert.deepEqual(out.map((r) => r.name),
        ['$root', 'Panel', 'Child', 'GrandChild', 'SecondPanel']);
    assert.deepEqual(out.map((r) => r.parent),
        ['', '', 'Panel', 'Child', '$root']);

});

test('a row may stand before its parent', () => {
    // The rows of the live table come in file order, where a parent always
    // precedes its children, but the computation walks by name and must not
    // depend on that order.

    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 640, 480, false));
    rel.push(row('Label', 'Tab', 3, 4, 60, 20, true));      // before its parent
    rel.push(row('Tab', 'Group', 10, 12, 300, 200, false)); // before its parent
    rel.push(row('Group', '$root', 5, 6, 320, 220, false));

    const out = controlRects(rel);

    assert.deepEqual(rectOf(out, 'Group'), [5, 6, 320, 220]);
    assert.deepEqual(rectOf(out, 'Tab'), [15, 18, 300, 200]);
    assert.deepEqual(rectOf(out, 'Label'), [18, 22, 60, 20]);
    assert.equal(out.find((r) => r.name === 'Label').gridPlaced, true);

});

test('a shifted root row shifts the children of the root', () => {
    // The root row's own origin is the offset of a child of the app root,
    // exactly like any other parent's origin. The live table always carries
    // the root at [0 0]; this test pins the mechanical rule.

    const rel = emptyTable();
    rel.push(row('$root', '', 7, 11, 640, 480, false));
    rel.push(row('Figure', '', 0, 0, 640, 480, false));
    rel.push(row('Grid', 'Figure', 0, 0, 640, 480, false));

    const out = controlRects(rel);

    assert.deepEqual(rectOf(out, 'Figure'), [7, 11, 640, 480]);
    assert.deepEqual(rectOf(out, 'Grid'), [7, 11, 640, 480]);

});

test('an unknown parent adds no offset', () => {
    // A broken table must not throw: a parent the table does not hold adds no
    // offset, and the row keeps the origin it came with.

    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 640, 480, false));
    rel.push(row('Orphan', 'Ghost', 5, 6, 60, 20, false));

    const out = controlRects(rel);

    assert.deepEqual(rectOf(out, 'Orphan'), [5, 6, 60, 20]);

});

test('a row past the first that lacks a field refuses, naming the row', () => {
    // The schema check reads EVERY row: a second row that lacks one of the seven
    // fields is a BadRectTable naming that row, not a silent pass that fails
    // somewhere later.

    const rel = sampleTable();
    delete rel[1].gridPlaced;      // the second row, Panel: its numbers are sound, the flag is gone

    assert.throws(() => controlRects(rel), (err) => {
        assert.equal(err.code, 'BadRectTable');
        assert.match(err.message, /row 2/i);
        assert.match(err.message, /gridPlaced/);
        return true;
    }, 'the refusal names the row and the missing field');

});

test('a titled panel reports its drawable area, and its child is placed from it', async () => {
    const relative = rectsOf(parseComponents(readAppSource(await fixtureBytes('canvas_app.m'), 'canvas_app.m')));
    const panelRelative = relative.find((r) => r.name === 'Panel');
    assert.deepEqual([panelRelative.x, panelRelative.y, panelRelative.w, panelRelative.h], [20, 20, 300, 200]);   // as the file has it: a child of the figure
    assert.deepEqual([panelRelative.drawX, panelRelative.drawY, panelRelative.drawW, panelRelative.drawH], [1, 1, 298, 179]);   // the border moves the origin by 1; the title band takes from the height
    const cRelative = relative.find((r) => r.name === 'C');
    assert.deepEqual([cRelative.x, cRelative.y, cRelative.w, cRelative.h], [10, 10, 80, 22]);                  // as the file has it
    const rows = controlRects(relative);
    const panel = rows.find((r) => r.name === 'Panel');
    assert.deepEqual([panel.x, panel.y, panel.w, panel.h], [20, 20, 300, 200]);
    assert.deepEqual([panel.drawX, panel.drawY, panel.drawW, panel.drawH], [21, 21, 298, 179]);   // 1 px border, and the title band takes 20 px more from the height, as v1 measured
    const c = rows.find((r) => r.name === 'C');
    assert.deepEqual([c.x, c.y, c.w, c.h], [31, 31, 80, 22]);
});

// ===========================================================================
function sampleTable() {
    // Rectangles relative to each control's own parent.

    const rel = emptyTable();
    rel.push(row('$root', '', 0, 0, 800, 600, false));
    rel.push(row('Panel', '', 20, 30, 200, 150, false));
    rel.push(row('Child', 'Panel', 10, 15, 50, 40, true));
    rel.push(row('GrandChild', 'Child', 5, 5, 10, 10, false));
    rel.push(row('SecondPanel', '$root', 40, 50, 100, 80, false));

    return rel;

}

// ===========================================================================
function emptyTable() {

    return [];

}

// ===========================================================================
function row(name, parent, x, y, w, h, gridPlaced) {

    return { name, parent, x, y, w, h, gridPlaced };

}

// ===========================================================================
function rectOf(rects, name) {
    // The [x y w h] of the row called NAME.

    const rowOut = rects.find((r) => r.name === name);
    return [rowOut.x, rowOut.y, rowOut.w, rowOut.h];

}

// ===========================================================================
// The factory-RHS slice: a factory-created unknown-type control exists in the model, the
// canvas draws nothing for it, and it breaks no layout (the measured gates, pinned).
const FACTORY_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        FactoryLabel',
    '        Button',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    "            app.FactoryLabel = app.makeLabel(app.UIFigure, 'text');",
    "            app.FactoryLabel.Tag = 'x';",
    '            app.Button = uibutton(app.UIFigure);',
    '            app.Button.Position = [30 40 100 22];',
    '        end',
    '',
    '        function l = makeLabel(parent, text)',
    '            l = uilabel(parent);',
    '            l.Text = text;',
    '        end',
    '    end',
    'end',
    '',
];

test('a factory-created unknown-type control draws nothing and breaks no layout', () => {
    const m = parseComponents(readAppSource(new TextEncoder().encode(FACTORY_LINES.join('\n')), 'factory app'));
    assert.ok(m.controls.some((c) => c.name === 'FactoryLabel'), 'the control exists (red at base: no control)');
    const frames = controlRects(rectsOf(m));
    assert.ok(!frames.some((r) => r.name === 'FactoryLabel'), 'the canvas draws nothing for the unknown type');
    // the layout is untouched: the positioned control answers its frame exactly as before
    const button = frames.find((r) => r.name === 'Button');
    assert.ok(button, 'the layout still answers the drawable controls');
    assert.deepEqual([button.x, button.y, button.w, button.h], [30, 40, 100, 22]);
});

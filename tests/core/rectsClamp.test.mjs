// The clamps on the rows rectsOf builds (the review fixes): a degenerate row - a Position of
// [0 0 0 0], a tiny titled or untitled panel, a one-pixel tab group, a one-pixel grid - must
// answer non-negative sizes, in the tab row's rectangle and in every drawable area the insets,
// the strips, the borders and the padding are subtracted from. Nothing of a file's text is
// evaluated: the models come from parseComponents over inline sources, the way
// localGridLayout's tests build theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';

// The model of one app whose createComponents runs LINES.
function modelOf(lines) {
    const text = [
        'classdef TinyApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        ...lines,
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    return parseComponents(readAppSource(new TextEncoder().encode(text)));
}

// The row called NAME of rectsOf's answer, with a message that says so when it is missing.
// A control a createComponents local carries is named $ plus the variable, the parser's
// synthetic names ('$g', '$t').
function rowOf(rows, name) {
    const row = rows.find((r) => r.name === name);
    assert.ok(row !== undefined, `rectsOf answers a row ${name}`);
    return row;
}

test('a degenerate position clamps a titled panel drawable area to zero', () => {
    const rows = rectsOf(modelOf([
        "            p = uipanel(app.UIFigure, 'Title', 'Tiny');",
        '            p.Position = [0 0 0 0];',
    ]));

    const p = rowOf(rows, '$p');
    assert.deepEqual([p.x, p.y, p.w, p.h], [0, 0, 0, 0], 'the row is the file as it has it');
    // the border and the title band subtract from a zero size: clamped to zero, never negative
    assert.equal(p.drawW, 0);
    assert.equal(p.drawH, 0);
});

test('a tiny untitled panel drawable area never goes negative', () => {
    const rows = rectsOf(modelOf([
        '            p = uipanel(app.UIFigure);',
        '            p.Position = [10 10 1 1];',
    ]));

    const p = rowOf(rows, '$p');
    // one border on every side of a 1 by 1 panel: zero, not -1
    assert.equal(p.drawW, 0);
    assert.equal(p.drawH, 0);
});

test('a tiny tab group and its tab clamp to zero', () => {
    const rows = rectsOf(modelOf([
        '            t = uitabgroup(app.UIFigure);',
        '            t.Position = [0 0 1 3];',
        "            tab = uitab(t, 'Title', 'A');",
    ]));

    const t = rowOf(rows, '$t');
    assert.equal(t.drawH, 0, 'the strip takes more than the group holds: zero, not negative');

    const tab = rowOf(rows, '$tab');
    assert.deepEqual([tab.w, tab.h], [0, 0],
        'the inset and the strip subtract from a 1 by 3 group: zero, not negative');
});

test('a tiny grid padding never eats past zero', () => {
    const rows = rectsOf(modelOf([
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.Position = [0 0 1 1];',
    ]));

    const g = rowOf(rows, '$g');
    assert.deepEqual([g.x, g.y, g.w, g.h], [0, 0, 1, 1], 'the row is the file as it has it');
    assert.deepEqual([g.drawX, g.drawY], [10, 10], 'the padding moves the drawable origin');
    // the padding on both sides of a 1 px width and height: zero, not -19
    assert.equal(g.drawW, 0);
    assert.equal(g.drawH, 0);
});

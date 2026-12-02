// The auto-placement fixture of slice A: it loads through the same reader the page uses,
// and it carries the lines the later tasks quote by their text. The fixture holds no
// machine path; the first test pins the reader round-trip and that guard, the second the
// exact substrings. `uigridlayout(app.UIFigure, [2 2])` is the grid call of BOTH the
// all-auto grid and the mixed grid, so it alone is pinned as present; each shape's own
// anchor line is pinned exactly once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// A drive letter, a UNC prefix, or a Unix home folder has no place in a committed fixture;
// the regex below names those shapes without writing an example of any of them.
const MACHINE_PATH = /[A-Za-z]:[\\/]|\\\\|\/Users\/|\/home\//;

// The substrings the plan quotes, verbatim; a later task asserts against these lines.
const QUOTED = [
    'uigridlayout(app.UIFigure, [2 2])',
    'autoA = uilabel(gAuto, \'Text\', \'A\')',
    'mixSpan.Layout.Column = [1 2]',
    'growC = uilabel(gGrow, \'Text\', \'G3\')',
    'tg = uitabgroup(gTabs)',
    'posChild.Position = [5 6 70 18]',
    'held.Layout.Row = someRow',
];

// The six shape anchors, one per shape: each appears exactly once.
const ONCE = QUOTED.slice(1);

test('the auto-placement fixture loads', async () => {
    const bytes = await fixtureBytes('auto_grid_app.m');
    const src = readAppSource(bytes, 'auto_grid_app.m');
    assert.equal(src.lines.length, src.terminators.length, 'one line per terminator');
    const joined = src.lines.map((line, index) => line + src.terminators[index]).join('');
    assert.equal(joined, src.text, 'the lines joined with their terminators are the text');
    const bad = src.lines.findIndex((line) => MACHINE_PATH.test(line));
    assert.equal(bad, -1, `no line names a machine path (first offender: line ${bad + 1})`);
});

test('the fixture carries the six shapes', async () => {
    const bytes = await fixtureBytes('auto_grid_app.m');
    const src = readAppSource(bytes, 'auto_grid_app.m');
    for (const needle of QUOTED) {
        const count = src.text.split(needle).length - 1;
        assert.ok(count >= 1, `present: ${needle}`);
    }
    for (const needle of ONCE) {
        const count = src.text.split(needle).length - 1;
        assert.equal(count, 1, `exactly once: ${needle}`);
    }
});

// The grid-idiom fixture of the local-containers slice: it loads through the same reader the
// page uses, and it carries, once each, the lines the later tasks quote by their text. The
// fixture holds local containers, so no line of it may name a machine path; the first test
// pins the reader round-trip and that guard, the second the exact substrings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// A drive letter, a UNC prefix, or a Unix home folder has no place in a committed fixture;
// the regex below names those shapes without writing an example of any of them.
const MACHINE_PATH = /[A-Za-z]:[\\/]|\\\\|\/Users\/|\/home\//;

// The substrings the plan quotes, verbatim; a later task asserts against these lines.
const QUOTED = [
    'gMain = uigridlayout(mainTab, [3 2])',
    'gMain.RowHeight = missingHeights',
    'gMain.RowHeight = {25, \'1x\'}',
    'uigridlayout(gMain, [1 2], \'Padding\', 0)',
    'gMain = uigridlayout(otherTab, [1 1])',
    'uibutton(gMain, \'Text\', \'Loose\')',
    'uilabel(missingParent, \'Text\', \'No\')',
    'uigridlayout(otherTab, [2 2])',
];

test('the grid-idiom fixture loads', async () => {
    const bytes = await fixtureBytes('local_grid_app.m');
    const src = readAppSource(bytes, 'local_grid_app.m');
    assert.equal(src.lines.length, src.terminators.length, 'one line per terminator');
    const joined = src.lines.map((line, index) => line + src.terminators[index]).join('');
    assert.equal(joined, src.text, 'the lines joined with their terminators are the text');
    const bad = src.lines.findIndex((line) => MACHINE_PATH.test(line));
    assert.equal(bad, -1, `no line names a machine path (first offender: line ${bad + 1})`);
});

test('the fixture carries the idiom the later tasks name', async () => {
    const bytes = await fixtureBytes('local_grid_app.m');
    const src = readAppSource(bytes, 'local_grid_app.m');
    for (const needle of QUOTED) {
        const count = src.text.split(needle).length - 1;
        assert.equal(count, 1, `exactly once: ${needle}`);
    }
});

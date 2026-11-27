// v1's tests/validateSave_test.m: the gate before a save - the bytes on disk, the re-parse, the
// unowned lines, the shape of the file, the syntax check. v1 wrote its little app into a temporary
// file; the reader takes bytes, so the text becomes bytes with the UTF-8 encoder and no file is
// touched. v1's deleteIfThere has no port for that reason, and its readFixtureModel is
// readFixtureModel here. The operations that must FAIL are built by hand, not by makeOp: makeOp
// refuses them, and validateSave may not trust that the pending operations came from makeOp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

test('accepts an unchanged file', async () => {
    const m = await readFixtureModel();

    const [op, reason] = makeOp(m, 'setProperty', 'StartButton', 'FontSize', '14');
    assert.equal(reason, '');

    const report = validateSave(m, op, m.src.bytes);
    assert.ok(report.ok);
    assert.equal(report.problems.length, 0);
});

test('empty pending list is ok', async () => {
    const m = await readFixtureModel();

    const report = validateSave(m, [], m.src.bytes);
    assert.ok(report.ok);
    assert.equal(report.problems.length, 0);
});

test('refuses when the file changed on disk', async () => {
    const m = await readFixtureModel();

    // one byte more than the file that was opened
    const changed = new Uint8Array(m.src.bytes.length + 1);
    changed.set(m.src.bytes);
    changed[changed.length - 1] = '%'.charCodeAt(0);

    const report = validateSave(m, [], changed);
    assert.equal(report.ok, false);
    assert.match(report.problems[0].message, /changed on disk/);
});

test('reports unowned lines that an operation would rewrite', async () => {
    const m = await readFixtureModel();

    // the icon line is unowned (its value is a variable); a hand-built
    // operation that rewrites it must be caught with its line number
    const u = m.unowned.find((entry) => entry.text.trim().startsWith('app.TagLabel.Icon'));
    assert.ok(u);
    const line = u.line;
    assert.equal(line, 82);

    const op = { kind: 'setProperty', control: 'TagLabel', prop: 'Icon',
        line, expect: m.lines[line - 1],
        text: "            app.TagLabel.Icon = 'other';", method: '' };

    const report = validateSave(m, op, m.src.bytes);
    assert.equal(report.ok, false);

    const k = report.problems.findIndex((p) => /unowned/.test(p.message));
    assert.notEqual(k, -1, 'a problem names the unowned statement');
    assert.equal(report.problems[k].line, line, 'the problem carries the line number');
});

test('rejects syntactically broken new text', async () => {
    const m = await readFixtureModel();
    const line = 66;
    const expect = '    app.StartButton.FontSize = 13;';

    // an unclosed bracket: measured on R2021b, checkcode reports SYNER for it
    const op = { kind: 'setProperty', control: 'StartButton', prop: 'FontSize',
        line, expect, text: '    app.StartButton.FontSize = [1 2;', method: '' };

    const report = validateSave(m, op, m.src.bytes);
    assert.equal(report.ok, false);

    const isSyntax = report.problems.map((p) => /syntax check/.test(p.message));
    assert.ok(isSyntax.some(Boolean), 'the syntax gate is wired into the save');
    let withLine = false;
    for (let k = 0; k < report.problems.length; k += 1) {
        if (isSyntax[k] && report.problems[k].line > 0) withLine = true;
    }
    assert.ok(withLine, 'the syntax problem carries a line number');
});

test('reports the reparse mismatch on a deliberately corrupted operation', async () => {
    // The corruption is legal MATLAB: the value turns into a call, so the
    // property re-parses as unowned and vanishes from the editable set.
    // checkcode has nothing to say about it, so the re-parse check is the one
    // that must fail - a re-parse check that can never fail is not a check.

    const m = await readFixtureModel();
    const line = 66;
    const expect = '    app.StartButton.FontSize = 13;';

    const op = { kind: 'setProperty', control: 'StartButton', prop: 'FontSize',
        line, expect, text: '    app.StartButton.FontSize = round(14);', method: '' };

    const report = validateSave(m, op, m.src.bytes);
    assert.equal(report.ok, false);

    const k = report.problems.findIndex((p) => /FontSize/.test(p.message));
    assert.notEqual(k, -1, 'a problem names the property that no longer parses');
    assert.equal(report.problems[k].line, line, 'the problem carries the line where the text differs');

    assert.equal(report.problems.some((p) => /syntax check/.test(p.message)), false,
        'the corruption is legal MATLAB, so the syntax gate stays green');
});

test('a deleted assignment points at the control', async () => {
    // measured review finding (SF2): when the assignment disappears, the line
    // scan finds nothing and the problem used to be pinned to line 0, which
    // sends the owner nowhere.
    const m = await readFixtureModel();
    const line = 66;
    const op = { kind: 'setProperty', control: 'StartButton', prop: 'FontSize',
        line, expect: m.lines[line - 1], text: '', method: '' };

    const report = validateSave(m, op, m.src.bytes);
    assert.equal(report.ok, false);
    const k = report.problems.findIndex((p) => /FontSize/.test(p.message));
    assert.notEqual(k, -1, 'a problem names the property that disappeared');
    assert.ok(report.problems[k].line > 0, 'the problem points at a real line, not at line 0');
});

test('reports a line ending or bom the file does not use', async () => {
    const m = await readFixtureModel();
    assert.ok(m.src.terminators.every((t) => t === '\n'), 'the fixture is an all-LF file');

    // an operation whose text carries a CRLF: the new text then uses an
    // ending the file never uses
    const line = 66;
    let op = { kind: 'setProperty', control: 'StartButton', prop: 'FontSize',
        line, expect: m.lines[line - 1],
        text: `    app.StartButton.FontSize = 14\r\n    app.StartButton.Text = 'Go';`, method: '' };

    let report = validateSave(m, op, m.src.bytes);
    assert.equal(report.ok, false);
    assert.ok(report.problems.some((p) => /line ending/.test(p.message)), 'the CRLF is named');

    // a new text that begins with a byte-order mark character would be
    // written with the mark twice
    op = { kind: 'setProperty', control: 'StartButton', prop: 'FontSize',
        line: 1, expect: m.lines[0], text: '\uFEFF' + m.lines[0], method: '' };

    report = validateSave(m, op, m.src.bytes);
    assert.equal(report.ok, false);
    assert.ok(report.problems.some((p) => /byte-order mark/.test(p.message)));
});

test('an unowned statement inside an unowned block is found', () => {
    // MEASURED 2026-11-25 on the real app: the unowned check used to walk a
    // forward cursor, so an unowned statement NESTED inside another unowned
    // statement (an `if ... end` block and the statement inside it) became
    // unfindable once the cursor had passed the outer block - seven problems on a
    // file with NO edit at all. The real app's createComponents has exactly that
    // shape at lines 1186-1203.
    const text = [
        'classdef NestApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure matlab.ui.Figure',
        '        L matlab.ui.control.Label',
        '    end',
        '    methods (Access = private)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            if isempty(app.L)',
        '                app.L = uilabel(app.UIFigure);',
        '            end',
        "            app.L.Text = 'x';",
        '        end',
        '    end',
        '',
        'end',
        '',
    ].join('\n');

    const m = parseComponents(sourceOf(text));
    assert.ok(m.unowned.length > 1, 'the block and the statement inside it are both unowned');
    const report = validateSave(m, [], m.src.bytes);
    assert.ok(report.ok, 'an unchanged file with nested unowned statements is valid');
    assert.equal(report.problems.length, 0);
});

test('an inserted callback does not disturb the unowned lines', async () => {
    const m = await readFixtureModel();
    assert.ok(Math.min(...m.unowned.map((statement) => statement.line)) > 70,
        'the fixture places its unowned lines below the insertion point');

    const [op, reason] = makeOp(m, 'addCallback', 'NotesArea', 'ValueChangedFcn', '');
    assert.equal(reason, '');

    const report = validateSave(m, op, m.src.bytes);
    assert.ok(report.ok);
    assert.equal(report.problems.length, 0);
});

// v1's readFixtureModel: the model of the fixture app. The bytes come from the committed fixture;
// a run that reads them is asynchronous.
async function readFixtureModel() {
    return parseComponents(readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m'));
}

// v1's temp file without the file: the reader takes bytes, so the text of the little app becomes
// bytes with the UTF-8 encoder readAppSource decodes with. No temporary folder is made or removed,
// and v1's deleteIfThere has no port.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

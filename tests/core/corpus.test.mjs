// The reader on the files that no small test wrote: the owner's two real apps and the two large
// generated ones. The numbers here are the design's facts (spec section 12), measured on MATLAB
// on 2026-11-24, except the line count and the lower bound of AApp.m, which are the plan's - the
// design gives no count for AApp - not a copy of the reader's own output; a number that differs
// is a bug of the port or a wrong fact, and it is reported, never adjusted to make the test pass.
//
// v1's endToEnd_test.m checked these files through MATLAB: it opened the app, built the window,
// dragged and saved. None of that can run here; the facts it checked on the owner's app are
// pinned here, without MATLAB, from the bytes alone. The owner's apps are reached only through
// tests/helpers/env.mjs, only through a copy in a temp folder, and the copy is removed after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource, sourceBytes } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { corpusCopy, fixtureBytes, sha256Hex, skipWithout } from '../helpers/env.mjs';

test('the OTF app is read as v1 read it', async (t) => {
    const copy = await corpusCopy('ot'); if (!copy) return skipWithout(t, 'ot');
    t.after(copy.cleanup);
    assert.equal(sha256Hex(copy.bytes), '54DAB0F4C628C94A3D18B09A12AA851070B7BB39A1D61D2ABFCD6228C4B4606E');
    const src = readAppSource(copy.bytes, copy.path);
    const model = parseComponents(src);
    assert.equal(src.className, 'OTFCalibrationApp');
    assert.equal(src.lines.length, 1234);
    assert.equal(src.hadBom, false); assert.equal(src.dominantEol, '\r\n'); assert.equal(src.finalNewline, false);
    assert.ok(src.terminators.slice(0, -1).every((term) => term === '\r\n'), 'every line ends CRLF, as the A1 of v1 counted the bytes');
    assert.equal(model.controls.length, 61);
    assert.equal(new Set(model.controls.map((c) => c.type)).size, 13);
    assert.equal(model.controls.reduce((n, c) => n + c.callbacks.length, 0), 29);
    assert.ok(model.unowned.some((u) => u.endLine === u.line + 1), 'the statement over two lines is kept whole');
    // one property is assigned three times: TagInfoEditFieldLabel.HorizontalAlignment, 'left' on each of its three lines
    const label = model.controls.find((c) => c.name === 'TagInfoEditFieldLabel');
    assert.ok(label, 'the control of the triple assignment is read');
    const triple = label.props.filter((p) => p.name === 'HorizontalAlignment');
    assert.equal(triple.length, 3, 'every one of the three assignments is kept');
    assert.ok(triple.every((p) => p.assignmentCount === 3 && p.valueText === "'left'"), 'each knows that there are three');
    assert.ok(model.problems.some((p) => p.kind === 'repeatedAssignment' && p.line === triple[0].line), 'the repeated assignment is reported');
});

test('the generated apps are read with every control in pixels', async () => {
    // the design counts the controls of BApp.m and gives no count for AApp.m: null stands for more than 100
    for (const [name, lines, controls] of [['BApp.m', 989, 151], ['AApp.m', 902, null]]) {
        const src = readAppSource(await fixtureBytes(name), name);
        const model = parseComponents(src);
        assert.equal(src.lines.length, lines, name);
        if (controls === null) assert.ok(model.controls.length > 100, name); else assert.equal(model.controls.length, controls, name);
        assert.equal(model.controls.filter((c) => c.gridPlaced).length, 0, name);
    }
});

test('the IDT app, built by its own helpers, is read and gives back its bytes', async (t) => {
    const copy = await corpusCopy('idt'); if (!copy) return skipWithout(t, 'idt');
    t.after(copy.cleanup);
    const src = readAppSource(copy.bytes, copy.path);
    parseComponents(src);
    assert.deepEqual([...sourceBytes(src)], [...copy.bytes]);
});

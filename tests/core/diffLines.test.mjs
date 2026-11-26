// v1's tests/diffLines_test.m: the line numbers that differ between two texts. The texts are built
// with the operations makeOp plans and applyOps replays - a property, a position and a property
// that is a list - so nothing is written to a file and nothing of a file's text is evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { diffLines } from '../../src/core/diffLines.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

test('three differing lines are returned', async () => {
    const src = await readFixtureSource();
    const m = parseComponents(src);

    const [op1] = makeOp(m, 'setProperty', 'StartButton', 'FontSize', '14');
    const [op2] = makeOp(m, 'setPosition', 'Axes', [10, 10, 300, 200]);
    const [op3] = makeOp(m, 'setProperty', 'ListBox', 'Items', "{'x','y'}");
    assert.equal(op1.line, 66);
    assert.equal(op2.line, 72);
    assert.equal(op3.line, 81);

    const [m2, report] = applyOps(m, [op1, op2, op3]);
    assert.deepEqual(report.applied, [true, true, true]);

    const changed = diffLines(src.text, serializeModel(m2));
    assert.deepEqual(changed, [66, 72, 81], 'exactly the three edited lines are reported');
});

test('identical texts return empty', async () => {
    const src = await readFixtureSource();
    assert.equal(diffLines(src.text, src.text).length, 0);
    assert.equal(diffLines('', '').length, 0);
});

test('a line added at the end is returned', async () => {
    const src = await readFixtureSource();
    const n = src.terminators.length;
    const newText = src.text + 'app.Extra = 0;';
    const changed = diffLines(src.text, newText);
    assert.deepEqual(changed, [n + 1], 'the added line is reported and nothing else');
});

test('a line removed at the end is returned', async () => {
    const src = await readFixtureSource();
    const lines = src.text.split(/\r\n|\n/);
    // drop the final empty piece the split leaves after the last terminator
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const newText = lines.slice(0, -1).join('\n');
    const changed = diffLines(src.text, newText);
    assert.deepEqual(changed, [lines.length], 'the removed line is reported at its old number');
});

test('a terminator only change is not a differing line', () => {
    // measured: the split treats CRLF and a lone LF the same way, and a final
    // newline is not a line, so these are equal line for line. The save path
    // refuses a terminator change through validateSave check 4 instead.
    const crlf = 'a\r\nb\r\n';
    const lf = 'a\nb\n';
    assert.equal(diffLines(crlf, lf).length, 0);
    const noFinal = 'a\nb';
    assert.equal(diffLines(lf, noFinal).length, 0);
});

// v1's readFixtureSource: the source of the fixture app. The bytes come from the committed
// fixture; a run that reads them is asynchronous.
async function readFixtureSource() {
    return readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m');
}

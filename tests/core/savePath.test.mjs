// The whole save path, bytes in and bytes out, without the server (Task 9): the file is read, the
// operations replayed, the save validated and the new bytes written. No file is touched and nothing
// of a file's text is evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource, sourceBytes } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { diffLines } from '../../src/core/diffLines.mjs';
import { fixtureBytes, forEachCorpusFile } from '../helpers/env.mjs';

async function saveBytes(bytes, ops) {            // the path the page will take, without the server
    const src = readAppSource(bytes, 'x.m');
    const opened = parseComponents(src);
    const model = applyOps(opened, ops)[0];
    const report = validateSave(opened, ops, bytes);
    assert.deepEqual(report.problems, [], report.problems.map((p) => p.message).join('; '));
    return sourceBytes(model.src);
}
const move = (model, name, xywh) => makeOp(model, 'setPosition', name, xywh, '')[0];

test('a file saved with no edit is the same file', async (t) => {
    await forEachCorpusFile(t, async ({ name, bytes }) => assert.deepEqual([...await saveBytes(bytes, [])], [...bytes], name));
});

test('a move, a resize and a property edit change one line each', async () => {
    for (const bytes of variants(await fixtureBytes('mini_app.m'))) {   // CRLF, LF, a mix, a mark, no final newline
        const model = parseComponents(readAppSource(bytes, 'mini_app.m'));
        for (const op of [move(model, 'Axes', [230, 430, 300, 200]), move(model, 'Axes', [220, 420, 310, 210]),
                          makeOp(model, 'setProperty', 'StartButton', 'FontSize', '14')[0]]) {
            const out = await saveBytes(bytes, op);
            const before = linesOf(bytes), after = linesOf(out);
            assert.equal(after.length, before.length);
            assert.deepEqual(after.map((l, i) => i).filter((i) => before[i] !== after[i]).length, 1);
            assert.deepEqual(diffLines(decode(bytes), decode(out)).length, 1);
        }
    }
});

// The same lines five ways: every line CRLF, every line LF, the two mixed, a byte-order mark
// before the first line, and no final newline. Each answer is bytes, the reader's input. The
// fixture ends every line and its last one is terminated, so the lines are the text split at its
// terminators with the empty piece after the last one dropped.
function variants(bytes) {
    const text = decode(bytes);
    const lines = text.split(/\r\n|\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const enc = (t) => new TextEncoder().encode(t);
    return [
        lines.map((line) => `${line}\r\n`).join(''),           // every line CRLF
        lines.map((line) => `${line}\n`).join(''),             // every line LF
        lines.map((line, i) => line + (i % 2 === 0 ? '\r\n' : '\n')).join(''),   // the two mixed
        '\uFEFF' + lines.map((line) => `${line}\n`).join(''),  // a mark before the first line
        lines.join('\n'),                                      // no final newline
    ].map(enc);
}

// The text of the bytes. The decoder drops a leading byte-order mark, as readAppSource does.
function decode(bytes) {
    return new TextDecoder('utf-8').decode(bytes);
}

// The text split on '\n', the '\r' left with its line, so that a terminator that changed shows.
function linesOf(bytes) {
    return decode(bytes).split('\n');
}

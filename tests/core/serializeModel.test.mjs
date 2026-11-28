// Writing the model back, byte for byte. The round trip is: readAppSource reads the bytes,
// serializeModel joins the lines, sourceBytes adds the byte-order mark - and the bytes are the
// bytes that were read. The fixture covers the ordinary case; the other case writes its own
// little file with exact bytes, mixed line endings and no final newline, held only in memory.
// v1 made the model with uid.parseComponents and wrote a file with uid.writeTextFile; the core
// has no parser yet and writes no file, so the model here is { src } and the written bytes are
// sourceBytes(src).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource, sourceBytes } from '../../src/core/readAppSource.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { fixtureBytes, forEachCorpusFile } from '../helpers/env.mjs';

test('round trip is byte exact', async () => {
    const bytes = await fixtureBytes('mini_app.m');
    const src = readAppSource(bytes, 'mini_app.m');

    const text = serializeModel({ src });
    assert.equal(text, src.text, 'the lines joined with their own terminators are the text of the file');

    assert.deepEqual([...sourceBytes(src)], [...bytes], 'the bytes written are the bytes that were read');
});

test('the byte order mark is written back', async () => {
    const bytes = await fixtureBytes('mini_app.m');
    const src = readAppSource(bytes, 'mini_app.m');
    const text = serializeModel({ src });

    const srcWithBom = { ...src, hadBom: true, bytes: Uint8Array.from([239, 187, 191, ...src.bytes]) };

    assert.deepEqual([...sourceBytes(srcWithBom)], [...srcWithBom.bytes],
        'a file that had a byte-order mark gets it back, and only there');
});

test('mixed endings survive', () => {
    const text = mixedAppText();
    const bytes = new TextEncoder().encode(text);
    const src = readAppSource(bytes, 'mixed_app.m');

    assert.equal(src.terminators[0], '\r\n', 'the first line ends with CRLF');
    assert.equal(src.terminators[2], '\n', 'the third line ends with LF');
    assert.equal(src.terminators[src.terminators.length - 1], '', 'the file has no final newline');
    assert.ok(src.terminators.includes('\r\n') && src.terminators.includes('\n'),
        'the file really mixes its endings');

    assert.equal(serializeModel({ src }), src.text, 'every line keeps its own ending');

    assert.deepEqual([...sourceBytes(src)], [...bytes]);
});

test('inserted line takes the terminator of the line it follows', () => {
    const bytes = new TextEncoder().encode(mixedAppText());
    const src = readAppSource(bytes, 'mixed_app.m');
    const m = parseComponents(src);

    const crlf = '\r\n';
    const lf = '\n';

    const [op, reason] = makeOp(m, 'addCallback', 'Label', 'ValueChangedFcn', '');
    assert.equal(reason, '');
    assert.equal(src.terminators[op.line - 1], crlf);

    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true);

    const bindingAt = m2.lines.indexOf(op.text);
    assert.equal(m2.src.terminators[bindingAt], crlf,
        'the inserted binding takes the terminator of the line it follows');
    assert.equal(m2.src.terminators[bindingAt + 1], lf,
        'the old createComponents end keeps its own LF');

    const commentAt = m2.lines.indexOf('        % Value changed function: Label');
    assert.notEqual(commentAt, -1);
    for (let k = 0; k < 4; k += 1) {
        assert.equal(m2.src.terminators[commentAt + k], crlf,
            `inserted method line ${k + 1} takes the CRLF of the line it follows`);
    }
    assert.equal(m2.src.terminators[commentAt + 4], lf,
        'the old methods-block end keeps its own LF');

    assert.equal(m2.lines.length, m.lines.length + 5);
    assert.equal(m2.src.terminators.filter((t) => t === crlf).length,
        src.terminators.filter((t) => t === crlf).length + 5);
    assert.equal(m2.src.terminators.filter((t) => t === lf).length,
        src.terminators.filter((t) => t === lf).length);
    assert.equal(m2.src.terminators[m2.src.terminators.length - 1], '',
        'the file still ends with no final newline');
});

test('an unedited file gives back its own bytes', async (t) => {
    await forEachCorpusFile(t, ({ name, bytes }) => {           // one subtest per file of the corpus; an app whose variable is not set is skipped, with the reason
        const src = readAppSource(bytes, name);
        assert.deepEqual([...sourceBytes(src)], [...bytes], name);
        assert.deepEqual([...new TextEncoder().encode(serializeModel({ src }))], [...bytes.subarray(src.hadBom ? 3 : 0)], name);   // the text carries no mark; sourceBytes writes it
    });
});

// A small app whose lines mix CRLF and LF, with no final newline. The terminators are written
// here as the escapes '\r\n' and '\n', the way readAppSource builds them. The close-request
// function is there because Decision N (Task 38) anchors a first callback method right before
// it: the class has no method that is a callback.
function mixedAppText() {
    return 'classdef MixedApp < matlab.apps.AppBase\r\n' +
        '    methods (Access = public)\r\n' +
        '        function createComponents(app)\n' +
        '            app.UIFigure = uifigure(\'Visible\', \'off\');\r\n' +
        '            app.Label = uicheckbox(app.UIFigure);\r\n' +
        '            app.Label.Text = \'hi\';\r\n' +
        '            app.Label.FontSize = 12;\r\n' +
        '        end\n' +
        '    end\r\n' +
        '    methods (Access = private)\n' +
        '        function LabelButtonPushedFcn(app, event)\r\n' +
        '        end\r\n' +
        '        % Close function\n' +
        '        function UIFigureCloseRequest(app, event)\r\n' +
        '            delete(app)\r\n' +
        '        end\n' +
        '    end\r\n' +
        'end';
}

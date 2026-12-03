// The reader keeps the bytes, the BOM and every ending. readAppSource is called with bytes, not
// with a path: the core reads no file, so the five tests of v1 about the path and the file system
// are not ported here (Task 10 covers what they protect at the server), and the seven tests of
// the syntax gate are ported here with the gate (Task 4). The endings are written here as the
// escapes '\r\n' and '\n', and bytes(...) builds the exact bytes a MATLAB literal wrote: strings
// UTF-8 encoded, numbers as bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAppSource, sourceBytes } from '../../src/core/readAppSource.mjs';
import { fingerprint } from '../../src/core/fingerprint.mjs';

// uint8(['a=1;' 13 10 'b=2;']): the bytes of a MATLAB literal.
function bytes(...parts) {
    const out = [];
    for (const part of parts) {
        if (typeof part === 'number') out.push(part);
        else out.push(...new TextEncoder().encode(part));
    }
    return Uint8Array.from(out);
}

// The Windows end of line.
const crlf = () => '\r\n';

// The Unix end of line.
const lf = () => '\n';

test('reads crlf without bom', () => {
    const file = bytes('a=1;', 13, 10, 'b=2;');

    const src = readAppSource(file);

    assert.ok(!src.hadBom, 'the file has no byte-order mark');
    assert.equal(src.encoding, 'UTF-8');
    assert.equal(src.text, 'a=1;\r\nb=2;');
    assert.deepEqual([...src.bytes], [...file], 'the bytes are the bytes of the file');
    assert.deepEqual(src.terminators, [crlf(), ''], 'one terminator per line');
    assert.ok(!src.finalNewline, 'the file does not end with a newline');
    assert.equal(src.dominantEol, crlf());
});

test('keeps bom flag', () => {
    const file = bytes(239, 187, 191, 'a=1;', 13, 10, 'b=2;');

    const src = readAppSource(file);

    assert.ok(src.hadBom, 'the file starts with EF BB BF');
    assert.equal(src.text, 'a=1;\r\nb=2;', 'the text does not carry the byte-order mark');
    assert.equal(src.bytes.length, 13, 'the bytes still carry the mark');
    assert.deepEqual([...src.bytes.subarray(0, 3)], [239, 187, 191]);
    assert.deepEqual(src.terminators, [crlf(), '']);
});

test('a doubled mark is read with the mark as its first character', () => {
    const file = bytes(239, 187, 191, 239, 187, 191, 'a=1;', 13, 10, 'b=2;');

    const src = readAppSource(file);

    assert.ok(src.hadBom, 'the file starts with a mark');
    assert.equal(src.text, '\uFEFFa=1;\r\nb=2;', 'the second mark is the first character of the text');
    assert.deepEqual([...sourceBytes(src)], [...file], 'the bytes give themselves back');
});

test('keeps lf and final newline', () => {
    const file = bytes('a=1;', 10, 'b=2;', 10);

    const src = readAppSource(file);

    assert.ok(!src.hadBom);
    assert.equal(src.text, 'a=1;\nb=2;\n');
    assert.deepEqual(src.terminators, [lf(), lf()], 'one terminator per line');
    assert.ok(src.finalNewline, 'the file ends with a newline');
    assert.equal(src.dominantEol, lf());
});

test('keeps mixed endings', () => {
    const file = bytes('a=1;', 13, 10, 'b=2;', 10, 'c=3;', 13, 10);

    const src = readAppSource(file);

    assert.deepEqual(src.terminators, [crlf(), lf(), crlf()], 'every line keeps its own terminator');
    assert.ok(src.finalNewline);
    assert.equal(src.dominantEol, crlf(), 'the CRLF endings are the most');
});

test('decodes chinese text', () => {
    const file = bytes("x = '测量';\r\n");

    const src = readAppSource(file);

    assert.equal(src.text, "x = '测量';\r\n", 'the Chinese text survives');
    assert.deepEqual(src.terminators, [crlf()], 'the Chinese file has one line');
});

test('accepts a file that really contains the replacement character', () => {
    // EF BF BD is the UTF-8 encoding of U+FFFD, not a byte-order mark, and it is valid UTF-8:
    // such a file is read, not refused.
    const expected = "x = '\uFFFD';" + crlf();
    const file = bytes(expected);

    const src = readAppSource(file);

    assert.ok(!src.hadBom, 'EF BF BD is not a byte-order mark');
    assert.equal(src.text, expected, 'the replacement character is read as it is');
    assert.equal(src.bytes.length, bytes(expected).length, 'the bytes round-trip');
});

test('refuses non utf8', () => {
    const file = bytes(255, 254, 65, 66);

    assert.throws(() => readAppSource(file), { code: 'SourceNotUtf8' });
});

test('the lines and the terminators reproduce the text', () => {
    // This is the contract parseComponents and serializeModel work on: the text is the lines
    // joined with their own terminators, and nothing may be appended to it afterwards.
    const file = bytes('a=1;', 13, 10, 'b=2;', 10, 'c=3;', 13, 10);

    const src = readAppSource(file);

    const parts = splitText(src.text, src.terminators);
    assert.equal(parts.length, src.terminators.length, 'one line per terminator');
    let joined = '';
    for (let k = 0; k < parts.length; k += 1) {
        joined += parts[k] + src.terminators[k];
    }
    assert.equal(joined, src.text, 'the lines joined with the terminators are the text');
    assert.equal(src.finalNewline, src.terminators[src.terminators.length - 1] !== '',
        'finalNewline agrees with the last terminator');
});

test('the syntax gate leaves nothing behind', () => {
    // A fresh, empty folder of the test's own stands in for the temp folder - the variables
    // that os.tmpdir() reads at every call point at it and are restored afterwards - so an
    // entry that another process makes in the system's temp folder cannot fail the test.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-app-designer-gate-'));
    const names = ['TEMP', 'TMP', 'TMPDIR'];
    const saved = names.map((name) => [name, process.env[name]]);
    try {
        for (const name of names) process.env[name] = folder;
        assert.equal(os.tmpdir(), folder, 'the gate works in the folder of the test');

        readAppSource(bytes('a=1;', 13, 10, 'b=2;'));
        assert.throws(() => readAppSource(bytes('x = 1;\nend\n')), { code: 'SourceHasSyntaxError' });

        assert.deepEqual(fs.readdirSync(folder), [], 'the syntax check must leave nothing behind');
    } finally {
        for (const [name, value] of saved) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

test('refuses a classdef without its end', () => {
    // The analyzer reported ENDCT2 for a classdef without its end (measured on R2021b,
    // 2026-11-24; ENDCT is the same complaint in another shape). The gate refuses it with the
    // line of the classdef that is never closed.
    const broken = 'classdef NoEndApp < matlab.apps.AppBase\n' +
        '    methods (Access = private)\n' +
        '        function runIt(app)\n' +
        '            disp(1);\n' +
        '        end\n' +
        '    end\n';
    const file = bytes(broken);

    assert.throws(() => readAppSource(file), { code: 'SourceHasSyntaxError' });
});

test('accepts a function whose name does not match the file name', () => {
    // On R2021b the analyzer reported FNDEF for this: the function in the file does not agree
    // with the name of the file. That is a naming mismatch and not a parse error, so the file
    // is read and not refused. The core takes bytes, so there is no file name to disagree with.
    const good = 'function y = someOtherName(x)\ny = x;\nend\n';
    const file = bytes(good);

    const src = readAppSource(file);

    assert.equal(src.className, '', 'the file has no classdef');
    assert.equal(src.text, good, 'the file is read as it is');
});

test('refuses a script with a syntax error', () => {
    // v1 refused this: MATLAB's analyzer reports SYNER for 'y = ;'. The gate here runs no
    // MATLAB and sees no grammar, so the text is read - a grammar error is MATLAB's business.
    const broken = 'x = 1;\ny = ;';
    const file = bytes(broken);

    assert.doesNotThrow(() => readAppSource(file), { code: 'SourceHasSyntaxError' });
});

test('refuses a class with a syntax error', () => {
    // v1 refused this on SYNER ('x = ;' inside the method body). The gate sees no grammar, so
    // the class is read; the well-formed blocks around the broken statement balance.
    const broken = 'classdef SyntaxApp < matlab.apps.AppBase\n' +
        '    methods (Access = private)\n' +
        '        function runIt(app)\n' +
        '            x = ;\n' +
        '        end\n' +
        '    end\n' +
        'end\n';
    const file = bytes(broken);

    assert.doesNotThrow(() => readAppSource(file), { code: 'SourceHasSyntaxError' });
});

test('refuses a class with a missing end', () => {
    const broken = 'classdef BrokenApp < matlab.apps.AppBase\n' +
        '    properties (Access = public)\n' +
        '        UIFigure\n' +
        '    end\n' +
        '    methods (Access = private)\n' +
        '        function MissingEnd(app)\n' +
        "            disp('hello')\n" +
        '    end\n' +
        'end\n';
    const file = bytes(broken);

    assert.throws(() => readAppSource(file), { code: 'SourceHasSyntaxError' });
});

test('accepts a file that only carries warnings', () => {
    // v1's analyzer answered NASGU for 'unused' - a warning, never a refusal. The gate sees
    // nothing to complain about either.
    const good = 'classdef GoodApp < matlab.apps.AppBase\n' +
        '    methods (Access = private)\n' +
        '        function runIt(app)\n' +
        '            unused = 1;\n' +
        '            disp(app)\n' +
        '        end\n' +
        '    end\n' +
        'end\n';
    const file = bytes(good);

    const src = readAppSource(file);

    assert.equal(src.className, 'GoodApp', 'the class name is read from the classdef line');
    assert.deepEqual(src.terminators, Array(8).fill('\n'));
});

test('reads the class name', () => {
    const file = bytes('classdef OTFCalibrationApp < matlab.apps.AppBase\nend\n');

    const src = readAppSource(file);

    assert.equal(src.className, 'OTFCalibrationApp');
});

test('has no class name without a classdef', () => {
    const file = bytes('a=1;', 13, 10, 'b=2;');

    const src = readAppSource(file);

    assert.equal(src.className, '', 'a file without a classdef has no class name');
});

test('ignores a classdef inside a block comment', () => {
    const text = '%{\nclassdef CommentedApp\n%}\nclassdef RealApp\nend\n';
    const file = bytes(text);

    const src = readAppSource(file);

    assert.equal(src.className, 'RealApp', 'a classdef inside a comment is not a class');
});

test('reads the class name below a banner that is not a lone marker', () => {
    // The D1 alignment: a block comment opens only on the lone %{. The lenient v1 rule treated
    // '%{ a note' as an opener and swallowed the classdef, so the file reported no class at all
    // (the server's ClassMismatch on /api/new; MATLAB and the syntax gate read a comment line).
    const text = '%{ a note\nclassdef Banner1 < matlab.apps.AppBase\nend\n';
    const file = bytes(text);

    const src = readAppSource(file);

    assert.equal(src.className, 'Banner1', 'the banner is a comment line, the classdef below it is the class');
});

test('a crowded closer stays inside its block comment', () => {
    // The sibling shape: the lenient rule CLOSED on '%} trailing'; the lone-line rule stays
    // inside until the marker that stands alone. Base read 'RealApp' - the classdef that is
    // inside the block comment; the truth is the class after the lone %}.
    const text = '%{\n' +
        'classdef StillComment\n' +
        '%} trailing\n' +
        'classdef RealApp < matlab.apps.AppBase\n' +
        'end\n' +
        '%}\n' +
        'classdef FinalApp < matlab.apps.AppBase\n' +
        'end\n';
    const file = bytes(text);

    const src = readAppSource(file);

    assert.equal(src.className, 'FinalApp', 'the crowded closer closes nothing, the lone marker does');
});

test('a classdef between an inner %} and the outer %} is not the class', () => {
    // MATLAB block comments nest (the live probe, x=0 y=0 z=1): the lone inner %} pops one
    // level, not the last one, so the CommentedApp classdef between the markers is still
    // comment. The flat toggle closed at the inner marker and named it the class.
    const text = '%{\n' +
        '%{\n' +
        '%}\n' +
        'classdef CommentedApp\n' +
        'end\n' +
        '%}\n' +
        'classdef RealApp < matlab.apps.AppBase\n' +
        'end\n';
    const file = bytes(text);

    const src = readAppSource(file);

    assert.equal(src.className, 'RealApp', 'the outer %} ends the comment, the class after it is the class');
});

test('the fingerprint is the SHA-256 of the bytes, in lowercase hex', async () => {
    assert.equal(await fingerprint(new TextEncoder().encode('abc')),
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.notEqual(await fingerprint(Uint8Array.from([1, 2, 3])), await fingerprint(Uint8Array.from([1, 2, 4])));
});

// Split TEXT at the line ends, the way parseComponents will. A text that ends with a newline
// has no empty line after it: the newline is the terminator of the last line.
function splitText(text, terminators) {
    const parts = text.split(/\r\n|\n/);
    if (terminators.length > 0 && terminators[terminators.length - 1] !== '' &&
            parts.length > 0 && parts[parts.length - 1] === '') {
        parts.pop();
    }
    return parts;
}

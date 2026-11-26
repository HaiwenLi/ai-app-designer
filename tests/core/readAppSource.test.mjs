// The reader keeps the bytes, the BOM and every ending. readAppSource is called with bytes, not
// with a path: the core reads no file, so the five tests of v1 about the path and the file system
// are not ported here (Task 10 covers what they protect at the server), and the seven tests of
// the syntax gate come with the gate (Task 4). The endings are written here as the escapes
// '\r\n' and '\n', and bytes(...) builds the exact bytes a MATLAB literal wrote: strings UTF-8
// encoded, numbers as bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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

// The pure reader of an app file's bytes: no node: import, no file system, no DOM - the same
// module runs in Node, in the server and in the page. The server hands it the bytes (Task 10);
// the syntax gate is syntaxCheck, called at the end.
import { serializeModel } from './serializeModel.mjs';
import { syntaxCheck } from './syntaxCheck.mjs';

/**
 * SRC = readAppSource(BYTES, PATH) decodes the bytes of an app file and answers a Source, a
 * plain object with these fields:
 *
 *   path         string. The path as it was given, '' when none was. The core reads no file:
 *                making the path absolute is the server's work (Task 10).
 *   className    string. The name on the classdef line, '' when the file has no classdef. A
 *                classdef inside a comment is not a class.
 *   bytes        Uint8Array. The raw bytes of the file, byte-order mark included.
 *   text         string. The decoded text, without the byte-order mark. The text already ends
 *                with the file's final terminator when the file has one, so nothing may be
 *                appended to it: join the lines with their own terminators and stop.
 *   hadBom       boolean. True when the file started with EF BB BF. (v1's hadBOM.)
 *   terminators  string[]. One terminator per line: '\r\n', '\n', or '' for the last line of a
 *                file that does not end with a newline. The text is exactly the lines joined
 *                with these terminators, so a file that mixes CRLF and LF keeps every line's
 *                own ending.
 *   finalNewline boolean. True when the file ends with a line terminator.
 *   dominantEol  string. The terminator the file uses most: '\r\n' or '\n'.
 *   encoding     string. Always 'UTF-8'.
 *   lines        string[]. The text split along terminators - the lines of the file, which a
 *                model's lines is too. (v1 kept the lines on the model; the Source carries
 *                them here.)
 *
 * Deviations from v1 (uid.readAppSource): the bytes come in as an argument instead of being
 * read from a path, so uid:SourceUnreadable is gone with the file system; the syntax gate v1
 * ran at the end runs here too, at the end: syntaxCheck reads the text, and a text it refuses
 * comes back as SourceHasSyntaxError, carrying the line of the first complaint. v1's
 * uid:SyntaxCheckFailed (the analyzer itself failing) has no counterpart - nothing external
 * can fail here. The struct became a plain object, and hadBOM became hadBom.
 *
 * The bytes are decoded strictly: the decoder refuses them with fatal: true when they are not
 * valid UTF-8, and it leaves a leading mark in the text (ignoreBOM) - this function strips the
 * mark it counted from the bytes itself, and a file may legitimately carry U+FEFF as its first
 * character, as a doubled mark is. The open accepts that; the save gate does not - validateSave's
 * check 4 refuses a new text that begins with the mark character, which the writer would then
 * write twice. The decoded text is then encoded back and compared with the
 * bytes it came from, the comparison v1 used to tell a file that really contains U+FFFD (EF BF
 * BD), which round-trips and is accepted, from bytes that are not UTF-8, which do not. It is a
 * guard here, and can no longer fire: the decoder throws on bytes that are not UTF-8, where
 * v1's decoder silently replaced them with U+FFFD.
 *
 * Errors:
 *   SourceNotUtf8          the bytes are not valid UTF-8; the file must be saved as UTF-8.
 *   SourceHasSyntaxError   the syntax gate refuses the text; the error carries line, the line
 *                          of the first complaint.
 *
 * Nothing from the file is evaluated: no eval, no Function, nothing ever runs text that came
 * from the file.
 *
 * See also serializeModel, sourceBytes, syntaxCheck.
 */
export function readAppSource(bytes, path = '') {
    const raw = bytes;

    // --- the byte order mark ---------------------------------------------------
    const hadBom = raw.length >= 3 && raw[0] === 239 && raw[1] === 187 && raw[2] === 191;
    const body = hadBom ? raw.subarray(3) : raw;

    // --- the text ---------------------------------------------------------------
    let text;
    let encoded;
    if (body.length === 0) {
        text = '';
        encoded = new Uint8Array(0);
    } else {
        try {
            text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
        } catch (err) {
            throw Object.assign(
                new Error(`"${path}" cannot be decoded as UTF-8: ${err.message}`),
                { code: 'SourceNotUtf8' });
        }
        encoded = new TextEncoder().encode(text);
    }
    if (!sameBytes(encoded, body)) {
        throw Object.assign(
            new Error(`"${path}" cannot be decoded as UTF-8: the bytes differ from the UTF-8 encoding of the decoded text at byte ${firstDifference(encoded, body)}. The file must be saved as UTF-8.`),
            { code: 'SourceNotUtf8' });
    }

    // --- the lines and their terminators -----------------------------------------
    const [lines, terminators] = splitLines(text);

    const src = {
        path,
        className: classNameOf(lines),
        bytes: raw,
        text,
        hadBom,
        terminators,
        finalNewline: terminators.length > 0 && terminators[terminators.length - 1] !== '',
        dominantEol: dominantEolOf(terminators),
        encoding: 'UTF-8',
        lines,
    };

    // --- the syntax gate -----------------------------------------------------------
    // A file the gate cannot read is refused here, at open time, so that the tool never draws
    // a canvas of a file it does not understand. v1 refused here a file that MATLAB's own
    // parser could not read; the gate is the tool's own syntaxCheck now.
    const [ok, messages] = syntaxCheck(src.text);
    if (!ok) {
        throw Object.assign(
            new Error(`"${path}" has a syntax error at line ${messages[0].line}: ${messages[0].message}`),
            { code: 'SourceHasSyntaxError', line: messages[0].line });
    }

    return src;
}

/**
 * BYTES = sourceBytes(SRC) answers the bytes of the file as they must be written: the lines of
 * SRC joined with the terminator of each line - what serializeModel answers - encoded as
 * UTF-8, with the byte-order mark EF BB BF written back in front when the file SRC describes
 * had one, so a file that had one keeps it and a file that had none does not gain one.
 *
 * This is v1's uid.writeTextFile without the file: the writing itself is the server's (Task 9).
 * The text becomes bytes only through the UTF-8 encoder, never through a system code page:
 * v1 measured that a text-mode write would destroy the Chinese comments of an app file.
 */
export function sourceBytes(src) {
    const payload = new TextEncoder().encode(serializeModel({ src }));
    if (!src.hadBom) return payload;
    const bytes = new Uint8Array(3 + payload.length);
    bytes.set([239, 187, 191], 0);
    bytes.set(payload, 3);
    return bytes;
}

// True when the two byte arrays hold the same bytes - MATLAB's isequal on columns.
function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let k = 0; k < a.length; k += 1) {
        if (a[k] !== b[k]) return false;
    }
    return true;
}

/**
 * The byte where ENCODED and BODY first differ.
 *
 * The offset is 1 based, as the byte offsets of a file are.
 */
function firstDifference(encoded, body) {
    const n = Math.min(encoded.length, body.length);
    let at = 0;
    for (let k = 0; k < n; k += 1) {
        if (encoded[k] !== body[k]) {
            at = k + 1;
            break;
        }
    }
    if (at === 0) {
        at = encoded.length !== body.length ? n + 1 : 1;
    }
    return at;
}

/**
 * Split TEXT into lines and the terminator that ended each one, answered as [lines,
 * terminators].
 *
 * The terminator of a line is the exact '\r\n' or '\n' that followed it. The last line of a
 * file that does not end with a newline gets ''. A lone '\r' is not a terminator: MATLAB on
 * this machine writes CRLF.
 *
 * The text is therefore exactly the lines joined with the terminators, which is what makes a
 * mixed-ending file survive a save. A text that ends with a newline has no empty line after
 * it: the newline is the terminator of the last line.
 */
function splitLines(text) {
    const lines = [];
    const terminators = [];
    let start = 0;
    const n = text.length;
    for (let k = 0; k < n; k += 1) {
        if (text[k] === '\n') {
            if (k > start && text[k - 1] === '\r') {
                lines.push(text.slice(start, k - 1));
                terminators.push('\r\n');
            } else {
                lines.push(text.slice(start, k));
                terminators.push('\n');
            }
            start = k + 1;
        }
    }
    if (start < n || lines.length === 0) {
        lines.push(text.slice(start));
        terminators.push('');
    }
    return [lines, terminators];
}

/**
 * The name on the classdef line, '' when the file has none.
 *
 * 'classdef <name> < superclass>' gives the name. A classdef with attributes, 'classdef
 * (Sealed) <name>', gives the name too.
 *
 * A line comment and a block comment are skipped: a classdef inside a comment is not a class,
 * and naming the temporary file of the syntax check after it would hand a wrong class name to
 * the rest of the tool.
 */
function classNameOf(lines) {
    let name = '';
    let inBlock = false;
    for (const candidate of lines) {
        const line = candidate.trim();
        if (inBlock) {
            if (line.startsWith('%}')) inBlock = false;
            continue;
        }
        if (line.startsWith('%{')) {
            inBlock = true;
            continue;
        }
        if (line === '' || line[0] === '%') continue;
        if (!line.startsWith('classdef')) continue;
        if (line.length > 8 && isvarnameChar(line[8])) continue;   // 'classdefSomething' is not the keyword
        let rest = line.slice(8).trim();
        // Step over the attribute groups: classdef (Sealed) Name
        while (rest !== '' && rest[0] === '(') {
            const close = rest.indexOf(')');
            if (close === -1) break;
            rest = rest.slice(close + 1).trim();
        }
        const token = /^[A-Za-z][A-Za-z0-9_]*/.exec(rest);
        if (token) name = token[0];
        return name;
    }
    return name;
}

/**
 * True when C may be part of a MATLAB identifier.
 */
function isvarnameChar(c) {
    return isLetterChar(c) || (c >= '0' && c <= '9') || c === '_';
}

/**
 * True when C is an ASCII letter.
 */
function isLetterChar(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

/**
 * The terminator the file uses most.
 *
 * '\r\n' when the CRLF endings are at least as many as the LF ones, which is also the answer
 * for a file that has no terminator at all: this is a Windows machine and CRLF is what MATLAB
 * writes.
 */
function dominantEolOf(terminators) {
    let nCrlf = 0;
    let nLf = 0;
    for (const terminator of terminators) {
        if (terminator === '\r\n') nCrlf += 1;
        else if (terminator === '\n') nLf += 1;
    }
    return nLf > nCrlf ? '\n' : '\r\n';
}

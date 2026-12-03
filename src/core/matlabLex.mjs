// The MATLAB lexical primitives the scanners share: one home for the space family, the line
// split, the comment-line test, the blank-line test and the semicolon strip. The readers
// (readAppSource, parseComponents, opsSpans, place, makeOp, applyOps, validateSave, rectsOf)
// import them from here instead of carrying their own copies.
//
// The same constraint family as matlabTokens.mjs: no node: import, no DOM, and nothing of a
// file's text is evaluated.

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
export function splitLines(text) {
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

// ===========================================================================
// True when C is a space or a tab.
export function isSpaceChar(c) {
    return c === ' ' || c === '\t';
}

// ===========================================================================
// The last character of TEXT that is not a space.
export function lastSignificant(text) {
    for (let k = text.length - 1; k >= 0; k -= 1) {
        if (!isSpaceChar(text[k])) return text[k];
    }
    return '';
}

// ===========================================================================
// True when the line is blank or carries spaces only.
export function isBlankLine(line) {
    return typeof line === 'string' && line.trim() === '';
}

// ===========================================================================
// True when the line's first text is the comment mark.
export function isCommentLine(line) {
    if (typeof line !== 'string') return false;
    const trimmed = line.trim();
    return trimmed !== '' && trimmed[0] === '%';
}

// ===========================================================================
// Take the semicolon off the end of a value.
export function withoutSemicolon(text) {
    text = text.trim();
    if (text !== '' && text.endsWith(';')) text = text.slice(0, -1).trim();
    return text;
}

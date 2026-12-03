// The pure reader of a value's text: no node: import, no DOM, and nothing of the text is ever
// evaluated - no eval, no Function. The parser below is a hand-written tokenizer. The
// conversion of a number answers Number(tok) when it is finite, the named constants Inf and
// NaN by name, and anything else falls to the hand parse.

/**
 * INFO = literalInfo(VALUETEXT) reads VALUETEXT, the text of a value taken from an app file,
 * and answers a plain object with three fields:
 *
 *   isLiteral  boolean. True when the text is a literal MATLAB value.
 *   value      the parsed value. A number for a number, a string for a quoted string, an
 *              array of strings for a cell of strings, an array of rows for a numeric matrix,
 *              a boolean for true or false. [] when the text is not a literal.
 *   reason     string. '' when the text is a literal, otherwise a short sentence that says
 *              why it is not one, for example 'the value is a variable' or 'the value is a
 *              function call'.
 *
 * The accepted forms are a number, a quoted string (with '' for a quote inside it), a cell of
 * strings, a numeric vector or matrix, and true or false. Inf and NaN are numbers, not
 * variables, so they are accepted too. Everything else is not a literal.
 *
 * Deviations from v1 (uid.literalInfo), the plan's conversions: a char row became a string, a
 * cell of char rows an array of strings, a numeric matrix an array of rows, a logical a
 * boolean, and the empty [] of a refusal [].
 *
 * Nothing is evaluated here, ever. This function never calls eval, str2num, evalin or feval
 * on text that came from a file: str2num runs the text it is given, so str2num('x;
 * system(''whoami'')') would run a command hidden inside a string and a file could run itself
 * when it is opened.
 *
 * See also parseComponents.
 */
export function literalInfo(valueText) {
    const info = { isLiteral: false, value: [], reason: 'the value is empty' };

    if (valueText === undefined || valueText === '') return info;
    if (typeof valueText !== 'string') {
        info.reason = 'the value is not text';
        return info;
    }

    const text = valueText.trim();
    if (text === '') return info;

    switch (text[0]) {
        case '\'': {
            const [ok, value, next] = readString(text, 0);
            if (!ok) {
                info.reason = 'the string is not closed';
                return info;
            }
            if (text.slice(next).trim() !== '') {
                info.reason = 'there is text after the string';
                return info;
            }
            info.isLiteral = true;
            info.value = value;
            info.reason = '';
            return info;
        }
        case '{': {
            const [ok, value, next, reason] = readCell(text);
            if (!ok) {
                info.reason = reason;
                return info;
            }
            if (text.slice(next).trim() !== '') {
                info.reason = 'there is text after the cell';
                return info;
            }
            info.isLiteral = true;
            info.value = value;
            info.reason = '';
            return info;
        }
        case '[': {
            const [ok, value, next, reason] = readMatrix(text);
            if (!ok) {
                info.reason = reason;
                return info;
            }
            if (text.slice(next).trim() !== '') {
                info.reason = 'there is text after the matrix';
                return info;
            }
            info.isLiteral = true;
            info.value = value;
            info.reason = '';
            return info;
        }
        default:
            if (isNumberText(text)) {
                info.isLiteral = true;
                info.value = numberValue(text);
                info.reason = '';
            } else if (text === 'true') {
                info.isLiteral = true;
                info.value = true;
                info.reason = '';
            } else if (text === 'false') {
                info.isLiteral = true;
                info.value = false;
                info.reason = '';
            } else {
                info.reason = notLiteralReason(text);
            }
            return info;
    }
}

/**
 * Read the quoted string that starts at START of TEXT, answered as [ok, value, next].
 *
 * The string ends at the first quote that is not doubled. The value that comes back has the
 * doubled quotes turned into single ones.
 */
function readString(text, start) {
    const n = text.length;
    if (start >= n || text[start] !== '\'') return [false, '', start];
    let k = start + 1;
    let out = '';
    for (;;) {
        if (k >= n) return [false, '', n];
        const c = text[k];
        if (c === '\'') {
            if (k + 1 < n && text[k + 1] === '\'') {
                out += '\'';
                k += 2;
                continue;
            }
            k += 1;
            break;
        }
        out += c;
        k += 1;
    }
    return [true, out, k];
}

/**
 * Read the cell of strings that starts at the '{' in TEXT, answered as [ok, value, next,
 * reason].
 *
 * Only strings are accepted in the cell. A cell that holds something else is not a literal.
 */
function readCell(text) {
    const n = text.length;
    let k = 1;
    const items = [];
    for (;;) {
        k = skipSpace(text, k);
        if (k >= n) return [false, [], k, 'the cell is not closed'];
        if (text[k] === '}') {
            k += 1;
            break;
        }
        if (text[k] !== '\'') return [false, [], k, 'the cell holds something that is not a string'];
        const [sok, s, next] = readString(text, k);
        k = next;
        if (!sok) return [false, [], k, 'a string in the cell is not closed'];
        items.push(s);
        k = skipSpace(text, k);
        if (k < n && text[k] === ',') {
            k += 1;
            continue;
        }
        if (k < n && text[k] === '}') {
            k += 1;
            break;
        }
        return [false, [], k, 'the cell is not closed'];
    }
    return [true, items, k, ''];
}

/**
 * Read the numeric matrix that starts at the '[' in TEXT, answered as [ok, value, next,
 * reason].
 *
 * Only plain numbers are accepted. The rows must all have the same length, as they must in
 * MATLAB.
 */
function readMatrix(text) {
    const n = text.length;
    let k = 1;
    const rows = [];
    let cur = [];
    for (;;) {
        k = skipSpaceAndCommas(text, k);
        if (k >= n) return [false, [], k, 'the matrix is not closed'];
        if (text[k] === ']') {
            k += 1;
            break;
        }
        if (text[k] === ';') {
            rows.push(cur);
            cur = [];
            k += 1;
            continue;
        }
        const [tok, next] = readNumberToken(text, k);
        if (tok === '') return [false, [], k, 'the matrix holds something that is not a number'];
        cur.push(numberValue(tok));
        k = next;
    }
    if (cur.length > 0) rows.push(cur);

    const keep = [];
    let width = 0;
    for (const row of rows) {
        if (row.length === 0) continue;   // a trailing ';' is ignored by MATLAB
        if (width === 0) {
            width = row.length;
        } else if (row.length !== width) {
            return [false, [], k, 'the rows of the matrix have different lengths'];
        }
        keep.push(row);
    }
    return [true, keep.length === 0 ? [] : keep, k, ''];
}

/**
 * Read the number that starts at K of TEXT, if there is one, answered as [token, next].
 *
 * The number is a plain decimal number: an optional sign, digits, an optional point with
 * digits, and an optional exponent.
 */
function readNumberToken(text, k) {
    const n = text.length;
    if (k >= n) return ['', k];
    let sign = '';
    if (text[k] === '+' || text[k] === '-') {
        sign = text[k];
        k += 1;
    }
    // the named constants: Inf and NaN are numbers, not variables
    if (k + 2 < n) {
        const word = text.slice(k, k + 3);
        const lower = word.toLowerCase();
        if ((lower === 'inf' || lower === 'nan') && (k + 3 >= n || !isIdentChar(text[k + 3]))) {
            return [sign + word, k + 3];
        }
    }
    const start = k;
    while (k < n && text[k] >= '0' && text[k] <= '9') k += 1;
    const intDigits = text.slice(start, k);
    let fracDigits = '';
    let dotSeen = false;
    if (k < n && text[k] === '.') {
        dotSeen = true;
        k += 1;
        const fracStart = k;
        while (k < n && text[k] >= '0' && text[k] <= '9') k += 1;
        fracDigits = text.slice(fracStart, k);
    }
    if (intDigits === '' && fracDigits === '') {
        return ['', k - sign.length];
    }
    let tok = sign + intDigits + (dotSeen ? `.${fracDigits}` : '');
    if (k < n && (text[k] === 'e' || text[k] === 'E')) {
        let e = k + 1;
        if (e < n && (text[e] === '+' || text[e] === '-')) e += 1;
        const digitStart = e;
        while (e < n && text[e] >= '0' && text[e] <= '9') e += 1;
        if (e > digitStart) {
            tok += text.slice(k, e);
            k = e;
        }
    }
    return [tok, k];
}

/**
 * True when TEXT is one plain decimal number.
 */
function isNumberText(text) {
    const [tok, next] = readNumberToken(text, 0);
    return tok !== '' && next >= text.length;
}

/**
 * Convert a plain decimal number token to a number.
 *
 * The token has already been recognized by readNumberToken, so it is a number and nothing
 * else: the named constants Inf and NaN are numbers too, and they are read by name first,
 * which Number cannot express. Number(tok) answers when it is finite, and anything else
 * falls to the hand parse below. The conversion is done here and not with eval or Function,
 * so that no text from a file can ever run.
 */
function numberValue(tok) {
    const n = tok.length;
    if (n === 0) return 0;
    if (/^[+-]?(inf|nan)$/i.test(tok)) return namedValue(tok);
    // Number reads a plain decimal form exactly, where the hand parse below can drift one ulp
    // across the exponent. The token is never empty and never carries whitespace: both callers
    // take it from readNumberToken, which answers '' for anything that is not a number and
    // accepts digits, a sign, a point and an exponent only, so Number cannot fall into
    // Number('') = 0 here. The hand parse stays for anything Number refuses; Inf and NaN are
    // answered above, which Number cannot express.
    const exact = Number(tok);
    if (Number.isFinite(exact)) return exact;
    let k = 0;
    let sign = 1;
    if (tok[k] === '+' || tok[k] === '-') {
        if (tok[k] === '-') sign = -1;
        k += 1;
    }
    let intPart = 0;
    let fracPart = 0;
    let fracScale = 1;
    let exponent = 0;
    let seenDot = false;
    while (k < n) {
        const c = tok[k];
        if (c >= '0' && c <= '9') {
            if (seenDot) {
                fracPart = fracPart * 10 + (c.charCodeAt(0) - 48);
                fracScale = fracScale * 10;
            } else {
                intPart = intPart * 10 + (c.charCodeAt(0) - 48);
            }
            k += 1;
        } else if (c === '.') {
            seenDot = true;
            k += 1;
        } else if (c === 'e' || c === 'E') {
            k += 1;
            let expSign = 1;
            if (k < n && (tok[k] === '+' || tok[k] === '-')) {
                if (tok[k] === '-') expSign = -1;
                k += 1;
            }
            let expValue = 0;
            while (k < n && tok[k] >= '0' && tok[k] <= '9') {
                expValue = expValue * 10 + (tok.charCodeAt(k) - 48);
                k += 1;
            }
            exponent = expSign * expValue;
            break;
        } else {
            k += 1;
        }
    }
    let v = intPart + fracPart / fracScale;
    v = v * 10 ** exponent;
    return sign * v;
}

/**
 * Say why TEXT is not a literal.
 */
function notLiteralReason(text) {
    if (/^[A-Za-z][A-Za-z0-9_]*$/.test(text)) return 'the value is a variable';
    if (/^[A-Za-z][A-Za-z0-9_]*\s*\(/.test(text)) return 'the value is a function call';
    if (/^[A-Za-z][A-Za-z0-9_]*\s*\./.test(text)) return 'the value is a field of something';
    return 'the value is an expression';
}

/**
 * The value of Inf, -Inf, NaN and -NaN.
 */
function namedValue(tok) {
    let negative = false;
    if (tok[0] === '+' || tok[0] === '-') {
        negative = tok[0] === '-';
        tok = tok.slice(1);
    }
    let v = tok.toLowerCase() === 'inf' ? Infinity : NaN;
    if (negative) v = -v;
    return v;
}

/**
 * True when C may be part of a MATLAB identifier.
 */
function isIdentChar(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
}

/**
 * Step over the spaces of TEXT, starting at K.
 */
function skipSpace(text, k) {
    while (k < text.length && isSpaceChar(text[k])) k += 1;
    return k;
}

/**
 * Step over the spaces and the commas of TEXT, starting at K.
 */
function skipSpaceAndCommas(text, k) {
    while (k < text.length && (isSpaceChar(text[k]) || text[k] === ',')) k += 1;
    return k;
}

/**
 * True when C is a space or a tab.
 *
 * The text a value is read from carries no line break: the reader joins the parts of a
 * statement with a space. The raw text of an unowned statement keeps its continuation dots
 * and its line breaks, and the scan stops at the dots before any line break is reached, so a
 * line break needs no step here.
 */
function isSpaceChar(c) {
    return c === ' ' || c === '\t';
}

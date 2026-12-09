// The pure reader of a value's text: no node: import, no DOM, and nothing of the text is ever
// evaluated - no eval, no Function. The parser below is a hand-written tokenizer; the number
// token family it reads (readNumberToken, numberValue, namedValue) and the space steps come
// from matlabLex. The conversion of a number answers Number(tok) when it is finite, the named
// constants Inf and NaN by name, and anything else falls to the hand parse.
import { readNumberToken, numberValue, readStringLiteral, skipSpace } from './matlabLex.mjs';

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
 * The accepted forms are a number, a quoted string (single or double quotes, with '' or ""
 * for a quote inside it), a cell of strings, a numeric vector or matrix, and true or false. Inf and NaN are numbers, not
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
        case '\'':
        case '"': {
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

// Read the quoted string that starts at START of TEXT, answered as [ok, value, next].
//
// A thin adapter over the shared reader (matlabLex's readStringLiteral): the quote is
// whatever character TEXT opens with, so both quote kinds read the ONE rule - the string
// ends at the first quote that is not doubled, and the value has the doubled quotes turned
// into single ones. The answer keeps this module's [ok, value, next] shape.
function readString(text, start) {
    const { value, next, closed } = readStringLiteral(text, start, text[start]);
    if (!closed || /[\r\n]/.test(value)) return [false, '', next];
    return [true, value, next];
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
        if (text[k] !== '\'' && text[k] !== '"') {
            return [false, [], k, 'the cell holds something that is not a string'];
        }
        const [sok, s, next] = readString(text, k);
        k = next;
        if (!sok) return [false, [], k, 'a string in the cell is not closed'];
        items.push(s);
        // the separators: a comma or a semicolon consumes one; whitespace between the
        // elements needs none - the loop head reads the next string. Zero characters are
        // no separator: without space, comma or the closing brace the cell is not closed.
        const beforeSpace = k;
        k = skipSpace(text, k);
        if (k < n && (text[k] === ',' || text[k] === ';')) {
            k += 1;
            continue;
        }
        if (k < n && text[k] === '}') {
            k += 1;
            break;
        }
        if (k === beforeSpace) return [false, [], k, 'the cell is not closed'];
        continue;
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
        k = skipSpace(text, k);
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
        // a number must be followed by a separator - whitespace, a comma, a ';' or the
        // close bracket. `[1-2]` and its family (`[1+2]`, `[1.2.3]`) are expressions, not
        // the number rows the reader promises, and a doubled comma holds no element.
        const afterNum = k;
        k = skipSpace(text, k);
        if (k < n && text[k] === ',') {
            k = skipSpace(text, k + 1);
            if (k < n && text[k] === ',') {
                return [false, [], k, 'the matrix holds something that is not a number'];
            }
        } else if (k === afterNum && k < n && text[k] !== ']' && text[k] !== ';') {
            return [false, [], k, 'the matrix holds something that is not a number'];
        }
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
 * True when TEXT is one plain decimal number.
 */
function isNumberText(text) {
    const [tok, next] = readNumberToken(text, 0);
    return tok !== '' && next >= text.length;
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

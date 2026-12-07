// The MATLAB lexical primitives the scanners share: one home for the space family, the number
// token family, the line split, the comment-line test, the blank-line test, the semicolon
// strip, the single-quote read and the per-line code split. The readers (readAppSource,
// parseComponents, opsSpans, place, makeOp, applyOps, validateSave, rectsOf, literalInfo)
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
/**
 * True when C is a space or a tab.
 *
 * The text a value is read from carries no line break: the reader joins the parts of a
 * statement with a space. The raw text of an unowned statement keeps its continuation dots
 * and its line breaks, and the scan stops at the dots before any line break is reached, so a
 * line break needs no step here.
 */
export function isSpaceChar(c) {
    return c === ' ' || c === '\t';
}

// ===========================================================================
/**
 * Step over the spaces of TEXT, starting at K.
 */
export function skipSpace(text, k) {
    while (k < text.length && isSpaceChar(text[k])) k += 1;
    return k;
}

/**
 * Step over the spaces and the commas of TEXT, starting at K.
 */
export function skipSpaceAndCommas(text, k) {
    while (k < text.length && (isSpaceChar(text[k]) || text[k] === ',')) k += 1;
    return k;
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
/**
 * The %{ %} block-comment role LINE carries: 'open' for a line that holds '%{' alone,
 * 'close' for a line that holds '%}' alone, 'inside' for a marker with text after it, and
 * 'none' for every other line.
 *
 * MATLAB opens and closes a block comment only on the lone marker, whitespace apart. A
 * marker that carries text after it is an ordinary comment line and changes no state;
 * 'inside' names that line because the marker stands inside a longer line. The lenient v1
 * rule read such a line as a marker instead, so a '%{ note' banner swallowed everything
 * after it and '%} trailing' ended a block the scanner was still inside.
 */
export function blockMarkerOf(line) {
    if (typeof line !== 'string') return 'none';
    const trimmed = line.trim();
    const head = trimmed.slice(0, 2);
    if (head !== '%{' && head !== '%}') return 'none';
    if (trimmed.length > 2) return 'inside';
    return head === '%{' ? 'open' : 'close';
}

// ===========================================================================
/**
 * The DEPTH after one line: blockStep(DEPTH, LINE) steps the block-comment nesting.
 *
 * MATLAB block comments NEST - the live probe on the machine's own MATLAB answered
 * x=0 y=0 z=1, so a lone %{ inside an open block deepens it and a lone %} pops exactly one
 * level, the block ending at the matching outer %}. An 'open' deepens, a 'close' pops one
 * level (a %} at depth 0 is an ordinary comment line and answers 0, inert), and
 * 'inside'/'none' answer the depth unchanged - a noted marker changes no state at any depth.
 * blockMarkerOf stays the role oracle; this stepper carries the one state rule on top of it,
 * and scanLine, balanceOf and classNameOf ride it rather than keeping copies.
 */
export function blockStep(depth, line) {
    const role = blockMarkerOf(line);
    if (role === 'open') return depth + 1;
    if (role === 'close') return depth > 0 ? depth - 1 : 0;
    return depth;
}

// ===========================================================================
// Take the semicolon off the end of a value.
export function withoutSemicolon(text) {
    text = text.trim();
    if (text !== '' && text.endsWith(';')) text = text.slice(0, -1).trim();
    return text;
}

// ===========================================================================
/**
 * Read the number that starts at K of TEXT, if there is one, answered as [token, next].
 *
 * The number is a plain decimal number: an optional sign, digits, an optional point with
 * digits, and an optional exponent.
 */
export function readNumberToken(text, k) {
    const n = text.length;
    const start0 = k;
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
        // a failed read rewinds to the ORIGINAL offset - any sign and the dot it consumed
        // are put back, so a caller that rejects the token reads on from where it started
        return ['', start0];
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
 * Convert a plain decimal number token to a number.
 *
 * The token has already been recognized by readNumberToken, so it is a number and nothing
 * else: the named constants Inf and NaN are numbers too, and they are read by name first,
 * which Number cannot express. Number(tok) answers when it is finite, and anything else
 * falls to the hand parse below. The conversion is done here and not with eval or Function,
 * so that no text from a file can ever run.
 */
export function numberValue(tok) {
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
 * The value of Inf, -Inf, NaN and -NaN.
 */
export function namedValue(tok) {
    let negative = false;
    if (tok[0] === '+' || tok[0] === '-') {
        negative = tok[0] === '-';
        tok = tok.slice(1);
    }
    let v = tok.toLowerCase() === 'inf' ? Infinity : NaN;
    if (negative) v = -v;
    return v;
}

// ===========================================================================
// Step over one character of TEXT at K in the string state, and answer
// [next, inStringNow, quoted].
//
// This is the string-state rule the splitters share, in one place: INSTRING names the quote
// the open string was opened with - the empty string or false when none is open. Inside a
// string the matching quote closes it, unless it is the doubled escape ('' or "", one literal
// quote), which stays inside; outside a string a quote opens the string of its own kind. A
// single quote opens only when the character immediately before it is not a transpose
// character; a double quote NEVER tests transpose - MATLAB has no " transpose, so outside a
// string it always opens one. The test is whitespace SENSITIVE - a quote after a space opens
// a string even when the last significant character is a name, as MATLAB reads it. That is
// what makes the universal [num2str(i) '/'] concatenation idiom work: its quote follows a
// space, so it opens the string, and the closing quote is the one after the slash.
//
// QUOTED is true when the character at K is the string state's business - a quote the
// rules handled, or any character inside a string: the caller skips its own delimiter
// test for it and continues at NEXT with the state INSTRINGNOW. When QUOTED is false,
// the character is outside a string and no quote: the caller tests it and advances
// itself.
export function stringStep(text, k, inString) {
    const c = text[k];
    if (inString === "'" || inString === '"') {
        if (c === inString) {
            if (k + 1 < text.length && text[k + 1] === inString) return [k + 2, inString, true];
            return [k + 1, false, true];
        }
        return [k + 1, inString, true];
    }
    if (c === "'") {
        if (!isTransposeAt(text, k)) return [k + 1, "'", true];
        return [k + 1, false, true];
    }
    if (c === '"') return [k + 1, '"', true];
    return [k, false, false];
}

// ===========================================================================
/**
 * Read the single-quote string that starts at K of TEXT, answered as { value, next, closed }.
 *
 * TEXT[K] is the opening quote. The string ends at the first quote that is not the doubled
 * '' escape; a doubled quote is one quote in VALUE. NEXT is the index after the closing quote,
 * or the end of the text when the string never closes, and CLOSED says which. The raw interior
 * is TEXT.slice(K + 1, CLOSED ? NEXT - 1 : NEXT): this reader keeps no second copy of it.
 */
export function readStringLiteral(text, k, quote = "'") {
    return readQuoted(text, k, quote);
}

// The body READSTRINGLITERAL shares with the double-quote reader: QUOTE names the quote the
// string is written with. The string ends at the first matching quote that is not the doubled
// escape; a doubled quote is one quote in VALUE. A backslash is a literal character - MATLAB
// gives it no lexical escape.
function readQuoted(text, k, quote) {
    let value = '';
    let next = k + 1;
    let closed = false;
    const n = text.length;
    while (next < n) {
        const c = text[next];
        if (c === quote) {
            if (next + 1 < n && text[next + 1] === quote) {
                value += quote;
                next += 2;
                continue;
            }
            next += 1;
            closed = true;
            break;
        }
        value += c;
        next += 1;
    }
    return { value, next, closed };
}

// ===========================================================================
// Split TEXT at the commas that are not inside brackets and not inside a string. A part
// starts just after a comma (or at the start of the text), so the character immediately
// before a part's opening quote is that comma, a space, or nothing - none of them is a
// transpose character - and a quote that opens a part opens a string.
//
// Text that carries spaces only splits into no parts at all.
export function splitTopLevel(text) {
    const parts = [];
    if (text.trim() === '') return parts;
    const n = text.length;
    let depth = 0;
    let inString = false;
    let start = 0;
    let k = 0;
    while (k < n) {
        const [next, inStringNow, quoted] = stringStep(text, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        const c = text[k];
        if (c === '(' || c === '[' || c === '{') {
            depth += 1;
        } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
        } else if (c === ',' && depth === 0) {
            parts.push(text.slice(start, k));
            start = k + 1;
        }
        k += 1;
    }
    parts.push(text.slice(start));
    return parts;
}

// ===========================================================================
/**
 * The statements of one line: the line's code split at the semicolons that stand at bracket
 * depth zero, outside strings, with the comment cut honored - a ';' after the % is the
 * comment's, never a split. A line that continues with '...' is one statement the reader
 * joins, so it never splits: the whole text comes back as the one part. The tail after the
 * last top-level ';' is a statement of its own - only a comment-only tail glues onto the
 * last statement.
 */
export function splitStatements(text) {
    const cut = commentStart(text, 0);
    const code = cut === -1 ? text : text.slice(0, cut);
    const comment = cut === -1 ? '' : text.slice(cut);
    const parts = [];
    const n = code.length;
    let depth = 0;
    let inString = false;
    let start = 0;
    let k = 0;
    while (k < n) {
        const [next, inStringNow, quoted] = stringStep(code, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        const c = code[k];
        if (c === '(' || c === '[' || c === '{') {
            depth += 1;
        } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
        } else if (c === ';' && depth === 0) {
            parts.push(code.slice(start, k + 1));
            start = k + 1;
        } else if (c === '.' && !inString && code.startsWith('...', k)) {
            return [text];
        }
        k += 1;
    }
    const tail = code.slice(start) + comment;
    // No top-level ';' came: the whole text is the one statement (a comment-only line keeps
    // its text, and the parts concatenate to the whole text exactly).
    if (parts.length === 0) {
        if (tail.trim() !== '') parts.push(tail);
        return parts;
    }
    // The tail after the last top-level ';': a comment-ONLY tail glues onto the last
    // statement (the trailing-comment glue a ';'-terminated line keeps), a CODE tail is its
    // OWN statement, with the line's comment attached to it - `A; B` is two statements, and
    // a semicolonless second creation is a control the reader sees and the ops refuse on.
    if (code.slice(start).trim() === '') {
        parts[parts.length - 1] += tail;
        return parts;
    }
    parts.push(tail);
    return parts;
}

// ===========================================================================
// True when a quote immediately after C is a transpose and not a string. The test is
// whitespace sensitive: C is the character immediately before the quote, so a quote after
// a space is not a transpose.
export function isTransposeChar(c) {
    if (c === '' || c === undefined) return false;
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c === '_' || c === ')' || c === ']' ||
        c === '}' || c === '.' || c === "'" || c === '"';
}

// ===========================================================================
// True when the quote at K of TEXT is a transpose and not a string opener: the transpose
// test against the character immediately before it, never the last significant one. The
// whitespace-sensitive rule is MATLAB's truth and the one [num2str(i) '/'] needs - the
// quote after the space opens the string, and the quote after the slash closes it.
export function isTransposeAt(text, k) {
    return isTransposeChar(text[k - 1]);
}

// ===========================================================================
/**
 * The index of the line comment '%' of TEXT, starting the scan at FROM, or -1 when the
 * line carries no comment.
 *
 * A '%' inside a quoted string is not a comment, and a quote that immediately follows a
 * name is a transpose and not a string, so the line is scanned the way the readers scan
 * it: the quote state skips the doubled '' escape, and the transpose test asks the
 * character immediately before the quote.
 */
export function commentStart(text, from) {
    const n = text.length;
    let k = from;
    let inString = false;
    while (k < n) {
        const [next, inStringNow, quoted] = stringStep(text, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        if (text[k] === '%') return k;
        // MATLAB's continuation dots comment the rest of the line out: everything after a
        // '...' outside a quoted string is comment, exactly like a '%' - the cut the
        // consumers of this scan inherit (codePartOf, trailingComment, splitStatements).
        if (text[k] === '.' && text.startsWith('...', k)) return k;
        k += 1;
    }
    return -1;
}

/**
 * The code part of LINE: the text before its line comment, or the whole line when it carries
 * none.
 *
 * The cut goes through commentStart, so the same string and transpose rules the readers use
 * apply: a % inside a quoted string is not a comment, and a quote that follows a name is a
 * transpose and not a string opener.
 */
export function codePartOf(line) {
    const at = commentStart(line, 0);
    return at === -1 ? line : line.slice(0, at);
}

// ===========================================================================
/**
 * Split one line into the code its statements read and the rest: { code, rawCode, comment,
 * continued, unterminated }.
 *
 * CODE is the text before the line's comment or its continuation, with every single-quote
 * string replaced by its opening and closing quotes around blanks - one blank per character of
 * the string's value, so 'it''s' becomes '    ' - which keeps the line's keywords visible and
 * nothing that stands inside a string. RAWCODE is the same text with the strings as the file
 * writes them: a doubled quote stays a doubled quote.
 *
 * COMMENT is the text from the '%' that ended the scan to the end of the line, the mark
 * included, and '' when the line carries none. CONTINUED is true when the scan stopped at a
 * '...' outside a string: the rest of the line is commented out and the next line belongs to
 * the same statement. UNTERMINATED is true when a string opened and never closed; the rest of
 * the line is its content.
 *
 * The scan is stateless. The %{ and %} block state stays in the caller: it carries the DEPTH
 * that the module's stepper blockStep answers (MATLAB block comments nest); this function
 * answers a line as it stands.
 *
 * A quote that immediately follows a name, a number, a closer, a dot or another quote is a
 * transpose and not a string opener - the whitespace-sensitive rule MATLAB reads; a double
 * quote never tests transpose and always opens its own string. The string scan skips the
 * doubled '' and "" escapes, and a '%' or a '...' inside a string is content,
 * not a cut.
 */
export function splitCode(line) {
    let code = '';
    let rawCode = '';
    let comment = '';
    let continued = false;
    let unterminated = false;
    const n = line.length;
    let k = 0;
    while (k < n) {
        const c = line[k];
        if (c === '%') {
            comment = line.slice(k);
            break;
        }
        if (c === '.' && k + 2 < n && line[k + 1] === '.' && line[k + 2] === '.') {
            continued = true;
            break;
        }
        if (c === "'") {
            if (isTransposeAt(line, k)) {
                code += c;
                rawCode += c;
                k += 1;
                continue;
            }
            const { value, next, closed } = readQuoted(line, k, "'");
            code += `'${' '.repeat(value.length)}'`;
            rawCode += `'${line.slice(k + 1, closed ? next - 1 : next)}'`;
            k = next;
            if (!closed) {
                unterminated = true;
                // no closing quote is fabricated: the code keeps the opener and the masked
                // contents, and the raw code is exactly the source slice
                code = code.slice(0, -1);
                rawCode = rawCode.slice(0, -1);
                break;
            }
            continue;
        }
        // MATLAB's double-quoted string: a " outside a string opens one and no transpose test
        // applies - a " never tests transpose, and a ' after the closing " is a transpose
        // instead (isTransposeChar carries "). The doubling "" is one literal quote, the
        // backslash is a literal character, and the contents blank position-preserving in
        // code and stay in rawCode, mirroring the '...' form above.
        if (c === '"') {
            const { value, next, closed } = readQuoted(line, k, '"');
            code += `"${' '.repeat(value.length)}"`;
            rawCode += `"${line.slice(k + 1, closed ? next - 1 : next)}"`;
            k = next;
            if (!closed) {
                unterminated = true;
                // no closing quote is fabricated: the code keeps the opener and the masked
                // contents, and the raw code is exactly the source slice
                code = code.slice(0, -1);
                rawCode = rawCode.slice(0, -1);
                break;
            }
            continue;
        }
        code += c;
        rawCode += c;
        k += 1;
    }
    return { code, rawCode, comment, continued, unterminated };
}

// ===========================================================================
/**
 * True when C may be part of a MATLAB identifier.
 */
export function isIdentChar(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
}

// ===========================================================================
/**
 * The code head of LINE, outside quoted strings: the text before its comment
 * (commentStart's own cut - a '...' continuation ends the code too), with every string
 * literal's interior masked to spaces. The answer is a prefix of LINE and holds LINE's
 * length up to that cut, so a caller can rewrite the masked head in place and append
 * LINE.slice(head.length) to keep the string contents and the comment whole.
 *
 * The string scan keeps the transpose rules of stringStep: a quote that follows a name, a
 * number, a closer, a dot or another quote is a transpose and not a string opener. A
 * token a scanner must not see - an app.<Name> inside a string - is masked away here, in
 * one place, instead of per scanner (the rename rewrite's rule, INVARIANTS 6).
 */
export function codeOutsideStrings(line) {
    const at = commentStart(line, 0);
    const head = at === -1 ? line : line.slice(0, at);
    const out = head.split('');
    let k = 0;
    while (k < head.length) {
        const c = head[k];
        // a double quote always opens a string: the transpose rule is the single quote's
        // own, so a " after a transpose context is still a string opener (round 3)
        if (c === '"' || (c === "'" && !isTransposeAt(head, k))) {
            const quote = c;
            k += 1;                          // the opening quote stays
            while (k < head.length) {
                if (head[k] === quote) {
                    if (k + 1 < head.length && head[k + 1] === quote) {
                        out[k] = ' ';        // the doubled escape is content: mask both
                        out[k + 1] = ' ';
                        k += 2;
                        continue;
                    }
                    k += 1;                  // the closing quote stays
                    break;
                }
                out[k] = ' ';
                k += 1;
            }
            continue;
        }
        k += 1;
    }
    return out.join('');
}

// ===========================================================================
/**
 * TEXT with every match the GLOBAL PATTERN finds in its code head - the text
 * codeOutsideStrings answers - replaced by REPLACEMENT, spliced into TEXT itself: the
 * string interiors the mask blanks and the comment tail are copied through unchanged. The
 * pattern must carry the 'g' flag; the caller keeps owning it. The rename rewrite's shape
 * (INVARIANTS 6): a reference in code is rewritten, the same token inside a string or a
 * comment stands.
 */
export function replaceInCode(text, pattern, replacement) {
    const head = codeOutsideStrings(text);
    const ranges = [];
    pattern.lastIndex = 0;
    let m;
    while ((m = pattern.exec(head)) !== null) {
        ranges.push([m.index, m.index + m[0].length]);
        if (m.index === pattern.lastIndex) pattern.lastIndex += 1;    // a zero-width match steps on
    }
    let out = text;
    for (let r = ranges.length - 1; r >= 0; r -= 1) {
        out = out.slice(0, ranges[r][0]) + replacement + out.slice(ranges[r][1]);
    }
    return out;
}

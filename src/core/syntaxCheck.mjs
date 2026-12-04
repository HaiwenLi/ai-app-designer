// The tool's own syntax gate: no node: import, no DOM, and nothing of a file's text is ever
// evaluated - the text is only read, token by token.
import { tokensOf, isBlockOpener } from './matlabTokens.mjs';
import { splitCode, blockStep } from './matlabLex.mjs';

/**
 * [OK, MESSAGES] = syntaxCheck(TEXT) gates a text before anything is done with the file that
 * carries it. The check refuses a text whose blocks, strings, comments or brackets do not
 * balance; OK is false then, and MESSAGES carries one entry per refusal:
 *
 *   line     number. The 1-based line of the complaint.
 *   message  string. The complaint, in the words of the balance check.
 *
 * MESSAGES is empty when OK is true. readAppSource refuses a file with SourceHasSyntaxError,
 * carrying the line of the first complaint, when OK is false.
 *
 * The keywords classdef, properties, methods, events, enumeration, function, if, for, while,
 * switch, try, spmd, parfor and arguments each open a block that an 'end' closes (events and
 * enumeration are counted too, because they are class blocks of the same shape) - but
 * properties, methods, events and enumeration open a block only when a classdef is open and
 * no function is open: they are functions of MATLAB too, and 'p = properties(app);' inside a
 * method is a call, not a block. Comments - line comments and %{ %} block comments, which
 * open and close only when the line holds exactly that and NEST (a lone %{ inside an open
 * block deepens it, a lone %} pops one level, as MATLAB reads them) - and quoted strings are
 * never
 * counted, an 'end' inside parentheses or brackets is an index and not a block end, and a
 * keyword after a '.' or an '@' is a field or a handle, not a block. A statement continued
 * with '...' keeps counting on the next line: the rest of its own line is a comment, and its
 * brackets stay open across it.
 *
 * The tokenizer that v1 left to MATLAB's CHECKCODE is part of the check here: strings in
 * single quotes ('' inside is the quote itself) and in double quotes ("" inside is the quote
 * itself; the backslash is a literal character, as MATLAB reads it; a
 * single quote that immediately follows a name, a number, ), ] } . ' or a closing double
 * quote is the transpose operator, not a string), an unterminated string, an unterminated %{
 * block comment, and the balance of (), [] and {} counted across the whole text.
 *
 * Deviations from v1 (uid.syntaxCheck): the second argument, the class name, served checkcode
 * and is dropped (the plan's contract). This tool never starts MATLAB, so CHECKCODE does not
 * run: its parse refusals are seen by the tokenizer instead, and uid:SyntaxCheckFailed (the
 * analyzer itself failing) is gone - nothing external can fail here. A grammar error such as
 * 'y = ;' stays MATLAB's business and passes: the gate reads shapes, not the grammar. The
 * brackets are balanced across the whole text (v1 counted only a per-line depth for the block
 * keywords and left an unclosed bracket to checkcode). The transpose test is whitespace
 * sensitive, where v1's was not: the quote is the transpose operator only when it immediately
 * follows the name, the number, the closer or the dot; after a space it starts a string, as
 * on the owner's own file, where 'num2str(i) ''/''' concatenates a string after a call inside
 * a bracket (v1 mis-read such a line, and never noticed because it reported no bracket
 * complaints). A %{ or a %} opens or closes a block comment only when the line holds exactly
 * that, whitespace apart: v1 opened a block on any line that began with %{, so a line '%{ a
 * note' swallowed the rest of the file, where MATLAB reads it as a line comment. The blocks
 * nest (v1 toggled one flat flag: a lone %{ inside an open block deepens it and a lone %}
 * pops one level, as MATLAB reads them; the never-closed report names the OUTERMOST %{ still
 * open). The class
 * blocks open only under the rule above: v1 counted properties anywhere, and refused a file
 * MATLAB runs. The backslash of a double-quoted string is a literal character, as MATLAB
 * reads it - no escape is recognized here. A function block that is never closed is not a complaint: a function file may
 * end without its final 'end', and in a classdef file
 * the unclosed methods or classdef around it is reported (v1 reported every unclosed block;
 * its own balance check refused a legal function file, a verdict checkcode never corrected
 * because the two ran on app files only). MESSAGES carries { line, message } objects; v1 put
 * 'line N: ...' into one string.
 *
 * See also readAppSource.
 */
export function syntaxCheck(text) {
    const problems = balanceOf(text);
    return [problems.length === 0, problems];
}

/**
 * BALANCEOF  The tool's own balance check of the blocks of an app class.
 *
 * Every block opener is pushed with its line - a class block only when a classdef is open and
 * no function is open (opensBlockHere); every 'end' at the top level pops one, and every
 * bracket is pushed and popped the same way, across lines. An 'end' that closes nothing, a
 * bracket that closes nothing, a block that is never closed and a bracket that is never
 * closed are all reported with their line. An unclosed function block is not reported: a
 * function file may end without its final 'end' (the deviation the doc block of syntaxCheck
 * describes). v1 carried a per-line depth over a '...' continuation; the brackets are counted
 * across the whole text here, so the continuation needs no carrying.
 */
function balanceOf(text) {
    const problems = [];
    const lines = text.split(/\r\n|\n/);

    let depth = 0;                       // the block-comment nesting depth (MATLAB's %{ %} nest)
    const openBlockLine = [];            // the open %{ lines, outermost first
    const openKw = [];                   // the block openers, in the order they were opened
    const openLine = [];
    const openBracket = [];              // the brackets, as { ch, line }, in the order they were opened

    for (let k = 1; k <= lines.length; k += 1) {
        const raw = lines[k - 1];
        // The depth rule is the module's, not a copy: blockStep answers the depth after one
        // line, and blockMarkerOf says which role stepped it (push the %{ on a deepen, pop
        // on a pop - the bookkeeping for the never-closed report).
        const before = depth;
        depth = blockStep(depth, raw);
        if (depth > before) openBlockLine.push(k);
        else if (depth < before) openBlockLine.pop();
        if (depth > 0) continue;

        const [code, unterminated] = stripLine(raw);
        if (unterminated) {
            problems.push({ line: k, message: 'the string opened at this line is never closed' });
        }
        const tokens = tokensOf(code);
        let prev = '';
        for (const tok of tokens) {
            if (tok === '(' || tok === '[' || tok === '{') {
                openBracket.push({ ch: tok, line: k });
            } else if (tok === ')' || tok === ']' || tok === '}') {
                if (openBracket.length === 0) {
                    problems.push({ line: k, message: `this ${tok} closes no open bracket` });
                } else {
                    const top = openBracket[openBracket.length - 1];
                    if (!closes(top.ch, tok)) {
                        problems.push({ line: k, message: `this ${tok} does not match the ${top.ch} opened at line ${top.line}` });
                    }
                    openBracket.pop();
                }
            } else if (openBracket.length === 0) {
                if (opensBlockHere(tok, prev, openKw)) {
                    openKw.push(tok);
                    openLine.push(k);
                } else if (tok === 'end' && prev !== '.' && prev !== '@') {
                    // an end after a dot or an @ is a field or a handle token, not a closer
                    if (openKw.length === 0) {
                        problems.push({ line: k, message: 'this end closes no open block' });
                    } else {
                        openKw.pop();
                        openLine.pop();
                    }
                }
            }
            prev = tok;
        }
    }

    // The brackets that nothing closed, innermost first, then the blocks, innermost first -
    // the order v1 reported its open blocks in. A block comment still open at the end of the
    // text is ONE complaint, naming the OUTERMOST %{ still open (the nesting is real - a lone
    // %{ inside an open block deepens it, as MATLAB reads it).
    if (openBlockLine.length > 0) {
        problems.push({ line: openBlockLine[0], message: 'the block comment opened at this line is never closed' });
    }
    while (openBracket.length > 0) {
        const top = openBracket.pop();
        problems.push({ line: top.line, message: `the ${top.ch} opened at this line is never closed` });
    }
    for (let idx = openKw.length - 1; idx >= 0; idx -= 1) {
        if (openKw[idx] === 'function') continue;   // a function file may end without its end
        problems.push({ line: openLine[idx], message: `the ${openKw[idx]} block opened at this line is never closed` });
    }

    return problems;
}

// True when the closer CLOSES the bracket CH.
function closes(ch, closer) {
    return (ch === '(' && closer === ')') ||
        (ch === '[' && closer === ']') ||
        (ch === '{' && closer === '}');
}

/**
 * True when TOK opens a block here. A keyword after a '.' or an '@' is a field or a handle.
 * A class block - properties, methods, events, enumeration - opens one only when a classdef
 * is open and no function is open: they are functions of MATLAB too, so 'p =
 * properties(app);' inside a method or in a function file is a call, not a block, and yet a
 * methods block that follows a properties block whose end is missing must still open, so the
 * missing end stays reported (v1 opened a class block anywhere and refused a file MATLAB
 * runs; counting a class block nowhere would let that missing end pass unreported).
 */
function opensBlockHere(tok, prev, openKw) {
    if (!isBlockOpener(tok)) return false;
    if (prev === '.' || prev === '@') return false;
    if (tok === 'properties' || tok === 'methods' || tok === 'events' || tok === 'enumeration') {
        return openKw.includes('classdef') && !openKw.includes('function');
    }
    return true;
}

/**
 * STRIPLINE  One line without its comments, its string contents blanked out, answered as
 * [CODE, UNTERMINATED].
 *
 * The keywords of the line are visible in CODE and nothing that stands inside a quoted
 * string is: 'for' inside 'wait for me' must not open a block. The line is read by the
 * shared lexical layer (matlabLex splitCode): a single quote that immediately follows a
 * name, a bracket or a dot is a transpose and not a string; after a space or an operator
 * it starts a string. A double quote is always a string, the doubled quote is the quote
 * itself, and the backslash is a literal character. A line
 * comment cuts the line at its '%'; a %{ block comment is handled by balanceOf; the '...' of a
 * continuation comments out the rest of its line. An unterminated string swallows the rest of
 * the line, as the string does in MATLAB, and UNTERMINATED is true then - checkcode's STRIN,
 * which balanceOf reports with the line of the string. splitCode fabricates no closing quote
 * for an unterminated string's code, and neither does this adapter: the masked code is used
 * as splitCode answered it.
 */
function stripLine(line) {
    const { code, unterminated } = splitCode(line);
    return [code, unterminated];
}

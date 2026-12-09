// The shared span reader of a control (Task 1): the lines a control owns in the file, and the
// split rule of the callback methods (decision D2 of the v2 design). No node: import, no DOM,
// no file is written, and nothing of a file's text is ever evaluated.
//
// One reader, two consumers: the deleteControl op reads a control's spans here today, and Task
// 4's block groups (a container's block plus its descendants') build on the same reader. The
// reader answers BY CONTENT wherever it can - the creation line is found by its text, the block
// by the lines around it - so applyOps can call spansInLines on the LINES THE REPLAY HOLDS at
// every apply, the way addControl finds its anchors, and a delete that replays after an
// earlier operation of the same save never reads a stale line number.
//
// The file shape the reader reads: creation blocks are blank-line separated, each block opens
// with its comment line (the way addControlLines writes it and AApp.m holds it), and the
// property and binding lines of a control follow its creation line contiguously - a line of
// the control outside that run is a split the delete refuses (makeDeleteControl), because it
// would dangle after the block was taken out.

import { codePartOf, isBlankLine, isCommentLine, splitCode, splitStatements, blockMarkerOf, blockStep } from './matlabLex.mjs';
import { isBlockOpener, tokensOf } from './matlabTokens.mjs';

/**
 * SPANS = controlSpans(MODEL, NAME) answers where a control lives in the file that MODEL
 * describes: DECLARATIONLINES, the lines of the properties blocks that declare the name;
 * BLOCKLINES, the creation block (the comment above the creation line, the creation call, the
 * property and binding lines that follow it contiguously) - the blank line before the block is
 * NOT part of the answer, it belongs to the removal that takes the unit; BINDINGLINES, the
 * callback binding lines the records hold; METHODNAMES, the methods those bindings name.
 *
 * Every answer is an array of 1-based line numbers in ascending order; the arrays are empty
 * when the file does not create the control or carries no createComponents method. Task 4's
 * block groups are the block lines of a container plus its descendants'.
 *
 * See also spansInLines, solelyBoundMethods, makeOp, applyOps.
 */
export function controlSpans(model, name) {
    const spans = spansInLines(model === null || typeof model !== 'object'
        ? [] : model.lines, name);
    if (spans.createLineCount !== 1) {
        return { declarationLines: [], blockLines: [], bindingLines: [], methodNames: [],
            neighborLine: 0 };
    }
    const control = model !== null && typeof model === 'object' && Array.isArray(model.controls)
        ? model.controls.find((entry) => entry.name === name)
        : undefined;
    const callbacks = control !== undefined && Array.isArray(control.callbacks)
        ? control.callbacks : [];
    return {
        declarationLines: spans.declarationLines,
        blockLines: lineRange(spans.blockStart, spans.blockEnd),
        bindingLines: callbacks
            .map((callback) => callback.line)
            .filter((line) => Number.isInteger(line) && line >= 1),
        methodNames: callbacks
            .map((callback) => callback.method)
            .filter((method) => typeof method === 'string' && method !== ''),
        neighborLine: spans.neighborLine,
    };
}

/**
 * GROUP = blockGroup(MODEL, NAME) answers the span of the control NAME's BLOCK GROUP: the
 * container's own creation block plus its descendants' blocks, by the file's creation
 * sequence - { FIRSTLINE, LASTLINE }, 1-based and ascending, the blank lines between the
 * members' blocks inside the span. FIRSTLINE and LASTLINE are 0 when the name is not a
 * control of the model, when a member has no single creation block in the lines, or when the
 * span holds a line that belongs to no member and is not blank - another control's block
 * inside the span would ride a move that takes the span as one unit.
 *
 * Task 4's reorderControl is the consumer: a block group moves as a unit, so a panel never
 * lands after its children (a file that errors at run time).
 *
 * See also blockGroupInLines, groupMembers, controlSpans, spansInLines.
 */
export function blockGroup(model, name) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.lines)) {
        return { firstLine: 0, lastLine: 0 };
    }
    return blockGroupInLines(model.lines, model.controls, name);
}

/**
 * GROUP = blockGroupInLines(LINES, CONTROLS, NAME) is blockGroup's content-reading core: the
 * same answer computed from LINES - the lines the replay holds at every apply - and the
 * control records CONTROLS, which decide who the descendants are. The group's members are
 * found by groupMembers, each member's block by spansInLines.
 *
 * See also blockGroup, groupMembers, spansInLines.
 */
export function blockGroupInLines(lines, controls, name) {
    const empty = { firstLine: 0, lastLine: 0 };
    if (!Array.isArray(lines) || !Array.isArray(controls)
            || typeof name !== 'string' || name === '') {
        return empty;
    }
    const members = groupMembers(controls, name);
    if (members.length === 0) return empty;
    const blocks = [];
    let first = 0;
    let last = 0;
    for (const member of members) {
        const found = spansInLines(lines, member);
        if (found.createLineCount !== 1 || found.blockStart === 0 || found.neighborLine > 0) return empty;
        blocks.push([found.blockStart, found.blockEnd]);
        if (first === 0 || found.blockStart < first) first = found.blockStart;
        if (found.blockEnd > last) last = found.blockEnd;
    }
    // the span must hold the members' blocks and the blank lines between them alone - a
    // creation block of another control inside the span would ride the move
    const owned = new Set();
    for (const [from, to] of blocks) {
        for (let n = from; n <= to; n += 1) owned.add(n);
    }
    for (let n = first; n <= last; n += 1) {
        if (owned.has(n)) continue;
        if (isBlankLine(lines[n - 1])) continue;
        return empty;
    }
    return { firstLine: first, lastLine: last };
}

/**
 * MEMBERS = groupMembers(CONTROLS, NAME) answers the control NAME's block group members as
 * the names themselves: NAME first, then its descendants, all in the records' order - the
 * file's creation sequence, the same growth loop the delete uses to build its set. An empty
 * array when the records do not hold NAME.
 *
 * See also blockGroupInLines.
 */
export function groupMembers(controls, name) {
    if (!Array.isArray(controls) || typeof name !== 'string' || name === '') return [];
    if (!controls.some((control) => control.name === name)) return [];
    const set = [name];
    let grew = true;
    while (grew) {
        grew = false;
        for (const control of controls) {
            if (!set.includes(control.name) && set.includes(control.parent)) {
                set.push(control.name);
                grew = true;
            }
        }
    }
    return set;
}

/**
 * { SOLE, SHARED } = solelyBoundMethods(MODEL, NAMES) splits the callback methods the controls
 * NAMES bind, by decision D2: SOLE lists the methods no control outside NAMES binds - they go
 * with the delete - and SHARED lists { method, survivor }, one entry per method a control
 * outside NAMES still binds, the first survivor in file order. A method in SHARED keeps - the
 * planner refuses nothing for it; the apply case and validateSave read SOLE only. The three
 * consumers - the planner in makeOp, the apply case in applyOps
 * and the intended model of validateSave - read the same rule here, once.
 *
 * See also controlSpans.
 */
export function solelyBoundMethods(model, names) {
    const sole = [];
    const shared = [];
    const set = Array.isArray(names) ? names.filter((name) => typeof name === 'string') : [];
    if (set.length === 0 || model === null || typeof model !== 'object'
            || !Array.isArray(model.controls)) {
        return { sole, shared };
    }
    const inSet = new Set(set);
    const binders = new Map();
    for (const control of model.controls) {
        if (!Array.isArray(control.callbacks)) continue;
        for (const callback of control.callbacks) {
            if (typeof callback.method !== 'string' || callback.method === '') continue;
            if (!binders.has(callback.method)) binders.set(callback.method, []);
            const list = binders.get(callback.method);
            if (!list.includes(control.name)) list.push(control.name);
        }
    }
    for (const [method, list] of binders) {
        const anyBinder = list.some((name) => inSet.has(name));
        if (!anyBinder) continue;
        const survivor = list.find((name) => !inSet.has(name));
        if (survivor === undefined) sole.push(method);
        else shared.push({ method, survivor });
    }
    return { sole, shared };
}

/**
 * SPANS = spansInLines(LINES, NAME) answers, by content alone, where the control NAME lives in
 * LINES: CREATELINE, the one line that creates it (0 when none); CREATELINECOUNT, how many
 * lines create it (the apply case refuses anything but one); DECLARATIONLINES, the lines above
 * createComponents whose code part is the name (a declaration, bare, typed or with its class
 * in a comment); BLOCKSTART and BLOCKEND, the creation block's first and last lines, the
 * comment lines directly above the creation line included and the blank line before them NOT;
 * BLANKBEFORE, whether that blank line is there, so a removal can take the unit. The block
 * never reaches past createComponents's matching end, so a method body's app.NAME reference
 * below cannot be mistaken for a line of the block.
 *
 * See also controlSpans.
 */
export function spansInLines(lines, name) {
    const answer = {
        createLine: 0,
        createLineCount: 0,
        declarationLines: [],
        blockStart: 0,
        blockEnd: 0,
        blankBefore: false,
        neighborLine: 0,
    };
    if (!Array.isArray(lines) || typeof name !== 'string' || name === '') return answer;
    const fn = createComponentsSpan(lines);
    if (fn === null) return answer;

    // the creation line, by content: app.NAME = and never app.NAME.Prop =. A multi-statement
    // line can carry the creation as its second statement (the two-creation line
    // `app.Btn = uibutton(app.Grid); app.Lbl = uilabel(app.Grid);`), and a statement can
    // continue across lines with `...` - including the corrupting shape where the continued
    // statement carries a second creation whose tail sits on the next physical line. So the
    // scan reads JOINED statements (logicalStatements below): the `...` continuations are
    // joined first, the way parseComponents joins them, and the JOINED text is then split
    // with matlabLex's splitStatements - the module's split, never re-implemented here. A
    // continued two-creation line becomes two statements and the neighbor scan fires below;
    // a single continued creation stays ONE statement, exactly as the reader sees it.
    // splitStatements' own rule (a continued line is one statement) is untouched: the join
    // is this consumer's.
    const creation = new RegExp(`^app\\.${escapeRegExpText(name)}[ \\t]*=[ \\t]*[^=]`);
    const statements = logicalStatements(lines, fn.start + 1, fn.end - 1);
    const creationLines = new Set();
    for (const statement of statements) {
        for (const part of statementParts(statement)) {
            if (creation.test(part.text.trim())) creationLines.add(part.line);
        }
    }
    answer.createLineCount = creationLines.size;
    if (creationLines.size > 0) {
        answer.createLine = Math.min(...creationLines);
    }
    if (answer.createLineCount !== 1) {
        answer.createLine = answer.createLineCount === 0 ? 0 : answer.createLine;
        return answer;
    }

    // the block: the comment lines directly above the creation line, then the control's run,
    // computed over the statement model (ruling C2): the creation's whole statement, then the
    // contiguous run of statements the control OWNS, each contributing ALL its physical
    // lines - a continued creation's property lines below its tail line belong to the run,
    // which the physical-line walk of the base stopped short of. A statement that is not
    // wholly the control's ends the run; when one of its parts IS the control's - a statement
    // sharing its line with the control - the line is a neighbor's to judge, the honesty the
    // structural consumers refuse on.
    let start = answer.createLine;
    while (start - 2 >= 0 && isCommentLine(lines[start - 2]) && blockMarkerOf(lines[start - 2]) === 'none') start -= 1;
    answer.blockStart = start;
    answer.blankBefore = start - 2 >= 0 && isBlankLine(lines[start - 2]);
    const lastLineOf = (statement) => statement.startLine
        + (statement.text.length - statement.text.replace(/\n/g, '').length);
    const ownedPartsOf = (statement) => statementParts(statement)
        .map((part) => ({ line: part.line, owned: ownedStatementOf(part.text.trim(), name) }));
    const creationAt = statements.findIndex((statement) =>
        statement.startLine <= answer.createLine && answer.createLine <= lastLineOf(statement));
    let end = creationAt >= 0 ? lastLineOf(statements[creationAt]) : answer.createLine;
    let mixed = creationAt >= 0
        ? ownedPartsOf(statements[creationAt]).find((part) => !part.owned) : undefined;
    for (let s = creationAt + 1; s >= 0 && s < statements.length; s += 1) {
        const parts = ownedPartsOf(statements[s]);
        if (parts.length === 0 || !parts.every((part) => part.owned)) {
            // a comment or a blank line (no parts) ends the run, as does another control's
            // own statement; a mixed statement is named for the neighbor scan below
            const unowned = parts.find((part) => !part.owned);
            if (parts.some((part) => part.owned) && unowned !== undefined) mixed = unowned;
            break;
        }
        end = lastLineOf(statements[s]);
    }
    answer.blockEnd = end;

    // the neighbor lines: a line of the block whose statements are not ALL the control's own
    // - another control's statement or an unowned statement shares the line the delete would
    // take out or the rename would rewrite. The structural consumers refuse on it
    // (makeDeleteControl, makeRenameControl, makeReparentControl, applyOps's replay net). The
    // same-control statements that share a line (the six calib Layout lines) are NOT
    // neighbors. The scan reads the JOINED statements (logicalStatements below), so a
    // statement continued with `...` that hides a neighbor's statement - the second creation
    // of a continued two-creation line, or an unowned if-head - names its line too. The scan
    // stays inside the block: a statement that STARTS beyond the block's end is another
    // control's own block line, never this delete's to judge.
    for (const statement of statements) {
        for (const part of statementParts(statement)) {
            if (part.line < answer.createLine || part.line > answer.blockEnd) continue;
            const text = part.text.trim();
            if (text !== '' && !ownedStatementOf(text, name)) {
                answer.neighborLine = part.line;
                break;
            }
        }
        if (answer.neighborLine > 0) break;
    }
    // the mixed statement the run's walk named: its non-owned part sits on the statement's
    // own line, the same honesty the scan above names for the parts inside the block
    if (answer.neighborLine === 0 && mixed !== undefined) {
        answer.neighborLine = mixed.line;
    }

    // the declarations: only a line of a properties block declares the name - the bare
    // name, the name with its class, or the name with an initializer. A statement of a
    // method that stands before createComponents (`Btn = 5;` in an early startupFcn) is
    // never a declaration, and a %{ %} block comment hides nothing (round 3, finding 1).
    // The blocks and sections track at the token level, strings blanked, so a one-line
    // block (`if true, x = 1; end`) in an earlier method balances on its own line and the
    // properties block that follows still tracks (review edge C2).
    const declared = new RegExp(`^${escapeRegExpText(name)}(?:\\s|;|=|$)`);
    const propStack = [];
    let propCommentDepth = 0;
    // the bracket depth carries across the physical lines of a continued statement,
    // exactly as createComponentsSpan carries it: an indexing `end` after a `...`
    // must never pop the tracker and misalign the properties block that follows
    let paren = 0;
    for (let n = 1; n < fn.start; n += 1) {
        const line = lines[n - 1];
        const role = blockMarkerOf(line);
        propCommentDepth = blockStep(propCommentDepth, line);
        if (role !== 'none' || propCommentDepth > 0) continue;
        const code = codePartOf(line).trim();
        if (code === '') continue;
        const toks = tokensOf(splitCode(line).code);
        let prev = '';
        for (let t = 0; t < toks.length; t += 1) {
            const tok = toks[t];
            if (tok === '(' || tok === '[' || tok === '{') paren += 1;
            else if (tok === ')' || tok === ']' || tok === '}') paren = Math.max(0, paren - 1);
            else if (paren === 0 && prev !== '.' && prev !== '@') {
                const isSection = tok === 'properties' || tok === 'methods'
                    || tok === 'events' || tok === 'enumeration';
                if (tok === 'end') propStack.pop();
                else if (isBlockOpener(tok) && (!isSection || propStack.length === 1)) {
                    propStack.push(tok);
                }
            }
            prev = tok;
        }
        if (propStack[propStack.length - 1] === 'properties' && declared.test(code)) {
            answer.declarationLines.push(n);
        }
    }
    return answer;
}

// ===========================================================================
// The lines FROM through TO, ascending, 1-based - an empty array when the range is empty.
function lineRange(from, to) {
    const lines = [];
    for (let n = from; n <= to; n += 1) lines.push(n);
    return lines;
}

// ===========================================================================
// The lines of the createComponents method: its function line and its matching end, found with
// the same light scan place.mjs uses for its anchors - the blocks open with their keyword as
// the line's first code word and close with an end as the first code word. The openers are the
// shared opener rule (matlabTokens isBlockOpener, spmd included), and the lines inside a
// %{ %} block comment are no code at all: the comment depth is the shared stepper's
// (matlabLex blockStep), the scanLine pattern the reader itself uses. Null when the file has
// no such method or its block never ends.
export function createComponentsSpan(lines) {
    // the start scan rides the shared block-comment stepper from the very first line, so a
    // fake `function createComponents` inside a %{ %} block comment is never chosen
    let start = -1;
    let commentDepth = 0;
    for (let i = 0; i < lines.length; i += 1) {
        const role = blockMarkerOf(lines[i]);
        commentDepth = blockStep(commentDepth, lines[i]);
        if (role !== 'none' || commentDepth > 0) continue;
        if (/^\s*function\s+createComponents\s*\(/.test(lines[i])) {
            start = i;
            break;
        }
    }
    if (start < 0) return null;
    let depth = 1;
    // the bracket depth carries across the physical lines of a continued statement, so an
    // indexing `end` after a `...` (values( ... / end);) is never a block close
    let paren = 0;
    for (let i = start + 1; i < lines.length; i += 1) {
        const role = blockMarkerOf(lines[i]);
        commentDepth = blockStep(commentDepth, lines[i]);
        if (role !== 'none' || commentDepth > 0) continue;
        // the tokens of the line's CODE, strings blanked: `x = 'end';` carries no closer,
        // an `end` inside brackets is an index and not a closer, and a one-line
        // `if true, x = 1; end` balances itself on the line it stands on (round 3)
        const toks = tokensOf(splitCode(lines[i]).code);
        for (let t = 0; t < toks.length; t += 1) {
            const tok = toks[t];
            if (tok === '(' || tok === '[' || tok === '{') paren += 1;
            else if (tok === ')' || tok === ']' || tok === '}') paren = Math.max(0, paren - 1);
            else if (paren === 0) {
                const prev = t > 0 ? toks[t - 1] : '';
                if (tok === 'end' && prev !== '.' && prev !== '@') {
                    depth -= 1;
                    if (depth === 0) return { start: start + 1, end: i + 1 };
                } else if (isBlockOpener(tok) && prev !== '.' && prev !== '@'
                        && tok !== 'properties' && tok !== 'methods'
                        && tok !== 'events' && tok !== 'enumeration') {
                    depth += 1;
                }
            }
        }
    }
    return null;
}

// ===========================================================================
// True when STATEMENT (trimmed, one part of matlabLex's split) belongs to the control NAME:
// its creation, an assignment to one of its properties or callbacks (app.Name.Prop = ...),
// or an axes-label statement the reader owns (title(app.Name, ...), xlabel and friends).
function ownedStatementOf(statement, name) {
    const n = escapeRegExpText(name);
    if (new RegExp(`^app\\.${n}[ \\t]*=[ \\t]*[^=]`).test(statement)) return true;
    if (new RegExp(`^app\\.${n}[ \\t]*\\.`).test(statement)) return true;
    return new RegExp(`^(?:title|xlabel|ylabel|zlabel)[ \\t]*\\([ \\t]*app\\.${n}[ \\t]*[,)]`).test(statement);
}

// ===========================================================================
// The first keyword of the line's code, or '' - place.mjs keeps its own copy of this.
function firstWordOf(line) {
    const t = codePartOf(line).trim();
    const hit = /^([A-Za-z]\w*)/.exec(t);
    return hit === null ? '' : hit[1];
}

// ===========================================================================
// The statements of the createComponents body, the `...` continuations JOINED: each entry is
// { startLine, text } - the first physical line of the statement and the statement's raw text
// (the continuation marks and the trailing comments left out, splitCode's own cut), the
// physical lines joined with a newline. The join is the way parseComponents joins a continued
// statement; the consumer's split below is always matlabLex's splitStatements, so a continued
// line that hides a second statement (a two-creation line) splits, while a single continued
// creation stays the one statement the reader sees.
function logicalStatements(lines, from, to) {
    const statements = [];
    // the block-comment state before FROM, then on every line: a %{ %} comment is no code,
    // so its lines are no statements - a commented-out creation inside is no second
    // creation (round 3, finding 8) - and the physical spans stay one line apart
    let commentDepth = 0;
    for (let i = 1; i < from; i += 1) commentDepth = blockStep(commentDepth, lines[i - 1]);
    let n = from;
    while (n <= to) {
        const role = blockMarkerOf(lines[n - 1]);
        commentDepth = blockStep(commentDepth, lines[n - 1]);
        if (role !== 'none' || commentDepth > 0) {
            statements.push({ startLine: n, text: '' });
            n += 1;
            continue;
        }
        const parts = [];
        let last = n - 1;
        let k = n;
        for (; k <= to; k += 1) {
            if (k > n) {
                const r = blockMarkerOf(lines[k - 1]);
                commentDepth = blockStep(commentDepth, lines[k - 1]);
                if (r !== 'none' || commentDepth > 0) {
                    parts.push('');
                    last = k;
                    continue;
                }
            }
            const split = splitCode(lines[k - 1]);
            parts.push(split.rawCode);
            last = k;
            if (!split.continued) break;
        }
        statements.push({ startLine: n, text: parts.join('\n') });
        n = last + 1;
    }
    return statements;
}

// ===========================================================================
// The parts of one joined statement: matlabLex's splitStatements over the JOINED text, each
// part with the physical line its text starts on - the newlines of the join counted back to
// the statement's first line. splitStatements' parts concatenate to the whole text, so the
// walk by length is exact.
function statementParts(statement) {
    const parts = [];
    let offset = 0;
    for (const text of splitStatements(statement.text)) {
        const joined = statement.text.slice(0, offset);
        const line = statement.startLine
            + (joined.length - joined.replace(/\n/g, '').length);
        parts.push({ text, line });
        offset += text.length;
    }
    return parts;
}

// ===========================================================================
// TEXT with every character a regular expression reads specially escaped.
function escapeRegExpText(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

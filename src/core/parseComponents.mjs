// The reader of an app class: no node: import, no DOM, and nothing of a file's text is ever
// evaluated - no eval, no Function. The text of a value is read by literalInfo.
import { literalInfo } from './literalInfo.mjs';

/**
 * MODEL = parseComponents(SRC) parses the app class that SRC describes - SRC is the Source
 * readAppSource returned - and answers a plain object with these fields:
 *
 *   src        the Source, unchanged.
 *   lines      string[]. One entry per line of the file, without the line endings. It is the
 *              very array SRC.lines holds, not a copy; the lines joined with src.terminators
 *              give src.text back, line for line.
 *   controls   an array, one entry per control that the file creates inside createComponents:
 *                name            the name of the component, as it is written after 'app.'.
 *                type            the constructor: 'uifigure', 'uilabel', ...
 *                parent          the name of the parent component, '' for the figure.
 *                createLine      the line of the creation statement.
 *                indent          the indentation of the creation line, so that a new line can
 *                                take it.
 *                args            array of the arguments of the creation call, the parent apart:
 *                                name, valueText, isLiteral, literal. A call that uses name and
 *                                value pairs gives the name of the argument, for example
 *                                'Visible' for uifigure('Visible', 'off'). A call that gives
 *                                its arguments by position, for example uibutton(app.Parent,
 *                                'push'), gives the text of the argument as the name when that
 *                                text is a literal string, so that the style of a button and the
 *                                type of an edit field can be found by name.
 *                props           array of the properties that were assigned to the control:
 *                                name, valueText, line, isLiteral, literal, assignmentCount.
 *                callbacks       array of the callback bindings: prop, method, line.
 *                gridPlaced      boolean. True when the control has a Layout.Row or a
 *                                Layout.Column.
 *                row, column     the numbers of the grid placement. A span is an array, for
 *                                example [1, 2]. NaN when the control has no placement.
 *   unowned    an array, one entry per statement inside createComponents that the tool does not
 *              own: line, endLine, text, kind and reason. The line and the endLine are the span
 *              of the statement, so that a statement over two lines is never split. The text is
 *              the text of the statement.
 *   axesLabels an array: control, kind, text and line of the title, xlabel, ylabel and zlabel
 *              calls.
 *   methods    an array: name, startLine, endLine and body of every method of the class except
 *              createComponents.
 *   problems   an array: line, kind and message of everything the reader had to report. The
 *              kinds are 'repeatedAssignment', 'unknownControl' and 'structure'.
 *
 * Only the statements inside createComponents are read as controls. A callback body holds lines
 * of the same shape - 'app.input_path_2d = uigetdir(...)' - and they are never read as a
 * control.
 *
 * A statement inside createComponents is one of five things:
 *   a creation    'app.Name = uilabel(app.Parent);' - the figure is the special form
 *                 'app.UIFigure = uifigure(''Visible'',''off'');'
 *   a property    'app.Name.Prop = value;' - only when the value is a literal.
 *   a callback    'app.Name.Prop = createCallbackFcn(app, @Method, true);'
 *   an axes label 'title(app.Name, ''text'')', and xlabel, ylabel, zlabel. It is shown on the
 *                 canvas and it is read-only.
 *   unowned       everything else.
 *
 * A property assignment whose value is not a literal - a variable, a call, an expression - is
 * unowned, and so is every statement that stands in a block (if, for, while, switch, try) of
 * createComponents. The icon and the centering of the window are therefore never touched: they
 * are unowned, with the reason that says why.
 *
 * A property that is assigned more than once keeps every assignment, each with its own line
 * number. assignmentCount says how many assignments there were and the last assignment is the
 * effective one, as when the app runs.
 *
 * The blocks are found with a balance count: function, if, for, while, switch, try and parfor
 * are counted against their end, so that a statement over two lines cannot move the boundary
 * of a block.
 *
 * Deviations from v1 (uid.parseComponents), the plan's conversions: a struct became a plain
 * object and each struct array an array of plain objects; lines is the Source's own array. The
 * Source already carries the lines, so the text is not split again and v1's splitLines and
 * joinWith have no port - a model's lines must be src.lines, not a copy. A cellstr became an
 * array of strings, a logical a boolean, and the literal value of a property or an argument is
 * the one literalInfo answers (a number, a string, an array of strings, an array of rows, a
 * boolean), where v1 kept the MATLAB value. NaN stays NaN.
 *
 * Nothing is ever evaluated here. The text of a value is handed to literalInfo, which parses it
 * without evaluating it.
 *
 * Errors:
 *   ParseFailed  the argument is not the object that readAppSource returned.
 *
 * See also readAppSource, literalInfo, serializeModel.
 */
export function parseComponents(src) {
    if (src === null || typeof src !== 'object' ||
            typeof src.text !== 'string' || !Array.isArray(src.terminators)) {
        throw Object.assign(
            new Error('The source must be the object that readAppSource returned.'),
            { code: 'ParseFailed' });
    }

    // --- the lines and the statements ------------------------------------------
    const lines = src.lines;
    const [code, rawCode, continued] = scanLines(lines);
    let stmts = statementsOf(code, rawCode, continued);
    let methodDepths;
    [stmts, methodDepths] = countBlocks(stmts);

    const model = { src, lines };

    const problems = [];
    const unowned = [];
    const axesLabels = [];

    // --- the methods of the class ----------------------------------------------
    const methodInfo = findMethods(stmts, methodDepths);
    let createIdx = -1;
    for (let m = 0; m < methodInfo.length; m += 1) {
        if (methodInfo[m].name === 'createComponents') {
            createIdx = m;
            break;
        }
    }

    // --- the statements of createComponents -------------------------------------
    const records = [];
    if (createIdx < 0) {
        addProblem(problems, 1, 'structure',
            'the file has no createComponents method, so it has no controls');
    } else {
        const createStmt = stmts[methodInfo[createIdx].stmtIndex];
        const bodyDepth = createStmt.depthAfter;
        for (const stmt of stmts) {
            if (stmt.firstLine <= createStmt.firstLine || stmt.lastLine >= createStmt.blockEnd) {
                continue;
            }
            const topLevel = stmt.depthBefore === bodyDepth;
            const rec = classifyStatement(stmt, topLevel);
            if (rec.kind === 'unowned') {
                // the span of the statement: the lines it covers, and the lines of the block
                // it opens
                const endLine = stmt.opens > 0 ? stmt.blockEnd : stmt.lastLine;
                unowned.push({
                    line: stmt.firstLine,
                    endLine,
                    text: statementText(lines, stmt.firstLine, endLine),
                    kind: rec.unownedKind,
                    reason: rec.reason,
                });
            } else if (rec.kind === 'axesLabel') {
                axesLabels.push({
                    control: rec.name,
                    kind: rec.propName,
                    text: rec.valueText,
                    line: stmt.firstLine,
                });
            } else {
                records.push(rec);
            }
        }
    }

    // --- the controls -----------------------------------------------------------
    const controls = [];
    for (const rec of records) {
        if (rec.kind !== 'creation') continue;
        controls.push({
            name: rec.name,
            type: rec.type,
            parent: rec.parent,
            createLine: rec.line,
            indent: /^[ \t]*/.exec(lines[rec.line - 1])[0],
            args: rec.args,
            props: emptyProps(),
            callbacks: emptyCallbacks(),
            gridPlaced: false,
            row: NaN,
            column: NaN,
        });
    }

    // --- the properties and the callbacks ---------------------------------------
    for (const rec of records) {
        if (rec.kind === 'property') {
            const idx = findControl(controls, rec.name);
            if (idx < 0) {
                addProblem(problems, rec.line, 'unknownControl',
                    `the line assigns the property ${rec.propName}, but the file does not create the control ${rec.name}`);
            } else {
                controls[idx].props.push({
                    name: rec.propName,
                    valueText: rec.valueText,
                    line: rec.line,
                    isLiteral: rec.isLiteral,
                    literal: rec.literal,
                    assignmentCount: 1,
                });
            }
        } else if (rec.kind === 'callback') {
            const idx = findControl(controls, rec.name);
            if (idx < 0) {
                addProblem(problems, rec.line, 'unknownControl',
                    `the line binds the callback ${rec.propName}, but the file does not create the control ${rec.name}`);
            } else {
                controls[idx].callbacks.push({
                    prop: rec.propName,
                    method: rec.method,
                    line: rec.line,
                });
            }
        }
    }

    // --- the number of assignments and the grid placement ------------------------
    for (const control of controls) {
        const props = control.props;
        const names = props.map((p) => p.name);
        for (const prop of props) {
            prop.assignmentCount = names.filter((name) => name === prop.name).length;
        }

        let row = NaN;
        let column = NaN;
        for (const prop of props) {
            if (prop.name === 'Layout.Row') row = gridNumber(prop);
            else if (prop.name === 'Layout.Column') column = gridNumber(prop);
        }
        control.row = row;
        control.column = column;
        // a span is an array, so the test cannot ask for a scalar
        control.gridPlaced = !allNaN([...toFlat(row), ...toFlat(column)]);
    }

    // --- the problems of a property that is assigned more than once --------------
    for (const control of controls) {
        const props = control.props;
        const names = props.map((p) => p.name);
        const uniqueNames = [...new Set(names)].sort();
        for (const name of uniqueNames) {
            const idx = [];
            for (let p = 0; p < props.length; p += 1) {
                if (names[p] === name) idx.push(p);
            }
            if (idx.length < 2) continue;
            const lastLine = Math.max(...idx.map((p) => props[p].line));
            addProblem(problems, props[idx[0]].line, 'repeatedAssignment',
                `the property ${name} of ${control.name} is assigned ${idx.length} times; the assignment at line ${lastLine} is the effective one`);
        }
    }

    // --- the methods ------------------------------------------------------------
    const methods = [];
    for (const info of methodInfo) {
        if (info.name === 'createComponents') continue;
        methods.push({
            name: info.name,
            startLine: info.firstLine,
            endLine: info.endLine,
            body: bodyLines(lines, info.firstLine, info.endLine),
        });
    }

    model.controls = controls;
    model.unowned = unowned;
    model.axesLabels = axesLabels;
    model.methods = methods;
    model.problems = problems;

    return model;
}

// ===========================================================================
// An empty property list, with the fields the model promises.
function emptyProps() {
    return [];
}

// ===========================================================================
// An empty callback list, with the fields the model promises.
function emptyCallbacks() {
    return [];
}

// ===========================================================================
// An empty argument list, with the fields the model promises.
function emptyArgs() {
    return [];
}

// ===========================================================================
// The number of the control called NAME, -1 when there is none.
function findControl(controls, name) {
    for (let c = 0; c < controls.length; c += 1) {
        if (controls[c].name === name) return c;
    }
    return -1;
}

// ===========================================================================
// The number of a Layout.Row or Layout.Column property.
//
// The last assignment is the effective one. A span is an array, for example [1, 2], and it is
// kept as it is. A value that is not a literal gives NaN, because the reader does not evaluate
// anything.
function gridNumber(prop) {
    let v = NaN;
    if (prop.isLiteral && (isNumericValue(prop.literal) || typeof prop.literal === 'boolean')) {
        v = toGridValue(prop.literal);
    }
    return v;
}

// ===========================================================================
// Add one note to the list of problems.
function addProblem(problems, line, kind, message) {
    problems.push({ line, kind, message });
}

// ===========================================================================
// The text of a statement, the lines joined with a newline.
function statementText(lines, firstLine, endLine) {
    if (endLine <= firstLine) return lines[firstLine - 1];
    return lines.slice(firstLine - 1, endLine).join('\n');
}

// ===========================================================================
// The lines of a method body, without the function line and the end.
//
// The empty body of an empty method is an empty array.
function bodyLines(lines, firstLine, endLine) {
    if (endLine - 1 < firstLine + 1) return [];
    return lines.slice(firstLine, endLine - 1);
}

// ===========================================================================
// Strip the comments from every line and mark the continuations.
//
// code[k]       the line without its comments and with the content of its strings blanked out.
//               The keywords of the line are visible here and nothing that is inside a string
//               is.
// rawCode[k]    the same line, but with the strings as they are written in the file: a doubled
//               quote stays a doubled quote.
// continued[k]  true when the line ends with a continuation, so that the next line belongs to
//               the same statement.
function scanLines(lines) {
    const n = lines.length;
    const code = new Array(n);
    const rawCode = new Array(n);
    const continued = new Array(n);
    let inBlock = false;
    for (let k = 0; k < n; k += 1) {
        const [c, r, cont, block] = scanLine(lines[k], inBlock);
        code[k] = c;
        rawCode[k] = r;
        continued[k] = cont;
        inBlock = block;
    }
    return [code, rawCode, continued];
}

// ===========================================================================
// Strip the comments from one line.
function scanLine(line, inBlock) {
    let code = '';
    let rawCode = '';
    let cont = false;
    if (inBlock) {
        const hit = line.indexOf('%}');
        if (hit < 0) return [code, rawCode, cont, inBlock];
        inBlock = false;
        line = line.slice(hit + 2);
    }
    if (line.trim().startsWith('%{')) {
        inBlock = true;
        return [code, rawCode, cont, inBlock];
    }
    const n = line.length;
    let k = 0;
    while (k < n) {
        const c = line[k];
        if (c === '%') break;
        if (c === '.' && k + 2 < n && line[k + 1] === '.' && line[k + 2] === '.') {
            cont = true;
            break;
        }
        if (c === "'") {
            if (isTransposeChar(lastSignificant(code))) {
                code += c;
                rawCode += c;
                k += 1;
                continue;
            }
            const [blank, full, next, closed] = readStringLiteral(line, k);
            code += `'${blank}'`;
            rawCode += `'${full}'`;
            k = next;
            if (!closed) break;
            continue;
        }
        code += c;
        rawCode += c;
        k += 1;
    }
    return [code, rawCode, cont, inBlock];
}

// ===========================================================================
// Read the string that starts at START of LINE.
//
// The content of the string comes back twice: once blanked out, so that the keywords inside a
// string cannot be seen, and once as it is written in the file. A doubled quote stays a doubled
// quote in the raw text: the file says 'it''s' and the raw text has to say it too.
function readStringLiteral(line, start) {
    let blank = '';
    let full = '';
    let closed = false;
    const n = line.length;
    let k = start + 1;
    while (k < n) {
        const c = line[k];
        if (c === "'") {
            if (k + 1 < n && line[k + 1] === "'") {
                blank += ' ';
                full += "''";
                k += 2;
                continue;
            }
            k += 1;
            closed = true;
            break;
        }
        blank += ' ';
        full += c;
        k += 1;
    }
    return [blank, full, k, closed];
}

// ===========================================================================
// True when a quote after C is a transpose and not a string.
function isTransposeChar(c) {
    if (c === '' || c === undefined) return false;
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c === '_' || c === ')' || c === ']' ||
        c === '}' || c === '.' || c === "'";
}

// ===========================================================================
// The last character of TEXT that is not a space.
function lastSignificant(text) {
    for (let k = text.length - 1; k >= 0; k -= 1) {
        if (!isSpaceChar(text[k])) return text[k];
    }
    return '';
}

// ===========================================================================
// True when C is a space or a tab.
function isSpaceChar(c) {
    return c === ' ' || c === '\t';
}

// ===========================================================================
// Group the lines of the file into statements.
//
// A statement is a line that carries code, together with the lines that continue it. A line
// that carries nothing but a comment or a space is not a statement of its own.
function statementsOf(code, rawCode, continued) {
    const n = code.length;
    const stmts = [];
    let k = 0;
    while (k < n) {
        if (code[k].trim() === '') {
            k += 1;
            continue;
        }
        const first = k + 1;
        const parts = [];
        const rawParts = [];
        while (k < n) {
            parts.push(code[k]);
            rawParts.push(rawCode[k]);
            if (continued[k]) {
                k += 1;
                continue;
            }
            break;
        }
        const last = Math.min(k + 1, n);
        stmts.push({ firstLine: first, lastLine: last, code: joinParts(parts), raw: joinParts(rawParts) });
        k = last;
    }
    return stmts;
}

// ===========================================================================
// Join the parts of a statement with a space.
function joinParts(parts) {
    return parts.join(' ');
}

// ===========================================================================
// Count the blocks of every statement and give the depth.
//
// The openers are function, if, for, parfor, while, switch and try, and at the level of the
// class classdef, properties, methods, events and enumeration. They are counted against their
// end, so that a statement over two lines cannot move the boundary of a block.
//
// methodDepths holds the depths of the methods blocks of the class. A method of the class is a
// function that stands directly in one of them.
//
// blockEnd is the last line of the block that a statement opens. It is the statement's own last
// line when it opens no block.
function countBlocks(stmts) {
    let depth = 0;
    const methodDepths = [];
    for (const stmt of stmts) {
        stmt.depthBefore = depth;
        const [nOpen, nEnd] = countBlockKeywords(stmt.code);
        stmt.opens = nOpen;
        stmt.ends = nEnd;
        depth = depth - nEnd + nOpen;
        stmt.depthAfter = depth;
        if (firstToken(stmt.code) === 'methods') methodDepths.push(stmt.depthAfter);
    }
    for (let s = 0; s < stmts.length; s += 1) {
        stmts[s].blockEnd = stmts[s].lastLine;
        if (stmts[s].opens > 0) {
            for (let t = s; t < stmts.length; t += 1) {
                if (stmts[t].depthAfter === stmts[s].depthBefore) {
                    stmts[s].blockEnd = stmts[t].lastLine;
                    break;
                }
            }
        }
    }
    return [stmts, methodDepths];
}

// ===========================================================================
// Count the block openers and the ends in CODE.
//
// An 'end' inside parentheses is an index and not the end of a block, so the depth of the
// brackets is counted as well.
function countBlockKeywords(code) {
    const tokens = tokensOf(code);
    let nOpen = 0;
    let nEnd = 0;
    let depth = 0;
    let prev = '';
    for (const tok of tokens) {
        if (tok === '(' || tok === '[' || tok === '{') {
            depth += 1;
        } else if (tok === ')' || tok === ']' || tok === '}') {
            depth -= 1;
        } else if (depth === 0) {
            if (isBlockOpener(tok) && prev !== '.' && prev !== '@') {
                nOpen += 1;
            } else if (tok === 'end') {
                nEnd += 1;
            }
        }
        prev = tok;
    }
    return [nOpen, nEnd];
}

// ===========================================================================
// True when the token opens a block.
function isBlockOpener(tok) {
    const openers = ['classdef', 'properties', 'methods', 'events', 'enumeration',
        'function', 'if', 'for', 'parfor', 'while', 'switch', 'try'];
    return openers.includes(tok);
}

// ===========================================================================
// Split CODE into words and single characters.
function tokensOf(code) {
    const tokens = [];
    let k = 0;
    const n = code.length;
    while (k < n) {
        const c = code[k];
        if (isSpaceChar(c)) {
            k += 1;
            continue;
        }
        if (isIdentChar(c)) {
            let j = k;
            while (j < n && isIdentChar(code[j])) j += 1;
            tokens.push(code.slice(k, j));
            k = j;
        } else {
            tokens.push(c);
            k += 1;
        }
    }
    return tokens;
}

// ===========================================================================
// True when C may be part of a MATLAB identifier.
function isIdentChar(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c === '_';
}

// ===========================================================================
// The first word of CODE, '' when there is none.
function firstToken(code) {
    const tokens = tokensOf(code);
    return tokens.length > 0 ? tokens[0] : '';
}

// ===========================================================================
// The name of the function that CODE starts with.
function functionName(code) {
    const tokens = tokensOf(code);
    if (tokens.length === 0 || tokens[0] !== 'function') return '';
    let open = -1;
    for (let t = 1; t < tokens.length; t += 1) {
        if (tokens[t] === '(') {
            open = t;
            break;
        }
    }
    if (open < 1) return '';
    return tokens[open - 1];
}

// ===========================================================================
// The methods of the class, with their first and their last line.
function findMethods(stmts, methodDepths) {
    const methodInfo = [];
    for (let s = 0; s < stmts.length; s += 1) {
        if (firstToken(stmts[s].code) !== 'function') continue;
        if (!methodDepths.includes(stmts[s].depthBefore)) continue;   // a nested function is not a method
        const name = functionName(stmts[s].code);
        if (name === '') continue;
        let endLine = stmts[s].lastLine;
        for (let t = s; t < stmts.length; t += 1) {
            if (stmts[t].depthAfter === stmts[s].depthBefore) {
                endLine = stmts[t].lastLine;
                break;
            }
        }
        methodInfo.push({
            name,
            firstLine: stmts[s].firstLine,
            endLine,
            stmtIndex: s,
        });
    }
    return methodInfo;
}

// ===========================================================================
// Say what one statement inside createComponents is.
//
// The kinds are 'creation', 'property', 'callback', 'axesLabel' and 'unowned'. A statement that
// is not owned carries the kind of unowned it is ('notLiteral', 'nested', 'block' or
// 'statement') and the reason.
//
// A property is owned only when its value is a literal, and a statement that stands in a block
// of createComponents is never owned.
function classifyStatement(stmt, topLevel) {
    const rec = {
        kind: 'unowned',
        name: '',
        type: '',
        parent: '',
        propName: '',
        valueText: '',
        method: '',
        line: stmt.firstLine,
        endLine: stmt.lastLine,
        args: emptyArgs(),
        isLiteral: false,
        literal: [],
        unownedKind: 'statement',
        reason: 'the statement is not a control, a property or a callback',
    };

    const code = stmt.code;
    const raw = stmt.raw;

    // --- an axes label ----------------------------------------------------------
    const label = /^\s*(title|xlabel|ylabel|zlabel)\s*\(/.exec(code);
    if (label !== null) {
        const args = callArguments(raw);
        if (args.length >= 2) {
            const parent = /^\s*app\.([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(args[0]);
            if (parent !== null) {
                rec.kind = 'axesLabel';
                rec.name = parent[1];
                rec.propName = label[1];
                rec.valueText = axesText(args[1]);
                return rec;
            }
        }
    }

    // --- an assignment? ---------------------------------------------------------
    let [lhs, rhs, has] = splitAssignment(raw);
    if (!has) {
        if (!topLevel) {
            rec.unownedKind = 'nested';
            rec.reason = 'the statement is inside a block of createComponents';
        }
        return rec;
    }
    lhs = lhs.trim();
    rhs = rhs.trim();
    if (lhs === '' || rhs === '') return rec;

    // --- a creation --------------------------------------------------------------
    const call = /^([A-Za-z][A-Za-z0-9_]*)\s*\(/.exec(rhs);
    if (call !== null && call[1].startsWith('ui')) {
        const target = /^app\.([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(lhs);
        if (target !== null) {
            let parentName = '';
            const args = callArguments(rhs);
            if (args.length > 0) {
                const parent = /^\s*app\.([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(args[0]);
                if (parent !== null) parentName = parent[1];
            }
            let isFigure = false;
            if (parentName !== '') {
                isFigure = false;
            } else if (call[1] === 'uifigure' && target[1] === 'UIFigure') {
                // the figure is the special form of the App Designer style
                isFigure = true;
            }
            if (parentName !== '' || isFigure) {
                if (!topLevel) {
                    rec.unownedKind = 'nested';
                    rec.reason = 'the statement is inside a block of createComponents';
                    return rec;
                }
                rec.kind = 'creation';
                rec.name = target[1];
                rec.type = call[1];
                rec.parent = parentName;
                rec.args = creationArgs(rhs, parentName !== '');
                return rec;
            }
        }
    }

    // --- a property or a callback ------------------------------------------------
    const prop = /^app\.([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)?)\s*$/.exec(lhs);
    if (prop === null) {
        if (!topLevel) {
            rec.unownedKind = 'nested';
            rec.reason = 'the statement is inside a block of createComponents';
        }
        return rec;
    }
    rec.name = prop[1];
    rec.propName = prop[2];
    rec.valueText = stripSemicolon(rhs);

    if (/^createCallbackFcn\s*\(/.test(rhs)) {
        rec.kind = 'callback';
        const method = /@([A-Za-z][A-Za-z0-9_]*)/.exec(rhs);
        if (method !== null) rec.method = method[1];
        if (!topLevel) {
            rec.kind = 'unowned';
            rec.unownedKind = 'nested';
            rec.reason = 'the statement is inside a block of createComponents';
        }
        return rec;
    }

    // --- a property: owned only when the value is a literal ----------------------
    const info = literalInfo(rec.valueText);
    rec.isLiteral = info.isLiteral;
    rec.literal = info.value;
    if (!info.isLiteral) {
        // the icon and the centering of the window are like this: they are kept as they are
        // and never rewritten
        rec.unownedKind = 'notLiteral';
        rec.reason = info.reason;
        return rec;
    }
    if (!topLevel) {
        rec.unownedKind = 'nested';
        rec.reason = 'the statement is inside a block of createComponents';
        return rec;
    }
    rec.kind = 'property';
    return rec;
}

// ===========================================================================
// The text of an axes label.
//
// The text of the label is the value of the argument when it is a literal string, and the text
// of the file when it is not.
function axesText(argument) {
    let text = stripSemicolon(argument.trim());
    const info = literalInfo(text);
    if (info.isLiteral && typeof info.value === 'string') text = info.value;
    return text;
}

// ===========================================================================
// The arguments of a creation call, the parent apart.
//
// A call that uses name and value pairs gives the name of the argument and the text of its
// value. A call that gives its arguments by position gives the text of the argument as the
// name, when that text is a literal string: the style of a uibutton and the type of a
// uieditfield are found by that name.
function creationArgs(call, hasParent) {
    const args = emptyArgs();
    const parts = callArguments(call);
    if (hasParent && parts.length > 0) parts.shift();
    if (parts.length === 0) return args;
    const isPairs = (parts.length % 2 === 0) && isLiteralString(parts[0]);
    // a while loop and not a for loop: in a for loop the value of the loop variable is set again
    // at every step, so the step could not be made
    let k = 0;
    while (k < parts.length) {
        let name;
        let valueText;
        if (isPairs) {
            name = literalName(parts[k]);
            valueText = '';
            if (k < parts.length - 1) valueText = stripSemicolon(parts[k + 1].trim());
            k += 2;
        } else {
            name = literalName(parts[k]);
            valueText = stripSemicolon(parts[k].trim());
            k += 1;
        }
        const info = literalInfo(valueText);
        args.push({
            name,
            valueText,
            isLiteral: info.isLiteral,
            literal: info.value,
        });
    }
    return args;
}

// ===========================================================================
// The text of an argument when it is a literal string.
//
// The name of a named argument is the name itself, without the quotes. An argument that is
// given by position has no name of its own, so it takes the text of its value: the style of a
// uibutton and the type of a uieditfield are found by that name.
function literalName(text) {
    let name = '';
    text = text.trim();
    if (text === '' || text[0] !== "'") return name;
    const info = literalInfo(text);
    if (info.isLiteral && typeof info.value === 'string') name = info.value;
    return name;
}

// ===========================================================================
// True when TEXT is a quoted string.
function isLiteralString(text) {
    text = text.trim();
    return text !== '' && text[0] === "'";
}

// ===========================================================================
// Take the semicolon off the end of a value.
function stripSemicolon(text) {
    text = text.trim();
    if (text !== '' && text.endsWith(';')) text = text.slice(0, -1).trim();
    return text;
}

// ===========================================================================
// Split TEXT at the first '=' that is not part of an operator.
//
// A quote that follows a name is a transpose and not the start of a string, and an '=' inside
// brackets belongs to the brackets. The operators ==, <=, >=, ~= and != are not an assignment.
function splitAssignment(text) {
    let lhs = '';
    let rhs = '';
    let ok = false;
    const n = text.length;
    let k = 0;
    let depth = 0;
    let inString = false;
    while (k < n) {
        const c = text[k];
        if (inString) {
            if (c === "'") {
                if (k + 1 < n && text[k + 1] === "'") {
                    k += 2;
                    continue;
                }
                inString = false;
            }
            k += 1;
            continue;
        }
        if (c === "'") {
            if (!isTransposeChar(lastSignificant(text.slice(0, k)))) inString = true;
            k += 1;
            continue;
        }
        if (c === '(' || c === '[' || c === '{') {
            depth += 1;
        } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
        } else if (c === '=' && depth === 0) {
            const prev = lastSignificant(text.slice(0, k));
            const nextIsEqual = (k + 1 < n) && (text[k + 1] === '=');
            if (nextIsEqual || prev === '=' || prev === '<' || prev === '>' || prev === '~' || prev === '!') {
                k += 1;
                continue;
            }
            lhs = text.slice(0, k);
            rhs = text.slice(k + 1);
            ok = true;
            return [lhs, rhs, ok];
        }
        k += 1;
    }
    return [lhs, rhs, ok];
}

// ===========================================================================
// The arguments of the call that TEXT holds.
//
// The text is a call, for example 'uilabel(app.Tab1)'. The arguments are split at the commas
// that are not inside brackets and not inside a string.
function callArguments(text) {
    const open = text.indexOf('(');
    if (open < 0) return [];
    const n = text.length;
    let depth = 0;
    let inString = false;
    let close = n - 1;
    let k = open;
    while (k < n) {
        const c = text[k];
        if (inString) {
            if (c === "'") {
                if (k + 1 < n && text[k + 1] === "'") {
                    k += 2;
                    continue;
                }
                inString = false;
            }
            k += 1;
            continue;
        }
        if (c === "'") {
            if (!isTransposeChar(lastSignificant(text.slice(0, k)))) inString = true;
            k += 1;
            continue;
        }
        if (c === '(' || c === '[' || c === '{') {
            depth += 1;
        } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
            if (depth === 0) {
                close = k;
                break;
            }
        }
        k += 1;
    }
    if (close <= open) return [];
    return splitTopLevel(text.slice(open + 1, close));
}

// ===========================================================================
// Split TEXT at the commas that are not inside brackets.
function splitTopLevel(text) {
    const parts = [];
    if (text.trim() === '') return parts;
    const n = text.length;
    let depth = 0;
    let inString = false;
    let start = 0;
    let k = 0;
    while (k < n) {
        const c = text[k];
        if (inString) {
            if (c === "'") {
                if (k + 1 < n && text[k + 1] === "'") {
                    k += 2;
                    continue;
                }
                inString = false;
            }
            k += 1;
            continue;
        }
        if (c === "'") {
            if (!isTransposeChar(lastSignificant(text.slice(start, k)))) inString = true;
            k += 1;
            continue;
        }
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
// True when VALUE is a number or an array of rows of numbers.
function isNumericValue(value) {
    if (typeof value === 'number') return true;
    if (!Array.isArray(value)) return false;
    return value.every((row) => Array.isArray(row) && row.every((x) => typeof x === 'number'));
}

// ===========================================================================
// The value of a grid placement, as MATLAB's double() answers it.
function toGridValue(value) {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') return value;
    if (value.length === 1) return value[0].length === 1 ? value[0][0] : value[0];
    return value;
}

// ===========================================================================
// The numbers of a value, as a flat array, for the all-NaN test.
function toFlat(value) {
    if (typeof value === 'number') return [value];
    if (!Array.isArray(value)) return [];
    return value.flat();
}

// ===========================================================================
// True when every number of VALUES is NaN.
function allNaN(values) {
    return values.every((x) => Number.isNaN(x));
}

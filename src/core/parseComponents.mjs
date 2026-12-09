// The reader of an app class: no node: import, no DOM, and nothing of a file's text is ever
// evaluated - no eval, no Function. The text of a value is read by literalInfo, and the size
// list of a grid row or column by sizeListLiteral.
import { literalInfo } from './literalInfo.mjs';
import { anonymousNameOf } from './anonymousControls.mjs';
import { sizeListLiteral, assignedValueText } from './rectsOf.mjs';
import { factoryTemplatesOf, instantiateFactory } from './factoryTemplates.mjs';
import { tokensOf, isBlockOpener } from './matlabTokens.mjs';
import { blockMarkerOf, blockStep, isIdentChar, lastSignificant, splitCode, splitStatements, splitTopLevel, stringStep, withoutSemicolon } from './matlabLex.mjs';

/**
 * MODEL = parseComponents(SRC) parses the app class that SRC describes - SRC is the Source
 * readAppSource returned - and answers a plain object with these fields:
 *
 *   src        the Source, unchanged.
 *   lines      string[]. One entry per line of the file, without the line endings. It is the
 *              very array SRC.lines holds, not a copy; the lines joined with src.terminators
 *              give src.text back, line for line.
 *   controls   an array, one entry per control that the file creates inside createComponents:
 *                name            the name of the component, as it is written after 'app.' -
 *                                or the synthetic name of a local variable's container, '$'
 *                                plus the variable ('$gMain'), then '$2', '$3' and so on
 *                                when the variable is assigned again ('$gMain$2').
 *                type            the constructor: 'uifigure', 'uilabel', ...
 *                parent          the name of the parent component, '' for the figure. A parent
 *                                may be a synthetic name.
 *                createLine      the line of the creation statement.
 *                indent          the indentation of the creation line, so that a new line can
 *                                take it.
 *                args            array of the arguments of the creation call, the parent apart:
 *                                name, valueText, isLiteral, literal, paired. A call that uses
 *                                name and value pairs gives the name of the argument, for example
 *                                'Visible' for uifigure('Visible', 'off'), and paired is true.
 *                                A call that gives its arguments by position, for example
 *                                uibutton(app.Parent, 'push'), gives the text of the argument as
 *                                the name when that text is a literal string, so that the style
 *                                of a button and the type of an edit field can be found by name,
 *                                and paired is false.
 *                props           array of the properties that were assigned to the control:
 *                                name, valueText, line, isLiteral, literal, assignmentCount.
 *                callbacks       array of the callback bindings: prop, method, line.
 *                gridPlaced      boolean. True when the control has a Layout.Row or a
 *                                Layout.Column.
 *                autoPlaced      boolean. True when the parent of the control names a
 *                                uigridlayout that the model holds (a synthetic name
 *                                included) and the file assigns the control no Layout.Row
 *                                line and no Layout.Column line, literal or not. MATLAB
 *                                places such a child into the next free cell; the model
 *                                stores the file fact only, and row and column stay NaN
 *                                for that control. A partial child (one of the two lines,
 *                                not both) is not autoPlaced.
 *                row, column     the numbers of the grid placement. A span is an array, for
 *                                example [1, 2]. NaN when the control has no placement.
 *                gridSize        null, or the [m, n] size matrix of a uigridlayout creation -
 *                                two integers of 1 or more, the first argument after the parent.
 *                                The matrix is never one of args.
 *   unowned    an array, one entry per statement inside createComponents that the tool does not
 *              own: line, endLine, text, kind and reason. The line and the endLine are the span
 *              of the statement, so that a statement over two lines is never split. The text is
 *              the text of the statement. The kinds are 'notLiteral', 'nested', 'block',
 *              'statement', 'unassignedCreation' - a ui call that nothing is assigned to - and
 *              'unresolvedParent' - a creation whose parent is neither an app property nor a
 *              tracked variable. An entry about a local variable's property may carry control,
 *              the synthetic name of the control the assignment would have gone to; the
 *              app-bound entries carry no control.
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
 *                 'app.UIFigure = uifigure(''Visible'',''off'');' - or 'var = ui...(...)',
 *                 which names a local variable's container.
 *   a property    'app.Name.Prop = value;' - only when the value is a literal. The property of
 *                 a tracked local variable, 'var.Prop = value;', is one too.
 *   a callback    'app.Name.Prop = createCallbackFcn(app, @Method, true);'
 *   an axes label 'title(app.Name, ''text'')', and xlabel, ylabel, zlabel. It is shown on the
 *                 canvas and it is read-only. The axes may be a tracked local variable.
 *   unowned       everything else: a ui call that nothing is assigned to, a creation whose
 *                 parent is neither an app property nor a tracked variable, a statement in a
 *                 block, a property whose value is not a literal.
 *
 * A property assignment whose value is not a literal - a variable, a call, an expression - is
 * unowned, and so is every statement that stands in a block (if, for, while, switch, try) of
 * createComponents. The icon and the centering of the window are therefore never touched: they
 * are unowned, with the reason that says why.
 *
 * A creation that a local variable receives - 'gMain = uigridlayout(mainTab, [3 2]);' - is a
 * control of the model too: its name is synthetic, '$' plus the variable ('$gMain'), and the
 * variable's next accepted creation counts one more ('$gMain$2', then '$gMain$3'). The scan
 * owns a map from the variable name to its latest synthetic name: classifyStatement reads the
 * map and never writes it, and the createComponents loop sets the map to a creation's name
 * after it accepts the creation. A property of the variable - 'gMain.RowHeight = {25,
 * ''1x''};' - and its callback bind to the control the map names now, so a rebind moves the
 * later properties to the later container. A parent that is a bare tracked variable - 'b =
 * uibutton(g);' - resolves to the same synthetic name. The synthetic names are the model's
 * own: a saved line is written with the file's own left-hand side, which fileTokenOf answers.
 * The name '$root' is a row's name and is never written into parent or name.
 *
 * For RowHeight and ColumnWidth alone, a cell that mixes numbers and strings - {25, ''1x''} -
 * is an owned literal property, read by sizeListLiteral after literalInfo refused the text.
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
 * See also readAppSource, literalInfo, sizeListLiteral, serializeModel, fileTokenOf.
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
    // the methods list the classifier consults: it is collected BEFORE createComponents's
    // body is classified, so the factory-RHS shape can bound itself on the class's own
    // method names (the factory-RHS slice, ruling Q2 - one collection, never a second scan)
    const methodNames = new Set(methodInfo.map((info) => info.name));
    // the conservative factory templates (the factory-DISPLAY slice, ruling Q1): ONE analyzer
    // over the statements and the method information this scan already collected - no second
    // method scan and no second locals map. A method whose body leaves the supported subset
    // is absent from the map, and its calls keep the base behavior exactly.
    const factoryTemplates = factoryTemplatesOf(stmts, methodInfo);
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
        // the local variables of createComponents: the map holds each variable's latest
        // synthetic name, and classifyStatement reads it without ever writing it
        const locals = new Map();
        for (const stmt of stmts) {
            if (stmt.firstLine <= createStmt.firstLine || stmt.lastLine >= createStmt.blockEnd) {
                continue;
            }
            const topLevel = stmt.depthBefore === bodyDepth;
            // A line may hold several statements: the top-level ';' split of matlabLex
            // answers the parts. The line joins the owned world only when EVERY part is an
            // owned shape - each part lands its props, all sharing the line number; a line
            // with ANY unownable part stays ONE unowned entry, classified as a whole, so
            // its span, its text and the unowned count stay what the base reader kept.
            const codeParts = splitStatements(stmt.code);
            let recs = null;
            if (codeParts.length > 1) {
                // each part's value reads the file's TRUE text: the raw scan is its own
                // splitStatements pass - never code's offsets, for a doubled quote makes
                // code and raw diverge in length. Both scans are string-aware, so the
                // parts come back in the same order; a count that disagrees leaves the
                // line to the whole-statement fallback below.
                const rawParts = splitStatements(stmt.raw);
                if (rawParts.length === codeParts.length) {
                    // the parts classify SEQUENTIALLY against a tentative locals map: a
                    // part's local creation is the next part's parent now. The updates
                    // commit only when EVERY part is owned; a line with any unownable part
                    // demotes the whole line, the tentative map is discarded and the
                    // whole-statement fallback below sees the map as the line found it.
                    const tentative = new Map(locals);
                    recs = codeParts.map((part, i) => {
                        const rec = classifyStatement(
                            { firstLine: stmt.firstLine, lastLine: stmt.lastLine, code: part.trim(), raw: rawParts[i].trim() },
                            topLevel, tentative, methodNames, factoryTemplates);
                        if ((rec.kind === 'creation' || rec.kind === 'factory') && rec.localVar !== '') {
                            tentative.set(rec.localVar, rec.name);
                        }
                        return rec;
                    });
                    if (recs.every((rec) => rec.kind !== 'unowned')
                            // the same-line uniqueness of the reserved names (ruling Q2): a
                            // line owns at most ONE anonymous creation - two anonymous parts
                            // would both claim `$anonymous@<line>`, and at most ONE factory
                            // expansion - two factory parts would both claim the same
                            // `$factory@<line>$<method>` identities. Either way the whole
                            // line demotes to ONE unowned entry under the fallback.
                            && recs.filter((rec) => rec.kind === 'creation' && rec.anonymous).length <= 1
                            && recs.filter((rec) => rec.kind === 'factory').length <= 1) {
                        for (const [name, held] of tentative) locals.set(name, held);
                    } else {
                        recs = null;
                    }
                }
            }
            if (recs === null) recs = [classifyStatement(stmt, topLevel, locals, methodNames, factoryTemplates)];
            for (const rec of recs) {
                if (rec.kind === 'unowned') {
                    // the span of the statement: the lines it covers, and the lines of the block
                    // it opens
                    const endLine = stmt.opens > 0 ? stmt.blockEnd : stmt.lastLine;
                    const entry = {
                        line: stmt.firstLine,
                        endLine,
                        text: statementText(lines, stmt.firstLine, endLine),
                        kind: rec.unownedKind,
                        reason: rec.reason,
                    };
                    // a statement of a local variable names the control it would have gone to;
                    // the app-bound entries carry no control
                    if (rec.control !== '') entry.control = rec.control;
                    unowned.push(entry);
                } else if (rec.kind === 'axesLabel') {
                    axesLabels.push({
                        control: rec.name,
                        kind: rec.propName,
                        text: rec.valueText,
                        line: stmt.firstLine,
                    });
                } else if (rec.kind === 'factory') {
                    // a supported factory call arrives as ONE internal record whose
                    // creations are ordinary creation records (ruling Q2): the scan
                    // flattens them into the stream here, so every downstream consumer
                    // sees ordinary creations with factory provenance and nothing else.
                    // The assigned output's name and local stay on the factory record for
                    // the existing tentative/sequential locals update.
                    for (const creation of rec.creations) records.push(creation);
                    if (rec.localVar !== '') locals.set(rec.localVar, rec.name);
                } else {
                    records.push(rec);
                    // a local creation names its variable's container: the later properties of
                    // the variable bind to it
                    if (rec.kind === 'creation' && rec.localVar !== '') {
                        locals.set(rec.localVar, rec.name);
                    }
                }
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
            gridSize: rec.gridSize,
            ...(rec.factory !== undefined ? { factory: rec.factory } : {}),
            ...(rec.anonymous === true ? { anonymous: true } : {}),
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
        // a derived creation argument (the factory-DISPLAY slice, ruling Q3) carries the
        // placement at the call line: it fills the cell only where no real property stands,
        // so a real later assignment keeps winning exactly as the effective-assignment rule goes
        const hasPropRow = !Number.isNaN(row);
        const hasPropCol = !Number.isNaN(column);
        for (const arg of Array.isArray(control.args) ? control.args : []) {
            if (arg.paired !== true || arg.derived !== true || !arg.isLiteral) continue;
            if (arg.name === 'Layout.Row' && !hasPropRow) row = gridNumber(arg);
            else if (arg.name === 'Layout.Column' && !hasPropCol) column = gridNumber(arg);
        }
        control.row = row;
        control.column = column;
        // a span is an array, so the test cannot ask for a scalar
        control.gridPlaced = !allNaN([...toFlat(row), ...toFlat(column)]);
        // every control exists by now, so the parent lookup and the unowned scan see the
        // whole model
        control.autoPlaced = autoPlacedOf(controls, unowned, control);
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
// TOKEN = fileTokenOf(CONTROLNAME) answers the left-hand side a saved line writes for the
// control named CONTROLNAME: 'app.UIFigure' for the figure, and the file's own variable for a
// control the scan named synthetically - '$gMain' and '$gMain$2' both answer 'gMain', for the
// ordinal is the model's counting and the file never wrote it. The exact name '$root'
// answers '', for that string is a row's name and never a local variable. Every other name -
// the app-bound controls - answers '', and their lines keep the 'app.Name' head they already
// have. Nothing here ever writes 'app.$'.
export function fileTokenOf(controlName) {
    if (controlName === 'UIFigure') return 'app.UIFigure';
    if (controlName === '$root') return '';
    const local = /^\$([A-Za-z][A-Za-z0-9_]*)(?:\$(\d+))?$/.exec(controlName);
    if (local === null) return '';
    return local[1];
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
// TRUE = autoPlacedOf(CONTROLS, UNOWNED, CONTROL) answers whether MATLAB places the control
// by itself. Both file facts must hold: the parent of the control names a uigridlayout that
// the model holds - a synthetic name included - and the file assigns the control no
// Layout.Row line and no Layout.Column line, literal or not. A prop of either name counts,
// and so does an unowned entry of kind notLiteral whose text assigns the control the
// property, read with gridIndexOf's filter: an entry whose control field names another
// control is skipped. Nothing is evaluated - the value of a non-literal line is never read.
function autoPlacedOf(controls, unowned, control) {
    const parent = controls.find((c) => c.name === control.parent);
    if (parent === undefined || parent.type !== 'uigridlayout') return false;
    for (const name of ['Layout.Row', 'Layout.Column']) {
        for (const prop of control.props) {
            if (prop.name === name) return false;
        }
        // a derived creation argument (the factory-DISPLAY slice, ruling Q3) is the file's
        // own placement: the control is placed by it, not by MATLAB's next free cell
        for (const arg of Array.isArray(control.args) ? control.args : []) {
            if (arg.paired === true && arg.derived === true && arg.name === name) return false;
        }
        for (const entry of unowned) {
            if (entry.kind !== 'notLiteral') continue;
            // An entry whose control field names another control is that binding's line:
            // with the variable head, another binding of the same variable would text-match
            // here. App-bound entries have no control field and stay on the text match.
            if (typeof entry.control === 'string' && entry.control !== control.name) continue;
            if (assignedValueText(entry.text, control.name, name) !== null) return false;
        }
    }
    return true;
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
    let depth = 0;
    for (let k = 0; k < n; k += 1) {
        const [c, r, cont, block] = scanLine(lines[k], depth);
        code[k] = c;
        rawCode[k] = r;
        continued[k] = cont;
        depth = block;
    }
    return [code, rawCode, continued];
}

// ===========================================================================
// Strip the comments from one line.
//
// The stateless per-line work - the string blanking, the transpose test, the comment cut and
// the '...' continuation - is matlabLex.splitCode's. The carried state is the DEPTH that
// matlabLex's stepper blockStep answers, because it spans lines: MATLAB block comments nest,
// a lone %{ inside an open block deepens it and a lone %} pops one level.
function scanLine(line, depth) {
    const role = blockMarkerOf(line);
    const next = blockStep(depth, line);
    // A marker line answers blank code (MATLAB allows no code beside a lone marker), and a
    // line at depth above 0 is inside a block: not code at all.
    if (role !== 'none' || next > 0) return ['', '', false, next];
    const split = splitCode(line);
    return [split.code, split.rawCode, split.continued, next];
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
// The openers are isBlockOpener's list (function, if, for, parfor, while, switch, try, spmd
// and arguments, and at the level of the class classdef, properties, methods, events and
// enumeration). They are counted against their end, so that a statement over two lines cannot
// move the boundary of a block.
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
        const [nOpen, nEnd] = countBlockKeywords(stmt.code, depth);
        stmt.opens = nOpen;
        stmt.ends = nEnd;
        depth = depth - nEnd + nOpen;
        stmt.depthAfter = depth;
        // only a statement that OPENS a block anchors the methods depth: a call statement
        // whose first word happens to be `methods` (methods(app)) opens nothing
        if (stmt.opens > 0 && firstToken(stmt.code) === 'methods') methodDepths.push(stmt.depthAfter);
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
function countBlockKeywords(code, depthBefore = 0) {
    const tokens = tokensOf(code);
    let nOpen = 0;
    let nEnd = 0;
    let depth = 0;
    let prev = '';
    for (let t = 0; t < tokens.length; t += 1) {
        const tok = tokens[t];
        if (tok === '(' || tok === '[' || tok === '{') {
            depth += 1;
        } else if (tok === ')' || tok === ']' || tok === '}') {
            depth -= 1;
        } else if (depth === 0) {
            if (isBlockOpener(tok) && prev !== '.' && prev !== '@' && sectionKeywordHere(tokens, t, depthBefore)) {
                nOpen += 1;
            } else if (tok === 'end' && prev !== '.' && prev !== '@') {
                // an end after a dot or an @ is a field or a handle token, not a closer
                nEnd += 1;
            }
        }
        prev = tok;
    }
    return [nOpen, nEnd];
}

// ===========================================================================
// True when the block opener at INDEX counts from this statement. A class-section keyword -
// properties, methods, events, enumeration - counts only in statement-keyword position at
// class-body depth (depthBefore === 1, never as a variable assignment like `methods = 1;`
// or a call like `properties(app)` inside a function body). Every other opener counts
// wherever isBlockOpener puts it.
function sectionKeywordHere(tokens, index, depthBefore = 1) {
    const tok = tokens[index];
    if (tok !== 'properties' && tok !== 'methods' && tok !== 'events'
            && tok !== 'enumeration') {
        return true;
    }
    if (index !== 0 || depthBefore !== 1) return false;
    return tokens[index + 1] !== '=';
}

// ===========================================================================
// The first word of CODE, '' when there is none.
function firstToken(code) {
    const tokens = tokensOf(code);
    return tokens.length > 0 ? tokens[0] : '';
}

// ===========================================================================
// The name of the function that CODE starts with.
//
// Every declaration form names its function: the argument list (function foo(a, b), the name
// the token before the first '('), the output assignment with or without an argument list
// (function out = foo, function [a, b] = foo(x) - the name the token after the '='), and the
// parameterless form (function foo - the token after 'function'). Punctuation and an output
// variable are never the name.
function functionName(code) {
    const tokens = tokensOf(code);
    if (tokens.length === 0 || tokens[0] !== 'function') return '';
    let eq = -1;
    for (let t = 1; t < tokens.length; t += 1) {
        if (tokens[t] === '=') {
            eq = t;
            break;
        }
        if (tokens[t] === '(') break;
    }
    if (eq > 0) return nameToken(tokens[eq + 1]);
    for (let t = 1; t < tokens.length; t += 1) {
        if (tokens[t] === '(') return nameToken(tokens[t - 1]);
    }
    return nameToken(tokens[1]);
}

// The token as a function name, '' when it is not one.
function nameToken(tok) {
    return typeof tok === 'string' && tok.length >= 1 && isIdentChar(tok[0]) ? tok : '';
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
// The internal factory record (ruling Q2): the classifier answers one record whose kind is
// 'factory' and whose creations are ordinary creation records - each with its type, parent,
// derived arguments and `factory = { method, callLine, internal }` provenance. The assigned
// output's name and local stay on the factory record itself, for the existing
// tentative/sequential locals update. The body lines never appear as call-site lines: the
// create line of every projection is the call's own line.
function factoryRecordOf(rec, projections, method, line, endLine, name, localVar) {
    rec.kind = 'factory';
    rec.name = name;
    rec.localVar = localVar;
    rec.creations = projections.map((projection) => ({
        kind: 'creation',
        name: projection.name,
        localVar: '',
        type: projection.type,
        parent: projection.parent,
        method: '',
        line,
        endLine,
        args: projection.args,
        gridSize: projection.gridSize,
        anonymous: false,
        isLiteral: false,
        literal: [],
        unownedKind: '',
        reason: '',
        factory: { method, callLine: line, internal: !projection.output },
    }));
    return rec;
}

// ===========================================================================
// Say what one statement inside createComponents is.
//
// The kinds are 'creation', 'property', 'callback', 'axesLabel' and 'unowned'. A statement that
// is not owned carries the kind of unowned it is ('notLiteral', 'nested', 'block', 'statement',
// 'unassignedCreation' or 'unresolvedParent') and the reason.
//
// One internal sixth kind exists, 'factory' (the factory-DISPLAY slice, ruling Q2): the
// classifier answers it when a factory call projects through a supported template, and the
// scan's loop flattens its creations into the records stream immediately - no consumer ever
// sees the record itself.
//
// LOCALS is the scan's map from a local variable name to its latest synthetic name. It is read
// here and never written: the loop that calls this function sets the map after it accepts a
// creation.
//
// A property is owned only when its value is a literal, and a statement that stands in a block
// of createComponents is never owned.
function classifyStatement(stmt, topLevel, locals, methodNames, factoryTemplates) {
    const rec = {
        kind: 'unowned',
        name: '',
        type: '',
        parent: '',
        localVar: '',
        control: '',
        propName: '',
        valueText: '',
        method: '',
        line: stmt.firstLine,
        endLine: stmt.lastLine,
        args: emptyArgs(),
        gridSize: null,
        anonymous: false,
        isLiteral: false,
        literal: [],
        unownedKind: 'statement',
        reason: 'the statement is not a control, a property or a callback',
    };

    const code = stmt.code;
    const raw = stmt.raw;
    const singleStmt = splitStatements(raw).length <= 1;

    // --- an axes label ----------------------------------------------------------
    // The block rule (the gemini round-2 core family, ruling C3) gates the label match:
    // a title/xlabel/ylabel/zlabel inside if/for/while/switch/try is an unowned
    // statement of the block - only a top-level label is an axesLabel. The reader's
    // block contract wins over the label match.
    const label = /^\s*(title|xlabel|ylabel|zlabel)\s*\(/.exec(code);
    if (label !== null && topLevel && singleStmt) {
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
            // the axes may be a local variable's: the label sits on the control the map
            // names now
            const bare = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(args[0]);
            if (bare !== null && locals.has(bare[1])) {
                rec.kind = 'axesLabel';
                rec.name = locals.get(bare[1]);
                rec.propName = label[1];
                rec.valueText = axesText(args[1]);
                return rec;
            }
        }
    }

    // --- an assignment? ---------------------------------------------------------
    let [lhs, rhs, has] = splitAssignment(raw);
    if (!has) {
        // a ui call that nothing is assigned to creates a control the model never sees: no
        // variable holds it and no app property does
        if (/^\s*ui[A-Za-z0-9_]*\s*\(/.test(code)) {
            rec.unownedKind = 'unassignedCreation';
            rec.reason = 'the statement creates a control but does not assign it';
            // The anonymous arm (Task C, ruling Q1): a top-level, non-uifigure creation whose
            // parent resolves to an app property or a tracked local is owned outright - actual
            // type, parent, grid size and creation args, the reserved `$anonymous@<firstLine>`
            // name, `anonymous: true`, and no local variable. Nothing is evaluated. A nested
            // call, an unresolved parent and an unassigned figure keep the exact unowned entry
            // above, and a demoted multi-statement line never owns only its prefix (the
            // whole-statement fallback sees the same guard and stays unowned, ruling Q3).
            const call = /^\s*(ui[A-Za-z0-9_]*)\s*\(/.exec(code);
            const anonArgs = callArguments(raw);
            if (topLevel && call !== null && call[1] !== 'uifigure'
                    && splitStatements(raw).length <= 1 && anonArgs.length > 0) {
                const parentName = creationParentOf(anonArgs[0], locals);
                if (parentName !== '') {
                    rec.kind = 'creation';
                    rec.name = anonymousNameOf(stmt.firstLine);
                    rec.anonymous = true;
                    rec.type = call[1];
                    rec.parent = parentName;
                    rec.gridSize = gridSizeOf(raw, true, call[1]);
                    rec.args = creationArgs(raw, true, call[1]);
                }
            }
            return rec;
        }
        // the supported unassigned factory arm (ruling Q2): a top-level `app.m(...)` whose m
        // names a class method with a supported SUBTREE template - one with extra internal
        // children - projects its internal controls with reserved
        // `$factory@<line>$<method>$<local>` identities. That is the ignored-return form the
        // arm exists for: the measured sectionCaption. A single-creation template called
        // unassigned would project one discarded control the model cannot name or edit, so
        // such a call keeps the exact unowned 'statement' entry below, as at base (and as
        // the measured target keeps the unassigned unitLabel calls). A nested call, an
        // unsupported template and a projection that is not safe and complete keep it too.
        const unassignedFactory = /^\s*app\.([A-Za-z][A-Za-z0-9_]*)\s*\(/.exec(code);
        if (unassignedFactory !== null && topLevel && methodNames.has(unassignedFactory[1])
                && splitStatements(raw).length <= 1 && factoryTemplates.has(unassignedFactory[1])) {
            const template = factoryTemplates.get(unassignedFactory[1]);
            if (template.creations.length > 1) {
                const projections = instantiateFactory(template, callArguments(raw), {
                    line: stmt.firstLine,
                    resultName: null,
                    resolveParent: (argText) => creationParentOf(argText, locals),
                    internalName: (localName) =>
                        `$factory@${String(stmt.firstLine)}$${unassignedFactory[1]}$${localName}`,
                });
                if (projections !== null) {
                    return factoryRecordOf(rec, projections, unassignedFactory[1], stmt.firstLine, stmt.lastLine, '', '');
                }
            }
        }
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
        // a variable named root is never tracked: '$root' is the name of the rects' root row,
        // and no control may take it, so the name falls through every rule below
        const localTarget = target === null && topLevel && lhs !== 'root'
            ? /^([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(lhs)
            : null;
        if (target !== null || localTarget !== null) {
            const args = callArguments(rhs, { allowTrailingStatements: true });
            // the one parent reader (ruling Q3): app property, or the tracked local's latest
            // control - shared by the assigned, factory and anonymous arms
            const parentName = args.length > 0 ? creationParentOf(args[0], locals) : '';
            let isFigure = false;
            if (parentName !== '') {
                isFigure = false;
            } else if (call[1] === 'uifigure' && target !== null && target[1] === 'UIFigure') {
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
                rec.name = target !== null ? target[1] : syntheticNameOf(localTarget[1], locals);
                rec.localVar = target !== null ? '' : localTarget[1];
                rec.type = call[1];
                rec.parent = parentName;
                rec.gridSize = gridSizeOf(rhs, parentName !== '', call[1]);
                rec.args = creationArgs(rhs, parentName !== '', call[1]);
                return rec;
            }
            if (localTarget !== null) {
                // a local creation whose parent resolves to nothing is unowned, and the map
                // does not change
                rec.unownedKind = 'unresolvedParent';
                rec.reason = 'the parent is not a tracked variable or an app property';
                return rec;
            }
        }
    }

    // --- a factory-RHS creation ---------------------------------------------------
    // app.X = app.m(...) or x = app.m(...), where m names a METHOD of the class: the
    // assignment hands its name to something the tool cannot type. The tool owns the NAME
    // without claiming the TYPE: the target becomes a control of type 'unknown' -
    // name-resolvable, prop-bindable, never drawn, never measured, never laid out. The
    // boundary is the model's own methods list: a call to a name that is not a class method
    // is never a factory creation and falls through, exactly as at base. The parent resolves
    // to an app property or a tracked local when it can and stays '' when it cannot - the
    // control is owned either way (the name is the fact, the parent a claim). The app-bound
    // form takes app.X's own name; the local form takes the variable's next synthetic name
    // through syntheticNameOf and advances the local map, so a later property of the
    // variable binds to the latest creation (a variable named root is never tracked - '$root'
    // is the name of the rects' root row). A nested factory call stays the block contract's
    // unowned 'nested' entry, exactly as at base.
    const factory = /^app\.([A-Za-z][A-Za-z0-9_]*)\s*\(/.exec(rhs);
    if (factory !== null && methodNames.has(factory[1])) {
        const target = /^app\.([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(lhs);
        const localTarget = target === null && topLevel && lhs !== 'root'
            ? /^([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(lhs)
            : null;
        if (target !== null || localTarget !== null) {
            // the arm answers single statements only: a demoted multi-statement line falls
            // back here classified as a whole, and its factory-shaped first part must not
            // own the line while an unownable neighbor rides along - the all-or-nothing
            // rule keeps such a line ONE unowned entry (ruling Q2)
            if (splitStatements(raw).length > 1) return rec;
            const args = callArguments(rhs);
            // the one parent reader (ruling Q3), the factory arm's own use
            let parentName = '';
            if (args.length > 0) parentName = creationParentOf(args[0], locals);
            // A factory creation with a parent that resolves to nothing - a bare untracked
            // variable, any expression - still owns the NAME (the ruling's truth is the
            // shape, not the parent's resolution; e.g. a parent held by a local the tool
            // does not track). The parent answers '' then: the control is never drawn,
            // measured or laid out, so nothing reads the empty parent.
            if (!topLevel) {
                rec.unownedKind = 'nested';
                rec.reason = 'the statement is inside a block of createComponents';
                return rec;
            }
            // the conservative template consult (rulings Q1 and Q3): a method whose body is
            // fully in the supported subset projects the call into ordinary creation records
            // - the real types, the derived creation arguments, the reserved identities. An
            // unsupported method keeps the unknown control below; so does a call the template
            // cannot project safely and completely (a missing argument, an unresolved
            // parent, an assigned result with extra internal children). The assigned output
            // keeps the existing app property name or sequential synthetic local name.
            const template = factoryTemplates.get(factory[1]);
            if (template !== undefined) {
                const assignedName = target !== null
                    ? target[1]
                    : syntheticNameOf(localTarget[1], locals);
                const projections = instantiateFactory(template, callArguments(rhs), {
                    line: stmt.firstLine,
                    resultName: assignedName,
                    resolveParent: (argText) => creationParentOf(argText, locals),
                    internalName: (localName) =>
                        `$factory@${String(stmt.firstLine)}$${factory[1]}$${localName}`,
                });
                if (projections !== null) {
                    return factoryRecordOf(rec, projections, factory[1], stmt.firstLine,
                        stmt.lastLine, assignedName, target !== null ? '' : localTarget[1]);
                }
            }
            rec.kind = 'creation';
            if (localTarget !== null) {
                rec.name = syntheticNameOf(localTarget[1], locals);
                rec.localVar = localTarget[1];
            } else {
                rec.name = target[1];
            }
            rec.type = 'unknown';
            rec.parent = parentName;
            return rec;
        }
    }

    // --- a property or a callback ------------------------------------------------
    let name = '';
    const prop = /^app\.([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)?)\s*$/.exec(lhs);
    if (prop !== null) {
        name = prop[1];
        rec.propName = prop[2];
    } else {
        // a property of a local variable - 'var.Prop', or 'var.Layout.Row' with the one extra
        // dot - binds to the variable's latest control
        const localProp = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)?)\s*$/.exec(lhs);
        if (localProp !== null && locals.has(localProp[1])) {
            name = locals.get(localProp[1]);
            rec.propName = localProp[2];
            rec.control = name;
        }
    }
    if (name === '') {
        if (!topLevel) {
            rec.unownedKind = 'nested';
            rec.reason = 'the statement is inside a block of createComponents';
        }
        return rec;
    }
    rec.name = name;
    rec.valueText = withoutSemicolon(rhs);

    if (singleStmt && /^createCallbackFcn\s*\(/.test(rhs) && callArguments(rhs).length > 0) {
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
        // for the size lists of a grid alone: a cell that mixes numbers and strings is a
        // literal the tool owns, though literalInfo refuses it
        if (topLevel && (rec.propName === 'RowHeight' || rec.propName === 'ColumnWidth')) {
            const sizes = sizeListLiteral(rec.valueText);
            if (sizes !== null) {
                rec.isLiteral = true;
                rec.literal = sizes;
                rec.kind = 'property';
                return rec;
            }
        }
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
// THE ONE CREATION-PARENT READER (ruling Q3): the parent an app-property/tracked-local
// first argument resolves to, '' when it resolves to nothing. The assigned, factory and
// anonymous creation arms all read through this helper - no second copy, no semantic
// change to B1/B1b.
function creationParentOf(arg, locals) {
    const parent = /^\s*app\.([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(arg);
    if (parent !== null) return parent[1];
    // a bare tracked variable as the parent: the control sits on the container the
    // variable holds now
    const bare = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(arg);
    if (bare !== null && locals.has(bare[1])) return locals.get(bare[1]);
    return '';
}

// ===========================================================================
// The synthetic name of the local variable VARNAME's next control: the first accepted binding
// of the variable is '$' plus the name ('$gMain'), and every later accepted binding counts one
// more ('$gMain$2', then '$gMain$3'). The map holds the latest synthetic name, and only the
// creations the scan accepts have set it.
function syntheticNameOf(varName, locals) {
    const held = locals.get(varName);
    if (held === undefined) return '$' + varName;
    const ordinal = /^\$[A-Za-z][A-Za-z0-9_]*\$(\d+)$/.exec(held);
    const next = ordinal === null ? 2 : Number(ordinal[1]) + 1;
    return '$' + varName + '$' + String(next);
}

// ===========================================================================
// The size matrix of a uigridlayout creation: the first argument after the parent, when it is
// '[' two integers of 1 or more, separated by a comma or whitespace, ']'. The matrix is the
// grid's [m, n], and it is never one of the model's arguments. Any other argument there is
// null: the creation carries no size matrix.
function gridSizeOf(call, hasParent, type) {
    if (type !== 'uigridlayout' || !hasParent) return null;
    const parts = callArguments(call);
    if (parts.length < 2) return null;
    return sizeMatrixOf(parts[1]);
}

// ===========================================================================
// The [m, n] of the text of a size matrix, or null when the text is not one.
function sizeMatrixOf(text) {
    const matrix = /^\[\s*(\d+)\s*(?:,\s*|\s+)(\d+)\s*\]$/.exec(String(text).trim());
    if (matrix === null) return null;
    const m = Number(matrix[1]);
    const n = Number(matrix[2]);
    if (m < 1 || n < 1) return null;
    return [m, n];
}

// ===========================================================================
// The text of an axes label.
//
// The text of the label is the value of the argument when it is a literal string, and the text
// of the file when it is not.
function axesText(argument) {
    let text = withoutSemicolon(argument.trim());
    const info = literalInfo(text);
    if (info.isLiteral && typeof info.value === 'string') text = info.value;
    return text;
}

// ===========================================================================
// The arguments of a creation call, the parent apart.
//
// A call that uses name and value pairs gives the name of the argument and the text of its
// value, and paired is true. A call that gives its arguments by position gives the text of the
// argument as the name, when that text is a literal string, and paired is false: the style of
// a uibutton and the type of a uieditfield are found by that name, so variantOf reads them as
// it always did. After the parent, an even list that starts with a literal string is all
// pairs, and an odd list that starts with one is a single positional style word followed by
// pairs; otherwise the arguments stay positional.
//
// TYPE is the constructor's name. A uigridlayout may carry its size matrix as the first
// argument after the parent; the matrix is the grid's gridSize and is peeled away here, so
// that it is never one of the model's arguments.
function creationArgs(call, hasParent, type = '') {
    const args = emptyArgs();
    const parts = callArguments(call);
    if (hasParent && parts.length > 0) parts.shift();
    if (hasParent && type === 'uigridlayout' && parts.length > 0
            && sizeMatrixOf(parts[0]) !== null) {
        parts.shift();
    }
    if (parts.length === 0) return args;
    const startsWith = isLiteralString(parts[0]);
    let isPairs = (parts.length % 2 === 0) && startsWith;
    // an odd list that starts with a literal string is one positional style word, then pairs
    const styleFirst = !isPairs && startsWith;
    // a while loop and not a for loop: in a for loop the value of the loop variable is set again
    // at every step, so the step could not be made
    let k = 0;
    while (k < parts.length) {
        let name;
        let valueText;
        let paired;
        if (isPairs) {
            name = literalName(parts[k]);
            valueText = '';
            if (k < parts.length - 1) valueText = withoutSemicolon(parts[k + 1].trim());
            paired = true;
            k += 2;
        } else {
            name = literalName(parts[k]);
            valueText = withoutSemicolon(parts[k].trim());
            paired = false;
            k += 1;
            if (styleFirst) isPairs = true;   // the style word was first; the rest are pairs
        }
        const info = literalInfo(valueText);
        args.push({
            name,
            valueText,
            isLiteral: info.isLiteral,
            literal: info.value,
            paired,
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
    // either quote names a pair (the cross-review fix round's DQ gate): the reader that
    // reads the name, literalInfo, already reads both
    if (text === '' || (text[0] !== '\'' && text[0] !== '"')) return name;
    const info = literalInfo(text);
    if (info.isLiteral && typeof info.value === 'string') name = info.value;
    return name;
}

// ===========================================================================
// True when TEXT is a quoted string, of either quote kind.
function isLiteralString(text) {
    text = text.trim();
    return text !== '' && (text[0] === '\'' || text[0] === '"');
}

// ===========================================================================
// Split TEXT at the first '=' that is not part of an operator.
//
// A quote that immediately follows a name is a transpose and not the start of a string, and an
// '=' inside brackets belongs to the brackets. The operators ==, <=, >=, ~= and != are not an
// assignment.
function splitAssignment(text) {
    let lhs = '';
    let rhs = '';
    let ok = false;
    const n = text.length;
    let k = 0;
    let depth = 0;
    let inString = false;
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
function callArguments(text, { allowTrailingStatements = false } = {}) {
    const open = text.indexOf('(');
    if (open < 0) return [];
    const n = text.length;
    let depth = 0;
    let inString = false;
    let close = -1;
    let k = open;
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
            if (depth === 0) {
                close = k;
                break;
            }
        }
        k += 1;
    }
    if (close <= open) return [];
    const tail = text.slice(close + 1).trim();
    if (tail !== '' && tail !== ';') {
        if (!allowTrailingStatements || !tail.startsWith(';')) return [];
    }
    return splitTopLevel(text.slice(open + 1, close));
}

// ===========================================================================
// Split TEXT at the commas that are not inside brackets: the shared splitTopLevel of
// matlabLex.mjs, imported at the head of this file.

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

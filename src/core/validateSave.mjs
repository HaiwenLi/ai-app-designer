// The gate before a save: no node: import, no DOM, no file is written - the bytes on disk come in
// as an argument - and nothing of a file's text is ever evaluated.
import { applyOps } from './applyOps.mjs';
import { serializeModel } from './serializeModel.mjs';
import { parseComponents } from './parseComponents.mjs';
import { syntaxCheck } from './syntaxCheck.mjs';
import { solelyBoundMethods, groupMembers } from './opsSpans.mjs';
import { rebasedPosition } from './place.mjs';
import { positionText } from './makeOp.mjs';

/**
 * REPORT = validateSave(MODEL, PENDING, DISKBYTES) checks the save of the app file that MODEL
 * describes, with the PENDING operations applied, against DISKBYTES, the bytes currently on disk
 * (Uint8Array, read by the caller). Nothing is written here; this is the gate before saveAppFile.
 *
 * REPORT is an object with OK (boolean, true when there is no problem) and PROBLEMS, an array of
 * { message, line }. LINE is the 1-based line the problem is about, in the text of the NEW file
 * when the problem has a place there, in the file as it was opened for a statement that vanished,
 * and 0 when the problem is about the file as a whole. EVERY problem found is returned, in the
 * order of the checks, not only the first.
 *
 * Five checks, in this order:
 *
 *   1. DISKBYTES equals MODEL.SRC.BYTES, the bytes that were opened, compared as bytes. A
 *      difference means the file changed on disk and must be reloaded before anything can be
 *      saved.
 *   2. The new text - serializeModel(applyOps(MODEL, PENDING)) - PARSES AGAIN into the same
 *      controls, property values and callbacks as the intended result. The intended result is
 *      the opened model with every operation the replay APPLIED reflected at the level of
 *      values: a setProperty or setPosition operation changes the value text of the last
 *      assignment it names, an addCallback operation adds the binding and the method (both
 *      addCallback branches are ported and tested in Task 26), and an
 *      addControl operation adds the components it creates, in order, with their Position and
 *      their properties as the written block holds them - so the save path's re-read proves
 *      the result. A deleteControl operation removes the controls it names and the callback
 *      methods they bound alone (decision D2), exactly what the apply removed from the lines.
 *      A mismatch is a problem with the line where the two differ, so an operation
 *      whose text is legal MATLAB but does not say what the operation claims - a value that
 *      turns into a call and makes the property uneditable - is caught here even though the
 *      syntax check passes. Line NUMBERS are not compared: insertions shift them by design.
 *   3. Every unowned statement of MODEL.UNOWNED is BYTE-IDENTICAL in the new text over its whole
 *      line span, its terminators included. The statements are matched as DISTINCT BLOCKS: each
 *      block the opened file holds is looked for anywhere in the new text and the counts are
 *      compared, so the line shift the applied operations caused - a binding and a method
 *      inserted above an unowned line - cannot make the check fire, and a rewrite of an unowned
 *      line cannot slip past it: the statement is then simply not there anymore, byte for byte,
 *      and the problem carries its line.
 *   4. The new text uses only the terminators the file uses - a CRLF file must not gain a lone
 *      LF line. The check compares the SET of terminators the new text uses against the set the
 *      opened file uses, not each line's own; the write itself keeps each line's own terminator
 *      and nothing here normalises anything, so a mixed-ending file that keeps its mixture
 *      passes. It also keeps the file's final newline state, and does not begin with a
 *      byte-order mark character: the mark belongs to the writer (sourceBytes adds it when the
 *      file had one), and a text that began with one would be written with two.
 *   5. syntaxCheck passes on the new text: its own balance check of the blocks, strings, comments
 *      and brackets.
 *
 * The file's text already ends with its final terminator when it has one, and serializeModel
 * appends nothing, so checks 2 to 4 see the text exactly as it would be written.
 *
 * Deviations from v1 (uid.validateSave):
 *   - PENDING is one operation or an array of operations, as applyOps takes them (the plan's
 *     contract); a single operation is wrapped in an array before the replay and before the
 *     intended model is built, where v1's PENDING was always a struct array.
 *   - the struct became a plain object and the struct array an array of plain objects; OK is a
 *     boolean where v1 had a logical, and the problems are { message, line } objects.
 *   - syntaxCheck takes no class name (its own deviation), and its messages carry { line,
 *     message } with the line already apart, so v1's 'line N: ' prefix and its lineOfMessage
 *     have no port: the message is 'the syntax check rejected the new text: <complaint>' and
 *     LINE is the complaint's own line. An argument that is not the text the reader gives -
 *     syntaxCheck(42) - throws a raw TypeError that carries no code, as v1's indexing did;
 *     unreachable through validateSave, which always passes the new text.
 *   - the re-parse of check 2: v1 built a src-like struct of text and terminators, because its
 *     parseComponents split the text; here a Source carries its lines, so the re-parse gets a
 *     Source of the new text - the path and class name of the opened file, the new text, the new
 *     lines and the new terminators - and no bytes, since nothing is read from disk.
 *   - intendedModel: v1 wrote expected = model and relied on MATLAB's value copy; here the model
 *     given is never written, so the controls, their properties, their callbacks and the methods
 *     are split into new objects and new arrays first.
 *   - findLastProp answers -1 where v1 answered []; findBlock answers 0 where v1 answered [], a
 *     line number being 1-based and 0 never being one.
 *   - a numeric row became an array of numbers and a char a string.
 *   - sameBytes (v1's isequal of two uint8 columns) and escapeRegExp (v1's
 *     regexptranslate('escape')) are helpers new in the port. v1's splitText, blockKey,
 *     countBlock, findBlock, eolName, callbackKeys, findAssignmentLine, lineOrCreation,
 *     withoutTrailingComment, isTransposeChar and lastSignificant stay local functions under
 *     their names.
 *
 * Errors:
 *   ApplyFailed      applyOps refuses MODEL, which is not the object parseComponents returned.
 *   SerializeFailed  serializeModel refuses MODEL for the same reason.
 * validateSave itself refuses nothing by throwing: every problem is an entry of PROBLEMS.
 *
 * See also applyOps, serializeModel, syntaxCheck, diffLines, saveAppFile.
 */
export function validateSave(model, pending, diskBytes) {
    let problems = [];
    const live = Array.isArray(pending) ? pending : [pending];

    // --- 1: the bytes on disk ---------------------------------------------------
    if (diskBytes === null || diskBytes === undefined || diskBytes.length === 0) {
        problems.push({
            message: 'the bytes on disk could not be read or are empty; reload the file first',
            line: 0,
        });
    } else if (!sameBytes(diskBytes, model.src.bytes)) {
        problems.push({
            message: 'the file changed on disk since it was opened; reload it before saving',
            line: 0,
        });
    }

    // --- the new text -----------------------------------------------------------
    const [model2, applyReport] = applyOps(model, live);
    const newText = serializeModel(model2);
    const [newLines, newTerminators] = splitText(newText);

    // --- 2: the new text parses back into the intended result -------------------
    problems = problems.concat(
        reparseProblems(model, live, applyReport, newText, newLines, newTerminators));

    // --- 3: the unowned statements survive byte for byte ------------------------
    problems = problems.concat(unownedProblems(model, newLines, newTerminators));

    // --- 4: the shape of the file: terminators, final newline, byte-order mark --
    problems = problems.concat(shapeProblems(model, newText, newTerminators));

    // --- 5: the syntax gate -----------------------------------------------------
    const [syntaxOk, syntaxMessages] = syntaxCheck(newText);
    if (!syntaxOk) {
        for (const message of syntaxMessages) {
            problems.push({
                message: `the syntax check rejected the new text: ${message.message}`,
                line: message.line,
            });
        }
    }

    return { ok: problems.length === 0, problems };
}

// ===========================================================================
/**
 * The differences between the new text and the intended result.
 */
function reparseProblems(model, pending, applyReport, newText, newLines, newTerminators) {
    const probs = [];

    // the new text, parsed again by the same reader. The Source carries its lines here, so the
    // new lines and the new terminators go with the fields parseComponents reads.
    const srcLike = {
        path: model.src.path,
        className: model.src.className,
        text: newText,
        lines: newLines,
        terminators: newTerminators,
    };
    let newModel;
    try {
        newModel = parseComponents(srcLike);
    } catch (err) {
        probs.push({ message: `the new text cannot be parsed again: ${err.message}`, line: 0 });
        return probs;
    }

    // the intended result: the opened model with every applied operation
    // reflected at the level of values
    const expected = intendedModel(model, pending, applyReport);

    // the controls, in file order: count, identity, type and parent
    const n = Math.min(expected.controls.length, newModel.controls.length);
    if (newModel.controls.length !== expected.controls.length) {
        probs.push({
            message: `the new text parses into ${newModel.controls.length} controls, but ${expected.controls.length} were intended`,
            line: 0,
        });
    }
    for (let c = 0; c < n; c += 1) {
        const ec = expected.controls[c];
        const nc = newModel.controls[c];
        if (ec.name !== nc.name) {
            probs.push({
                message: `the new text parses control ${c + 1} as ${nc.name}, but ${ec.name} was intended`,
                line: nc.createLine,
            });
            continue;
        }
        if (ec.type !== nc.type) {
            probs.push({
                message: `the control ${ec.name} parses as a ${nc.type} in the new text, but it is a ${ec.type}`,
                line: nc.createLine,
            });
        }
        if (ec.parent !== nc.parent) {
            probs.push({
                message: `the control ${ec.name} parses as a child of ${nc.parent} in the new text, but its parent is ${ec.parent}`,
                line: nc.createLine,
            });
        }

        // the properties, in file order: the last assignment is the effective
        // one, so the order carries meaning and every entry is compared
        const eNames = ec.props.map((prop) => prop.name);
        const eValues = ec.props.map((prop) => prop.valueText);
        const nNames = nc.props.map((prop) => prop.name);
        const nValues = nc.props.map((prop) => prop.valueText);
        const m = Math.min(eNames.length, nNames.length);
        for (let p = 0; p < m; p += 1) {
            if (eNames[p] !== nNames[p]) {
                probs.push({
                    message: `the new text parses the property ${nNames[p]} of ${ec.name} where the intended change keeps ${eNames[p]}`,
                    line: nc.props[p].line,
                });
            } else if (eValues[p] !== nValues[p]) {
                probs.push({
                    message: `the property ${eNames[p]} of ${ec.name} parses as ${nValues[p]} in the new text, but the intended value is ${eValues[p]}`,
                    line: nc.props[p].line,
                });
            }
        }
        for (let p = nNames.length; p < eNames.length; p += 1) {
            probs.push({
                message: `the property ${eNames[p]} of ${ec.name} no longer parses as an editable property in the new text`,
                // When the assignment is gone the scan finds no line; pointing at
                // line 0 tells the owner nothing, so the control's own creation line
                // is the fallback (Task 10 review, SF2).
                line: lineOrCreation(newLines, nc, ec.name, eNames[p]),
            });
        }
        for (let p = eNames.length; p < nNames.length; p += 1) {
            probs.push({
                message: `the property ${nNames[p]} of ${ec.name} parses as editable in the new text, but the intended change does not set it`,
                line: nc.props[p].line,
            });
        }

        // the callbacks: as a set, because a new binding may sit before an
        // older one in the file and the order carries no meaning
        const eCallbacks = callbackKeys(ec.callbacks).sort();
        const nCallbacks = callbackKeys(nc.callbacks).sort();
        for (const key of eCallbacks) {
            if (!nCallbacks.includes(key)) {
                const parts = key.split('\\');
                probs.push({
                    message: `the callback ${parts[0]} of ${ec.name} is missing from the new text`,
                    line: lineOrCreation(newLines, nc, ec.name, parts[0]),
                });
            }
        }
        for (const key of nCallbacks) {
            if (!eCallbacks.includes(key)) {
                const parts = key.split('\\');
                const bound = nc.callbacks.filter((cb) => cb.prop === parts[0]);
                probs.push({
                    message: `the new text binds the callback ${parts[0]} of ${ec.name} to the method ${bound[0].method}, which the intended change does not do`,
                    line: bound[0].line,
                });
            }
        }
    }

    // the methods of the class: as a set of names
    const eMethods = expected.methods.map((method) => method.name).sort();
    const nMethods = newModel.methods.map((method) => method.name).sort();
    for (const name of eMethods) {
        if (!nMethods.includes(name)) {
            probs.push({ message: `the method ${name} is missing from the new text`, line: 0 });
        }
    }
    for (const name of nMethods) {
        if (!eMethods.includes(name)) {
            const hit = newModel.methods.filter((method) => method.name === name);
            probs.push({
                message: `the new text defines the method ${name}, which the intended change does not add`,
                line: hit[0].startLine,
            });
        }
    }

    return probs;
}

// ===========================================================================
/**
 * The opened model with the applied operations reflected as values.
 *
 * applyOps rewrites LINES and leaves the control records of the model as they were read, so the
 * intended values cannot be read out of the model it returns. They are built here instead: for
 * every operation the replay APPLIED, the last assignment it names carries the value text of its
 * own new line, and an addCallback operation adds one binding and one method name. Skipped
 * operations change nothing, exactly as in the new text.
 *
 * The controls, their properties, their callbacks and the methods are copied into new objects and
 * new arrays before anything is written, so the model given is never changed (v1 relied on
 * MATLAB's value copy for that).
 */
function intendedModel(model, pending, applyReport) {
    const expected = {
        ...model,
        controls: model.controls.map((control) => ({
            ...control,
            props: control.props.map((prop) => ({ ...prop })),
            callbacks: control.callbacks.map((callback) => ({ ...callback })),
        })),
        methods: model.methods.map((method) => ({ ...method })),
    };
    const n = pending.length;
    for (let i = 0; i < n; i += 1) {
        if (i >= applyReport.applied.length || !applyReport.applied[i]) continue;
        const op = pending[i];
        switch (op.kind) {
            case 'setProperty':
            case 'setPosition':
                for (const control of expected.controls) {
                    if (control.name !== op.control) continue;
                    const idx = findLastProp(control.props, op.prop);
                    if (idx !== -1) control.props[idx].valueText = valueOfLine(op.text);
                    break;
                }
                break;
            case 'addCallback':
                for (const control of expected.controls) {
                    if (control.name !== op.control) continue;
                    control.callbacks.push({ prop: op.prop, method: op.method, line: 0 });
                    break;
                }
                expected.methods.push({ name: op.method, startLine: 0, endLine: 0, body: [''] });
                break;
            case 'deleteControl': {
                // the deleted controls' records leave the intended result, and so do the
                // methods the set bound alone (decision D2) - exactly what the apply removed
                const set = new Set(op.names);
                expected.controls = expected.controls
                    .filter((control) => !set.has(control.name));
                const { sole } = solelyBoundMethods(model, op.names);
                const gone = new Set(sole);
                expected.methods = expected.methods
                    .filter((method) => !gone.has(method.name));
                break;
            }
            case 'renameControl': {
                // the renamed control's record carries the new name, and so does the parent
                // reference of every child it holds - exactly what the rewritten text re-parses
                // to; the callback method names keep the old name (decision D3)
                for (const control of expected.controls) {
                    if (control.name === op.from) control.name = op.to;
                    if (control.parent === op.from) control.parent = op.to;
                }
                break;
            }
            case 'reparentControl': {
                // the control's record carries the new parent, and its Position record the
                // rebased value - exactly what the rewritten text re-parses to; the rebase is
                // the apply's own computation (place.rebasedPosition, from the opened model's
                // frames)
                const [position] = rebasedPosition(model, op.name, op.parent);
                // the parent the rewritten creation line names: the figure's NAME for '' and
                // '$root' (the op carries '' for the root), the way the applyOps arm and the
                // addControl case of this function both resolve it - '' itself is the
                // FIGURE'S parent, never a child's
                const figure = model.controls.find((control) => control.type === 'uifigure');
                const parentName = op.parent === '' || op.parent === '$root'
                    ? (figure === undefined ? '' : figure.name)
                    : op.parent;
                for (const control of expected.controls) {
                    if (control.name !== op.name) continue;
                    control.parent = parentName;
                    if (position !== null) {
                        const idx = findLastProp(control.props, 'Position');
                        // positionText, the way the applyOps arm writes the line: the compact
                        // spelling of a dirty binary fraction is what the new text carries,
                        // so it is what the intended record must hold too
                        if (idx !== -1) control.props[idx].valueText = positionText(position);
                    }
                    break;
                }
                break;
            }
            case 'reorderControl': {
                // the moved group's records take the neighbour's place in the creation
                // sequence - exactly the order the rewritten text re-parses to; the records
                // themselves are untouched, a reorder moves lines, not values. The sibling
                // and the members are the MODEL's records, the same data the apply reads.
                const control = model.controls.find((entry) => entry.name === op.name);
                const parent = control === undefined ? ''
                    : (control.parent === '$root' ? '' : control.parent);
                const siblings = model.controls
                    .filter((entry) => (entry.parent === '$root' ? '' : entry.parent) === parent);
                const at = siblings.findIndex((entry) => entry.name === op.name);
                const neighbour = at < 0 ? undefined
                    : (op.direction === 'backward' ? siblings[at - 1] : siblings[at + 1]);
                if (control !== undefined && neighbour !== undefined) {
                    const moverNames = new Set(groupMembers(model.controls, op.name));
                    const neighbourNames = new Set(groupMembers(model.controls, neighbour.name));
                    const moved = expected.controls
                        .filter((entry) => moverNames.has(entry.name));
                    const rest = expected.controls
                        .filter((entry) => !moverNames.has(entry.name));
                    const places = rest
                        .map((entry, index) => (neighbourNames.has(entry.name) ? index : -1))
                        .filter((index) => index >= 0);
                    if (moved.length > 0 && places.length > 0) {
                        rest.splice(op.direction === 'forward'
                            ? places[places.length - 1] + 1
                            : places[0], 0, ...moved);
                        expected.controls = rest;
                    }
                }
                break;
            }
            case 'addControl': {
                // the components the operation creates, in order, appended after the opened
                // file's controls: the written block stands after the last component's block,
                // so the re-parse reads the new creations last. The reparse comparison reads
                // only the names, the types, the parents and the property names and value
                // texts, in file order - Position first, then the properties of the block.
                const figure = model.controls.find((control) => control.type === 'uifigure');
                const parentName = op.parent === '' || op.parent === '$root'
                    ? (figure === undefined ? '' : figure.name)
                    : op.parent;
                op.components.forEach((comp, index) => {
                    const props = [];
                    if (index === 0 && Array.isArray(op.position) && op.position.length === 4) {
                        props.push({
                            name: 'Position',
                            valueText: `[${op.position.join(' ')}]`,
                            line: 0,
                            isLiteral: true,
                            literal: null,
                            assignmentCount: 1,
                        });
                    }
                    for (const prop of Array.isArray(comp.props) ? comp.props : []) {
                        props.push({
                            name: prop.name,
                            valueText: prop.value,
                            line: 0,
                            isLiteral: true,
                            literal: null,
                            assignmentCount: 1,
                        });
                    }
                    expected.controls.push({
                        name: comp.name,
                        type: comp.type,
                        // the parent the written block creates the component in: the first
                        // component in the operation's parent, a later component - the tab of
                        // a Tab Group - in the first component, the way addControlLines writes
                        // the creations (Task 37b, folding the stop of the first delivery)
                        parent: index === 0 ? parentName : op.components[0].name,
                        createLine: 0,
                        indent: '',
                        args: [],
                        props,
                        callbacks: [],
                        gridPlaced: false,
                        row: NaN,
                        column: NaN,
                    });
                });
                break;
            }
            default:
                break;
        }
    }
    return expected;
}

// ===========================================================================
/**
 * The number of the LAST assignment of a property, -1 when none.
 *
 * The last assignment is the effective one, and it is found by line number, never by matching
 * text: the real app assigns the same property three times with the same text.
 */
function findLastProp(props, propName) {
    let idx = -1;
    let best = -Infinity;
    for (let p = 0; p < props.length; p += 1) {
        if (props[p].name === propName && props[p].line > best) {
            best = props[p].line;
            idx = p;
        }
    }
    return idx;
}

// ===========================================================================
/**
 * The value text of an assignment line, as the reader reads it.
 *
 * The text after the first '=', without the trailing comment and the trailing semicolon: the same
 * shape parseComponents stores in the valueText of a property.
 */
function valueOfLine(line) {
    let v = '';
    const eq = line.indexOf('=');
    if (eq === -1) return v;
    let rest = withoutTrailingComment(line.slice(eq + 1));
    rest = rest.trim();
    if (rest !== '' && rest[rest.length - 1] === ';') {
        rest = rest.slice(0, -1).trim();
    }
    v = rest;
    return v;
}

// ===========================================================================
/**
 * TEXT up to its first line comment, outside strings.
 */
function withoutTrailingComment(text) {
    let code = '';
    const n = text.length;
    let k = 0;
    let inString = false;
    while (k < n) {
        const c = text[k];
        if (inString) {
            if (c === "'") {
                if (k + 1 < n && text[k + 1] === "'") {
                    code += text.slice(k, k + 2);
                    k += 2;
                    continue;
                }
                inString = false;
            }
            code += c;
            k += 1;
            continue;
        }
        if (c === "'") {
            if (!isTransposeChar(lastSignificant(code))) inString = true;
            code += c;
            k += 1;
            continue;
        }
        if (c === '%') return code;
        code += c;
        k += 1;
    }
    return code;
}

// ===========================================================================
/**
 * One 'prop\method' key per callback binding.
 */
function callbackKeys(callbacks) {
    return callbacks.map((callback) => `${callback.prop}\\${callback.method}`);
}

// ===========================================================================
/**
 * The line in LINES that assigns the property, 0 when none.
 */
function findAssignmentLine(lines, controlName, propName) {
    const pattern = new RegExp(
        `^app\\.${escapeRegExp(controlName)}\\.${escapeRegExp(propName)}[ \\t]*=[^=]`);
    for (let k = 0; k < lines.length; k += 1) {
        if (pattern.test(lines[k].trim())) return k + 1;
    }
    return 0;
}

// ===========================================================================
/**
 * The assignment line, or the control's creation line.
 *
 * A property or a binding that vanished from the new text has no assignment line to point at.
 * Line 0 would send the owner nowhere, so the control's own creation line in the new text is the
 * fallback (review of Task 10, SF2). When even that is gone the answer stays 0, which the caller
 * shows as a problem without a line.
 */
function lineOrCreation(lines, newControl, controlName, propName) {
    let line = findAssignmentLine(lines, controlName, propName);
    if (line === 0 && newControl !== null && typeof newControl === 'object' &&
            typeof newControl.createLine === 'number' && Number.isFinite(newControl.createLine) &&
            newControl.createLine >= 1 && newControl.createLine <= lines.length) {
        line = newControl.createLine;
    }
    return line;
}

// ===========================================================================
/**
 * Every unowned statement must survive byte for byte.
 *
 * Each unowned statement of the opened model - its whole line span, the exact line contents and
 * each line's own terminator - must still appear in the new text, unchanged.
 *
 * THE SEARCH IS PER STATEMENT, NOT A FORWARD CURSOR. The first version walked a cursor and
 * advanced past every block it found. The real app has unowned statements NESTED inside other
 * unowned statements - an `if ... end` block and the statement inside it are both unowned - so
 * after the outer block the cursor had already passed its children, and validateSave reported
 * seven problems on the real file with NO edit at all (measured 2026-11-25: empty pending list,
 * ok = 0, problems at lines 1187, 1191, 1192, 1193, 1200, 1201 and 1203). A cursor also cannot
 * tell two identical statements apart, and the line numbers move.
 *
 * The search therefore starts at line 1 for every distinct statement: byte identity does not care
 * where a statement sits, and an inserted line above it cannot make an unchanged statement
 * unfindable. What a free search cannot see is a statement that was rewritten INTO another
 * statement's text while that one was deleted, so the number of occurrences is kept honest per
 * distinct block: a block must appear at least as often in the new text as it does in the opened
 * file.
 */
function unownedProblems(model, newLines, newTerminators) {
    const probs = [];
    const keys = [];
    const blocks = [];
    const terms = [];
    const firsts = [];
    const lasts = [];
    const need = [];

    for (const unowned of model.unowned) {
        const span = [];
        for (let line = unowned.line; line <= unowned.endLine; line += 1) span.push(line);
        const block = span.map((line) => model.lines[line - 1]);
        const blockTerm = span.map((line) => model.src.terminators[line - 1]);
        const key = blockKey(block, blockTerm);
        let slot = keys.indexOf(key);
        if (slot === -1) {
            keys.push(key);
            blocks.push(block);
            terms.push(blockTerm);
            firsts.push(unowned.line);
            lasts.push(unowned.endLine);
            need.push(0);
            slot = keys.length - 1;
        }
        need[slot] += 1;
    }

    for (let s = 0; s < keys.length; s += 1) {
        const got = countBlock(newLines, newTerminators, blocks[s], terms[s]);
        if (got < need[s]) {
            probs.push({
                message: `the unowned statement that spans lines ${firsts[s]}-${lasts[s]} of the opened file is not byte-identical in the new text`,
                line: firsts[s],
            });
        }
    }

    return probs;
}

// ===========================================================================
/**
 * One string that stands for a block, lines and terminators apart.
 */
function blockKey(block, blockTerm) {
    return block.map((line, k) => `${line}\u0001${blockTerm[k]}\u0001`).join('');
}

// ===========================================================================
/**
 * How many times BLOCK stands in LINES, scanning forward once.
 */
function countBlock(lines, terminators, block, blockTerm) {
    let got = 0;
    let from = 1;
    while (true) {
        const at = findBlock(lines, terminators, block, blockTerm, from);
        if (at === 0) return got;
        got += 1;
        from = at + block.length;
    }
}

// ===========================================================================
/**
 * The first position at or after FROM where the block stands unchanged, 0 when none.
 */
function findBlock(lines, terminators, block, blockTerm, from) {
    const n = lines.length;
    const len = block.length;
    for (let start = from; start <= n - len + 1; start += 1) {
        let same = true;
        for (let k = 0; k < len; k += 1) {
            if (lines[start + k - 1] !== block[k] ||
                    terminators[start + k - 1] !== blockTerm[k]) {
                same = false;
                break;
            }
        }
        if (same) return start;
    }
    return 0;
}

// ===========================================================================
/**
 * The terminators, the final newline and the byte-order mark.
 */
function shapeProblems(model, newText, newTerminators) {
    const probs = [];

    const oldTerminators = model.src.terminators;
    const used = [...new Set(newTerminators)];
    for (const t of used) {
        if (t === '') continue;   // the final newline is checked on its own, below
        if (!oldTerminators.includes(t)) {
            probs.push({
                message: `the new text uses the line ending ${eolName(t)}, which the file does not use`,
                line: 0,
            });
        }
    }

    const newFinal = newTerminators.length > 0 &&
        newTerminators[newTerminators.length - 1] !== '';
    if (newFinal !== model.src.finalNewline) {
        probs.push({
            message: newFinal
                ? 'the new text ends with a final newline, but the file as opened has none'
                : 'the new text loses the final newline the file has',
            line: 0,
        });
    }

    if (newText !== '' && newText[0] === '\uFEFF') {
        probs.push({
            message: 'the new text begins with a byte-order mark character, but the mark belongs to the writer and would be written twice',
            line: 0,
        });
    }

    return probs;
}

// ===========================================================================
/**
 * A readable name for a line terminator.
 */
function eolName(t) {
    if (t === '\r\n') return 'CRLF';
    if (t === '\n') return 'LF';
    return `(char codes [${[...t].map((c) => c.codePointAt(0)).join(' ')}])`;
}

// ===========================================================================
/**
 * Split TEXT into [lines, terminators].
 *
 * The split of readAppSource, kept line for line: a CRLF is one terminator, a lone LF is one, a
 * lone CR belongs to its line, and the last line of a text that ends with no newline carries ''.
 */
function splitText(text) {
    const cr = '\r';
    const lf = '\n';
    const lines = [];
    const terminators = [];
    let start = 0;
    const n = text.length;
    for (let k = 0; k < n; k += 1) {
        if (text[k] === lf) {
            if (k > start && text[k - 1] === cr) {
                lines.push(text.slice(start, k - 1));
                terminators.push(cr + lf);
            } else {
                lines.push(text.slice(start, k));
                terminators.push(lf);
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
 * True when a quote after C is a transpose and not a string.
 */
function isTransposeChar(c) {
    if (c === '') return false;
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c === '_' || c === ')' || c === ']' ||
        c === '}' || c === '.' || c === "'";
}

// ===========================================================================
/**
 * The last character of TEXT that is not a space.
 */
function lastSignificant(text) {
    for (let k = text.length - 1; k >= 0; k -= 1) {
        if (text[k] !== ' ' && text[k] !== '\t') return text[k];
    }
    return '';
}

// ===========================================================================
/**
 * True when the two byte arrays hold the same bytes - v1's isequal on two uint8 columns.
 */
function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let k = 0; k < a.length; k += 1) {
        if (a[k] !== b[k]) return false;
    }
    return true;
}

// ===========================================================================
/**
 * TEXT with every character that means something to a regular expression escaped - v1's
 * regexptranslate('escape').
 */
function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

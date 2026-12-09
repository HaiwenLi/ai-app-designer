// Planning one edit of a model: no node: import, no DOM, no file is written, and nothing of a
// value's text is ever evaluated - literalInfo reads it without running it.
import { literalInfo } from './literalInfo.mjs';
import { propertyTable } from './propertyTable.mjs';
import { callbackMethodName, MATLAB_KEYWORDS } from './callbackMethodName.mjs';
import { addControlNameTaken } from './place.mjs';
import { controlSpans, solelyBoundMethods, blockGroup } from './opsSpans.mjs';
import { fileTokenOf } from './parseComponents.mjs';
import { isAnonymousName, internalRefusalOf } from './anonymousControls.mjs';
import { sizeListLiteral } from './rectsOf.mjs';
import { blockMarkerOf, blockStep, commentStart, codeOutsideStrings, isTransposeAt, isCommentLine, splitCode, splitStatements } from './matlabLex.mjs';

// True when NAME is a local container's synthetic name - '$' plus the file's variable, counted
// on a rebind ('$gMain', '$gMain$2'). The parse never answers '$root', so a plain '$' prefix is
// the whole rule; UIFigure does not carry it and is not local. A local name is refused before
// any other refusal by every structural planner and by setPosition, and by the applyOps replay
// skip (Task 5): no operation may rewrite a line for one.
function isLocalName(name) {
    return typeof name === 'string' && name.startsWith('$');
}

// ===========================================================================
// The exact derived-argument sentence of the factory-DISPLAY slice (ruling Q6): an edit
// whose only source would be a factory default refuses before any op - the factory body
// line is provenance, not a call-site assignment to rewrite. The internal-control
// sentence and its helpers live in anonymousControls.mjs beside the reserved identities.
function derivedFactoryRefusal(name, prop, method) {
    return `the property ${prop} of ${name} is derived from factory method ${method}, `
        + 'so it has no direct call-site assignment to edit';
}

// The first derived creation argument named PROP of a factory-projected control, or
// undefined - a real later property line always outranks the derived default.
function derivedArgOf(control, prop) {
    return (Array.isArray(control.args) ? control.args : [])
        .find((entry) => entry.derived === true && entry.name === prop);
}

/**
 * [OP, REASON] = makeOp(MODEL, KIND, CONTROLNAME, ARG, VALUETEXT) plans one change to the file
 * that MODEL describes. OP is empty, with a REASON that says why, when the change cannot be made
 * safely; REASON is empty when it can. The operation is applied later, by applyOps, and nothing is
 * written to any file here.
 *
 * KIND is one of three:
 *
 *   'setProperty'  ARG is the property name, VALUETEXT the new value.
 *   'setPosition'  ARG is the new position [left bottom width height], in the coordinate system of
 *                  the control's parent, as the file stores it; VALUETEXT is empty.
 *   'addCallback'  ARG is the callback property name, for example 'ValueChangedFcn'; VALUETEXT is
 *                  empty.
 *
 * The operation carries KIND, CONTROL, PROP, LINE (the line it applies to), EXPECT (the text it
 * expects to find at that line) and TEXT (the new text), plus METHOD, the generated method name,
 * for 'addCallback'. For 'addCallback', LINE is the line the binding is inserted after and TEXT is
 * the binding line; the empty method that goes with it is built by applyOps, at the end of the
 * callbacks block.
 *
 * A property that is assigned more than once is anchored on the LAST assignment by line number,
 * never by matching text: the real app assigns the same property three times in a row with the
 * same text, so content matching would hit the wrong line.
 *
 * Refused, with a reason:
 *   a value that is not a literal                 ('setProperty')
 *   a control that has no Position line           ('setPosition')
 *   a control that is placed by a grid            ('setPosition', and 'setProperty' of Position:
 *                  the grid owns the geometry. Layout.Row and Layout.Column are ordinary
 *                  property edits (design 7.1), and the control's other literal properties
 *                  stay editable.)
 *   a callback property the kind does not have    ('addCallback')
 *   a method name that already exists in the class ('addCallback')
 *   a method name that is not a legal identifier or is a keyword ('addCallback')
 *   a callback that is already bound               ('addCallback')
 *   a property the file never assigns              ('setProperty': an operation is line-anchored, so
 *                  a property without a line has nothing to anchor on - unless a paired
 *                  creation argument carries it, in which case the one value is spliced into
 *                  the creation line, every other byte of that line staying; only
 *                  'addCallback' inserts lines.)
 *   a later unowned statement that assigns the same property a value that is not a literal: the
 *                  real app writes a literal UIFigure.Position and then centers it with round(...),
 *                  so editing the literal would not move the window.
 *   a local ('$'-prefixed) control name ('setPosition': its Position cannot be edited; the
 *                  structural planners refuse their own local names, see each one)
 *   a control the file does not create, or a kind that is not one of the three
 *
 * Deviations from v1 (uid.makeOp):
 *   - a struct became a plain object and each struct array an array of plain objects; the arrays of
 *     props, callbacks, unowned, methods and controls are the reader's own arrays.
 *   - v1's asChar is kept, under its name: a value that is not a string is no text at all.
 *   - v1's laterUnownedAssignment answers [] when no later statement assigns the property; here it
 *     answers 0, because a line number is 1-based and 0 is never one.
 *   - v1's findControl answers [] when the control is absent; here it answers -1.
 *   - two local helpers are new in the port, where v1 had none of the name: generalText, the ten
 *     significant digits a fraction is written with, and escapeRegExpText, which stands in for v1's
 *     regexptranslate('escape') in laterUnownedAssignment's pattern.
 *   - a number of a position is written with ten significant digits, close to the way '%.10g'
 *     writes it, so that 220.1 + 0.2 is written 220.3 and never 220.29999999999998. A whole number
 *     keeps no point, as the app files write it. The one place the forms differ: a magnitude that
 *     goes to the exponent form is taken at e < -6 here (JavaScript's toPrecision, so 1e-7) where
 *     MATLAB takes it at e < -4 (so 1e-07). The values are equal and both literals are valid
 *     MATLAB; only the spelling differs.
 *
 * Nothing from the file is evaluated. Values are read with literalInfo, which never runs the text
 * it is given.
 *
 * Errors:
 *   none. Every refusal the file allows is a reason, never a throw. A model that is not the object
 *   that parseComponents returned is refused as a control the file does not create, because
 *   findControl finds no control in it; a model that carries controls but no lines throws a
 *   TypeError at the anchor, as v1's indexing did, and the reader always gives both.
 *
 * See also applyOps, literalInfo, parseComponents.
 */
export function makeOp(model, kind, controlName, arg, valueText) {
    let op = [];
    let reason = '';

    kind = asChar(kind);
    controlName = asChar(controlName);

    if (kind === '') {
        reason = 'the operation kind must be given';
        return [op, reason];
    }

    // --- the control ------------------------------------------------------------
    const idx = findControl(model, controlName);
    if (idx < 0) {
        reason = `the file does not create a control called ${controlName}, so no operation can name it`;
        return [op, reason];
    }
    const control = model.controls[idx];

    switch (kind) {
        case 'setProperty':
            return makeSetProperty(model, control, arg, valueText);
        case 'setPosition':
            return makeSetPosition(model, control, arg);
        case 'addCallback':
            return makeAddCallback(model, control, arg);
        default:
            reason = `the operation kind ${kind} is not one of setProperty, setPosition, addCallback`;
            return [op, reason];
    }
}

// ===========================================================================
// Plan the rewrite of a property's value. The written line keeps the file's own shape: the
// last assignment's line with the left-hand side the file itself uses - the variable head a
// local container's file writes, `app.Name` for an app-bound control - or, when the file
// assigns the property nowhere and the creation call carries it as a name-value pair, a
// splice of that one pair into the creation line, every other byte of the line staying.
// Nothing of a value's text is ever evaluated.
function makeSetProperty(model, control, propName, valueText) {
    let op = [];
    let reason = '';
    propName = asChar(propName);
    valueText = asChar(valueText).trim();

    // an internal factory control refuses before everything (the factory-DISPLAY slice,
    // ruling Q6): no standalone edit may touch it, whatever the value's shape
    const internal = internalRefusalOf(control.name, control);
    if (internal !== '') {
        return [[], internal];
    }

    // The size lists of a grid ({25, '1x'} and kin) are literals for RowHeight and
    // ColumnWidth, the way parseComponents reads them; literalInfo refuses a mixed cell.
    const info = literalInfo(valueText);
    if (!info.isLiteral && !isSizeListProp(propName, valueText)) {
        reason = `the value is not a literal: ${info.reason}`;
        return [op, reason];
    }

    // an anonymous control's Position is not editable (Task C, ruling Q5), the same words
    // makeSetPosition refuses with
    if (control.anonymous === true && propName === 'Position') {
        reason = `the control ${control.name} is anonymous, so its Position cannot be edited`;
        return [op, reason];
    }

    // A grid decides where its child stands, so its Position stays the grid's (design 7.1);
    // Layout.Row and Layout.Column are the cell, and edit like any other property.
    if (control.gridPlaced && propName === 'Position') {
        reason = `the control ${control.name} is placed by a grid, so its Position is read-only`;
        return [op, reason];
    }

    // An auto-placed child's place is MATLAB's (slice A): the file has no Layout line to
    // edit, and its Position (when the file writes one) is not the rectangle the page
    // places with - both edits refuse before the no-line path; a Text edit still goes
    // through.
    if (control.autoPlaced === true) {
        if (propName === 'Layout.Row' || propName === 'Layout.Column') {
            reason = `the control ${control.name} is auto-placed by MATLAB, so the file has no Layout line to edit`;
            return [op, reason];
        }
        if (propName === 'Position') {
            reason = `the control ${control.name} is auto-placed by MATLAB, so its Position cannot be edited`;
            return [op, reason];
        }
    }

    const props = control.props.filter((prop) => prop.name === propName);
    // the line the operation anchors on: the last assignment, or the creation line a pair
    // splice rewrites - by line number, never by matching text
    const line = props.length === 0
        ? control.createLine
        : Math.max(...props.map((prop) => prop.line));

    if (props.length === 0) {
        // A factory-projected result never splices into its call line: the line is the
        // factory call, not a call-site property line (ruling Q6). A derived-only match
        // refuses with the derived sentence; anything else has no line to anchor on.
        if (control.factory !== undefined) {
            const derived = derivedArgOf(control, propName);
            reason = derived !== undefined
                ? derivedFactoryRefusal(control.name, propName, control.factory.method)
                : `the control ${control.name} has no line that assigns the property ${propName}, so there is no line to anchor the operation on`;
            return [op, reason];
        }
        // the splice rewrites ONE physical line - the creation line - so a line that
        // carries another statement refuses with the props arm's own sentence (the
        // gemini round-2 core family, ruling C1): the mirror-argument neighbor case
        // can no longer be rewritten into a spurious refusal at the save gate - the
        // edit refuses here, at the press.
        if (splitStatements(model.lines[control.createLine - 1]).length > 1) {
            reason = sharedLineRefusal(control.name, propName);
            return [op, reason];
        }
        const spliced = spliceCreationPair(model, control, propName, valueText);
        if (spliced === null) {
            reason = `the control ${control.name} has no line that assigns the property ${propName}, so there is no line to anchor the operation on`;
            return [op, reason];
        }
        op = spliced;
    } else {
        // the apply replaces ONE physical line, so a prop that shares its line with another
        // statement refuses - the same honesty the continuation check below keeps: the
        // rewrite would take the neighbor statement's bytes with it. The read side owns such
        // a line only when every statement on it is an owned shape, so the refusal alone
        // keeps its bytes stable.
        if (splitStatements(model.lines[line - 1]).length > 1) {
            reason = sharedLineRefusal(control.name, propName);
            return [op, reason];
        }
        // the same continuation check the reparent planner makes (the review round's
        // re-rule): the apply replaces one physical line, so a property written across
        // `...` continuation lines would keep its old fragments behind the rewritten line.
        // The Position arm keeps its own heuristic (the joined-bracket shape it judges);
        // every other prop detects the continuation with splitCode's continued flag - the
        // sentence names the prop, the Position spelling stays byte-identical.
        if (propName === 'Position') {
            const anchorProp = props.find((prop) => prop.line === line);
            if (positionSpansContinuationLines(model, control.name, anchorProp)) {
                reason = continuationRefusal(control.name, 'edited');
                return [op, reason];
            }
        } else if (statementContinuationLines(model, line)) {
            reason = continuationRefusal(control.name, 'edited', propName);
            return [op, reason];
        }
        const expect = model.lines[line - 1];
        op = {
            kind: 'setProperty',
            control: control.name,
            prop: propName,
            line,
            expect,
            text: /^[ \t]*/.exec(expect)[0] +
                `${headOf(control.name)}.${propName} = ${valueText};` +
                trailingComment(expect),
            method: '',
        };
    }

    const later = laterUnownedAssignment(model, control.name, propName, line);
    if (later !== 0) {
        reason = `a later statement (line ${later}) assigns ${control.name}.${propName} a value that is not a literal, so this edit could be overridden at run time`;
        return [[], reason];
    }
    return [op, reason];
}

// ===========================================================================
// The left-hand side's head of a written line: the file's own token when the control has one
// (a local container's variable, or the figure), app.NAME otherwise - never the app.$
// spelling, which no MATLAB file can carry.
function headOf(controlName) {
    const token = fileTokenOf(controlName);
    return token !== '' ? token : `app.${controlName}`;
}

// ===========================================================================
// True when PROPNAME is one of the grid's size lists and VALUETEXT parses as one.
// Exported for sessionValues, whose value reader must find the same pairs the splice does.
export function isSizeListProp(propName, valueText) {
    if (propName !== 'RowHeight' && propName !== 'ColumnWidth') return false;
    return sizeListLiteral(valueText) !== null;
}

// ===========================================================================
// The setProperty op that splices VALUETEXT into the creation line's own 'PROPNAME' pair -
// the pair whose value the scanner read as a literal (or as a size list, for the grid's
// size lists) - or null: no such pair, or bytes the scan cannot match. The pair is found
// by its position, the way the scanner read the arguments, never by the name bytes alone:
// a name sits where a name slot sits, and a value that merely reads the same never takes
// it. The op anchors on the creation line and rewrites it with the indent, the head, the
// other arguments and the terminator kept; only the one value's bytes change.
function spliceCreationPair(model, control, propName, valueText) {
    const argIndex = control.args.findLastIndex((arg) => arg.paired && arg.name === propName &&
        (arg.isLiteral === true || isSizeListProp(propName, arg.valueText)));
    if (argIndex < 0) return null;
    const expect = model.lines[control.createLine - 1];
    const tail = trailingComment(expect);
    const code = expect.slice(0, expect.length - tail.length);
    const indent = /^[ \t]*/.exec(code)[0];
    const spans = lineCallArgs(code, indent.length);
    if (spans === null) return null;
    // the line's own arguments carry the model's: a paired argument takes the name's span
    // and the value's span, a positional one its single span, in order, behind the parent
    // (and a peeled size matrix) that the call carries but the model does not
    let spanCount = 0;
    for (const arg of control.args) spanCount += arg.paired === true ? 2 : 1;
    const offset = spans.length - spanCount;
    if (offset < 0) return null;
    let at = offset;
    for (let k = 0; k < argIndex; k += 1) at += control.args[k].paired === true ? 2 : 1;
    const name = spans[at];
    const value = spans[at + 1];
    if (name === undefined || value === undefined) return null;
    if (!isNameSpan(code, name, propName)) return null;
    const text = spliceValueSpan(code, tail, value, control.args[argIndex].valueText, valueText);
    if (text === null) return null;
    return {
        kind: 'setProperty',
        control: control.name,
        prop: propName,
        line: control.createLine,
        expect,
        text,
        method: '',
    };
}

// ===========================================================================
// The spans of the creation call's own arguments on the line CODE (without its comment
// tail): each argument between the call's parentheses, at the commas of the call's own
// depth - or null when the line carries no call, a bracket before it, or an unclosed one.
// A quote starts a string unless the character immediately before it transposes.
function lineCallArgs(code, from) {
    const spans = [];
    let depth = 0;
    let start = -1;
    let k = from;
    while (k < code.length) {
        const c = code[k];
        if (c === '\'' || c === '"') {
            // a double quote never transposes - the transpose test belongs to the apostrophe
            // alone (the DQ ruling). Both quotes close at their own kind, the doubled quote
            // staying inside the string.
            if (c === '\'' && isTransposeAt(code, k)) {
                k += 1;
                continue;
            }
            const close = endOfString(code, k, c);
            if (close < 0) return null;
            k = close + 1;
            continue;
        }
        if (c === '(') {
            if (depth === 0) start = k + 1;
            depth += 1;
            k += 1;
            continue;
        }
        if (c === '{' || c === '[') {
            if (depth === 0) return null;      // nothing of a creation stands before the call
            depth += 1;
            k += 1;
            continue;
        }
        if (c === ')') {
            if (depth === 0) return null;
            if (depth === 1) {
                spans.push({ start, end: k });
                return spans;
            }
            depth -= 1;
            k += 1;
            continue;
        }
        if (c === '}' || c === ']') {
            if (depth === 0) return null;
            depth -= 1;
            k += 1;
            continue;
        }
        if (c === ',' && depth === 1) {
            spans.push({ start, end: k });
            start = k + 1;
            k += 1;
            continue;
        }
        k += 1;
    }
    return null;
}

// ===========================================================================
// True when the span SPAN of CODE reads as the quoted string NAME - the way the scanner
// names a pair: a literal string and nothing else.
function isNameSpan(code, span, propName) {
    const trimmed = code.slice(span.start, span.end).trim();
    if (trimmed === '' || (trimmed[0] !== '\'' && trimmed[0] !== '"')) return false;
    const info = literalInfo(trimmed);
    return info.isLiteral && info.value === propName;
}

// ===========================================================================
// The line CODE (without its comment tail) with the span SPAN's value replaced by NEWVALUE
// - or null: bytes that are not exactly what the scanner read (OLDTEXT). Only the trimmed
// value span changes.
function spliceValueSpan(code, tail, span, oldText, newValue) {
    const raw = code.slice(span.start, span.end);
    const trimmed = raw.trim();
    if (trimmed !== oldText.trim()) return null;
    const lead = raw.length - raw.trimStart().length;
    const at = span.start + lead;
    return code.slice(0, at) + newValue + code.slice(at + trimmed.length) + tail;
}

// ===========================================================================
// The index of the quote that closes the string whose opening quote is at FROM, or -1: the
// doubled quotes inside stay in the string.
function endOfString(code, from, quote = "'") {
    let k = from + 1;
    while (k < code.length) {
        if (code[k] === quote) {
            if (k + 1 < code.length && code[k + 1] === quote) {
                k += 2;
                continue;
            }
            return k;
        }
        k += 1;
    }
    return -1;
}

// ===========================================================================
// Plan the rewrite of the Position line of a control.
function makeSetPosition(model, control, pos) {
    let op = [];
    let reason = '';

    // an internal factory control refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6): its reserved identity is not a local container's
    const internal = internalRefusalOf(control.name, control);
    if (internal !== '') {
        return [[], internal];
    }

    // a local container's Position is not editable (Task 5): no op may write app.$ into the file
    if (isLocalName(control.name) && !isAnonymousName(control.name)) {
        reason = `the control ${control.name} is a local container, so its Position cannot be edited`;
        return [op, reason];
    }

    // an anonymous control's Position is not editable (Task C, ruling Q5): its place is the
    // file's own creation line, which no Position rewrite may take
    if (isAnonymousName(control.name)) {
        reason = `the control ${control.name} is anonymous, so its Position cannot be edited`;
        return [op, reason];
    }

    // an auto-placed child's place is its grid's (slice A): the Position line the file may
    // write is not the rectangle the page places with, so the edit refuses before the
    // finite-numbers check
    if (control.autoPlaced === true) {
        reason = `the control ${control.name} is auto-placed by MATLAB, so its Position cannot be edited`;
        return [op, reason];
    }

    const fourFinite = Array.isArray(pos) && pos.length === 4 &&
        pos.every((v) => typeof v === 'number' && Number.isFinite(v));
    if (!fourFinite) {
        reason = 'the position must be four finite numbers';
        return [op, reason];
    }
    if (control.gridPlaced) {
        reason = `the control ${control.name} is placed by a grid, so it has no position of its own`;
        return [op, reason];
    }

    const props = control.props.filter((prop) => prop.name === 'Position');
    if (props.length === 0) {
        // a factory-projected result's Position with no real line and a derived default
        // refuses with the derived sentence (ruling Q6); without a derived default the
        // standing no-line sentence keeps
        if (control.factory !== undefined && derivedArgOf(control, 'Position') !== undefined) {
            reason = derivedFactoryRefusal(control.name, 'Position', control.factory.method);
            return [op, reason];
        }
        reason = `the control ${control.name} has no Position line`;
        return [op, reason];
    }

    const line = Math.max(...props.map((prop) => prop.line));
    // the same continuation check the reparent and setProperty planners make (the review
    // round's re-rule): the drag, the resize, the nudge and the typed position all land
    // here, and the apply replaces one physical line - a Position the reader joined across
    // `...` continuation lines refuses here at the plan
    const anchorProp = props.find((prop) => prop.line === line);
    if (positionSpansContinuationLines(model, control.name, anchorProp)) {
        reason = continuationRefusal(control.name, 'edited');
        return [op, reason];
    }
    // the same shared-line honesty the setProperty planner keeps (the fix round): the apply
    // replaces ONE physical line, so a Position that shares its line with another statement
    // would take the neighbor's bytes with it
    if (splitStatements(model.lines[line - 1]).length > 1) {
        reason = sharedLineRefusal(control.name, 'Position');
        return [op, reason];
    }
    const later = laterUnownedAssignment(model, control.name, 'Position', line);
    if (later !== 0) {
        reason = `a later statement (line ${later}) assigns ${control.name}.Position a value that is not a literal, so this edit could be overridden at run time`;
        return [op, reason];
    }
    const expect = model.lines[line - 1];
    const text = /^[ \t]*/.exec(expect)[0] +
        `app.${control.name}.Position = ${positionText(pos)};` +
        trailingComment(expect);

    op = {
        kind: 'setPosition',
        control: control.name,
        prop: 'Position',
        line,
        expect,
        text,
        method: '',
    };
    return [op, reason];
}

// ===========================================================================
// Plan the binding line and the empty method of a callback.
function makeAddCallback(model, control, propName) {
    let op = [];
    let reason = '';
    propName = asChar(propName);

    // an internal factory control refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6): no binding line is ever written into a projected subtree
    const internal = internalRefusalOf(control.name, control);
    if (internal !== '') {
        return [[], internal];
    }

    // a local container refuses before any other refusal (the family rule; the fix round's
    // third finding): its binding line would write app.$, and the method name would carry
    // the synthetic name
    if (isLocalName(control.name) && !isAnonymousName(control.name)) {
        reason = `the control ${control.name} is a local container, so it cannot gain a callback`;
        return [op, reason];
    }

    // an anonymous control refuses before any other refusal (Task C, ruling Q5): no callback
    // method is ever written for a creation the file assigns to nothing
    if (isAnonymousName(control.name)) {
        reason = `the control ${control.name} is anonymous, so it cannot gain a callback`;
        return [op, reason];
    }

    const variant = controlVariant(control);
    const allowed = propertyTable(control.type, false, variant);
    let allowedNames = [];
    if (allowed.length > 0) {
        allowedNames = allowed.filter((row) => row.kind === 'callback').map((row) => row.name);
    }
    let has = false;
    if (allowedNames.length > 0) {
        has = allowedNames.includes(propName);
    }
    if (!has) {
        if (variant === '') {
            reason = `a ${control.type} has no callback property ${propName}, so that callback cannot be added`;
        } else {
            reason = `a ${control.type} of style ${variant} has no callback property ${propName}, so that callback cannot be added`;
        }
        return [op, reason];
    }

    const bound = control.callbacks.filter((cb) => cb.prop === propName);
    if (bound.length > 0) {
        reason = `the callback ${propName} of ${control.name} is already bound, to the method ${bound[0].method}`;
        return [op, reason];
    }

    const [methodName, nameReason] = callbackMethodName(control.name, propName);
    if (methodName === '') {
        reason = nameReason;
        return [op, reason];
    }

    const taken = [...model.methods.map((method) => method.name),
        ...model.controls.map((entry) => entry.name)];
    if (taken.includes(methodName)) {
        let k = 2;
        while (taken.includes(`${methodName}${k}`)) k += 1;
        const suggestion = `${methodName}${k}`;
        reason = `the method name ${methodName} already exists in the class; ${suggestion} does not exist yet`;
        return [op, reason];
    }

    // Decision N (Task 38, the shelved design's 7.7): the two impossible cases refuse here, at
    // the press, so nothing is queued for a Save to silently drop. The methods the class holds
    // decide where the empty method can go: after the last method that is a callback, or -
    // when no method of the class is a callback - right before the close-request function. A
    // class with neither, and a class with no methods of its own at all, have no place.
    const boundNames = [];
    for (const entry of model.controls) {
        for (const callback of entry.callbacks) {
            if (typeof callback.method === 'string' && callback.method !== '') boundNames.push(callback.method);
        }
    }
    if (!Array.isArray(model.methods) || model.methods.length === 0) {
        reason = 'the file has no methods block to add the callback method to';
        return [op, reason];
    }
    if (boundNames.length === 0
            && !model.methods.some((method) => typeof method.name === 'string'
                && method.name.endsWith('CloseRequest'))) {
        reason = 'the class has no callback method and no close-request function, '
            + 'so the callback method has no place';
        return [op, reason];
    }

    let line = control.props.length === 0
        ? control.createLine
        : Math.max(...control.props.map((prop) => prop.line));
    while (line < model.lines.length && splitCode(model.lines[line - 1]).continued) line += 1;
    const expect = model.lines[line - 1];
    const text = `${control.indent}app.${control.name}.${propName} = createCallbackFcn(app, @${methodName}, true);`;

    op = {
        kind: 'addCallback',
        control: control.name,
        prop: propName,
        line,
        expect,
        text,
        method: methodName,
    };
    return [op, reason];
}

// ===========================================================================
// Plan the removal of a control - or of a container with its descendants - from the file.
//
// NAMES is an array of the control names to delete; a container's descendants join the set
// here, appended in the file's creation order, so the op is one plain { kind: 'deleteControl',
// names } that survives a round-trip. The lines the op removes are computed at apply time,
// from the file as it stands then (opsSpans.spansInLines); nothing is planned against line
// numbers here.
//
// The split is resolved by decision D2 of the v2 design (G16, 7.2, V3 agree): the delete
// removes every callback method ONLY the set binds; a method a survivor still binds KEEPS -
// the method and the survivor's binding line stay, byte-exact, and nothing refuses for it.
// The press refuses the UNDECIDED split - a sole method the file references outside the
// set's bindings (the outside-reference check below the set walk does that, its reason
// unchanged) - and the dangling line: a property line, a binding or an axes label that the
// reader owns but the block does not hold would dangle after the block was taken out.
// A local ('$'-prefixed) name in the set - given, or a descendant the delete would take -
// refuses before any of that (Task 5).
//
// [null, reason] when the delete cannot be made; [op, ''] when it can.
export function makeDeleteControl(model, names) {
    let op = null;
    let reason = '';

    if (!Array.isArray(names)) {
        reason = 'the delete must be given an array of the control names to delete';
        return [op, reason];
    }
    const given = [];
    for (const entry of names) {
        if (typeof entry !== 'string' || entry === '') {
            reason = 'every name of the delete must be the text of a control name';
            return [op, reason];
        }
        if (!given.includes(entry)) given.push(entry);
    }
    if (given.length === 0) {
        reason = 'the delete must name at least one control to delete';
        return [op, reason];
    }
    for (const name of given) {
        if (findControl(model, name) < 0) {
            reason = `the file does not create a control called ${name}, so no operation can name it`;
            return [op, reason];
        }
    }

    // the set: the names given, then their descendants, appended in the file's creation order
    const set = given.slice();
    let grew = true;
    while (grew) {
        grew = false;
        for (const control of model.controls) {
            if (!set.includes(control.name) && set.includes(control.parent)) {
                set.push(control.name);
                grew = true;
            }
        }
    }

    // an anonymous name in the set refuses before the local check (Task C, ruling Q5): the
    // misleading local-container sentence must never name a reserved `$anonymous@` name
    for (const name of set) {
        if (isAnonymousName(name)) {
            reason = `the control ${name} is anonymous, so it cannot be deleted`;
            return [op, reason];
        }
    }

    // an internal factory identity refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6) - but in SET ORDER: a name given, then the descendants the delete
    // would take, so a local ancestor given by name keeps its standing local sentence and
    // a projected descendant refuses with the reserved one when nothing earlier fires
    for (const name of set) {
        const internal = internalRefusalOf(name);
        if (internal !== '') {
            return [null, internal];
        }
        if (isLocalName(name)) {
            reason = `the control ${name} is a local container, so it cannot be deleted`;
            return [op, reason];
        }
    }

    // the shared-line refusal of the cross-review fix round: a block line that carries a
    // neighbor's statement (another control's or an unowned one) would be taken out with
    // the delete, and the neighbor's bytes are not the delete's to take. The same-control
    // statements that share a line (the six calib Layout lines) are not neighbors - the
    // delete works there exactly as before.
    for (const name of set) {
        const spans = controlSpans(model, name);
        // no single creation block - a creation the reader could not pin (a commented-out
        // copy or a forged model) - leaves no block the delete may take out
        if (spans.blockLines.length === 0) {
            reason = `the control ${name} has no single creation block the delete can remove`;
            return [op, reason];
        }
        if (spans.neighborLine > 0) {
            reason = `the control ${name} shares its line with another statement, so it must `
                + 'stand on its own line before it can be deleted';
            return [op, reason];
        }
    }

    // decision D2: only the methods the set alone bound go - a method a survivor still binds
    // keeps, so a shared entry refuses nothing here
    const { sole } = solelyBoundMethods(model, set);

    // the lines the scan may not judge: the set's binding lines, and each sole method's own
    // span with the comment lines above its function line, for they all go away together
    const exclusions = new Set();
    for (const name of set) {
        for (const line of controlSpans(model, name).bindingLines) exclusions.add(line);
    }
    for (const methodName of sole) {
        const record = model.methods.find((method) => method.name === methodName);
        if (record === undefined) {
            reason = `the callback method ${methodName} has no definition the reader found, `
                + 'so the delete cannot take it out';
            return [op, reason];
        }
        let start = record.startLine;
        while (start - 2 >= 0 && isCommentLine(model.lines[start - 2]) && blockMarkerOf(model.lines[start - 2]) === 'none') start -= 1;
        for (let n = start; n <= record.endLine; n += 1) exclusions.add(n);
    }
    for (const methodName of sole) {
        const hit = outsideReference(model.lines, methodName, exclusions);
        if (hit > 0) {
            reason = `the callback method ${methodName} is referenced at line ${hit}, outside `
                + 'the bindings of the controls being deleted, so the split cannot be decided '
                + 'from the file';
            return [op, reason];
        }
    }

    // everything the reader owns of each name must sit inside the name's block, or the delete
    // would leave it dangling
    for (const name of set) {
        const outside = firstLineOutsideTheBlock(model, name);
        if (outside > 0) {
            reason = `a line of the control ${name} sits at line ${outside}, outside the `
                + 'creation block the delete would remove, so the file cannot be taken apart';
            return [op, reason];
        }
    }

    op = { kind: 'deleteControl', names: set };
    return [op, reason];
}

// ===========================================================================
// Plan the rename of a control - the owned references only.
//
// [null, reason] when the rename cannot be made; [{ kind: 'renameControl', from, to }, ''] when
// it can. The apply case rewrites, in place, the DECLARATION lines (the name at the start of
// the code part, the class token in the typed column and in the comment left alone) and every
// app.<Old> token in the creation block - the creation line, the property and binding
// lines, and the owned read-only lines such as title(app.Old, ...) that the block holds. The
// callback METHOD names and their binding comments carry no app.<Old> token, so they keep the
// old name - App Designer's own behaviour (decision D3 of the v2 design), which the op's report
// states.
//
// The name rules are makeAddControl's (place.mjs): the new name is an identifier, not a MATLAB
// keyword, and not taken by any control, declared property, method, or app.<New> occurrence
// anywhere in the file - unowned code included. Renaming to the name the control already holds
// refuses as taken (the creation line alone is an app.<Old> occurrence).
//
// The whole-word scan refuses the WHOLE rename: an app.<Old> reference on any line the owned
// regions do not hold - a method body's, unowned code's - cannot be rewritten, and a rewrite
// that missed it would leave a dangling name the re-read comparison fails (Review Focus 3). No
// partial rewrite is ever planned or applied.
export function makeRenameControl(model, from, to) {
    let op = null;
    let reason = '';

    if (typeof from !== 'string' || from === '') {
        reason = 'the rename must be given the name of the control to rename';
        return [op, reason];
    }
    if (typeof to !== 'string' || to === '') {
        reason = 'the rename must be given the new name as text';
        return [op, reason];
    }

    if (findControl(model, from) < 0) {
        reason = `the file does not create a control called ${from}, so no operation can name it`;
        return [op, reason];
    }

    // an anonymous control refuses before the local check (Task C, ruling Q5)
    if (isAnonymousName(from)) {
        reason = `the control ${from} is anonymous, so it cannot be renamed`;
        return [op, reason];
    }

    // an internal factory control refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6): its reserved identity is not the file's own variable
    const internal = internalRefusalOf(from);
    if (internal !== '') {
        return [null, internal];
    }

    // a local name refuses before any other refusal (Task 5): the file's own variable cannot be
    // renamed - the block's lines are the file's own text, not app.<Name> lines the rewrite owns
    if (isLocalName(from)) {
        reason = `the control ${from} is a local container, so it cannot be renamed`;
        return [op, reason];
    }

    // the name rules, makeAddControl's own
    if (!/^[A-Za-z]\w*$/.test(to)) {
        reason = `the name ${to} is not a legal MATLAB identifier, so the rename is refused`;
        return [op, reason];
    }
    if (MATLAB_KEYWORDS.has(to)) {
        reason = `the name ${to} is a MATLAB keyword, so the rename is refused`;
        return [op, reason];
    }
    if (addControlNameTaken(model.lines, model.methods, to)) {
        reason = `the name ${to} is taken in the file, so the rename is refused`;
        return [op, reason];
    }

    // the regions the rename owns: the declaration lines and the creation block, by content -
    // the same spans the delete reads (opsSpans). A line of the control anywhere else - a
    // property line that lost its place in the block, a method body - is a line the apply
    // cannot rewrite in place, so an app.<Old> reference on it refuses the whole rename.
    const spans = controlSpans(model, from);
    if (spans.blockLines.length === 0) {
        reason = `the file does not create a control called ${from}, so no operation can name it`;
        return [op, reason];
    }
    // the shared-line refusal of the cross-review fix round: a line of the owned regions
    // that carries a neighbor's statement (another control's creation, an unowned one) would
    // be rewritten with the rename, and the neighbor's bytes are not the rename's to
    // rewrite. The same-control statements that share a line are not neighbors.
    if (spans.neighborLine > 0) {
        reason = `the control ${from} shares its line with another statement, so it must `
            + 'stand on its own line before it can be renamed';
        return [op, reason];
    }
    const owned = new Set();
    for (const line of spans.declarationLines) owned.add(line);
    for (const line of spans.blockLines) owned.add(line);

    // The whole-word probe of an app.<from> token, and the global pattern the rewrite uses.
    // The boundary is written with the look-around shape the noTrace guard's own rules use:
    // the backslash-b word-boundary spelling of the token would read as a UNC path to the
    // guard's scanner.
    const probe = new RegExp(
        `(?<![A-Za-z0-9_])app\\.${escapeRegExpText(from)}(?![A-Za-z0-9_])`);
    // The probe sees the code head only, outside quoted strings (INVARIANTS 6): an
    // app.<from> inside a string is data, not a reference.
    let commentDepth = 0;
    for (let n = 1; n <= model.lines.length; n += 1) {
        const role = blockMarkerOf(model.lines[n - 1]);
        commentDepth = blockStep(commentDepth, model.lines[n - 1]);
        if (role !== 'none' || commentDepth > 0 || owned.has(n)) continue;
        if (probe.test(codeOutsideStrings(model.lines[n - 1]))) {
            reason = `an app.${from} reference sits at line ${n}, outside the regions the `
                + 'rename owns, so the whole rename is refused and nothing is rewritten';
            return [op, reason];
        }
    }

    op = { kind: 'renameControl', from, to };
    return [op, reason];
}

// ===========================================================================
// Plan the reparent of a control - the parent argument and the rebased Position.
//
// [null, reason] when the reparent cannot be made; [{ kind: 'reparentControl', name, parent },
// ''] when it can. The Position is NOT carried in the op: it is computed at apply, from both
// frames (rebasedPosition in place.mjs). The creation block stays in its sequence (decision D4
// of the v2 design - App Designer exports keep the creations flat), so the apply rewrites the
// parent argument and the Position line in place and no line moves.
//
// The new parent must be in the accepting set - makeAddControl's own parent rules: the app
// root, the uipanels and the uitabs, the parents that position children by pixels (plan
// Changes, 2026-11-29, during Task 3: the original "a tab refuses" line was a plan-text
// error - the set is the placement's own). A local ('$'-prefixed) control refuses, and a move
// into a local parent refuses before any other refusal (Task 5), the replay skip's order. A
// grid and everything
// else refuse with the
// standing words. A control
// that is placed by a grid refuses (its place is the grid's, makeSetPosition's words), a
// control without a Position line refuses (nothing to rebase - a tab refuses here, whose place
// is its group's), and a later unowned statement that assigns the Position refuses as
// makeSetPosition's does. A move into the control itself or one of its descendants refuses:
// the file would error at run time and the frame tables would cycle.
//
// PARENT is '' or '$root' for the figure; the op carries '' for it, as makeAddControl's op does.
export function makeReparentControl(model, name, parent) {
    let op = null;
    let reason = '';

    if (typeof name !== 'string' || name === '') {
        reason = 'the reparent must be given the name of the control to reparent';
        return [op, reason];
    }
    if (typeof parent !== 'string') {
        reason = "the reparent must be given the new parent's name as text";
        return [op, reason];
    }

    if (findControl(model, name) < 0) {
        reason = `the file does not create a control called ${name}, so no operation can name it`;
        return [op, reason];
    }
    const control = model.controls.find((entry) => entry.name === name);

    // an anonymous parent refuses before any other refusal (Task C, ruling Q5): the
    // misleading local-container sentence must never name a reserved `$anonymous@` parent,
    // even when the control itself is a local one
    if (parent !== '' && parent !== '$root' && isAnonymousName(parent)) {
        reason = `the parent ${parent} is anonymous, so a control cannot be moved into it`;
        return [op, reason];
    }

    // an internal factory PARENT refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6, the reparent-into-parent arm): no parent argument is ever
    // rewritten into a projected subtree - the reserved identity's own sentence
    const parentRefusal = internalRefusalOf(parent,
        model.controls.find((entry) => entry.name === parent));
    if (parent !== '' && parent !== '$root' && parentRefusal !== '') {
        return [null, parentRefusal];
    }

    // an anonymous control refuses before the local check (Task C, ruling Q5)
    if (isAnonymousName(name)) {
        reason = `the control ${name} is anonymous, so it cannot be reparented`;
        return [op, reason];
    }

    // an internal factory control refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6): the reserved identity's own sentence, before the standing
    // call-not-owned reparent sentence its assigned siblings keep
    const internal = internalRefusalOf(name, control);
    if (internal !== '') {
        return [null, internal];
    }

    // a local control refuses before any other refusal (Task 5): its place is the file's own
    if (isLocalName(name) && !isAnonymousName(name)) {
        reason = `the control ${name} is a local container, so it cannot be reparented`;
        return [op, reason];
    }

    // a local parent refuses before any other refusal (Task 5) - before the app-root,
    // grid-placed, no-Position and later-override refusals of the control itself, the same
    // order the applyOps replay skip checks ('$root' is the figure's other spelling, never
    // a local container)
    if (parent !== '' && parent !== '$root' && isLocalName(parent) && !isAnonymousName(parent)) {
        reason = `the parent ${parent} is a local container, so a control cannot be moved into it`;
        return [op, reason];
    }

    // a control created INSIDE a local container (the slice-B review fix): its creation line
    // names the bare variable, which no rewrite may replace with app.<...> - the same
    // sentence the applyOps replay skip gives, in the same order ('$root' is the figure's
    // other spelling, never a local container, the exclusion the sibling guards carry)
    if (control.parent !== '$root' && isLocalName(control.parent)) {
        reason = `the control ${name} is created in the local container ${control.parent}, `
            + 'so its parent cannot be rewritten';
        return [op, reason];
    }

    // a factory-created control refuses before the Position machinery: the reparent would
    // rewrite the parent argument inside a call the tool does not own (the continuation-
    // refusal family's structural tail, the verb 'reparented'; the page's structural mapper
    // carries the zh mapping - the press refuses before any edit, so no other table speaks
    // it). The unknown type keeps the sentence at base; a projected factory control carries
    // its creation provenance and refuses with the same sentence (the factory-DISPLAY
    // slice's fix round 1, ruling Q6 - no factory creation's parent argument is ever
    // rewritten, whether the reader typed the control or not)
    if (control.type === 'unknown' || control.factory !== undefined) {
        reason = `the control ${name} is created by a call the tool does not own, so it cannot be reparented`;
        return [op, reason];
    }

    if (control.type === 'uifigure') {
        reason = `the control ${name} is the app root itself, so the reparent is refused`;
        return [op, reason];
    }
    if (control.gridPlaced) {
        reason = `the control ${name} is placed by a grid, so it has no position of its own`;
        return [op, reason];
    }

    // the shared-line honesty (the cursor round-2 fix): the apply's replay rewrites the
    // creation line's parent argument and the Position line in place, so a control whose
    // block line carries a neighbor's statement - the second creation of a two-creation
    // line, continued or not - refuses before the Position machinery: the lying skip
    // "has no Position line" would send the user hunting a line that is not the problem
    if (controlSpans(model, name).neighborLine > 0) {
        reason = `the control ${name} shares its line with another statement, so it must `
            + 'stand on its own line before it can be reparented';
        return [op, reason];
    }

    // the Position line, the last assignment by line number, never by matching text - the line
    // the apply rewrites; a later unowned statement that assigns it would override the rebase
    // at run time, as for makeSetPosition. An auto-placed child has no Position line of its
    // own (slice A): the reparent is the creation-line parent splice alone, so this whole
    // Position block does not apply to one.
    if (control.autoPlaced !== true) {
        const positionProps = control.props.filter((prop) => prop.name === 'Position');
        if (positionProps.length === 0) {
            reason = `the control ${name} has no Position line`;
            return [op, reason];
        }
        const line = Math.max(...positionProps.map((prop) => prop.line));
        // the statement the reader stored must stand on one physical line in the shape the
        // applyOps arm rewrites (the review round's re-rule): a Position the reader joined
        // across `...` continuation lines has no line the apply can splice, so the honest
        // refusal is here at the press and the apply's no-Position-line skip never fires
        // for one
        const anchorProp = positionProps.find((prop) => prop.line === line);
        if (positionSpansContinuationLines(model, name, anchorProp)) {
            reason = continuationRefusal(name, 'reparented');
            return [op, reason];
        }
        // the shared-line honesty (the fix round): the apply's rebase rewrites the Position
        // line in place, so a Position that shares its line with another statement refuses -
        // the neighbor's bytes would ride the rewrite's tail groups
        if (splitStatements(model.lines[line - 1]).length > 1) {
            reason = sharedLineRefusal(name, 'Position', 'reparented');
            return [op, reason];
        }
        const later = laterUnownedAssignment(model, name, 'Position', line);
        if (later !== 0) {
            reason = `a later statement (line ${later}) assigns ${name}.Position a value that is `
                + 'not a literal, so this edit could be overridden at run time';
            return [op, reason];
        }
    }

    // the new parent, and the accepting set
    const isRoot = parent === '' || parent === '$root';
    if (!isRoot) {
        const parentControl = model.controls.find((entry) => entry.name === parent);
        if (parentControl === undefined) {
            reason = `the file has no control ${parent} to place the control in, so the `
                + 'reparent is refused';
            return [op, reason];
        }
        if (parentControl.type !== 'uipanel' && parentControl.type !== 'uitab') {
            reason = `the parent ${parent} is not a container that positions its children by `
                + 'pixels, so the reparent is refused';
            return [op, reason];
        }

        // into the control itself or one of its descendants refuses; the seen set stops a
        // broken parent chain from looping
        let row = parentControl;
        const seen = new Set();
        while (row !== undefined && !seen.has(row.name)) {
            seen.add(row.name);
            if (row.name === name) {
                reason = `the parent ${parent} is the control ${name} itself or one of its `
                    + 'descendants, so the reparent is refused';
                return [op, reason];
            }
            row = model.controls.find((entry) => entry.name === row.parent);
        }
    }

    op = { kind: 'reparentControl', name, parent: isRoot ? '' : parent };
    return [op, reason];
}

// ===========================================================================
// Plan the reorder of a control - the block group past its neighbour's.
//
// [null, reason] when the reorder cannot be made;
// [{ kind: 'reorderControl', name, direction }, ''] when it can. Design 7.5: MATLAB paints
// children in creation order and the file's creation sequence is that order, so the op moves
// the control's block GROUP - its own block plus its descendants' (opsSpans.blockGroup,
// parent-then-child order preserved inside the group) - past the neighbouring sibling's WHOLE
// group: backward means before the previous sibling's group, forward after the next sibling's.
// The op carries only the name and the direction; the apply case finds every line by content
// on the lines the replay holds, and the block's own lines travel byte for byte.
//
// The refusals: a name the file does not create (the standing words), a local ('$'-prefixed)
// name (Task 5), the app root itself, a
// control placed by a grid (its place is the grid's - the standing words), a control with no
// Position line of its own - a tab's place is its group's (the standing words) - the first
// among its siblings moving backward, the last moving forward, and a group the reader cannot
// take out as one run of blocks (a member without a single creation block, or another
// control's block inside the span - the move would carry it).
export function makeReorderControl(model, name, direction) {
    let op = null;
    let reason = '';

    if (typeof name !== 'string' || name === '') {
        reason = 'the reorder must be given the name of the control to reorder';
        return [op, reason];
    }
    if (direction !== 'forward' && direction !== 'backward') {
        reason = "the reorder must be given the direction 'forward' or 'backward'";
        return [op, reason];
    }

    if (findControl(model, name) < 0) {
        reason = `the file does not create a control called ${name}, so no operation can name it`;
        return [op, reason];
    }
    const control = model.controls.find((entry) => entry.name === name);

    // an anonymous control refuses before the local check (Task C, ruling Q5)
    if (isAnonymousName(name)) {
        reason = `the control ${name} is anonymous, so it cannot be reordered`;
        return [op, reason];
    }

    // an internal factory control refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6): the file's creation sequence holds no projected subtree
    const internal = internalRefusalOf(name, control);
    if (internal !== '') {
        return [null, internal];
    }

    // a local control refuses before any other refusal (Task 5): the file's own creation
    // sequence is not the page's to reorder
    if (isLocalName(name) && !isAnonymousName(name)) {
        reason = `the control ${name} is a local container, so it cannot be reordered`;
        return [op, reason];
    }

    if (control.type === 'uifigure') {
        reason = `the control ${name} is the app root itself, so the reorder is refused`;
        return [op, reason];
    }
    if (control.gridPlaced) {
        reason = `the control ${name} is placed by a grid, so it has no position of its own`;
        return [op, reason];
    }

    // the shared-line refusal (the gemini round-2 core family, ruling C4): a block line
    // that carries a neighbor's statement would travel with the moved group - the
    // neighbor's bytes are not the reorder's to take. It refuses before the Position and
    // the sibling machinery, the same honesty the delete, the rename and the reparent keep.
    if (controlSpans(model, name).neighborLine > 0) {
        reason = `the control ${name} shares its line with another statement, so it must `
            + 'stand on its own line before it can be reordered';
        return [op, reason];
    }

    // a control with no Position line of its own has no place of its own to order - a tab's
    // place is its group's, the standing words. An auto-placed child has no Position line
    // by definition (slice A), and it still orders: its place IS the creation sequence, so
    // the move re-places it.
    if (!control.props.some((prop) => prop.name === 'Position') && control.autoPlaced !== true) {
        reason = `the control ${name} has no Position line`;
        return [op, reason];
    }

    // the siblings, in the records' order - that order is the file's creation sequence; the
    // root's name and '$root' mean the same parent
    const parent = control.parent === '$root' ? '' : control.parent;
    const siblings = model.controls
        .filter((entry) => (entry.parent === '$root' ? '' : entry.parent) === parent);
    const at = siblings.findIndex((entry) => entry.name === name);
    if (direction === 'backward' && at === 0) {
        reason = `the control ${name} is already the first of its parent's children, so it `
            + 'cannot move backward';
        return [op, reason];
    }
    if (direction === 'forward' && at === siblings.length - 1) {
        reason = `the control ${name} is already the last of its parent's children, so it `
            + 'cannot move forward';
        return [op, reason];
    }
    const neighbour = direction === 'backward' ? siblings[at - 1] : siblings[at + 1];

    // both groups must come out as one run of blocks - the moved group is cut as a unit and
    // the neighbour's whole group is the boundary it steps past
    const group = blockGroup(model, name);
    if (group.firstLine === 0) {
        reason = `the block group of ${name} is not one run of the members' blocks in the `
            + 'file, so the reorder is refused';
        return [op, reason];
    }
    const neighbourGroup = blockGroup(model, neighbour.name);
    if (neighbourGroup.firstLine === 0) {
        reason = `the block group of ${neighbour.name} is not one run of the members' blocks `
            + 'in the file, so the reorder is refused';
        return [op, reason];
    }

    op = { kind: 'reorderControl', name, direction };
    return [op, reason];
}

// ===========================================================================
// The first line of the control NAME that the reader owns but the creation block does not
// hold - a property assigned outside the block, an axes label elsewhere, a binding that lost
// its place. 0 when everything the reader owns sits inside the block.
function firstLineOutsideTheBlock(model, name) {
    const spans = controlSpans(model, name);
    if (spans.blockLines.length === 0) return 0;
    const first = spans.blockLines[0];
    const last = spans.blockLines[spans.blockLines.length - 1];
    const inside = (line) => Number.isInteger(line) && line >= first && line <= last;
    const control = model.controls.find((entry) => entry.name === name);
    if (control === undefined) return 0;
    for (const prop of control.props) {
        if (!inside(prop.line)) return prop.line;
    }
    for (const callback of control.callbacks) {
        if (!inside(callback.line)) return callback.line;
    }
    if (Array.isArray(model.axesLabels)) {
        for (const label of model.axesLabels) {
            if (label.control === name && !inside(label.line)) return label.line;
        }
    }
    return 0;
}

// ===========================================================================
// The first line outside EXCLUSIONS that names METHODNAME as a word, 0 when none - v1's whole-
// word scan. A line of a comment counts: a method a comment mentions is a reference the delete
// cannot decide about.
function outsideReference(lines, methodName, exclusions) {
    const pattern = new RegExp(`\\b${escapeRegExpText(methodName)}\\b`);
    for (let n = 1; n <= lines.length; n += 1) {
        if (exclusions.has(n)) continue;
        if (pattern.test(lines[n - 1])) return n;
    }
    return 0;
}

// ===========================================================================
// The creation variant of a control, from its creation args.
function controlVariant(control) {
    let variant = '';
    if (control === null || typeof control !== 'object' || !Array.isArray(control.args)
            || typeof control.type !== 'string') {
        return variant;
    }
    let words = [];
    if (control.type === 'uibutton') {
        words = ['push', 'state'];
    } else if (control.type === 'uieditfield') {
        words = ['text', 'numeric'];
    } else {
        return variant;
    }
    if (control.args.length === 0) return variant;
    const names = control.args.map((arg) => arg.name);
    for (const word of words) {
        if (names.includes(word)) {
            variant = word;
            return variant;
        }
    }
    return variant;
}

// ===========================================================================
// The line of a later unowned assignment of a property.
//
// An unowned statement that assigns the same control and property after the line the operation
// anchors on overrides the edit at run time: the real app writes app.UIFigure.Position = [100 100
// 1193 962] at line 806 and centers it with a non-literal round(...) call at lines 1193-1194, so
// an edit of line 806 would change the file and never the window. The scan looks for the
// statement's own line - app.Name.Prop = -, and for a synthetic control the variable head the
// file writes - gMain.Prop = -, the spelling app.$ never takes - and not for a read such as
// fp = app.UIFigure.Position; or a comparison.
//
// 0 when there is no such line (v1 answered []).
function laterUnownedAssignment(model, controlName, propName, afterLine) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.unowned)) return 0;
    const heads = [escapeRegExpText(`app.${controlName}.`)];
    // a local container's file writes its own variable head, so the same check runs against
    // the token head too
    const token = fileTokenOf(controlName);
    if (token !== '' && token !== `app.${controlName}`) {
        heads.push(escapeRegExpText(`${token}.`));
    }
    const patterns = heads.map((head) => new RegExp(`^[ \\t]*${head}${escapeRegExpText(propName)}[ \\t]*=[^=]`));
    for (const statement of model.unowned) {
        if (typeof statement.text !== 'string' || typeof statement.line !== 'number') continue;
        if (statement.line <= afterLine) continue;
        // an unowned statement of a local variable names the control it would have gone to,
        // so a later binding's statements never shadow an earlier control's lines
        if (statement.control !== undefined && statement.control !== controlName) continue;
        const parts = statement.text.split('\n');
        for (let k = 0; k < parts.length; k += 1) {
            if (patterns.some((pattern) => pattern.test(parts[k]))) {
                let hit = statement.line + k;
                if (typeof statement.endLine === 'number') hit = Math.min(hit, statement.endLine);
                return hit;
            }
        }
    }
    return 0;
}

// ===========================================================================
// The number of the control called NAME, -1 when there is none (v1 answered []).
function findControl(model, name) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.controls)) return -1;
    return model.controls.findIndex((control) => control.name === name);
}

// ===========================================================================
// The comment at the end of LINE, with the gap before it.
//
// The tail is empty when the line carries no comment; when it carries one, the tail keeps
// the spaces between the code and the '%', so a rewritten line loses nothing but the value
// it replaced. The string and transpose scan is matlabLex's commentStart.
function trailingComment(line) {
    const k = commentStart(line, 0);
    if (k === -1) return '';
    const gap = /[ \t]+$/.exec(line.slice(0, k));
    return (gap === null ? '' : gap[0]) + line.slice(k);
}

// ===========================================================================
// The text of a position, in the shape the file stores it.
//
// A whole number is written without a point, as the app files write it, and anything else keeps
// ten significant digits, near the way MATLAB's '%.10g' writes one: 220.1 + 0.2 is
// 220.29999999999998 in JavaScript and is written 220.3 (the exponent form differs, see
// generalText). Exported for applyOps's reparentControl case, which writes the rebased
// Position with the same spelling.
export function positionText(pos) {
    const parts = [];
    for (let k = 0; k < 4; k += 1) {
        const v = pos[k];
        if (Number.isInteger(v) && Math.abs(v) < 1e15) {
            parts.push(String(Math.round(v)));
        } else {
            parts.push(generalText(v));
        }
    }
    return `[${parts.join(' ')}]`;
}

// ===========================================================================
// A number with ten significant digits, near the way '%.10g' writes it: no trailing zeros, no
// bare point. The one difference from MATLAB's %.10g is the exponent form, taken at e < -6
// here (toPrecision's own cut) where MATLAB takes it at e < -4; the values are equal and both
// literals are valid.
function generalText(v) {
    const text = v.toPrecision(10);
    const e = text.indexOf('e');
    let mantissa = e < 0 ? text : text.slice(0, e);
    if (mantissa.includes('.')) {
        mantissa = mantissa.replace(/0+$/, '');
        if (mantissa.endsWith('.')) mantissa = mantissa.slice(0, -1);
    }
    return e < 0 ? mantissa : mantissa + text.slice(e);
}

// ===========================================================================
// Take a string scalar as text, empty for anything else.
//
// v1 turned a string scalar into a char row; a JavaScript string is already the only text there
// is, so the work left is the refusal of everything that is not one.
function asChar(text) {
    if (typeof text !== 'string') return '';
    return text;
}

// ===========================================================================
// TEXT with every character a regular expression reads specially escaped - v1's
// regexptranslate('escape').
function escapeRegExpText(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ===========================================================================
// TRUE = positionSpansContinuationLines(MODEL, NAME, PROP) answers whether the Position
// statement the reader stored at PROP spans `...` continuation lines. The planners anchor on
// PROP's line - the LAST assignment, the line the applyOps arms rewrite - and the reparent
// arm rewrites one physical line of the shape
//
//     app.<name>.Position = [...];
//
// (its positionPattern, applyOps's reparentControl case, here with the same bytes). When the
// statement continues, the close bracket sits on a later physical line: the anchor fails that
// one-line shape while the reader's own value text carries the whole bracketed matrix it read
// from the joined statement. A single line that merely omits the semicolon, or spells a value
// that is not a bracketed literal, does not answer true - the arms' standing skip behavior
// keeps those, so the continuation refusal below stays honest.
function positionSpansContinuationLines(model, name, prop) {
    // the continuation truth first: a statement the reader joined over `...` refuses
    // whatever shape the one-line heuristic would judge (round 3)
    if (statementContinuationLines(model, prop.line)) return true;
    const anchor = model.lines[prop.line - 1];
    const oneLine = new RegExp(
        `^[ \\t]*app\\.${escapeRegExpText(name)}\\.Position[ \\t]*=[ \\t]*`
            + '\\[[^\\]]*\\][ \\t]*;.*$');
    if (oneLine.test(anchor)) return false;
    // The heuristic judges the line's CODE: the reader joins a `...` before it breaks at `%`,
    // so a trailing comment after the continuation is not part of the statement, and a `]`
    // inside it must not read as the close bracket. The strip reuses the line scan that keeps
    // quoted text honest (a '%' or ']' inside a string is not a comment or a bracket).
    const comment = trailingComment(anchor);
    const code = comment === '' ? anchor : anchor.slice(0, anchor.length - comment.length);
    return new RegExp('^\\[[^\\]]*\\]$').test(prop.valueText) && !code.includes(']');
}

// ===========================================================================
// The continuation refusal's sentences, built here once - the fact is common to all three
// planners, and the final verb is the only difference: reparented for the structural move,
// edited for the value and the position edits. The zh tables key on the same two tails.
function continuationRefusal(name, verb, prop = 'Position') {
    return `the ${prop} of ${name} is written across continuation lines, so it must `
        + `stand on one line before it can be ${verb}`;
}

// ===========================================================================
// True when the statement that carries LINE continues over `...` continuation lines - the
// line itself ends in a continuation, or an earlier line's continuation runs into it. The
// detection is splitCode's continued flag, never a hand-rolled scan.
function statementContinuationLines(model, line) {
    const lines = model !== null && typeof model === 'object' ? model.lines : null;
    if (!Array.isArray(lines)) return false;
    let start = line;
    while (start - 2 >= 0 && splitCode(lines[start - 2]).continued) start -= 1;
    let end = line;
    while (end < lines.length && splitCode(lines[end - 1]).continued) end += 1;
    return end > start;
}

// ===========================================================================
// The shared-line refusal's sentence, the continuation refusal's family: the prop stands on
// a line that carries another statement, so the one-line apply cannot rewrite it. The zh
// tables key on the same sentence.
function sharedLineRefusal(name, propName, verb = 'edited') {
    return `the ${propName} of ${name} shares its line with another statement, so it must `
        + `stand on its own line before it can be ${verb}`;
}

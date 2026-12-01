// Planning one edit of a model: no node: import, no DOM, no file is written, and nothing of a
// value's text is ever evaluated - literalInfo reads it without running it.
import { literalInfo } from './literalInfo.mjs';
import { propertyTable } from './propertyTable.mjs';
import { callbackMethodName, MATLAB_KEYWORDS } from './callbackMethodName.mjs';
import { addControlNameTaken } from './place.mjs';
import { controlSpans, solelyBoundMethods, blockGroup } from './opsSpans.mjs';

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
 *   a control that is placed by a grid            ('setPosition', and 'setProperty' of Position or
 *                  Layout.Row/Layout.Column: the grid owns the geometry. The control's other
 *                  literal properties stay editable.)
 *   a callback property the kind does not have    ('addCallback')
 *   a method name that already exists in the class ('addCallback')
 *   a method name that is not a legal identifier or is a keyword ('addCallback')
 *   a callback that is already bound               ('addCallback')
 *   a property the file never assigns              ('setProperty': an operation is line-anchored, so
 *                  a property without a line has nothing to anchor on; only 'addCallback' inserts
 *                  lines.)
 *   a later unowned statement that assigns the same property a value that is not a literal: the
 *                  real app writes a literal UIFigure.Position and then centers it with round(...),
 *                  so editing the literal would not move the window.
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
// Plan the rewrite of the last assignment of a property.
function makeSetProperty(model, control, propName, valueText) {
    let op = [];
    let reason = '';
    propName = asChar(propName);

    const info = literalInfo(valueText);
    if (!info.isLiteral) {
        reason = `the value is not a literal: ${info.reason}`;
        return [op, reason];
    }

    // A grid decides the geometry of its children; Position and Row/Column are read-only in
    // version 1 (design section 7.6). The control's other literal properties stay editable.
    if (control.gridPlaced && ['Position', 'Layout.Row', 'Layout.Column'].includes(propName)) {
        reason = `the control ${control.name} is placed by a grid, so its Position and Row/Column are read-only in version 1`;
        return [op, reason];
    }

    const props = control.props.filter((prop) => prop.name === propName);
    if (props.length === 0) {
        reason = `the control ${control.name} has no line that assigns the property ${propName}, so there is no line to anchor the operation on`;
        return [op, reason];
    }

    // the last assignment by line number, never by matching text
    const line = Math.max(...props.map((prop) => prop.line));
    const later = laterUnownedAssignment(model, control.name, propName, line);
    if (later !== 0) {
        reason = `a later statement (line ${later}) assigns ${control.name}.${propName} a value that is not a literal, so this edit could be overridden at run time`;
        return [op, reason];
    }
    const expect = model.lines[line - 1];
    const text = /^[ \t]*/.exec(expect)[0] +
        `app.${control.name}.${propName} = ${asChar(valueText).trim()};` +
        trailingComment(expect);

    op = {
        kind: 'setProperty',
        control: control.name,
        prop: propName,
        line,
        expect,
        text,
        method: '',
    };
    return [op, reason];
}

// ===========================================================================
// Plan the rewrite of the Position line of a control.
function makeSetPosition(model, control, pos) {
    let op = [];
    let reason = '';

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
        reason = `the control ${control.name} has no Position line`;
        return [op, reason];
    }

    const line = Math.max(...props.map((prop) => prop.line));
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

    const line = control.props.length === 0
        ? control.createLine
        : Math.max(...control.props.map((prop) => prop.line));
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

    // decision D2: only the methods the set alone binds go - a method a survivor still binds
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
        while (start - 2 >= 0 && isCommentLine(model.lines[start - 2])) start -= 1;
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
    const owned = new Set();
    for (const line of spans.declarationLines) owned.add(line);
    for (const line of spans.blockLines) owned.add(line);

    // The whole-word probe of an app.<from> token, and the global pattern the rewrite uses.
    // The boundary is written with the look-around shape the noTrace guard's own rules use:
    // the backslash-b word-boundary spelling of the token would read as a UNC path to the
    // guard's scanner.
    const probe = new RegExp(
        `(?<![A-Za-z0-9_])app\\.${escapeRegExpText(from)}(?![A-Za-z0-9_])`);
    for (let n = 1; n <= model.lines.length; n += 1) {
        if (owned.has(n)) continue;
        if (probe.test(model.lines[n - 1])) {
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
// error - the set is the placement's own). A grid and everything else refuse with the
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

    if (control.type === 'uifigure') {
        reason = `the control ${name} is the app root itself, so the reparent is refused`;
        return [op, reason];
    }
    if (control.gridPlaced) {
        reason = `the control ${name} is placed by a grid, so it has no position of its own`;
        return [op, reason];
    }

    // the Position line, the last assignment by line number, never by matching text - the line
    // the apply rewrites; a later unowned statement that assigns it would override the rebase
    // at run time, as for makeSetPosition
    const positionProps = control.props.filter((prop) => prop.name === 'Position');
    if (positionProps.length === 0) {
        reason = `the control ${name} has no Position line`;
        return [op, reason];
    }
    const line = Math.max(...positionProps.map((prop) => prop.line));
    const later = laterUnownedAssignment(model, name, 'Position', line);
    if (later !== 0) {
        reason = `a later statement (line ${later}) assigns ${name}.Position a value that is `
            + 'not a literal, so this edit could be overridden at run time';
        return [op, reason];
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
// The refusals: a name the file does not create (the standing words), the app root itself, a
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

    if (control.type === 'uifigure') {
        reason = `the control ${name} is the app root itself, so the reorder is refused`;
        return [op, reason];
    }
    if (control.gridPlaced) {
        reason = `the control ${name} is placed by a grid, so it has no position of its own`;
        return [op, reason];
    }

    // a control with no Position line of its own has no place of its own to order - a tab's
    // place is its group's, the standing words
    if (!control.props.some((prop) => prop.name === 'Position')) {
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
// True when the line's first text is the comment mark.
function isCommentLine(line) {
    if (typeof line !== 'string') return false;
    const trimmed = line.trim();
    return trimmed !== '' && trimmed[0] === '%';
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
// statement's own line - app.Name.Prop = - and not for a read such as fp =
// app.UIFigure.Position; or a comparison.
//
// 0 when there is no such line (v1 answered []).
function laterUnownedAssignment(model, controlName, propName, afterLine) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.unowned)) return 0;
    const pattern = new RegExp(`^[ \\t]*app\\.${escapeRegExpText(controlName)}\\.${escapeRegExpText(propName)}[ \\t]*=[^=]`);
    for (const statement of model.unowned) {
        if (typeof statement.text !== 'string' || typeof statement.line !== 'number') continue;
        if (statement.line <= afterLine) continue;
        const parts = statement.text.split('\n');
        for (let k = 0; k < parts.length; k += 1) {
            if (pattern.test(parts[k])) {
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
// A '%' inside a quoted string is not a comment, and a quote that follows a name is a transpose
// and not a string, so the line is scanned the way parseComponents scans it. The tail is empty
// when the line carries no comment; when it carries one, the tail keeps the spaces between the
// code and the '%', so a rewritten line loses nothing but the value it replaced.
function trailingComment(line) {
    let tail = '';
    const n = line.length;
    let k = 0;
    let inString = false;
    while (k < n) {
        const c = line[k];
        if (inString) {
            if (c === "'") {
                if (k + 1 < n && line[k + 1] === "'") {
                    k += 2;
                    continue;
                }
                inString = false;
            }
            k += 1;
            continue;
        }
        if (c === "'") {
            if (!isTransposeChar(lastSignificant(line.slice(0, k)))) inString = true;
            k += 1;
            continue;
        }
        if (c === '%') {
            const gap = /[ \t]+$/.exec(line.slice(0, k));
            tail = (gap === null ? '' : gap[0]) + line.slice(k);
            return tail;
        }
        k += 1;
    }
    return tail;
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
        if (text[k] !== ' ' && text[k] !== '\t') return text[k];
    }
    return '';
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

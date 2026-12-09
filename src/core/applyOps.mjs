// Replaying edits on a model: no node: import, no DOM, no file is written, and nothing of a file's
// text is ever evaluated. The model given is never changed; the answer is a new one.
import {
    findAddControlAnchors, addControlLines, addControlNameTaken, addControlParentProblem,
    reparentParentProblem, rebasedPosition,
} from './place.mjs';
import { positionText } from './makeOp.mjs';
import { MATLAB_KEYWORDS } from './callbackMethodName.mjs';
import { isAnonymousName, internalRefusalOf, isFactoryInternalName } from './anonymousControls.mjs';
import { spansInLines, solelyBoundMethods, blockGroupInLines, createComponentsSpan } from './opsSpans.mjs';
import { blockMarkerOf, blockStep, codeOutsideStrings, codePartOf, replaceInCode, isBlankLine, isCommentLine } from './matlabLex.mjs';

// ===========================================================================
// TEXT with every character a regular expression reads specially escaped - the copy of
// makeOp's own helper, kept here so this module stays self-contained.
function escapeRegExpText(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * [MODEL2, REPORT] = applyOps(MODEL, OPS) replays the operations in the order they are given and
 * returns the changed model. OPS is one operation or an array of operations. Nothing is written to
 * a file here; the caller serializes MODEL2 with serializeModel when it wants the text.
 *
 * REPORT.APPLIED is an array of booleans, one entry per operation. REPORT.SKIPPED is an array of
 * OPINDEX and REASON, one entry per operation that was not applied. OPINDEX is 1-based, as every
 * line number is.
 *
 * Every operation of kind setProperty, setPosition and addCallback is anchored by LINE NUMBER,
 * never by content. An operation of kind 'addCallback' inserts the binding line after the line
 * its LINE names, and inserts the empty method at the end of the callbacks block as the replay
 * has left it: a method an earlier 'addCallback' of the same replay inserted is the last callback
 * method then, so two pending operations land their methods in the order they stand in, after
 * the last real callback. When NO method of the class is a callback, the method goes right
 * before the close-request function (the method whose name ends 'CloseRequest'), after the
 * method that precedes it in the block that holds it - Decision N of the shelved design's 7.7;
 * a replay that reaches an addCallback on a class with neither a callback method nor a
 * close-request function skips the operation with its reason (makeAddCallback refuses it at
 * the press already). The anchor is resolved before the binding line is inserted, so a
 * skipped operation leaves the lines untouched.
 *
 * An operation of kind 'addControl' is the exception: it carries no line number, and its two
 * anchors are FOUND IN THE LINES THE REPLAY HOLDS at every apply - the properties (Access =
 * public) block's last declaration, and the last line of the last component's block in
 * createComponents (findAddControlAnchors). It re-checks every name the operation creates - a
 * name now taken skips the whole operation with its reason, both components of a Tab Group
 * alike - and re-checks the parent: it must still exist and still be a container that
 * positions its children by pixels, and a vanished or changed parent skips the operation with
 * its reason. It inserts the declaration(s) after the properties anchor, then a blank line and
 * the block after the components anchor, and shifts the later operations' lines and the method
 * records by both insertions. The control records of MODEL2 are STALE - the reader computed
 * them from the file as it was opened - so the caller re-parses the text before it uses them.
 *
 * An operation of kind 'deleteControl' is anchored by content like 'addControl': the spans it
 * removes are computed from THE LINES THE REPLAY HOLDS at every apply (opsSpans.spansInLines),
 * never from line numbers stored in the operation. The op names the whole set - a container's
 * descendants were joined to it at the press - and every name must still exist in the lines:
 * one vanished name skips the whole operation with its reason. It removes, in reverse line
 * order, each name's declaration line(s) and creation block (the comment above the creation
 * line, the creation, the property and binding lines that follow it contiguously), taking the
 * blank line immediately before each removed block with it when one is there, and the callback
 * methods the set bound alone (decision D2, computed from the model's records as the bindings
 * themselves do not move in a replay), each with the comment lines above its function line and
 * the blank before them. shiftMethods runs in reverse - the surviving methods' lines shift up
 * by what was taken out below them - and the deleted methods' records leave the array. The
 * control records of MODEL2 are STALE - the reader computed them from the file as it was
 * opened, and the deleted controls' records stay in them - so the caller re-parses the text
 * before it uses them; the session drops the pending records the deleted set cannot replay.
 *
 * An operation of kind 'renameControl' is anchored by content like 'deleteControl': the owned
 * regions are computed from THE LINES THE REPLAY HOLDS at every apply (opsSpans.spansInLines).
 * It re-checks the name rules at every apply - a name now taken skips the whole operation - and
 * re-runs the whole-word scan: an app.<from> reference outside the declarations and the creation
 * block skips the whole operation, never a partial rewrite. The rewrite is in place, so the line
 * count and every terminator stand; the declarations take the bare name and the block's lines
 * take the app.<to> token, which leaves the callback method names and their binding comments the
 * old name (decision D3). The control records of MODEL2 are STALE, as for every case - the
 * caller re-parses the text before it uses them.
 *
 * An operation of kind 'reparentControl' is anchored by content like 'deleteControl': the
 * creation block is computed from THE LINES THE REPLAY HOLDS at every apply
 * (opsSpans.spansInLines), the parent rules are re-checked on them
 * (place.reparentParentProblem), and the callback records of the MODEL decide the moved
 * control's own state (a control placed by a grid skips). The Position is computed HERE, from
 * both frames (place.rebasedPosition, the model carrying the file frame and the drawable
 * frames): the old Position is re-expressed in the root frame, then in the new parent's
 * drawable frame, the same frame math the canvas draws with. The rewrite is in place - the
 * creation line's parent argument and the block's last Position line - so the creation block
 * stays in its sequence, the line count and every terminator stand, no method shifts
 * (decision D4). The control records of MODEL2 are STALE, as for every case - the caller
 * re-parses the text before it uses them.
 *
 * An operation of kind 'reorderControl' is anchored by content like 'deleteControl': the
 * block groups are computed from THE LINES THE REPLAY HOLDS at every apply
 * (opsSpans.blockGroupInLines), and the sibling structure and the records' state - a
 * grid-placed control, a vanished neighbour - are re-read from the MODEL's records, as the
 * delete's callbacks are. The unit cut is the moved group's lines with the blank line
 * immediately above them - the separation the group keeps where it lands. Backward
 * re-inserts it before the neighbour's whole group, before that group's leading blank when
 * one is there; forward re-inserts it right after the neighbour's whole group's last line,
 * where the unit's own leading blank is the separation that follows. No line is invented and
 * no block loses its blank-line separation. The cut and
 * the insert shift the later operations' anchors (one recorded inside the group travels with
 * it) and run the methods machinery, as deleteControl's spans and addControl's blocks do.
 * The control records of MODEL2 are STALE - their order still is the file's creation
 * sequence as it was opened - so the caller re-parses the text before it uses them.
 *
 * MODEL2 is a new model, and the model given is never changed.
 *
 * Deviations from v1 (uid.applyOps):
 *   - MODEL2 is a new object where v1's answer was a value copy of the struct; the aliasing of
 *     v1's lines, src.terminators and methods into the model given would otherwise let a replay
 *     write into it.
 *
 * Errors:
 *   ApplyFailed   the argument is not the model that parseComponents returned.
 *
 * See also makeOp, place, serializeModel, parseComponents.
 */
export function applyOps(model, ops) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.lines) ||
            model.src === null || typeof model.src !== 'object' ||
            !Array.isArray(model.src.terminators)) {
        throw Object.assign(
            new Error('The model must be the object that parseComponents returned.'),
            { code: 'ApplyFailed' });
    }

    const raw = Array.isArray(ops) ? ops : [ops];
    // base: the line the operation was recorded at, before an earlier operation of this replay
    // moved line. The expect check of an insert falls back to it, because the insert goes after
    // the recorded line, which stays where it was.
    const live = raw.map((op) => ({ ...op, base: op.line }));
    const lines = model.lines.slice();
    const terminators = model.src.terminators.slice();
    const originalLines = model.lines.slice();
    let methods = model.methods.map((method) => ({
        ...method,
        body: Array.isArray(method.body) ? method.body.slice() : [],
    }));
    const applied = new Array(live.length).fill(false);
    const skipped = [];
    const insertedNames = [];
    const fallbackEol = model.src.dominantEol ?? '\r\n';

    for (let i = 0; i < live.length; i += 1) {
        const op = live[i];
        // a reserved anonymous name in CODE - outside strings and comments, the scanner
        // the rename rewrite trusts (fix round 2) - is always a fabrication (Task C,
        // ruling Q5): the name inside a string literal is DATA, a legal Text value, so
        // only code triggers the skip. The match is null-safe: a malformed reserved-like
        // word follows the ordinary rules instead of crashing the replay.
        if (op !== null && typeof op === 'object' && typeof op.text === 'string') {
            const code = op.text.split('\n').map(codeOutsideStrings).join('\n');
            const hit = /\$anonymous@\d+|\$factory@\d+\$\w+\$\w+/.exec(code);
            // the null-safe shape (fix round 2): a malformed reserved-like word
            // (`$anonymous@x`) is not a reserved name - the ordinary rules answer it
            if (hit !== null) {
                // a reserved factory identity in CODE (the factory-DISPLAY slice, ruling
                // Q6) is always a fabrication too - the sentence names the call line the
                // identity itself carries; inside a string the text stays data
                const why = hit[0].startsWith('$factory@')
                    ? internalRefusalOf(hit[0])
                    : op.kind === 'addCallback'
                        ? `the control ${hit[0]} is anonymous, so it cannot gain a callback`
                        : `the control ${hit[0]} is anonymous, so its Position cannot be edited`;
                noteSkip(skipped, applied, i + 1, why);
                continue;
            }
        }
        if (!hasOpFields(op)) {
            const shapeOf = op !== null && typeof op === 'object' ? op.kind : '';
            const why = shapeOf === 'addControl'
                ? 'the operation does not carry the fields makeAddControl makes'
                : shapeOf === 'renameControl'
                    ? 'the operation does not carry the fields makeRenameControl makes'
                    : shapeOf === 'reparentControl'
                        ? 'the operation does not carry the fields makeReparentControl makes'
                        : shapeOf === 'reorderControl'
                            ? 'the operation does not carry the fields makeReorderControl makes'
                            : 'the operation does not carry the fields makeOp makes';
            noteSkip(skipped, applied, i + 1, why);
            continue;
        }
        // the factory-internal target guard (the factory-DISPLAY slice, ruling Q6): a
        // hand-crafted op whose target - the control, a delete's name, the renamed one,
        // the reparent's control or parent, an add's parent - carries a reserved
        // `$factory@` identity skips BY TARGET, before any byte of the file moves
        const internalTarget = factoryInternalTargetOf(op);
        if (internalTarget !== '') {
            noteSkip(skipped, applied, i + 1, internalRefusalOf(internalTarget));
            continue;
        }

        switch (op.kind) {
            case 'setProperty':
            case 'setPosition': {
                if (!Number.isInteger(op.line) || op.line < 1 || op.line > lines.length) {
                    noteSkip(skipped, applied, i + 1,
                        `the line number ${op.line} is outside the file`);
                    continue;
                }
                const baseLine = Number.isInteger(op.base) ? op.base : op.line;
                if (lines[op.line - 1] !== op.expect && originalLines[baseLine - 1] !== op.expect) {
                    noteSkip(skipped, applied, i + 1,
                        `the line on disk no longer matches what the operation expects at line ${op.line}`);
                    continue;
                }
                // the target-based anonymous guard (fix round 1): a hand-crafted edit whose
                // op.control names an anonymous control refuses BY TARGET, whatever its text
                // says - the Position rewrite refuses, the literal creation-pair edit (Text
                // and kin) still applies
                if (op.kind === 'setPosition' || op.prop === 'Position') {
                    if (typeof op.control === 'string' && isAnonymousName(op.control)) {
                        noteSkip(skipped, applied, i + 1,
                            `the control ${op.control} is anonymous, so its Position cannot be edited`);
                        continue;
                    }
                }
                lines[op.line - 1] = op.text;
                applied[i] = true;
                break;
            }
            case 'addCallback': {
                if (!Number.isInteger(op.line) || op.line < 1 || op.line > lines.length) {
                    noteSkip(skipped, applied, i + 1,
                        `the line number ${op.line} is outside the file`);
                    continue;
                }
                // the target-based anonymous guard (fix round 1): a callback op naming an
                // anonymous control refuses BY TARGET, whatever its text says - before any
                // environmental check
                if (typeof op.control === 'string' && isAnonymousName(op.control)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.control} is anonymous, so it cannot gain a callback`);
                    continue;
                }
                // a local container's binding line would write app.$, so a replayed op
                // naming one skips with the planner's own sentence (round 3): makeOp
                // refuses at the press, and the replay net stays honest with the same words
                if (typeof op.control === 'string' && isLocalName(op.control)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.control} is a local container, so it cannot gain a callback`);
                    continue;
                }
                if (methods.length === 0) {
                    noteSkip(skipped, applied, i + 1,
                        'the file has no methods block to add the callback method to');
                    continue;
                }
                if (lines[op.line - 1] !== op.expect && originalLines[op.base - 1] !== op.expect) {
                    noteSkip(skipped, applied, i + 1,
                        `the line on disk no longer matches what the operation expects at line ${op.line}`);
                    continue;
                }

                // The place the empty method goes, decided BEFORE anything is inserted: the
                // anchor is resolved on the replay's lines as they stand here, so a skipped
                // operation leaves them untouched, and the binding insert below shifts it.
                const callbackNames = callbackMethodNames(model).concat(insertedNames);
                let lastEnd = -1;
                for (const method of methods) {
                    if (callbackNames.includes(method.name)) {
                        lastEnd = Math.max(lastEnd, method.endLine);
                    }
                }
                // The line the new method's indent is read from: the function line of the
                // method the block is anchored on.
                let indentLine = -1;
                if (lastEnd >= 0) {
                    indentLine = methods.filter((method) => method.endLine === lastEnd)
                        .map((m) => m.startLine)[0];
                } else {
                    // Decision N: no method of the class is a callback, so the new one goes
                    // right before the close-request function, after the method that precedes
                    // it in the block that holds it. A class with neither a callback method
                    // nor a close-request function is skipped here with its reason - the
                    // press refused it already; the replay stays the safety net.
                    const close = methods
                        .filter((method) => typeof method.name === 'string'
                            && method.name.endsWith('CloseRequest'))
                        .sort((a, b) => a.startLine - b.startLine)[0];
                    if (close === undefined) {
                        noteSkip(skipped, applied, i + 1,
                            'the class has no callback method and no close-request function, '
                            + 'so the callback method has no place');
                        continue;
                    }
                    lastEnd = closeRequestAnchor(lines, close.startLine);
                    if (lastEnd < 0) {
                        noteSkip(skipped, applied, i + 1,
                            'the close-request function has no method before it and no block header above it');
                        continue;
                    }
                    const at = methods.filter((method) => method.endLine === lastEnd)
                        .map((m) => m.startLine);
                    indentLine = at.length > 0 ? at[0] : close.startLine;
                }

                const anchor = op.line;

                insertAfter(lines, terminators, anchor, [op.text], fallbackEol);
                for (let j = i + 1; j < live.length; j += 1) {
                    // a later insert that anchors on the same line belongs after this one
                    if (live[j].line > anchor
                            || (live[j].line === anchor && live[j].kind === 'addCallback')) {
                        live[j].line += 1;
                    }
                }
                methods = shiftMethods(methods, anchor, 1);
                // the anchors were found before the binding went in: the lines it moved shift
                // with it, the way shiftMethods shifts the methods
                if (lastEnd > anchor) lastEnd += 1;
                if (indentLine > anchor) indentLine += 1;

                const indentMatch = /^[ \t]*/.exec(lines[indentLine - 1]);
                const fnIndent = indentMatch === null ? '' : indentMatch[0];
                const block = [
                    `${fnIndent}% ${humanWords(op.prop)} function: ${op.control}`,
                    `${fnIndent}function ${op.method}(app, event)`,
                    `${fnIndent}    `,
                    `${fnIndent}end`,
                ];
                insertAfter(lines, terminators, lastEnd, block, fallbackEol);
                for (let j = i + 1; j < live.length; j += 1) {
                    if (live[j].line > lastEnd) live[j].line += block.length;
                }
                methods = shiftMethods(methods, lastEnd, block.length);

                methods.push({
                    name: op.method,
                    startLine: lastEnd + 2,
                    endLine: lastEnd + block.length,
                    body: [block[2]],
                });
                insertedNames.push(op.method);
                applied[i] = true;
                break;
            }
            case 'deleteControl': {
                // anchored by content: the spans are computed from the lines the replay holds,
                // at every apply, never line numbers stored in the operation
                const names = [...new Set(Array.isArray(op.names)
                    ? op.names.filter((name) => typeof name === 'string' && name !== '')
                    : [])];
                if (names.length === 0) {
                    noteSkip(skipped, applied, i + 1,
                        'the operation names no control to delete');
                    break;
                }
                // an anonymous name in the delete's set skips before the local check (Task C,
                // ruling Q5): the same closure, the anonymous sentence - never the misleading
                // local-container one for a reserved `$anonymous@` name
                const anonHit = anonymousDeleteTarget(model, names);
                if (anonHit !== '') {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${anonHit} is anonymous, so it cannot be deleted`);
                    break;
                }
                // an internal factory identity or a local name in the delete's closure - a
                // name given, or a descendant the delete would take - skips in SET ORDER
                // (the factory-DISPLAY slice, ruling Q6): a local ancestor given by name
                // keeps its standing local sentence, a projected descendant the reserved one
                const setHit = factoryDeleteTargetOf(model, names);
                if (setHit.name !== undefined) {
                    noteSkip(skipped, applied, i + 1, setHit.internal
                        ? internalRefusalOf(setHit.name)
                        : `the control ${setHit.name} is a local container, so it cannot be deleted`);
                    break;
                }
                const spans = [];
                let lost = '';
                let neighbor = '';
                for (const name of names) {
                    const found = spansInLines(lines, name);
                    if (found.createLineCount !== 1 || found.blockStart === 0) {
                        lost = name;
                        break;
                    }
                    if (found.neighborLine > 0 && neighbor === '') neighbor = name;
                    // the block takes the blank line immediately before it, when one is there
                    spans.push({
                        start: found.blankBefore ? found.blockStart - 1 : found.blockStart,
                        end: found.blockEnd,
                    });
                    for (const line of found.declarationLines) {
                        spans.push({ start: line, end: line });
                    }
                }
                if (lost !== '') {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${lost} does not exist in the file as it stands now, so the whole operation is skipped`);
                    break;
                }
                // the replay net of the cross-review fix round: a block line that carries a
                // neighbor's statement is not the delete's to take, the planner's own words
                if (neighbor !== '') {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${neighbor} shares its line with another statement, so it `
                        + 'must stand on its own line before it can be deleted');
                    break;
                }

                // the methods the set bound alone go with it (decision D2): the records of the
                // model decide, for the bindings themselves do not move in a replay
                const { sole } = solelyBoundMethods(model, names);
                const deletedMethods = [];
                for (const methodName of sole) {
                    const record = methods.find((method) => method.name === methodName);
                    if (record === undefined) {
                        lost = methodName;
                        break;
                    }
                    deletedMethods.push(methodName);
                    // the comment lines above the function line belong to the method, and the
                    // blank line before them goes with the unit, the way the blocks do
                    let start = record.startLine;
                    while (start - 2 >= 0 && isCommentLine(lines[start - 2]) && blockMarkerOf(lines[start - 2]) === 'none') start -= 1;
                    if (start - 2 >= 0 && isBlankLine(lines[start - 2])) start -= 1;
                    spans.push({ start, end: record.endLine });
                }
                if (lost !== '') {
                    noteSkip(skipped, applied, i + 1,
                        `the method ${lost} has no record in the file as it stands now, so the whole operation is skipped`);
                    break;
                }

                // remove in reverse line order: nothing below a removed span has moved when
                // the splice comes, so the later operations' anchors and the methods shift by
                // each span as it leaves
                spans.sort((a, b) => b.start - a.start);
                for (const span of spans) {
                    const count = span.end - span.start + 1;
                    lines.splice(span.start - 1, count);
                    terminators.splice(span.start - 1, count);
                    for (let j = i + 1; j < live.length; j += 1) {
                        if (live[j].line > span.end) live[j].line -= count;
                    }
                    methods = shiftMethods(methods, span.end, -count);
                }
                if (deletedMethods.length > 0) {
                    methods = methods.filter((method) => !deletedMethods.includes(method.name));
                }
                applied[i] = true;
                break;
            }
            case 'renameControl': {
                // anchored by content like deleteControl: the owned regions are computed from
                // THE LINES THE REPLAY HOLDS at every apply, never line numbers stored in the
                // operation, and the whole-word re-check refuses the whole rename when an
                // app.<from> reference sits outside them (Review Focus 3 - no partial rewrite)
                if (typeof op.from !== 'string' || op.from === ''
                        || typeof op.to !== 'string' || op.to === '') {
                    noteSkip(skipped, applied, i + 1,
                        'the operation does not carry the fields makeRenameControl makes');
                    break;
                }
                if (!/^[A-Za-z]\w*$/.test(op.to) || MATLAB_KEYWORDS.has(op.to)) {
                    noteSkip(skipped, applied, i + 1,
                        `the target name ${op.to} is not a legal MATLAB identifier, so the whole operation is skipped`);
                    break;
                }
                // an anonymous control skips before the local check (Task C, ruling Q5):
                // the replay never rewrites a line for an operation the planner refuses
                if (isAnonymousName(op.from)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.from} is anonymous, so it cannot be renamed`);
                    break;
                }
                // a local ('$'-prefixed) name skips before any other check (Task 5): the
                // replay never rewrites a line for an operation the planner refuses
                if (isLocalName(op.from)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.from} is a local container, so it cannot be renamed`);
                    break;
                }
                const found = spansInLines(lines, op.from);
                if (found.createLineCount !== 1 || found.blockStart === 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.from} does not exist in the file as it stands now, so the whole operation is skipped`);
                    break;
                }
                // the replay net of the cross-review fix round: a line of the owned regions
                // that carries a neighbor's statement is not the rename's to rewrite, the
                // planner's own words
                if (found.neighborLine > 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.from} shares its line with another statement, so it `
                        + 'must stand on its own line before it can be renamed');
                    break;
                }
                if (addControlNameTaken(lines, methods, op.to)) {
                    noteSkip(skipped, applied, i + 1,
                        `the name ${op.to} is taken in the file as it stands now, so the whole operation is skipped`);
                    break;
                }
                const owned = new Set(found.declarationLines);
                for (let n = found.blockStart; n <= found.blockEnd; n += 1) owned.add(n);
                // The whole-word probe and the global rewrite pattern of an app.<from> token,
                // written in the look-around shape the noTrace guard's own rules use - the
                // backslash-b word-boundary spelling of the token would read as a UNC path to
                // the guard's scanner. The probe carries no 'g': a global pattern's lastIndex
                // would walk across the scan's lines. Both see the code head only, outside
                // quoted strings (INVARIANTS 6): a string literal keeps app.<from> as data, and
                // a trailing comment keeps it as the comment does.
                const probe = new RegExp(
                    `(?<![A-Za-z0-9_])app\\.${escapeRegExpText(op.from)}(?![A-Za-z0-9_])`);
                const appPattern = new RegExp(
                    `(?<![A-Za-z0-9_])app\\.${escapeRegExpText(op.from)}(?![A-Za-z0-9_])`, 'g');
                // A declaration line's name is the first word of its code part - the way
                // spansInLines found the line - so the rewrite takes that word alone: the
                // class in the typed column, and in the comment, keeps its own last
                // identifier even when it spells the control's name (TabGroup, Panel,
                // Button...), which the whole-word form rewrote together with the name.
                // A bare old name in a declaration line's trailing comment keeps the old
                // name too - the comments keep it, D3's rule for the binding comments.
                const declarationPattern = new RegExp(
                    `^([ \\t]*)${escapeRegExpText(op.from)}(?![A-Za-z0-9_])`);
                let outside = 0;
                let commentDepth = 0;
                for (let n = 1; n <= lines.length && outside === 0; n += 1) {
                    const role = blockMarkerOf(lines[n - 1]);
                    commentDepth = blockStep(commentDepth, lines[n - 1]);
                    if (role !== 'none' || commentDepth > 0 || owned.has(n)) continue;
                    if (probe.test(codeOutsideStrings(lines[n - 1]))) outside = n;
                }
                if (outside !== 0) {
                    noteSkip(skipped, applied, i + 1,
                        `an app.${op.from} reference sits at line ${outside}, outside the `
                        + 'regions the rename owns, so the whole operation is skipped');
                    break;
                }
                // the rewrite is in place: no line moves, no terminator changes, no method
                // shifts - the declarations take the bare name, the block's lines the app.<to>
                // token, so the method names and the binding comments keep the old name (D3).
                // The block rewrite runs on the code head, outside quoted strings: the string
                // and the comment tails, cut off by codeOutsideStrings, stand again after it.
                for (const n of owned) {
                    if (found.declarationLines.includes(n)) {
                        lines[n - 1] = lines[n - 1].replace(declarationPattern, `$1${op.to}`);
                    } else {
                        lines[n - 1] = replaceInCode(lines[n - 1], appPattern, `app.${op.to}`);
                    }
                }
                applied[i] = true;
                break;
            }
            case 'reparentControl': {
                // anchored by content like deleteControl: the block is found on THE LINES THE
                // REPLAY HOLDS at every apply, the parent rules are re-checked on them, and the
                // Position is computed here from both frames - the rewrite is in place, the
                // block stays in its sequence (decision D4), so no line moves and no method
                // shifts
                if (typeof op.name !== 'string' || op.name === ''
                        || typeof op.parent !== 'string') {
                    noteSkip(skipped, applied, i + 1,
                        'the operation does not carry the fields makeReparentControl makes');
                    break;
                }
                // an anonymous parent skips before the local checks (Task C, ruling Q5)
                if (op.parent !== '' && op.parent !== '$root' && isAnonymousName(op.parent)) {
                    noteSkip(skipped, applied, i + 1,
                        `the parent ${op.parent} is anonymous, so a control cannot be `
                            + 'moved into it');
                    break;
                }
                // an anonymous control skips before the local checks (Task C, ruling Q5)
                if (isAnonymousName(op.name)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is anonymous, so it cannot be reparented`);
                    break;
                }
                // a local ('$'-prefixed) name skips before any other check (Task 5): the
                // control itself, and the parent it would be moved into ('$root' is the
                // figure's other spelling, never a local container)
                if (isLocalName(op.name)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is a local container, so it cannot be reparented`);
                    break;
                }
                if (op.parent !== '' && op.parent !== '$root' && isLocalName(op.parent)) {
                    noteSkip(skipped, applied, i + 1,
                        `the parent ${op.parent} is a local container, so a control cannot be `
                            + 'moved into it');
                    break;
                }
                const control = model.controls.find((entry) => entry.name === op.name);
                // a control created inside a local container (the slice-B review fix): the
                // creation line names the bare variable, which no rewrite may replace - the
                // same sentence the planner refuses with, before the control's own refusals
                // ('$root' is the figure's other spelling, never a local container)
                if (control !== undefined && control.parent !== '$root'
                        && isLocalName(control.parent)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is created in the local container ${control.parent}, `
                            + 'so its parent cannot be rewritten');
                    break;
                }
                if (control === undefined || control.gridPlaced === true) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} does not exist in the file as it stands now, `
                            + 'so the whole operation is skipped');
                    break;
                }
                if (control.type === 'unknown' || control.factory !== undefined) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is created by a call the tool does not own, `
                            + 'so it cannot be reparented');
                    break;
                }
                const found = spansInLines(lines, op.name);
                if (found.createLineCount !== 1 || found.blockStart === 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} does not exist in the file as it stands now, `
                            + 'so the whole operation is skipped');
                    break;
                }
                // the replay net of the cursor round-2 fix: a block line that carries a
                // neighbor's statement is not the reparent's to rewrite, the planner's own
                // words - never the lying "has no Position line" skip of the shared shape
                if (found.neighborLine > 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} shares its line with another statement, so it `
                            + 'must stand on its own line before it can be reparented');
                    break;
                }
                const figure = model.controls.find((entry) => entry.type === 'uifigure');
                const parentProblem = reparentParentProblem(lines, op.parent,
                    figure === undefined ? '' : figure.name);
                if (parentProblem !== '') {
                    noteSkip(skipped, applied, i + 1, parentProblem);
                    break;
                }
                // the replay net of the descendant cycle (ruling C2): a move into the control
                // itself or one of its descendants skips, with the planner's standing
                // sentence - the chain is read from THE LINES THE REPLAY HOLDS, so a stale
                // op cannot ride a parent chain the replay has already rewritten (the zh
                // mapping rides the drag path's existing entry)
                if (descendantCycleInLines(lines, op.name, op.parent)) {
                    noteSkip(skipped, applied, i + 1,
                        `the parent ${op.parent} is the control ${op.name} itself or one of `
                            + 'its descendants, so the reparent is refused');
                    break;
                }

                // the Position line: the LAST assignment inside the creation block, by line
                // number - the line the rebase rewrites. An auto-placed child has no Position
                // line of its own (slice A): nothing is skipped for one and no Position line
                // is rewritten or added - the creation-line parent splice below is the whole
                // edit.
                const positionPattern = new RegExp(
                    `^([ \\t]*app\\.${escapeRegExpText(op.name)}\\.Position[ \\t]*=[ \\t]*)`
                        // the terminator is optional (the gemini round-2 core family, ruling
                        // C2): the planner plans a semicolonless one-line Position, so the
                        // apply must rebase it too - a lying "has no Position line" skip
                        // would send the user hunting a line that is not the problem. The
                        // no-';' arm captures the trailing spaces byte for byte, so the
                        // rewrite keeps the line's own tail.
                        + '\\[[^\\]]*\\]([ \\t]*(?:;.*|%.*)?)$');
                let positionLine = 0;
                for (let n = found.blockStart; n <= found.blockEnd; n += 1) {
                    if (positionPattern.test(lines[n - 1])) positionLine = n;
                }
                const autoSplice = control.autoPlaced === true;
                if (positionLine === 0 && !autoSplice) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} has no Position line in the file as it stands `
                            + 'now, so the whole operation is skipped');
                    break;
                }
                let position = null;
                if (positionLine !== 0 && !autoSplice) {
                    // the rebase: the old Position through the root frame, then into the new
                    // parent's drawable frame - the same frames the canvas draws with
                    const [rebased, frameReason] = rebasedPosition(model, op.name, op.parent);
                    if (rebased === null) {
                        noteSkip(skipped, applied, i + 1, frameReason);
                        break;
                    }
                    position = rebased;
                }

                // the creation line's parent argument, the first app.<...> of the call: the op
                // names the figure with '', whose NAME the creation line carries
                const newArg = op.parent === '' || op.parent === '$root'
                    ? (figure === undefined ? '' : figure.name)
                    : op.parent;
                const oldArg = control.parent === '' || control.parent === '$root'
                    ? (figure === undefined ? '' : figure.name)
                    : control.parent;
                const creationPattern = new RegExp(
                    `^([ \\t]*app\\.${escapeRegExpText(op.name)}[ \\t]*=[ \\t]*[A-Za-z]\\w*`
                        + `[ \\t]*\\([ \\t]*)app\\.${escapeRegExpText(oldArg)}([ \\t]*[,)].*)$`);
                if (oldArg === '' || !creationPattern.test(lines[found.createLine - 1])) {
                    noteSkip(skipped, applied, i + 1,
                        `the creation line of ${op.name} does not name a parent, so the whole `
                            + 'operation is skipped');
                    break;
                }
                lines[found.createLine - 1] = lines[found.createLine - 1].replace(
                    creationPattern, `$1app.${newArg}$2`);
                if (position !== null) {
                    lines[positionLine - 1] = lines[positionLine - 1].replace(
                        positionPattern, `$1${positionText(position)}$2`);
                }
                applied[i] = true;
                break;
            }
            case 'reorderControl': {
                // anchored by content like deleteControl: the block groups are found on THE
                // LINES THE REPLAY HOLDS at every apply, the sibling structure and the
                // records' state are re-read from the model's records, and the unit travels
                // byte for byte - only its place in the creation sequence changes
                if (typeof op.name !== 'string' || op.name === ''
                        || (op.direction !== 'forward' && op.direction !== 'backward')) {
                    noteSkip(skipped, applied, i + 1,
                        'the operation does not carry the fields makeReorderControl makes');
                    break;
                }
                // an anonymous control skips before the local check (Task C, ruling Q5)
                if (isAnonymousName(op.name)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is anonymous, so it cannot be reordered`);
                    break;
                }
                // a local ('$'-prefixed) name skips before any other check (Task 5): the
                // replay never rewrites a line for an operation the planner refuses
                if (isLocalName(op.name)) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is a local container, so it cannot be reordered`);
                    break;
                }
                const control = model.controls.find((entry) => entry.name === op.name);
                if (control === undefined) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} does not exist in the file as it stands now, `
                            + 'so the whole operation is skipped');
                    break;
                }
                if (control.gridPlaced === true) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} is placed by a grid, so the whole operation `
                            + 'is skipped');
                    break;
                }
                const found = spansInLines(lines, op.name);
                if (found.createLineCount !== 1 || found.blockStart === 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} does not exist in the file as it stands now, `
                            + 'so the whole operation is skipped');
                    break;
                }
                // the replay net of the gemini round-2 core family (ruling C4): a block line
                // that carries a neighbor's statement is not the reorder's to move, the
                // planner's own words
                if (found.neighborLine > 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} shares its line with another statement, so it `
                            + 'must stand on its own line before it can be reordered');
                    break;
                }

                // the siblings, in the records' order - that order is the file's creation
                // sequence; the neighbour must still be there for the move to step past
                const parent = control.parent === '$root' ? '' : control.parent;
                const siblings = model.controls
                    .filter((entry) => (entry.parent === '$root' ? '' : entry.parent) === parent);
                const at = siblings.findIndex((entry) => entry.name === op.name);
                const neighbour = op.direction === 'backward'
                    ? siblings[at - 1]
                    : siblings[at + 1];
                if (at < 0 || neighbour === undefined) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${op.name} has no sibling ${op.direction} in the file as `
                            + 'it stands now, so the whole operation is skipped');
                    break;
                }
                const neighbourFound = spansInLines(lines, neighbour.name);
                if (neighbourFound.createLineCount !== 1 || neighbourFound.blockStart === 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the control ${neighbour.name} does not exist in the file as it stands `
                            + 'now, so the whole operation is skipped');
                    break;
                }

                // both groups, by content, as one run of the members' blocks
                const group = blockGroupInLines(lines, model.controls, op.name);
                if (group.firstLine === 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the block group of ${op.name} is not one run of the members' blocks `
                            + 'in the file as it stands now, so the whole operation is skipped');
                    break;
                }
                const neighbourGroup = blockGroupInLines(lines, model.controls, neighbour.name);
                if (neighbourGroup.firstLine === 0) {
                    noteSkip(skipped, applied, i + 1,
                        `the block group of ${neighbour.name} is not one run of the members' `
                            + 'blocks in the file as it stands now, so the whole operation is '
                            + 'skipped');
                    break;
                }

                // the unit: the group's lines, and the blank line immediately above them when
                // one is there - it travels with the group, so the separation stands where
                // the group lands
                let cutStart = group.firstLine;
                if (cutStart - 1 >= 1 && isBlankLine(lines[cutStart - 2])) cutStart -= 1;
                const count = group.lastLine - cutStart + 1;
                const unit = lines.slice(cutStart - 1, group.lastLine);
                const unitTerminators = terminators.slice(cutStart - 1, group.lastLine);

                // the boundary: backward lands the unit before the neighbour's whole group -
                // before its leading blank, when one is there, so the unit keeps a blank
                // above it; forward lands it right after the neighbour's whole group's last
                // line, where the unit's own leading blank is the separation that follows
                let insertAt;
                if (op.direction === 'backward') {
                    insertAt = neighbourGroup.firstLine;
                    if (insertAt - 1 >= 1 && isBlankLine(lines[insertAt - 2])) insertAt -= 1;
                } else {
                    insertAt = neighbourGroup.lastLine + 1;
                }
                if (cutStart < insertAt) insertAt -= count;

                // the cut, then the insert, each shifting the later operations' anchors and
                // the methods the way deleteControl's spans and addControl's blocks do; an
                // anchor inside the unit travels with it (held negative between the two)
                for (let j = i + 1; j < live.length; j += 1) {
                    const p = live[j].line;
                    if (p >= cutStart && p <= group.lastLine) live[j].line = cutStart - p - 1;
                    else if (p > group.lastLine) live[j].line -= count;
                }
                lines.splice(cutStart - 1, count);
                terminators.splice(cutStart - 1, count);
                methods = shiftMethods(methods, group.lastLine, -count);
                lines.splice(insertAt - 1, 0, ...unit);
                terminators.splice(insertAt - 1, 0, ...unitTerminators);
                methods = shiftMethods(methods, insertAt - 1, count);
                for (let j = i + 1; j < live.length; j += 1) {
                    const p = live[j].line;
                    if (p < 0) live[j].line = insertAt - p - 1;
                    else if (p >= insertAt) live[j].line += count;
                }
                applied[i] = true;
                break;
            }
            case 'addControl': {
                // anchored by content: the two anchors are found on the lines the replay
                // holds, at every apply, never line numbers stored in the operation
                const anchors = findAddControlAnchors(lines, model.methods);
                if (anchors === null) {
                    noteSkip(skipped, applied, i + 1,
                        'the file has no properties (Access = public) block or no createComponents block to anchor the new control on');
                    break;
                }
                let taken = '';
                for (const comp of op.components) {
                    if (addControlNameTaken(lines, methods, comp.name)) {
                        taken = comp.name;
                        break;
                    }
                }
                if (taken !== '') {
                    noteSkip(skipped, applied, i + 1,
                        `the name ${taken} is taken in the file as it stands now, so the whole operation is skipped`);
                    break;
                }
                // an anonymous parent skips before any other check (Task C, ruling Q5): the
                // same sentence makeAddControl refuses with, no line ever written into a
                // creation the file assigns to nothing
                if (typeof op.parent === 'string' && op.parent !== ''
                        && op.parent !== '$root' && isAnonymousName(op.parent)) {
                    noteSkip(skipped, applied, i + 1,
                        `the parent ${op.parent} is anonymous, so a new control cannot be `
                            + 'placed in it');
                    break;
                }
                const parentProblem = addControlParentProblem(lines, op.parent, anchors.style.figureName);
                if (parentProblem !== '') {
                    noteSkip(skipped, applied, i + 1, parentProblem);
                    break;
                }

                const written = addControlLines(op, anchors.style);
                insertAfter(lines, terminators, anchors.properties, written.declarations, fallbackEol);
                for (let j = i + 1; j < live.length; j += 1) {
                    if (live[j].line > anchors.properties) live[j].line += written.declarations.length;
                }
                methods = shiftMethods(methods, anchors.properties, written.declarations.length);

                const blockAt = anchors.components + written.declarations.length;
                insertAfter(lines, terminators, blockAt, written.block, fallbackEol);
                for (let j = i + 1; j < live.length; j += 1) {
                    if (live[j].line > blockAt) live[j].line += written.block.length;
                }
                methods = shiftMethods(methods, blockAt, written.block.length);
                applied[i] = true;
                break;
            }
            default:
                noteSkip(skipped, applied, i + 1,
                    `the operation kind ${op.kind} is not one of setProperty, setPosition, `
                    + 'addCallback, addControl, deleteControl, renameControl, reparentControl, '
                    + 'reorderControl');
        }
    }

    const src = { ...model.src, lines, terminators };
    const model2 = { ...model, src, lines, methods };
    return [model2, { applied, skipped }];
}

// ===========================================================================
function insertAfter(lines, terminators, p, newLines, fallbackEol) {
    let eol = terminators[p - 1];
    if (eol === '') {
        eol = fallbackEol;
        terminators[p - 1] = eol;
    }
    const newTerminators = newLines.map(() => eol);
    lines.splice(p, 0, ...newLines);
    terminators.splice(p, 0, ...newTerminators);
}

function shiftMethods(methods, p, count) {
    return methods.map((method) => {
        const next = { ...method, body: method.body.slice() };
        if (next.startLine > p) next.startLine += count;
        if (next.endLine > p) next.endLine += count;
        return next;
    });
}

// ===========================================================================
// The line the new callback method anchors on when no method of the class is a callback
// (Decision N): going up from the close-request function's line, the first line that is
// neither blank nor a comment is the end of the method that precedes it in the block that
// holds it - or, when the close-request function is the block's first method, the block's
// methods header. -1 when neither is there. Scanned on the lines, because the parsed methods
// carry no block of their own.
function closeRequestAnchor(lines, closeLine) {
    for (let n = closeLine - 1; n >= 1; n -= 1) {
        const trimmed = lines[n - 1].trim();
        if (trimmed === '' || (isCommentLine(trimmed) && blockMarkerOf(lines[n - 1]) === 'none')) continue;
        return n;
    }
    return -1;
}

function callbackMethodNames(model) {
    const names = [];
    if (model === null || typeof model !== 'object' || !Array.isArray(model.controls)) return names;
    for (const control of model.controls) {
        if (!Array.isArray(control.callbacks)) continue;
        for (const callback of control.callbacks) {
            if (typeof callback.method === 'string' && callback.method !== '') {
                names.push(callback.method);
            }
        }
    }
    return [...new Set(names)];
}

function humanWords(propName) {
    let s = propName;
    if (s.length >= 3 && s.slice(-3) === 'Fcn') s = s.slice(0, -3);
    s = s.replace(/([A-Za-z0-9])([A-Z])/g, '$1 $2');
    if (s === '') return '';
    return s[0] + s.slice(1).toLowerCase();
}

function hasOpFields(op) {
    if (op === null || typeof op !== 'object') return false;
    if (op.kind === 'deleteControl') {
        return Array.isArray(op.names) && op.names.length > 0
            && op.names.every((name) => typeof name === 'string' && name !== '');
    }
    if (op.kind === 'renameControl') {
        return typeof op.from === 'string' && op.from !== ''
            && typeof op.to === 'string' && op.to !== '';
    }
    if (op.kind === 'reparentControl') {
        return typeof op.name === 'string' && op.name !== ''
            && typeof op.parent === 'string';
    }
    if (op.kind === 'reorderControl') {
        return typeof op.name === 'string' && op.name !== ''
            && (op.direction === 'forward' || op.direction === 'backward');
    }
    if (op.kind === 'addControl') {
        return ['kind', 'parent', 'position', 'components']
            .every((field) => Object.prototype.hasOwnProperty.call(op, field))
            && Array.isArray(op.position) && op.position.length === 4
            && Array.isArray(op.components) && op.components.length > 0;
    }
    return ['kind', 'control', 'prop', 'line', 'expect', 'text']
        .every((field) => Object.prototype.hasOwnProperty.call(op, field));
}

function noteSkip(skipped, applied, opIndex, reason) {
    skipped.push({ opIndex, reason });
    applied[opIndex - 1] = false;
}

// ===========================================================================
// True when NAME is a local container's synthetic name - '$' plus the file's variable, counted
// on a rebind ('$gMain', '$gMain$2'); the parse never answers '$root'. The replay skip of
// Task 5: a structural operation on a local name, or a reparent into one, never rewrites a
// line, the same sentences the planners refuse with.
function isLocalName(name) {
    return typeof name === 'string' && name.startsWith('$');
}

// The first local ('$'-prefixed) name of a delete's set - the names given, then their
// descendants, appended in the file's creation order, the same closure makeDeleteControl
// The first local ('$'-prefixed) name of a delete's set - the names given, then their
// descendants, appended in the file's creation order, the same closure makeDeleteControl
// walks - answered IN SET ORDER (the factory-DISPLAY slice, ruling Q6): a reserved
// factory-internal identity first, a plain local container after it, nothing when the set
// holds neither. The anonymous category is answered before this one, as the planner does.
function factoryDeleteTargetOf(model, names) {
    const set = names.slice();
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
    for (const name of set) {
        if (isFactoryInternalName(name)) return { name, internal: true };
        if (isLocalName(name)) return { name, internal: false };
    }
    return { name: undefined, internal: false };
}

// The first anonymous ('$anonymous@'-reserved) name of a delete's set - the same closure
// localDeleteTarget walks. '' when none is anonymous (Task C: the replay skip mirrors the
// planner, so a delete that would carry an anonymous control out skips without rewriting
// a line).
function anonymousDeleteTarget(model, names) {
    const set = names.slice();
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
    const hit = set.find((name) => isAnonymousName(name));
    return hit === undefined ? '' : hit;
}

// The first reserved factory-internal identity an op NAMES - its control, a delete's
// name, the renamed one, the reparent's control or parent, an add's parent - or '' (the
// factory-DISPLAY slice, ruling Q6). Name-based, the way the anonymous guards are: the
// reserved identity is recognizable without the records, so a hand-crafted op cannot
// slip past by naming a control the planner never would.
function factoryInternalTargetOf(op) {
    if (op === null || typeof op !== 'object') return '';
    const names = [];
    if (typeof op.control === 'string') names.push(op.control);
    if (typeof op.from === 'string') names.push(op.from);
    if (typeof op.name === 'string') names.push(op.name);
    if (Array.isArray(op.names)) {
        for (const entry of op.names) {
            if (typeof entry === 'string') names.push(entry);
        }
    }
    if (typeof op.parent === 'string' && op.parent !== '' && op.parent !== '$root') {
        names.push(op.parent);
    }
    const hit = names.find((name) => isFactoryInternalName(name));
    return hit === undefined ? '' : hit;
}

// ===========================================================================
// True when PARENT is NAME itself or one of NAME's descendants, the chain read from THE
// REPLAYED LINES (ruling C2): every creation line's parent argument, first match wins, and
// the walk stops with a seen set so a broken chain cannot loop. '' and '$root' name the
// figure, which is no one's descendant.
function descendantCycleInLines(lines, name, parent) {
    if (parent === '' || parent === '$root') return false;
    const span = createComponentsSpan(lines);
    if (span === null) return false;
    const parentOf = new Map();
    const locals = new Map();
    const localCount = new Map();
    const creation = /^\s*(app\.)?([A-Za-z]\w*)\s*=\s*ui[A-Za-z]\w*\s*\(\s*(app\.)?([A-Za-z]\w*)/;
    let commentDepth = 0;
    for (let n = 1; n <= span.end - 1; n += 1) {
        const line = lines[n - 1];
        const role = blockMarkerOf(line);
        commentDepth = blockStep(commentDepth, line);
        if (n <= span.start || role !== 'none' || commentDepth > 0) continue;
        const hit = creation.exec(codePartOf(line));
        if (hit === null) continue;
        const isAppTarget = hit[1] === 'app.';
        const targetRaw = hit[2];
        const isAppParent = hit[3] === 'app.';
        const parentRaw = hit[4];
        const resolvedParent = isAppParent ? parentRaw : (locals.get(parentRaw) ?? '');
        if (resolvedParent === '') continue;
        if (isAppTarget) {
            if (!parentOf.has(targetRaw)) parentOf.set(targetRaw, resolvedParent);
        } else if (targetRaw !== 'root') {
            const count = (localCount.get(targetRaw) ?? 0) + 1;
            localCount.set(targetRaw, count);
            const synthetic = count === 1 ? `$${targetRaw}` : `$${targetRaw}$${count}`;
            locals.set(targetRaw, synthetic);
            parentOf.set(synthetic, resolvedParent);
        }
    }
    let row = parent;
    const seen = new Set();
    while (typeof row === 'string' && row !== '' && !seen.has(row)) {
        seen.add(row);
        if (row === name) return true;
        row = parentOf.get(row);
    }
    return false;
}

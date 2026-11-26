// Replaying edits on a model: no node: import, no DOM, no file is written, and nothing of a file's
// text is ever evaluated. The model given is never changed; the answer is a new one.

/**
 * [MODEL2, REPORT] = applyOps(MODEL, OPS) replays the operations in the order they are given and
 * returns the changed model. OPS is one operation or an array of operations. Nothing is written to
 * a file here; the caller serializes MODEL2 with serializeModel when it wants the text.
 *
 * REPORT.APPLIED is an array of booleans, one entry per operation. REPORT.SKIPPED is an array of
 * OPINDEX and REASON, one entry per operation that was not applied. OPINDEX is 1-based, as every
 * line number is.
 *
 * Every operation is anchored by LINE NUMBER, never by content: the real app assigns the same
 * property three times with the same text, so content matching would hit the wrong line. An
 * operation of kind 'setProperty' or 'setPosition' applies when the line it names holds the text it
 * expects, or holds the text that line held when the replay began - the second rule is what lets a
 * second operation on a line our own earlier operation already rewrote still apply, because after
 * an operation is applied its expected text is its own new text as far as the operations that
 * follow are concerned. A line that holds neither - the file on disk changed - is skipped with the
 * reason 'the line on disk no longer matches'.
 *
 * MODEL2 is a new model, and the model given is never changed: LINES and SRC.LINES are one new
 * array, one entry per line of the file, and SRC is a new object carrying the new lines and the new
 * terminators. The BYTES and the TEXT of SRC stay those of the file as it was opened - Task 9
 * fingerprints the bytes - and the terminators keep one ending per line, so a file that mixes CRLF
 * and LF keeps every line's own ending. The controls, and everything else the reader computed from
 * the file as it was opened, are not shifted: the caller that needs fresh numbers re-parses the
 * serialized text, which is what the save validation does.
 *
 * Deviations from v1 (uid.applyOps):
 *   - the kind 'addCallback' is not served in this version: applyOps skips an operation of it with
 *     the sentence 'the operation kind addCallback is not served in this version'. v1's case
 *     'addCallback' and the four local functions that serve it - insertAfter, shiftMethods,
 *     callbackMethodNames and humanWords - are Task 26's, with the shifting of the line numbers of
 *     the operations that come later in the list and of the method records of the model, and with
 *     inserting after a line the terminator of that line or, when it ends the file without a
 *     newline, the dominant terminator of the file. Nothing here inserts a line, so no line number
 *     and no terminator moves.
 *   - MODEL2 is a new object where v1's answer was a value copy of the struct; the aliasing of
 *     v1's lines, src.terminators and methods into the model given would otherwise let a replay
 *     write into it.
 *   - an operation whose LINE is not a whole number is skipped as a line outside the file; v1
 *     compared it with the bounds of the file and would have failed to index the line.
 *   - REPORT.APPLIED is an array of booleans where v1 had a logical row, and REPORT.SKIPPED an
 *     array of plain objects with the same field names.
 *   - a struct became a plain object and a struct array an array of plain objects.
 *
 * Errors:
 *   ApplyFailed   the argument is not the model that parseComponents returned.
 *
 * See also makeOp, serializeModel, parseComponents.
 */
export function applyOps(model, ops) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.lines) ||
            model.src === null || typeof model.src !== 'object' ||
            !Array.isArray(model.src.terminators)) {
        throw Object.assign(
            new Error('The model must be the object that parseComponents returned.'),
            { code: 'ApplyFailed' });
    }

    const live = Array.isArray(ops) ? ops : [ops];
    const lines = model.lines.slice();
    const terminators = model.src.terminators.slice();
    const originalLines = model.lines.slice();   // the text the replay found at every line
    const applied = new Array(live.length).fill(false);
    const skipped = [];

    for (let i = 0; i < live.length; i += 1) {
        const op = live[i];
        if (!hasOpFields(op)) {
            noteSkip(skipped, applied, i + 1,
                'the operation does not carry the fields makeOp makes');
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
                if (lines[op.line - 1] !== op.expect && originalLines[op.line - 1] !== op.expect) {
                    noteSkip(skipped, applied, i + 1,
                        `the line on disk no longer matches what the operation expects at line ${op.line}`);
                    continue;
                }
                lines[op.line - 1] = op.text;
                applied[i] = true;
                break;
            }
            case 'addCallback':
                // Task 26 replaces this refusal with v1's case: the binding line inserted after
                // op.line, the empty method after the callbacks block, and the line numbers that
                // follow both shifted with the lines that were inserted.
                noteSkip(skipped, applied, i + 1,
                    'the operation kind addCallback is not served in this version');
                break;
            default:
                noteSkip(skipped, applied, i + 1,
                    `the operation kind ${op.kind} is not one of setProperty, setPosition, addCallback`);
        }
    }

    const src = { ...model.src, lines, terminators };
    const model2 = { ...model, src, lines };
    return [model2, { applied, skipped }];
}

// ===========================================================================
// True when OP carries the fields makeOp makes.
function hasOpFields(op) {
    if (op === null || typeof op !== 'object') return false;
    return ['kind', 'control', 'prop', 'line', 'expect', 'text']
        .every((field) => Object.prototype.hasOwnProperty.call(op, field));
}

// ===========================================================================
// Record one operation that was not applied.
function noteSkip(skipped, applied, opIndex, reason) {
    skipped.push({ opIndex, reason });
    applied[opIndex - 1] = false;
}

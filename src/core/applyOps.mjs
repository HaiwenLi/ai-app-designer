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
 * Every operation is anchored by LINE NUMBER, never by content. An operation of kind
 * 'addCallback' inserts the binding line after the line its LINE names, and inserts the empty
 * method at the end of the callbacks block as the replay has left it: a method an earlier
 * 'addCallback' of the same replay inserted is the last callback method then, so two pending
 * operations land their methods in the order they stand in, after the last real callback.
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
            case 'addCallback': {
                if (!Number.isInteger(op.line) || op.line < 1 || op.line > lines.length) {
                    noteSkip(skipped, applied, i + 1,
                        `the line number ${op.line} is outside the file`);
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

                // the last callback method as the replay has left it: the methods the earlier
                // addCallback operations of this replay inserted are callback methods too
                const callbackNames = callbackMethodNames(model).concat(insertedNames);
                let lastEnd = -1;
                for (const method of methods) {
                    if (callbackNames.includes(method.name)) {
                        lastEnd = Math.max(lastEnd, method.endLine);
                    }
                }
                if (lastEnd < 0) {
                    lastEnd = Math.max(...methods.map((method) => method.endLine));
                }
                const fnLine = methods.filter((method) => method.endLine === lastEnd).map((m) => m.startLine);
                const indentMatch = /^[ \t]*/.exec(lines[fnLine[0] - 1]);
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
            default:
                noteSkip(skipped, applied, i + 1,
                    `the operation kind ${op.kind} is not one of setProperty, setPosition, addCallback`);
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
    return ['kind', 'control', 'prop', 'line', 'expect', 'text']
        .every((field) => Object.prototype.hasOwnProperty.call(op, field));
}

function noteSkip(skipped, applied, opIndex, reason) {
    skipped.push({ opIndex, reason });
    applied[opIndex - 1] = false;
}
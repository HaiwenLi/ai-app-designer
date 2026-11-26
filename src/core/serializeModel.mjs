// The pure writer of an app file's text: no node: import, no file system, no DOM - the same
// module runs in Node, in the server and in the page.

/**
 * TEXT = serializeModel(MODEL) joins MODEL.lines with the terminator of each line, as
 * MODEL.src.terminators holds it, and returns the text.
 *
 * Nothing is appended. The terminator of the last line already carries the final newline of
 * the file, and it is empty only when the file does not end with a newline, so joining the
 * lines with their own terminators is exactly the text of the file as it was read: the
 * byte-order mark, which is not part of the text, is added back by sourceBytes, and nothing
 * here adds or removes a byte of any line the caller did not change.
 *
 * The lines are joined with a loop, one line and its terminator at a time. (v1 joined with a
 * loop too: MATLAB's strjoin refuses a cell array of delimiters that has as many elements as
 * the parts.)
 *
 * Deviation from v1: the Source carries the lines now - a model's lines is that same array -
 * so a model without lines of its own, `{ src }` being enough, joins src.lines with
 * src.terminators.
 *
 * Errors:
 *   SerializeFailed  the model is not the object that parseComponents returns.
 *
 * See also parseComponents, sourceBytes, applyOps.
 */
export function serializeModel(model) {
    const src = model !== null && typeof model === 'object' ? model.src : null;
    if (src === null || typeof src !== 'object' || !Array.isArray(src.terminators)) {
        throw Object.assign(
            new Error('The model must be the object that parseComponents returned.'),
            { code: 'SerializeFailed' });
    }

    const terminators = src.terminators;
    const lines = model.lines !== undefined ? model.lines : src.lines;
    if (!Array.isArray(lines) || lines.length !== terminators.length) {
        throw Object.assign(
            new Error(`The model holds ${Array.isArray(lines) ? lines.length : 'no'} lines but the source holds ${terminators.length} terminators, so the text cannot be joined.`),
            { code: 'SerializeFailed' });
    }

    let text = '';
    for (let k = 0; k < lines.length; k += 1) {
        text += lines[k] + terminators[k];
    }
    return text;
}

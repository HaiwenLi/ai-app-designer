// The lines on which two texts differ: no node: import, no DOM, and nothing of a file's text is
// ever evaluated - the texts are only split and compared.

/**
 * CHANGED = diffLines(OLDTEXT, NEWTEXT) compares the two texts line by line and returns the
 * 1-based numbers of the lines that differ. A line that exists on one side only differs, so a
 * text that grew by two lines reports the two new numbers and nothing else.
 *
 * A line ends at a CRLF or at a lone LF, exactly the way readAppSource splits lines, so a file
 * that mixes its endings is compared correctly. The terminator is not part of a line here: two
 * texts whose only difference is a final newline have no differing line, because a final newline
 * is not a line.
 *
 * CHANGED is an array of numbers, empty when the texts hold the same lines. The acceptance test
 * uses it to prove that a save changed exactly the lines it was allowed to change.
 *
 * Deviations from v1 (uid.diffLines): the text of a file is a string here, so v1's conversion of
 * a string scalar to a character row is gone; DiffFailed stays for an argument that is not a
 * string. A double row vector became an array of numbers. v1's toLines stays a local function
 * under its name.
 *
 * Errors:
 *   DiffFailed  an argument is not a string.
 *
 * See also readAppSource, validateSave.
 */
export function diffLines(oldText, newText) {
    if (typeof oldText !== 'string' || typeof newText !== 'string') {
        throw Object.assign(
            new Error('Both texts must be strings.'),
            { code: 'DiffFailed' });
    }

    const oldLines = toLines(oldText);
    const newLines = toLines(newText);

    const changed = [];
    const n = Math.min(oldLines.length, newLines.length);
    for (let k = 0; k < n; k += 1) {
        if (oldLines[k] !== newLines[k]) changed.push(k + 1);
    }
    // a line that exists on one side only differs
    for (let k = n; k < oldLines.length; k += 1) changed.push(k + 1);
    for (let k = n; k < newLines.length; k += 1) changed.push(k + 1);

    return changed;
}

// ===========================================================================
/**
 * Split TEXT into its lines, without their terminators.
 *
 * The split is the split of readAppSource: at a CRLF or at a lone LF. A text that ends with a
 * terminator has no empty line after it, so 'a\nb\n' and 'a\nb' hold the same two lines.
 */
function toLines(text) {
    if (text === '') return [];
    const lines = text.split(/\r\n|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
}

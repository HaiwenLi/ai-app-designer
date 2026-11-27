// The lines on which two texts differ, insertion-aware: no node: import, no DOM, and nothing of a
// file's text is ever evaluated - the texts are only split and compared.

/**
 * ROWS = diffLines(OLDTEXT, NEWTEXT) compares the two texts and answers one row per differing
 * line, in the order of the new text's line numbers:
 *
 *   { line, kind, old, new }
 *
 *   kind 'added'    a line the old text has no partner for: an inserted line. old is '' and new
 *                   is the line's text.
 *   kind 'changed'  a line that stands where an old line stood, with other text: old is the old
 *                   line's text and new the new one. A line the new text dropped is a changed row
 *                   with new '' at the old line's number - the operations never remove lines, so
 *                   a removal is the edge of the shape, not its work.
 *
 * The rows cover every differing line exactly once; identical texts answer []. An insertion
 * mid-file answers the inserted lines alone - the lines after them are not changed rows - which is
 * what the confirmation of a save shows (spec 9.11): every changed line with its number, the old
 * text and the new, inserted lines marked as added.
 *
 * The alignment peels the common prefix and the common suffix off, and aligns what is left by its
 * longest common subsequence, over one dynamic-programming table (app files are small). Equal
 * lines anchor the alignment, a run of new-only lines is one insertion, and an old-only line next
 * to new-only lines pairs with the first of them as a change. Lines that repeat through a file -
 * blank lines, end - can leave two alignments of the same length; the walk then matches equal
 * lines from the end, which keeps every repeated line matched and never invents a change whose
 * two texts are equal.
 *
 * A line ends at a CRLF or at a lone LF, exactly the way readAppSource splits lines, so a file
 * that mixes its endings is compared correctly. The terminator is not part of a line here: two
 * texts whose only difference is a final newline have no row, because a final newline is not a
 * line.
 *
 * Deviations from v1 (uid.diffLines): the text of a file is a string here, so v1's conversion of
 * a string scalar to a character row is gone; DiffFailed stays for an argument that is not a
 * string. v1 answered the differing line numbers as a double row vector, compared position by
 * position; the answer is now one row object per differing line, with the kind the confirmation
 * shows, because the position-wise numbers listed every mid-file insertion as changed lines. v1's
 * toLines stays a local function under its name.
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

    const rows = [];

    // The common prefix needs no row. The common suffix is peeled only up to the prefix, so that
    // texts of lines alone keep a middle that holds the difference.
    let p = 0;
    const min = Math.min(oldLines.length, newLines.length);
    while (p < min && oldLines[p] === newLines[p]) p += 1;
    let s = 0;
    while (s < oldLines.length - p && s < newLines.length - p
            && oldLines[oldLines.length - 1 - s] === newLines[newLines.length - 1 - s]) {
        s += 1;
    }

    const a = oldLines.slice(p, oldLines.length - s);
    const b = newLines.slice(p, newLines.length - s);
    if (a.length === 0 && b.length === 0) return rows;

    // The longest common subsequence of the middle: dp[(i, j)] holds the subsequence length under
    // a[0..i) and b[0..j).
    const n = a.length;
    const m = b.length;
    const w = m + 1;
    const dp = new Int32Array((n + 1) * w);
    for (let i = 1; i <= n; i += 1) {
        for (let j = 1; j <= m; j += 1) {
            dp[i * w + j] = a[i - 1] === b[j - 1]
                ? dp[(i - 1) * w + (j - 1)] + 1
                : Math.max(dp[(i - 1) * w + j], dp[i * w + (j - 1)]);
        }
    }

    // Walk the table backwards into steps. An equal pair takes the diagonal, which is always an
    // optimal step; otherwise the longer side steps, an insertion before a deletion, so that the
    // reversed steps read a replaced line as old line first, new line second.
    const steps = [];
    let i = n;
    let j = m;
    while (i > 0 && j > 0) {
        if (a[i - 1] === b[j - 1]) {
            steps.push({ t: 'eq', i: i - 1 });
            i -= 1;
            j -= 1;
        } else if (dp[(i - 1) * w + j] > dp[i * w + (j - 1)]) {
            steps.push({ t: 'del', i: i - 1 });
            i -= 1;
        } else {
            steps.push({ t: 'ins', j: j - 1 });
            j -= 1;
        }
    }
    while (i > 0) { steps.push({ t: 'del', i: i - 1 }); i -= 1; }
    while (j > 0) { steps.push({ t: 'ins', j: j - 1 }); j -= 1; }
    steps.reverse();

    // Forward over the steps: an old-only line waits for the next new-only line and pairs with it
    // as a change; a new-only line with none waiting is added; the old-only lines left at the end
    // of a run are removals, reported at their own old numbers.
    const pending = [];
    for (const step of steps) {
        if (step.t === 'eq') {
            while (pending.length > 0) {
                const del = pending.shift();
                rows.push({ line: p + del.i + 1, kind: 'changed', old: a[del.i], new: '' });
            }
        } else if (step.t === 'del') {
            pending.push(step);
        } else if (pending.length > 0) {
            const del = pending.shift();
            rows.push({ line: p + step.j + 1, kind: 'changed', old: a[del.i], new: b[step.j] });
        } else {
            rows.push({ line: p + step.j + 1, kind: 'added', old: '', new: b[step.j] });
        }
    }
    while (pending.length > 0) {
        const del = pending.shift();
        rows.push({ line: p + del.i + 1, kind: 'changed', old: a[del.i], new: '' });
    }

    return rows;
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

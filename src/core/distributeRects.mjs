// Spacing a selection evenly along one axis: v1's uid.distributeRects, ported. Pure geometry on
// a rect table - no figure, no component, no file is written, and no text of the file is
// evaluated.

/**
 * [OUT, REASON] = distributeRects(RECTS, SELECTEDNAMES, AXIS) keeps the two outer selected
 * controls where they are and moves the controls between them so that the gaps between
 * consecutive controls become equal. AXIS is 'horizontal' or 'vertical'. RECTS is the whole rect
 * table of controlRects - the fields name, parent, x, y, w, h, gridPlaced, one row per control
 * plus the '$root' row - and the rows that are not selected come back unchanged, in their order.
 * Only x ('horizontal') or y ('vertical') of the controls between the outer two changes: the outer
 * two keep their positions, and w and h never change.
 *
 * THE GAPS. The gap between two consecutive controls is measured between the edges that face each
 * other: for 'horizontal', from the right edge of one control to the left edge of the next; for
 * 'vertical', from the top edge of the lower control to the bottom edge of the higher one (y
 * grows up, as everywhere in the app-root frame). The two outer controls - the one with the least
 * near edge and the one with the greatest far edge - never move; the controls between them are
 * placed so that all n-1 gaps come out equally wide, from the outermost near edge to the outermost
 * far edge. When two controls tie for an outer edge, the first one in the sorted order keeps the
 * outside: the least near edge wins its tie by being first in the sort, and the greatest far edge
 * wins its tie by having the smaller near edge. Measured on the real app, three dropdowns tied on
 * y kept the first as the outer and moved the other two.
 *
 * REFUSALS. REASON is '' when the axis applies. It is non-empty when the command is refused, and a
 * refused call returns the input table unchanged, so a caller that applies what it receives
 * changes nothing; the caller shows the reason in the status line (plan amendment 19). The
 * wordings:
 *   'the selected controls are in different parents'
 *        the design refuses a command over several parents (7.5); a parent of '' and a parent of
 *        '$root' are the same parent, the app root, exactly as controlRects resolves them.
 *   'a selected control is placed by a grid'
 *        a selected row carries gridPlaced = true: distribution moves controls, and design 7.4
 *        forbids moving a grid child; the wording follows the reason pinned for snapMove.
 *   'at least three controls are needed to distribute'
 *        two controls leave one gap with nothing to equalise.
 *   'unknown axis'
 *        AXIS is not 'horizontal' or 'vertical', or not text.
 *   'no control is selected', 'the selection is not a list of names',
 *   'a selected control is not on the canvas'
 *        the same caller mistakes as alignRects.
 *
 * GEOMETRY CAVEAT (plan amendment 55), stated here and deliberately not solved here: the rows of
 * the rect table are the controls' OUTER rectangles, while a child's file Position is measured
 * from the parent's DRAWABLE origin - measured on this install (R2021b, 2026-11-24), a titled
 * uipanel carries a 21 px title strip plus a 1 px border between its outer rectangle and its
 * drawable origin. Distribution moves controls along one axis inside one parent only; the caller
 * that turns the moved rects into setPosition operations (Task 11) subtracts the parent's drawable
 * offset, as alignRects' header states at length, and that write-back keeps the file consistent.
 * Nothing is written here.
 *
 * Pure geometry: no figure, no component, no file writes, no evaluation of any text. Names and
 * axes are text throughout.
 *
 * Deviations from v1 (uid.distributeRects):
 *   - the table is an array of plain objects, not a MATLAB struct array; the rows are copied, so
 *     the argument is never changed (MATLAB's value semantics did this for free).
 *   - a char row of names - one name - is a string here, and a cellstr is an array of strings; a
 *     selection that is neither is refused as 'the selection is not a list of names'.
 *   - the later duplicates of a selection are dropped, as v1's unique(names, 'stable') dropped
 *     them, so that one name cannot count twice.
 *
 * See also alignRects, controlRects, snapMove.
 */
export function distributeRects(rects, selectedNames, axis) {
    const table = Array.isArray(rects) ? rects : [];
    const out = table.map((row) => ({ ...row }));

    // --- caller mistakes -------------------------------------------------------
    if (typeof axis !== 'string' || (axis !== 'horizontal' && axis !== 'vertical')) {
        return [out, 'unknown axis'];
    }

    const [names, reason] = nameList(selectedNames);
    if (reason !== '') {
        return [out, reason];
    }

    const idxs = [];
    for (const name of names) {
        const idx = rowOf(out, name);
        if (idx < 0) {
            return [out, 'a selected control is not on the canvas'];
        }
        idxs.push(idx);
    }

    // --- the refusals of the design --------------------------------------------
    if (!oneParent(out, idxs)) {
        return [out, 'the selected controls are in different parents'];
    }
    if (idxs.some((idx) => Boolean(out[idx].gridPlaced))) {
        return [out, 'a selected control is placed by a grid'];
    }
    if (idxs.length < 3) {
        return [out, 'at least three controls are needed to distribute'];
    }

    // --- the axis as one set of near edges and sizes ----------------------------
    const field = axis === 'horizontal' ? 'x' : 'y';
    const size = axis === 'horizontal' ? 'w' : 'h';

    // The controls in the order of their near edges. The sort is stable, so a tie keeps the
    // order of the table - the outer edge of a tie belongs to the control that stands first.
    const sorted = idxs.slice().sort((a, b) => out[a][field] - out[b][field]);
    const pos = sorted.map((idx) => out[idx][field]);
    const len = sorted.map((idx) => out[idx][size]);

    // The two outer controls: the least near edge and the greatest far edge.
    let loI = 0;
    let hiI = 0;
    for (let k = 0; k < pos.length; k += 1) {
        if (pos[k] < pos[loI]) loI = k;
        if (pos[k] + len[k] > pos[hiI] + len[hiI]) hiI = k;
    }

    // The span from the least near edge to the greatest far edge is filled by the n controls and
    // the n-1 equal gaps between them.
    const gap = ((pos[hiI] + len[hiI]) - pos[loI] - len.reduce((sum, n) => sum + n, 0))
        / (pos.length - 1);

    // --- only the controls between the outer two move ---------------------------
    let cursor = pos[loI] + len[loI] + gap;
    for (let k = 0; k < sorted.length; k += 1) {
        if (k === loI || k === hiI) continue;
        out[sorted[k]] = { ...out[sorted[k]], [field]: cursor };
        cursor = cursor + len[k] + gap;
    }

    return [out, ''];
}

// ===========================================================================
// The selected names as a list, without duplicates.
//
// One name is a string, a list of names is an array of strings. Anything else is a caller mistake,
// and an empty selection is its own refusal.
function nameList(selectedNames) {
    if (selectedNames === '' || (Array.isArray(selectedNames) && selectedNames.length === 0)) {
        return [[], 'no control is selected'];
    }
    if (typeof selectedNames === 'string') {
        return [[selectedNames], ''];
    }
    if (Array.isArray(selectedNames)
            && selectedNames.every((name) => typeof name === 'string')) {
        const names = [];
        const seen = new Set();
        for (const name of selectedNames) {
            if (seen.has(name)) continue;
            seen.add(name);
            names.push(name);
        }
        return [names, ''];
    }
    return [[], 'the selection is not a list of names'];
}

// ===========================================================================
// The number of the row called NAME, -1 when there is none.
function rowOf(rects, name) {
    for (let k = 0; k < rects.length; k += 1) {
        if (rects[k].name === name) return k;
    }
    return -1;
}

// ===========================================================================
// True when the selected rows all have the same parent.
//
// A parent of '' and a parent of '$root' name the same parent - the app root - exactly as
// controlRects resolves them.
function oneParent(rects, idxs) {
    const first = parentKey(rects[idxs[0]].parent);
    return idxs.every((idx) => parentKey(rects[idx].parent) === first);
}

// ===========================================================================
// A parent name with the app root spelled one way.
function parentKey(parentName) {
    if (parentName === '' || parentName === '$root') return '$root';
    return parentName;
}

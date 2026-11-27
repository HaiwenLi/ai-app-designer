// Putting a selection on one edge or one centre line: v1's uid.alignRects, ported. Pure
// geometry on a rect table - no figure, no component, no file is written, and no text of the file
// is evaluated.

/**
 * [OUT, REASON] = alignRects(RECTS, SELECTEDNAMES, COMMAND) moves the selected rows of the rect
 * table onto one line and returns the whole table. COMMAND is one of 'left', 'hcenter', 'right',
 * 'top', 'vcenter', 'bottom'. RECTS is the whole rect table of controlRects - the fields name,
 * parent, x, y, w, h, gridPlaced, one row per control plus the '$root' row - so the parent rows
 * are available here. The rows that are not selected come back unchanged, in their order. Only x
 * (horizontal commands) or y (vertical commands) ever changes: w and h never change, and name,
 * parent and gridPlaced are carried through untouched.
 *
 * SEVERAL SELECTED CONTROLS (design 7.5). The command acts on the group's bounding box: 'left'
 * puts every selected left edge on the leftmost selected left edge, 'right' puts every right edge
 * on the greatest selected right edge, 'hcenter' centres each rect on the group's centre line, and
 * 'top', 'vcenter' and 'bottom' do the same vertically. A control that already sits on the line
 * keeps its position.
 *
 * ONE SELECTED CONTROL. It aligns against its PARENT: the parent's own row of the table, or the
 * '$root' row when the parent is the app root (a parent of '' or '$root'). 'left' puts its left
 * edge on the parent's left edge, 'hcenter' centres it inside the parent, and the other commands
 * act on the parent's other edges.
 *
 * REFUSALS. REASON is '' when the command applies. It is non-empty when the command is refused,
 * and a refused call returns the input table unchanged, so a caller that applies what it receives
 * changes nothing; the caller shows the reason in the status line (plan amendment 19). The
 * wordings:
 *   'the selected controls are in different parents'
 *        the selected controls do not all have the same parent; the design refuses the command
 *        then (7.5). A parent of '' and a parent of '$root' are the same parent, the app root,
 *        exactly as controlRects resolves them.
 *   'a selected control is placed by a grid'
 *        a selected row carries gridPlaced = true. Alignment moves controls, and design 7.4
 *        forbids moving a grid child. snapMove states the same rule for one control as 'the
 *        control is placed by a grid'; the wording here names the selection instead, because the
 *        caller has several controls and the status line must say which rule fired, not which one
 *        control broke it.
 *   'unknown command'
 *        COMMAND is not one of the six, or not text at all.
 *   'no control is selected'
 *        SELECTEDNAMES is empty.
 *   'the selection is not a list of names'
 *        SELECTEDNAMES is neither one name nor a list of names.
 *   'a selected control is not on the canvas'
 *        a selected name the table does not hold.
 *   'the parent of the selected control is not on the canvas'
 *        the one selected control's parent has no row; a broken table is refused, never thrown on
 *        (controlRects' rule).
 *
 * GEOMETRY CAVEAT (plan amendment 55), stated here and deliberately not solved here: the rows of
 * the rect table are the controls' OUTER rectangles, while a child's file Position is measured
 * from the parent's DRAWABLE origin - measured on this install (R2021b, 2026-11-24), a titled
 * uipanel carries a 21 px title strip plus a 1 px border between its outer rectangle and its
 * drawable origin, and its drawable offset is InnerPosition(1:2) - Position(1:2) = [1 1]. A
 * single-control alignment is therefore against the panel's OUTER edge, a few pixels off the
 * drawable edge of a titled panel. This function is pure geometry on the table; the caller that
 * turns a moved rect into a setPosition operation (Task 11) subtracts the parent's drawable
 * offset, and that write-back keeps the file consistent. The page hands this function a table
 * whose parent row carries the drawable area, so that a single control lands on the content area
 * of its parent (design 9.8).
 *
 * Pure geometry: no figure, no component, no file writes, no evaluation of any text. Names and
 * commands are text throughout.
 *
 * Deviations from v1 (uid.alignRects):
 *   - the table is an array of plain objects, not a MATLAB struct array; the rows are copied, so
 *     the argument is never changed (MATLAB's value semantics did this for free).
 *   - a char row of names - one name - is a string here, and a cellstr is an array of strings; a
 *     selection that is neither is refused as 'the selection is not a list of names'.
 *   - the later duplicates of a selection are dropped, as v1's unique(names, 'stable') dropped
 *     them, so that one name cannot count twice.
 *   - v1's out(idxs).(f) = vals errors on this install (MATLAB:index:expected_one_output_for_
 *     assignment), for a scalar and a vector right-hand side alike, so the selected rows are set
 *     one row at a time, as v1's own comment says.
 *
 * See also distributeRects, controlRects, snapMove.
 */
export function alignRects(rects, selectedNames, command) {
    const table = Array.isArray(rects) ? rects : [];
    const out = table.map((row) => ({ ...row }));

    // --- caller mistakes -------------------------------------------------------
    if (typeof command !== 'string' || !COMMANDS.has(command)) {
        return [out, 'unknown command'];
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

    // --- the two refusals of the design ----------------------------------------
    if (!oneParent(out, idxs)) {
        return [out, 'the selected controls are in different parents'];
    }
    if (idxs.some((idx) => Boolean(out[idx].gridPlaced))) {
        return [out, 'a selected control is placed by a grid'];
    }

    // --- one selected control: against its parent ------------------------------
    if (idxs.length === 1) {
        const idx = idxs[0];
        const pIdx = parentRowOf(out, out[idx].parent);
        if (pIdx < 0) {
            return [out, 'the parent of the selected control is not on the canvas'];
        }
        const p = out[pIdx];
        const row = out[idx];
        switch (command) {
            case 'left':
                out[idx] = { ...row, x: p.x };
                break;
            case 'hcenter':
                out[idx] = { ...row, x: p.x + (p.w - row.w) / 2 };
                break;
            case 'right':
                out[idx] = { ...row, x: p.x + p.w - row.w };
                break;
            case 'bottom':
                out[idx] = { ...row, y: p.y };
                break;
            case 'vcenter':
                out[idx] = { ...row, y: p.y + (p.h - row.h) / 2 };
                break;
            case 'top':
                out[idx] = { ...row, y: p.y + p.h - row.h };
                break;
        }
        return [out, ''];
    }

    // --- several selected controls: on the group's bounding box -----------------
    const xs = idxs.map((idx) => out[idx].x);
    const ws = idxs.map((idx) => out[idx].w);
    const ys = idxs.map((idx) => out[idx].y);
    const hs = idxs.map((idx) => out[idx].h);
    let field = 'x';
    let vals = [];
    switch (command) {
        case 'left':
            vals = xs.map(() => Math.min(...xs));
            break;
        case 'hcenter': {
            const centre = (Math.min(...xs) + Math.max(...xs.map((x, k) => x + ws[k]))) / 2;
            vals = ws.map((w) => centre - w / 2);
            break;
        }
        case 'right': {
            const right = Math.max(...xs.map((x, k) => x + ws[k]));
            vals = ws.map((w) => right - w);
            break;
        }
        case 'bottom':
            field = 'y';
            vals = ys.map(() => Math.min(...ys));
            break;
        case 'vcenter': {
            field = 'y';
            const centre = (Math.min(...ys) + Math.max(...ys.map((y, k) => y + hs[k]))) / 2;
            vals = hs.map((h) => centre - h / 2);
            break;
        }
        case 'top': {
            field = 'y';
            const top = Math.max(...ys.map((y, k) => y + hs[k]));
            vals = hs.map((h) => top - h);
            break;
        }
    }
    // One row at a time, as v1's comment says: the comma-list form of the assignment errors on
    // this install.
    for (let k = 0; k < idxs.length; k += 1) {
        out[idxs[k]] = { ...out[idxs[k]], [field]: vals[k] };
    }

    return [out, ''];
}

// ===========================================================================
// The six commands of the design.
const COMMANDS = new Set(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom']);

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
// The row of the parent, the '$root' row for a parentless control, -1 when the table does not
// hold the name.
function parentRowOf(rects, parentName) {
    if (parentName === '' || parentName === '$root') {
        return rowOf(rects, '$root');
    }
    return rowOf(rects, parentName);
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

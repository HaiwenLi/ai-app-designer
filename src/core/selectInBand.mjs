// The rubber band on the rect table (Task 14): v1's uid.selectInBand, pure geometry. No node:
// import and no DOM - the same module runs in Node, in the server and in the page.

/**
 * NAMES = selectInBand(RECTS, BAND) returns the names of the controls that BAND fully encloses, in
 * the table's order, or [] when it encloses none. BAND is [x y w h] in canvas pixels of the
 * app-root frame. Enclosure is whole-rectangle-or-nothing: a control whose rectangle sticks out of
 * the band by so much as a pixel is not selected (design 7.4: the rubber band selects the controls
 * it fully encloses).
 *
 * THE EXCLUSION RULE is the one of selectAt, stated there in full: the '$root' row and the
 * figure's stand-in (the row with the empty parent whose rectangle equals the root's) are never
 * returned, so a band drawn over the whole canvas selects neither the app root nor the figure. The
 * root uigridlayout, whose rectangle also equals the root's but whose parent is the figure's name,
 * IS returned when the band covers it.
 *
 * A row of NaN geometry (a control whose creation failed) encloses nothing and is never returned,
 * because no comparison with NaN holds.
 *
 * This is pure geometry: no figure, no component, no file, and no evaluation of any text.
 *
 * Deviations from v1 (uid.selectInBand):
 *   - the rect table is an array of plain objects, not a MATLAB struct array; a cellstr became an
 *     array of strings, and an empty array is the empty table - answered [] before BAND is
 *     checked, as v1's isempty did.
 *   - the error's code is 'BadBand' instead of v1's 'uid:BadBand'.
 *
 * Errors:
 *   BadBand  BAND is not four numbers [x y w h].
 *
 * See also selectAt, controlRects.
 */
export function selectInBand(rects, band) {
    const names = [];
    if (!Array.isArray(rects) || rects.length === 0) return names;
    if (!isQuad(band)) {
        throw Object.assign(new Error('The band must be four numbers [x y w h].'), { code: 'BadBand' });
    }

    const rootRect = rectOf(rects, '$root');
    const bx = band[0];
    const by = band[1];

    for (let index = 0; index < rects.length; index += 1) {
        if (!selectableRow(rects, index, rootRect)) continue;
        const r = rects[index];
        if (r.x >= bx && r.y >= by && r.x + r.w <= bx + band[2] && r.y + r.h <= by + band[3]) {
            names.push(r.name);
        }
    }
    return names;
}

// ===========================================================================
// False for the '$root' row and the figure's stand-in.
//
// Deliberately the same rule as in selectAt, kept per file because that task owns exactly its
// files and no shared helper may be added.
function selectableRow(rects, index, rootRect) {
    const row = rects[index];
    if (row.name === '$root') return false;
    if (row.parent !== '') return true;        // an ordinary parented row is selectable
    if (rootRect === null) return true;        // no '$root' row: nothing to be the twin of
    return !sameRect(row, rootRect);
}

// ===========================================================================
// The [x y w h] of the row called NAME, null when there is none.
function rectOf(rects, name) {
    for (const row of rects) {
        if (row.name === name) return [row.x, row.y, row.w, row.h];
    }
    return null;
}

// ===========================================================================
function sameRect(row, rect) {
    return row.x === rect[0] && row.y === rect[1] && row.w === rect[2] && row.h === rect[3];
}

// ===========================================================================
function isQuad(band) {
    return Array.isArray(band) && band.length === 4
        && band.every((value) => typeof value === 'number');
}

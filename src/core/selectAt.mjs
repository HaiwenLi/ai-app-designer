// Hit testing on the rect table (Task 14): v1's uid.selectAt, pure geometry. No node: import and
// no DOM - the same module runs in Node, in the server and in the page.

/**
 * NAME = selectAt(RECTS, POINT) returns the name of the smallest control whose rectangle contains
 * POINT, or '' when no control is under the point. POINT is [x y] in canvas pixels of the app-root
 * frame - the frame the rect table of controlRects uses, bottom-up like MATLAB's Position.
 * Containment counts the edges: a point exactly on an edge is inside. When several rectangles
 * contain the point, the smallest area wins (design 7.4); a tie is broken by the table's order and
 * the earlier row wins. A row of NaN geometry (a control whose creation failed on the canvas)
 * contains no point, because no comparison with NaN holds.
 *
 * THE EXCLUSION RULE, stated once. Two kinds of row are never selected:
 *   1. the '$root' row itself;
 *   2. a row whose parent is '' and whose [x y w h] equals the '$root' row's [x y w h] and whose
 *      name is not '$root'.
 * Rule 2 is the app figure's stand-in. rectsOf never gives the app's uifigure a row: the app root
 * carries the figure's Position, and a table a caller builds from v1's buildCanvas gives the
 * figure's row the parent '' and exactly the root's rectangle. A click on empty canvas therefore
 * starts a rubber band instead of selecting the app root, and the figure is chosen from the tree
 * instead (design 7.4).
 *
 * The empty parent in rule 2 is load-bearing. A root uigridlayout also fills the app root, so its
 * rectangle equals the root's too, but its parent is the figure's name and not '', and it stays
 * selectable. Measured on this install (R2021b, 2026-11-24): in the real OTFCalibrationApp the rows
 * whose rectangle equals the root's are exactly '$root', the figure ('UIFigure') and the root grid
 * ('GridLayout'), and only the figure carries the empty parent - the rule singles it out. The grid
 * IS the exposed hit in places: at [5 5] of the real canvas, selectAt returns 'GridLayout', because
 * the grid's children do not cover the root (they sit at x 11..1184 of 1193). A click on the grid
 * background therefore selects the grid, not a rubber band; "empty space" for a band start is a
 * decision the tool window makes, mapping layout-container hits to a band when it wants to.
 *
 * This is pure geometry: no figure, no component, no file, and no evaluation of any text.
 *
 * Deviations from v1 (uid.selectAt):
 *   - the rect table is an array of plain objects, not a MATLAB struct array; an empty array is
 *     the empty table and is answered '' before POINT is checked, as v1's isempty did.
 *   - the error's code is 'BadPoint' instead of v1's 'uid:BadPoint'.
 *
 * Errors:
 *   BadPoint  POINT is not two numbers [x y].
 *
 * See also selectInBand, controlRects.
 */
export function selectAt(rects, point) {
    let name = '';
    if (!Array.isArray(rects) || rects.length === 0) return name;
    if (!isPair(point)) {
        throw Object.assign(new Error('The point must be two numbers [x y].'), { code: 'BadPoint' });
    }

    const rootRect = rectOf(rects, '$root');
    const px = point[0];
    const py = point[1];

    let best = -1;
    let bestArea = Infinity;
    for (let index = 0; index < rects.length; index += 1) {
        if (!selectableRow(rects, index, rootRect)) continue;
        const r = rects[index];
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            const area = r.w * r.h;
            if (area < bestArea) {          // strict: of equal areas the earlier row wins
                bestArea = area;
                best = index;
            }
        }
    }
    if (best >= 0) name = rects[best].name;
    return name;
}

// ===========================================================================
// False for the '$root' row and the figure's stand-in.
//
// The rule of the header: the figure's stand-in is the row with the empty parent whose rectangle
// equals the root's. The empty parent is what tells it from the root grid, whose rectangle also
// equals the root's but whose parent is the figure's name.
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
function isPair(point) {
    return Array.isArray(point) && point.length === 2
        && typeof point[0] === 'number' && typeof point[1] === 'number';
}

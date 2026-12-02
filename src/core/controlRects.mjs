// The rect table of the ports: the rows placed in the app root's frame once, so that the ports
// that move rows and the page read one table. Nothing of a file's text is evaluated here.
import { rowOf } from './rectTable.mjs';

/**
 * RECTS = controlRects(RELATIVERECTS) turns parent-relative rectangles into app-root rectangles.
 *
 * It takes an array of rows that each place a control in the frame of the control's own
 * parent, and returns the same rows with every rectangle placed in the frame of the app root:
 * the origin of every parent on the chain up to the app root is added to the child's origin.
 *
 * A row holds name (string), parent (string), x, y, w and h (numbers) and gridPlaced
 * (boolean). The array holds one row per control PLUS one row for the app root itself, whose
 * name is '$root' and whose parent is ''. The root row is the origin of the whole table and is
 * returned unchanged. A row whose parent is '' or '$root' is a direct child of the app root,
 * and the root row's origin is added to it exactly like any other parent's origin.
 *
 * The sizes and the flag are carried through unchanged, and so are name and parent: the array
 * keeps its fields, its shape and its order. The rows may come in any order, because a parent
 * is found by its name. A parent name the table does not hold adds no offset, so that a broken
 * table cannot throw, and a cycle in the parent chain cannot loop forever either.
 *
 * This is pure computation. No figure is created and no component is touched: rectsOf computes
 * the rectangles from the file, and Task 13's page stores the result.
 *
 * The conversion between the two coordinate systems, stated once. A canvas rect is absolute in
 * app-root pixels; the file stores Position relative to the control's parent. The rows of this
 * table are the controls' OUTER rectangles. A child's file Position is measured from its
 * parent's DRAWABLE origin, which sits at the parent's outer origin plus the parent's
 * InnerPosition(1:2) - Position(1:2) (measured on this install, R2021b, 2026-11-24: [1 1] for
 * a titled uipanel, [0 0] for a borderless panel, a tab and a tab group; a uigridlayout has no
 * readable Position but a [0 0] drawable offset). So the write-back is
 *
 *   filePosition(1:2) = canvas(1:2) - parentCanvas(1:2) - drawableOffset
 *   filePosition(3:4) = canvas(3:4)
 *
 * where the parent's canvas rect is the parent's row of this table, the '$root' row is the
 * origin, and drawableOffset is the parent's drawable origin inside its own frame.
 *
 * Deviations from v1 (uid.controlRects):
 *   - the table is an array of plain objects, not a MATLAB struct array; the rows are copied,
 *     so the argument is never changed (MATLAB's value semantics did this for free). An empty
 *     array is the empty table and is returned as it is, because a JS array cannot carry the
 *     fields an empty MATLAB struct array carries.
 *   - this is the one mechanical difference: when a parent's row carries drawX and drawY -
 *     its drawable origin in its own frame - they are added to the child's origin as well, so
 *     that a child of a bordered or titled container lands inside that container's drawable
 *     area. The same fields of every row come back absolute: a container's drawable area is
 *     its absolute origin plus its own drawable offset (rectsOf gives those fields).
 *   - the error's code is 'BadRectTable' instead of v1's 'uid:BadRectTable'.
 *
 * Errors:
 *   BadRectTable  the argument is not an array of rows, a row has no name, parent, x, y, w, h
 *                 or gridPlaced field, or the x, y, w or h of a row is not one number.
 *
 * See also rectsOf.
 */
export function controlRects(relativeRects) {
    if (!Array.isArray(relativeRects)) {
        throw badRectTable('The rect table is not an array of rows.');
    }
    if (relativeRects.length === 0) return [];

    // Every row is the schema's: a row that is not an object, or lacks one of the seven
    // fields, refuses with the row's number - a row past the first fails here too, not
    // somewhere later.
    for (let i = 0; i < relativeRects.length; i += 1) {
        const row = relativeRects[i];
        for (const field of ['name', 'parent', 'x', 'y', 'w', 'h', 'gridPlaced']) {
            if (row === null || typeof row !== 'object' || !Object.hasOwn(row, field)) {
                throw badRectTable(`Row ${i + 1} of the rect table has no ${field} field.`);
            }
        }
    }

    const rects = relativeRects.map((relative) => ({ ...relative }));
    for (let i = 0; i < rects.length; i += 1) checkRow(rects, i);

    const rootIdx = rowOf(rects, '$root');
    const done = new Array(rects.length).fill(false);
    for (let i = 0; i < rects.length; i += 1) resolveRow(i, rects, done, rootIdx);

    // A container's drawable area is as absolute as its rectangle: its own origin plus the
    // drawable offset rectsOf measured inside it.
    for (const rect of rects) {
        if (typeof rect.drawX === 'number') rect.drawX += rect.x;
        if (typeof rect.drawY === 'number') rect.drawY += rect.y;
    }

    return rects;
}

// ===========================================================================
// Add the origins of the parents of row I, bottom up.
//
// The row is marked done before its parents are walked, so that a cycle in the parent chain
// stops instead of looping: a row in a cycle keeps the origin it came with.
function resolveRow(i, rects, done, rootIdx) {
    if (done[i]) return;
    done[i] = true;

    const parentName = rects[i].parent;
    const j = parentName === '' || parentName === '$root' ? rootIdx : rowOf(rects, parentName);
    if (j < 0 || j === i) return;

    resolveRow(j, rects, done, rootIdx);
    rects[i].x += rects[j].x;
    rects[i].y += rects[j].y;
    if (typeof rects[j].drawX === 'number') rects[i].x += rects[j].drawX;
    if (typeof rects[j].drawY === 'number') rects[i].y += rects[j].drawY;
}

// ===========================================================================
// A row must hold numbers where numbers are promised.
function checkRow(rects, i) {
    for (const field of ['x', 'y', 'w', 'h']) {
        const value = rects[i][field];
        if (typeof value !== 'number') {
            throw badRectTable(`The ${field} of row ${i + 1} (${rects[i].name}) is not one number.`);
        }
    }
}

// ===========================================================================
function badRectTable(text) {
    return Object.assign(new Error(text), { code: 'BadRectTable' });
}

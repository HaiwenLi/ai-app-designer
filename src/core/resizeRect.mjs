// One handle drag on one row of the rect table, and the clamp the page puts before it: no
// node: import, no DOM - the same module runs in Node, in the server and in the page.
import { METRICS } from './metrics.mjs';

// The eight handles, in the order the overlay draws them: the corners, then the edge midpoints.
const HANDLES = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];

/**
 * [OUT, REASON] = resizeRect(RECT, HANDLE, DELTA) drags the resize handle HANDLE of RECT - ONE
 * row of the rect table, with its name, parent, x, y, w, h and gridPlaced - by the pointer delta
 * DELTA ([dx dy], canvas pixels, dy positive UP). It returns the resized rectangle and a reason
 * that is '' when the resize is allowed. Every handle keeps the opposite corner or edge exactly
 * where it was, which is the plan's own rule.
 *
 * THE COORDINATE FRAME, stated because the handle names invite the wrong reading. The rect table
 * is in MATLAB's convention, [x y w h] with y from the BOTTOM of the app root and dy positive
 * upward (the pointer layer reports canvas pixels from the bottom-left corner, design section
 * 10). So 'n' is the TOP edge (y + h) and 's' is the BOTTOM edge (y): dragging 'n' upward grows
 * the height and never moves the rectangle, and the origin (x, y) moves only from the west
 * handles (w, nw, sw move x) and the south handles (s, se, sw move y) - the exact opposite
 * pairing of a top-down frame, in which dragging the top handle would move the bottom edge. A
 * top-down reading is wrong here.
 *
 *   'e'   right edge:  w += dx                          (left edge fixed)
 *   'w'   left edge:   x += dx, w -= dx                 (right edge fixed)
 *   'n'   top edge:    h += dy                          (bottom edge fixed)
 *   's'   bottom edge: y += dy, h -= dy                 (top edge fixed)
 *   'nw'  x += dx, w -= dx, h += dy                     (bottom-right fixed)
 *   'ne'  w += dx, h += dy                              (bottom-left fixed)
 *   'se'  w += dx, y += dy, h -= dy                     (top-left fixed)
 *   'sw'  x += dx, w -= dx, y += dy, h -= dy            (top-right fixed)
 *
 * REFUSALS. REASON is non-empty and OUT is the input rect unchanged when: the delta is not two
 * numbers; HANDLE is not one of the eight; RECT carries gridPlaced = true (the reason is exactly
 * 'the control is placed by a grid', the plan's pinned wording - a grid child is never resized,
 * design 7.4); or the RESULT would be smaller than 10 by 10 pixels (w < 10 or h < 10; exactly 10
 * is allowed).
 *
 * A ZERO DELTA returns the input rect with an EMPTY reason. That choice is deliberate: a drag
 * that ends where it started changes nothing and must not mark the file as changed (design 7.4,
 * acceptance A9), and the reason channel means refusal only, so the caller reads 'nothing
 * happened' from the zero delta instead of from a message. The grid refusal is checked BEFORE the
 * zero-delta return, so a grid child is refused even by a zero-delta drag: it is never resized at
 * all.
 *
 * No snapping happens here. The pinned signature has no rect table and no tolerance, so snapping
 * during a resize (design 7.4 mentions it) cannot be expressed through it; this function is pure
 * geometry on one rectangle, and resize-time snapping, if it is wanted, is the caller's to add.
 *
 * Pure geometry: no figure, no component, no file, no evaluation.
 *
 * Deviations from v1 (uid.resizeRect): none in the numbers - the 10 of the minimum stays the
 * number v1 wrote, as a port does; METRICS.minSize is the page's own clampResizeDelta's. v1's
 * value semantics copied the row before the geometry changed it; here the resized row is a copy,
 * and RECT is never changed.
 *
 * See also clampResizeDelta, clampDelta, controlRects.
 */
export function resizeRect(rect, handle, delta) {
    // --- caller mistakes ------------------------------------------------------
    if (!Array.isArray(delta) || delta.length !== 2
            || typeof delta[0] !== 'number' || typeof delta[1] !== 'number') {
        return [rect, 'the delta is not two numbers'];
    }
    if (typeof handle !== 'string' || !HANDLES.includes(handle)) {
        return [rect, typeof handle === 'string'
            ? `the handle ${handle} is not one of the eight resize handles`
            : 'the handle is not one of the eight resize handles'];
    }

    // --- the refusals that need no geometry -------------------------------------
    if (rect.gridPlaced) return [rect, 'the control is placed by a grid'];
    const dX = delta[0];
    const dY = delta[1];
    if (dX === 0 && dY === 0) return [rect, ''];    // nothing changes, and that is allowed

    // --- the geometry -------------------------------------------------------------
    const out = { ...rect };
    if (handle.includes('w')) {                     // west handles move the left edge
        out.x = rect.x + dX;
        out.w = rect.w - dX;
    } else {                                        // east handles move the right edge
        out.w = rect.w + dX;
    }
    if (handle.includes('n')) {                     // the north handle moves the top edge
        out.h = rect.h + dY;
    } else if (handle.includes('s')) {              // the south handle moves the bottom edge
        out.y = rect.y + dY;
        out.h = rect.h - dY;
    }

    if (out.w < 10 || out.h < 10) {
        return [rect, 'the resize would make the control smaller than 10 by 10 pixels'];
    }
    return [out, ''];
}

/**
 * [DX, DY] = clampResizeDelta(ROWS, NAME, HANDLE, DELTA) shortens a resize of the control NAME by
 * its handle HANDLE to the longest delta that is legal. ROWS is the table clampDelta reads: the
 * controls' outer rectangles, absolute in app-root pixels, a container's drawX, drawY, drawW and
 * drawH as controlRects places them, the app root for a child of the figure. DELTA is [dx dy] in
 * file pixels, y up, the way the pointer's delta is counted in the file; the answer is the same
 * pair, each way shortened on its own to the longest that keeps the edge HANDLE moves inside the
 * drawable area of the control's parent and the control at least METRICS.minSize by
 * METRICS.minSize:
 *
 *   - a west handle's dx lies between the area's left edge less the control's x and the width
 *     less METRICS.minSize;
 *   - an east handle's, between METRICS.minSize less the width and the area's right edge less
 *     the control's right edge;
 *   - a north handle's dy, between METRICS.minSize less the height and the area's top less the
 *     control's top;
 *   - a south handle's, between the area's bottom less the control's y and the height less
 *     METRICS.minSize.
 *
 * An axis the handle does not move is answered as it came. An axis whose two bounds cross - the
 * control lies wholly outside the area - answers 0, so it is not pushed further out. The
 * drawable area of a row is its drawX fields, or its own rectangle when it has none; a parent
 * the table does not hold adds no bound of the area, and the minimum keeps its bound alone.
 *
 * This is the page's own function, not a port: the gesture calls it with the pointer's delta
 * before resizeRect, so that resizeRect's refusals never fire on a live drag. A table that is
 * not an array, a name the table does not hold, a handle that is not one of the eight, and a
 * delta that is not two finite numbers answer [0, 0].
 *
 * Pure computation: no figure is created and no component is touched. Nothing from the file is
 * evaluated.
 *
 * See also resizeRect, clampDelta, METRICS.
 */
export function clampResizeDelta(rows, name, handle, delta) {
    // A delta that is not two finite numbers answers [0, 0] here, before any bound is looked at -
    // as a bad table, name or handle does. A substituted zero must not be clamped: where 0 lies
    // outside a moving axis's bounds (an edge already outside the parent's drawable area), the
    // clamp would answer the bound instead of the promised [0, 0].
    if (!Array.isArray(delta) || delta.length < 2
            || !Number.isFinite(delta[0]) || !Number.isFinite(delta[1])) {
        return [0, 0];
    }
    const d = [delta[0], delta[1]];
    if (!Array.isArray(rows)) return [0, 0];
    if (typeof handle !== 'string' || !HANDLES.includes(handle)) return [0, 0];

    let row = null;
    for (const entry of rows) {
        if (entry !== null && typeof entry === 'object' && entry.name === name) {
            row = entry;
            break;
        }
    }
    if (row === null) return [0, 0];

    const min = METRICS.minSize;
    const area = drawableOf(parentOf(rows, row));
    if (handle.includes('w') || handle.includes('e')) {
        const low = handle.includes('w')
            ? (area === null ? -Infinity : area.x - row.x)
            : min - row.w;
        const high = handle.includes('w')
            ? row.w - min
            : (area === null ? Infinity : area.x + area.w - (row.x + row.w));
        d[0] = low > high ? 0 : Math.max(low, Math.min(d[0], high));
    }
    if (handle.includes('n') || handle.includes('s')) {
        const low = handle.includes('n')
            ? min - row.h
            : (area === null ? -Infinity : area.y - row.y);
        const high = handle.includes('n')
            ? (area === null ? Infinity : area.y + area.h - (row.y + row.h))
            : row.h - min;
        d[1] = low > high ? 0 : Math.max(low, Math.min(d[1], high));
    }
    return d;
}

// ===========================================================================
// The row of the parent of ROW: the '$root' row for a child of the figure, the row the parent's
// name names - or null when the table holds neither.
function parentOf(rows, row) {
    const parentIsRoot = row.parent === '' || row.parent === '$root';
    for (const entry of rows) {
        if (entry === null || typeof entry !== 'object') continue;
        if (parentIsRoot && entry.name === '$root') return entry;
        if (!parentIsRoot && entry.name === row.parent) return entry;
    }
    return null;
}

// ===========================================================================
// The drawable area of ROW in absolute pixels: its drawX fields when it has them, its own
// rectangle otherwise; null when the numbers are not all numbers. The same rule rectsOf's
// drawableOf keeps, local to this file because rectsOf keeps its helpers to itself.
function drawableOf(row) {
    if (row === null) return null;
    const hasDraw = ['drawX', 'drawY', 'drawW', 'drawH']
        .every((field) => typeof row[field] === 'number');
    if (hasDraw) return { x: row.drawX, y: row.drawY, w: row.drawW, h: row.drawH };
    const hasRect = ['x', 'y', 'w', 'h'].every((field) => typeof row[field] === 'number');
    return hasRect ? { x: row.x, y: row.y, w: row.w, h: row.h } : null;
}

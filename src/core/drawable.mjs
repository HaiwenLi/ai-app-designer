// The drawable area of a row, read in one place: no node: import, no DOM.
// A titled panel's origin sits 21 px in from its outer origin (1 px border +
// 20 px title band, design 9.4). Every caller that re-derives that from drawX
// or from the outer rectangle will drift (the 21 px class of bug).

/**
 * AREA = drawableAreaOf(ROW) is the drawable area of a rect-table row in
 * absolute pixels: its drawX, drawY, drawW and drawH when they are all
 * numbers, its own rectangle otherwise, or null when neither set is all
 * numbers. A missing row is null.
 *
 * See also drawableOriginOf, rectsOf, controlRects.
 */
export function drawableAreaOf(row) {
    if (row === null || row === undefined || typeof row !== 'object') return null;
    const hasDraw = ['drawX', 'drawY', 'drawW', 'drawH']
        .every((field) => typeof row[field] === 'number');
    if (hasDraw) return { x: row.drawX, y: row.drawY, w: row.drawW, h: row.drawH };
    const hasRect = ['x', 'y', 'w', 'h'].every((field) => typeof row[field] === 'number');
    return hasRect ? { x: row.x, y: row.y, w: row.w, h: row.h } : null;
}

/**
 * [X, Y] = drawableOriginOf(ROW) is the origin of drawableAreaOf(ROW), or
 * [0, 0] when there is no area. The file stores a child's Position from
 * this origin.
 *
 * See also drawableAreaOf.
 */
export function drawableOriginOf(row) {
    const area = drawableAreaOf(row);
    return area === null ? [0, 0] : [area.x, area.y];
}

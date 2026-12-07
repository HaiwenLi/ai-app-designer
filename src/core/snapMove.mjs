// The snap of a drag (Task 17): the port of v1's uid.snapMove, and dragDelta, the one place
// where the delta of a drag is decided for the page. Pure computation on a rect table: no
// figure, no component, no file, no DOM, and nothing from any app file is evaluated.
import { METRICS } from './metrics.mjs';
import { clampDelta } from './rectsOf.mjs';
import { parentKey, rowOf } from './rectTable.mjs';

/**
 * [DX, DY, GUIDES, REASON] = snapMove(RECTS, MOVING, DELTA, TOLERANCE) computes the move of the
 * control MOVING by the pointer delta DELTA ([dx dy], canvas pixels, dy positive UP as
 * everywhere in the app-root frame). It returns the SNAPPED DELTA - never an absolute rectangle
 * - together with the guide lines the caller may draw and a reason.
 *
 * REASON is '' when the move is allowed. It is non-empty when the move is refused, and a
 * refused move returns the zero delta and no guides, so a caller that applies what it receives
 * changes nothing:
 *   'the control is placed by a grid'
 *       MOVING carries gridPlaced = true; the wording is pinned by the plan, and a grid child
 *       is never dragged (design 7.4).
 *   'the move would take the control outside its parent'
 *       the moved rectangle would not lie inside its parent's row.
 *   'the delta is not two numbers', 'the moving control is not named' and 'the moving control
 *   is not on the canvas' - caller mistakes.
 *
 * SNAPPING (design 7.4). The moving control's left, centre and right snap to the left, centre
 * and right of the OTHER CONTROLS IN THE SAME PARENT, and its bottom, centre and top to their
 * bottom, centre and top; in addition, both of its centres snap to the PARENT'S CENTRE. A gap
 * of at most TOLERANCE (the plan's value is 4; it is inclusive and comes in as an argument so
 * the tests can vary it) snaps exactly onto the target. When several candidates are within the
 * tolerance, the smallest correction wins; a tie is broken by the fixed iteration order
 * (features left, centre, right; rows in table order; the parent's centre last). A correction
 * of exactly zero - already aligned - is not a snap and draws no guide. The '$root' row and the
 * figure's stand-in (the exclusion rule of selectAt) are never snap targets; the parent itself
 * contributes only its centre.
 *
 * THE PARENT CLAMP, and which rectangle it uses. A move is refused when the moved rectangle
 * would leave the parent's ROW of the table - the parent's OUTER rectangle - because the outer
 * rectangle is the only thing the rect table holds (controlRects). A child's canvas rect counts
 * from the parent's DRAWABLE origin, which sits inside the border and below the title strip of
 * a titled uipanel, while this clamp uses the outer rectangle. The outer rectangle is never
 * smaller than the drawable area, so this pure second guard refuses every gross escape and
 * leaves an overlap of a few border pixels to the window, which pre-clamps against the live
 * drawable area (clampDelta) before it calls here. A control whose parent is '' or '$root' is
 * clamped against the '$root' row. A parent name the table does not hold disables the clamp and
 * the parent-centre target instead of throwing, in keeping with controlRects' treatment of a
 * broken table.
 *
 * SPECIAL DELTAS. A delta of exactly [0 0] is allowed: it returns [0 0], no guides and no
 * reason, because a drag that ends where it started changes nothing and must not mark the file
 * as changed (design 7.4); the caller reads 'nothing happened' from the zero delta. The grid
 * refusal comes FIRST, so a grid child is refused even by a zero delta: it is never dragged at
 * all.
 *
 * SEVERAL CONTROLS. When a whole selection is dragged, the caller snaps once with the LEAD
 * control - the selected control with the smallest rectangle - and applies the one returned
 * delta to every selected control. This function moves one control at a time on purpose; the
 * page's caller is dragDelta below.
 *
 * DEVIATION FROM V1, where its comment says less: snapOneAxis matches each of the lead's three
 * features on an axis - its two edges and its centre - against ONE FLAT LIST of coordinates,
 * every sibling's two edges and its centre (targetCoords), then the parent's centre, so a
 * centre snaps to an edge as readily as to a centre. Task 21's `a drag of the group snaps by
 * its smallest control` rests on it: `Big`'s centre, 250, snaps to `Small`'s top edge, 252.
 *
 * Pure geometry: no figure, no component, no file, no evaluation.
 *
 * See also selectAt, controlRects, resizeRect, dragDelta.
 */
export function snapMove(rects, moving, delta, tolerance) {
    const noGuides = [];
    // The delta is two FINITE numbers (M4b #13): NaN and Infinity pass typeof, and a
    // nonfinite coordinate would poison the snapping and the clamp below.
    if (!Array.isArray(delta) || delta.length !== 2
            || !Number.isFinite(delta[0]) || !Number.isFinite(delta[1])) {
        return [0, 0, noGuides, 'the delta is not two numbers'];
    }
    if (typeof moving !== 'string') {
        return [0, 0, noGuides, 'the moving control is not named'];
    }
    const mIdx = rowOf(rects, moving);
    if (mIdx === -1) {
        return [0, 0, noGuides, 'the moving control is not on the canvas'];
    }
    const m = rects[mIdx];
    if (m.gridPlaced) {
        return [0, 0, noGuides, 'the control is placed by a grid'];
    }
    const rawDx = delta[0];
    const rawDy = delta[1];
    if (rawDx === 0 && rawDy === 0) {
        return [0, 0, noGuides, ''];    // a zero drag is allowed and draws nothing
    }

    const pIdx = parentRowOf(rects, m.parent);

    // --- snapping, one axis at a time ---------------------------------------
    const xs = targetCoords(rects, mIdx, 'x', pIdx);
    const ys = targetCoords(rects, mIdx, 'y', pIdx);

    const [dx, guideX] = snapOneAxis(rawDx, [m.x, m.x + m.w / 2, m.x + m.w], xs, tolerance);
    const [dy, guideY] = snapOneAxis(rawDy, [m.y, m.y + m.h / 2, m.y + m.h], ys, tolerance);

    // --- the parent clamp, on the snapped delta ------------------------------
    if (pIdx !== -1) {
        const p = rects[pIdx];
        const nx = m.x + dx;
        const ny = m.y + dy;
        if (nx < p.x || ny < p.y || nx + m.w > p.x + p.w || ny + m.h > p.y + p.h) {
            return [0, 0, noGuides, 'the move would take the control outside its parent'];
        }
    }

    // --- the guides of the snaps that happened -------------------------------
    const guides = [];
    if (guideX !== null) guides.push({ dir: 'v', pos: guideX });
    if (guideY !== null) guides.push({ dir: 'h', pos: guideY });
    return [dx, dy, guides, ''];
}

/**
 * DRAG = dragDelta(ROWS, NAMES, RAW, OPTIONS) is the one place where the delta of a drag is
 * decided, pure, so that its rule is tested in Node. It answers one Drag:
 *
 *   { delta: [number, number], guides: { dir: 'v' | 'h', pos: number }[],
 *     by: 'snap' | 'grid' | '', correction: [number, number] }
 *
 *   rows      the table controlRects answered, absolute, the parents' drawable areas in it
 *   names     the controls that move; the smallest of them is the lead, and the first of equals
 *   raw       the delta of the pointer, in file pixels
 *   options   { snap = true, grid = false, tolerance = METRICS.snapTolerance,
 *               step = METRICS.gridStep }
 *
 * The rules run in this order, and each one sees what the one before it left:
 *
 *   1. the grid brings the lead's left and bottom edges to the nearest multiple of STEP -
 *      always, whatever their distance, as a snap-to-grid does;
 *   2. snapMove snaps the lead within TOLERANCE, and its guides are the drag's;
 *   3. clampDelta keeps every named control inside the drawable area of its parent.
 *
 * A raw delta of [0 0] is answered [0 0] at once, whatever the switches say - a drag that ends
 * where it started changes nothing. snapMove's own refusal is not the page's: its clamp is the
 * parent's OUTER rectangle, coarser than clampDelta, so a refused snap ('the move would take
 * the control outside its parent') puts the delta it was given in place of the snapped one, and
 * clampDelta then shortens it; any other reason - a caller mistake, such as a lead the table
 * does not hold - answers the zero Drag. `by` names the last rule that moved the lead, and
 * `correction` is what that rule added to RAW - what the status bar says; when the grid moved
 * the lead and the snap then snaps too, `by` is 'snap' and `correction` is the whole distance
 * from RAW, on each axis. When the clamp shortens a snapped delta afterwards, `by` and
 * `correction` stay as the rule left them.
 *
 * The delta answered is of whole numbers - the clamped delta rounded, as a drag's delta is
 * rounded on the page - so the gesture uses `delta` as it comes. With no lead (NAMES empty, or
 * none of the names on the table) nothing moves and the zero Drag is answered.
 *
 * Pure computation: no figure, no component, no file, no DOM.
 *
 * See also snapMove, clampDelta, METRICS.
 */
export function dragDelta(rows, names, raw, options = {}) {
    const zero = { delta: [0, 0], guides: [], by: '', correction: [0, 0] };
    if (!Array.isArray(raw) || raw.length !== 2
            || !Number.isFinite(raw[0]) || !Number.isFinite(raw[1])) return zero;
    const rawDx = raw[0];
    const rawDy = raw[1];
    if (rawDx === 0 && rawDy === 0) return zero;   // a drag that ends where it started changes nothing

    const lead = leadOf(rows, names);
    if (lead === null) return zero;

    const snap = options.snap ?? true;
    const grid = options.grid ?? false;
    const tolerance = options.tolerance ?? METRICS.snapTolerance;
    const step = options.step ?? METRICS.gridStep;
    // A bad grid step is a bad option (M4b #13): a nonfinite or non-positive step would
    // make the rounding below invalid arithmetic, so the zero result answers.
    if (!(typeof step === 'number' && Number.isFinite(step) && step > 0)) return zero;

    let dx = rawDx;
    let dy = rawDy;
    let by = '';

    // --- 1. the grid comes first --------------------------------------------
    if (grid) {
        const gx = Math.round((lead.x + dx) / step) * step - lead.x;
        const gy = Math.round((lead.y + dy) / step) * step - lead.y;
        if (gx !== dx || gy !== dy) by = 'grid';
        dx = gx;
        dy = gy;
    }

    // --- 2. the snap second ---------------------------------------------------
    let guides = [];
    if (snap) {
        const [sdx, sdy, snapGuides, reason] = snapMove(rows, lead.name, [dx, dy], tolerance);
        if (reason === 'the move would take the control outside its parent') {
            // the refusal is not the page's: the delta it was given stays, and the clamp below
            // shortens it; nothing moved the lead, so `by` stays what the grid left
            guides = [];
        } else if (reason !== '') {
            return zero;
        } else {
            if (sdx !== dx || sdy !== dy) by = 'snap';
            dx = sdx;
            dy = sdy;
            guides = snapGuides;
        }
    }

    const correction = [dx - rawDx, dy - rawDy];

    // --- 3. the clamp keeps every named control inside its parent's drawable area ------------
    const clamped = clampDelta(rows, Array.isArray(names) ? names : [], [dx, dy]);
    return {
        delta: [Math.round(clamped[0]), Math.round(clamped[1])],
        guides,
        by,
        correction,
    };
}

// ===========================================================================
// The lead of a dragging group: the row of the smallest area among NAMES, and the first of
// equals in NAMES' order; null when none of the names is a row of the table.
function leadOf(rows, names) {
    if (!Array.isArray(rows) || !Array.isArray(names)) return null;
    let lead = null;
    for (const name of names) {
        const row = rows.find((entry) => entry !== null && typeof entry === 'object'
            && entry.name === name);
        if (row === undefined) continue;
        if (lead === null || row.w * row.h < lead.w * lead.h) lead = row;
    }
    return lead;
}

// ===========================================================================
// The best snap of one axis, or the raw delta when none.
//
// BASE holds the moving control's three features on this axis before the delta; TARGETS the
// candidate coordinates - one flat list, every sibling's two edges and its centre, then the
// parent's centre, so a centre snaps to an edge as readily as to a centre. The candidate with
// the smallest non-zero correction within the tolerance wins, and the first one found wins a
// tie (features left, centre, right; targets in the order TARGETS was built).
function snapOneAxis(rawD, base, targets, tolerance) {
    let d = rawD;
    let guidePos = null;
    let best = Infinity;
    for (const feature of base) {
        const v = feature + rawD;
        for (const target of targets) {
            const corr = target - v;
            if (corr !== 0 && Math.abs(corr) <= tolerance && Math.abs(corr) < best) {
                best = Math.abs(corr);
                d = rawD + corr;
                guidePos = target;
            }
        }
    }
    return [d, guidePos];
}

// ===========================================================================
// The snap coordinates of one axis for one moving control.
//
// The siblings: the other rows of the same parent, never the '$root' row and never the figure's
// stand-in (the exclusion rule of selectAt, kept per file because Task 5's files own no shared
// helper). Each sibling contributes its two edges and its centre on the axis, into ONE FLAT
// LIST; the parent contributes only its centre (design 7.4).
function targetCoords(rects, mIdx, axis, pIdx) {
    const coords = [];
    const rootRect = rectOf(rects, '$root');
    for (let i = 0; i < rects.length; i++) {
        if (i === mIdx) continue;
        // a parent of '' and a parent of '$root' name the same app root (the rect table's
        // own rule), so the spelling must never split the sibling set
        if (parentKey(rects[i].parent) !== parentKey(rects[mIdx].parent)) continue;
        if (!selectableRow(rects, i, rootRect)) continue;
        const r = rects[i];
        if (axis === 'x') coords.push(r.x, r.x + r.w / 2, r.x + r.w);
        else coords.push(r.y, r.y + r.h / 2, r.y + r.h);
    }
    if (pIdx !== -1) {
        const p = rects[pIdx];
        coords.push(axis === 'x' ? p.x + p.w / 2 : p.y + p.h / 2);
    }
    return coords;
}

// ===========================================================================
// The row of the parent, the '$root' row for a parentless control, -1 when the table does not
// hold the name.
function parentRowOf(rects, parentName) {
    if (parentName === '' || parentName === '$root') return rowOf(rects, '$root');
    return rowOf(rects, parentName);
}

// ===========================================================================
// False for the '$root' row and the figure's stand-in.
//
// Deliberately the same rule as in selectAt, kept per file because this task owns exactly its
// files and no shared helper may be added.
function selectableRow(rects, i, rootRect) {
    if (rects[i].name === '$root') return false;
    if (rects[i].parent !== '') return true;    // an ordinary parented row is selectable
    if (rootRect === null) return true;         // no '$root' row: nothing to be the twin of
    const r = rects[i];
    return !(r.x === rootRect[0] && r.y === rootRect[1]
        && r.w === rootRect[2] && r.h === rootRect[3]);
}

// ===========================================================================
// The [x y w h] of the row called NAME, null when there is none.
function rectOf(rects, name) {
    const idx = rowOf(rects, name);
    if (idx === -1) return null;
    const r = rects[idx];
    return [r.x, r.y, r.w, r.h];
}

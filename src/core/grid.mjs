// The grid solver (Task 34): the rows and columns of a uigridlayout, computed from the sizes
// the file holds. No node: import and no DOM - the same module runs in Node, in the server and
// in the page, and nothing here evaluates any text: the caller reads the file.

/**
 * ANSWER = solveGrid(GRID, MEASURE) computes the geometry of one uigridlayout's cells.
 *
 * GRID is:
 *   rows            the RowHeight sizes as the file holds them, one per row: a number, 'fit',
 *                   '1x', or anything else (a size the file does not hold as one of the three).
 *   columns         the ColumnWidth sizes, the same three forms.
 *   width, height   the grid's outer box in file pixels - its Position's, or the drawable area
 *                   it fills its parent with.
 *   padding         the grid's Padding in file pixels, once at each edge - or the four
 *                   edges [left, bottom, right, top] through paddingEdges (M4b #15).
 *   rowSpacing      the gap between every pair of neighbouring rows.
 *   columnSpacing   the gap between every pair of neighbouring columns.
 *   children        [{ name, row, column }], where row and column are the file's Layout.Row
 *                   and Layout.Column: a number, or a [first, last] pair, which is the span
 *                   (there is no RowSpan property). A child that spans a 'fit' row or column
 *                   measures into it; the others are not read.
 *
 * MEASURE(childName) answers the child face's natural size [w, h] in file pixels, measured in
 * the browser, or null when the child has no measurable face. It is called only for the
 * children that span a 'fit' row or column.
 *
 * The answer is { rows: [{ top, height }], columns: [{ left, width }], approximate } in file
 * pixels, y up like every rectangle of the tool: the first row is the top row and the first
 * column is the leftmost. The tops and lefts are relative to the grid's drawable area - the
 * box the padding leaves - so a cell is the caller's arithmetic away, not this function's.
 *
 *   - A numeric size is exact.
 *   - 'fit' starts from the greatest natural size among the children that live in that
 *     row or column alone; a child spanning several tracks on the axis then repairs the
 *     one fit deficit left - what its tracks occupy, exact and fit sizes plus one
 *     spacing per internal gap, short of its natural extent - in child order, sharing
 *     a positive deficit equally and unrounded over the fit tracks of the span. A span
 *     holding a '1x' track supplies the flexible extent and grows no fit track. A row
 *     or column of 'fit' with no child at all is 0.
 *   - '1x' shares what is left - the content box less the padding at each edge, less the
 *     exact and fit sizes, less one spacing per pair of neighbours - equally, and the
 *     remainder no whole share absorbs goes to the last '1x' row or column. What is left
 *     when there is no '1x' stays unused at the far end, as MATLAB leaves it.
 *
 * A size that is none of the three makes the answer { failed: true, reason } - reason is a
 * short English sentence, the way the pure core speaks - and no child of the grid is placed:
 * the caller draws none. A grid that uses 'fit' or '1x' answers approximate: true, so that
 * the page says the one diagnostic of design 9.5 (MATLAB's own arithmetic may differ by a
 * few pixels).
 *
 * This is pure computation: no figure, no component, no DOM, no evaluation of any text. A
 * GRID that is not an object of the shape above, or a MEASURE that is not a function, fails
 * the grid rather than throwing - a broken file is a diagnostic, not an error.
 *
 * Deviations from MATLAB: a missing Padding, RowSpacing or ColumnSpacing is the caller's
 * business (it passes METRICS.gridPadding and METRICS.gridSpacing, the defaults); a size
 * that is none of the three fails the whole grid here, where MATLAB would error or coerce;
 * the caller hands every child it wants sized, including a cell computed outside this
 * function; this function still does not choose cells.
 *
 * Errors: none.
 *
 * See also rectsOf (sizeList reads the sizes), METRICS.
 */
export function solveGrid(grid, measure) {
    const rows = listOf(grid?.rows);
    const columns = listOf(grid?.columns);
    if (rows === null || columns === null) {
        return { failed: true, reason: 'the grid has no list of rows or of columns' };
    }
    const width = finiteOf(grid?.width);
    const height = finiteOf(grid?.height);
    if (width === null || height === null) {
        return { failed: true, reason: 'the grid has no size to fill' };
    }
    const bad = firstBadSize(rows, 'row') ?? firstBadSize(columns, 'column');
    if (bad !== null) return { failed: true, reason: bad };

    // The padding: the four edges [left, bottom, right, top] when the caller carries them
    // (M4b #15, design C3), the scalar at each edge otherwise. Each edge clamps at zero.
    const edges = Array.isArray(grid?.paddingEdges) && grid.paddingEdges.length === 4
        && grid.paddingEdges.every((value) => typeof value === 'number'
            && Number.isFinite(value))
        ? grid.paddingEdges.map((value) => Math.max(0, value))
        : (() => {
            const scalar = Math.max(0, finiteOf(grid?.padding) ?? 0);
            return [scalar, scalar, scalar, scalar];
        })();
    const rowSpacing = Math.max(0, finiteOf(grid?.rowSpacing) ?? 0);
    const columnSpacing = Math.max(0, finiteOf(grid?.columnSpacing) ?? 0);
    const contentW = Math.max(0, width - edges[0] - edges[2]);
    const contentH = Math.max(0, height - edges[1] - edges[3]);

    const spans = childSpansOf(grid?.children).filter((span) =>
        (span.row === null || span.row[0] <= rows.length)
        && (span.column === null || span.column[0] <= columns.length));
    // One measurement per child for the whole solve (M4b #15, design C4): a child spanning
    // several fit lines - or both axes - is measured once, and the memo answers what the
    // measurer answered, null and malformed values included, so the semantics stand.
    const memo = typeof measure === 'function' ? new Map() : null;
    const measured = memo === null ? measure : (name) => {
        if (!memo.has(name)) memo.set(name, measure(name));
        return memo.get(name);
    };
    return {
        rows: linesOf(rows, contentH, rowSpacing, 'row', spans, measured),
        columns: linesOf(columns, contentW, columnSpacing, 'column', spans, measured),
        approximate: rows.some(isFlex) || columns.some(isFlex),
    };
}

// ===========================================================================
// The list of sizes, or null when it is not a non-empty array.
function listOf(sizes) {
    return Array.isArray(sizes) && sizes.length > 0 ? sizes : null;
}

// ===========================================================================
// The number, or null when the value is not one finite number.
function finiteOf(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ===========================================================================
// True for a size the solver shares or measures: 'fit' or '1x'.
function isFlex(size) {
    return size === 'fit' || size === '1x';
}

// ===========================================================================
// The first size that is none of the three, as a sentence, or null when all are known.
function firstBadSize(sizes, kind) {
    for (let i = 0; i < sizes.length; i += 1) {
        const size = sizes[i];
        if (typeof size === 'number' && Number.isFinite(size)) continue;
        if (isFlex(size)) continue;
        return `${kind} ${i + 1} of the grid is none of number, 'fit' or '1x'`;
    }
    return null;
}

// ===========================================================================
// The spans of the children, as [first, last] pairs of 1-based line numbers - one per child,
// in the order the caller listed them - and the names to measure them by. A child the file
// places with a malformed index, or whose span starts beyond the track count, spans nothing
// and measures not. A span that starts in range but runs past the count is clipped to the
// tracks the grid actually has when it is sized; placement still rejects an out-of-range span.
function childSpansOf(children) {
    if (!Array.isArray(children)) return [];
    const spans = [];
    for (const child of children) {
        if (child === null || typeof child !== 'object') continue;
        spans.push({ name: child.name, row: spanOf(child.row), column: spanOf(child.column) });
    }
    return spans;
}

// ===========================================================================
// The 1-based [first, last] pair a Layout.Row or Layout.Column holds, or null.
function spanOf(value) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return [value, value];
    if (Array.isArray(value) && value.length === 2
            && typeof value[0] === 'number' && Number.isInteger(value[0]) && value[0] >= 1
            && typeof value[1] === 'number' && Number.isInteger(value[1]) && value[1] >= value[0]) {
        return [value[0], value[1]];
    }
    return null;
}

// ===========================================================================
// The lines of one axis. CONTENT is the content box's extent (the outer box less the padding
// at each edge), SPACING the gap between neighbours, KIND 'row' for the y-up axis and
// 'column' for the x axis. The rows answer { top, height }, the columns { left, width }.
function linesOf(sizes, content, spacing, kind, spans, measure) {
    const count = sizes.length;

    // The exact sizes stand. A fit line starts from the children confined to that one track
    // alone - the greatest natural size among them, or zero - and the multi-track spans then
    // repair it below (one measure per child, reused over every line and axis it spans).
    const exact = new Array(count).fill(0);
    const fit = new Array(count).fill(0);
    let shares = 0;
    for (let i = 0; i < count; i += 1) {
        const size = sizes[i];
        if (typeof size === 'number') exact[i] = Math.max(0, size);
        else if (size === 'fit') {
            for (const span of spans) {
                const line = span[kind === 'row' ? 'row' : 'column'];
                if (line === null || line[0] !== i + 1 || line[1] !== i + 1) continue;
                const natural = naturalOf(span.name, kind, measure);
                if (natural !== null && natural > fit[i]) fit[i] = natural;
            }
        } else shares += 1;                      // '1x'
    }

    // Each multi-track span in child order: what its tracks occupy now - the numeric and fit
    // sizes plus one spacing per internal gap - less the child's natural extent, is its
    // deficit. A span with a '1x' track supplies the flexible extent and grows no fit; a
    // positive deficit otherwise splits equally, unrounded, over the fit tracks of the span.
    // Earlier repairs stay in the sizes a later child sees, so overlapping spans are
    // intentionally order-dependent.
    for (const span of spans) {
        const line = span[kind === 'row' ? 'row' : 'column'];
        if (line === null || line[0] === line[1] || line[0] > count) continue;
        const last = Math.min(line[1], count) - 1;
        const first = line[0] - 1;
        let fitTracks = 0;
        let occupied = spacing * (last - first);
        let flexible = false;
        for (let i = first; i <= last; i += 1) {
            if (sizes[i] === 'fit') {
                fitTracks += 1;
                occupied += fit[i];
            } else if (sizes[i] === '1x') flexible = true;
            else occupied += exact[i];
        }
        if (flexible || fitTracks === 0) continue;
        const natural = naturalOf(span.name, kind, measure);
        if (natural === null) continue;
        const deficit = natural - occupied;
        if (deficit <= 0) continue;
        const growth = deficit / fitTracks;
        for (let i = first; i <= last; i += 1) {
            if (sizes[i] === 'fit') fit[i] += growth;
        }
    }

    // What is left for the shares, after the exact and fit sizes and one spacing per pair of
    // neighbours; the remainder no whole share absorbs goes to the last '1x' line.
    let used = spacing * (count - 1);
    for (let i = 0; i < count; i += 1) used += exact[i] + fit[i];
    let share = 0;
    let remainder = 0;
    if (shares > 0) {
        const leftover = Math.max(0, content - used);
        share = Math.floor(leftover / shares);
        remainder = leftover - share * shares;
    }

    // The lines in the tool's y-up order: the first row at the top, the first column at the
    // left. A row's top runs down from the content box's top edge; a column's left runs out
    // from its left edge.
    const lines = new Array(count);
    let cursor = kind === 'row' ? content : 0;
    let lastShare = -1;
    if (shares > 0) {
        for (let i = count - 1; i >= 0 && lastShare < 0; i -= 1) {
            if (sizes[i] === '1x') lastShare = i;
        }
    }
    for (let i = 0; i < count; i += 1) {
        const size = typeof sizes[i] === 'number' ? exact[i]
            : sizes[i] === 'fit' ? fit[i]
            : i === lastShare ? share + remainder : share;
        if (kind === 'row') {
            lines[i] = { top: cursor - size, height: size };
            cursor -= size + spacing;
        } else {
            lines[i] = { left: cursor, width: size };
            cursor += size + spacing;
        }
    }
    return lines;
}

// ===========================================================================
// The natural extent of one child along the axis: its measured height for a row, its width
// for a column, or null when the measurer answers nothing usable.
function naturalOf(name, kind, measure) {
    if (typeof measure !== 'function') return null;
    const size = measure(name);
    if (!Array.isArray(size) || size.length !== 2) return null;
    const extent = kind === 'row' ? size[1] : size[0];
    return typeof extent === 'number' && Number.isFinite(extent) ? Math.max(0, extent) : null;
}

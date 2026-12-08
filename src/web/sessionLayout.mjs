// The placement of the session's model on the canvas: the app root, one entry per control, and
// the diagnostics of what cannot be placed. The cluster is parameter-driven - a model, the map
// of the tabs the owner has picked, and the session's grid solve - and touches no session
// state and no DOM. session.mjs imports layoutOf and emptyLayout, and solveOf (which stays
// beside the session's state) imports gridParamsOf.
import { rectsOf, positionOf, literalOf, numberPropOf, paddingEdgesOf, sizeList, assignedValueText, inUnknownSubtree } from '../core/rectsOf.mjs';
import { controlRects } from '../core/controlRects.mjs';
import { METRICS } from '../core/metrics.mjs';

// ===========================================================================
// The placement of the current model on the canvas: the app root, one entry per control, and the
// diagnostics of what cannot be placed. SHOWN is the Map of the tabs the owner has picked,
// group name to tab name - the tab a group shows is the pick, else its literal SelectedTab,
// else the first. SOLVE is the session's solveOf (Task 34): it answers the grids' answers,
// once per version. Nothing here touches the DOM.
export function layoutOf(model, shown, solve) {
    if (model === null) return emptyLayout();
    const figure = model.controls.find((control) => control.type === 'uifigure');
    if (figure === undefined) return emptyLayout();

    // THE BOUNDED PASSES (ruling Q4): the first pass solves from the rough rows, where
    // every grid-placed row is the zero placeholder, so a grid below a grid-placed tab
    // group stays at 0-by-0. Each further pass overlays the previous pass's solved grid
    // sizes onto the rough rows and runs rectsOf again with the previous pass's cells, so
    // the nesting fills outward one level per pass. The loop stops when both the grid
    // sizes and the child cells are identical to the previous pass, and at the grid count
    // plus one at the latest - a parent cycle, a failed solve and a never-settling solve
    // keep the last bounded result, and never hang or throw for reaching the bound. No
    // pass ever recurses: every pass is the same flat single-pass run.
    const gridCount = model.controls.filter((control) => control.type === 'uigridlayout').length;
    const bound = gridCount + 1;
    const roughRows = rectsOf(model);
    const empty = { gridSizes: new Map(), cells: new Map() };
    let previous = empty;
    let result = layoutPass(model, shown, solve, roughRows, previous.gridSizes, figure);
    let passes = 1;
    while (passes < bound
        && !(sameSizeMap(result.gridSizes, previous.gridSizes)
            && sameSizeMap(result.cells, previous.cells))) {
        previous = result;
        result = layoutPass(model, shown, solve, rectsOf(model, previous.cells),
            previous.gridSizes, figure);
        passes += 1;
    }
    return result.layout;
}

// ===========================================================================
// ONE bounded pass of the placement: the whole of the old single-pass layoutOf, with the
// previous pass's solved grid sizes PREVIOUSSIZES overlaid onto the rough rows before the
// solve reads them. Answers { layout, gridSizes, cells }: layout is the public shape
// layoutOf returns, gridSizes the Map of each solved grid's outer [w, h] - the size its
// row carried in this pass's solve - and cells the Map of the placed children's solved
// cells, the pass's answer to rectsOf. Fresh every call: no map is shared with another
// pass, so a later pass can never read an earlier pass's answer as its own.
function layoutPass(model, shown, solve, roughRows, previousSizes, figure) {
    // The overlay: a grid the previous pass solved keeps that pass's outer size even where
    // its rough row has none to add - once real, a size never falls back to the placeholder.
    const solveRows = roughRows.map((row) => {
        const size = previousSizes.get(row.name);
        return size === undefined ? row : { ...row, w: size[0], h: size[1] };
    });
    const answers = typeof solve === 'function' ? solve(model, solveRows) : new Map();
    const cells = new Map();
    const gridSizes = new Map();
    const autoCells = new Map();                 // an auto-placed child's [row, column], the scan's integers
    const gridDiagnostics = [];
    const byControl = new Map(model.controls.map((control) => [control.name, control]));
    for (const grid of model.controls) {
        if (grid.type !== 'uigridlayout') continue;
        // a grid in an unknown subtree speaks nothing and takes no answer - not even a
        // failed one names it (the factory-RHS slice, ruling Q4)
        if (inUnknownSubtree(grid, byControl)) continue;
        const answer = answers.get(grid.name);
        if (answer === undefined) continue;          // no row, or no measurer: not solved here
        // the grid's outer size this pass solved with - the input the next pass overlays.
        // Only a real size propagates: the zero placeholder a pass-one row carries is not
        // a size, and overlaying it would pin the grid at 0-by-0 forever.
        const solveRow = solveRows.find((row) => row.name === grid.name);
        if (solveRow !== undefined && solveRow.w > 0 && solveRow.h > 0) {
            gridSizes.set(grid.name, [solveRow.w, solveRow.h]);
        }
        if (answer.failed === true) {
            gridDiagnostics.push(`${grid.name}：网格行列的大小不可计算，其子控件不绘制`);
            continue;
        }
        if (answer.approximate === true) {
            gridDiagnostics.push(`${grid.name}：网格使用 fit 或 1x，大小为近似值`);
        }
        // The growth says one line, right beside the approximate one: more children than
        // cells, so the MATLAB runtime would grow the grid by rows of '1x'. The failed-solve
        // path above has already continued, so a failed grid does not also say it grew.
        const capacity = gridCapacityOf(model, grid);
        if (autoCellsOf(model, grid, capacity.rows.length, capacity.columns.length).rowCount
                > capacity.rows.length) {
            gridDiagnostics.push(`${grid.name}：子控件多于格子，MATLAB 运行时会使网格增长`);
        }
        for (const child of gridChildrenOf(model, grid)) {
            const cell = cellIn(answer, child.row, child.column);
            if (cell === null) continue;
            cells.set(child.name, cell);
            // An auto-placed child carries its computed cell on the entry - the scan's own
            // integers - for the inspector's read-only rows. An explicit child's span is
            // the file's own words, not a computed cell.
            if (byControl.get(child.name)?.autoPlaced === true) {
                autoCells.set(child.name, [child.row, child.column]);
            }
        }
    }

    const relative = rectsOf(model, cells);
    const rootRow = relative.find((row) => row.name === '$root');
    const rows = controlRects(relative);
    const rowByName = new Map(rows.map((row) => [row.name, row]));

    const diagnostics = [];
    if (positionOf(figure) === null) {
        diagnostics.push(`${figure.name}：没有 Position 行，应用根按 ${rootRow.w} × ${rootRow.h} 显示`);
    }

    // One line per grid that uses fit or 1x, or whose sizes cannot be computed: the grid's
    // own name leads the sentence, which is where the diagnostics list reads its line number.
    for (const line of gridDiagnostics) diagnostics.push(line);

    const controls = [];
    const entries = new Map();
    for (const control of model.controls) {
        const entry = {
            name: control.name,
            type: control.type,
            parent: control.parent,
            rect: null,
            onCanvas: false,
            placedByGrid: control.gridPlaced === true || control.autoPlaced === true,
            cell: autoCells.get(control.name) ?? null,
            visible: isVisible(control),
        };
        entries.set(control.name, entry);
        controls.push(entry);
    }

    // Whether a control has a rectangle: its row exists and every ancestor's does too. A
    // control on a tab that is not shown keeps its rectangle - the tab itself has one.
    const withRect = new Map();
    function hasRect(name) {
        if (withRect.has(name)) return withRect.get(name);
        withRect.set(name, false);      // a cycle in the parent chain stops here
        const control = byControl.get(name);
        if (control === undefined) return false;
        let answer = rowByName.has(name);
        if (answer) {
            const parentIsRoot = control.parent === '' || control.parent === figure.name;
            answer = parentIsRoot ? true : hasRect(control.parent);
        }
        withRect.set(name, answer);
        return answer;
    }

    for (const control of model.controls) {
        if (control.type === 'uifigure') continue;
        // a factory-created unknown-type control, and every control beneath one, is never
        // laid out: no rect, no diagnostics - the layout skips the whole subtree unheard
        // (the factory-RHS slice, rulings Q3 and Q4)
        if (inUnknownSubtree(control, byControl)) continue;
        const parentIsRoot = control.parent === '' || control.parent === figure.name;
        const parentHasRect = parentIsRoot || hasRect(control.parent);

        if (control.gridPlaced || control.autoPlaced === true) {
            // A control its grid places - by its literal Layout, or auto into the next free
            // cell: its cell is the solver's answer, and the grid's own line - approximate,
            // or not computable - is what Diagnostics says of it. No per-control line: the
            // grid speaks for its children.
        } else {
            if (!parentHasRect) {
                diagnostics.push(`${control.name}：父控件 ${control.parent} 没有矩形，无法放置`);
            }
            if (control.type !== 'uitab' && control.type !== 'uigridlayout'
                    && positionOf(control) === null) {
                diagnostics.push(`${control.name}：没有 Position 行，无法放置`);
            }
        }

        if (!parentHasRect || !hasRect(control.name)) continue;
        if ((control.gridPlaced || control.autoPlaced === true) && !cells.has(control.name)) {
            continue;    // the grid failed, or the child's indexes do not name a cell
        }
        const row = rowByName.get(control.name);
        entries.get(control.name).rect = [row.x, row.y, row.w, row.h];
    }

    // --- the tab a group shows: the owner's pick, else its literal SelectedTab, else the first
    const selected = new Map();
    for (const group of model.controls) {
        if (group.type !== 'uitabgroup') continue;
        const tabs = model.controls.filter((tab) => tab.type === 'uitab'
            && tab.parent === group.name);
        if (tabs.length === 0) continue;
        const picked = shown.get(group.name);
        const pickedTab = typeof picked === 'string'
            ? tabs.find((tab) => tab.name === picked)
            : undefined;
        if (pickedTab !== undefined) {
            selected.set(group.name, pickedTab.name);
            continue;
        }
        const named = literalOf(group, 'SelectedTab');
        const chosen = typeof named === 'string'
            ? tabs.find((tab) => tab.name === named || literalOf(tab, 'Title') === named)
            : undefined;
        selected.set(group.name, (chosen ?? tabs[0]).name);
    }

    // --- what the page draws: placed, and inside a parent it draws ---------------
    const drawn = new Map();
    function isDrawn(name) {
        if (drawn.has(name)) return drawn.get(name);
        const entry = entries.get(name);
        if (entry === undefined) return false;
        drawn.set(name, false);      // a cycle in the parent chain stops here
        let answer = entry.rect !== null;
        if (answer && entry.type === 'uitab') answer = selected.get(entry.parent) === entry.name;
        if (answer) {
            answer = entry.parent === '' || entry.parent === figure.name
                ? true
                : isDrawn(entry.parent);
        }
        drawn.set(name, answer);
        entry.onCanvas = answer;
        return answer;
    }
    for (const control of controls) isDrawn(control.name);

    const layout = { root: [rootRow.w, rootRow.h], controls, diagnostics };
    return { layout, gridSizes, cells };
}

// ===========================================================================
// Whether two maps of name to a list of two numbers answer the same pairs: the settle
// check of the bounded loop, for the grid sizes and the child cells alike.
function sameSizeMap(a, b) {
    if (a.size !== b.size) return false;
    for (const [name, value] of a) {
        const other = b.get(name);
        if (other === undefined || other.length !== value.length) return false;
        for (let i = 0; i < value.length; i += 1) {
            if (other[i] !== value[i]) return false;
        }
    }
    return true;
}

// ===========================================================================
export function emptyLayout() {
    return { root: [], controls: [], diagnostics: [] };
}

// ===========================================================================
// The children of one grid, as solveGrid takes them: the controls the grid places, each with
// its Layout.Row and Layout.Column, plus the auto-placed children's { name, row, column }
// cells, which autoCellsOf computes in the same creation order. A property no line of the
// file assigns defaults to 1 - the first row or column stands in - and a property whose last
// assignment is not a literal places nothing, for nothing from the file is evaluated. A span
// ([1 2]) is carried as it is.
function gridChildrenOf(model, grid) {
    const byControl = new Map(model.controls.map((control) => [control.name, control]));
    const capacity = gridCapacityOf(model, grid);
    const scan = autoCellsOf(model, grid, capacity.rows.length, capacity.columns.length);
    const byName = new Map(scan.cells.map((cell) => [cell.name, cell]));
    const children = [];
    for (const control of model.controls) {
        if (control.parent !== grid.name) continue;
        if (inUnknownSubtree(control, byControl)) continue;
        if (control.autoPlaced === true) {
            const cell = byName.get(control.name);
            if (cell !== undefined) children.push(cell);
            continue;
        }
        const row = gridIndexOf(model, control, 'Layout.Row');
        const column = gridIndexOf(model, control, 'Layout.Column');
        if (row === null || column === null) continue;
        children.push({ name: control.name, row, column });
    }
    return children;
}

// ===========================================================================
// The rows and the columns a grid holds before any growth: the size matrix's base of '1x'
// lines with the file's RowHeight and ColumnWidth overlaid by index, the same pair
// gridParamsOf builds its answer from. The lists are never empty - the no-base default is
// one '1x' - so the pair's lengths are the capacities autoCellsOf is called with. Neither
// list is shared with another caller's answer.
function gridCapacityOf(model, grid) {
    const base = baseSizeList(grid.gridSize);
    return {
        rows: overlaidSizeList(base === null ? null : base.rows,
            sizeList(model, grid, 'RowHeight')),
        columns: overlaidSizeList(base === null ? null : base.columns,
            sizeList(model, grid, 'ColumnWidth')),
    };
}

// ===========================================================================
// The cells of a grid's auto-placed children, in the model's creation order: MATLAB adds a
// child with no Layout.Row and no Layout.Column to the next free cell, left to right, then
// top to bottom. An explicit child's span is reserved the moment the walk reaches it, and
// whole only when it lies inside the grid as the walk holds it then - the accept/reject
// spanBounds makes on each axis, so a span whose last line is past the count occupies
// nothing and grows nothing; the child keeps its literal place in gridChildrenOf, for the
// final rows list may still cover it. Two explicit spans may name the same cell - overlap
// stays legal - and the autos skip the occupied cells. When no cell of the held rows is
// free the grid grows by one row - never by a column - and the child opens that row at
// column 1. ROWCOUNT and COLUMNCOUNT are the capacity gridCapacityOf answers; the returned
// ROWCOUNT is the final row count, the argument when nothing overflowed, greater when a
// child overflowed.
export function autoCellsOf(model, grid, rowCount, columnCount) {
    const byControl = new Map(model.controls.map((control) => [control.name, control]));
    const cells = [];
    const occupied = new Set();              // the 0-based row:column cells the walk gave out
    let rows = rowCount;
    for (const control of model.controls) {
        if (control.parent !== grid.name) continue;
        if (inUnknownSubtree(control, byControl)) continue;
        if (control.autoPlaced !== true) {
            // An explicit span: occupied only when the whole of it fits.
            const row = gridIndexOf(model, control, 'Layout.Row');
            const column = gridIndexOf(model, control, 'Layout.Column');
            if (row === null || column === null) continue;    // a non-literal places nothing
            const rowBounds = spanBounds(row, rows);
            const columnBounds = spanBounds(column, columnCount);
            if (rowBounds === null || columnBounds === null) continue;
            for (let r = rowBounds[0]; r <= rowBounds[1]; r += 1) {
                for (let c = columnBounds[0]; c <= columnBounds[1]; c += 1) {
                    occupied.add(`${r}:${c}`);
                }
            }
            continue;
        }
        // The next free cell: across the row first, then down. The first cell past the held
        // rows is always free - an out-of-range explicit span occupied nothing - so the
        // search stops there and that one new row is what the growth adds.
        let row = 0;
        let column = 0;
        while (occupied.has(`${row}:${column}`)) {
            column += 1;
            if (column >= columnCount) {
                row += 1;
                column = 0;
            }
        }
        if (row >= rows) rows = row + 1;
        occupied.add(`${row}:${column}`);
        cells.push({ name: control.name, row: row + 1, column: column + 1 });
    }
    return { cells, rowCount: rows };
}

// ===========================================================================
// A child's Layout.Row or Layout.Column as the solver takes it: a number - a logical is 1 or
// 0, a vector of one finite element that element, the double() MATLAB reads the placement by,
// the parity parseComponents.mjs's toGridValue already answers -, a [first, last] pair, 1
// when no line of the file assigns it, null when the last assignment that names it is not a
// literal (the statement stands in the model's unowned list, and its value is a variable or
// a call).
function gridIndexOf(model, control, name) {
    let owned = null;                        // the last literal assignment: { line, literal }
    let unownedLine = -1;                    // the last assignment that is not a literal
    // a derived creation argument (the factory-DISPLAY slice, ruling Q3) is a binding of
    // the name at the call line: it seeds the placement and a real later property - or a
    // later unowned statement - outranks it by line, exactly the effective-assignment rule
    if (Array.isArray(control.args)) {
        for (const arg of control.args) {
            if (arg.paired !== true || arg.derived !== true || arg.name !== name) continue;
            if (!arg.isLiteral) continue;
            const line = typeof control.createLine === 'number' ? control.createLine : 0;
            if (owned === null || line >= owned.line) owned = { line, literal: arg.literal };
        }
    }
    for (const prop of control.props) {
        if (prop.name !== name) continue;
        if (prop.isLiteral) owned = { line: prop.line, literal: prop.literal };
    }
    if (model !== null && typeof model === 'object' && Array.isArray(model.unowned)) {
        for (const entry of model.unowned) {
            if (entry.kind !== 'notLiteral') continue;
            // An entry whose control field names another control is that binding's line: with
            // the variable head, another binding of the same variable would text-match here.
            // App-bound entries have no control field and stay on the text match.
            if (typeof entry.control === 'string' && entry.control !== control.name) continue;
            if (assignedValueText(entry.text, control.name, name) === null) continue;
            if (typeof entry.line === 'number' && entry.line > unownedLine) unownedLine = entry.line;
        }
    }
    if (owned !== null && owned.line >= unownedLine) {
        // literalInfo reads a vector [1 2] as an array of one row [[1 2]], and a span may
        // also stand as a cell {1 2}'s array - both flatten to the pair.
        const value = Array.isArray(owned.literal) && owned.literal.length === 1
            && Array.isArray(owned.literal[0]) ? owned.literal[0] : owned.literal;
        // MATLAB's double() of the placement: a logical is 1 or 0, and a vector of one
        // finite element is that element - [1] is row 1, the way toGridValue (gridNumber's
        // reading of these very properties) already answers it. A pair stays the span.
        if (typeof value === 'boolean') return value ? 1 : 0;
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (Array.isArray(value)) {
            if (value.length === 1 && Number.isFinite(value[0])) return value[0];
            if (value.length === 2 && value.every((number) => Number.isFinite(number))) {
                return [value[0], value[1]];
            }
        }
        return null;
    }
    if (unownedLine >= 0) return null;       // a variable holds the place: nothing is evaluated
    return 1;
}

// ===========================================================================
// One grid's input to solveGrid: the grid's size matrix as the base - one '1x' per row and
// per column it names - with the file's RowHeight and ColumnWidth overlaid by index (a
// shorter list replaces a prefix, a longer one extends, a sizeList null leaves the base,
// and a non-literal entry overlays null onto that cell so the grid fails loudly), the
// grid's outer box from its row, the padding and the spacings through the one literal
// reading, the defaults METRICS carries. The rows are the capacity's, and one '1x' is
// appended for every row an auto child's overflow added - autoCellsOf's row count above the
// capacity's - so the final rows list is what every child of the grid is placed against;
// the columns are the capacity's, for columns never grow. The children are gridChildrenOf's,
// the explicit spans and the auto cells together. A grid with no size matrix keeps the sizes
// sizeList reads, and '1x' where the file assigns nothing.
export function gridParamsOf(grid, row, model) {
    const capacity = gridCapacityOf(model, grid);
    const rowCount = autoCellsOf(model, grid, capacity.rows.length,
        capacity.columns.length).rowCount;
    const rows = capacity.rows.slice();
    while (rows.length < rowCount) rows.push('1x');
    return {
        rows,
        columns: capacity.columns,
        width: row.w,
        height: row.h,
        padding: numberPropOf(grid, 'Padding', METRICS.gridPadding),
        paddingEdges: paddingEdgesOf(grid, METRICS.gridPadding),
        rowSpacing: numberPropOf(grid, 'RowSpacing', METRICS.gridSpacing),
        columnSpacing: numberPropOf(grid, 'ColumnSpacing', METRICS.gridSpacing),
        children: gridChildrenOf(model, grid),
    };
}

// ===========================================================================
// The lines a grid's size matrix stands for: one '1x' per row and per column, or null when
// GRIDSIZE is not the pair of two whole numbers of 1 or more the parser stores.
function baseSizeList(gridSize) {
    if (!Array.isArray(gridSize) || gridSize.length !== 2) return null;
    const [m, n] = gridSize;
    if (!Number.isInteger(m) || !Number.isInteger(n) || m < 1 || n < 1) return null;
    return {
        rows: Array.from({ length: m }, () => '1x'),
        columns: Array.from({ length: n }, () => '1x'),
    };
}

// ===========================================================================
// The file's size list laid over the base, by index: a shorter list replaces a prefix, a
// longer one extends it, null leaves the base whole. With no base the list itself is the
// answer, and ['1x'] when the file assigns nothing a literal of.
function overlaidSizeList(base, list) {
    if (base === null) return list === null ? ['1x'] : list;
    if (list === null) return base;
    const answer = base.slice();
    for (let i = 0; i < list.length; i += 1) answer[i] = list[i];
    return answer;
}

// ===========================================================================
// The cell one child fills, from the solver's lines: the union of its row span and its
// column span, in the grid's drawable frame, y up. Null when an index is not a whole number
// of 1 or more, or names no line the grid has - such a child is not placed.
function cellIn(answer, row, column) {
    const rows = spanBounds(row, answer.rows.length);
    const columns = spanBounds(column, answer.columns.length);
    if (rows === null || columns === null) return null;
    const bottom = answer.rows[rows[1]].top;                              // the lowest row's bottom edge
    const top = answer.rows[rows[0]].top + answer.rows[rows[0]].height;   // the highest row's top edge
    const left = answer.columns[columns[0]].left;
    const right = answer.columns[columns[1]].left + answer.columns[columns[1]].width;
    return [left, bottom, right - left, top - bottom];
}

// ===========================================================================
// A span as 0-based [first, last] into COUNT lines, or null when it names none of them.
function spanBounds(span, count) {
    const first = Array.isArray(span) ? span[0] : span;
    const last = Array.isArray(span) ? span[1] : span;
    if (!Number.isInteger(first) || !Number.isInteger(last)) return null;
    if (first < 1 || last < first || last > count) return null;
    return [first - 1, last - 1];
}

// ===========================================================================
// Whether the file leaves a control visible: the creation's Visible argument first, then a
// property assignment, the last value the app would have - a control the file creates as
// uilabel(parent, 'Visible', 'off') is hidden until a line shows it again. The file's two
// bool vocabularies both hide (ruling C1): 'off', false and 0 hide; true, 'on' and 1 show;
// an unset Visible stays visible.
function isVisible(control) {
    let value = null;
    for (const arg of control.args) {
        if (arg.name === 'Visible' && arg.isLiteral) value = arg.literal;
    }
    for (const prop of control.props) {
        if (prop.name === 'Visible' && prop.isLiteral) value = prop.literal;
    }
    return value !== 'off' && value !== false && value !== 0;
}

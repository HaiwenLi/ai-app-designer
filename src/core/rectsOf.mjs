// The rows of rectangles of an app, computed from the file: no node: import, no DOM - the
// same module runs in Node, in the server and in the page.
import { METRICS } from './metrics.mjs';
import { literalInfo } from './literalInfo.mjs';
import { drawableAreaOf as drawableOf } from './drawable.mjs';
import { fileTokenOf } from './parseComponents.mjs';
import { codePartOf, splitTopLevel, stringStep, withoutSemicolon } from './matlabLex.mjs';

/**
 * ROWS = rectsOf(MODEL, CELLS?) turns the model that parseComponents read from an app file into
 * the rows of rectangles that v1's buildCanvas measured on live components - computed here from
 * the file, where no figure is created and no component is touched.
 *
 * The rows, in file order:
 *   - one '$root' row, at [0 0 W H]: W and H are the width and height of the figure's literal
 *     Position, or METRICS.defaultRoot (800 x 600) when the figure has none (the page says so
 *     in Diagnostics; rectsOf only computes the size);
 *   - one row per control that has a literal Position, with x, y, w and h exactly as the file
 *     has them: relative to the drawable origin of the control's parent;
 *   - one row per uitab, at [1 1 <tab group w - 2> <tab group h - 25>] in the tab group's
 *     frame, because the file holds no Position for a tab - MATLAB sizes it;
 *   - one row per uigridlayout that has no literal Position, at its parent's drawable area -
 *     [0 0 W H] under the figure - because MATLAB sizes a grid to fill its parent. Its own
 *     drawable area is that less its Padding;
 *   - one row per control a uigridlayout places (a control with a literal Layout.Row or
 *     Layout.Column), with gridPlaced and placed true. Its rectangle belongs to the grid
 *     solver (Task 34), not to the file: CELLS carries it. An auto-placed child of a
 *     uigridlayout (no Layout.Row and no Layout.Column line of any kind) is rowed the
 *     same way, and this branch stands before the Position branch, so a Position on such
 *     a child is not a second row.
 *
 * CELLS is a Map from a placed control's name to its solved [x y w h] in the placing grid's
 * drawable frame - what the page's solveGrid run answers for the version. A name CELLS holds
 * puts the numbers on the row; everything else about the run is the same. Without CELLS (or
 * without the name) a placed row stands at [0 0 0 0]: a placeholder with the right shape,
 * never to be drawn. The page reads the grids' drawable sizes from one rectsOf(model) run,
 * solves, and runs rectsOf(model, cells) again with the answer - the second run's tab rows
 * are computed from the solved cells of grid-placed tab groups, where the first run's stand
 * at the placeholder. Two pure runs per version, no measurement either time.
 *
 * A row holds name, parent, x, y, w, h, gridPlaced, placed (true for a grid-placed control's
 * row alone) and the draw fields below. parent is the parent control's name, '' for a child
 * of the figure - the model names the figure itself, rectsOf folds that name to '' - and the
 * tab group's name for a tab. The '$root' row's parent is ''.
 *
 * A container's row also carries drawX, drawY, drawW and drawH: its drawable area in the
 * container's own frame, which is the frame its children's Positions are measured from. The
 * pixel numbers come from METRICS, and the rules are design 9.4's, as measured on R2021b
 * (v1's buildCanvas header):
 *
 *   parent                         drawable area inside its own rectangle
 *   uipanel / uibuttongroup,        x 1, y 1, w - 2, h - 21: the 1 px border moves the origin
 *   a title and a border            by 1, and the title band takes 20 px more at the top (the
 *                                   top border sits in the band: a panel 285 high held 264)
 *   uipanel / uibuttongroup,        x 1, y 1, w - 2, h - 2: 1 px on every side
 *   a border, no title
 *   uipanel / uibuttongroup,        the whole rectangle
 *   BorderType 'none'
 *   uitabgroup                      x 0, y 0, w, h - 24: the tab strip at the top
 *   uitab                           the whole rectangle (a tab's border is its group's)
 *   uigridlayout                    Padding inside on every side: 10 px by default
 *
 * The app root's row carries the whole root as its drawable area.
 *
 * The rows come in file order where a rectangle does not depend on another row - a tab and a
 * grid that has no Position wait for their parent's row - and the order never matters, because
 * a parent is found by its name: a file that creates a child before its parent still gives
 * every parent its drawer. Nothing from the file is evaluated.
 *
 * Errors:
 *   BadModel  the argument is not the model parseComponents answered.
 *
 * See also controlRects, positionOf, solveGrid, sizeList, METRICS, parseComponents.
 */
// ===========================================================================
// Whether CONTROL sits in an unknown subtree: it is an 'unknown' control itself, or its
// parent chain reaches one. BYNAME is the Map of the model's controls by name. The walk
// carries a seen-set, so an ordinary parent cycle stops at false and a cycle through an
// unknown stops at true; a parent no control names stops at false. This one predicate is
// the unknown-subtree gate for both the rectangle rows and the session layout (ruling Q4).
export function inUnknownSubtree(control, byName) {
    let current = control;
    const seen = new Set();
    while (current !== null && typeof current === 'object') {
        if (typeof current.name !== 'string' || seen.has(current.name)) return false;
        seen.add(current.name);
        if (current.type === 'unknown') return true;
        if (typeof current.parent !== 'string' || current.parent === '') return false;
        const parent = byName instanceof Map ? byName.get(current.parent) : undefined;
        if (parent === undefined) return false;
        current = parent;
    }
    return false;
}

export function rectsOf(model, cells = null) {
    if (model === null || typeof model !== 'object' || !Array.isArray(model.controls)) {
        throw Object.assign(new Error('rectsOf needs the model parseComponents returned.'),
            { code: 'BadModel' });
    }

    const controls = model.controls;
    const figure = controls.find((control) => control.type === 'uifigure') ?? null;
    const size = figure === null ? null : positionOf(figure);
    const rootW = size === null ? METRICS.defaultRoot[0] : size[2];
    const rootH = size === null ? METRICS.defaultRoot[1] : size[3];
    const figureName = figure === null ? '' : figure.name;

    const root = {
        name: '$root', parent: '', x: 0, y: 0, w: rootW, h: rootH, gridPlaced: false,
        drawX: 0, drawY: 0, drawW: rootW, drawH: rootH,
    };
    const rows = [root];
    const rowByName = new Map([['$root', root]]);

    // --- the rows of the controls, in file order ---------------------------------
    const byName = new Map(controls.map((control) => [control.name, control]));
    const deferredTabs = [];
    const deferredGrids = [];
    for (const control of controls) {
        if (control.type === 'uifigure') continue;
        // a factory-created unknown-type control, and every control beneath one, is never
        // drawn: no row, so no rect, so the canvas and the placement skip the whole subtree
        // (the factory-RHS slice, rulings Q3 and Q4)
        if (inUnknownSubtree(control, byName)) continue;

        if (control.gridPlaced || control.autoPlaced === true) {
            // A control its grid places - by its literal Layout, or auto into the next free
            // cell: the cell is the solver's answer (CELLS), or the placeholder until the
            // page hands it over. The row exists in both runs, so a tab group that a grid
            // places is found by name either way. An auto-placed child takes this row
            // before the Position branch below is consulted.
            const cell = cells === null ? null : cells.get(control.name);
            const row = {
                name: control.name,
                parent: parentNameOf(control, figureName),
                x: Array.isArray(cell) ? cell[0] : 0,
                y: Array.isArray(cell) ? cell[1] : 0,
                w: Array.isArray(cell) ? cell[2] : 0,
                h: Array.isArray(cell) ? cell[3] : 0,
                gridPlaced: true,
                placed: true,
            };
            rows.push(row);
            rowByName.set(control.name, row);
            continue;
        }

        if (control.type === 'uitab') {
            if (addTabRow(control, rowByName, rows) === false) deferredTabs.push(control);
            continue;
        }

        const position = positionOf(control);
        if (position !== null) {
            const row = {
                name: control.name,
                parent: parentNameOf(control, figureName),
                x: position[0],
                y: position[1],
                w: position[2],
                h: position[3],
                gridPlaced: false,
            };
            rows.push(row);
            rowByName.set(control.name, row);
        } else if (control.type === 'uigridlayout') {
            deferredGrids.push(control);
        }
    }

    // --- the drawable area of every row, in its own frame -------------------------
    for (const row of rows) applyDrawArea(row, byName);

    // A file may create a child before its parent: a tab's row needs its group's rectangle,
    // and a grid's needs its parent's drawable area. Try again until nothing more can be made.
    let tabs = deferredTabs;
    let grids = deferredGrids;
    while (tabs.length > 0 || grids.length > 0) {
        let progress = false;
        tabs = tabs.filter((tab) => {
            if (addTabRow(tab, rowByName, rows) === false) return true;
            applyDrawArea(rowByName.get(tab.name), byName);
            progress = true;
            return false;
        });
        grids = grids.filter((grid) => {
            const row = addGridRow(grid, figureName, root, rowByName, rows);
            if (row === undefined) return true;
            applyDrawArea(row, byName);
            progress = true;
            return false;
        });
        if (!progress) break;
    }

    return rows;
}

/**
 * D = clampDelta(ROWS, NAMES, DELTA) shortens a move of one selection so that every control NAMES
 * names stays inside the drawable area of its parent. ROWS is the table controlRects answered: the
 * controls' OUTER rectangles, absolute in app-root pixels, and a container's drawX, drawY, drawW
 * and drawH as controlRects places them - also absolute, so the drawable area of a titled panel
 * starts at its border, not at its outer edge. DELTA is [dx dy] in file pixels, y up, the way a
 * drag is counted in the file; the answer is the same pair, shortened each way on its own to the
 * longest delta that keeps every named control inside, or [0, 0] on an axis where the control
 * already lies outside the area and the delta would take it further out. A control that already
 * sticks out therefore cannot be pushed further out, but it can be moved back in. A delta that
 * needs no shortening is answered with the same two numbers.
 *
 * A named control whose parent is '' or '$root' is measured against the '$root' row; any other
 * parent is found by its name. A name that the table does not hold, and a control whose parent has
 * no row, add no constraint. Of several named controls the shortest allowed move wins: the delta
 * is clamped by every control in turn.
 *
 * This is the plan's name for v1's local function clampMove in buildWindow.m, kept pure. No
 * figure is created and no component is touched. Nothing from the file is evaluated.
 *
 * Deviations from v1 (buildWindow.m's clampMove):
 *   - v1 left an axis unclamped when the control already lay outside its parent's drawable area,
 *     so that a control the owner sees outside was not jumped. Here the delta that would take it
 *     further out is shortened to 0 on that axis, and a delta back in is allowed; a zero delta is
 *     always 0.
 *   - the live drawable area of v1 came from a component's InnerPosition; here it is the row's
 *     drawX, drawY, drawW and drawH, or the row's own rectangle when it has none.
 *
 * Errors:
 *   none. A table that is not an array, or a delta that is not two finite numbers, answers [0, 0].
 *
 * See also rectsOf, controlRects, clampResizeDelta.
 */
export function clampDelta(rows, names, delta) {
    const d = Array.isArray(delta) && delta.length >= 2
        && Number.isFinite(delta[0]) && Number.isFinite(delta[1])
        ? [delta[0], delta[1]]
        : [0, 0];
    if (!Array.isArray(rows) || !Array.isArray(names)) return d;

    const byName = new Map();
    for (const row of rows) {
        if (row !== null && typeof row === 'object' && typeof row.name === 'string') {
            byName.set(row.name, row);
        }
    }
    const root = byName.get('$root');

    for (const name of names) {
        const row = byName.get(name);
        if (row === undefined) continue;
        const parentIsRoot = row.parent === '' || row.parent === '$root';
        const parent = parentIsRoot ? root : byName.get(row.parent);
        if (parent === undefined) continue;
        const area = drawableOf(parent);
        if (area === null) continue;

        const lowX = area.x - row.x;
        const highX = area.x + area.w - (row.x + row.w);
        const lowY = area.y - row.y;
        const highY = area.y + area.h - (row.y + row.h);

        if (d[0] > 0) d[0] = Math.max(0, Math.min(d[0], highX));
        else if (d[0] < 0) d[0] = Math.min(0, Math.max(d[0], lowX));
        if (d[1] > 0) d[1] = Math.max(0, Math.min(d[1], highY));
        else if (d[1] < 0) d[1] = Math.min(0, Math.max(d[1], lowY));
    }
    return d;
}

// ===========================================================================
// The drawable area of a row's control, written into its row.
function applyDrawArea(row, byName) {
    if (row.name === '$root') return;
    const control = byName.get(row.name);
    if (control === undefined) return;
    const area = drawableAreaOf(control, row);
    if (area === null) return;
    row.drawX = area[0];
    row.drawY = area[1];
    row.drawW = area[2];
    row.drawH = area[3];
}

/**
 * POSITION = positionOf(CONTROL) answers the four numbers of a control's effective literal
 * Position - [x y w h], the last assignment, as when the app runs - or null when the control
 * has no literal Position that holds four numbers. This is the one reading of a Position: it
 * serves rectsOf, and the page, which says when the figure fell back to METRICS.defaultRoot.
 *
 * Nothing is evaluated; the value is the one parseComponents read with literalInfo.
 */
export function positionOf(control) {
    const numbers = numbersOf(literalOf(control, 'Position'));
    return numbers !== null && numbers.length === 4 ? numbers : null;
}

/**
 * MOVE = canMove(CONTROL) answers whether a gesture may move or resize the control: the file
 * gives it a literal Position (positionOf answers four numbers), a uigridlayout does not place
 * it, it is neither a uitab nor a uifigure, and its name is not a local container's synthetic
 * name - '$' plus the file's variable ('$gMain', '$gMain$2'; the parse never answers '$root').
 * A local name moving is what would write app.$ into the file, so a drag does not start, and
 * the nudge, the align, the status bar's fields and the inspector's fields all refuse or pass
 * the control by (Task 5). What a drag may move, a handle may resize -
 * gestures.mjs and canvas.mjs both ask this function, so that the drag and the handles the
 * canvas draws never drift apart (design 9.7: a tab, a grid child and the figure are never
 * moved or resized).
 *
 * Nothing is evaluated; the reading of the Position is positionOf's.
 */
export function canMove(control) {
    if (typeof control.name === 'string' && control.name.startsWith('$')) return false;
    if (control.type === 'uitab' || control.type === 'uifigure') return false;
    if (control.gridPlaced === true) return false;
    // an auto-placed child's place is its grid's (slice A): no drag, even when the file
    // writes a Position on it
    if (control.autoPlaced === true) return false;
    return positionOf(control) !== null;
}

// ===========================================================================
// One row for a tab, from its group's row. Answers false when the group has no row (the group
// is placed by a grid, or has no Position), so that a second pass can try again.
function addTabRow(tab, rowByName, rows) {
    const group = rowByName.get(tab.parent);
    if (group === undefined) return false;
    const row = {
        name: tab.name,
        parent: tab.parent,
        x: METRICS.tabInset,
        y: METRICS.tabInset,
        // a group smaller than the inset and the strip clamps to zero: no negative row
        w: Math.max(0, group.w - 2 * METRICS.tabInset),
        h: Math.max(0, group.h - (METRICS.tabStrip + METRICS.tabInset)),
        gridPlaced: false,
    };
    rows.push(row);
    rowByName.set(tab.name, row);
    return true;
}

// ===========================================================================
// One row for a grid that has no literal Position, from its parent's drawable area. Answers
// undefined when the parent has no row yet (or no drawable area), so that a later pass can try.
function addGridRow(grid, figureName, root, rowByName, rows) {
    const parentName = parentNameOf(grid, figureName);
    const parent = parentName === '' ? root : rowByName.get(parentName);
    if (parent === undefined) return undefined;
    if (typeof parent.drawW !== 'number' || typeof parent.drawH !== 'number') return undefined;
    const row = {
        name: grid.name,
        parent: parentName,
        x: 0,
        y: 0,
        w: parent.drawW,
        h: parent.drawH,
        gridPlaced: false,
    };
    rows.push(row);
    rowByName.set(grid.name, row);
    return row;
}

// ===========================================================================
// The drawable area of a container in the container's own frame, or null for a leaf.
function drawableAreaOf(control, row) {
    const border = METRICS.panelBorder;
    // A degenerate row - a Position of [0 0 0 0], a tiny container - clamps to zero: the
    // insets, the strips, the borders and the padding never answer a negative drawable area.
    if (control.type === 'uipanel' || control.type === 'uibuttongroup') {
        if (literalOf(control, 'BorderType') === 'none') return [0, 0, row.w, row.h];
        const title = literalOf(control, 'Title');
        if (typeof title === 'string' && title !== '') {
            return [border, border, Math.max(0, row.w - 2 * border),
                Math.max(0, row.h - (METRICS.panelTitleBand + border))];
        }
        return [border, border, Math.max(0, row.w - 2 * border),
            Math.max(0, row.h - 2 * border)];
    }
    if (control.type === 'uitabgroup') {
        return [0, 0, row.w, Math.max(0, row.h - METRICS.tabStrip)];
    }
    if (control.type === 'uitab') return [0, 0, row.w, row.h];
    if (control.type === 'uigridlayout') {
        const [pl, pb, pr, pt] = paddingEdgesOf(control, METRICS.gridPadding);
        return [pl, pb, Math.max(0, row.w - pl - pr),
            Math.max(0, row.h - pb - pt)];
    }
    return null;
}

// ===========================================================================
// The parent's name in a row: the figure's own name is the root, and a child of the root has
// the empty parent name v1's table uses.
function parentNameOf(control, figureName) {
    return control.parent === figureName ? '' : control.parent;
}

// ===========================================================================
// The effective literal value of a property: a literal name/value pair of the creation line
// first, then the property assignments, the last of them winning - the file's own order. An
// unpaired argument (a button's style word) is no value of a named property, and a later
// non-literal assignment leaves the earlier literal standing here, because the model keeps
// only literals on a control. THE one literal reading - rectsOf, session.mjs and canvas.mjs
// share this export, and no module keeps a copy of its own.
export function literalOf(control, name) {
    let value = null;
    const args = Array.isArray(control.args) ? control.args : [];
    for (const arg of args) {
        if (arg.paired === true && arg.name === name && arg.isLiteral) value = arg.literal;
    }
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) value = prop.literal;
    }
    return value;
}

// ===========================================================================
// A numeric literal as an array of numbers: literalInfo gives a vector or a matrix as an
// array of rows, a scalar as a number. THE one numeric reading, shared like literalOf.
export function numbersOf(literal) {
    if (!Array.isArray(literal)) return null;
    const flat = literal.length === 1 && Array.isArray(literal[0]) ? literal[0] : literal;
    return flat.every((value) => typeof value === 'number') ? flat : null;
}

// ===========================================================================
// The first number of a property's literal, or FALLBACK: the reading of a uigridlayout's
// Padding, RowSpacing and ColumnSpacing, which the file may hold as a bare number.
export function numberPropOf(control, name, fallback) {
    const literal = literalOf(control, name);
    const numbers = numbersOf(literal);
    if (numbers !== null && numbers.length > 0) return numbers[0];
    if (typeof literal === 'number') return literal;
    return fallback;
}

// ===========================================================================
// A uigridlayout's Padding as the four edges [left, bottom, right, top] (M4b #15, design
// C3, clarified): a scalar number is four nonnegative copies; a numeric vector of EXACTLY
// four finite numbers is the four edges, each clamped nonnegative; every other shape - a
// vector of any other length, a nonfinite entry, a non-number - is four copies of the
// nonnegative FINITE fallback. THE one Padding reading: rectsOf's grid drawable frame and
// solveGrid's content box share it, so the two never drift.
export function paddingEdgesOf(control, fallback) {
    const base = typeof fallback === 'number' && Number.isFinite(fallback)
        ? Math.max(0, fallback) : 0;
    const literal = literalOf(control, 'Padding');
    const numbers = numbersOf(literal);
    if (typeof literal === 'number' && Number.isFinite(literal)) {
        const edge = Math.max(0, literal);
        return [edge, edge, edge, edge];
    }
    if (numbers !== null && numbers.length === 4
            && numbers.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        return numbers.map((value) => Math.max(0, value));
    }
    return [base, base, base, base];
}

// ===========================================================================
// SIZES = sizeList(MODEL, CONTROL, NAME) reads a grid size property - RowHeight,
// ColumnWidth - as the list of sizes the file holds, one entry per element, the last
// assignment to the property winning:
//
//   - a cell array ({80, 'fit'}) is read element by element: a number for a number, a string
//     for a quoted string, null for anything else (a variable, a call - the reader evaluates
//     nothing). A cell is the one MATLAB form that mixes sizes, and literalInfo reads a cell
//     of strings alone, so a mixed cell is never an owned literal: its statement stands in
//     MODEL's unowned list, and the value's text is what this function reads, element by
//     element, through literalInfo.
//   - a numeric vector or matrix ([80 90]) is its flat array of numbers.
//   - a bare literal (a number, or 'fit') is a list of one.
//   - a value that is not a literal is a list of one null: the grid's size is not known.
//
// null answers when no line of the file assigns NAME - not even an unowned one - so that the
// caller can fall back to the kind's default. The entries go to solveGrid as they are: a
// number is exact, 'fit' and '1x' are the words it knows, and anything else fails the grid.
//
// The statement is recognized by its shape - app.<CONTROL>.<NAME> = <value>; - and nothing
// of it is evaluated: the value's text goes through literalInfo, the pure reader. An owned
// literal and an unowned statement are compared by line, and the later line is the effective
// assignment, as the model's own rule goes. Errors: none.
export function sizeList(model, control, name) {
    let best = null;                         // { line, literal } or { line, valueText }
    // the creation line's own name-value pair is a binding of the name: a grid the file
    // sizes in its constructor (`uigridlayout(app.Fig, 'RowHeight', {25, 50})`) reads the
    // pair here, exactly where the splice writes it back
    if (Array.isArray(control.args)) {
        for (const arg of control.args) {
            if (arg.paired && arg.name === name) {
                const line = typeof control.createLine === 'number' ? control.createLine : 0;
                if (arg.isLiteral) best = { line, literal: arg.literal };
                else if (typeof arg.valueText === 'string') best = { line, valueText: arg.valueText };
            }
        }
    }
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) {
            best = { line: prop.line, literal: prop.literal };
        }
    }
    if (model !== null && typeof model === 'object' && Array.isArray(model.unowned)) {
        for (const entry of model.unowned) {
            if (entry.kind !== 'notLiteral') continue;
            // An entry whose control field names another control is that binding's line:
            // with the variable head, another binding of the same variable would text-match
            // here (g.RowHeight twice in one file). App-bound entries have no control field
            // and stay on the text match.
            if (typeof entry.control === 'string' && entry.control !== control.name) continue;
            const valueText = assignedValueText(entry.text, control.name, name);
            if (valueText === null) continue;
            const line = typeof entry.line === 'number' ? entry.line : 0;
            if (best === null || line > best.line) best = { line, valueText };
        }
    }
    if (best === null) return null;
    if (best.valueText !== undefined) {
        const text = best.valueText.trim();
        if (text.startsWith('{')) return isSingleOuterCell(text) ? cellSizes(text) : [null];
        // the ruled literal replication reads here too, so a direct creation pair and an
        // unowned assignment of repmat answer the same list the equivalent cell would
        const replicated = sizeListLiteral(text);
        if (replicated !== null) return replicated;
        const info = literalInfo(text);
        return info.isLiteral ? flatLiteral(info.value) : [null];
    }
    return flatLiteral(best.literal);
}

// ===========================================================================
// A literal as a list of one element, or its flat array of numbers - a matrix is an array of
// rows, and a one-row matrix's row is the size list.
function flatLiteral(value) {
    if (Array.isArray(value)) {
        return value.length === 1 && Array.isArray(value[0]) ? value[0] : value;
    }
    return [value];
}

// ===========================================================================
// The value's text of an unowned statement - <TOKEN>.<NAME> = <value>; - or null when the
// statement assigns something else. TOKEN is fileTokenOf's answer for the control: a local
// variable's own name (a synthetic control's line writes gMain.RowHeight, not app.$gMain),
// and app.Name for an app-bound control, the head the file has always written. The text may
// span lines; the semicolon is the file's. Exported beside sizeList: session.mjs's reading
// of a child's Layout.Row asks the same question of an unowned statement, and the one
// reading serves both.
//
// The match is string work, not a RegExp: the head must open at a statement's beginning
// (whitespace before it) and close at the assignment's equals sign, so that a longer property
// name (RowHeightTwo), a head quoted inside a value, and a head that is only a prefix all let
// the statement alone. No backslash pair is written in this file, which the guard reads like
// any other.
export function assignedValueText(text, controlName, name) {
    if (typeof text !== 'string') return null;
    const token = fileTokenOf(controlName);
    const head = (token !== '' ? token : 'app.' + controlName) + '.' + name;
    let at = text.indexOf(head);
    while (at !== -1) {
        const before = at === 0 ? '\n' : text[at - 1];
        const opens = before === ' ' || before === '\t' || before === '\n' || before === '\r';
        if (opens) {
            const rest = text.slice(at + head.length);
            let k = 0;
            while (k < rest.length && (rest[k] === ' ' || rest[k] === '\t')) k += 1;
            if (rest[k] === '=' && rest[k + 1] !== '=') {
                // the comment is not the value: a trailing `% note` rode along and made
                // every literal reader refuse, so the code part alone is judged
                let value = withoutSemicolon(codePartOf(rest.slice(k + 1)));
                if (value !== '') return value;
            }
        }
        at = text.indexOf(head, at + 1);
    }
    return null;
}

// ===========================================================================
// The elements of a cell's text, each through literalInfo: a number, a string, or null when
// the element is not a literal. An element that is itself a cell or a matrix comes back as
// its parsed value - it is none of the three a size can be, and solveGrid fails the grid.
//
// The split is the shared splitTopLevel of matlabLex.mjs, so the cell reads its quotes the
// way every other reader does: a quote that immediately follows a name is a transpose and not
// the start of a string - ruling 5's alignment, which makes {a', 'b'} two parts (a' the
// transpose, 'b' the string) where the old local scan read any quote as a string opener and
// answered one.
function isSingleOuterCell(trimmed) {
    if (typeof trimmed !== 'string' || trimmed.length < 2
            || trimmed[0] !== '{' || trimmed[trimmed.length - 1] !== '}') {
        return false;
    }
    let depth = 0;
    let inString = false;
    let close = -1;
    for (let k = 0; k < trimmed.length; ) {
        const [next, inStringNow, quoted] = stringStep(trimmed, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        if (trimmed[k] === '{') depth += 1;
        else if (trimmed[k] === '}') {
            depth -= 1;
            if (depth === 0) {
                close = k;
                break;
            }
        }
        k += 1;
    }
    return close === trimmed.length - 1;
}

function cellSizes(text) {
    const inner = text.slice(1, text.lastIndexOf('}'));
    const parts = splitTopLevel(inner);
    const sizes = [];
    for (const part of parts) {
        const trimmed = part.trim();
        if (trimmed === '') continue;            // a trailing comma holds no element
        const info = literalInfo(trimmed);
        sizes.push(info.isLiteral ? info.value : null);
    }
    return sizes.length > 0 ? sizes : [null];    // an empty cell is no size at all
}

// ===========================================================================
// SIZES = sizeListLiteral(TEXT) reads the text of a cell that mixes sizes - {25, '1x'} - the
// form a uigridlayout's RowHeight or ColumnWidth holds in the file, and answers the array of
// its elements: a number for every finite number, a string for every quoted string. null
// answers when TEXT is not such a cell - not a cell at all, a cell that never closes (no }
// anywhere in the text, so a malformed 'RowHeight = {25' is never read as a list), an element
// that is neither a finite number nor a string, an empty cell, or a cell of strings alone,
// which is the one form literalInfo already accepts and this function must not claim twice.
// The parser calls it only after literalInfo refused the text. Nothing is evaluated: the
// elements are read through cellSizes, the pure reader sizeList uses.
//
// The one literal replication is accepted besides (ruling Q5): repmat({SIZE}, 1, N) for ONE
// valid size - a finite number, or the quoted 'fit' or '1x' - and ONE positive integer N,
// answering N copies of it, the same flat list the equivalent cell literal holds. Every
// other repmat shape - another orientation, several replicated elements, a non-literal
// element or count - stays unowned: replicatedSizes refuses it, and the cell branch below
// refuses the text as before. No general function-call evaluator: this one grammar, read
// with the shared string and split helpers, is all there is.
export function sizeListLiteral(text) {
    if (typeof text !== 'string') return null;
    // The trailing comment is stripped string-aware (splitCode's cut: a % inside a string is
    // content, a quote after a name is a transpose), so a comment's braces have no lexical
    // role and a quoted % stays content. The comment alone is cut away; the cell's own text
    // stays raw for the value reader below.
    const trimmed = codePartOf(text).trim();
    const replicated = replicatedSizes(trimmed);
    if (replicated !== null) return replicated;
    if (trimmed === '' || trimmed[0] !== '{') return null;
    // Exactly ONE closed outer cell plus nothing but whitespace: the outer cell must close
    // at the last significant character. The brace scan rides the shared string stepper, so
    // a brace or a % inside a string is never a brace, and a second cell, a trailing
    // operator, an identifier or any other garbage never passes.
    let depth = 0;
    let close = -1;
    let quoteState = false;
    for (let k = 0; k < trimmed.length;) {
        const [next, inString, quoted] = stringStep(trimmed, k, quoteState);
        if (!quoted) {
            if (trimmed[k] === '{') depth += 1;
            else if (trimmed[k] === '}') {
                depth -= 1;
                if (depth === 0) {
                    close = k;
                    break;
                }
            }
        }
        quoteState = inString;
        // a character that is neither a quote nor inside a string answers the same index
        k = next === k ? k + 1 : next;
    }
    if (close !== trimmed.length - 1) return null;
    const sizes = cellSizes(trimmed);
    let number = false;
    for (const size of sizes) {
        if (typeof size === 'string') continue;
        if (typeof size === 'number' && Number.isFinite(size)) {
            number = true;
            continue;
        }
        return null;
    }
    return number ? sizes : null;
}

// ===========================================================================
// The list a ruled literal replication stands for: N copies of the one size. REPLICATED is
// the comment-stripped text. Exactly `repmat({SIZE}, 1, N)` - the call closes at the text's
// last character, the three arguments split at the top level, the middle argument is the
// one row, the count a literal positive integer, and the cell holds exactly one element
// that is a finite number, 'fit' or '1x' - answers an array of N copies. Every other shape
// answers null, and the cell reader judges the text as before.
function replicatedSizes(trimmed) {
    if (!trimmed.startsWith('repmat')) return null;
    let at = 'repmat'.length;
    while (at < trimmed.length && (trimmed[at] === ' ' || trimmed[at] === '\t')) at += 1;
    if (trimmed[at] !== '(') return null;
    // the call's own close, through the shared string stepper: a paren inside a string or
    // a nested cell is never the call's close
    let depth = 0;
    let close = -1;
    let quoteState = false;
    for (let k = at; k < trimmed.length;) {
        const [next, inString, quoted] = stringStep(trimmed, k, quoteState);
        if (!quoted) {
            if (trimmed[k] === '(') depth += 1;
            else if (trimmed[k] === ')') {
                depth -= 1;
                if (depth === 0) {
                    close = k;
                    break;
                }
            }
        }
        quoteState = inString;
        k = next === k ? k + 1 : next;
    }
    if (close !== trimmed.length - 1) return null;
    const parts = splitTopLevel(trimmed.slice(at + 1, close));
    if (parts.length !== 3) return null;
    if (parts[1].trim() !== '1') return null;      // one row: any other orientation is unowned
    const countInfo = literalInfo(parts[2].trim());
    const count = countInfo.isLiteral && typeof countInfo.value === 'number'
        ? countInfo.value
        : null;
    if (count === null || !Number.isInteger(count) || count < 1) return null;
    const cell = parts[0].trim();
    if (!isSingleOuterCell(cell)) return null;
    const sizes = cellSizes(cell);
    if (sizes.length !== 1) return null;
    const size = sizes[0];
    if (typeof size === 'number' && Number.isFinite(size)) {
        return Array.from({ length: count }, () => size);
    }
    if (size === 'fit' || size === '1x') {
        return Array.from({ length: count }, () => size);
    }
    return null;
}

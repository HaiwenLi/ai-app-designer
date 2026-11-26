// The rows of rectangles of an app, computed from the file: no node: import, no DOM - the
// same module runs in Node, in the server and in the page.
import { METRICS } from './metrics.mjs';

/**
 * ROWS = rectsOf(MODEL) turns the model that parseComponents read from an app file into the
 * rows of rectangles that v1's buildCanvas measured on live components - computed here from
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
 *   - no row for the figure, and no row for a control a uigridlayout places (a control with a
 *     literal Layout.Row or Layout.Column): its rectangle belongs to Task 34.
 *
 * A row holds name, parent, x, y, w, h and gridPlaced (false: a grid-placed control has no
 * row, and v1's table is what controlRects reads). parent is the parent control's name, '' for
 * a child of the figure - the model names the figure itself, rectsOf folds that name to '' -
 * and the tab group's name for a tab. The '$root' row's parent is ''.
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
 * See also controlRects, positionOf, METRICS, parseComponents.
 */
export function rectsOf(model) {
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
        if (control.gridPlaced) continue;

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
        w: group.w - 2 * METRICS.tabInset,
        h: group.h - (METRICS.tabStrip + METRICS.tabInset),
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
    if (control.type === 'uipanel' || control.type === 'uibuttongroup') {
        if (literalOf(control, 'BorderType') === 'none') return [0, 0, row.w, row.h];
        const title = literalOf(control, 'Title');
        if (typeof title === 'string' && title !== '') {
            return [border, border, row.w - 2 * border,
                row.h - (METRICS.panelTitleBand + border)];
        }
        return [border, border, row.w - 2 * border, row.h - 2 * border];
    }
    if (control.type === 'uitabgroup') return [0, 0, row.w, row.h - METRICS.tabStrip];
    if (control.type === 'uitab') return [0, 0, row.w, row.h];
    if (control.type === 'uigridlayout') {
        const padding = paddingOf(control);
        return [padding, padding, row.w - 2 * padding, row.h - 2 * padding];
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
// The effective literal value of a property: the last assignment when it is a literal, or null.
function literalOf(control, name) {
    let value = null;
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) value = prop.literal;
    }
    return value;
}

// ===========================================================================
// A numeric literal as an array of numbers: literalInfo gives a vector or a matrix as an
// array of rows, a scalar as a number.
function numbersOf(literal) {
    if (!Array.isArray(literal)) return null;
    const flat = literal.length === 1 && Array.isArray(literal[0]) ? literal[0] : literal;
    return flat.every((value) => typeof value === 'number') ? flat : null;
}

// ===========================================================================
// A uigridlayout's Padding, the first number of it, or METRICS.gridPadding.
function paddingOf(control) {
    const literal = literalOf(control, 'Padding');
    const numbers = numbersOf(literal);
    if (numbers !== null && numbers.length > 0) return numbers[0];
    if (typeof literal === 'number') return literal;
    return METRICS.gridPadding;
}

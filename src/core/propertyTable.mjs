/**
 * ROWS = propertyTable(CONTROLTYPE, ISGRIDPLACED, VARIANT?) returns one row per property the
 * inspector shows for a control of that kind.
 *
 * CONTROLTYPE is the model's spelling (`uifigure`, never `figure`). An unknown kind gives [].
 * When VARIANT is empty for a kind that has variants, the MATLAB default is filled in (`push` for
 * `uibutton`, `text` for `uieditfield`), never a union.
 *
 * Every row is { name, kind, values, editable, readOnlyReason } where kind is one of
 * 'number', 'text', 'textlist', 'bool', 'color', 'enum', 'callback', 'grid'.
 *
 * Deviations from v1 (uid.propertyTable):
 *   - struct rows became plain objects in an array; values is a string array (v1 cellstr).
 *   - asCharRow is asChar here: only a string is kept.
 *
 * See also makeOp.
 */
export function propertyTable(controlType, isGridPlaced, variant) {
    controlType = asChar(controlType);
    if (controlType === '') return [];

    if (isGridPlaced === undefined || isGridPlaced === null || isGridPlaced === '') {
        isGridPlaced = false;
    }
    let placed = false;
    if (typeof isGridPlaced === 'boolean') {
        placed = isGridPlaced;
    } else if (typeof isGridPlaced === 'number' && Number.isFinite(isGridPlaced)) {
        placed = isGridPlaced !== 0;
    }

    if (variant === undefined) variant = '';
    variant = asChar(variant);
    variant = resolveVariant(controlType, variant);

    const spec = rowsForKind(controlType, variant);
    if (spec.length === 0) return [];

    let rows = spec.slice();
    const cbs = callbacksFor(controlType, variant);
    for (const name of cbs) {
        rows.push(makeRow(name, 'callback', [], false, callbackReason()));
    }
    rows = applyGridFlag(rows, placed);
    return rows;
}

// ===========================================================================
function rowsForKind(controlType, variant) {
    const T = propertyData();
    const isKind = T.map((row) => row[0] === controlType);
    const names = [];
    for (let k = 0; k < T.length; k += 1) {
        if (isKind[k] && !names.includes(T[k][2])) names.push(T[k][2]);
    }

    const rows = [];
    for (const propName of names) {
        const indices = [];
        for (let k = 0; k < T.length; k += 1) {
            if (isKind[k] && T[k][2] === propName) indices.push(k);
        }
        let hit = -1;
        for (const q of indices) {
            if (T[q][1] !== '' && T[q][1] === variant) {
                hit = q;
                break;
            }
        }
        if (hit < 0) {
            for (const q of indices) {
                if (T[q][1] === '') {
                    hit = q;
                    break;
                }
            }
        }
        if (hit >= 0) {
            rows.push(makeRow(T[hit][2], T[hit][3], T[hit][4], T[hit][5], T[hit][6]));
        }
    }
    return rows;
}

// ===========================================================================
function callbacksFor(controlType, variant) {
    const T = callbackData();
    let hit = T.findIndex((row) => row[0] === controlType && row[1] === variant);
    if (hit < 0) {
        hit = T.findIndex((row) => row[0] === controlType && row[1] === '');
    }
    if (hit >= 0) return T[hit][2].slice();

    const cbs = [];
    for (const row of T) {
        if (row[0] === controlType) cbs.push(...row[2]);
    }
    return [...new Set(cbs)];
}

// ===========================================================================
function applyGridFlag(rows, isGridPlaced) {
    if (!isGridPlaced) return rows;
    const idx = rows.findIndex((row) => row.name === 'Position');
    if (idx < 0) return rows;
    const swap = [
        makeRow('Row', 'grid', [], false, gridReason()),
        makeRow('Column', 'grid', [], false, gridReason()),
    ];
    if (idx === 0) return [...swap, ...rows.slice(idx + 1)];
    if (idx === rows.length - 1) return [...rows.slice(0, idx), ...swap];
    return [...rows.slice(0, idx), ...swap, ...rows.slice(idx + 1)];
}

// ===========================================================================
function makeRow(name, kind, values, editable, reason) {
    return {
        name,
        kind,
        values: values.slice(),
        editable: Boolean(editable),
        readOnlyReason: reason,
    };
}

// ===========================================================================
function callbackReason() {
    return 'a callback is added with the Add callback button, which writes '
        + 'the binding line and an empty method; it is not edited here';
}

function styleReason() {
    return 'the style is fixed when the button is created; a uibutton on '
        + 'R2021b has no Style property, so the value comes from the creation '
        + 'line and is never set';
}

function gridReason() {
    return 'the control is placed by a grid, and editing the grid is not part of version 1';
}

// The read-only reasons of the ten new kinds: values the page cannot commit from the page's
// editors, as design 14 leaves the exact property list to the builder.
function imageReason() {
    return 'the source names an image file on disk; the page does not serve the file, '
        + 'so the line is read-only';
}

function vectorReason() {
    return 'the value is a two-number vector, and the page edits one number per row, '
        + 'so the line is read-only';
}

function datetimeReason() {
    return 'the value is a datetime, and the page does not write datetime literals, '
        + 'so the line is read-only';
}

function tableDataReason() {
    return 'the data is a matrix or a cell of values, and the page does not edit a table '
        + 'array, so the line is read-only';
}

// ===========================================================================
function resolveVariant(controlType, v) {
    if (v !== '') return v;
    switch (controlType) {
        case 'uibutton':
            return 'push';
        case 'uieditfield':
            return 'text';
        // The ten of the last slice (Task 33): the defaults R2021b has. A knob is continuous
        // or discrete, a gauge circular, linear, ninetydegree or semicircular; their tables
        // are variant-less and hold for every style. A uiswitch has style variants on R2021b
        // too, but the words of the release were not pinned, so its default alone is recorded.
        case 'uiknob':
            return 'continuous';
        case 'uigauge':
            return 'circular';
        default:
            return '';
    }
}

function asChar(text) {
    return typeof text === 'string' ? text : '';
}

// ===========================================================================
function propertyData() {
    const onOff = ['true', 'false'];
    return [
        ['uilabel', '', 'Text', 'text', [], true, ''],
        ['uilabel', '', 'Interpreter', 'enum', ['none', 'tex', 'latex'], true, ''],
        ['uilabel', '', 'FontSize', 'number', [], true, ''],
        ['uilabel', '', 'FontWeight', 'enum', ['normal', 'bold'], true, ''],
        ['uilabel', '', 'FontColor', 'color', [], true, ''],
        ['uilabel', '', 'BackgroundColor', 'color', [], true, ''],
        ['uilabel', '', 'HorizontalAlignment', 'enum', ['left', 'center', 'right'], true, ''],
        ['uilabel', '', 'Tooltip', 'text', [], true, ''],
        ['uilabel', '', 'Position', 'number', [], true, ''],
        ['uilabel', '', 'Visible', 'bool', onOff, true, ''],
        ['uibutton', '', 'Style', 'enum', ['push', 'state'], false, styleReason()],
        ['uibutton', '', 'Text', 'text', [], true, ''],
        ['uibutton', '', 'FontSize', 'number', [], true, ''],
        ['uibutton', '', 'FontWeight', 'enum', ['normal', 'bold'], true, ''],
        ['uibutton', '', 'FontColor', 'color', [], true, ''],
        ['uibutton', '', 'BackgroundColor', 'color', [], true, ''],
        ['uibutton', '', 'Tooltip', 'text', [], true, ''],
        ['uibutton', '', 'Position', 'number', [], true, ''],
        ['uibutton', '', 'Visible', 'bool', onOff, true, ''],
        ['uibutton', 'state', 'Value', 'bool', onOff, true, ''],
        ['uitextarea', '', 'Value', 'textlist', [], true, ''],
        ['uitextarea', '', 'Editable', 'bool', onOff, true, ''],
        ['uitextarea', '', 'Placeholder', 'text', [], true, ''],
        ['uitextarea', '', 'FontSize', 'number', [], true, ''],
        ['uitextarea', '', 'Position', 'number', [], true, ''],
        ['uitextarea', '', 'Visible', 'bool', onOff, true, ''],
        ['uiaxes', '', 'Position', 'number', [], true, ''],
        ['uiaxes', '', 'Visible', 'bool', onOff, true, ''],
        ['uieditfield', '', 'Value', 'text', [], true, ''],
        ['uieditfield', 'numeric', 'Value', 'number', [], true, ''],
        ['uieditfield', '', 'Editable', 'bool', onOff, true, ''],
        ['uieditfield', 'text', 'Placeholder', 'text', [], true, ''],
        ['uieditfield', '', 'FontSize', 'number', [], true, ''],
        ['uieditfield', '', 'HorizontalAlignment', 'enum', ['left', 'center', 'right'], true, ''],
        ['uieditfield', '', 'Position', 'number', [], true, ''],
        ['uieditfield', '', 'Visible', 'bool', onOff, true, ''],
        ['uidropdown', '', 'Value', 'text', [], true, ''],
        ['uidropdown', '', 'Items', 'textlist', [], true, ''],
        ['uidropdown', '', 'Editable', 'bool', onOff, true, ''],
        ['uidropdown', '', 'FontSize', 'number', [], true, ''],
        ['uidropdown', '', 'Position', 'number', [], true, ''],
        ['uidropdown', '', 'Visible', 'bool', onOff, true, ''],
        ['uitab', '', 'Title', 'text', [], true, ''],
        ['uitab', '', 'Position', 'number', [], false,
            'the tab group places its tabs: R2021b refuses a Position on a tab, and the file writes none'],
        ['uicheckbox', '', 'Text', 'text', [], true, ''],
        ['uicheckbox', '', 'Value', 'bool', onOff, true, ''],
        ['uicheckbox', '', 'FontSize', 'number', [], true, ''],
        ['uicheckbox', '', 'Position', 'number', [], true, ''],
        ['uicheckbox', '', 'Visible', 'bool', onOff, true, ''],
        ['uipanel', '', 'Title', 'text', [], true, ''],
        ['uipanel', '', 'FontWeight', 'enum', ['normal', 'bold', 'light', 'demi'], true, ''],
        ['uipanel', '', 'BackgroundColor', 'color', [], true, ''],
        ['uipanel', '', 'Scrollable', 'bool', onOff, true, ''],
        ['uipanel', '', 'Position', 'number', [], true, ''],
        ['uipanel', '', 'Visible', 'bool', onOff, true, ''],
        ['uitabgroup', '', 'Position', 'number', [], true, ''],
        ['uilistbox', '', 'Value', 'text', [], true, ''],
        ['uilistbox', '', 'Items', 'textlist', [], true, ''],
        ['uilistbox', '', 'Multiselect', 'bool', onOff, true, ''],
        ['uilistbox', '', 'FontSize', 'number', [], true, ''],
        ['uilistbox', '', 'Position', 'number', [], true, ''],
        ['uilistbox', '', 'Visible', 'bool', onOff, true, ''],
        ['uifigure', '', 'Name', 'text', [], true, ''],
        ['uifigure', '', 'Position', 'number', [], true, ''],
        ['uifigure', '', 'Visible', 'bool', onOff, true, ''],
        ['uigridlayout', '', 'RowHeight', 'textlist', [], true, ''],
        ['uigridlayout', '', 'ColumnWidth', 'textlist', [], true, ''],
        // The ten kinds of the last slice (Task 33). Their property lists are the builder's
        // (design 14), with every property on R2021b; a value the page cannot commit is
        // editable: false with the reason.
        ['uiimage', '', 'ImageSource', 'text', [], false, imageReason()],
        ['uiimage', '', 'ScaleMethod', 'enum',
            ['fit', 'fill', 'none', 'scaledown', 'scaleup', 'stretch'], true, ''],
        ['uiimage', '', 'HorizontalAlignment', 'enum', ['left', 'center', 'right'], true, ''],
        ['uiimage', '', 'VerticalAlignment', 'enum', ['top', 'center', 'bottom'], true, ''],
        ['uiimage', '', 'BackgroundColor', 'color', [], true, ''],
        ['uiimage', '', 'Position', 'number', [], true, ''],
        ['uiimage', '', 'Visible', 'bool', onOff, true, ''],
        ['uihyperlink', '', 'Text', 'text', [], true, ''],
        ['uihyperlink', '', 'URL', 'text', [], true, ''],
        ['uihyperlink', '', 'FontSize', 'number', [], true, ''],
        ['uihyperlink', '', 'FontColor', 'color', [], true, ''],
        ['uihyperlink', '', 'Position', 'number', [], true, ''],
        ['uihyperlink', '', 'Visible', 'bool', onOff, true, ''],
        ['uispinner', '', 'Value', 'number', [], true, ''],
        ['uispinner', '', 'Limits', 'number', [], false, vectorReason()],
        ['uispinner', '', 'Step', 'number', [], true, ''],
        ['uispinner', '', 'ValueDisplayFormat', 'text', [], true, ''],
        ['uispinner', '', 'FontSize', 'number', [], true, ''],
        ['uispinner', '', 'FontColor', 'color', [], true, ''],
        ['uispinner', '', 'Position', 'number', [], true, ''],
        ['uispinner', '', 'Visible', 'bool', onOff, true, ''],
        // A switch's Value is an element of its Items, and the default Items are {'Off','On'},
        // so the value is a word, not a logical: the row takes any word the file writes.
        ['uiswitch', '', 'Value', 'text', [], true, ''],
        ['uiswitch', '', 'Items', 'textlist', [], true, ''],
        ['uiswitch', '', 'Position', 'number', [], true, ''],
        ['uiswitch', '', 'Visible', 'bool', onOff, true, ''],
        ['uidatepicker', '', 'Value', 'text', [], false, datetimeReason()],
        ['uidatepicker', '', 'DisplayFormat', 'text', [], true, ''],
        ['uidatepicker', '', 'Placeholder', 'text', [], true, ''],
        ['uidatepicker', '', 'FontSize', 'number', [], true, ''],
        ['uidatepicker', '', 'Position', 'number', [], true, ''],
        ['uidatepicker', '', 'Visible', 'bool', onOff, true, ''],
        ['uitable', '', 'Data', 'textlist', [], false, tableDataReason()],
        ['uitable', '', 'ColumnName', 'textlist', [], true, ''],
        ['uitable', '', 'RowName', 'textlist', [], true, ''],
        ['uitable', '', 'ColumnFormat', 'textlist', [], true, ''],
        ['uitable', '', 'Position', 'number', [], true, ''],
        ['uitable', '', 'Visible', 'bool', onOff, true, ''],
        ['uitree', '', 'Multiselect', 'bool', onOff, true, ''],
        ['uitree', '', 'Position', 'number', [], true, ''],
        ['uitree', '', 'Visible', 'bool', onOff, true, ''],
        ['uilamp', '', 'Color', 'color', [], true, ''],
        ['uilamp', '', 'Position', 'number', [], true, ''],
        ['uilamp', '', 'Visible', 'bool', onOff, true, ''],
        ['uigauge', '', 'Value', 'number', [], true, ''],
        ['uigauge', '', 'Limits', 'number', [], false, vectorReason()],
        ['uigauge', '', 'Position', 'number', [], true, ''],
        ['uigauge', '', 'Visible', 'bool', onOff, true, ''],
        ['uiknob', '', 'Value', 'number', [], true, ''],
        ['uiknob', '', 'Limits', 'number', [], false, vectorReason()],
        ['uiknob', '', 'Position', 'number', [], true, ''],
        ['uiknob', '', 'Visible', 'bool', onOff, true, ''],
    ];
}

// ===========================================================================
function callbackData() {
    return [
        ['uilabel', '', []],
        ['uibutton', 'push', ['ButtonPushedFcn']],
        ['uibutton', 'state', ['ValueChangedFcn']],
        ['uitextarea', '', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uiaxes', '', ['ButtonDownFcn']],
        ['uieditfield', 'text', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uieditfield', 'numeric', ['ValueChangedFcn']],
        ['uidropdown', '', ['ValueChangedFcn']],
        ['uitab', '', ['ButtonDownFcn', 'SizeChangedFcn']],
        ['uicheckbox', '', ['ValueChangedFcn']],
        ['uipanel', '', ['ButtonDownFcn', 'SizeChangedFcn']],
        ['uitabgroup', '', ['ButtonDownFcn', 'SelectionChangedFcn', 'SizeChangedFcn']],
        ['uigridlayout', '', []],
        ['uilistbox', '', ['ValueChangedFcn']],
        // The ten kinds of the last slice (Task 33), as R2021b has them: a lamp has no
        // callback, and the tree's three are the node selection and expand/collapse pair.
        ['uiimage', '', ['ImageClickedFcn']],
        ['uihyperlink', '', ['HyperlinkClickedFcn']],
        ['uispinner', '', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uiswitch', '', ['ValueChangedFcn']],
        ['uidatepicker', '', ['ValueChangedFcn']],
        ['uitable', '', ['CellEditCallback', 'CellSelectionCallback']],
        ['uitree', '', ['SelectionChangedFcn', 'NodeExpandedFcn', 'NodeCollapsedFcn']],
        ['uilamp', '', []],
        ['uigauge', '', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uiknob', '', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uifigure', '', [
            'ButtonDownFcn', 'SizeChangedFcn',
            'WindowButtonDownFcn', 'WindowButtonUpFcn',
            'WindowButtonMotionFcn', 'WindowKeyPressFcn',
            'WindowKeyReleaseFcn', 'WindowScrollWheelFcn',
        ]],
    ];
}
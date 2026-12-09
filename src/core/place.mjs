// The pure core of placing a control (Task 37): no node: import, no DOM, no file is written, and
// nothing of a file's text is ever evaluated. The drop gesture of the page (Dispatch 37b) calls
// makeAddControl and gets back one pending operation; at Save, applyOps applies it as two
// insertions in the file.

import { KINDS } from './kinds.mjs';
import { rectsOf, positionOf } from './rectsOf.mjs';
import { controlRects } from './controlRects.mjs';
import { propertyTable } from './propertyTable.mjs';
import { drawableAreaOf, drawableOriginOf } from './drawable.mjs';
import { codePartOf, commentStart, isCommentLine, blockMarkerOf, blockStep, splitCode } from './matlabLex.mjs';
import { isBlockOpener, tokensOf } from './matlabTokens.mjs';
import { isAnonymousName, internalRefusalOf } from './anonymousControls.mjs';
import { MATLAB_KEYWORDS } from './callbackMethodName.mjs';

// A parent whose drawable area is under this many pixels in a direction refuses the drop
// (the shelved design's rule of 7.2: too small to hold a 20 px control).
const MIN_DRAWABLE = 20;

/**
 * The placeable leaves of the palette, one row per kind and variant the drop may create. A leaf
 * is placeable when its inspector table is not empty and its typed declaration class - the
 * class MATLAB enforces on the property declaration, a wrong one passing checkcode and failing
 * only when the app runs - is pinned: by a committed fixture, or by a row the owner approved
 * and the plan records, each such class verified against the release's own documentation
 * before the ruling (2026-11-29; Decision K's substance holds - never an unverified class).
 * Every row's pinnedAt names its pin - the fixture's file and line, or the owner-approved
 * date - and the class is never another value:
 *
 *   type           variant  class                              base         pinned at
 *   uibutton       push     matlab.ui.control.Button           Button       tests/fixtures/AApp.m:15
 *   uibutton       state    matlab.ui.control.StateButton      StateButton  tests/fixtures/AApp.m:69
 *   uilabel        -        matlab.ui.control.Label            Label        tests/fixtures/AApp.m:13
 *   uieditfield    text     matlab.ui.control.TextEditField    EditField    tests/fixtures/AApp.m:14
 *   uieditfield    numeric  matlab.ui.control.NumericEditField EditField    tests/fixtures/AApp.m:27
 *   uidropdown     -        matlab.ui.control.DropDown         DropDown     tests/fixtures/AApp.m:67
 *   uicheckbox     -        matlab.ui.control.CheckBox         CheckBox     tests/fixtures/AApp.m:65
 *   uitextarea     -        matlab.ui.control.TextArea         TextArea     tests/fixtures/AApp.m:96
 *   uipanel        -        matlab.ui.container.Panel          Panel        tests/fixtures/AApp.m:23
 *   uitabgroup     -        matlab.ui.container.TabGroup       TabGroup     tests/fixtures/AApp.m:11
 *   uiaxes         -        matlab.ui.control.UIAxes           UIAxes       tests/fixtures/AApp.m:94
 *   uiradiobutton  -        matlab.ui.control.RadioButton      RadioButton  tests/fixtures/AApp.m:20
 *   uibuttongroup  -        matlab.ui.container.ButtonGroup    ButtonGroup  tests/fixtures/AApp.m:19
 *   uislider       -        matlab.ui.control.Slider           Slider       tests/fixtures/AApp.m:91
 *   uilistbox      -        matlab.ui.control.ListBox          ListBox      owner-approved 2026-11-29
 *   uiimage        -        matlab.ui.control.Image            Image        owner-approved 2026-11-29
 *   uihyperlink    -        matlab.ui.control.Hyperlink        Hyperlink    owner-approved 2026-11-29
 *   uispinner      -        matlab.ui.control.Spinner          Spinner      owner-approved 2026-11-29
 *   uiswitch       -        matlab.ui.control.Switch           Switch       owner-approved 2026-11-29
 *   uidatepicker   -        matlab.ui.control.DatePicker       DatePicker   owner-approved 2026-11-29
 *   uitable        -        matlab.ui.control.Table            Table        owner-approved 2026-11-29
 *   uitree         -        matlab.ui.container.Tree           Tree         owner-approved 2026-11-29
 *   uilamp         -        matlab.ui.control.Lamp             Lamp         owner-approved 2026-11-29
 *   uigauge        -        matlab.ui.control.Gauge            Gauge        owner-approved 2026-11-29
 *   uiknob         -        matlab.ui.control.Knob             Knob         owner-approved 2026-11-29
 *
 * arg is the extra positional argument the creation line carries ('State' and 'numeric', the
 * words the release takes; the other kinds create from the parent alone). textProp and
 * textValue are the default text the block of the operation writes - a kind whose identity is
 * its text - where the table has one ('Button', 'State Button', 'Label', 'CheckBox', the
 * hyperlink's 'Hyperlink', and the tab's 'Tab'; a uitab has no Text property, its text is its
 * Title). The tab of a new Tab Group is its own row: a tab group is one operation with two
 * components, the group and its tab.
 *
 * Not placeable, and answered with null: uigridlayout alone among the leaves (a grid is never
 * a parent, and a grid the tool placed would leave its children unsolved and undraggable),
 * and the uifigure (it is the root itself). The refusal wording is the page's concern. The
 * three of the owner's first amendment (2026-11-29, Task 41) - uiradiobutton, uibuttongroup
 * and uislider - left this list when their inspector tables stopped being empty; the eleven of
 * the second (2026-11-29, Task 42) joined when the owner approved their classes, so 25 of the
 * 26 leaves place today and only the grid refuses.
 */
const PLACEABLE = [
    Object.freeze({
        type: 'uibutton', variant: 'push', class: 'matlab.ui.control.Button',
        base: 'Button', arg: '', textProp: 'Text', textValue: "'Button'",
        pinnedAt: 'AApp.m:15',
    }),
    Object.freeze({
        type: 'uibutton', variant: 'state', class: 'matlab.ui.control.StateButton',
        base: 'StateButton', arg: "'State'", textProp: 'Text', textValue: "'State Button'",
        pinnedAt: 'AApp.m:69',
    }),
    Object.freeze({
        type: 'uilabel', variant: '', class: 'matlab.ui.control.Label',
        base: 'Label', arg: '', textProp: 'Text', textValue: "'Label'",
        pinnedAt: 'AApp.m:13',
    }),
    Object.freeze({
        type: 'uieditfield', variant: 'text', class: 'matlab.ui.control.TextEditField',
        base: 'EditField', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:14',
    }),
    Object.freeze({
        type: 'uieditfield', variant: 'numeric', class: 'matlab.ui.control.NumericEditField',
        base: 'EditField', arg: "'numeric'", textProp: '', textValue: '',
        pinnedAt: 'AApp.m:27',
    }),
    Object.freeze({
        type: 'uidropdown', variant: '', class: 'matlab.ui.control.DropDown',
        base: 'DropDown', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:67',
    }),
    Object.freeze({
        type: 'uicheckbox', variant: '', class: 'matlab.ui.control.CheckBox',
        base: 'CheckBox', arg: '', textProp: 'Text', textValue: "'CheckBox'",
        pinnedAt: 'AApp.m:65',
    }),
    Object.freeze({
        type: 'uitextarea', variant: '', class: 'matlab.ui.control.TextArea',
        base: 'TextArea', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:96',
    }),
    Object.freeze({
        type: 'uipanel', variant: '', class: 'matlab.ui.container.Panel',
        base: 'Panel', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:23',
    }),
    Object.freeze({
        type: 'uitabgroup', variant: '', class: 'matlab.ui.container.TabGroup',
        base: 'TabGroup', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:11',
        tab: Object.freeze({
            type: 'uitab', variant: '', class: 'matlab.ui.container.Tab',
            base: 'Tab', arg: '', textProp: 'Title', textValue: "'Tab'",
            pinnedAt: 'AApp.m:12',
        }),
    }),
    Object.freeze({
        type: 'uiaxes', variant: '', class: 'matlab.ui.control.UIAxes',
        base: 'UIAxes', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:94',
    }),
    // The three of the owner's amendment (2026-11-29, Task 41): their inspector tables are
    // no longer empty, and their classes were already pinned by the fixture lines above.
    Object.freeze({
        type: 'uiradiobutton', variant: '', class: 'matlab.ui.control.RadioButton',
        base: 'RadioButton', arg: '', textProp: 'Text', textValue: "'Radio Button'",
        pinnedAt: 'AApp.m:20',
    }),
    Object.freeze({
        type: 'uibuttongroup', variant: '', class: 'matlab.ui.container.ButtonGroup',
        base: 'ButtonGroup', arg: '', textProp: 'Title', textValue: "'Button Group'",
        pinnedAt: 'AApp.m:19',
    }),
    Object.freeze({
        type: 'uislider', variant: '', class: 'matlab.ui.control.Slider',
        base: 'Slider', arg: '', textProp: '', textValue: '',
        pinnedAt: 'AApp.m:91',
    }),
    // The eleven of the owner's second amendment (2026-11-29, Task 42): each class verified
    // against the release's documentation and App Designer's generated code before he ruled,
    // and the plan entry of 2026-11-29 is the citation - no fixture line exists for these.
    // uiswitch is the default creation (the style words stay unpinned - Task 33's one-variant
    // table stands); uitree is the container namespace, both sources agreeing; uigauge is the
    // default circular style; uiknob the default continuous.
    Object.freeze({
        type: 'uilistbox', variant: '', class: 'matlab.ui.control.ListBox',
        base: 'ListBox', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uiimage', variant: '', class: 'matlab.ui.control.Image',
        base: 'Image', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uihyperlink', variant: '', class: 'matlab.ui.control.Hyperlink',
        base: 'Hyperlink', arg: '', textProp: 'Text', textValue: "'Hyperlink'",
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uispinner', variant: '', class: 'matlab.ui.control.Spinner',
        base: 'Spinner', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uiswitch', variant: '', class: 'matlab.ui.control.Switch',
        base: 'Switch', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uidatepicker', variant: '', class: 'matlab.ui.control.DatePicker',
        base: 'DatePicker', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uitable', variant: '', class: 'matlab.ui.control.Table',
        base: 'Table', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uitree', variant: '', class: 'matlab.ui.container.Tree',
        base: 'Tree', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uilamp', variant: '', class: 'matlab.ui.control.Lamp',
        base: 'Lamp', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uigauge', variant: '', class: 'matlab.ui.control.Gauge',
        base: 'Gauge', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
    Object.freeze({
        type: 'uiknob', variant: '', class: 'matlab.ui.control.Knob',
        base: 'Knob', arg: '', textProp: '', textValue: '',
        pinnedAt: 'owner-approved 2026-11-29',
    }),
].map((row) => Object.freeze(row));

/**
 * ROW = placeableOf(TYPE, VARIANT?) answers the placeable row of the kind TYPE and variant
 * VARIANT, or null when the drop may not create it. A missing or empty VARIANT is the kind's
 * own default ('push' for a uibutton, 'text' for a uieditfield), as resolveVariant reads the
 * creation args. A row whose inspector table is empty is not placeable, whatever its class.
 */
export function placeableOf(type, variant) {
    if (typeof type !== 'string' || type === '') return null;
    if (typeof variant !== 'string') variant = '';
    if (variant === '') {
        if (type === 'uibutton') variant = 'push';
        else if (type === 'uieditfield') variant = 'text';
    }
    const row = PLACEABLE.find((entry) => entry.type === type && entry.variant === variant);
    if (row === undefined) return null;
    if (propertyTable(type, false, variant).length === 0) return null;
    return row;
}

/**
 * [OP, REASON] = makeAddControl(MODEL, REQUEST) plans one pending operation that creates a
 * control of the kind REQUEST names. REQUEST holds TYPE, VARIANT, PARENT and POINT: PARENT is a
 * control name or '' for the figure, POINT is the drop point in the root's file frame [x y],
 * y up. OP is
 *
 *   { kind: 'addControl', parent, position: [x y w h],
 *     components: [{ name, type, variant, props: [{ name, value }] }] }
 *
 * PARENT is '' or '$root' for the figure, a control name otherwise. POSITION is the rectangle
 * of the first component in the parent's frame - the frame the file's Position lines are
 * measured from - and PROPS are the literal texts as the inspector writes them ('Button' with
 * the quotes), the Position excluded (it is POSITION). A Tab Group is one operation with two
 * components, the group and its tab; POSITION is the group's.
 *
 * The rectangle is the kind's default size (KINDS' size, metrics.mjs) centred on the point,
 * shrunk on an axis only where the parent's drawable size in that axis is smaller, then moved,
 * until it lies inside the parent's drawable area; a parent whose drawable area is under 20 px
 * in a direction refuses the drop. A parent that is not there, or that is not a container
 * which positions its children by pixels - a uipanel or a uitab - refuses too. A local
 * ('$'-prefixed) parent refuses before any of that (Task 5): parentUnderPointer may answer a
 * synthetic name, and nothing is planned or written for it.
 *
 * The names follow 7.4: a base per kind, then _2, _3 and so on. A candidate is refused when it
 * is already a control name of the model, a declared property in any properties block, a
 * method of the class, or appears anywhere in the file as app.<Name> - unowned code included.
 * The two names of a Tab Group are chosen together in one index: a clash on either refuses
 * both, and the next index is tried for the pair.
 *
 * REASON is '' when the operation was made, and an English sentence otherwise (the page maps
 * the reasons to Chinese, as makeOp's reasons are); OP is then null. The operation is plain
 * JSON-able: it survives a JSON round-trip unchanged.
 *
 * Errors:
 *   BadModel  the argument is not the model parseComponents answered (rectsOf refuses it).
 *
 * See also placeableOf, parentUnderPointer, applyOps, KINDS.
 */
export function makeAddControl(model, request) {
    const ask = request === null || typeof request !== 'object' ? {} : request;
    const type = typeof ask.type === 'string' ? ask.type : '';
    const variant = typeof ask.variant === 'string' ? ask.variant : '';
    const parentName = typeof ask.parent === 'string' ? ask.parent : '';
    const point = Array.isArray(ask.point) ? ask.point : null;
    const refuse = (reason) => [null, reason];

    // a local ('$'-prefixed) parent refuses before any other refusal (Task 5): a synthetic
    // uipanel or uitab under the pointer names the file's own variable, and no new control is
    // placed in it ('$root' is the figure's other spelling, never a local container). An
    // anonymous parent refuses before that check (Task C, ruling Q5): its own sentence, never
    // the misleading local-container one.
    if (parentName !== '' && parentName !== '$root' && isAnonymousName(parentName)) {
        return refuse(`the parent ${parentName} is anonymous, so a new control cannot be placed in it`);
    }
    // an internal factory parent refuses before the local check (the factory-DISPLAY
    // slice, ruling Q6, the add-child arm): a drop into a projected subtree plans nothing
    // and says the reserved identity's own sentence, never the local-container words
    if (parentName !== '' && parentName !== '$root' && Array.isArray(model?.controls)) {
        const parentControl = model.controls.find((entry) => entry.name === parentName);
        const internal = internalRefusalOf(parentName, parentControl);
        if (internal !== '') return refuse(internal);
    }
    if (parentName !== '' && parentName !== '$root' && parentName.startsWith('$')) {
        return refuse(`the parent ${parentName} is a local container, so a new control cannot be placed in it`);
    }

    const row = placeableOf(type, variant);
    if (row === null) {
        return refuse(variant === ''
            ? `a ${type} is not placeable, so the drop is refused`
            : `a ${type} of style ${variant} is not placeable, so the drop is refused`);
    }
    if (point === null || point.length !== 2
            || !point.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        return refuse('the drop point is not two numbers in the file frame, so the drop is refused');
    }

    // the parent, and its drawable area, absolute in app-root pixels
    const absolute = controlRects(rectsOf(model));
    const isRoot = parentName === '' || parentName === '$root';
    let draw = null;
    let drawLabel = '';
    if (isRoot) {
        draw = drawableAreaOf(absolute.find((entry) => entry.name === '$root'));
        drawLabel = 'the app root';
    } else {
        const control = model.controls.find((entry) => entry.name === parentName);
        if (control === undefined) {
            return refuse(`the file has no control ${parentName} to place the control in, so the drop is refused`);
        }
        if (control.type !== 'uipanel' && control.type !== 'uitab') {
            return refuse(`the parent ${parentName} is not a container that positions its children by pixels, so the drop is refused`);
        }
        draw = drawableAreaOf(absolute.find((entry) => entry.name === parentName));
        drawLabel = parentName;
    }
    if (draw === null) {
        return refuse(`the parent ${isRoot ? 'the app root' : parentName} has no drawable area in the file, so the drop is refused`);
    }
    if (draw.w < MIN_DRAWABLE || draw.h < MIN_DRAWABLE) {
        return refuse(`the drawable area of ${drawLabel} is under ${MIN_DRAWABLE} px in one direction, so the drop is refused`);
    }

    // the names, chosen together on one index
    const names = freeNames(row, model);
    if (names === null) {
        return refuse('every candidate name is taken in the file, so the drop is refused');
    }

    // the rectangle: the kind's default size, shrunk on the smaller axis, moved inside
    const size = KINDS[type].size;
    const w = Math.min(size[0], draw.w);
    const h = Math.min(size[1], draw.h);
    const x = Math.round(Math.max(draw.x, Math.min(point[0] - w / 2, draw.x + draw.w - w)));
    const y = Math.round(Math.max(draw.y, Math.min(point[1] - h / 2, draw.y + draw.h - h)));

    const components = [{
        name: names[0],
        type: row.type,
        variant: row.variant,
        props: row.textProp === ''
            ? []
            : [{ name: row.textProp, value: row.textValue }],
    }];
    if (row.tab !== undefined) {
        components.push({
            name: names[1],
            type: row.tab.type,
            variant: row.tab.variant,
            props: [{ name: row.tab.textProp, value: row.tab.textValue }],
        });
    }

    const op = {
        kind: 'addControl',
        parent: isRoot ? '' : parentName,
        position: [x - draw.x, y - draw.y, w, h],
        components,
    };
    return [op, ''];
}

/**
 * NAME = parentUnderPointer(ROWS, HITNAME) answers the parent the rule of 7.3 names
 * for a hit: the uipanel under the pointer; a tab, or anything that lies on a tab, the tab
 * showing there; otherwise the nearest uipanel or tab among the ancestors of what was hit
 * (a tab ancestor answering the tab its group shows - a button group and a tab group hold
 * no pixel frame of their own, so the walk passes them); otherwise the figure. Never a
 * uigridlayout, never a control that is not a container.
 *
 * ROWS are the model's controls - each row carries name, type and parent (rectsOf's rows carry
 * no kind, so the caller passes the controls). The rule reads only the control graph: no
 * absolute rect is consulted, so the caller passes nothing beside the rows. A tab row may
 * carry shown: true; the tab showing in a group is the shown one, else the group's first tab
 * in file order - the caller that knows the owner's pick sets the flag, the core never reads
 * the file for it.
 *
 * The answer is a control name, or '$root' for the figure (makeAddControl takes '' or '$root').
 * A hit the rows do not name - the pointer over the background - answers the figure.
 */
export function parentUnderPointer(rows, hitName) {
    if (!Array.isArray(rows)) return '$root';
    const hit = typeof hitName === 'string' && hitName !== '' && hitName !== '$root'
        ? rows.find((row) => row.name === hitName)
        : undefined;
    if (hit === undefined) return '$root';
    if (hit.type === 'uipanel') return hit.name;

    // the tab a group shows: the shown flag of the caller's pick, else the first tab
    const showingTabOf = (groupName) => {
        const tabs = rows.filter((row) => row.type === 'uitab' && row.parent === groupName);
        if (tabs.length === 0) return '';
        const shown = tabs.find((tab) => tab.shown === true);
        return (shown ?? tabs[0]).name;
    };

    if (hit.type === 'uitab') return showingTabOf(hit.parent) || '$root';
    const parentRow = rows.find((row) => row.name === hit.parent);
    if (parentRow !== undefined && parentRow.type === 'uitab') {
        return showingTabOf(parentRow.parent) || '$root';
    }

    // the nearest pixel container among the ancestors of what was hit: a uipanel
    // directly, a tab as the tab its group shows. A button group and a tab group hold
    // no pixel frame of their own, so the walk passes them - a group hosted on a tab
    // answers that tab, never the figure around it (the tab axis of the rule, without
    // which a child of such a group resolves every in-tab drop to the app root).
    const seen = new Set([hit.name]);
    let row = parentRow;
    while (row !== undefined && !seen.has(row.name)) {
        seen.add(row.name);
        if (row.type === 'uipanel') return row.name;
        if (row.type === 'uitab') return showingTabOf(row.parent) || '$root';
        row = rows.find((entry) => entry.name === row.parent);
    }
    return '$root';
}

/**
 * ANCHORS = findAddControlAnchors(LINES, METHODS) finds the two anchors the addControl
 * operation inserts at, on the lines as they stand now - never line numbers stored in the
 * operation - or null when the file refuses the operation.
 *
 * ANCHORS.PROPERTIES is the last line of the properties (Access = public) block that holds the
 * file's component declarations: the last declaration line, where the declaration(s) are
 * inserted. ANCHORS.COMPONENTS is the last line of the block of the component the file creates
 * last, the figure not counted, where a blank line and the new block are inserted. A
 * component's block is its creation comment, its creation line, and the lines that follow up
 * to the next component's creation comment or creation line, a line that assigns a property of
 * the figure, or the end of the method; a line that is not the component's own assignment ends
 * the block, so an unowned statement after the last block is not part of it. The insertion is
 * never after the line that shows the figure: on a text whose createComponents creates only
 * the figure, the anchor is the last figure line before the lines that show it.
 *
 * ANCHORS.STYLE is what the written lines need: declStyle ('typed', 'comment' or 'bare', the
 * style the properties block already uses), declIndent, classColumn and commentColumn (the
 * columns the block's classes and comments start at), codeIndent (the indentation of the
 * creation lines) and figureName (the app root the creation lines name).
 *
 * METHODS is the model's method records; the scan does not need them today (createComponents is
 * not among them), they come in because applyOps holds them beside the lines.
 *
 * A file without the properties block, or with no component and no figure block to anchor on,
 * answers null.
 */
export function findAddControlAnchors(lines, methods) {
    if (!Array.isArray(lines)) return null;
    const blocks = propertiesBlocks(lines)
        .filter((block) => isPublicHeader(block.header) && block.decls.length > 0);
    if (blocks.length === 0) return null;
    const block = blocks[blocks.length - 1];
    const properties = block.decls[block.decls.length - 1].line;

    const span = createComponentsSpan(lines);
    if (span === null) return null;
    const pick = pickComponentsAnchor(lines, span);
    if (pick === null) return null;

    return {
        properties,
        components: pick.anchor,
        style: {
            ...blockStyleOf(block),
            codeIndent: pick.indent,
            figureName: pick.figureName,
        },
    };
}

/**
 * LINES = addControlLines(OP, STYLEOF) answers the two parts the operation writes, from 7.6:
 * DECLARATIONS, one per component in order, and BLOCK, the blank line and then, for each
 * component in order, the comment '% Create <Base>', the creation line, the Position line,
 * then one line per property, in the inspector's row order - with the default Text line where
 * the table has one. Nothing else is invented; a Layout line is never written. STYLEOF is the
 * STYLE object findAddControlAnchors answered. The first component carries OP.POSITION (the
 * tab of a Tab Group is placed by its group and has none), and a later component - today only
 * that tab - is created in the first component.
 */
export function addControlLines(op, styleOf) {
    const style = styleOf === null || typeof styleOf !== 'object' ? {} : styleOf;
    const declarations = op.components.map((comp) => declarationLine(comp, style));

    const block = [''];
    const outerParent = op.parent === '' || op.parent === '$root' ? (style.figureName ?? '') : op.parent;
    op.components.forEach((comp, index) => {
        const row = placeableOf(comp.type, comp.variant);
        const base = row === null ? comp.type : row.base;
        const arg = row === null || row.arg === '' ? '' : `, ${row.arg}`;
        const creationParent = index === 0 ? outerParent : op.components[0].name;
        block.push(`${style.codeIndent ?? ''}% Create ${base}`);
        block.push(`${style.codeIndent ?? ''}app.${comp.name} = ${comp.type}(app.${creationParent}${arg});`);
        if (index === 0 && Array.isArray(op.position) && op.position.length === 4) {
            block.push(`${style.codeIndent ?? ''}app.${comp.name}.Position = [${op.position.join(' ')}];`);
        }
        for (const prop of comp.props) {
            block.push(`${style.codeIndent ?? ''}app.${comp.name}.${prop.name} = ${prop.value};`);
        }
    });
    return { declarations, block };
}

/**
 * TAKEN = addControlNameTaken(LINES, METHODS, NAME) answers whether NAME is taken in the file
 * as it stands now: a control name of the model, a declared property in any properties block,
 * a method of the class, or appearing anywhere in the file as app.<Name> - unowned code
 * included. makeAddControl refuses a candidate and applyOps re-checks the names at every
 * apply, so a name the agent introduced in the meantime skips the whole operation.
 */
export function addControlNameTaken(lines, methods, name) {
    if (!/^[A-Za-z]\w*$/.test(name) || MATLAB_KEYWORDS.has(name)) return true;
    for (const line of lines) {
        for (const hit of line.matchAll(APP_NAME)) {
            if (hit[1] === name) return true;
        }
    }
    for (const block of propertiesBlocks(lines)) {
        for (const decl of block.decls) {
            if (decl.name === name) return true;
        }
    }
    if (Array.isArray(methods)) {
        for (const method of methods) {
            if (method.name === name) return true;
        }
    }
    return false;
}

/**
 * PROBLEM = addControlParentProblem(LINES, PARENT, FIGURENAME) re-checks, at apply time, that
 * the operation's parent still exists and is still a container that positions its children by
 * pixels - a uipanel or a uitab creation in the lines as they stand now. PARENT is '' or
 * '$root' for the figure, a control name otherwise. The answer is '' when the parent is good,
 * and the skip reason otherwise.
 */
function liveLinesOf(lines) {
    const fn = createComponentsSpan(lines);
    // no createComponents method, no live creation lines: another method's creation is
    // never a parent the file still has (review edge C3)
    if (fn === null) return [];
    const first = fn.start;
    const last = fn.end;
    const out = [];
    let commentDepth = 0;
    for (let i = 1; i <= last; i += 1) {
        const role = blockMarkerOf(lines[i - 1]);
        commentDepth = blockStep(commentDepth, lines[i - 1]);
        if (i < first || role !== 'none' || commentDepth > 0) continue;
        out.push(codePartOf(lines[i - 1]));
    }
    return out;
}

export function addControlParentProblem(lines, parent, figureName) {
    // the scan reads the LIVE createComponents lines only: a creation inside a %{ %}
    // comment, or one of another method, is no parent the file still has (round 3)
    const live = liveLinesOf(lines);
    if (parent === '' || parent === '$root') {
        if (figureName === undefined || figureName === '') {
            return 'the app root is gone from the file, so the operation is skipped';
        }
        for (const line of live) {
            const hit = FIGURE_CREATION.exec(line);
            if (hit !== null && hit[1] === figureName) return '';
        }
        return `the app root ${figureName} is gone from the file, so the operation is skipped`;
    }
    for (const line of live) {
        const hit = CREATION.exec(line);
        if (hit !== null && hit[1] === parent) {
            if (hit[2] === 'uipanel' || hit[2] === 'uitab') return '';
            return `the parent ${parent} is no longer a container that positions its children by pixels, so the operation is skipped`;
        }
    }
    return `the parent ${parent} is gone from the file, so the operation is skipped`;
}

/**
 * PROBLEM = reparentParentProblem(LINES, PARENT, FIGURENAME) re-checks, at apply time, that the
 * reparent's new parent still exists in LINES and is still in the reparent's accepting set -
 * makeAddControl's own parent rules: the app root, the uipanels and the uitabs, the parents
 * that position children by pixels (plan Changes, 2026-11-29, during Task 3: the set is the
 * placement's own, tabs included). A grid and everything else refuse. PARENT is '' or '$root'
 * for the figure, a control name otherwise. The answer is '' when the parent is good, and the
 * skip reason otherwise.
 *
 * See also addControlParentProblem, makeReparentControl, rebasedPosition.
 */
export function reparentParentProblem(lines, parent, figureName) {
    // the same live-line rule the add parent check keeps
    const live = liveLinesOf(lines);
    if (parent === '' || parent === '$root') {
        if (figureName === undefined || figureName === '') {
            return 'the app root is gone from the file, so the operation is skipped';
        }
        for (const line of live) {
            const hit = FIGURE_CREATION.exec(line);
            if (hit !== null && hit[1] === figureName) return '';
        }
        return `the app root ${figureName} is gone from the file, so the operation is skipped`;
    }
    for (const line of live) {
        const hit = CREATION.exec(line);
        if (hit !== null && hit[1] === parent) {
            if (hit[2] === 'uipanel' || hit[2] === 'uitab') return '';
            return `the parent ${parent} is not a container that positions its children by `
                + 'pixels, so the operation is skipped';
        }
    }
    return `the file has no control ${parent} to place the control in, so the operation is skipped`;
}

/**
 * [POSITION, REASON] = rebasedPosition(MODEL, NAME, PARENT) re-expresses the control NAME's
 * Position, as the file holds it, in the frame of its NEW parent PARENT - the frame math the
 * canvas draws with, applied to writing (the v2 design's 7.4). PARENT is '' or '$root' for the
 * figure, a control name otherwise; only a parent in the reparent's accepting set is taken here
 * (reparentParentProblem says which), and the caller refuses the rest before it calls.
 *
 * The re-expression, stated once: the file stores Position relative to the DRAWABLE origin of
 * the control's parent, so the control's origin in the app root's frame is the old parent's
 * absolute drawable origin plus the stored Position; the new Position is that origin less the
 * new parent's absolute drawable origin, the size carried through unchanged:
 *
 *   rootOrigin(1:2) = oldDraw(1:2) + oldPosition(1:2)
 *   position        = [rootOrigin(1) - newDraw(1), rootOrigin(2) - newDraw(2), 3:4]
 *
 * The origins are the rows controlRects answers for rectsOf(model) - the same table the canvas
 * draws with; positionOf's reading is the one the whole tool shares. [null, reason] when the
 * frames cannot be computed: a control without a literal Position, or a parent on the way with
 * no drawable area in the file. The model given is never changed.
 *
 * Errors:
 *   BadModel  the argument is not the model parseComponents answered (rectsOf refuses it).
 *
 * See also reparentParentProblem, makeAddControl, rectsOf, controlRects, positionOf.
 */
export function rebasedPosition(model, name, parent) {
    const refuse = (reason) => [null, reason];
    const control = model.controls.find((entry) => entry.name === name);
    if (control === undefined) {
        return refuse(`the file does not create a control called ${name}, so no operation can name it`);
    }
    const oldPosition = positionOf(control);
    if (oldPosition === null) {
        return refuse(`the control ${name} has no Position line`);
    }

    // the rows, absolute in app-root pixels - the table the canvas draws with
    const absolute = controlRects(rectsOf(model));
    const figure = model.controls.find((entry) => entry.type === 'uifigure');
    const figureName = figure === undefined ? '' : figure.name;
    const isRoot = (value) => value === '' || value === '$root' || value === figureName;

    // the OLD parent's drawable origin, absolute. A parent whose row the table does not hold,
    // or that holds no drawable area, refuses: the frame the Position is measured from is not
    // known, so no re-expression can be computed.
    const oldRow = isRoot(control.parent)
        ? absolute.find((row) => row.name === '$root')
        : absolute.find((row) => row.name === control.parent);
    if (drawableAreaOf(oldRow) === null) {
        return refuse(`the parent ${control.parent === '' ? 'the app root' : control.parent} `
            + 'has no drawable area in the file, so the reparent is refused');
    }

    // the NEW parent's drawable origin, absolute - the '$root' row for the figure
    const newRow = isRoot(parent)
        ? absolute.find((row) => row.name === '$root')
        : absolute.find((row) => row.name === parent);
    if (drawableAreaOf(newRow) === null) {
        return refuse(`the parent ${parent} has no drawable area in the file, so the reparent is refused`);
    }

    // the re-expression itself: through the root frame, then into the new parent's frame
    const [oldX, oldY] = drawableOriginOf(oldRow);
    const [newX, newY] = drawableOriginOf(newRow);
    const rootX = oldX + oldPosition[0];
    const rootY = oldY + oldPosition[1];
    const position = [rootX - newX, rootY - newY, oldPosition[2], oldPosition[3]];
    return [position, ''];
}

// ===========================================================================
// The names of the operation: the base per kind, then _2, _3 and so on, the two names of a
// Tab Group advancing together on one index. Answers null when every candidate is taken.
function freeNames(row, model) {
    const lines = Array.isArray(model.lines) ? model.lines : model.src.lines;
    const methods = Array.isArray(model.methods) ? model.methods : [];
    for (let k = 1; k <= 1000; k += 1) {
        const suffix = k === 1 ? '' : `_${k}`;
        const group = row.base + suffix;
        if (row.tab !== undefined) {
            const tab = row.tab.base + suffix;
            if (!addControlNameTaken(lines, methods, group)
                    && !addControlNameTaken(lines, methods, tab)) {
                return [group, tab];
            }
        } else if (!addControlNameTaken(lines, methods, group)) {
            return [group];
        }
    }
    return null;
}

// ===========================================================================
// One declaration line, in the style the properties block already uses: a typed block gets the
// name plus the class in the block's own column style, a block with comments gets the comment,
// a bare block the bare name.
function declarationLine(comp, style) {
    const row = placeableOf(comp.type, comp.variant);
    const cls = row === null ? '' : row.class;
    const indent = style.declIndent ?? '';
    if (style.declStyle === 'typed' && cls !== '') {
        const pad = Math.max(1, (style.classColumn ?? 0) - indent.length - comp.name.length);
        return `${indent}${comp.name}${' '.repeat(pad)}${cls}`;
    }
    if (style.declStyle === 'comment' && cls !== '') {
        const pad = Math.max(1, (style.commentColumn ?? 0) - indent.length - comp.name.length);
        return `${indent}${comp.name}${' '.repeat(pad)}% ${cls}`;
    }
    return `${indent}${comp.name}`;
}

// ===========================================================================
// The first keyword of the line's code, or '' - the code part is matlabLex's shared cut.
function firstWordOf(line) {
    const t = codePartOf(line).trim();
    const hit = /^([A-Za-z]\w*)/.exec(t);
    return hit === null ? '' : hit[1];
}

// ===========================================================================
// Every properties block of the file, found with a light scan: the blocks open with their
// keyword as the line's first code word and close with an end as the first code word, so the
// scan never needs MATLAB's parser. The openers are the shared opener rule (matlabTokens
// isBlockOpener, spmd included), and the lines inside a %{ %} block comment are no code at
// all: the comment depth is the shared stepper's (matlabLex blockStep), the scanLine pattern
// the reader itself uses. Each block carries its header line, its first and last
// line numbers, and its declarations - the name, the line, the class token of a typed
// declaration, the class of a comment-style declaration, the indent.
function propertiesBlocks(lines) {
    const blocks = [];
    const stack = [];
    let commentDepth = 0;
    let paren = 0;
    for (let i = 0; i < lines.length; i += 1) {
        const role = blockMarkerOf(lines[i]);
        commentDepth = blockStep(commentDepth, lines[i]);
        if (role !== 'none' || commentDepth > 0) continue;
        const split = splitCode(lines[i]);
        const header = codePartOf(lines[i]).trim();
        if (header === '' && !split.continued) {
            paren = 0;
            continue;
        }
        const toks = tokensOf(split.code);
        let sawKeyword = false;
        for (let t = 0; t < toks.length; t += 1) {
            const tok = toks[t];
            if (tok === '(' || tok === '[' || tok === '{') paren += 1;
            else if (tok === ')' || tok === ']' || tok === '}') paren = Math.max(0, paren - 1);
            else if (paren === 0) {
                const prev = t > 0 ? toks[t - 1] : '';
                if (tok === 'end' && prev !== '.' && prev !== '@') {
                    sawKeyword = true;
                    const top = stack.pop();
                    if (top !== undefined && top.kind === 'properties') {
                        top.endLine = i + 1;
                        blocks.push(top);
                    }
                } else if (isBlockOpener(tok) && prev !== '.' && prev !== '@') {
                    const isSection = tok === 'properties' || tok === 'methods'
                        || tok === 'events' || tok === 'enumeration';
                    if (!isSection || (t === 0 && stack.length === 1)) {
                        sawKeyword = true;
                        stack.push(tok === 'properties'
                            ? { kind: 'properties', header, firstLine: i + 1, decls: [] }
                            : { kind: tok });
                    }
                }
            }
        }
        if (!split.continued) paren = 0;
        if (!sawKeyword && header !== '') {
            const top = stack[stack.length - 1];
            if (top !== undefined && top.kind === 'properties') {
                const decl = declarationOf(lines[i], i + 1);
                if (decl !== null) top.decls.push(decl);
            }
        }
    }
    return blocks;
}

// One declaration line of a properties block, or null for a line that declares nothing.
function declarationOf(line, lineNo) {
    const code = codePartOf(line);
    const trimmed = code.trim();
    if (trimmed === '' || isCommentLine(trimmed)) return null;
    const hit = /^([A-Za-z]\w*)(?=$|[\s;=(.{])/.exec(trimmed);
    if (hit === null) return null;

    let cls = '';
    let clsIndex = -1;
    const tokens = trimmed.split(/\s+/);
    if (tokens.length >= 2 && /^[A-Za-z][A-Za-z0-9.]*$/.test(tokens[1]) && tokens[1].includes('.')) {
        cls = tokens[1];
        clsIndex = code.indexOf(cls);
    }
    let commentCls = '';
    const hash = commentStart(line, 0);
    if (hash >= 0) {
        const inComment = /matlab\.[A-Za-z][A-Za-z0-9.]*/.exec(line.slice(hash));
        if (inComment !== null) commentCls = inComment[0];
    }
    return {
        name: hit[1],
        line: lineNo,
        cls,
        clsIndex,
        commentCls,
        commentIndex: hash,
        indent: /^[\t ]*/.exec(line)[0],
    };
}

// A properties block is the component block when its header names Access = public.
function isPublicHeader(header) {
    return /^properties\b/.test(header) && /Access\s*=\s*public/.test(header);
}

// ===========================================================================
// The style a properties block writes its declarations in, with the columns the new
// declaration joins: the start index the classes (or the comments) share, the most common one
// winning when a block is not perfectly aligned.
function blockStyleOf(block) {
    const declIndent = block.decls[0].indent;
    const typed = block.decls.filter((decl) => decl.cls !== '');
    if (typed.length > 0) {
        return {
            declStyle: 'typed',
            declIndent,
            classColumn: commonColumnOf(typed.map((decl) => decl.clsIndex)),
        };
    }
    const commented = block.decls.filter((decl) => decl.commentCls !== '');
    if (commented.length > 0) {
        return {
            declStyle: 'comment',
            declIndent,
            commentColumn: commonColumnOf(commented.map((decl) => decl.commentIndex)),
        };
    }
    return { declStyle: 'bare', declIndent };
}

// The column most answers share; the larger column wins a tie, so no existing alignment is
// broken. A column of -1 (never found) is ignored; without a usable column the fallback is
// one space after the longest name.
function commonColumnOf(columns) {
    const counts = new Map();
    for (const column of columns) {
        if (column >= 0) counts.set(column, (counts.get(column) ?? 0) + 1);
    }
    let best = -1;
    let bestCount = 0;
    for (const [column, count] of counts) {
        if (count > bestCount || (count === bestCount && column > best)) {
            best = column;
            bestCount = count;
        }
    }
    return best;
}

// ===========================================================================
// The lines of the createComponents method: its function line and its matching end, found with
// the same light scan opsSpans.mjs uses for the control spans - the blocks open with their
// keyword as the line's first code word and close with an end as the first code word, over
// the shared opener rule and the shared block-comment stepper. Answers null when the file has
// no such method or its block never ends.
function createComponentsSpan(lines) {
    // the start scan rides the shared block-comment stepper from the very first line, so a
    // fake `function createComponents` inside a %{ %} block comment is never chosen
    let start = -1;
    let commentDepth = 0;
    for (let i = 0; i < lines.length; i += 1) {
        const role = blockMarkerOf(lines[i]);
        commentDepth = blockStep(commentDepth, lines[i]);
        if (role !== 'none' || commentDepth > 0) continue;
        if (/^\s*function\s+createComponents\s*\(/.test(lines[i])) {
            start = i;
            break;
        }
    }
    if (start < 0) return null;
    let depth = 1;
    // the bracket depth carries across the physical lines of a continued statement, so an
    // indexing `end` after a `...` (values( ... / end);) is never a block close
    let paren = 0;
    for (let i = start + 1; i < lines.length; i += 1) {
        const role = blockMarkerOf(lines[i]);
        commentDepth = blockStep(commentDepth, lines[i]);
        if (role !== 'none' || commentDepth > 0) continue;
        // the tokens of the line's CODE, strings blanked: `x = 'end';` carries no closer,
        // an `end` inside brackets is an index and not a closer, and a one-line
        // `if true, x = 1; end` balances itself on the line it stands on (round 3)
        const toks = tokensOf(splitCode(lines[i]).code);
        for (let t = 0; t < toks.length; t += 1) {
            const tok = toks[t];
            if (tok === '(' || tok === '[' || tok === '{') paren += 1;
            else if (tok === ')' || tok === ']' || tok === '}') paren = Math.max(0, paren - 1);
            else if (paren === 0) {
                const prev = t > 0 ? toks[t - 1] : '';
                if (tok === 'end' && prev !== '.' && prev !== '@') {
                    depth -= 1;
                    if (depth === 0) return { start: start + 1, end: i + 1 };
                } else if (isBlockOpener(tok) && prev !== '.' && prev !== '@'
                        && tok !== 'properties' && tok !== 'methods'
                        && tok !== 'events' && tok !== 'enumeration') {
                    depth += 1;
                }
            }
        }
    }
    return null;
}

// The line `app.<Name>.Visible = 'on'` inside the span, or 0 when the span shows no figure.
function showFigureLine(lines, first, last, figureName) {
    let commentDepth = 0;
    for (let n = 1; n <= last; n += 1) {
        const role = blockMarkerOf(lines[n - 1]);
        commentDepth = blockStep(commentDepth, lines[n - 1]);
        if (n < first || role !== 'none' || commentDepth > 0) continue;
        const show = SHOW_FIGURE.exec(codePartOf(lines[n - 1]));
        if (show !== null && show[1] === figureName) return n;
    }
    return 0;
}

// ===========================================================================
// The anchor inside createComponents: after the last line of the block of the component the
// file creates last, the figure not counted, never after the line that shows the figure; on a
// figure-only text, before the lines that show it. Also answers the figure's name and the
// creation lines' indent.
function statementEndLine(lines, startLine, maxLine) {
    let end = startLine;
    while (end < maxLine && splitCode(lines[end - 1]).continued) end += 1;
    return end;
}

function pickComponentsAnchor(lines, span) {
    const first = span.start + 1;
    const last = span.end - 1;
    const creation = /^\s*app\.([A-Za-z]\w*)\s*=\s*(u[A-Za-z]\w*)\s*\(/;
    let figureName = '';
    let figureLine = -1;
    let lastCreation = null;
    let fallbackCreation = null;
    let commentDepth = 0;
    let blockDepth = 0;
    let paren = 0;
    for (let n = 1; n <= last; n += 1) {
        const role = blockMarkerOf(lines[n - 1]);
        commentDepth = blockStep(commentDepth, lines[n - 1]);
        if (n < first || role !== 'none' || commentDepth > 0) continue;
        const split = splitCode(lines[n - 1]);
        const hit = creation.exec(codePartOf(lines[n - 1]));
        if (hit !== null) {
            if (hit[2] === 'uifigure') {
                if (figureLine < 0) {
                    figureName = hit[1];
                    figureLine = n;
                }
            } else if (blockDepth === 0) {
                lastCreation = { name: hit[1], line: n };
            } else {
                fallbackCreation = { name: hit[1], line: n };
            }
        }
        const toks = tokensOf(split.code);
        for (let t = 0; t < toks.length; t += 1) {
            const tok = toks[t];
            if (tok === '(' || tok === '[' || tok === '{') paren += 1;
            else if (tok === ')' || tok === ']' || tok === '}') paren = Math.max(0, paren - 1);
            else if (paren === 0) {
                const prev = t > 0 ? toks[t - 1] : '';
                if (tok === 'end' && prev !== '.' && prev !== '@') {
                    blockDepth = Math.max(0, blockDepth - 1);
                } else if (isBlockOpener(tok) && prev !== '.' && prev !== '@'
                        && tok !== 'properties' && tok !== 'methods'
                        && tok !== 'events' && tok !== 'enumeration') {
                    blockDepth += 1;
                }
            }
        }
        if (!split.continued) paren = 0;
    }

    const chosenCreation = lastCreation ?? (figureLine < 0 ? fallbackCreation : null);
    if (chosenCreation !== null) {
        lastCreation = chosenCreation;
        // the lines that follow: only the component's own assignments, walking past any
        // trailing '...' continuation lines so an insertion never splits a statement
        let anchor = statementEndLine(lines, lastCreation.line, last);
        for (let n = anchor + 1; n <= last; n += 1) {
            const own = OWN_ASSIGNMENT.exec(lines[n - 1]);
            if (own === null || own[1] !== lastCreation.name) break;
            anchor = statementEndLine(lines, n, last);
            n = anchor;
        }
        // never after the line that shows the figure: a text whose last component's block
        // sits below the lines that show the figure anchors above them, banner included
        const showLine = showFigureLine(lines, first, last, figureName);
        if (showLine > 0 && anchor >= showLine) {
            anchor = showLine - 1;
            while (anchor > first) {
                const trimmed = lines[anchor - 1].trim();
                if (trimmed !== '' && (!isCommentLine(trimmed) || blockMarkerOf(lines[anchor - 1]) !== 'none')) break;
                anchor -= 1;
            }
        }
        return {
            anchor,
            figureName,
            indent: /^[\t ]*/.exec(lines[lastCreation.line - 1])[0],
        };
    }

    if (figureLine < 0) return null;
    const showLine = showFigureLine(lines, first, last, figureName);
    if (showLine > 0) {
        // the first code line above the lines that show the figure decides: the comment of
        // the showing lines and the blank before it are skipped, never landed in
        let anchor = statementEndLine(lines, figureLine, showLine - 1);
        for (let n = showLine - 1; n >= first; n -= 1) {
            const trimmed = lines[n - 1].trim();
            if (trimmed === '' || (isCommentLine(trimmed) && blockMarkerOf(lines[n - 1]) === 'none')) continue;
            const hit = OWN_ASSIGNMENT.exec(lines[n - 1]);
            if (hit !== null && hit[1] === figureName) anchor = statementEndLine(lines, n, showLine - 1);
            break;
        }
        return { anchor, figureName, indent: /^[\t ]*/.exec(lines[figureLine - 1])[0] };
    }
    // no line that shows the figure: the figure's block runs to its last assignment
    let anchor = statementEndLine(lines, figureLine, last);
    for (let n = anchor + 1; n <= last; n += 1) {
        const hit = OWN_ASSIGNMENT.exec(lines[n - 1]);
        if (hit === null || hit[1] !== figureName) break;
        anchor = statementEndLine(lines, n, last);
        n = anchor;
    }
    return { anchor, figureName, indent: /^[\t ]*/.exec(lines[figureLine - 1])[0] };
}

// The shapes of the creation lines, matched once and named apart in code, so no pattern is
// built from a name the file holds: CREATION matches app.<Name> = <u...>(, OWN_ASSIGNMENT an
// assignment that starts app.<Name>.<anything>, SHOW_FIGURE the line that shows the figure,
// and APP_NAME every app.<Name> the file names. Static patterns only: a pattern built by
// interpolating a name would hold backslash runs that read like a machine's paths.
// SHOW_FIGURE speaks both quotes (the DQ slice's truth, ruling C4): MATLAB's Visible is
// written 'on' or "on" alike.
const CREATION = /^\s*app\.([A-Za-z]\w*)\s*=\s*(u\w+)\s*\(/;
const FIGURE_CREATION = /^\s*app\.([A-Za-z]\w*)\s*=\s*uifigure\s*\(/;
const OWN_ASSIGNMENT = /^\s*app\.([A-Za-z]\w*)(?:\.\w+)+\s*=/;
const SHOW_FIGURE = /^\s*app\.([A-Za-z]\w*)\.Visible\s*=\s*(['"])on\2/;
const APP_NAME = /\bapp\.([A-Za-z]\w*)/g;

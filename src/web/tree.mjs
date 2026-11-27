// The component tree of the page (Tasks 14 and 21): every control of the open file, nested under
// its parent, in file order, with its kind's icon. No node: import and no file access - the page
// loads this module, and the names of the file go in as text.
import { kindOf } from '../core/kinds.mjs';

// The icon class of a control's kind, from the mock's palette: the draw class of KINDS names the
// icon, and a kind the first slices do not know falls back to the label's icon. A numeric edit
// field and a state button keep their own icons.
const ICONS = Object.freeze({
    figure: 'mi-win',
    panel: 'mi-panel',
    buttongroup: 'mi-bgrp',
    tabgroup: 'mi-tabs',
    tab: 'mi-tabs',
    grid: 'mi-grid',
    label: 'mi-label',
    editfield: 'mi-edit',
    dropdown: 'mi-dd',
    button: 'mi-btn',
    checkbox: 'mi-chk',
    radiobutton: 'mi-radio',
    slider: 'mi-sl',
    textarea: 'mi-ta',
    listbox: 'mi-list',
    axes: 'mi-axes',
    image: 'mi-image',
    hyperlink: 'mi-link',
    spinner: 'mi-spin',
    switch: 'mi-sw',
    datepicker: 'mi-date',
    table: 'mi-table',
    tree: 'mi-tree',
    lamp: 'mi-lamp',
    gauge: 'mi-gauge',
    knob: 'mi-knob',
});

/**
 * VIEW = renderTree(ROOT, SESSION) fills ROOT - the page's #tree - with one div.trow per control
 * of session.current(), nested under its parent: the figure first, then each control in file order
 * followed by its own children, so a tab's children stand under the tab. A row carries
 * data-tree="<name>", its depth in the --n variable the page's CSS indents with, a caret for a row
 * that has children, the kind's icon (mi mi-<draw>) and the control's name as text - always
 * through textContent, never as HTML. A selected row carries the class on.
 *
 * It binds one click on ROOT: a click on a row selects that control (session.select([name])) and
 * scrolls the canvas to the control when the page draws it; with Ctrl, or with Shift, held, the
 * click toggles the control in or out of the selection instead (session.toggle(name)). A click
 * on the row of a uitab shows that tab as well (session.showTab(the tab's parent, the tab)); a
 * click on a control that stands on another tab does not change the tab shown - design 9.4
 * names the tab alone. The tree and the canvas read the same session, so they always select
 * the same controls.
 *
 * The tree is drawn again after every change of the session: renderTree subscribes with
 * session.subscribe and draws once at once. destroy() removes the click listener, stops the
 * subscription and empties ROOT; it is idempotent.
 */
export function renderTree(root, session) {
    let stopped = false;
    const cmpCount = root.ownerDocument.getElementById('cmpCount');

    function draw() {
        if (stopped) return;
        const model = session.current();
        if (model === null) {
            if (cmpCount !== null) cmpCount.textContent = '';
            root.replaceChildren();
            return;
        }
        if (cmpCount !== null) {
            cmpCount.textContent = `${model.controls.length} 个`;
        }
        const view = session.state();
        const selected = new Set(view.selection);
        const rows = rowsOf(model);

        root.replaceChildren();
        for (const entry of rows) {
            const row = document.createElement('div');
            row.className = selected.has(entry.control.name) ? 'trow on' : 'trow';
            row.dataset.tree = entry.control.name;
            row.style.setProperty('--n', String(entry.depth));

            const caret = document.createElement('span');
            caret.className = 'caret';
            caret.textContent = entry.hasChildren ? '▾' : '';

            const icon = document.createElement('i');
            icon.className = `mi ${iconOf(entry.control)}`;

            const name = document.createElement('span');
            name.textContent = entry.control.name;

            row.append(caret, icon, name);
            root.append(row);
        }
    }

    function onClick(event) {
        if (stopped) return;
        const row = event.target.closest('.trow');
        if (row === null || !root.contains(row)) return;
        const name = row.dataset.tree;
        if (event.ctrlKey || event.shiftKey) session.toggle(name);
        else session.select([name]);
        // A tab's row is the tab itself: picking it shows that tab (design 9.4). A control that
        // stands on another tab is selected without changing the tab shown - design 9.4 names
        // the tab alone.
        const model = session.current();
        const control = model === null ? undefined
            : model.controls.find((entry) => entry.name === name);
        if (control !== undefined && control.type === 'uitab') {
            session.showTab(control.parent, control.name);
        }
        scrollToControl(root.ownerDocument, name);
    }

    const unsubscribe = session.subscribe(draw);
    root.addEventListener('click', onClick);
    draw();

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            root.removeEventListener('click', onClick);
            unsubscribe();
            root.replaceChildren();
        },
    };
}

// ===========================================================================
// Every control once, depth first: the figure, then its children in file order, each followed by
// its own children. A control whose parent the file does not create stands at the top level too,
// so that the tree always shows every control.
function rowsOf(model) {
    const controls = model.controls;
    const figure = controls.find((control) => control.type === 'uifigure') ?? null;
    const byName = new Map(controls.map((control) => [control.name, control]));
    const children = new Map();
    const roots = [];

    for (const control of controls) {
        if (control === figure) continue;
        const parent = control.parent === '' ? (figure === null ? '' : figure.name) : control.parent;
        if (byName.has(parent) && parent !== control.name) {
            if (!children.has(parent)) children.set(parent, []);
            children.get(parent).push(control);
        } else {
            roots.push(control);
        }
    }

    const rows = [];
    const seen = new Set();
    function visit(control, depth) {
        if (seen.has(control.name)) return;      // a cycle in the parent chain stops here
        seen.add(control.name);
        const kids = children.get(control.name) ?? [];
        rows.push({ control, depth, hasChildren: kids.length > 0 });
        for (const kid of kids) visit(kid, depth + 1);
    }
    if (figure !== null) visit(figure, 0);
    for (const control of roots) visit(control, figure === null ? 0 : 1);
    // a control inside a cycle is shown at the top level rather than lost
    for (const control of controls) {
        if (!seen.has(control.name)) {
            seen.add(control.name);
            rows.push({ control, depth: figure === null ? 0 : 1, hasChildren: false });
        }
    }
    return rows;
}

// ===========================================================================
// The icon class of one control: the kind's draw name, with the numeric edit field and the state
// button singled out as the mock's palette does.
function iconOf(control) {
    if (control.type === 'uieditfield' && control.args.some((arg) => arg.name === 'numeric')) {
        return 'mi-num';
    }
    if (control.type === 'uibutton' && control.args.some((arg) => arg.name === 'state')) {
        return 'mi-state';
    }
    const spec = kindOf(control.type);
    const draw = spec === null ? '' : spec.draw;
    if (draw !== '' && Object.hasOwn(ICONS, draw)) return ICONS[draw];
    return ICONS[control.type] ?? 'mi-label';
}

// ===========================================================================
// Scrolls the canvas to the control, when the page draws it. #appRoot is the scroll container
// #canvas's content, so scrollIntoView moves the canvas and not a window.
function scrollToControl(doc, name) {
    if (doc === null) return;
    const target = [...doc.querySelectorAll('#appRoot [data-name]')]
        .find((element) => element.dataset.name === name);
    if (target !== undefined) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

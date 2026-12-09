// The pure map + generate of the mock import (Task 9, design 7.1 stages 3-4): no node: import,
// no DOM, no Edge, no file system - the module consumes measureMock's rect tables and answers a
// JSON-able plan and the App Designer-style file text. Nothing is ever evaluated.
//
// THE INPUT is `{ states: { [name]: entry[] } }`, one rect table per declared state, entries
// `{ type, name?, variant?, title?, group?, value?, rect: [x, y, w, h] }` in document order,
// exactly what measureMock answers. A rect [0, 0, 0, 0] is an element the browser did not
// render in that state. The tables are FLAT - they carry no parent - so ancestry is derived
// here from containment: every mapped container is a candidate parent from its own entry on,
// and an entry's parent is the DEEPEST container whose rect contains its own, the later of
// two at the same depth (a tabbed mock's pages share the group's box, and the later page is
// the one showing). The tables' geometry is the only parent signal there is, so an entry
// contained in no container (the owner's left bar leaves the root box by 56 px) parents to
// the figure - its rect and its Position keep the true negative numbers either way, never
// clamped (Review Focus 1; where the spike's generator refused a negative container x, this
// importer never refuses and never clamps).
//
// THE MAP is the rule table of stage 3, over the annotation contract's vocabulary (design
// 11.2): the mapped kinds are uilabel, uibutton, uieditfield, uidropdown, uicheckbox,
// uiradiobutton, uislider, uitextarea, uiaxes, uipanel, uitabgroup and uitab - the palette's
// other kinds are NOT in the contract, so a data-m-type outside the list is a named unmapped
// entry, never a guess (D8/D9), even when the tool itself could place it. The tab group's box
// is the app root (the mock marks it data-m-box="root", and its rect is the root's content
// box); exactly one is required, and its width and height are the root's. Each page is a tab
// whose own rect is never used. A uipanel whose variant is 'scrollarea' is stage 3's
// scrollarea: a borderless panel with Scrollable 'on' - the contract carries no data-m-border,
// and the variant is the one style channel the tables pass through. A radio that names a
// data-m-group joins a virtual uibuttongroup synthesized before its first member, the members'
// union padded 2 px, border none, no title; the declared group value is the group's name.
//
// THE VALUES enter through data-m-value / data-m-checked only (contract 11.2). One declared
// list format, deterministic: the pipe '|' separates a dropdown's items and a text area's
// lines. A checkbox, a radio or a state button carries true unless the declaration is '',
// '0' or 'false'. A dropdown's Value is its first item. A numeric edit field's text parses to
// a number, 0 when it does not (the spike's rule). The label text of a text-bearing control
// and the Title of a panel, a tab or a button group arrive through data-m-title, the one
// free-text attribute the tables carry. The state that renders an element owns its rect and
// its value (the spike's load() rule); an element rendered in no state is skipped and named in
// the report.
//
// THE NAMES follow 7.4: data-m-name pins verbatim, else the PLACEABLE base, then _2, _3 and
// so on, skipping every name already used; an auto name never collides with a pinned one,
// and a name pinned twice refuses the mock.
//
// THE CONVERSION (stage 4), stated once: a child's file Position is
//
//     [x0 - L + (1+k),  B - y1 + (1+k),  w, h]
//
// where (x0, y0, x1, y1) are the child's mock-rect edges (half-up), (L, B) is the parent's
// drawable LEFT and BOTTOM edge in root coordinates, and (1+k) is the measured offset the
// spike's run exposed: MATLAB draws every control (1 + container levels) px left and down of
// its written Position, so the importer pre-shifts both axes. Constants, each with its
// citation in the row below. The plan carries every mock rect verbatim (off-viewport
// included) beside the converted Position, so the conversion is checkable line by line.

import { placeableOf } from './place.mjs';
import { MATLAB_KEYWORDS } from './callbackMethodName.mjs';

// A bordered uipanel's drawable origin sits 1 px inside its outer origin at left and bottom;
// a borderless one has no inset. Measured twice: the designer's own probe (Position
// [11 11 780 285], InnerPosition [12 12 778 264]) and the spike's run (a panel written
// [160 20 300 200] read back InnerPosition [161 21 298 179]) - design 11.1.
const PANEL_BORDER = 1;

// A tab's content origin sits (1, 1) inside its tab group, left and bottom - the tab group
// with its tab counts ONE container level together (design 11.1). The spike's generator
// pre-run assumed (0, 0); its one MATLAB run disproved it and measured this.
const TAB_INSET = 1;

// MATLAB forces a slider's Position height to 3 px (with a warning); the importer writes 3 px
// and centres the mock's track on it - design 11.1.
const SLIDER_HEIGHT = 3;
const SLIDER_HALF_HEIGHT = 1.5;

// An axes' drawn plot area sits inside the component's rect by a constant margin: the spike's
// report measured the inset (+16, +9) and the size difference (-29, -26) identical across all
// its axes - left 16, top 9, right 13, bottom 17. The importer insets the mock rect by this
// before the frame conversion, so the plot area lands on the mock's viewport.
const AXES_MARGIN = Object.freeze({ left: 16, top: 9, right: 13, bottom: 17 });

// The virtual radio group's rect is its members' union padded 2 px - the spike's generator's
// own VIRTUAL_GROUPS_PAD.
const GROUP_PAD = 2;

// The containment tolerance of the parent rule: rects are report-rounded to three decimals,
// and a child flush with its container's edge is still inside.
const CONTAIN_EPSILON = 0.5;

// The contract's mapped vocabulary (design 11.2); everything else is a named unmapped entry.
const MAPPED_TYPES = new Set([
    'uilabel', 'uibutton', 'uieditfield', 'uidropdown', 'uicheckbox', 'uiradiobutton',
    'uislider', 'uitextarea', 'uiaxes', 'uipanel', 'uitabgroup', 'uitab',
]);

/**
 * PLAN = planFromRects(TABLES, CLASSNAME?) maps measureMock's rect tables by the rule table
 * of design 7.1 stage 3 and answers the JSON-able plan generateApp consumes:
 *
 *   className  the sanitized classdef name (CLASSNAME defaults to 'ImportedApp'; Task 10's
 *              route passes the mock's stem).
 *   root       { w, h } - the app root's size, from the one uitabgroup's box.
 *   controls   the figure first, then the mapped entries in document order, each
 *              { name, type, variant, parent, title, border, scroll, state, rect, position }
 *              plus kind-specific fields: group (a radio's group name), value (a boolean on a
 *              checkbox, a radio or a state button, the string a field or a dropdown carries,
 *              the number a slider carries), items (a dropdown's list), lines (a text area's).
 *              rect is the merged mock rect verbatim - negative and beyond-viewport numbers
 *              included, never clamped; position is the converted file Position, null on the
 *              figure and the tabs (MATLAB sizes tabs).
 *   report     the generation report (D8: it is part of the plan, shown transiently and kept
 *              nowhere else): { states, mapped, skipped, unmapped } - the declared state
 *              names, the mapped counts per kind, and every skipped or unmapped element NAMED
 *              with its reason.
 *
 * Errors:
 *   BadTables  the argument is not tables measureMock shaped, a state's entry count differs
 *              from another's, the mock annotates no (or more than one) uitabgroup, or pins
 *              one name twice.
 *
 * See also generateApp, measureMock, placeableOf.
 */
export function planFromRects(tables, className = 'ImportedApp') {
    if (tables === null || typeof tables !== 'object' || tables.states === null
            || typeof tables.states !== 'object') {
        throw badTables('the argument must be the object measureMock answered: { states: {...} }');
    }
    const stateNames = Object.keys(tables.states);
    if (stateNames.length === 0) {
        throw badTables('the tables declare no state; measureMock answers at least one');
    }
    // a state whose value is not an entry array refuses by contract, never with a raw
    // TypeError from the length read below
    if (!Array.isArray(tables.states[stateNames[0]])) {
        throw badTables(`the state ${JSON.stringify(stateNames[0])} is not an entry array`);
    }
    const count = tables.states[stateNames[0]].length;
    for (const name of stateNames) {
        const entries = tables.states[name];
        if (!Array.isArray(entries)) {
            throw badTables(`the state ${JSON.stringify(name)} is not an entry array`);
        }
        if (entries.length !== count) {
            throw badTables(`the states disagree: ${stateNames[0]} carries ${count} entries, `
                + `${name} carries ${entries.length} - the document order must align`);
        }
        for (const entry of entries) {
            if (entry === null || typeof entry !== 'object' || typeof entry.type !== 'string'
                    || !Array.isArray(entry.rect) || entry.rect.length !== 4
                    || !entry.rect.every((v) => typeof v === 'number' && Number.isFinite(v))) {
                throw badTables(`an entry of ${JSON.stringify(name)} is not `
                    + '{ type, rect: [x, y, w, h], ... }');
            }
        }
    }

    // --- merge the states: document order, the rendering state owning rect and value ---------
    const merged = [];
    const skipped = [];
    for (let i = 0; i < count; i += 1) {
        const perState = stateNames.map((name) => tables.states[name][i]);
        const shown = perState.find((entry) => !isHidden(entry.rect));
        if (shown === undefined) {
            skipped.push({
                name: perState[0].name || `(unnamed ${perState[0].type})`,
                type: perState[0].type,
                reason: 'hidden in every declared state',
            });
            continue;
        }
        merged.push({
            type: perState[0].type,
            name: perState[0].name || '',
            variant: perState[0].variant || '',
            title: perState[0].title || '',
            group: perState[0].group || '',
            value: shown.value,          // the state that renders the element owns the value
            rect: shown.rect.slice(),
            state: stateNames[perState.indexOf(shown)],
        });
    }

    // --- the contract's mapped vocabulary; the rest is named, never guessed -----------------
    const unmapped = [];
    const mapped = merged.filter((item) => {
        if (MAPPED_TYPES.has(item.type)) return true;
        unmapped.push({
            name: item.name || `(unnamed ${item.type})`,
            type: item.type,
            reason: 'data-m-type is not in the contract\'s mapped vocabulary',
        });
        return false;
    });

    // --- the root: the one tab group's box is the app root ----------------------------------
    const tabGroups = mapped.filter((item) => item.type === 'uitabgroup');
    if (tabGroups.length !== 1) {
        throw badTables('the mock must annotate exactly one uitabgroup - its box is the app '
            + `root (data-m-box="root") -, found ${tabGroups.length}`);
    }
    const W = halfUp(tabGroups[0].rect[2]);
    const H = halfUp(tabGroups[0].rect[3]);

    // --- the walk: parents from containment over the containers seen so far -----------------
    const nodes = [];
    const containers = [];
    let tabGroupNode = null;
    const groups = new Map();     // the declared group value -> the virtual group node
    const contains = (rect, node) => rect[0] >= node.rect[0] - CONTAIN_EPSILON
        && rect[1] >= node.rect[1] - CONTAIN_EPSILON
        && rect[0] + rect[2] <= node.rect[0] + node.rect[2] + CONTAIN_EPSILON
        && rect[1] + rect[3] <= node.rect[1] + node.rect[3] + CONTAIN_EPSILON;

    for (const item of mapped) {
        // the deepest container that contains the entry; the later of two at the same depth
        let parent = null;
        let depth = -1;
        for (const candidate of containers) {
            if (candidate.rect === null || !contains(item.rect, candidate)) continue;
            if (candidate.chain.length >= depth) {
                parent = candidate;
                depth = candidate.chain.length;
            }
        }

        if (item.type === 'uitab') {
            // a tab's parent is always the tab group, never a container of another page.
            // Before the group node exists (M4b #17b) the parent is the RAW tab-group entry
            // and the chain holds it provisionally at the group's one level - the raw item
            // has the group's type - so a child of the shared box sees the same depths as in
            // the normal order; the repair below re-parents the tab and rebuilds the chains.
            const groupRef = tabGroupNode ?? tabGroups[0];
            const chain = tabGroupNode === null
                ? [tabGroups[0]]
                : [...tabGroupNode.chain, tabGroupNode];
            nodes.push(newNode(item, groupRef, chain));
            containers.push(nodes[nodes.length - 1]);
            continue;
        }

        const chain = parent === null ? [] : [...parent.chain, parent];

        // The one tab group's box is the app root (data-m-box="root"), whatever arrived
        // before it (M4b #17b): an early tab must never become its parent, so its parent is
        // the root and its chain is empty, as in the normal order.
        if (item.type === 'uitabgroup') {
            parent = null;
            chain.length = 0;
        }

        if (item.type === 'uiradiobutton' && item.group !== '') {
            // the radio's parent is the group; the group's parent is the radio's container
            let group = groups.get(item.group);
            if (group === undefined) {
                group = {
                    name: item.group, type: 'uibuttongroup', variant: '', parent, chain,
                    title: '', border: 'none', scroll: '', state: item.state,
                    rect: null,              // the members' union, after the walk
                    members: [], virtual: true,
                };
                groups.set(item.group, group);
                nodes.push(group);           // before its first member
                containers.push(group);
            }
            const radio = newNode(item, group, [...group.chain, group]);
            radio.group = item.group;
            group.members.push(radio);
            nodes.push(radio);
            continue;
        }

        const node = newNode(item, parent, chain);
        nodes.push(node);
        if (node.type === 'uitabgroup') tabGroupNode = node;
        if (node.type === 'uipanel' || node.type === 'uitabgroup') containers.push(node);
    }

    // the virtual groups' rects: the members' union, padded
    for (const group of groups.values()) {
        const rects = group.members.map((member) => member.rect);
        const x0 = Math.min(...rects.map((r) => r[0])) - GROUP_PAD;
        const y0 = Math.min(...rects.map((r) => r[1])) - GROUP_PAD;
        const x1 = Math.max(...rects.map((r) => r[0] + r[2])) + GROUP_PAD;
        const y1 = Math.max(...rects.map((r) => r[1] + r[3])) + GROUP_PAD;
        group.rect = [x0, y0, x1 - x0, y1 - y0];
    }

    // --- the early-tab repair (M4b #17b, design C6): a uitab before its uitabgroup took the
    // RAW tab-group entry as parent and the tab group itself was contained by the tab's own
    // box, so the group's parent became the tab. Re-parent the early tab to the normalized
    // group node, free the group from a uitab parent, then rebuild every chain from the
    // normalized parent references. The one later parent - the tab group - already carries
    // its root chain from the walk, so the early tab and its descendants rebuild in one
    // pass. Plan document order never changes; the writer orders creation separately.
    if (tabGroupNode !== null) {
        for (const node of nodes) {
            if (node.parent === tabGroups[0]) node.parent = tabGroupNode;
        }
    }
    for (const node of nodes) {
        node.chain = node.parent === null ? [] : [...node.parent.chain, node.parent];
    }

    // --- the names: ALL pinned names are collected and duplicate-checked first (M4b #17a,
    // design C5), so an automatic name can never steal a pinned one that stands later in
    // document order; then the automatic names skip every pinned name anywhere.
    const used = new Set(['UIFigure']);
    for (const node of nodes) {
        if (node.name !== '') {
            if (!/^[A-Za-z]\w*$/.test(node.name) || MATLAB_KEYWORDS.has(node.name)) {
                throw badTables(`the pinned name ${node.name} is not a valid MATLAB identifier`);
            }
            if (used.has(node.name)) {
                throw badTables(`the name ${node.name} is pinned twice in the mock`);
            }
            used.add(node.name);
        }
    }
    for (const node of nodes) {
        if (node.name === '') {
            const base = rowOf(node.type, node.variant).base;
            for (let k = 1; k <= 1000; k += 1) {
                const candidate = k === 1 ? base : `${base}_${k}`;
                if (!used.has(candidate)) {
                    node.name = candidate;
                    break;
                }
            }
        }
        used.add(node.name);
    }

    // --- the conversion: into the parent's drawable frame, pre-shifted by the drawn offset --
    for (const node of nodes) {
        if (node.type === 'uitab') continue;     // MATLAB sizes a tab; the file writes none
        const offset = 1 + levelOf(node.chain);
        const [L, B] = frameOf(node.parent, H);
        if (node.type === 'uiaxes') {
            // the plot area, not the component box, is what the mock's viewport shows
            const inset = [
                node.rect[0] + AXES_MARGIN.left,
                node.rect[1] + AXES_MARGIN.top,
                node.rect[2] - AXES_MARGIN.left - AXES_MARGIN.right,
                node.rect[3] - AXES_MARGIN.top - AXES_MARGIN.bottom,
            ];
            const e = edgesOf(inset);
            node.position = [e.x0 - L + offset, B - e.y1 + offset, e.w, e.h];
        } else if (node.type === 'uislider') {
            const e = edgesOf(node.rect);
            const py = halfUp(B - (node.rect[1] + node.rect[3] / 2) - SLIDER_HALF_HEIGHT + offset);
            node.position = [e.x0 - L + offset, py, e.w, SLIDER_HEIGHT];
        } else {
            const e = edgesOf(node.rect);
            node.position = [e.x0 - L + offset, B - e.y1 + offset, e.w, e.h];
        }
    }

    // --- the plan ----------------------------------------------------------------------------
    const controls = [{
        name: 'UIFigure', type: 'uifigure', variant: '', parent: '', title: '',
        border: 'none', scroll: '', state: '', rect: null, position: null,
    }];
    const tally = { uifigure: 1 };
    for (const node of nodes) {
        controls.push(planNodeOf(node));
        tally[node.type] = (tally[node.type] ?? 0) + 1;
    }
    return {
        className: classNameFromStem(className),
        root: { w: W, h: H },
        controls,
        report: { states: stateNames, mapped: tally, skipped, unmapped },
    };
}

/**
 * TEXT = generateApp(PLAN) answers the App Designer-style file the writer writes: the exact
 * shape blankTemplate.mjs is the template of and addControlLines inserts - the classdef with
 * the plan's className, the typed public properties block (the pinned classes, the figure
 * first), the private methods block with the startup function and the close-request function
 * (Decision N), createComponents in parent-then-child order - each control one block of a
 * blank line, the '% Create <Base>' comment, the creation call with the pinned arguments
 * ('State', 'numeric'), the Position line, then the texts and values as literals - and the
 * public constructor and delete. The lines end with CRLF and the text ends with a final
 * newline, the way App Designer itself exports a file. The text passes the tool's own syntax
 * gate and re-parses to the plan's controls, values and texts (the round-trip the save gate
 * promises; the tests pin it).
 *
 * Errors:
 *   BadPlan  the argument is not the object planFromRects answered, or the plan's controls
 *            form a parent cycle, so no parent-before-child creation order exists.
 *
 * See also planFromRects, blankAppTemplate, addControlLines.
 */
export function generateApp(plan) {
    if (plan === null || typeof plan !== 'object' || !Array.isArray(plan.controls)
            || typeof plan.className !== 'string' || plan.className === ''
            || plan.root === null || typeof plan.root !== 'object') {
        throw Object.assign(new Error('generateApp needs the plan planFromRects answered.'),
            { code: 'BadPlan' });
    }
    const cls = plan.className;
    const controls = plan.controls;
    const figure = controls.find((control) => control.type === 'uifigure');
    if (figure === undefined) {
        throw Object.assign(new Error('the plan creates no figure.'), { code: 'BadPlan' });
    }
    const fieldWidth = Math.max(11, ...controls.map((control) => control.name.length + 3));
    // The file's control lines go out parent before child (M4b residual 1): a STABLE
    // topological order over the plan's document order - an independent control keeps its
    // place, so a plan that already lists parents first emits byte-for-byte as before. The
    // properties block and createComponents share the order, so the whole text of an
    // early-tab plan matches the equivalent normal-order plan.
    const ordered = stableCreationOrder(controls);
    const lines = [];
    const a = (line) => lines.push(line);

    a(`classdef ${cls} < matlab.apps.AppBase`);
    a('');
    a('    % Properties that correspond to app components');
    a('    properties (Access = public)');
    a(`        UIFigure${' '.repeat(fieldWidth - 8)}% matlab.ui.Figure`);
    for (const control of ordered) {
        if (control.type === 'uifigure') continue;
        a(`        ${control.name.padEnd(fieldWidth)}% ${classOf(control)}`);
    }
    a('    end');
    a('');
    a('    methods (Access = private)');
    a('');
    a('        % Code that executes after component creation');
    a('        function startupFcn(app)');
    a('        end');
    a('');
    a('        % Close function');
    a('        function UIFigureCloseRequest(app, event)');
    a('            delete(app)');
    a('        end');
    a('    end');
    a('');
    a('    % App initialization and construction');
    a('    methods (Access = private)');
    a('');
    a('        % Create UIFigure and components');
    a('        function createComponents(app)');
    a('');
    a('            % Create UIFigure and hide until all components are created');
    a("            app.UIFigure = uifigure('Visible', 'off');");
    a(`            app.UIFigure.Position = [100 100 ${plan.root.w} ${plan.root.h}];`);
    a(`            app.UIFigure.Name = ${q(cls)};`);
    for (const control of ordered) {
        if (control.type === 'uifigure') continue;
        a('');
        a(`            % Create ${rowOf(control.type, control.variant).base}`);
        a(`            app.${control.name} = ${creationCall(control)};`);
        if (Array.isArray(control.position) && control.position.length === 4) {
            a(`            app.${control.name}.Position = [${control.position.join(' ')}];`);
        }
        for (const [name, literal] of propPairs(control)) {
            a(`            app.${control.name}.${name} = ${literal};`);
        }
    }
    a('');
    a('            % Show the figure after all components are created');
    a("            app.UIFigure.Visible = 'on';");
    a('        end');
    a('    end');
    a('');
    a('    methods (Access = public)');
    a('');
    a('        % Construct app');
    a(`        function app = ${cls}`);
    a('');
    a('            % Create and configure components');
    a('            createComponents(app)');
    a('');
    a('            % Register the app with App Designer');
    a('            registerApp(app, app.UIFigure)');
    a('');
    a('            if nargout == 0');
    a('                clear app');
    a('            end');
    a('        end');
    a('');
    a('        % Code that executes before app deletion');
    a('        function delete(app)');
    a('');
    a('            % Delete UIFigure when app is deleted');
    a('            delete(app.UIFigure)');
    a('        end');
    a('    end');
    a('end');
    return `${lines.join('\r\n')}\r\n`;
}

// ===========================================================================
// One mapped entry, as the walk carries it: the plan node's fields, the parent as a node
// reference, and the chain of open containers the nesting offset reads. The kind-specific
// values are normalized here, once: a declared list splits on '|', empty parts dropped; a
// checkbox, a radio or a state button carries a boolean; a dropdown's Value is its first item;
// a slider's value parses to a number when it declares one.
function newNode(item, parent, chain) {
    const node = {
        name: item.name,
        type: item.type,
        variant: item.variant,
        parent,
        title: item.title,
        border: item.type === 'uipanel' && item.variant === 'scrollarea' ? 'none' : 'line',
        scroll: item.type === 'uipanel' && item.variant === 'scrollarea' ? 'on' : '',
        state: item.state,
        rect: item.rect,
        chain,
    };
    switch (item.type) {
        case 'uibutton':
            if (item.variant === 'state') node.value = truthy(item.value);
            break;
        case 'uicheckbox':
        case 'uiradiobutton':
            node.value = truthy(item.value);
            break;
        case 'uieditfield':
            node.value = typeof item.value === 'string' ? item.value : '';
            break;
        case 'uidropdown':
            node.items = splitList(item.value);
            node.value = node.items.length > 0 ? node.items[0] : '';
            break;
        case 'uislider': {
            // an empty value string is no number: Number('') is 0, and the mock said nothing
            // an empty value string is no number: Number('') is 0, and the mock said nothing
            const parsed = typeof item.value === 'string' && item.value.trim() !== ''
                ? Number(item.value) : NaN;
            if (Number.isFinite(parsed)) node.value = parsed;
            break;
        }
        case 'uitextarea':
            node.lines = splitList(item.value);
            break;
        default:
            break;
    }
    return node;
}

// The parent's drawable frame: [L, B], the left and bottom edge of the area the parent's
// children are placed from, in root coordinates. The figure is the root itself; a bordered
// panel or button group is its outer rect moved in 1 px (PANEL_BORDER); a tab has no frame of
// its own - its children use the tab group's outer rect moved in by TAB_INSET (the measured
// content origin, design 11.1), and a control parented straight to the group uses the same
// origin.
function frameOf(parent, rootH) {
    if (parent === null) return [0, rootH];
    if (parent.type === 'uitab') return frameOf(parent.parent, rootH);
    const e = edgesOf(parent.rect);
    const inset = parent.type === 'uipanel' || parent.type === 'uibuttongroup'
        ? (parent.border === 'none' ? 0 : PANEL_BORDER)
        : TAB_INSET;
    return [e.x0 + inset, e.y1 - inset];
}

// The nesting level k of the measured offset (design 11.1): a uipanel or a uibuttongroup
// ancestor counts one each, the tab group with its tab counts one together, the root is 0.
function levelOf(chain) {
    let k = 0;
    let tab = false;
    for (const ancestor of chain) {
        if (ancestor.type === 'uipanel' || ancestor.type === 'uibuttongroup') k += 1;
        else if (ancestor.type === 'uitabgroup' || ancestor.type === 'uitab') tab = true;
    }
    return tab ? k + 1 : k;
}

// The plan node the report and the writer read: the parent as a name, the fields the kind
// carries, no undefined values - the plan survives a JSON round-trip unchanged.
function planNodeOf(node) {
    const out = {
        name: node.name,
        type: node.type,
        variant: node.variant,
        parent: node.parent === null ? '' : node.parent.name,
        title: node.title,
        border: node.border,
        scroll: node.scroll,
        state: node.state,
        rect: node.rect,
        position: node.position ?? null,
    };
    if (node.group !== undefined && node.group !== '') out.group = node.group;
    if (node.value !== undefined) out.value = node.value;
    if (node.items !== undefined) out.items = node.items;
    if (node.lines !== undefined) out.lines = node.lines;
    return out;
}

// ===========================================================================
// The plan's controls in a STABLE parent-before-child order (M4b residual 1): repeatedly
// the first control, in document order, whose parent is the root, unknown, or already
// emitted. An independent control keeps its place, so a normal-order plan is unchanged
// byte for byte; an early tab simply waits for its group. A parent cycle has no first
// candidate: it is refused as BadPlan, never looped on.
function stableCreationOrder(controls) {
    const byName = new Map(controls.map((control) => [control.name, control]));
    const emitted = new Set(['UIFigure']);
    const out = [];
    const remaining = controls.filter((control) => control.type !== 'uifigure');
    while (remaining.length > 0) {
        const idx = remaining.findIndex((control) => control.parent === ''
            || control.parent === 'UIFigure' || !byName.has(control.parent)
            || emitted.has(control.parent));
        if (idx === -1) {
            throw Object.assign(new Error('the plan\'s controls form a parent cycle, '
                + 'so no parent-before-child creation order exists.'), { code: 'BadPlan' });
        }
        const [control] = remaining.splice(idx, 1);
        emitted.add(control.name);
        out.push(control);
    }
    return out;
}

// ===========================================================================
// The literals and the creation calls of the writer. ----------------------------------------

// The PLACEABLE row of the kind and variant - the variant the tables carry is not always a
// row's variant ('scrollarea' is the scrollarea's channel, not a PLACEABLE style), so the
// kind's own default row answers when the variant has none, and a uitab - never a palette
// drop of its own - takes the pinned Tab row its tab group's row carries.
function rowOf(type, variant) {
    const row = placeableOf(type, variant) ?? placeableOf(type, '');
    if (row !== null) return row;
    if (type === 'uitab') {
        const group = placeableOf('uitabgroup', '');
        if (group !== null && group.tab !== undefined) return group.tab;
    }
    return { type, variant: '', class: '', base: type, arg: '', textProp: '', textValue: '' };
}

// The pinned declaration class of the control's kind and variant.
function classOf(control) {
    if (control.type === 'uifigure') return 'matlab.ui.Figure';
    return rowOf(control.type, control.variant).class;
}

// The creation call: the parent (the figure when the plan names none), then the pinned
// creation argument where the kind carries one ('State', 'numeric').
function creationCall(control) {
    const parent = control.parent === '' ? 'UIFigure' : control.parent;
    const arg = rowOf(control.type, control.variant).arg;
    return `${control.type}(app.${parent}${arg === '' ? '' : `, ${arg}`})`;
}

// The property lines a control carries after its Position, in the order the spike's
// generator wrote them: content first. Every text-bearing kind writes its Text (or Title)
// line; a checkbox, a radio or a state button always writes its Value; a slider writes its
// Value when the mock declared one (the contract carries no limits, so no Limits line is
// written and MATLAB's own default stands).
function propPairs(control) {
    const pairs = [];
    switch (control.type) {
        case 'uilabel':
        case 'uibutton':
            pairs.push(['Text', q(control.title)]);
            if (control.type === 'uibutton' && control.variant === 'state') {
                pairs.push(['Value', control.value ? 'true' : 'false']);
            }
            break;
        case 'uicheckbox':
        case 'uiradiobutton':
            pairs.push(['Text', q(control.title)]);
            pairs.push(['Value', control.value ? 'true' : 'false']);
            break;
        case 'uieditfield':
            if (control.variant === 'numeric') pairs.push(['Value', numberLiteral(control.value, 0)]);
            else pairs.push(['Value', q(control.value ?? '')]);
            break;
        case 'uidropdown':
            if (control.items !== undefined && control.items.length > 0) {
                pairs.push(['Items', `{${control.items.map(q).join(', ')}}`]);
                pairs.push(['Value', q(control.value ?? control.items[0])]);
            } else {
                pairs.push(['Value', q('')]);
            }
            break;
        case 'uislider':
            if (typeof control.value === 'number' && Number.isFinite(control.value)) {
                pairs.push(['Value', numberLiteral(control.value)]);
            }
            break;
        case 'uitextarea':
            if (control.lines !== undefined && control.lines.length === 1) {
                pairs.push(['Value', q(control.lines[0])]);
            } else if (control.lines !== undefined && control.lines.length > 1) {
                pairs.push(['Value', `{${control.lines.map(q).join(', ')}}`]);
            }
            break;
        case 'uipanel':
        case 'uitab':
        case 'uibuttongroup':
            pairs.push(['Title', q(control.title)]);
            if (control.type !== 'uitab') {
                if (control.border === 'none') pairs.push(['BorderType', "'none'"]);
                if (control.scroll === 'on') pairs.push(['Scrollable', "'on'"]);
            }
            break;
        default:
            break;
    }
    return pairs;
}

// A MATLAB string literal (M4b #17c, design C7): a physical CR or LF would break the
// single-line literal, so every CR/LF run - LF, CR, CRLF, a run of them - becomes one
// space; then the quote itself doubles, as it always has.
function q(text) {
    return `'${String(text ?? '').replace(/[\r\n]+/g, ' ').replaceAll("'", "''")}'`;
}

// A MATLAB number literal: an integer without its decimal part, a boolean as MATLAB spells it.
function numberLiteral(value, fallback) {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed)) return String(fallback);
    if (Number.isInteger(parsed)) return String(parsed);
    return String(parsed);
}

// ===========================================================================
// Small shapes. ------------------------------------------------------------------------------

// One entry of the walk before its fields are normalized.
function isHidden(rect) {
    return rect[0] === 0 && rect[1] === 0 && rect[2] === 0 && rect[3] === 0;
}

// True for a declared checkbox or radio state that is not one of the false spellings.
function truthy(value) {
    if (typeof value !== 'string') return false;
    return value !== '' && value !== '0' && value !== 'false';
}

// A declared list: the pipe is the separator, the parts trimmed, the empty ones dropped.
function splitList(value) {
    if (typeof value !== 'string' || value === '') return [];
    return value.split('|').map((part) => part.trim()).filter((part) => part !== '');
}

// The half-up rounded edges of a mock rect, the sizes never under one pixel - the rounding
// the spike's generator applied to the four edges before any frame arithmetic.
function edgesOf(rect) {
    const x0 = halfUp(rect[0]);
    const y0 = halfUp(rect[1]);
    const x1 = halfUp(rect[0] + rect[2]);
    const y1 = halfUp(rect[1] + rect[3]);
    return { x0, y0, x1, y1, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

// Half up: the spike's rounding (math.floor(v + 0.5)).
function halfUp(v) {
    return Math.floor(v + 0.5);
}

// The classdef name from the mock's file stem: identifier characters kept, the rest
// underscores, a letter first.
function classNameFromStem(stem) {
    let name = String(stem ?? '').replace(/[^A-Za-z0-9_]/g, '_');
    // a reserved word is a classdef name no file can hold, and MATLAB names stop at 63
    if (!/^[A-Za-z]/.test(name) || MATLAB_KEYWORDS.has(name)) name = `App${name}`;
    return name.slice(0, 63);
}

function badTables(message) {
    return Object.assign(new Error(message), { code: 'BadTables' });
}

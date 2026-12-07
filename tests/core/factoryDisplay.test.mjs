// The factory-display pins (the factory-DISPLAY slice, rulings Q1-Q3): a class method whose
// body is a supported factory shape projects each call into ordinary creation records with
// the real static types, derived creation arguments and reserved internal identities. The
// pins read the PUBLIC reader only - readAppSource and parseComponents - never the internal
// template module. Unsupported shapes keep the base behavior exactly: an assigned factory
// stays a 'unknown' control, an unassigned one stays one unowned statement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { literalOf, sizeList } from '../../src/core/rectsOf.mjs';
import { valueTextOf } from '../../src/web/sessionValues.mjs';
import { layoutOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { solveGrid } from '../../src/core/grid.mjs';

// A small app written here, in the array-of-lines style the other core tests use.
function modelOf(lines) {
    const src = readAppSource(new TextEncoder().encode(lines.join('\n')), 'inline app');
    return parseComponents(src);
}

// The 1-based line that carries SNIPPET, with a message that says so when it is missing.
function lineOf(lines, snippet) {
    const at = lines.findIndex((line) => line.includes(snippet));
    assert.ok(at >= 0, `the app carries the line ${snippet}`);
    return at + 1;
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((entry) => entry.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

// The class body the expansion pins read: supported assigned factories (a defaulted and an
// explicit row height, a numel-sized cell row, an input-carried text), one cosmetic
// non-literal body assignment, one ignored-return caption factory, the sequential reuse of
// one factory variable and one direct anonymous creation.
const MAIN_LINES = [
    'classdef factory_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            g = uigridlayout(app.UIFigure, [1 1]);',
    '            row = app.makeRow(app.UIFigure);',
    '            row2 = app.makeRow(app.UIFigure, 40);',
    '            row.ColumnSpacing = 6;',
    "            lbl = app.unitLabel(app.UIFigure, 'Speed');",
    "            lbl.FontWeight = 'bold';",
    "            r3 = app.cellRow(g, {25, 'fit'});",
    '            c = app.cosmeticLabel(app.UIFigure, 0.5);',
    "            app.sectionCaption(g, 'General');",
    '            uilabel(app.UIFigure);',
    '            u = app.makeRow(app.UIFigure);',
    '            v = uilabel(u);',
    '            u = app.makeRow(app.UIFigure, 30);',
    '            w = uilabel(u);',
    '        end',
    '',
    '        function r = makeRow(parent, h)',
    '            if nargin < 2',
    '                h = 26;',
    '            end',
    '            r = uigridlayout(parent, [1 3]);',
    '            r.RowHeight = h;',
    '            r.ColumnSpacing = 8;',
    '            r.Padding = 0;',
    '        end',
    '',
    '        function l = unitLabel(parent, txt)',
    '            l = uilabel(parent);',
    '            l.Text = txt;',
    '            l.FontSize = 9;',
    '        end',
    '',
    '        function l = cellRow(parent, widths)',
    '            l = uigridlayout(parent, [1 numel(widths)]);',
    '            l.ColumnWidth = widths;',
    "            l.RowHeight = {30, '1x'};",
    '        end',
    '',
    '        function l = cosmeticLabel(parent, shade)',
    '            l = uilabel(parent);',
    '            l.FontColor = shade.DarkColor;',
    '        end',
    '',
    '        function sectionCaption(parent, txt)',
    '            box = uigridlayout(parent, [2 1]);',
    '            cap = uilabel(box);',
    '            cap.Text = txt;',
    "            cap.FontWeight = 'bold';",
    '            cap.Layout.Row = 1;',
    '            cap.Layout.Column = 1;',
    '            rule = uilabel(box);',
    '            rule.BackgroundColor = [0.8 0.8 0.8];',
    '            rule.Layout.Row = 2;',
    '            rule.Layout.Column = 1;',
    '        end',
    '    end',
    'end',
    '',
];

// The class body the fallback pins read: unsupported assigned shapes (a block, a recursion,
// a nested factory call, an assigned result with an extra internal child, a non-literal grid
// size), one unsupported and one supported unassigned factory, and a factory-created grid
// inside a tab.
const FALLBACK_LINES = [
    'classdef fallback_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            a = app.blockRow(app.UIFigure);',
    '            b = app.recurRow(app.UIFigure);',
    '            c = app.nestedRow(app.UIFigure);',
    '            d = app.extraRow(app.UIFigure);',
    '            e = app.exprRow(app.UIFigure);',
    '            app.ghostRow(app.UIFigure);',
    '            app.blockGhost(app.UIFigure);',
    '            tabs = uitabgroup(app.UIFigure);',
    '            t1 = uitab(tabs);',
    '            deep = app.deepRow(t1);',
    '            deep2 = uilabel(deep);',
    '        end',
    '',
    '        function r = blockRow(parent)',
    '            for k = 1:2',
    '                r = uigridlayout(parent, [1 1]);',
    '            end',
    '        end',
    '',
    '        function r = recurRow(parent)',
    '            r = uigridlayout(parent, [1 1]);',
    '            s = app.recurRow(parent);',
    '        end',
    '',
    '        function r = nestedRow(parent)',
    '            r = uigridlayout(parent, [1 1]);',
    '            l = app.helperLabel(parent);',
    '        end',
    '',
    '        function l = helperLabel(parent)',
    '            l = uilabel(parent);',
    '        end',
    '',
    '        function r = extraRow(parent)',
    '            r = uigridlayout(parent, [1 1]);',
    '            l = uilabel(r);',
    '        end',
    '',
    '        function r = exprRow(parent)',
    '            n = 2;',
    '            r = uigridlayout(parent, [1 n]);',
    '        end',
    '',
    '        function ghostRow(parent)',
    '            g = uigridlayout(parent, [1 1]);',
    '            l = uilabel(g);',
    '        end',
    '',
    '        function blockGhost(parent)',
    '            if parent',
    '                g = uigridlayout(parent, [1 1]);',
    '            end',
    '        end',
    '',
    '        function r = deepRow(parent)',
    '            r = uigridlayout(parent, [1 1]);',
    '        end',
    '    end',
    'end',
    '',
];

// The class body the transaction pins read: a mixed line whose factory part must roll back
// with its unownable neighbor, and the all-owned twin.
const TRANS_LINES = [
    'classdef trans_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            t = app.makeRow(app.UIFigure); t2 = q + 1;',
    "            t.Tag = 'kept';",
    "            s = app.makeRow(app.UIFigure); s.Tag = 'kept';",
    '        end',
    '',
    '        function r = makeRow(parent)',
    '            r = uigridlayout(parent, [1 1]);',
    '        end',
    '    end',
    'end',
    '',
];

// ===========================================================================
// Expansion (ruling Q1, brief step 1)

test('a supported assigned factory expands to its real types, parents and provenance', () => {
    const m = modelOf(MAIN_LINES);
    const rowLine = lineOf(MAIN_LINES, 'row = app.makeRow');
    const row = controlOf(m, '$row');
    assert.equal(row.type, 'uigridlayout', 'the returned grid carries its real type');
    assert.equal(row.parent, 'UIFigure');
    assert.equal(row.createLine, rowLine, 'the create line is the call line');
    assert.deepEqual(row.factory, { method: 'makeRow', callLine: rowLine, internal: false },
        'the assigned result carries the factory provenance, not internal');
    const lblLine = lineOf(MAIN_LINES, "app.unitLabel(app.UIFigure, 'Speed')");
    const lbl = controlOf(m, '$lbl');
    assert.equal(lbl.type, 'uilabel');
    assert.equal(lbl.parent, 'UIFigure');
    assert.equal(lbl.createLine, lblLine);
    assert.deepEqual(lbl.factory, { method: 'unitLabel', callLine: lblLine, internal: false });
    assert.ok(!m.unowned.some((entry) => entry.line === rowLine),
        'the supported call line leaves unowned');
});

test('a defaulted and an explicit row height arrive as derived creation arguments', () => {
    const m = modelOf(MAIN_LINES);
    const row = controlOf(m, '$row');
    assert.equal(literalOf(row, 'RowHeight'), 26, 'the nargin default is the effective value');
    assert.equal(valueTextOf(row, 'RowHeight'), '26', 'the derived pair keeps the value text');
    const row2 = controlOf(m, '$row2');
    assert.equal(literalOf(row2, 'RowHeight'), 40, 'the explicit argument wins');
    assert.equal(literalOf(row, 'ColumnSpacing'), 6,
        'the real later line is already the effective value here');
    assert.equal(literalOf(row, 'Padding'), 0);
    for (const name of ['RowHeight', 'ColumnSpacing', 'Padding']) {
        const pair = row.args.find((arg) => arg.paired && arg.name === name);
        assert.ok(pair, `the ${name} pair exists on the creation arguments`);
        assert.equal(pair.derived, true, `${name} is marked derived`);
        assert.equal(pair.factoryMethod, 'makeRow');
        assert.equal(typeof pair.factoryLine, 'number', `${name} carries the body line`);
    }
});

test('numel of a mixed literal width cell sizes the grid and its columns', () => {
    const m = modelOf(MAIN_LINES);
    const r3 = controlOf(m, '$r3');
    assert.deepEqual(r3.gridSize, [1, 2], 'the numel of the literal cell is the column count');
    assert.deepEqual(sizeList(m, r3, 'ColumnWidth'), [25, 'fit'],
        'the cell argument arrives as the column widths');
    assert.deepEqual(sizeList(m, r3, 'RowHeight'), [30, '1x'],
        'the literal cell body default arrives as the row heights');
});

test('derived text arrives from the actual argument; a cosmetic non-literal is omitted', () => {
    const m = modelOf(MAIN_LINES);
    const lbl = controlOf(m, '$lbl');
    assert.equal(literalOf(lbl, 'Text'), 'Speed', 'the text argument substitutes the body input');
    assert.equal(literalOf(lbl, 'FontSize'), 9);
    assert.equal(valueTextOf(lbl, 'FontSize'), '9');
    const cap = controlOf(m, '$lbl');
    const prop = cap.props.find((p) => p.name === 'FontWeight');
    assert.equal(prop.valueText, "'bold'", 'the real later property lands as a prop');
    const c = controlOf(m, '$c');
    assert.equal(c.type, 'uilabel', 'the cosmetic factory is still supported');
    assert.equal(literalOf(c, 'FontColor'), null, 'the non-literal cosmetic value is omitted');
    assert.equal(m.unowned.length, 0,
        `no per-call unowned note for the omitted value: ${JSON.stringify(m.unowned)}`);
    assert.equal(m.problems.filter((p) => p.kind === 'repeatedAssignment').length, 0,
        'no repeated assignment problem is invented');
});

test('a later real property overrides a derived default without a repeated assignment', () => {
    const m = modelOf(MAIN_LINES);
    const row = controlOf(m, '$row');
    assert.deepEqual(sizeList(m, row, 'ColumnSpacing'), [6],
        'the real line wins over the derived default of 8');
    const prop = row.props.find((p) => p.name === 'ColumnSpacing');
    assert.equal(prop.assignmentCount, 1, 'the derived default is not a second assignment');
});

test('the caption factory expands as one three-control unit with reserved identities', () => {
    const m = modelOf(MAIN_LINES);
    const callLine = lineOf(MAIN_LINES, "app.sectionCaption(g, 'General')");
    const box = controlOf(m, `$factory@${callLine}$sectionCaption$box`);
    const cap = controlOf(m, `$factory@${callLine}$sectionCaption$cap`);
    const rule = controlOf(m, `$factory@${callLine}$sectionCaption$rule`);
    assert.equal(box.type, 'uigridlayout');
    assert.deepEqual(box.gridSize, [2, 1]);
    assert.equal(box.parent, '$g', 'the parent resolves through the tracked local');
    assert.equal(cap.parent, box.name, 'the internal label sits on the internal grid');
    assert.equal(rule.parent, box.name);
    for (const control of [box, cap, rule]) {
        assert.equal(control.createLine, callLine, 'the call line attributes all three');
        assert.deepEqual(control.factory,
            { method: 'sectionCaption', callLine, internal: true },
            'the internal controls carry the internal provenance');
    }
    assert.equal(literalOf(cap, 'Text'), 'General');
    assert.equal(literalOf(cap, 'Layout.Row'), 1, 'the literal body placement arrives');
    assert.deepEqual(literalOf(rule, 'BackgroundColor'), [[0.8, 0.8, 0.8]],
        'the literal cosmetic value arrives as a derived pair');
});

test('a supported unassigned factory expands with internal identities', () => {
    const m = modelOf(FALLBACK_LINES);
    const callLine = lineOf(FALLBACK_LINES, 'app.ghostRow(app.UIFigure)');
    const g = controlOf(m, `$factory@${callLine}$ghostRow$g`);
    const l = controlOf(m, `$factory@${callLine}$ghostRow$l`);
    assert.equal(g.type, 'uigridlayout');
    assert.equal(l.parent, g.name);
    assert.equal(g.createLine, callLine);
    assert.ok(!m.unowned.some((entry) => entry.line === callLine),
        'the supported unassigned call line leaves unowned');
});

test('the direct anonymous arm is unchanged', () => {
    const m = modelOf(MAIN_LINES);
    const anonLine = lineOf(MAIN_LINES, 'uilabel(app.UIFigure);');
    const anon = controlOf(m, `$anonymous@${anonLine}`);
    assert.equal(anon.type, 'uilabel');
    assert.equal(anon.anonymous, true);
    assert.equal(anon.factory, undefined, 'a direct creation carries no factory provenance');
});

// ===========================================================================
// Fallback and transaction (brief step 2)

test('unsupported assigned factories keep the unknown control and leak no internals', () => {
    const m = modelOf(FALLBACK_LINES);
    for (const [varName, method] of [['a', 'blockRow'], ['b', 'recurRow'],
        ['c', 'nestedRow'], ['d', 'extraRow'], ['e', 'exprRow']]) {
        const control = controlOf(m, `$${varName}`);
        assert.equal(control.type, 'unknown', `${method} keeps the unknown type`);
        assert.equal(control.factory, undefined, `${method} carries no factory provenance`);
    }
    assert.ok(!m.controls.some((control => control.name.includes('extraRow'))),
        'the extra internal child of an assigned factory never reaches the model');
    const leaked = m.controls.filter((control) => /^\$factory@/.test(control.name))
        .map((control) => control.name);
    assert.deepEqual(leaked.filter((name) => !name.includes('ghostRow') && !name.includes('deepRow')),
        [], 'no other internal projection leaks');
});

test('an unsupported unassigned factory stays one unowned statement', () => {
    const m = modelOf(FALLBACK_LINES);
    const callLine = lineOf(FALLBACK_LINES, 'app.blockGhost(app.UIFigure)');
    const entries = m.unowned.filter((entry) => entry.line === callLine);
    assert.equal(entries.length, 1, 'exactly one unowned entry for the call');
    assert.equal(entries[0].kind, 'statement');
    assert.equal(m.controls.filter((control) => control.name.includes('blockGhost')).length, 0,
        'no projection reaches the model');
});

test('non-method, nested and root factory calls stay as at base', () => {
    const lines = [
        'classdef base_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            x = app.notAMethod(app.UIFigure);',
        '            if true',
        '                nestedRow = app.makeRow(app.UIFigure);',
        '            end',
        '            root = app.makeRow(app.UIFigure);',
        '        end',
        '',
        '        function r = makeRow(parent)',
        '            r = uigridlayout(parent, [1 1]);',
        '        end',
        '    end',
        'end',
        '',
    ];
    const m = modelOf(lines);
    const entry = m.unowned.find((e) => e.text.includes('notAMethod'));
    assert.ok(entry, 'the non-method call stays unowned');
    assert.equal(entry.kind, 'statement');
    const nested = m.unowned.find((e) => e.kind === 'nested' && e.text.includes('nestedRow'));
    assert.ok(nested, 'the nested factory call stays one unowned nested entry');
    const root = m.unowned.find((e) => e.text.includes('root = app.makeRow'));
    assert.ok(root, 'a variable named root stays unowned');
    assert.equal(m.controls.find((c) => c.name === '$root'), undefined);
    assert.equal(m.controls.find((c) => c.name === '$nestedRow'), undefined);
});

test('interleaved and reused factory locals count sequentially', () => {
    const m = modelOf(MAIN_LINES);
    const u = controlOf(m, '$u');
    const v = controlOf(m, '$v');
    const u2 = controlOf(m, '$u$2');
    const w = controlOf(m, '$w');
    assert.equal(u.type, 'uigridlayout');
    assert.equal(u2.type, 'uigridlayout');
    assert.equal(literalOf(u2, 'RowHeight'), 30);
    assert.equal(v.parent, u.name, 'the interleaved direct creation binds to the first row');
    assert.equal(w.parent, u2.name, 'the later direct creation binds to the reused row');
});

test('a mixed line with a factory part rolls back all or nothing', () => {
    const m = modelOf(TRANS_LINES);
    const mixedLine = lineOf(TRANS_LINES, 't2 = q + 1');
    const entries = m.unowned.filter((entry) => entry.line === mixedLine);
    assert.equal(entries.length, 1, 'the mixed line is one unowned entry');
    assert.ok(entries[0].text.includes('t2 = q + 1'), 'the entry text is the whole line');
    assert.equal(m.controls.find((c) => c.name === '$t'), undefined,
        'the rollback leaves no control for the factory part');
    assert.ok(m.unowned.some((entry) => entry.text.includes("t.Tag = 'kept'")),
        'the later t.Tag is unowned: the map never advanced');
    const s = controlOf(m, '$s');
    assert.equal(s.type, 'uigridlayout', 'the all-owned line still expands');
    assert.equal(s.props[0].valueText, "'kept'", 'the same-line property lands');
    assert.ok(!m.unowned.some((entry) => entry.text.includes("s.Tag = 'kept'")),
        'the all-owned line leaves unowned');
});

// ===========================================================================
// The hidden-tab gate (brief step 2)

// The solve the layout reads: every grid's own answer from the rough rows.
function solveOf() {
    return (model, roughRows) => {
        const answers = new Map();
        for (const grid of model.controls) {
            if (grid.type !== 'uigridlayout') continue;
            const row = roughRows.find((entry) => entry.name === grid.name);
            if (row === undefined) continue;
            answers.set(grid.name, solveGrid(gridParamsOf(grid, row, model), () => null));
        }
        return answers;
    };
}

test('hidden-tab descendants stay off the canvas after expansion', () => {
    const m = modelOf(FALLBACK_LINES);
    const layout = layoutOf(m, new Map(), solveOf());
    for (const name of ['$deep', '$deep2']) {
        const entry = layout.controls.find((e) => e.name === name);
        assert.ok(entry, `the layout entry ${name} remains`);
        assert.equal(entry.rect, null, `${name} keeps rect null`);
        assert.equal(entry.onCanvas, false, `${name} does not become on-canvas`);
    }
});

// ===========================================================================
// The real instance-signature pins (fix round 1, finding F1): the real methods carry the
// leading `app` receiver input - `function r = formRow(app, parent, colWidths, h)` - so the
// call's actual arguments bind from the SECOND input on. The nargin default counts the
// receiver the way MATLAB does, so `if nargin < 4` defaults the fourth input. These pins
// are the representation the real file exercises; they must never regress to receiver-less
// signatures alone.

const INSTANCE_LINES = [
    'classdef instance_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            g = uigridlayout(app.UIFigure, [1 1]);',
    "            row = app.formRow(app.UIFigure, {25, 'fit'});",
    '            row2 = app.formRow(app.UIFigure, {40, 40}, 30);',
    "            lbl = app.unitLabel(app.UIFigure, 'Speed');",
    "            app.sectionCaption(g, 'General');",
    '        end',
    '',
    '        function r = formRow(app, parent, colWidths, h)',
    '            if nargin < 4',
    '                h = 26;',
    '            end',
    '            r = uigridlayout(parent, [1 numel(colWidths)]);',
    '            r.RowHeight = h;',
    '            r.ColumnWidth = colWidths;',
    '            r.ColumnSpacing = 8;',
    '            r.Padding = 0;',
    '        end',
    '',
    '        function l = unitLabel(app, parent, txt)',
    '            l = uilabel(parent);',
    '            l.Text = txt;',
    '            l.FontSize = 9;',
    '        end',
    '',
    '        function sectionCaption(app, parent, txt)',
    '            box = uigridlayout(parent, [2 1]);',
    '            cap = uilabel(box);',
    '            cap.Text = txt;',
    '            cap.Layout.Row = 1;',
    '            rule = uilabel(box);',
    '            rule.Layout.Row = 2;',
    '        end',
    '    end',
    'end',
    '',
];

test('a receiver-carrying factory binds the actual arguments from the second input on', () => {
    const m = modelOf(INSTANCE_LINES);
    const row = controlOf(m, '$row');
    assert.equal(row.type, 'uigridlayout', 'the receiver input never swallows the parent');
    assert.equal(row.parent, 'UIFigure', 'the first actual argument is the parent');
    assert.deepEqual(row.gridSize, [1, 2], 'the second actual argument sizes the grid');
    assert.equal(literalOf(row, 'RowHeight'), 26,
        'the nargin default counts the receiver: nargin < 4 defaults the fourth input');
    assert.deepEqual(sizeList(m, row, 'ColumnWidth'), [25, 'fit']);
    assert.equal(literalOf(row, 'ColumnSpacing'), 8);
    assert.equal(literalOf(row, 'Padding'), 0);
    const row2 = controlOf(m, '$row2');
    assert.equal(literalOf(row2, 'RowHeight'), 30, 'the third actual argument is the height');
    assert.deepEqual(row2.gridSize, [1, 2]);
    const lbl = controlOf(m, '$lbl');
    assert.equal(lbl.type, 'uilabel');
    assert.equal(lbl.parent, 'UIFigure');
    assert.equal(literalOf(lbl, 'Text'), 'Speed', 'the text argument substitutes the input');
    assert.equal(literalOf(lbl, 'FontSize'), 9);
    assert.equal(m.unowned.length, 0,
        `the receiver-carrying calls leave no unowned entry: ${JSON.stringify(m.unowned)}`);
});

test('a receiver-carrying caption factory keeps the reserved identities', () => {
    const m = modelOf(INSTANCE_LINES);
    const callLine = lineOf(INSTANCE_LINES, "app.sectionCaption(g, 'General')");
    const box = controlOf(m, `$factory@${callLine}$sectionCaption$box`);
    const cap = controlOf(m, `$factory@${callLine}$sectionCaption$cap`);
    const rule = controlOf(m, `$factory@${callLine}$sectionCaption$rule`);
    assert.equal(box.parent, '$g', 'the parent actual binds past the receiver');
    assert.equal(cap.parent, box.name);
    assert.equal(rule.parent, box.name);
    assert.equal(literalOf(cap, 'Text'), 'General');
    for (const control of [box, cap, rule]) {
        assert.equal(control.createLine, callLine);
        assert.deepEqual(control.factory,
            { method: 'sectionCaption', callLine, internal: true });
    }
});

// ===========================================================================
// The conservative boundaries (fix round 1, finding F3): a template without a control, a
// numel over a cell that is not wholly literal, a present empty argument, and a size matrix
// that is not exactly [m, n] never project, and no partial projection ever reaches the model.

const BOUNDARY_LINES = [
    'classdef boundary_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            a = app.noControl(app.UIFigure);',
    '            b = app.badCell(app.UIFigure, {25, marker});',
    '            c = app.emptyArg(app.UIFigure, );',
    '            d = app.wideGrid(app.UIFigure);',
    '            e = app.selfParent(app.UIFigure);',
    '        end',
    '',
    '        function r = noControl(app, parent)',
    '            marker = 1;',
    '        end',
    '',
    '        function r = badCell(app, parent, ws)',
    '            r = uigridlayout(parent, [1 numel(ws)]);',
    '        end',
    '',
    '        function r = emptyArg(app, parent, h)',
    '            if nargin < 3',
    '                h = 12;',
    '            end',
    '            r = uigridlayout(parent, [1 1]);',
    '            r.RowHeight = h;',
    '        end',
    '',
    '        function r = wideGrid(app, parent)',
    '            r = uigridlayout(parent, [1 2 3]);',
    '        end',
    '',
    '        function r = selfParent(app, parent)',
    '            r = uigridlayout(app, [1 1]);',
    '        end',
    '    end',
    'end',
    '',
];

test('the conservative boundaries keep every boundary call unprojected', () => {
    const m = modelOf(BOUNDARY_LINES);
    for (const varName of ['a', 'b', 'c', 'd', 'e']) {
        const control = controlOf(m, `$${varName}`);
        assert.equal(control.type, 'unknown', `$${varName} keeps the unknown fallback`);
        assert.equal(control.factory, undefined, `$${varName} carries no factory provenance`);
    }
    assert.equal(m.controls.filter((control) => /^\$factory@/.test(control.name)).length, 0,
        'no internal projection leaks from a boundary call');
    // the whole-call honesty: an unsupported call contributes exactly nothing, not a prefix
    const leaked = m.controls.filter((control) => control.type !== 'unknown'
        && control.name.startsWith('$')
        && !['$UIFigure', '$g'].includes(control.name));
    assert.deepEqual(leaked.map((control) => control.name), [],
        'no partial projection of a boundary call reaches the model');
});

// ===========================================================================
// The derived-Layout placement pin (final-review fix wave, finding F-R1): a factory that
// creates the Row 2 control BEFORE the Row 1 control must place both by their derived
// Layout args, never by creation order. All three seams read the derived args - the
// model's row/column/gridPlaced, autoPlacedOf, and the layout's gridIndexOf - with the
// call-line precedence, so a real later property would still win.

const REVERSED_LINES = [
    'classdef rev_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 200 200];',
    '            g = uigridlayout(app.UIFigure, [2 1]);',
    '            g.RowHeight = {100, 100};',
    "            b = app.captionBottom(g, 'bottom');",
    "            t = app.captionTop(g, 'top');",
    '        end',
    '',
    '        function l = captionBottom(app, parent, txt)',
    '            l = uilabel(parent);',
    '            l.Text = txt;',
    '            l.Layout.Row = 2;',
    '            l.Layout.Column = 1;',
    '        end',
    '',
    '        function l = captionTop(app, parent, txt)',
    '            l = uilabel(parent);',
    '            l.Text = txt;',
    '            l.Layout.Row = 1;',
    '            l.Layout.Column = 1;',
    '        end',
    '    end',
    'end',
    '',
];

test('a reversed-creation-order factory places by its derived Layout args', () => {
    const m = modelOf(REVERSED_LINES);
    const b = controlOf(m, '$b');
    const t = controlOf(m, '$t');
    // the exact cells follow the derived Layout args, not the creation order: the first
    // created control stands in row 2, the second in row 1
    assert.equal(b.row, 2);
    assert.equal(b.column, 1);
    assert.equal(b.gridPlaced, true, 'the derived Layout args place the control');
    assert.equal(b.autoPlaced, false, 'the control is not auto-placed past its derived cell');
    assert.equal(t.row, 1);
    assert.equal(t.column, 1);
    assert.equal(t.gridPlaced, true);
    assert.equal(t.autoPlaced, false);
    // the exact rects follow the same cells: the row 1 control is above the row 2 control
    const layout = layoutOf(m, new Map(), solveOf());
    const bEntry = layout.controls.find((entry) => entry.name === '$b');
    const tEntry = layout.controls.find((entry) => entry.name === '$t');
    assert.deepEqual(bEntry.rect, [10, -20, 180, 100]);
    assert.deepEqual(tEntry.rect, [10, 90, 180, 100]);
    assert.equal(bEntry.onCanvas, true);
    assert.equal(tEntry.onCanvas, true);
});

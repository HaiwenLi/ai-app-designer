// The local factory-RHS pins (the factory-RHS slice, rulings Q1-Q5): a bare local assignment
// x = app.m(...) whose m names a class method owns a synthetic local control of literal type
// 'unknown' - name through syntheticNameOf, the local map advancing so later properties bind
// to the latest creation, one classifier inside the existing factory arm. The layout honors
// the unknown subtree: no rectangle row, no solve, no diagnostic beneath an unknown parent,
// through one cycle-safe ancestry predicate shared by rectsOf and sessionLayout. The write
// paths keep the local contract: bare-variable literal edits, the standing local refusals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { rectsOf, inUnknownSubtree } from '../../src/core/rectsOf.mjs';
import { layoutOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { makeOp, makeDeleteControl, makeReparentControl } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';

// A small app written here, in the array-of-lines style the other core tests use.
function modelOf(lines) {
    const src = readAppSource(new TextEncoder().encode(lines.join('\n')), 'inline app');
    return parseComponents(src);
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((entry) => entry.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

// The class body the classification pins read. Two rebinding rows, two rebinding labels, one
// non-method call, an app-bound factory parent and an interleaved direct creation.
const FACTORY_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            row = app.makeRow(app.UIFigure);',
    "            row.Tag = 'first';",
    '            row = app.makeRow(app.UIFigure);',
    "            row.Tag = 'second';",
    '            lbl = app.makeLabel(row);',
    "            lbl.Text = 'hi';",
    '            lbl = app.makeLabel(app.Panel);',
    "            lbl.HorizontalAlignment = 'center';",
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [10 10 200 200];',
    '            x = app.notAMethod(app.UIFigure);',
    "            x.Tag = 'nope';",
    '        end',
    '',
    '        function l = makeRow(parent)',
    '            l = uigridlayout(parent, [1 1]);',
    '        end',
    '',
    '        function l = makeLabel(parent)',
    '            l = uilabel(parent);',
    '        end',
    '    end',
    'end',
    '',
];

// ===========================================================================
// Classification (rulings Q1-Q3)

test('a top-level local factory creation owns a synthetic control of its real type', () => {
    const m = modelOf(FACTORY_LINES);
    const row = controlOf(m, '$row');
    // the supported makeRow body projects its real type (design Q3); the unknown type
    // remains only for unsupported factory bodies (the SUBTREE fixture below keeps one)
    assert.equal(row.type, 'uigridlayout', 'the projected type is the body type');
    assert.equal(row.parent, 'UIFigure');
    assert.equal(row.createLine, 13, 'the creation line is the statement line');
    assert.ok(!m.unowned.some((entry) => entry.line === 13), 'the creation line leaves unowned');
});

test('a reused factory variable takes the next existing ordinal, interleaved with locals', () => {
    const m = modelOf(FACTORY_LINES);
    const row2 = controlOf(m, '$row$2');
    assert.equal(row2.type, 'uigridlayout');
    assert.equal(row2.createLine, 15);
    // the interleaved direct local creation counts the ordinary way
    const lbl = controlOf(m, '$lbl');
    assert.equal(lbl.parent, '$row$2', 'the parent is the variable currently tracked');
    const lbl2 = controlOf(m, '$lbl$2');
    assert.equal(lbl2.parent, 'Panel');
});

test('later local properties bind to the latest accepted creation', () => {
    const m = modelOf(FACTORY_LINES);
    const row = controlOf(m, '$row');
    const row2 = controlOf(m, '$row$2');
    assert.deepEqual(row.props.map((p) => p.name), ['Tag'], 'the first row keeps the first Tag');
    assert.equal(row.props[0].valueText, "'first'");
    assert.equal(row2.props[0].valueText, "'second'", 'the second Tag binds to the latest row');
    const lbl = controlOf(m, '$lbl');
    const lbl2 = controlOf(m, '$lbl$2');
    assert.deepEqual(lbl.props.map((p) => p.name), ['Text']);
    assert.ok(lbl2.props.some((p) => p.name === 'HorizontalAlignment'),
        'the later HorizontalAlignment belongs to $lbl$2, not $lbl');
});

test('a non-method call is never a factory creation; its local stays untracked', () => {
    const m = modelOf(FACTORY_LINES);
    const entry = m.unowned.find((e) => e.line === 23);
    assert.ok(entry, 'the non-method call stays unowned');
    assert.equal(entry.kind, 'statement');
    assert.equal(m.controls.find((c) => c.localVar === 'x'), undefined, 'x is never tracked');
    const tag = m.unowned.find((e) => e.line === 24);
    assert.ok(tag, 'the untracked variable property stays unowned');
    assert.equal(tag.kind, 'statement');
});

test('a nested factory call and a local named root stay as at base', () => {
    const lines = FACTORY_LINES.slice();
    lines.splice(13, 0, '            if true', '                nestedRow = app.makeRow(app.UIFigure);', '            end');
    const m = modelOf(lines);
    const entry = m.unowned.find((e) => e.kind === 'nested' && e.text.includes('nestedRow = app.makeRow'));
    assert.ok(entry, 'the nested factory call is one unowned nested entry');
    assert.equal(entry.kind, 'nested');
    const rootLines = FACTORY_LINES.slice();
    rootLines[12] = '            root = app.makeRow(app.UIFigure);';
    const rm = modelOf(rootLines);
    assert.equal(rm.controls.find((c) => c.name === '$root'), undefined,
        'a variable named root is never tracked');
    assert.ok(rm.unowned.some((e) => e.line === 13), 'the root assignment stays unowned');
});

test('an unresolved factory parent still owns the unknown local and binds later props', () => {
    const lines = FACTORY_LINES.slice();
    lines[12] = '            u = app.makeRow(mysteryVar);';
    lines[13] = "            u.Tag = 'q';";
    const m = modelOf(lines);
    const u = controlOf(m, '$u');
    assert.equal(u.type, 'unknown');
    assert.equal(u.parent, '', 'the parent stays empty when nothing resolves it');
    const tag = m.unowned.find((e) => e.line === 13 || e.line === 14);
    assert.ok(!tag, 'the creation and the later u.Tag line are owned, not unowned');
    const prop = u.props.find((p) => p.name === 'Tag');
    assert.ok(prop, 'the later u.Tag binds to the owned unknown control');
});

test('one line joins owned only when every part is owned; the locals map rolls back', () => {
    const lines = FACTORY_LINES.slice();
    lines[12] = '            t = app.makeRow(app.UIFigure); t2 = q + 1;';
    lines[13] = "            t.Tag = 'kept';";
    const m = modelOf(lines);
    const entry = m.unowned.find((e) => e.line === 13);
    assert.ok(entry, 'the mixed line is one unowned entry');
    assert.equal(m.unowned.filter((e) => e.line === 13).length, 1, 'exactly one entry for the line');
    assert.equal(entry.text.includes('t2 = q + 1'), true, 'the entry text is the whole line');
    assert.equal(m.controls.find((c) => c.name === '$t'), undefined,
        'the rollback leaves no control for the first part');
    assert.ok(m.unowned.some((e) => e.line === 14 && e.text.includes("t.Tag = 'kept'")),
        'the later t.Tag is unowned: the map never advanced');

    const good = FACTORY_LINES.slice();
    good[12] = "            s = app.makeRow(app.UIFigure); s.Tag = 'kept';";
    const gm = modelOf(good);
    const s = controlOf(gm, '$s');
    assert.equal(s.type, 'uigridlayout');
    assert.equal(s.createLine, 13, 'the owned parts share the line number');
    assert.equal(s.props[0].valueText, "'kept'", 'the same-line property lands');
    assert.ok(!gm.unowned.some((e) => e.line === 13), 'the all-owned line leaves unowned');
    const row = controlOf(gm, '$row');
    assert.equal(row.createLine, 15, 'the sequential map advances past the mixed-free line');
});

// ===========================================================================
// The unknown-subtree layout gate (ruling Q4)

const SUBTREE_LINES = [
    'classdef subtree_app < matlab.apps.AppBase',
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
    '            r = app.makeRow(app.UIFigure);',
    '            g = uigridlayout(r, [1 1]);',
    '            g.Layout.Row = 1;',
    '            g.Layout.Column = 1;',
    '            c = uilabel(g);',
    '            c.Layout.Row = 1;',
    '            c.Layout.Column = 1;',
    '            p = uilabel(r);',
    '            p.Position = [10 10 50 20];',
    '            out = uilabel(app.UIFigure);',
    '            out.Position = [200 200 60 22];',
    '        end',
    '',
    '        function l = makeRow(parent)',
    '            for k = 1:2',
    '                l = uigridlayout(parent, [1 1]);',
    '            end',
    '        end',
    '    end',
    'end',
    '',
];

// The solve the layout reads: the grids' own answers from the rough rows, or a synthetic
// failed answer for one grid, by name.
function solveOf(failedName = '') {
    return (model, roughRows) => {
        const answers = new Map();
        const byName = new Map(model.controls.map((control) => [control.name, control]));
        for (const grid of model.controls) {
            if (grid.type !== 'uigridlayout') continue;
            if (grid.name === failedName) {
                answers.set(grid.name, { failed: true, reason: 'synthetic failure' });
                continue;
            }
            const row = roughRows.find((entry) => entry.name === grid.name);
            if (row === undefined) continue;
            answers.set(grid.name, solveGrid(gridParamsOf(grid, row, model), () => null));
        }
        return answers;
    };
}

test('the ancestry predicate answers the unknown subtree and stops on cycles', () => {
    const m = modelOf(SUBTREE_LINES);
    const byName = new Map(m.controls.map((control) => [control.name, control]));
    assert.equal(inUnknownSubtree(byName.get('$r'), byName), true, 'the unknown control itself');
    assert.equal(inUnknownSubtree(byName.get('$g'), byName), true, 'the grid descendant');
    assert.equal(inUnknownSubtree(byName.get('$c'), byName), true, 'the grid-placed descendant');
    assert.equal(inUnknownSubtree(byName.get('$p'), byName), true, 'the positioned descendant');
    assert.equal(inUnknownSubtree(byName.get('$out'), byName), false, 'the control outside');
    // a cycle without an unknown answers false and terminates
    const a = { name: 'a', type: 'uilabel', parent: 'b' };
    const b = { name: 'b', type: 'uilabel', parent: 'a' };
    const loop = new Map([[a.name, a], [b.name, b]]);
    assert.equal(inUnknownSubtree(a, loop), false, 'a plain parent cycle stops at false');
    // a cycle through an unknown answers true and terminates
    b.type = 'unknown';
    assert.equal(inUnknownSubtree(a, loop), true, 'a cycle through an unknown stops at true');
    // a parent nothing names stops at false
    assert.equal(inUnknownSubtree({ name: 'x', type: 'uilabel', parent: 'ghost' }, byName), false);
});

test('no subtree control has a rough row; the outside control keeps its row', () => {
    const m = modelOf(SUBTREE_LINES);
    const rows = rectsOf(m);
    const names = rows.map((row) => row.name);
    assert.ok(!names.includes('$r'), 'the unknown parent has no row');
    assert.ok(!names.includes('$g'), 'the grid descendant has no rough row');
    assert.ok(!names.includes('$c'), 'the grid-placed descendant has no rough row');
    assert.ok(!names.includes('$p'), 'the positioned descendant has no rough row');
    assert.ok(names.includes('$out'), 'the outside control keeps its row');
});

test('every layout entry stays with rect null and onCanvas false; nothing names the subtree', () => {
    const m = modelOf(SUBTREE_LINES);
    const layout = layoutOf(m, new Map(), solveOf());
    const names = layout.controls.map((entry) => entry.name);
    for (const name of ['$r', '$g', '$c', '$p']) {
        assert.ok(names.includes(name), `the entry ${name} remains`);
        const entry = layout.controls.find((e) => e.name === name);
        assert.equal(entry.rect, null, `${name} has rect null`);
        assert.equal(entry.onCanvas, false, `${name} is not on the canvas`);
    }
    assert.ok(layout.diagnostics.every((line) =>
        !['$r', '$g', '$c', '$p'].some((name) => line.includes(name))),
    `no diagnostic names the subtree: ${JSON.stringify(layout.diagnostics)}`);
    const out = layout.controls.find((e) => e.name === '$out');
    assert.equal(out.onCanvas, true, 'the outside positioned control is unchanged');
    assert.deepEqual(out.rect, [200, 200, 60, 22]);
});

test('even a synthetic failed answer for the subtree grid is ignored', () => {
    const m = modelOf(SUBTREE_LINES);
    const layout = layoutOf(m, new Map(), solveOf('$g'));
    assert.ok(layout.diagnostics.every((line) => !line.includes('$g')),
        'the failed synthetic answer names nothing');
    const g = layout.controls.find((e) => e.name === '$g');
    assert.equal(g.rect, null);
    assert.equal(g.onCanvas, false);
});

test('an ordinary parent cycle does not loop the layout', () => {
    // a plain parent cycle away from the unknown: the layout answers and terminates
    const m = modelOf(SUBTREE_LINES);
    m.controls.find((c) => c.name === '$out').parent = '$p';
    m.controls.find((c) => c.name === '$p').parent = '$out';
    const layout = layoutOf(m, new Map(), solveOf());
    assert.ok(Array.isArray(layout.controls), 'the layout answers with no loop');
});

// ===========================================================================
// The write paths (ruling Q5)

test('a literal property edit of a local factory control writes the bare variable', () => {
    const m = modelOf(FACTORY_LINES);
    const [op, reason] = makeOp(m, 'setProperty', '$row', 'Tag', "'edited'");
    assert.equal(reason, '', `the literal edit is owned: ${reason}`);
    assert.equal(op.expect, "            row.Tag = 'first';");
    assert.equal(op.text, "            row.Tag = 'edited';",
        'the written line carries the bare variable');
    assert.ok(!op.text.includes('app.$'), 'no written line ever carries app.$');
    const [out, report] = applyOps(m, [op]);
    assert.equal(out.lines[op.line - 1], "            row.Tag = 'edited';",
        'the replay writes the bare-variable line');
    assert.deepEqual(report.applied, [true], 'the replay applies the edit');
    const second = makeOp(m, 'setProperty', '$row$2', 'Tag', "'also'");
    assert.equal(second[1], '', 'the rebound control edits its own line');
    assert.equal(second[0].text, "            row.Tag = 'second';".replace("'second'", "'also'"),
        'the second row edits the second line');
});

test('the local factory refusals are the existing local-container sentences', () => {
    const m = modelOf(FACTORY_LINES);
    const [del, delReason] = makeDeleteControl(m, ['$row']);
    assert.equal(del, null);
    assert.equal(delReason, 'the control $row is a local container, so it cannot be deleted');
    const [rep, repReason] = makeReparentControl(m, '$row', 'UIFigure');
    assert.equal(rep, null);
    assert.equal(repReason, 'the control $row is a local container, so it cannot be reparented');
    // an app-bound child of a local factory parent keeps the local-parent refusal
    const childLines = FACTORY_LINES.slice();
    childLines.splice(13, 0, '            app.Child = uilabel(row);');
    const cm = modelOf(childLines);
    const child = cm.controls.find((c) => c.name === 'Child');
    assert.ok(child, 'the app-bound child under the factory parent is owned');
    const [childRep, childReason] = makeReparentControl(cm, 'Child', 'UIFigure');
    assert.equal(childRep, null);
    assert.ok(childReason.includes('local'), `the local-parent refusal stays: ${childReason}`);
});

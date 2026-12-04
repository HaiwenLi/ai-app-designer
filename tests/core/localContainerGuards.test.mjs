// The guards on the local ('$'-prefixed) names (Task 5): every structural planner refuses a
// local name before any other refusal - the delete also when a descendant the delete would
// take is local - and the setPosition planner refuses a local name, so no written line can
// ever carry app.$. makeAddControl refuses a local parent, canMove answers false so a drag
// does not start, the applyOps replay skips a hand-built structural op on a local name
// without rewriting a line, and the page says every refusal in its locked Chinese sentence.
// setProperty is not guarded - the literal edits of a local control are the point of the
// slice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import {
    makeRenameControl,
    makeDeleteControl,
    makeReparentControl,
    makeReorderControl,
    makeOp,
} from '../../src/core/makeOp.mjs';
import { makeAddControl } from '../../src/core/place.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { canMove } from '../../src/core/rectsOf.mjs';
import { structuralRefusalZh } from '../../src/web/gestures.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The model of the grid-idiom fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('local_grid_app.m'), 'local_grid_app.m');
    return parseComponents(src);
}

// The model of a small app written here, in the array-of-lines style the other core tests use.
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

// An app-bound panel whose child a local variable creates: the delete of the panel would take
// the local child $c out of the file with it.
const PANEL_LINES = [
    'classdef panel_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '            app.UIFigure = uifigure(\'Visible\', \'off\');',
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [10 10 200 200];',
    '',
    '            c = uilabel(app.Panel);',
    '            c.Position = [10 10 60 22];',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// A local pixel panel beside an app-bound button: the button cannot be moved into the panel,
// and a new control cannot be dropped there either.
const LOCAL_PANEL_LINES = [
    'classdef local_panel_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Btn',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '            app.UIFigure = uifigure(\'Visible\', \'off\');',
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            p = uipanel(app.UIFigure);',
    '            p.Position = [10 10 200 200];',
    '',
    '            app.Btn = uibutton(app.UIFigure);',
    '            app.Btn.Position = [30 30 100 22];',
    '        end',
    '',
    '    end',
    'end',
    '',
];

test('rename, delete, reorder, and reparent of a local container are refused', async () => {
    const m = await fixtureModel();

    const cases = [
        [makeRenameControl(m, '$gMain', 'Grid2'),
            'the control $gMain is a local container, so it cannot be renamed'],
        [makeDeleteControl(m, ['$gMain']),
            'the control $gMain is a local container, so it cannot be deleted'],
        [makeReorderControl(m, '$grp', 'forward'),
            'the control $grp is a local container, so it cannot be reordered'],
        [makeReparentControl(m, '$modeA', 'UIFigure'),
            'the control $modeA is a local container, so it cannot be reparented'],
    ];
    for (const [[op, reason], sentence] of cases) {
        assert.equal(op, null, `the op was planned: ${reason}`);
        assert.equal(reason, sentence);
    }
});

test('a structural op does not pull a local descendant out', () => {
    const m = modelOf(PANEL_LINES);

    const [op, reason] = makeDeleteControl(m, ['Panel']);
    assert.equal(op, null, `the delete was planned: ${reason}`);
    assert.equal(reason, 'the control $c is a local container, so it cannot be deleted');
});

test('moving into a local panel is refused', async () => {
    const m = modelOf(LOCAL_PANEL_LINES);

    const [reparent, reparentWhy] = makeReparentControl(m, 'Btn', '$p');
    assert.equal(reparent, null, `the reparent was planned: ${reparentWhy}`);
    assert.equal(reparentWhy,
        'the parent $p is a local container, so a control cannot be moved into it');

    const [add, addWhy] = makeAddControl(m, { type: 'uibutton', parent: '$p', point: [50, 50] });
    assert.equal(add, null, `the drop was planned: ${addWhy}`);
    assert.equal(addWhy,
        'the parent $p is a local container, so a new control cannot be placed in it');

    const fixture = await fixtureModel();
    assert.equal(canMove(controlOf(fixture, '$modeA')), false, 'a drag does not start');
});

test('setPosition of a local control is refused', async () => {
    const m = await fixtureModel();

    const [op, reason] = makeOp(m, 'setPosition', '$modeA', [10, 10, 80, 22], '');
    assert.deepEqual(op, [], `the op was planned: ${JSON.stringify(op)}`);
    assert.match(reason, /Position/);
    assert.equal(reason, 'the control $modeA is a local container, so its Position cannot be edited');
});

// A control with a literal Position that a LATER unowned statement overrides (canMove true,
// the later edit refuses the rebase), beside a grid-placed child, beside a local panel: the
// local parent sentence must win over both control-side refusals, the order the applyOps
// replay skip already checks.
const ORDER_LINES = [
    'classdef order_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Later',
    '        Grid',
    '        Cell',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '            app.UIFigure = uifigure(\'Visible\', \'off\');',
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            p = uipanel(app.UIFigure);',
    '            p.Position = [10 10 200 200];',
    '',
    '            app.Later = uilabel(app.UIFigure);',
    '            app.Later.Position = [10 10 100 22];',
    '            app.Later.Position = round(offset);',
    '',
    '            app.Grid = uigridlayout(app.UIFigure);',
    '            app.Cell = uilabel(app.Grid);',
    '            app.Cell.Layout.Row = 1;',
    '            app.Cell.Layout.Column = 1;',
    '        end',
    '',
    '    end',
    'end',
    '',
];

test('the local parent refusal precedes the control refusals it would shadow', () => {
    const m = modelOf(ORDER_LINES);

    // a later unowned statement overrides app.Later.Position, and a move into $p is still
    // refused with the parent sentence first - the applyOps replay skip's own order
    const [laterOp, laterWhy] = makeReparentControl(m, 'Later', '$p');
    assert.equal(laterOp, null, `the reparent was planned: ${laterWhy}`);
    assert.equal(laterWhy,
        'the parent $p is a local container, so a control cannot be moved into it');

    // the same for a grid-placed child: the parent sentence, never the grid one
    const [cellOp, cellWhy] = makeReparentControl(m, 'Cell', '$p');
    assert.equal(cellOp, null, `the reparent was planned: ${cellWhy}`);
    assert.equal(cellWhy,
        'the parent $p is a local container, so a control cannot be moved into it');
});

test('applyOps skips a hand-built rename', async () => {
    const m = await fixtureModel();

    const [out, report] = applyOps(m, { kind: 'renameControl', from: '$gMain', to: 'Grid2' });
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped.length, 1);
    assert.equal(report.skipped[0].opIndex, 1);
    assert.equal(report.skipped[0].reason,
        'the control $gMain is a local container, so it cannot be renamed');
    assert.deepEqual(out.lines, m.lines, 'no line was rewritten');
});

test('the page says the refusal in Chinese', async () => {
    assert.equal(
        structuralRefusalZh('the control $gMain is a local container, so it cannot be renamed'),
        '局部容器 $gMain 不能改名');
    assert.equal(
        structuralRefusalZh('the control $gMain is a local container, so it cannot be deleted'),
        '局部容器 $gMain 不能删除');
    assert.equal(
        structuralRefusalZh('the control $modeA is a local container, so it cannot be reparented'),
        '局部容器 $modeA 不能重挂');
    assert.equal(
        structuralRefusalZh('the control $grp is a local container, so it cannot be reordered'),
        '局部容器 $grp 不能重排');
    assert.equal(
        structuralRefusalZh('the parent $p is a local container, so a control cannot be moved into it'),
        '不能把控件移入局部容器 $p');

    // the add sentence goes through the place mapper, under the name it already has
    const gestures = await import('../../src/web/gestures.mjs');
    assert.equal(typeof gestures.reasonToChinese, 'function', 'the place mapper is exported');
    assert.equal(
        gestures.reasonToChinese('the parent $p is a local container, so a new control cannot be placed in it'),
        '不能在局部容器 $p 里新建控件');
});

// An app-bound button and a grid child created INSIDE local containers: the creation lines
// name the bare variables, which no rewrite may replace, so a reparent out of a local
// container is refused (the slice-B review fix).
const LOCAL_CHILD_LINES = [
    'classdef local_child_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Btn',
    '        Cell',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '            app.UIFigure = uifigure(\'Visible\', \'off\');',
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            p = uipanel(app.UIFigure);',
    '            p.Position = [10 10 200 200];',
    '',
    '            g = uigridlayout(p, [1 1]);',
    '',
    '            app.Btn = uibutton(p);',
    '            app.Btn.Position = [10 10 100 22];',
    '',
    '            app.Cell = uilabel(g);',
    '            app.Cell.Layout.Row = 1;',
    '            app.Cell.Layout.Column = 1;',
    '        end',
    '',
    '    end',
    'end',
    '',
];

test('a reparent out of a local container is refused, planner and replay the same sentence', () => {
    const m = modelOf(LOCAL_CHILD_LINES);
    const sentence = 'the control Btn is created in the local container $p, '
        + 'so its parent cannot be rewritten';

    // the planner refuses an app-bound control whose current parent is a local container
    // (the figure is the '' target, the way every reparent names it)
    const [op, reason] = makeReparentControl(m, 'Btn', '');
    assert.equal(op, null, `the reparent was planned: ${reason}`);
    assert.equal(reason, sentence);

    // the replay skip agrees: a hand-built op never rewrites a line, and says the same
    const [out, report] = applyOps(m, { kind: 'reparentControl', name: 'Btn', parent: '' });
    assert.deepEqual(report.applied, [false]);
    assert.equal(report.skipped.length, 1);
    assert.equal(report.skipped[0].reason, sentence);
    assert.deepEqual(out.lines, m.lines, 'no line was rewritten');

    // the origin sentence precedes the control's own refusals (grid-placed), the order
    // the applyOps replay skip checks
    const [cellOp, cellWhy] = makeReparentControl(m, 'Cell', '');
    assert.equal(cellOp, null, `the reparent was planned: ${cellWhy}`);
    assert.equal(cellWhy,
        'the control Cell is created in the local container $g, so its parent cannot be rewritten');

    // '$root' is the figure's other spelling, never a local container: the origin guard
    // carries the exclusion its siblings do (the in-house review's belt nit)
    const belt = modelOf(LOCAL_CHILD_LINES);
    belt.controls.find((entry) => entry.name === 'Btn').parent = '$root';
    const [rootOp, rootWhy] = makeReparentControl(belt, 'Btn', '');
    assert.notEqual(rootOp, null, `the $root parent spelling refused: ${rootWhy}`);
});

test('addCallback of a local control is refused with the local sentence', async () => {
    const m = await fixtureModel();

    // the family rule (a local name refuses before any other refusal) reaches the callback
    // planner: no app.$ binding line may be written for a synthetic name
    const [op, reason] = makeOp(m, 'addCallback', '$innerBtn', 'ButtonPushedFcn', '');
    assert.deepEqual(op, [], `the op was planned: ${reason}`);
    assert.equal(reason, 'the control $innerBtn is a local container, so it cannot gain a callback');
});

test('the page says the origin refusal in Chinese', () => {
    assert.equal(
        structuralRefusalZh('the control Btn is created in the local container $p, '
            + 'so its parent cannot be rewritten'),
        '控件 Btn 创建于局部容器 $p，其父级无法改写');
});

// ===========================================================================
// The factory-RHS slice: the factory reparent refusal's zh mapping. The structural move's
// mapper is the only table the sentence can reach: the press refuses before any edit, so
// the inspector, the status bar and the toolbar's mapper never see it.
test('the factory reparent refusal says the zh sentence', () => {
    assert.equal(
        structuralRefusalZh('the control FlBtn is created by a call the tool does not own, so it cannot be reparented'),
        '控件 FlBtn 由工具不拥有的调用创建，不能重挂');
});

// The anonymous controls of Task C (unassigned creations): a top-level, non-uifigure
// ui call with no assignment and a resolvable parent becomes a first-class control with
// the reserved name `$anonymous@<firstLine>` and `anonymous: true`; every name-dependent
// write refuses with its anonymous sentence on the planner AND the replay; the literal
// creation pairs still edit; the zh surfaces speak the anonymous family. No evaluation,
// no `app.$` write, no locals-map advance, no parallel layout path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents, fileTokenOf } from '../../src/core/parseComponents.mjs';
import { anonymousNameOf, isAnonymousName } from '../../src/core/anonymousControls.mjs';
import {
    makeRenameControl,
    makeDeleteControl,
    makeReparentControl,
    makeReorderControl,
    makeOp,
} from '../../src/core/makeOp.mjs';
import { makeAddControl } from '../../src/core/place.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { structuralRefusalZh, refusalFor, reasonToChinese } from '../../src/web/gestures.mjs';
import { reasonToChinese as inspectorZh } from '../../src/web/inspector.mjs';
import { reasonToChinese as statusbarZh } from '../../src/web/statusbar.mjs';
import { fixtureBytes } from '../helpers/env.mjs';
import { layoutOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';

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

// The layout of a model, the way the scratch probes compute it: every grid solved with
// whole 80x22 controls, no tab shown (the first tab shows, later ones hide).
function layoutOfModel(model) {
    const solve = (m, roughRows) => {
        const answers = new Map();
        for (const grid of m.controls) {
            if (grid.type !== 'uigridlayout') continue;
            const row = roughRows.find((entry) => entry.name === grid.name);
            if (row === undefined) continue;
            answers.set(grid.name, solveGrid(gridParamsOf(grid, row, m), () => [80, 22]));
        }
        return answers;
    };
    return layoutOf(model, new Map(), solve);
}

// A local grid whose child an unassigned call creates: the shape the fixture holds at line 62.
const ANON_LINES = [
    'classdef anon_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '            app.UIFigure = uifigure(\'Visible\', \'off\');',
    '            app.UIFigure.Position = [100 100 400 300];',
    '',
    '            g = uigridlayout(app.UIFigure, [2 1]);',
    '            lbl = uilabel(g, \'Text\', \'Kept\');',
    '            lbl.Layout.Row = 1;',
    '',
    '            uibutton(g, \'Text\', \'Loose\');',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// ---------------------------------------------------------------------------
// The reserved identity (design Q2).

test('the reserved namespace is the classifier alone', () => {
    assert.equal(anonymousNameOf(62), '$anonymous@62');
    assert.equal(isAnonymousName('$anonymous@62'), true);
    assert.equal(isAnonymousName('$anonymous@x'), false);
    assert.equal(isAnonymousName('$anonymous@'), false);
    assert.equal(isAnonymousName('anonymous@62'), false);
    assert.equal(isAnonymousName('$gMain'), false);
    assert.equal(isAnonymousName('Btn'), false);
    assert.equal(isAnonymousName(62), false);
    assert.equal(isAnonymousName(null), false);
});

// ---------------------------------------------------------------------------
// The classifier (design Q1).

test('a resolvable unassigned creation becomes an anonymous control', async () => {
    const model = await fixtureModel();
    const anon = controlOf(model, '$anonymous@62');
    assert.equal(anon.anonymous, true);
    assert.equal(anon.type, 'uibutton');
    assert.equal(anon.parent, '$gMain$2');
    assert.equal(anon.createLine, 62);
    assert.deepEqual(anon.gridSize, null);
    assert.ok(anon.args.some((arg) => arg.name === 'Text' && arg.valueText === "'Loose'"),
        `the creation args carry the Text pair: ${JSON.stringify(anon.args)}`);
    // the whole unowned entry leaves; the unresolved parent keeps its exact kind
    assert.equal(model.unowned.filter((e) => e.kind === 'unassignedCreation').length, 0);
    assert.ok(model.unowned.some((e) => e.kind === 'unresolvedParent'),
        'the unresolved-parent entry stays');
    // existing controls gain no anonymous field
    const kept = controlOf(model, '$gMain');
    assert.equal(kept.anonymous, undefined);
});

test('nested, unresolved-parent and figure unassigned calls keep their unowned kinds', () => {
    const model = modelOf([
        'classdef keep_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            if true',
        '                uibutton(g);',
        '            end',
        '            uilabel(missing, \'Text\', \'No\');',
        '            uifigure(\'Visible\', \'off\');',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    assert.equal(model.controls.filter((c) => c.anonymous === true).length, 0);
    const kinds = model.unowned.map((e) => e.kind);
    assert.ok(kinds.includes('unassignedCreation'), 'the unassigned kinds stay');
    assert.equal(model.unowned.filter((e) => e.kind === 'unassignedCreation').length, 3,
        `the three unownable calls stay unowned: ${JSON.stringify(model.unowned)}`);
});

test('two anonymous parts on one line stay ONE whole unowned entry', () => {
    const model = modelOf([
        'classdef two_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            uibutton(g); uilabel(g);',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    assert.equal(model.controls.filter((c) => c.anonymous === true).length, 0);
    assert.equal(model.unowned.filter((e) => e.kind === 'unassignedCreation').length, 1,
        `the demoted line stays one whole entry: ${JSON.stringify(model.unowned)}`);
});

test('one anonymous plus one owned part may join the owned world', () => {
    const model = modelOf([
        'classdef join_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            g = uigridlayout(app.UIFigure, [1 2]);',
        '            app.Btn = uibutton(g, \'Text\', \'Kept\'); uilabel(g, \'Text\', \'Loose\');',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    assert.equal(model.controls.length, 4); // uifigure, the grid, the app button, the anonymous one
    const anon = model.controls.find((c) => c.anonymous === true);
    assert.ok(anon !== undefined, 'the anonymous part is owned');
    assert.equal(anon.name, anonymousNameOf(12));
    assert.equal(model.controls.find((c) => c.name === 'Btn').anonymous, undefined);
});

// ---------------------------------------------------------------------------
// The layout (design Q4): the anonymous control rides the existing readers.

test('the anonymous control rides autoPlaced and the grid scan', async () => {
    const model = await fixtureModel();
    const anon = controlOf(model, '$anonymous@62');
    assert.equal(anon.autoPlaced, true, 'the anonymous control is auto-placed by the scan');
});

// ---------------------------------------------------------------------------
// The safe writes (design Q5): literal creation pairs edit, identity survives a reparse.

test('a literal creation pair edits, applies and reparses to the same identity', async () => {
    const model = modelOf(ANON_LINES);
    const anon = controlOf(model, '$anonymous@17');
    const [op, reason] = makeOp(model, 'setProperty', anon.name, 'Text', "'Changed'");
    assert.equal(reason, '', `the Text edit is planned: ${reason}`);
    assert.ok(!op.text.includes('app.$'), `no app.$ write: ${op.text}`);
    const [outModel, report] = applyOps(model, op);
    assert.deepEqual(report.skipped, []);
    assert.equal(report.applied[0], true);
    const after = modelOf(outModel.lines);
    const again = controlOf(after, '$anonymous@17');
    assert.equal(again.anonymous, true);
    const text = again.args.find((arg) => arg.name === 'Text');
    assert.equal(text.valueText, "'Changed'");
});

test('the anonymous Position edit refuses before any other refusal', async () => {
    const model = modelOf(ANON_LINES);
    const anon = controlOf(model, '$anonymous@17');
    const [, reason] = makeOp(model, 'setPosition', anon.name, 'Position', [1, 2, 3, 4]);
    assert.equal(reason, 'the control $anonymous@17 is anonymous, so its Position cannot be edited');
    const [, propReason] = makeOp(model, 'setProperty', anon.name, 'Position', '[1 2 3 4]');
    assert.equal(propReason, 'the control $anonymous@17 is anonymous, so its Position cannot be edited');
    const [, cbReason] = makeOp(model, 'addCallback', anon.name, 'ButtonPushed', 'onPush');
    assert.equal(cbReason, 'the control $anonymous@17 is anonymous, so it cannot gain a callback');
});

// ---------------------------------------------------------------------------
// The structural refusals (design Q5): planner AND replay, byte-identical lines.

test('every structural planner refuses an anonymous target with its sentence', async () => {
    const model = modelOf(ANON_LINES);
    const name = '$anonymous@17';
    const cases = [
        [() => makeDeleteControl(model, [name]), `the control ${name} is anonymous, so it cannot be deleted`],
        [() => makeRenameControl(model, name, 'New'), `the control ${name} is anonymous, so it cannot be renamed`],
        [() => makeReparentControl(model, name, ''), `the control ${name} is anonymous, so it cannot be reparented`],
        [() => makeReorderControl(model, name, 'forward'), `the control ${name} is anonymous, so it cannot be reordered`],
    ];
    for (const [run, expected] of cases) {
        const [op, reason] = run();
        assert.equal(op, null, `${expected}: no op`);
        assert.equal(reason, expected);
    }
});

test('a delete closure holding an anonymous descendant refuses anonymously', () => {
    const model = modelOf([
        'classdef closure_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            app.Panel = uipanel(app.UIFigure);',
        '            app.Panel.Position = [10 10 200 200];',
        '            g = uigridlayout(app.Panel, [1 1]);',
        '            uibutton(g, \'Text\', \'Loose\');',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    const [op, reason] = makeDeleteControl(model, ['Panel']);
    assert.equal(op, null);
    assert.ok(reason.startsWith('the control $anonymous@'), `the anonymous sentence: ${reason}`);
    assert.equal(reason, `the control $anonymous@14 is anonymous, so it cannot be deleted`);
});

test('an anonymous parent refuses the reparent and the placement', () => {
    const model = modelOf(ANON_LINES);
    const name = '$anonymous@17';
    const [op, reason] = makeReparentControl(model, '$lbl', name);
    assert.equal(op, null);
    assert.equal(reason, `the parent ${name} is anonymous, so a control cannot be moved into it`);
    const [addOp, addReason] = makeAddControl(model, {
        type: 'uibutton', parent: name, point: [10, 10],
    });
    assert.equal(addOp, null);
    assert.equal(addReason, `the parent ${name} is anonymous, so a new control cannot be placed in it`);
});

test('every hand-crafted replay skips with the planner words and writes no byte', async () => {
    const model = modelOf(ANON_LINES);
    const name = '$anonymous@17';
    const before = model.lines.join('\n');
    const ops = [
        { kind: 'setPosition', control: name, prop: 'Position', line: 17, expect: model.lines[16],
            text: '        app.$anonymous@17.Position = [1 2 3 4];' },
        { kind: 'addCallback', control: name, prop: 'ButtonPushed', line: 17, expect: model.lines[16],
            text: '        app.$anonymous@17.ButtonPushed = createCallbackFcn(app, @onPush, true);',
            anchorLine: 17 },
        { kind: 'deleteControl', names: [name] },
        { kind: 'renameControl', from: name, to: 'New' },
        { kind: 'reparentControl', name, parent: '' },
        { kind: 'reparentControl', name: '$lbl', parent: name },
        { kind: 'reorderControl', name, direction: 'forward' },
        { kind: 'addControl', parent: name, position: [10, 10, 60, 22],
            components: [{ name: 'PlacedBtn', type: 'uibutton', variant: '', props: [] }] },
    ];
    const [out, report] = applyOps(model, ops);
    assert.equal(report.applied.every((a) => a === false), true, 'every replay op skips');
    const reasons = report.skipped.map((entry) => entry.reason);
    assert.ok(reasons.some((r) => r === `the control ${name} is anonymous, so its Position cannot be edited`),
        `the Position skip: ${JSON.stringify(reasons)}`);
    assert.ok(reasons.some((r) => r === `the control ${name} is anonymous, so it cannot gain a callback`));
    assert.ok(reasons.some((r) => r === `the control ${name} is anonymous, so it cannot be deleted`),
        `the delete skip: ${JSON.stringify(reasons)}`);
    assert.ok(reasons.some((r) => r === `the control ${name} is anonymous, so it cannot be renamed`));
    assert.ok(reasons.some((r) => r === `the control ${name} is anonymous, so it cannot be reparented`));
    assert.ok(reasons.some((r) => r === `the control ${name} is anonymous, so it cannot be reordered`));
    assert.ok(reasons.some((r) => r === `the parent ${name} is anonymous, so a control cannot be moved into it`));
    assert.ok(reasons.some((r) => r === `the parent ${name} is anonymous, so a new control cannot be placed in it`));
    assert.equal(out.lines.join('\n'), before, 'the returned lines are byte-identical');
});

test('a literal Text value may itself carry the reserved name as string data', () => {
    const model = modelOf(ANON_LINES);
    const anon = controlOf(model, '$anonymous@17');
    const [op, reason] = makeOp(model, 'setProperty', anon.name, 'Text', "'$anonymous@17'");
    assert.equal(reason, '', `the literal edit is planned: ${reason}`);
    const [out, report] = applyOps(model, op);
    assert.equal(report.applied[0], true, `the edit applies: ${JSON.stringify(report.skipped)}`);
    const after = modelOf(out.lines);
    const again = controlOf(after, '$anonymous@17');
    assert.equal(again.args.find((arg) => arg.name === 'Text').valueText, "'$anonymous@17'");
});

test('malformed reserved-like text cannot crash the replay and follows ordinary rules', () => {
    const model = modelOf(ANON_LINES);
    const before = model.lines.join('\n');
    // the malformed shape sits in CODE (not string data) on an ordinary target's line:
    // no crash, the ordinary expect rule answers
    const op = { kind: 'setPosition', control: '$lbl', prop: 'Position', line: 14,
        expect: model.lines[13], text: '        app.UIFigure.Position = $anonymous@x + 1;' };
    const [out, report] = applyOps(model, op);
    // the ordinary rule: the expect line matches, so the write goes through - the point
    // is that nothing crashed and no anonymous sentence fired
    assert.equal(report.applied[0], true);
    assert.deepEqual(report.skipped, []);
    assert.equal(out.lines[13], '        app.UIFigure.Position = $anonymous@x + 1;');
});

test('a forged edit whose text hides the reserved name still refuses by target', () => {
    const model = modelOf(ANON_LINES);
    const name = '$anonymous@17';
    const before = model.lines.join('\n');
    // op.text names another control: no reserved name anywhere in the written line, so
    // only the target-based guard can refuse these
    const ops = [
        { kind: 'setPosition', control: name, prop: 'Position', line: 17,
            expect: model.lines[16], text: '        app.UIFigure.Position = [1 2 3 4];' },
        { kind: 'setProperty', control: name, prop: 'Position', line: 17,
            expect: model.lines[16], text: '        app.UIFigure.Position = [1 2 3 4];' },
        { kind: 'addCallback', control: name, prop: 'ButtonPushed', line: 17,
            expect: model.lines[16],
            text: '        app.UIFigure.ButtonPushed = createCallbackFcn(app, @onPush, true);' },
    ];
    const [out, report] = applyOps(model, ops);
    assert.equal(report.applied.every((a) => a === false), true, 'every forged op skips');
    const reasons = report.skipped.map((entry) => entry.reason);
    assert.equal(reasons[0], `the control ${name} is anonymous, so its Position cannot be edited`);
    assert.equal(reasons[1], `the control ${name} is anonymous, so its Position cannot be edited`);
    assert.equal(reasons[2], `the control ${name} is anonymous, so it cannot gain a callback`);
    assert.equal(out.lines.join('\n'), before, 'no byte written');
});

// ---------------------------------------------------------------------------
// The fix round's focused coverage pins (green on the current implementation,
// each genuinely asserting the behavior).

test('a continued unassigned creation keeps one stable anonymous identity', () => {
    const model = modelOf([
        'classdef cont_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            uibutton(g, ...',
        '                \'Text\', \'Loose\');',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    const anon = model.controls.filter((c) => c.anonymous === true);
    assert.equal(anon.length, 1);
    assert.equal(anon[0].name, anonymousNameOf(12), 'the identity is the FIRST line');
    assert.equal(anon[0].args.find((arg) => arg.name === 'Text').valueText, "'Loose'");
});

test('nested, unresolved and figure boundaries keep their exact kind and reason', () => {
    const model = modelOf([
        'classdef keep_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            if true',
        '                uibutton(g);',
        '            end',
        '            uilabel(missing, \'Text\', \'No\');',
        '            uifigure(\'Visible\', \'off\');',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    const entryAt = (line) => model.unowned.find((e) => e.line === line);
    // the nested unassigned call: the whole-statement entry of the if line (exact base words)
    assert.deepEqual(entryAt(12), {
        line: 12, endLine: 14,
        text: '            if true\n                uibutton(g);\n            end',
        kind: 'statement',
        reason: 'the statement is not a control, a property or a callback',
    });
    assert.deepEqual(entryAt(13), {
        line: 13, endLine: 13,
        text: '                uibutton(g);',
        kind: 'unassignedCreation',
        reason: 'the statement creates a control but does not assign it',
    });
    assert.deepEqual(entryAt(15), {
        line: 15, endLine: 15,
        text: '            uilabel(missing, \'Text\', \'No\');',
        kind: 'unassignedCreation',
        reason: 'the statement creates a control but does not assign it',
    });
    assert.deepEqual(entryAt(16), {
        line: 16, endLine: 16,
        text: '            uifigure(\'Visible\', \'off\');',
        kind: 'unassignedCreation',
        reason: 'the statement creates a control but does not assign it',
    });
});

test('ordinary anonymous-named locals never collide with the reserved namespace', () => {
    const model = modelOf([
        'classdef collide_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            anonymous = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Btn = uibutton(anonymous);',
        '            anonymous = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Two = uibutton(anonymous);',
        '        end',
        '',
        '    end',
        'end',
        '',
    ]);
    const names = model.controls.map((c) => c.name);
    assert.ok(names.includes('$anonymous'), 'the ordinary local keeps its synthetic name');
    assert.ok(names.includes('$anonymous$2'),
        `the REBIND carries the ordinal shape a real file can hold: ${JSON.stringify(names)}`);
    assert.equal(model.controls.find((c) => c.name === 'Two').parent, '$anonymous$2',
        'the second app-bound button sits on the rebind');
    assert.equal(isAnonymousName('$anonymous'), false);
    assert.equal(isAnonymousName('$anonymous$2'), false,
        'even an ordinal-shaped synthetic local is never a reserved name');
    assert.equal(fileTokenOf('$anonymous@62'), '',
        'the reserved name has no file token - no writer ever finds a variable head');
    assert.equal(fileTokenOf('$anonymous'), 'anonymous',
        'an ordinary synthetic local still answers its variable');
});

test('an anonymous child under a B1b unknown parent draws nothing', () => {
    const model = modelOf([
        'classdef b1b_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            app.UIFigure.Position = [100 100 400 300];',
        '            r = app.makeThing();',
        '            uibutton(r);',
        '        end',
        '',
        '        function obj = makeThing(obj)',
        '            obj = uipanel(obj);',
        '        end',
        '    end',
        'end',
        '',
    ]);
    const anon = model.controls.find((c) => c.anonymous === true);
    assert.ok(anon !== undefined, 'the anonymous control exists');
    assert.equal(anon.parent, '$r');
    assert.equal(anon.autoPlaced, false, 'an unknown parent gives no auto cell');
    const placed = layoutOfModel(model);
    const row = placed.controls.find((entry) => entry.name === anon.name);
    assert.ok(row !== undefined);
    assert.equal(row.rect, null, 'no rect');
    assert.equal(row.onCanvas, false, 'not on canvas');
    assert.ok(!placed.diagnostics.some((d) => d.includes(anon.name)),
        `no diagnostic names it: ${JSON.stringify(placed.diagnostics)}`);
    assert.equal(model.unowned.length, 0, 'no unowned entry either');
    assert.ok(!rectsOf(model).some((row) => row.name === anon.name),
        'the anonymous name is absent from the rough-row table');
});

test('a hidden-tab anonymous child has a rect but is off canvas', async () => {
    const model = await fixtureModel();
    const anon = controlOf(model, '$anonymous@62');
    const placed = layoutOfModel(model);
    const row = placed.controls.find((entry) => entry.name === anon.name);
    assert.ok(row !== undefined);
    assert.ok(Array.isArray(row.rect), `the rect exists: ${JSON.stringify(row.rect)}`);
    assert.equal(row.onCanvas, false, 'the tab is hidden, so the rect is not on canvas');
    assert.ok(Array.isArray(row.cell), 'the grid scan gives the cell');
});

test('an outside ordinary control keeps its own placement', async () => {
    const model = await fixtureModel();
    const modeA = controlOf(model, '$modeA');
    const placed = layoutOfModel(model);
    const row = placed.controls.find((entry) => entry.name === modeA.name);
    assert.ok(row !== undefined);
    assert.equal(row.onCanvas, true, 'the ordinary control is on canvas');
    assert.equal(row.rect[2], 80);
    assert.equal(row.rect[3], 22, 'the rect is the Position the file writes');
});

// ---------------------------------------------------------------------------
// The zh surfaces (design Q5): every reachable surface speaks the anonymous family.

test('the anonymous sentences map on every zh surface', () => {
    const name = '$anonymous@17';
    assert.equal(inspectorZh(`the control ${name} is anonymous, so its Position cannot be edited`),
        `匿名控件 ${name} 的位置不能在此修改`);
    assert.equal(statusbarZh(`the control ${name} is anonymous, so its Position cannot be edited`),
        `匿名控件 ${name} 的位置不能在此修改`);
    assert.equal(inspectorZh(`the control ${name} is anonymous, so it cannot gain a callback`),
        `匿名控件 ${name} 不能添加回调`);
    assert.equal(structuralRefusalZh(`the control ${name} is anonymous, so it cannot be deleted`),
        `匿名控件 ${name} 不能删除`);
    assert.equal(structuralRefusalZh(`the control ${name} is anonymous, so it cannot be renamed`),
        `匿名控件 ${name} 不能改名`);
    assert.equal(structuralRefusalZh(`the control ${name} is anonymous, so it cannot be reparented`),
        `匿名控件 ${name} 不能重挂`);
    assert.equal(structuralRefusalZh(`the control ${name} is anonymous, so it cannot be reordered`),
        `匿名控件 ${name} 不能重排`);
    assert.equal(structuralRefusalZh(`the parent ${name} is anonymous, so a control cannot be moved into it`),
        `不能把控件移入匿名控件 ${name}`);
    assert.equal(reasonToChinese(`the parent ${name} is anonymous, so a new control cannot be placed in it`),
        `不能在匿名控件 ${name} 里新建控件`);
    assert.equal(refusalFor([{ name, type: 'uibutton' }]), `匿名控件 ${name} 不能拖动`);
});

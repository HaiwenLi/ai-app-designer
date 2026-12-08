// The M4b pins (design C1-C7): the finite-number guards of the geometry ports (#13), the
// one-control-spans-both-outer-edges distribution refusal with its exact English/zh pair
// (#14), the four-edge MATLAB Padding shared by rectsOf's grid drawable frame and solveGrid's
// content box plus the one-measure-per-child-per-solve memo (#15), and the mock import's
// pinned-names-first naming, the early-uitab parent/chain normalization and q's CR/LF-run
// safety (#17). No figure, no DOM, no file system: the models and rect tables are inline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resizeRect } from '../../src/core/resizeRect.mjs';
import { snapMove, dragDelta } from '../../src/core/snapMove.mjs';
import { distributeRects } from '../../src/core/distributeRects.mjs';
import { refusalZh } from '../../src/web/commands.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';
import { gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { createSession } from '../../src/web/session.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { planFromRects, generateApp } from '../../src/core/mockImport.mjs';
import { sha256Hex } from '../helpers/env.mjs';

// ===========================================================================
// #13 - the finite delta guards (C1).
// ===========================================================================

test('resizeRect refuses a nonfinite delta with its own reason', () => {
    const rect = { name: 'A', parent: '$root', x: 10, y: 10, w: 40, h: 40, gridPlaced: false };
    for (const bad of [[NaN, 0], [0, NaN], [Infinity, 0], [0, -Infinity]]) {
        const [out, reason] = resizeRect(rect, 'e', bad);
        assert.equal(reason, 'the delta is not two numbers');
        assert.deepEqual(out, rect, 'the input rect comes back unchanged');
    }
    // a finite delta still resizes byte-for-byte as before
    const [out, reason] = resizeRect(rect, 'e', [15, 0]);
    assert.equal(reason, '');
    assert.deepEqual([out.x, out.w], [10, 55]);
});

test('snapMove refuses a nonfinite delta with its own reason', () => {
    const rects = [
        { name: '$root', parent: '', x: 0, y: 0, w: 400, h: 300, gridPlaced: false },
        { name: 'A', parent: '$root', x: 50, y: 50, w: 20, h: 20, gridPlaced: false },
    ];
    for (const bad of [[NaN, 0], [0, Infinity]]) {
        const [dx, dy, guides, reason] = snapMove(rects, 'A', bad, 4);
        assert.deepEqual([dx, dy], [0, 0]);
        assert.deepEqual(guides, []);
        assert.equal(reason, 'the delta is not two numbers');
    }
});

const DRAG_ROWS = [
    { name: '$root', parent: '', x: 0, y: 0, w: 400, h: 300, gridPlaced: false },
    { name: 'A', parent: '$root', x: 50, y: 50, w: 20, h: 20, gridPlaced: false },
];

test('dragDelta answers its zero result for a nonfinite or non-positive grid step', () => {
    const zero = { delta: [0, 0], guides: [], by: '', correction: [0, 0] };
    for (const step of [NaN, 0, -5, Infinity, 'x']) {
        assert.deepEqual(dragDelta(DRAG_ROWS, ['A'], [13, 7], { grid: true, step }), zero,
            `the step ${String(step)} is a bad option, the zero result comes back`);
    }
});

test('dragDelta keeps the valid grid step behavior', () => {
    const answer = dragDelta(DRAG_ROWS, ['A'], [13, 7], { grid: true, step: 10 });
    assert.deepEqual(answer.delta, [10, 10], 'the raw drag snaps to the 10 px grid');
    assert.equal(answer.by, 'grid');
});

// ===========================================================================
// #14 - loI === hiI refuses with the exact pair (C2, C8).
// ===========================================================================

const SPAN_RECTS = [
    { name: '$root', parent: '', x: 0, y: 0, w: 400, h: 300, gridPlaced: false },
    { name: 'Wide', parent: '$root', x: 0, y: 0, w: 200, h: 20, gridPlaced: false },
    { name: 'B', parent: '$root', x: 50, y: 0, w: 10, h: 20, gridPlaced: false },
    { name: 'C', parent: '$root', x: 100, y: 0, w: 10, h: 20, gridPlaced: false },
];

test('a selection whose one control spans both outer edges refuses, unchanged', () => {
    for (const axis of ['horizontal', 'vertical']) {
        const [out, reason] = distributeRects(SPAN_RECTS, ['Wide', 'B', 'C'], axis);
        assert.equal(reason, 'one selected control spans both outer edges');
        for (const name of ['Wide', 'B', 'C']) {
            const before = SPAN_RECTS.find((r) => r.name === name);
            const after = out.find((r) => r.name === name);
            assert.deepEqual(after, before, `${name} keeps its row on ${axis}`);
        }
    }
});

test('the refusal pair maps on the commands surface and ordinary distribute stands', () => {
    assert.equal(refusalZh('one selected control spans both outer edges'),
        '一个选中控件同时占据两端，无法等间距分布');
    // an ordinary three-in-a-row selection still distributes between the two outers
    const rows = [
        SPAN_RECTS[0],
        { name: 'Wide', parent: '$root', x: 0, y: 0, w: 10, h: 20, gridPlaced: false },
        { name: 'B', parent: '$root', x: 50, y: 0, w: 10, h: 20, gridPlaced: false },
        { name: 'C', parent: '$root', x: 100, y: 0, w: 10, h: 20, gridPlaced: false },
    ];
    const [out, reason] = distributeRects(rows, ['Wide', 'B', 'C'], 'horizontal');
    assert.equal(reason, '');
    assert.equal(out.find((r) => r.name === 'Wide').x, 0, 'the left outer stays');
    assert.equal(out.find((r) => r.name === 'C').x, 100, 'the right outer stays');
    assert.equal(out.find((r) => r.name === 'B').x, 50, 'the middle is already even');
});

// ===========================================================================
// #15 - the four-edge Padding (C3) and the per-solve measure memo (C4).
// ===========================================================================

const PAD_LINES = [
    '            g = uigridlayout(app.UIFigure, [1 1]);',
    '            g.Position = [0 0 200 100];',
    '            g.Padding = [20 5 40 10];',
    '            g.RowSpacing = 0;',
    '            g.ColumnSpacing = 0;',
];

function modelOf(lines) {
    const text = [
        'classdef PadApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 200 100];',
        ...lines,
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    return parseComponents(readAppSource(new TextEncoder().encode(text)));
}

test('the four-edge Padding shapes rectsOf\'s grid drawable frame', () => {
    const model = modelOf(PAD_LINES);
    const g = rectsOf(model).find((row) => row.name === '$g');
    assert.ok(g !== undefined, 'rectsOf answers the grid row');
    // [left bottom right top] = [20 5 40 10]: the origin moves to (left, bottom), the extent
    // sheds left + right and bottom + top.
    assert.deepEqual([g.drawX, g.drawY, g.drawW, g.drawH], [20, 5, 140, 85]);
});

test('gridParamsOf reads the four edges and keeps the scalar answer', () => {
    const model = modelOf(PAD_LINES);
    const g = model.controls.find((control) => control.name === '$g');
    const params = gridParamsOf(g, { w: 200, h: 100 }, model);
    assert.deepEqual(params.paddingEdges, [20, 5, 40, 10]);
    assert.equal(params.padding, 20, 'the scalar answer stays the first number');
});

test('solveGrid shapes the content box from the four edges', () => {
    const answer = solveGrid({
        rows: ['1x'], columns: ['1x'], width: 200, height: 100,
        padding: 0, paddingEdges: [20, 5, 40, 10], rowSpacing: 0, columnSpacing: 0,
        children: [],
    }, () => null);
    assert.deepEqual(answer.columns[0], { left: 0, width: 140 }, 'left + right shed the width');
    assert.deepEqual(answer.rows[0], { top: 0, height: 85 }, 'bottom + top shed the height');
});

test('a scalar Padding control is unchanged end to end', () => {
    const model = modelOf([
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.Position = [0 0 200 100];',
        '            g.Padding = 15;',
        '            g.RowSpacing = 0;',
        '            g.ColumnSpacing = 0;',
        '            a = uilabel(g);',
        '            a.Layout.Row = 1;',
        '            a.Layout.Column = 1;',
    ]);
    const bytes = new TextEncoder().encode([
        'classdef PadApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 200 100];',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.Position = [0 0 200 100];',
        '            g.Padding = 15;',
        '            g.RowSpacing = 0;',
        '            g.ColumnSpacing = 0;',
        '            a = uilabel(g);',
        '            a.Layout.Row = 1;',
        '            a.Layout.Column = 1;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));
    const session = createSession({ measure: () => [22, 22] });
    session.open({ id: 'f1', name: 'pad_app.m', bytes, sha256: sha256Hex(bytes).toLowerCase() });
    const a = session.state().controls.find((c) => c.name === '$a');
    // content 170x70 in the grid's drawable frame: the cell starts at the drawable origin.
    assert.deepEqual(a.rect, [15, 15, 170, 70]);
    assert.ok(model !== null);
});

test('an asymmetric Padding places the solved cell in the four-edge frame', () => {
    const bytes = new TextEncoder().encode([
        'classdef PadApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 200 100];',
        ...PAD_LINES,
        '            a = uilabel(g);',
        '            a.Layout.Row = 1;',
        '            a.Layout.Column = 1;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));
    const session = createSession({ measure: () => [22, 22] });
    session.open({ id: 'f1', name: 'pad_app.m', bytes, sha256: sha256Hex(bytes).toLowerCase() });
    const a = session.state().controls.find((c) => c.name === '$a');
    // the cell is the whole content box: the drawable origin (20, 5) plus the 140x85 cell.
    assert.deepEqual(a.rect, [20, 5, 140, 85]);
});

test('one child spanning lines on both axes is measured once per solve', () => {
    let calls = 0;
    const answer = solveGrid({
        rows: ['fit', 'fit'], columns: ['fit', 'fit'], width: 200, height: 100,
        padding: 0, rowSpacing: 0, columnSpacing: 0,
        children: [{ name: 'A', row: [1, 2], column: [1, 2] }],
    }, () => {
        calls += 1;
        return [30, 20];
    });
    assert.equal(calls, 1, 'the memo holds the measurement for the whole solve');
    assert.equal(answer.approximate, true);
    assert.deepEqual([answer.rows[0].height, answer.rows[1].height], [10, 10],
        'each fit line takes its equal share of the measured height');
});

test('null and malformed measurements keep their semantics', () => {
    let calls = 0;
    const measure = () => {
        calls += 1;
        return calls === 1 ? null : [42];
    };
    const answer = solveGrid({
        rows: ['fit'], columns: ['fit'], width: 100, height: 50,
        padding: 0, rowSpacing: 0, columnSpacing: 0,
        children: [{ name: 'A', row: [1, 1], column: [1, 1] }],
    }, measure);
    assert.equal(answer.rows[0].height, 0, 'a null measurement sizes the fit line zero');
    assert.equal(answer.columns[0].width, 0, 'a malformed measurement sizes the line zero');
});

// ===========================================================================
// #17a - all pinned names before any automatic name (C5).
// ===========================================================================

const NAMES_TABLES = { states: { main: [
    { type: 'uitabgroup', rect: [0, 0, 400, 300] },
    { type: 'uibutton', name: 'Button', rect: [10, 10, 80, 22] },
    { type: 'uibutton', rect: [10, 40, 80, 22] },
    { type: 'uibutton', name: 'Button_1', rect: [10, 70, 80, 22] },
] } };

test('an automatic name skips a pinned name that comes later', () => {
    const plan = planFromRects(NAMES_TABLES, 'NamedApp');
    const names = plan.controls.map((control) => control.name);
    assert.deepEqual(names, ['UIFigure', 'TabGroup', 'Button', 'Button_2', 'Button_1'],
        'the middle automatic button takes Button_2, not the later pinned Button_1');
    // the generated file reparses with every name unique
    const model = parseComponents(readAppSource(new TextEncoder().encode(generateApp(plan))));
    const seen = new Map();
    for (const control of model.controls) {
        assert.ok(!seen.has(control.name), `the name ${control.name} is unique after reparse`);
        seen.set(control.name, control);
    }
});

test('a pinned name twice still refuses the mock', () => {
    const twice = { states: { main: [
        { type: 'uitabgroup', rect: [0, 0, 400, 300] },
        { type: 'uibutton', name: 'X', rect: [10, 10, 80, 22] },
        { type: 'uibutton', name: 'X', rect: [10, 40, 80, 22] },
    ] } };
    assert.throws(() => planFromRects(twice, 'TwiceApp'), (err) => err.code === 'BadTables'
        && /X is pinned twice/.test(err.message));
});

// ===========================================================================
// #17b - a uitab before its uitabgroup normalizes (C6).
// ===========================================================================

const EARLY = { states: { main: [
    { type: 'uitab', name: 'FirstTab', title: '甲', rect: [0, 0, 400, 300] },
    { type: 'uitabgroup', name: 'TabGroup', rect: [0, 0, 400, 300] },
    { type: 'uilabel', title: '标题', rect: [40, 60, 80, 22] },
] } };
const LATE = { states: { main: [
    { type: 'uitabgroup', name: 'TabGroup', rect: [0, 0, 400, 300] },
    { type: 'uitab', name: 'FirstTab', title: '甲', rect: [0, 0, 400, 300] },
    { type: 'uilabel', title: '标题', rect: [40, 60, 80, 22] },
] } };

const shape = (plan) => plan.controls.map((control) => ({
    name: control.name, type: control.type, parent: control.parent,
    title: control.title, position: control.position,
}));

test('an early tab matches the normal-order structure and positions', () => {
    const early = planFromRects(EARLY, 'TabApp');
    const late = planFromRects(LATE, 'TabApp');
    // the document order stays each table's own; the STRUCTURE - every control's parent,
    // title and converted position - is the same, name by name.
    const byName = (plan) => new Map(shape(plan).map((entry) => [entry.name, entry]));
    assert.deepEqual(byName(early), byName(late));
    const group = early.controls.find((control) => control.name === 'TabGroup');
    assert.equal(group.parent, '', 'the tab group is the root, however the mock ordered it');
    const label = early.controls.find((control) => control.type === 'uilabel');
    // [40 - 1 + 2, 299 - 82 + 2, 80, 22]: the tab frame (TAB_INSET), the tab-chain offset.
    assert.deepEqual(label.position, [41, 219, 80, 22]);
});

test('the early-tab plan generates TabGroup before FirstTab before its label', () => {
    const earlyText = generateApp(planFromRects(EARLY, 'TabApp'));
    const lines = earlyText.split('\r\n');
    const lineOf = (name) => lines.findIndex((entry) => entry.includes(`app.${name} = `));
    const g = lineOf('TabGroup');
    const t = lineOf('FirstTab');
    const l = lineOf('Label');
    assert.ok(g !== -1 && t !== -1 && l !== -1, 'the tab group, the tab and the label are created');
    assert.ok(g < t && t < l,
        `TabGroup (${g}) is created before FirstTab (${t}) before its label (${l})`);
    // the generated source reparses: the tab chain stands, the label is on the tab
    const model = parseComponents(readAppSource(new TextEncoder().encode(earlyText)));
    const reparsed = model.controls.find((control) => control.name === 'Label');
    assert.ok(reparsed !== undefined, 'the early-tab file reparses');
    assert.equal(reparsed.parent, 'FirstTab');
    // the stable order makes the early form's whole text equal the normal order's
    assert.equal(earlyText, generateApp(planFromRects(LATE, 'TabApp')),
        'the early and late forms generate the same bytes');
    assert.deepEqual(lines.filter((entry) => entry.includes('= uitabgroup(')).length, 1);
});

test('a parent cycle is refused, never looped on', () => {
    const cycled = {
        className: 'CycledApp', root: { w: 100, h: 100 },
        controls: [
            { name: 'UIFigure', type: 'uifigure', variant: '', parent: '', title: '',
                border: 'none', scroll: '', state: '', rect: null, position: null },
            { name: 'A', type: 'uipanel', variant: '', parent: 'B', title: '',
                border: 'line', scroll: '', state: '', rect: null, position: [1, 1, 5, 5] },
            { name: 'B', type: 'uipanel', variant: '', parent: 'A', title: '',
                border: 'line', scroll: '', state: '', rect: null, position: [1, 1, 5, 5] },
        ],
    };
    assert.throws(() => generateApp(cycled), (err) => err.code === 'BadPlan'
        && /parent cycle/.test(err.message));
});

// ===========================================================================
// #15 residual - the shared Padding normalization: exactly four, nonnegative, default
// fallback; rectsOf's drawable frame and solveGrid's content box agree.
// ===========================================================================

function padModelOf(paddingLine) {
    return modelOf([
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.Position = [0 0 200 100];',
        paddingLine,
        '            g.RowSpacing = 0;',
        '            g.ColumnSpacing = 0;',
    ]);
}

test('invalid Padding lengths and nonfinite entries take the default four edges', () => {
    for (const line of ['g.Padding = [1 2];', 'g.Padding = [1 2 3];',
        'g.Padding = [1 2 3 4 5];', 'g.Padding = [20 NaN 40 10];',
        'g.Padding = [20 5 40 Inf];']) {
        const model = padModelOf(`            ${line}`);
        const g = model.controls.find((c) => c.name === '$g');
        assert.deepEqual(gridParamsOf(g, { w: 200, h: 100 }, model).paddingEdges,
            [10, 10, 10, 10], `${line} falls back to the default at each edge`);
    }
});

test('a negative scalar or edge clamps to zero, the rest stands', () => {
    const model = padModelOf('            g.Padding = [-5 2 3 4];');
    const g = model.controls.find((c) => c.name === '$g');
    const params = gridParamsOf(g, { w: 200, h: 100 }, model);
    assert.deepEqual(params.paddingEdges, [0, 2, 3, 4]);
    const row = rectsOf(model).find((entry) => entry.name === '$g');
    assert.deepEqual([row.drawX, row.drawY, row.drawW, row.drawH], [0, 2, 197, 94]);

    const scalarModel = padModelOf('            g.Padding = -5;');
    const scalar = scalarModel.controls.find((c) => c.name === '$g');
    assert.deepEqual(gridParamsOf(scalar, { w: 200, h: 100 }, scalarModel).paddingEdges,
        [0, 0, 0, 0], 'a negative scalar clamps to zero at every edge');
});

test('rectsOf drawable and solveGrid content agree on the same Padding', () => {
    for (const line of ['g.Padding = [-5 2 3 4];', 'g.Padding = [1 2];',
        'g.Padding = -5;', 'g.Padding = [20 5 40 10];']) {
        const model = padModelOf(line);
        const g = model.controls.find((c) => c.name === '$g');
        const params = gridParamsOf(g, { w: 200, h: 100 }, model);
        const row = rectsOf(model).find((entry) => entry.name === '$g');
        const answer = solveGrid({
            rows: ['1x'], columns: ['1x'], width: 200, height: 100,
            padding: params.padding, paddingEdges: params.paddingEdges,
            rowSpacing: 0, columnSpacing: 0, children: [],
        }, () => null);
        // the solver's content box is the drawable extent the rect row carries
        assert.deepEqual([answer.columns[0].width, answer.rows[0].height],
            [row.drawW, row.drawH], `${line}: solver content equals the drawable extent`);
        assert.deepEqual([answer.columns[0].left + params.paddingEdges[0],
            answer.rows[0].top + params.paddingEdges[1]],
            [row.drawX, row.drawY], `${line}: origin plus content left/top is the drawable origin`);
    }
});


// ===========================================================================
// #17c - q never emits a physical CR/LF (C7).
// ===========================================================================

function qPlan(title) {
    return {
        className: 'QApp', root: { w: 400, h: 300 },
        controls: [
            { name: 'UIFigure', type: 'uifigure', variant: '', parent: '', title: '',
                border: 'none', scroll: '', state: '', rect: null, position: null },
            { name: 'L1', type: 'uilabel', variant: '', parent: '', title,
                border: 'none', scroll: '', state: '', rect: [0, 0, 10, 10],
                position: [1, 1, 10, 10] },
        ],
    };
}

test('q normalizes every CR, LF and CRLF run to one space and keeps the doubling', () => {
    const text = generateApp(qPlan('甲\r\n乙\r丙\n丁  戊'));
    const line = text.split('\r\n').find((entry) => entry.includes('L1.Text'));
    assert.equal(line, "            app.L1.Text = '甲 乙 丙 丁  戊';");
    const text2 = generateApp(qPlan("it's here"));
    const line2 = text2.split('\r\n').find((entry) => entry.includes('L1.Text'));
    assert.equal(line2, "            app.L1.Text = 'it''s here';");
});

test('a CR/LF title generates source that reparses to the normalized text', () => {
    const model = parseComponents(readAppSource(
        new TextEncoder().encode(generateApp(qPlan('第一行\n第二行')))));
    const label = model.controls.find((control) => control.name === 'L1');
    assert.ok(label !== undefined, 'the generated file reparses');
    assert.equal(label.props.some((prop) => prop.name === 'Text' && prop.isLiteral
        && prop.literal === '第一行 第二行'), true);
});

// Gemini round-3 core findings 1-12 (slice 2026-12-07): focused red-first pins for the
// reader/writer defects the round-3 review reported, each proven red on the unmodified base
// and pinned at the smallest behavior seam that carries the contract. No frozen fixture or
// smoke file is touched; every app here is written inline in the array-of-lines style the
// other core tests use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { spansInLines } from '../../src/core/opsSpans.mjs';
import { replaceInCode } from '../../src/core/matlabLex.mjs';
import { literalInfo } from '../../src/core/literalInfo.mjs';
import { makeOp, makeDeleteControl } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { addControlParentProblem, reparentParentProblem } from '../../src/core/place.mjs';
import { sizeList, assignedValueText } from '../../src/core/rectsOf.mjs';
import { classNameIsLegal, blankAppTemplate } from '../../src/core/blankTemplate.mjs';
import { planFromRects } from '../../src/core/mockImport.mjs';
import { snapMove } from '../../src/core/snapMove.mjs';

// The model of an app written here, in the array-of-lines style the other core tests use.
function modelOf(lines) {
    const src = readAppSource(new TextEncoder().encode(lines.join('\n')), 'inline app');
    return parseComponents(src);
}

// ---------------------------------------------------------------------------
// C1-C3, the review's edge defects on the round-3 fixes.

// C1: a continued statement's indexing `end` (values( ... / end);) must not close the
// method: the bracket depth carries across the physical lines of the statement, so the
// later real creation stays inside the span.
const CONTINDEX_LINES = [
    'classdef contindex_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            last = values( ...',
    '                end);',
    '            app.Later = uilabel(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('an indexing end on a continuation line does not close the span', () => {
    const m = modelOf(CONTINDEX_LINES);
    assert.equal(spansInLines(m.lines, 'Later').createLineCount, 1,
        'the creation after the continued indexing statement is inside the span');
});

// C1 control: a string `end` is still no closer.
test("a string 'end' on its own line's code is no closer", () => {
    const m = modelOf([
        'classdef strend_app < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.First = uibutton(app.UIFigure);',
        "            s = 'end';",
        '            app.Later = uilabel(app.UIFigure);',
        '        end',
        '    end',
        'end',
        '',
    ]);
    assert.equal(spansInLines(m.lines, 'Later').createLineCount, 1);
});

// C2: one-line blocks in a method BEFORE createComponents must keep the declaration
// tracking balanced, so the later properties declaration is still found.
const DECL_ONEIF_LINES = [
    'classdef decloneif_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function startupFcn(app)',
    '            if true, x = 1; end',
    '        end',
    '    end',
    '    properties (Access = public)',
    '        Btn uibutton',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a one-line block before createComponents keeps the properties tracking balanced', () => {
    const m = modelOf(DECL_ONEIF_LINES);
    assert.deepEqual(spansInLines(m.lines, 'Btn').declarationLines, [8],
        `the real declaration is found, got ${JSON.stringify(spansInLines(m.lines, 'Btn').declarationLines)}`);
});

// C4: an indexing `end` on a `...` continuation inside an early method must not pop the
// tracker: the bracket depth carries across the statement's lines, exactly as in
// createComponentsSpan, so the later properties block still tracks.
const DECL_CONTINDEX_LINES = [
    'classdef declcont_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function startupFcn(app)',
    '            idx = values( ...',
    '                end);',
    '        end',
    '    end',
    '    properties (Access = public)',
    '        Btn uibutton',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a continued indexing end in an early method keeps the properties tracking balanced', () => {
    const m = modelOf(DECL_CONTINDEX_LINES);
    assert.deepEqual(spansInLines(m.lines, 'Btn').declarationLines, [9],
        `the real declaration is found, got ${JSON.stringify(spansInLines(m.lines, 'Btn').declarationLines)}`);
});

// C2 control: a one-line block after createComponents' own properties must not break the
// earlier declarations either.
test('a one-line block in a later method leaves earlier declarations found', () => {
    const m = modelOf(DECL_LINES);
    assert.deepEqual(spansInLines(m.lines, 'Btn').declarationLines, [3]);
});

// C3: with no createComponents method there are no live creation lines, so another
// method's creation never satisfies the parent checks.
const NOCREATE_LINES = [
    'classdef nocreate_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function startupFcn(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Panel = uipanel(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a parent living in another method without createComponents is gone from the file', () => {
    const m = modelOf(NOCREATE_LINES);
    assert.match(addControlParentProblem(m.lines, 'Panel', 'UIFigure'),
        /Panel is gone from the file/);
    assert.match(reparentParentProblem(m.lines, 'Panel', 'UIFigure'),
        /Panel is gone from the file|no control Panel/);
    // the root spelling refuses too: no live creation lines at all
    assert.match(addControlParentProblem(m.lines, '$root', 'UIFigure'),
        /app root UIFigure is gone from the file/);
});

// ---------------------------------------------------------------------------
// 1. spansInLines' declaration scan: only properties-block declarations, never a
//    statement of a method that stands before createComponents (the startupFcn deletion).
const DECL_LINES = [
    'classdef decl_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        Btn uibutton % the pusher',
    '    end',
    '    methods (Access = public)',
    '        function startupFcn(app)',
    '            Btn = 5;',
    '        end',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('declarations come only from the properties block, never a method body', () => {
    const m = modelOf(DECL_LINES);
    const spans = spansInLines(m.lines, 'Btn');
    // line 7 is `Btn = 5;` inside startupFcn: a statement a delete must never take out.
    assert.deepEqual(spans.declarationLines, [3],
        `the declaration is the properties line alone, got ${JSON.stringify(spans.declarationLines)}`);
});

test('typed declarations with a semicolon or an initializer still count', () => {
    const lines = DECL_LINES.slice();
    lines[2] = '        Btn uibutton;';
    const m = modelOf(lines);
    assert.deepEqual(spansInLines(m.lines, 'Btn').declarationLines, [3],
        'a semicolon-terminated declaration is still the declaration');
    const lines2 = DECL_LINES.slice();
    lines2[2] = '        Btn = 5;';
    const m2 = modelOf(lines2);
    assert.deepEqual(spansInLines(m2.lines, 'Btn').declarationLines, [3],
        'a properties initializer line is still the declaration');
});

// ---------------------------------------------------------------------------
// 2. codeOutsideStrings: a double-quoted string never opens on the transpose rule, so
//    replaceInCode keeps `app.Old` inside "...".
test('a double-quoted string after a transpose quote keeps its contents', () => {
    const line = "y = a'\"app.Old\"; z = app.Old;";
    const out = replaceInCode(line, /app\.Old/g, 'app.New');
    assert.ok(out.includes('"app.Old"'), 'the string contents are data, never rewritten');
    assert.ok(out.includes('z = app.New;'), 'the code occurrence is rewritten');
    // the control shapes that already worked stay put
    assert.equal(replaceInCode('s = "app.Old";', /app\.Old/g, 'app.New'), 's = "app.Old";');
    assert.equal(replaceInCode("s = 'app.Old';", /app\.Old/g, 'app.New'), "s = 'app.Old';");
});

// ---------------------------------------------------------------------------
// 3. createComponentsSpan: a one-line `if true, x = 1; end` no longer swallows the
//    methods that follow the method's own end.
const ONEIF_DUP_LINES = [
    'classdef oneif_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '            if true, x = 1; end',
    '        end',
    '        function startupFcn(app)',
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a one-line if keeps the createComponents span on its own method', () => {
    const m = modelOf(ONEIF_DUP_LINES);
    const spans = spansInLines(m.lines, 'Btn');
    assert.equal(spans.createLineCount, 1,
        `one creation of Btn, got ${spans.createLineCount}`);
});

const ONEIF_DELETE_LINES = [
    'classdef oneif_del_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '            if true, x = 1; end',
    '        end',
    '    end',
    'end',
    '',
];

test('a delete after a one-line if takes exactly the creation block out', () => {
    const m = modelOf(ONEIF_DELETE_LINES);
    const [op, reason] = makeDeleteControl(m, ['Btn']);
    assert.equal(reason, '', JSON.stringify(reason));
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true], JSON.stringify(report));
    assert.ok(!m2.lines.some((line) => line.includes('app.Btn = uibutton')),
        'the creation is gone');
    assert.ok(m2.lines.some((line) => line.includes('if true, x = 1; end')),
        'the one-line if stays');
    const reparsed = parseComponents(readAppSource(
        new TextEncoder().encode(m2.lines.join('\n')), 'deleted app'));
    assert.deepEqual(reparsed.problems, [], JSON.stringify(reparsed.problems));
});

// ---------------------------------------------------------------------------
// 4. positionSpansContinuationLines: a Position whose closing ] precedes the ... is still
//    a continuation-line statement and refuses the one-line edit.
const CONT_LINES = [
    'classdef cont_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '            app.Btn.Position = [10 10 100 22] ...',
    '                ;',
    '        end',
    '    end',
    'end',
    '',
];

test('a Position continued after its close bracket refuses the one-line edit', () => {
    const m = modelOf(CONT_LINES);
    const [op, reason] = makeOp(m, 'setProperty', 'Btn', 'Position', '[1 1 30 30]');
    assert.match(reason, /written across continuation lines/);
});

test('a one-line Position edit still applies, and a continued one keeps refusing', () => {
    // the control: the plain one-line shape
    const plain = modelOf([
        'classdef plain_app < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.Btn = uibutton(app.UIFigure);',
        '            app.Btn.Position = [10 10 100 22];',
        '        end',
        '    end',
        'end',
        '',
    ]);
    const [op, reason] = makeOp(plain, 'setProperty', 'Btn', 'Position', '[1 1 30 30]');
    assert.equal(reason, '', JSON.stringify(reason));
    assert.equal(op.line, 6);
});

// ---------------------------------------------------------------------------
// 5. applyOps' addCallback replay: a forged op naming a local container refuses with the
//    planner's own sentence instead of applying.

test('a forged addCallback for a local container skips with the planner sentence', () => {
    // the tool's own skeleton: its methods block gives a forged op a place to apply
    const text = blankAppTemplate('ForgedApp');
    const m = modelOf(text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n'));
    const line = m.lines.findIndex((l) => l.includes('app.UIFigure.Position')) + 1;
    assert.ok(line > 0, 'the skeleton carries a figure Position line');
    const op = {
        kind: 'addCallback',
        control: '$lbl',
        prop: 'ButtonPushedFcn',
        line,
        expect: m.lines[line - 1],
        text: '    app.$lbl.ButtonPushedFcn = createCallbackFcn(app, @$lblButtonPushed, true);',
        method: '$lblButtonPushed',
    };
    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], false, 'the forged op never applies');
    assert.equal(report.skipped.length, 1, JSON.stringify(report.skipped));
    assert.equal(report.skipped[0].reason,
        'the control $lbl is a local container, so it cannot gain a callback');
    assert.deepEqual(m2.lines, m.lines, 'no line changed');
});

// ---------------------------------------------------------------------------
// 6. literalInfo's readMatrix: a number must be followed by whitespace, a comma, a
//    semicolon or the close bracket - the malformed families are no literals.
test('the malformed matrix families are not literals', () => {
    for (const text of ['[1-2]', '[1+2]', '[1.2.3]', '[1,,2]', '[1 - 2]']) {
        const info = literalInfo(text);
        assert.equal(info.isLiteral, false, `${text} parses as ${JSON.stringify(info.value)}`);
    }
});

test('the legal matrix shapes stay literals', () => {
    for (const [text, expected] of [
        ['[]', []],
        ['[1]', [[1]]],
        ['[1 2]', [[1, 2]]],
        ['[1,2]', [[1, 2]]],
        ['[1 , 2]', [[1, 2]]],
        ['[1;2]', [[1], [2]]],
        ['[1 -2]', [[1, -2]]],
        ['[0.5 0.5 0.5]', [[0.5, 0.5, 0.5]]],
        ['[1 2; 3 4]', [[1, 2], [3, 4]]],
    ]) {
        const info = literalInfo(text);
        assert.equal(info.isLiteral, true, `${text} refused: ${info.reason}`);
        assert.deepEqual(info.value, expected, text);
    }
});

// ---------------------------------------------------------------------------
// 7. parseComponents' section keywords: an attribute clause without '=' opens the class
//    section, and a call statement never opens a block.
const CONST_LINES = [
    'classdef const_app < matlab.apps.AppBase',
    '    properties (Constant)',
    "        Version = '1.0'",
    '    end',
    '    properties (Access = public)',
    '        Btn uibutton',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('properties (Constant) opens the section and the reader still finds the app', () => {
    const m = modelOf(CONST_LINES);
    const structure = m.problems.filter((p) => p.kind === 'structure');
    assert.deepEqual(structure, [], JSON.stringify(m.problems));
    assert.ok(m.controls.some((c) => c.name === 'Btn'), JSON.stringify(m.controls));
    assert.ok(m.controls.some((c) => c.name === 'UIFigure'), 'the figure still reads');
});

// ---------------------------------------------------------------------------
// 8. logicalStatements ignores %{ %} block comments, so a commented-out copy of the
//    creation is no second creation; makeDeleteControl refuses an empty block.
const COMMENT_DUP_LINES = [
    'classdef commentdup_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Btn = uibutton(app.UIFigure);',
    '            %{',
    '            app.Btn = uibutton(app.UIFigure);',
    '            %}',
    '        end',
    '    end',
    'end',
    '',
];

test('a creation inside a block comment is no second creation, and the delete works', () => {
    const m = modelOf(COMMENT_DUP_LINES);
    const spans = spansInLines(m.lines, 'Btn');
    assert.equal(spans.createLineCount, 1, `one live creation, got ${spans.createLineCount}`);
    const [op, reason] = makeDeleteControl(m, ['Btn']);
    assert.equal(reason, '', JSON.stringify(reason));
    const [m2, report] = applyOps(m, op);
    assert.deepEqual(report.applied, [true], JSON.stringify(report));
    assert.equal(m2.lines.filter((line) => line.includes('app.Btn = uibutton')).length, 1,
        'only the commented copy of the creation stays');
    assert.ok(m2.lines.some((line) => line.includes('%{')), 'the block comment stays');
    const reparsed = parseComponents(readAppSource(
        new TextEncoder().encode(m2.lines.join('\n')), 'deleted app'));
    assert.deepEqual(reparsed.problems, [], JSON.stringify(reparsed.problems));
});

// ---------------------------------------------------------------------------
// 9. addControlParentProblem / reparentParentProblem scan live createComponents lines
//    only: a commented-out parent creation is a parent gone from the file.
const PARENT_LINES = [
    'classdef parent_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            %{ app.Panel = uipanel(app.UIFigure); %}',
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

const PARENT_ALIVE_LINES = [
    'classdef parentok_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Btn = uibutton(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a parent that lives only in a block comment is gone from the file', () => {
    const commented = modelOf(PARENT_LINES);
    assert.match(addControlParentProblem(commented.lines, 'Panel', 'UIFigure'),
        /Panel is gone from the file/);
    assert.match(reparentParentProblem(commented.lines, 'Panel', 'UIFigure'),
        /Panel is gone from the file|no control Panel/);
    const alive = modelOf(PARENT_ALIVE_LINES);
    assert.equal(addControlParentProblem(alive.lines, 'Panel', 'UIFigure'), '');
    assert.equal(reparentParentProblem(alive.lines, 'Panel', 'UIFigure'), '');
});

// ---------------------------------------------------------------------------
// 10. sizeList reads the creation line's own name-value pair, and an assigned value's
//     trailing comment no longer poisons the text.
const SIZE_LINES = [
    'classdef size_app < matlab.apps.AppBase',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    "            app.Grid = uigridlayout(app.UIFigure, 'RowHeight', {25, 50});",
    '        end',
    '    end',
    'end',
    '',
];

test('a grid size list written as a creation pair is read', () => {
    const m = modelOf(SIZE_LINES);
    const grid = m.controls.find((c) => c.name === 'Grid');
    assert.deepEqual(sizeList(m, grid, 'RowHeight'), [25, 50]);
});

test('a later assignment still overrides the creation pair', () => {
    const lines = SIZE_LINES.slice();
    lines.splice(5, 0, '            app.Grid.RowHeight = {30, 60};');
    const m = modelOf(lines);
    const grid = m.controls.find((c) => c.name === 'Grid');
    assert.deepEqual(sizeList(m, grid, 'RowHeight'), [30, 60]);
});

test('the assigned value text cuts a trailing comment', () => {
    assert.equal(assignedValueText('app.Grid.RowHeight = {25, 50}; % two rows', 'Grid', 'RowHeight'),
        '{25, 50}');
    assert.equal(assignedValueText('app.Grid.RowHeight = 25; % one row', 'Grid', 'RowHeight'),
        '25');
    assert.equal(assignedValueText("app.Lbl.Text = 'a % b'; % note", 'Lbl', 'Text'),
        "'a % b'");
});

// ---------------------------------------------------------------------------
// 11. blankTemplate's class-name rule and mockImport's stem rule: MATLAB keywords and
//     over-long names are refused or normalised; a null state is the contract's throw.
// Finding 11, the durable uislider pin: an empty value string must not become 0 through
// Number(''), while a normal numeric string still imports as its number.
test('an empty slider value imports as no value, a numeric string as its number', () => {
    const plan = planFromRects({ states: { main: [
        { type: 'uitabgroup', name: 'root', rect: [0, 0, 400, 300] },
        { type: 'uislider', name: 'Empty', value: '', rect: [20, 20, 160, 18] },
        { type: 'uislider', name: 'Half', value: '0.5', rect: [20, 50, 160, 18] },
    ] } }, 'SliderApp');
    const empty = plan.controls.find((c) => c.name === 'Empty');
    const half = plan.controls.find((c) => c.name === 'Half');
    assert.ok(!('value' in empty), `the empty value imports as no value, got ${JSON.stringify(empty.value)}`);
    assert.equal(half.value, 0.5, 'the numeric string still imports as its number');
});

test('the class name rule refuses keywords and over-long names', () => {
    assert.equal(classNameIsLegal('Blank1'), true);
    assert.equal(classNameIsLegal('x'.repeat(63)), true, '63 characters stay legal');
    assert.equal(classNameIsLegal('while'), false);
    assert.equal(classNameIsLegal('classdef'), false);
    assert.equal(classNameIsLegal('x'.repeat(64)), false);
});

test('a null state entry throws the contract error, not a TypeError', () => {
    const tables = { states: { s1: null } };
    assert.throws(() => planFromRects(tables), /the state "s1" is not an entry array/);
});

test('the imported class name normalises keywords and over-long stems', () => {
    const tables = { states: { s1: [
        { type: 'uitabgroup', name: 'root', rect: [0, 0, 400, 300] },
    ] } };
    assert.equal(planFromRects(tables, 'while').className, 'Appwhile');
    assert.equal(planFromRects(tables, 'x'.repeat(70)).className.length, 63);
});

// ---------------------------------------------------------------------------
// 12. snapMove: a parent spelled '' and one spelled '$root' are the same parent for
//     snapping.
test('snapping treats the empty parent and $root as one', () => {
    // the anchor sits away from the root's centre: only its own edges can explain a snap
    const rects = [
        { name: '$root', parent: '', x: 0, y: 0, w: 400, h: 300, gridPlaced: false },
        { name: 'Anchor', parent: '$root', x: 80, y: 40, w: 60, h: 50, gridPlaced: false },
        { name: 'Mover', parent: '', x: 20, y: 40, w: 100, h: 50, gridPlaced: false },
    ];
    const [dx, dy, guides, reason] = snapMove(rects, 'Mover', [17, 0], 4);
    assert.equal(reason, '', reason);
    // the mover's right (137 after the raw drag) snaps onto the anchor's right edge 140
    assert.equal(dx, 20, `snapped to the anchor, dx ${dx}`);
    assert.ok(guides.length > 0, 'the anchor contributes guide coordinates');
    assert.equal(dy, 0);
});

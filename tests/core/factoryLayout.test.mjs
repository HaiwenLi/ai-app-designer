// The bounded nested layout and the literal repmat size lists: a grid below a grid-placed
// tab group no longer stays at the zero placeholder, a parent cycle and a never-settling
// solve stay bounded, and repmat({SIZE}, 1, N) reads as the same list as the equivalent
// cell. Everything here runs through the one layoutOf and the one sizeListLiteral, with
// direct UI constructors only - no factory in this file, so the pins measure the layout,
// not any factory reading. Nothing is evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { layoutOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';
import { sizeListLiteral } from '../../src/core/rectsOf.mjs';

// The Source of a little app file written here as text. The reader takes bytes, so the text
// becomes the bytes directly and nothing is written.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

// The layout entry called NAME, with a message that says so when it is missing.
function entryOf(layout, name) {
    const entry = layout.controls.find((control) => control.name === name);
    assert.ok(entry !== undefined, `the layout holds an entry for ${name}`);
    return entry;
}

// The solve in the smoke probe's shape: every uigridlayout that has a row of the rough run
// is solved from it, with the stand-in measure [80, 22] for the faces the browser would
// measure.
function solveOf() {
    return (model, roughRows) => {
        const answers = new Map();
        for (const grid of model.controls) {
            if (grid.type !== 'uigridlayout') continue;
            const row = roughRows.find((entry) => entry.name === grid.name);
            if (row === undefined) continue;
            answers.set(grid.name, solveGrid(gridParamsOf(grid, row, model), () => [80, 22]));
        }
        return answers;
    };
}

// The four-level nested app: a tab group a grid places, a grid in its shown tab, and two
// grids deeper still, one label in each of the three nested grids.
function nestedModel() {
    return parseComponents(sourceOf([
        'classdef NestedApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.G1 = uigridlayout(app.UIFigure, [1 1]);',
        '            app.TG = uitabgroup(app.G1);',
        '            app.TG.Layout.Row = 1;',
        '            app.TG.Layout.Column = 1;',
        "            app.Tab1 = uitab(app.TG, 'Title', 'One');",
        "            app.Tab2 = uitab(app.TG, 'Title', 'Two');",
        '            app.G2 = uigridlayout(app.Tab1, [1 1]);',
        '            app.G3 = uigridlayout(app.G2, [1 1]);',
        '            app.G4 = uigridlayout(app.G3, [1 1]);',
        '            app.L2 = uilabel(app.G2);',
        '            app.L3 = uilabel(app.G3);',
        '            app.L4 = uilabel(app.G4);',
        "            app.L2b = uilabel(app.Tab2, 'Position', [20 20 100 22]);",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
}

test('nested grids settle: every level gets a non-zero rectangle', () => {
    const layout = layoutOf(nestedModel(), new Map(), solveOf());

    // The three labels sit one per nested grid: each has a computed cell and a rectangle
    // that is no longer the first-pass zero placeholder. G2 and G3 each auto-place their
    // nested grid first, so their label takes the next free cell, one row down.
    const cells = { L2: [2, 1], L3: [2, 1], L4: [1, 1] };
    for (const [name, cell] of Object.entries(cells)) {
        const entry = entryOf(layout, name);
        assert.deepEqual(entry.cell, cell, `${name} fills the nested grid's cell ${cell}`);
        assert.ok(entry.rect !== null, `${name} has a rectangle`);
        assert.notDeepEqual(entry.rect, [0, 0, 0, 0], `${name} is not at the placeholder`);
        assert.ok(entry.rect[2] > 0 && entry.rect[3] > 0, `${name} has a non-zero rectangle`);
        assert.equal(entry.onCanvas, true, `${name} is on the canvas`);
    }
    // Each nested level is strictly inside its parent: the deeper rect's width cannot
    // exceed the shallower one's.
    const l2 = entryOf(layout, 'L2');
    const l3 = entryOf(layout, 'L3');
    const l4 = entryOf(layout, 'L4');
    assert.ok(l3.rect[2] <= l2.rect[2], 'L3 lies inside G2, no wider than L2');
    assert.ok(l4.rect[2] <= l3.rect[2], 'L4 lies inside G3, no wider than L3');

    // The tab that is not shown keeps its rectangle but is not drawn; the label on it is
    // off the canvas.
    const tab2 = entryOf(layout, 'Tab2');
    const l2b = entryOf(layout, 'L2b');
    assert.equal(tab2.onCanvas, false, 'Tab2, not the shown tab, is off the canvas');
    assert.ok(tab2.rect !== null, 'Tab2 keeps its rectangle');
    assert.equal(l2b.onCanvas, false, 'the label on Tab2 is off the canvas');
    assert.ok(l2b.rect !== null, 'the label on Tab2 keeps its rectangle');

    // No grid says its sizes cannot be computed: every nested grid solved.
    assert.ok(layout.diagnostics.every((line) => !line.includes('不可计算')),
        'no nested grid failed its solve');
});

test('an ordinary parent cycle stays bounded and does not hang', () => {
    const model = parseComponents(sourceOf([
        'classdef CycleApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.P1 = uipanel(app.UIFigure, \'Position\', [20 20 300 200]);',
        '            app.P2 = uipanel(app.UIFigure, \'Position\', [40 40 300 200]);',
        '            app.L1 = uilabel(app.P1, \'Position\', [10 10 60 22]);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    // Two panels whose parents name each other: the ordinary cycle the walk must stop at.
    const p1 = model.controls.find((control) => control.name === 'P1');
    const p2 = model.controls.find((control) => control.name === 'P2');
    assert.ok(p1 !== undefined && p2 !== undefined, 'the model holds both panels');
    p1.parent = 'P2';
    p2.parent = 'P1';

    const layout = layoutOf(model, new Map(), solveOf());
    assert.ok(Array.isArray(layout.controls), 'the layout answers its controls list');
    assert.ok(Array.isArray(layout.diagnostics), 'the layout answers its diagnostics list');
    const p1Entry = entryOf(layout, 'P1');
    const p2Entry = entryOf(layout, 'P2');
    assert.equal(p1Entry.rect, null, 'P1, in the parent cycle, has no rectangle');
    assert.equal(p2Entry.rect, null, 'P2, in the parent cycle, has no rectangle');
    const l1Entry = entryOf(layout, 'L1');
    assert.equal(l1Entry.rect, null, 'L1, under the cycle, has no rectangle');
});

test('an alternating solve stops at the grid count plus one', () => {
    // One grid whose solve alternates between a failed answer and a zero-sized one: the
    // pass never settles, so the loop must stop at the bound with the last layout, and
    // never hang or throw.
    const model = parseComponents(sourceOf([
        'classdef AlternateApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.G = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Child = uilabel(app.G);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    let calls = 0;
    const alternating = (m, roughRows) => {
        calls += 1;
        const row = roughRows.find((entry) => entry.name === 'G');
        if (row === undefined) return new Map();
        if (calls % 2 === 1) return new Map([['G', { failed: true }]]);
        return new Map([['G', {
            rows: [{ top: 0, height: row.h }],
            columns: [{ left: 0, width: row.w }],
        }]]);
    };
    const gridCount = model.controls.filter((control) => control.type === 'uigridlayout').length;
    assert.equal(gridCount, 1, 'the alternating app holds one grid');

    const layout = layoutOf(model, new Map(), alternating);
    assert.equal(calls, gridCount + 1, 'the solve is called at most the grid count plus one');
    assert.ok(Array.isArray(layout.controls), 'the last bounded layout is returned');
    const child = entryOf(layout, 'Child');
    assert.ok(child.rect !== null, 'the last pass places the child');
    // the last pass is the solved one: the cell sits inside the grid's padding, in the
    // root-sized frame - the last bounded result, not the first pass's failed one
    assert.deepEqual(child.rect, [10, 10, 800, 600],
        'the last pass, the solved one, places the child in the root-sized cell');
});

test('sizeListLiteral reads the ruled repmat replication', () => {
    assert.deepEqual(sizeListLiteral('repmat({40}, 1, 3)'), [40, 40, 40]);
    assert.deepEqual(sizeListLiteral('repmat({40}, 1, 1)'), [40]);
    assert.deepEqual(sizeListLiteral("repmat({'fit'}, 1, 2)"), ['fit', 'fit']);
    assert.deepEqual(sizeListLiteral("repmat({'1x'}, 1, 2)"), ['1x', '1x']);
    assert.deepEqual(sizeListLiteral('repmat({ 40 }, 1, 2)'), [40, 40]);
});

test('sizeListLiteral refuses the unruled repmat forms', () => {
    assert.equal(sizeListLiteral('repmat({40}, 3, 1)'), null, 'the other orientation is unowned');
    assert.equal(sizeListLiteral('repmat({40}, 1, 0)'), null, 'a zero count is unowned');
    assert.equal(sizeListLiteral('repmat({40}, 1, -2)'), null, 'a negative count is unowned');
    assert.equal(sizeListLiteral('repmat({40}, 1, 2.5)'), null, 'a non-integer count is unowned');
    assert.equal(sizeListLiteral('repmat({40}, 1, n)'), null, 'a non-literal count is unowned');
    assert.equal(sizeListLiteral('repmat({some}, 1, 2)'), null, 'a non-literal size is unowned');
    assert.equal(sizeListLiteral('repmat({40, 50}, 1, 2)'), null, 'two replicated sizes are unowned');
    assert.equal(sizeListLiteral("repmat({'wide'}, 1, 2)"), null, 'a string that is no size is unowned');
    assert.equal(sizeListLiteral('repmat({}, 1, 2)'), null, 'an empty cell is unowned');
    assert.equal(sizeListLiteral('repmat({40}, 1)'), null, 'two arguments are unowned');
    assert.equal(sizeListLiteral('repmat({40}, 1, 2, 3)'), null, 'four arguments are unowned');
});

test('sizeListLiteral keeps its cell and scalar answers', () => {
    assert.deepEqual(sizeListLiteral('{25, 50}'), [25, 50]);
    assert.deepEqual(sizeListLiteral("{40, 'fit'}"), [40, 'fit']);
    assert.equal(sizeListLiteral('{25'), null, 'a cell that never closes is unowned');
    assert.equal(sizeListLiteral('40'), null, 'a bare number is not this reader\'s cell');
});

test('an assignment of repmat places the replicated rows', () => {
    const model = parseComponents(sourceOf([
        'classdef RepmatApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.G = uigridlayout(app.UIFigure, [2 1]);',
        '            app.G.RowHeight = repmat({40}, 1, 2);',
        '            app.A = uilabel(app.G);',
        '            app.B = uilabel(app.G);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const layout = layoutOf(model, new Map(), solveOf());
    const a = entryOf(layout, 'A');
    const b = entryOf(layout, 'B');
    assert.ok(a.rect !== null, 'A places on the replicated rows');
    assert.ok(b.rect !== null, 'B places on the replicated rows');
    assert.equal(a.rect[3], 40, 'A sits in a row of 40');
    assert.equal(b.rect[3], 40, 'B sits in a row of 40');
    assert.notDeepEqual(a.rect, b.rect, 'the two labels sit in different cells');
    assert.ok(layout.diagnostics.every((line) => !line.includes('不可计算')),
        'the replicated rows are computable, no failed-solve line');
});

test('a later real cell overrides the repmat default and a direct repmat pair reads', () => {
    // The later literal cell assignment wins over the earlier repmat line.
    const override = parseComponents(sourceOf([
        'classdef OverrideApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.G = uigridlayout(app.UIFigure, [2 1]);',
        '            app.G.RowHeight = repmat({40}, 1, 2);',
        '            app.G.RowHeight = {80, 90};',
        '            app.A = uilabel(app.G);',
        '            app.B = uilabel(app.G);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const overrideLayout = layoutOf(override, new Map(), solveOf());
    assert.equal(entryOf(overrideLayout, 'A').rect[3], 80, 'A sits in the overridden row of 80');
    assert.equal(entryOf(overrideLayout, 'B').rect[3], 90, 'B sits in the overridden row of 90');

    // The creation line\'s own repmat pair reads the same list the cell would.
    const direct = parseComponents(sourceOf([
        'classdef DirectApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            app.G = uigridlayout(app.UIFigure, [2 1], 'RowHeight', repmat({40}, 1, 2));",
        '            app.A = uilabel(app.G);',
        '            app.B = uilabel(app.G);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));
    const directLayout = layoutOf(direct, new Map(), solveOf());
    const a = entryOf(directLayout, 'A');
    const b = entryOf(directLayout, 'B');
    assert.ok(a.rect !== null, 'A places on the direct creation pair');
    assert.ok(b.rect !== null, 'B places on the direct creation pair');
    assert.equal(a.rect[3], 40, 'A sits in a row of 40 from the direct pair');
    assert.equal(b.rect[3], 40, 'B sits in a row of 40 from the direct pair');
});

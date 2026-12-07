// The local names in the model (Task 2): the grid-idiom fixture's local containers parse into
// one tree of controls with synthetic names - '$' plus the variable, counted one more on every
// accepted rebind - their gridSize from the size matrix, properties that bind to the variable's
// latest control, and the two new unowned kinds for a creation that is not assigned and a
// creation whose parent the scan does not track. Nothing of a file's text is ever evaluated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents, fileTokenOf } from '../../src/core/parseComponents.mjs';
import { rectsOf, sizeList, sizeListLiteral } from '../../src/core/rectsOf.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The model of the grid-idiom fixture.
async function fixtureModel() {
    const src = readAppSource(await fixtureBytes('local_grid_app.m'), 'local_grid_app.m');
    return parseComponents(src);
}

// The number of the line that carries TEXT, 1 based - the tests find their lines by their
// text, never by a hardcoded number.
function lineOf(model, text) {
    const at = model.lines.findIndex((line) => line.includes(text));
    assert.ok(at >= 0, `the file carries a line with ${text}`);
    return at + 1;
}

// The one unowned entry that starts on the line that carries TEXT.
function unownedByLine(model, text) {
    const at = lineOf(model, text);
    const entry = model.unowned.find((u) => u.line === at);
    assert.ok(entry !== undefined, `the line of ${text} is unowned`);
    return entry;
}

// The control called NAME, with a message that says so when it is missing.
function controlOf(model, name) {
    const control = model.controls.find((c) => c.name === name);
    assert.ok(control !== undefined, `the model holds a control ${name}`);
    return control;
}

// The last property of one control that carries one name.
function propOf(control, name) {
    const props = control.props.filter((p) => p.name === name);
    return props[props.length - 1];
}

// The Source of a little app file written here as text. The reader takes bytes, so the text
// becomes the bytes directly and nothing is written.
function sourceOf(text) {
    return readAppSource(new TextEncoder().encode(text));
}

test('the fixture is one tree', async () => {
    const m = await fixtureModel();

    assert.deepEqual(m.controls.map((c) => c.name), [
        'UIFigure', '$tabs', '$mainTab', '$otherTab', '$gMain', '$titleLbl',
        '$valueField', '$choice', '$gInner', '$innerBtn', '$grp', '$modeA',
        '$gMain$2', '$rebound', '$exprBtn', '$anonymous@62', '$still',
    ]);
    assert.deepEqual(m.controls.map((c) => c.parent), [
        '', 'UIFigure', '$tabs', '$tabs', '$mainTab', '$gMain', '$gMain', '$gMain',
        '$gMain', '$gInner', '$gInner', '$grp', '$otherTab', '$gMain$2', '$gMain$2',
        '$gMain$2', '$gMain$2',
    ]);
    for (const control of m.controls) {
        assert.notEqual(control.name, '$root', 'no control is named $root');
        assert.notEqual(control.parent, '$root', 'no control has the parent $root');
    }
});

test("grid sizes and the row overlay's property are kept", async () => {
    const m = await fixtureModel();

    assert.deepEqual(controlOf(m, '$gMain').gridSize, [3, 2]);
    assert.deepEqual(controlOf(m, '$gInner').gridSize, [1, 2]);
    assert.deepEqual(controlOf(m, '$gMain$2').gridSize, [1, 1]);
    assert.equal(controlOf(m, 'UIFigure').gridSize, null);

    // the mixed cell is an owned literal: the parser reads it for RowHeight alone, after
    // literalInfo refused the text
    const heights = controlOf(m, '$gMain').props.filter((p) => p.name === 'RowHeight');
    assert.deepEqual(heights.at(-1).literal, [25, '1x']);

    const overlay = unownedByLine(m, 'RowHeight = missingHeights');
    assert.equal(overlay.kind, 'notLiteral');
    assert.equal(overlay.control, '$gMain', 'the entry names the control it would have gone to');
});

test("a property binds to the variable's latest control", async () => {
    const m = await fixtureModel();

    const title = controlOf(m, '$titleLbl');
    assert.equal(propOf(title, 'Layout.Row').literal, 1);
    assert.deepEqual(propOf(title, 'Layout.Column').literal, [[1, 2]]);
    assert.deepEqual(title.column, [1, 2]);

    const modeA = controlOf(m, '$modeA');
    assert.ok(!modeA.gridPlaced, 'a radio button with a Position is not placed by a grid');
    assert.deepEqual(propOf(modeA, 'Position').literal, [[10, 10, 80, 22]]);

    const valueField = controlOf(m, '$valueField');
    const numeric = valueField.args.find((arg) => arg.name === 'numeric');
    assert.ok(numeric !== undefined, 'the style word is an argument named numeric');
    assert.equal(numeric.paired, false, 'the style word was given by position');
    const value = valueField.args.find((arg) => arg.name === 'Value');
    assert.ok(value !== undefined);
    assert.equal(value.paired, true, 'Value came as a name and value pair');
    assert.equal(value.literal, 3);
});

test('rebind, nested rebind, and the two new unowned kinds', async () => {
    const m = await fixtureModel();

    const orphanLine = lineOf(m, 'missingParent');
    const nestedLine = lineOf(m, '[2 2]');
    for (const created of m.controls.map((c) => c.createLine)) {
        // the loose button IS a control now (Task C, design Q7): the anonymous
        // `$anonymous@62` owns its creation line, the other two stay unowned
        assert.notEqual(created, orphanLine, 'the unresolved label creates no control');
        assert.notEqual(created, nestedLine, 'the grid inside the if creates no control');
    }

    // the loose button's own entry left the unowned list with its whole kind (Q7), so
    // nothing unowned names the line any more
    assert.equal(m.unowned.some((e) => e.line === lineOf(m, "'Loose'")), false);
    assert.equal(unownedByLine(m, 'missingParent').kind, 'unresolvedParent');
    assert.equal(unownedByLine(m, '[2 2]').kind, 'nested');

    assert.equal(controlOf(m, '$still').parent, '$gMain$2',
        'the label after the if binds to the variable\'s latest accepted binding');
});

test('an app-bound child can sit on a local grid', () => {
    const m = parseComponents(sourceOf([
        'classdef LocalBtnApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            app.Btn = uibutton(g);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const btn = m.controls.find((c) => c.name === 'Btn');
    assert.ok(btn !== undefined, 'the app-bound button is a control');
    assert.equal(btn.parent, '$g', 'its parent is the local grid');
});

test('a local callback and a local axes label are owned', () => {
    const m = parseComponents(sourceOf([
        'classdef LocalFcnApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            b = uibutton(app.UIFigure);',
        '            b.ButtonPushedFcn = createCallbackFcn(app, @go, true);',
        "            title(b, 'T');",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const btn = m.controls.find((c) => c.name === '$b');
    assert.ok(btn !== undefined);
    assert.equal(btn.callbacks.length, 1);
    assert.equal(btn.callbacks[0].prop, 'ButtonPushedFcn');
    assert.equal(btn.callbacks[0].method, 'go');

    assert.equal(m.axesLabels.length, 1);
    assert.equal(m.axesLabels[0].control, '$b');
    assert.equal(m.axesLabels[0].kind, 'title');
    assert.equal(m.axesLabels[0].text, 'T');
});

test('a later non-literal belongs to the later binding', () => {
    const m = parseComponents(sourceOf([
        'classdef RebindApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = {10};',
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = later;',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    const first = m.controls.find((c) => c.name === '$g');
    assert.ok(first !== undefined);
    assert.deepEqual(propOf(first, 'RowHeight').literal, [10]);
    assert.deepEqual(first.gridSize, [1, 1]);

    const later = m.unowned.find((u) => u.text.includes('= later'));
    assert.ok(later !== undefined, 'the later assignment is unowned');
    assert.equal(later.kind, 'notLiteral');
    assert.equal(later.control, '$g$2', 'it went to the second binding');
});

test('fileTokenOf strips the synthetic ordinal', () => {
    assert.equal(fileTokenOf('UIFigure'), 'app.UIFigure');
    assert.equal(fileTokenOf('$gMain'), 'gMain');
    assert.equal(fileTokenOf('$gMain$2'), 'gMain');
    assert.equal(fileTokenOf('$root'), '', '$root is a row name, never a variable');
    assert.equal(fileTokenOf('TagLabel'), '', 'an app-bound name keeps its app. head');
});

test('a variable named root is never tracked', () => {
    const m = parseComponents(sourceOf([
        'classdef RootApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            root = uipanel(app.UIFigure);',
        '            b = uibutton(root);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    for (const control of m.controls) {
        assert.notEqual(control.name, '$root', 'no control is named $root');
        assert.notEqual(control.parent, '$root', 'no control has the parent $root');
    }

    // the creation is not tracked, so it stays unowned with the generic sentence, as every
    // statement the scan does not read is
    const panel = unownedByLine(m, 'root = uipanel');
    assert.equal(panel.kind, 'statement');
    assert.equal(panel.reason, 'the statement is not a control, a property or a callback');

    // the button whose parent is the untracked name is unowned too
    unownedByLine(m, 'b = uibutton(root)');

    // the rows hold only the one $root seed row; no control row joins it
    const rows = rectsOf(m);
    const namedRoot = rows.filter((row) => row.name === '$root');
    assert.equal(namedRoot.length, 1, 'the one $root row is the seed row');
    assert.equal(namedRoot[0].parent, '', 'the seed row is the root itself');
});

test('a cell without its closing brace is not a size list', () => {
    // the reader refuses a file whose cell never closes, so this file carries a stray closing
    // brace of its own on the next line; the malformed statement's text stays exactly
    // 'g.RowHeight = {25'
    const m = parseComponents(sourceOf([
        'classdef BadCellApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            g = uigridlayout(app.UIFigure, [1 1]);',
        '            g.RowHeight = {25',
        '            }',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n')));

    // the malformed cell is not an owned RowHeight: the grid keeps only its size matrix
    const g = controlOf(m, '$g');
    assert.equal(g.props.filter((p) => p.name === 'RowHeight').length, 0,
        'no owned RowHeight came out of the malformed cell');
    assert.deepEqual(g.gridSize, [1, 1]);

    const broken = unownedByLine(m, 'RowHeight = {25');
    assert.equal(broken.kind, 'notLiteral');
    assert.equal(broken.reason, 'the cell holds something that is not a string');
    assert.equal(broken.control, '$g', 'the entry names the control it would have gone to');

    assert.equal(sizeListLiteral('{25'), null, 'no closing brace anywhere in the text, no sizes');
});

test("the cell of sizes reads a transpose the way MATLAB does", () => {
    // Ruling 5's alignment: cellSizes reads its quotes through the shared splitTopLevel, so a
    // quote that follows a name is a transpose and not a string opener - {a', 'b'} is two
    // parts (a' the transpose, 'b' the string), not the one part the old local scan answered.
    // Pinned at sizeList's unowned path, the one route a cell text reaches cellSizes by
    // without literalInfo in front of it.
    const model = { unowned: [{ kind: 'notLiteral', text: "gMain.RowHeight = {a', 'b'};", line: 3 }] };
    const control = { name: '$gMain', props: [] };
    assert.deepEqual(sizeList(model, control, 'RowHeight'), [null, 'b'],
        "a' is a transpose, so the split keeps 'b' as its own string element");
    assert.deepEqual(sizeList({ unowned: [{ kind: 'notLiteral', text: "gMain.RowHeight = {25, '1x'};", line: 3 }] }, control, 'RowHeight'),
        [25, '1x'], 'the plain mixed cell is unchanged');
});

test("the flip protects the comma inside a cell's quoted part", () => {
    // D2's rectsOf pin (ruling 5, amended). In {['a'] ',b', 25} the quote after the space
    // opens the ',b' string, so the comma inside it is content: the flip keeps it and the
    // split is the honest TWO parts ['a'] ',b' and 25. The base's whitespace-skipping rule
    // read that quote as a transpose and broke the string apart, answering three parts
    // ([null, null, 25]) - the flip improves that to two. The two-part reading is what the
    // comma splitter can say here: ['a'] ',b' is a concatenation expression (not a literal),
    // 25 a number. The space between ['a'] and ',b' is not a comma separator, so a MATLAB
    // cell's three-element reading is beyond this splitter (disclosed, out of scope).
    const model = { unowned: [{ kind: 'notLiteral', text: "gMain.RowHeight = {['a'] ',b', 25};", line: 3 }] };
    const control = { name: '$gMain', props: [] };
    assert.deepEqual(sizeList(model, control, 'RowHeight'), [null, 25],
        "the string's own comma stays inside it; the concatenation is not a size");
});

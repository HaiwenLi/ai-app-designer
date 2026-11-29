// Task 37a: the pure core of placing a control - the placeable table, the naming rule, the two
// anchors and the text the addControl operation writes. Nothing touches a file: the fixtures are
// read as bytes and the little apps of this test are texts turned into bytes, as v1's tests did
// once their writeApp lost its job. Every class in the placeable table is pinned by the fixture
// line its row names, so the test reads that line back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';
import { KINDS } from '../../src/core/kinds.mjs';
import {
    placeableOf, makeAddControl, parentUnderPointer, findAddControlAnchors,
} from '../../src/core/place.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

async function fixtureModel(name) {
    return parseComponents(readAppSource(await fixtureBytes(name), name));
}

async function fixtureText(name) {
    return new TextDecoder().decode(await fixtureBytes(name));
}

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'test app'));
}

// The drawable area of a parent, absolute in app-root pixels, as the rect tables compute it.
function parentDrawOf(absolute, name) {
    const row = absolute.find((entry) => entry.name === name);
    return row === undefined ? null : [row.drawX, row.drawY, row.drawW, row.drawH];
}

// A drop of one push button on AApp's Panel_3, at the centre of its drawable area.
function buttonRequest() {
    return { type: 'uibutton', variant: 'push', parent: 'Panel_3', point: [233, 566] };
}

// The position the rule answers, derived from the kind's size row and the parent's absolute
// drawable row: centred on the point, then moved and shrunk inside. The tests read the table -
// no size literal of a kind stands in a test.
function clampedPosition(size, draw, point) {
    const w = Math.min(size[0], draw[2]);
    const h = Math.min(size[1], draw[3]);
    const x = Math.round(Math.min(draw[2] - w, Math.max(0, point[0] - draw[0] - w / 2)));
    const y = Math.round(Math.min(draw[3] - h, Math.max(0, point[1] - draw[1] - h / 2)));
    return [x, y, w, h];
}

test('the twenty-five leaves are placeable and the one is not', async () => {
    const lines = (await fixtureText('AApp.m')).split(/\r?\n/);
    const leaves = [
        ['uibutton', 'push'], ['uibutton', 'state'], ['uilabel', ''],
        ['uieditfield', 'text'], ['uieditfield', 'numeric'], ['uidropdown', ''],
        ['uicheckbox', ''], ['uitextarea', ''], ['uipanel', ''],
        ['uitabgroup', ''], ['uiaxes', ''],
        // the three of the owner's amendment (2026-11-29, Task 41)
        ['uiradiobutton', ''], ['uibuttongroup', ''], ['uislider', ''],
        // the eleven of the owner's second amendment (2026-11-29, Task 42)
        ['uilistbox', ''], ['uiimage', ''], ['uihyperlink', ''], ['uispinner', ''],
        ['uiswitch', ''], ['uidatepicker', ''], ['uitable', ''], ['uitree', ''],
        ['uilamp', ''], ['uigauge', ''], ['uiknob', ''],
    ];
    const bases = ['Button', 'StateButton', 'Label', 'EditField', 'EditField', 'DropDown',
        'CheckBox', 'TextArea', 'Panel', 'TabGroup', 'UIAxes',
        'RadioButton', 'ButtonGroup', 'Slider',
        'ListBox', 'Image', 'Hyperlink', 'Spinner', 'Switch', 'DatePicker', 'Table',
        'Tree', 'Lamp', 'Gauge', 'Knob'];
    // the classes the owner approved (the plan's entry of 2026-11-29) - no fixture pins them
    const approvedClasses = {
        uilistbox: 'matlab.ui.control.ListBox', uiimage: 'matlab.ui.control.Image',
        uihyperlink: 'matlab.ui.control.Hyperlink', uispinner: 'matlab.ui.control.Spinner',
        uiswitch: 'matlab.ui.control.Switch', uidatepicker: 'matlab.ui.control.DatePicker',
        uitable: 'matlab.ui.control.Table', uitree: 'matlab.ui.container.Tree',
        uilamp: 'matlab.ui.control.Lamp', uigauge: 'matlab.ui.control.Gauge',
        uiknob: 'matlab.ui.control.Knob',
    };
    assert.equal(Object.keys(approvedClasses).length, 11, 'the eleven of Amendment B');
    for (let k = 0; k < leaves.length; k += 1) {
        const [type, variant] = leaves[k];
        const row = placeableOf(type, variant);
        assert.ok(row !== null, `${type} of style ${variant} is placeable`);
        assert.equal(row.base, bases[k], `the base name of ${type} is ${bases[k]}`);
        if (row.pinnedAt.startsWith('owner-approved')) {
            assert.equal(row.pinnedAt, 'owner-approved 2026-11-29',
                `the class of ${type} is pinned by the owner's approval, recorded in the plan`);
            assert.equal(row.class, approvedClasses[type],
                `the class of ${type} is the one the owner approved`);
        } else {
            const [file, lineText] = row.pinnedAt.split(':');
            const line = lines[Number(lineText) - 1];
            assert.ok(line.includes(row.class),
                `the class of ${type} is pinned by ${file} line ${lineText}, which reads: ${line.trim()}`);
        }
    }

    // the tab of the tab group is pinned by its own fixture line
    const group = placeableOf('uitabgroup', '');
    assert.equal(group.tab.base, 'Tab');
    assert.ok(lines[11].includes(group.tab.class),
        'AApp.m line 12 pins the tab class');

    // a missing variant is the kind's own default
    assert.equal(placeableOf('uibutton').base, 'Button');
    assert.equal(placeableOf('uieditfield').class, 'matlab.ui.control.TextEditField');
    assert.equal(placeableOf('uilistbox').base, 'ListBox');

    // the one leaf that refuses since the owner's second amendment (2026-11-29, Task 42) -
    // the twelve of the first recount joined the placeable leaves - and the figure, which is
    // the root itself
    const refused = ['uigridlayout', 'uifigure'];
    assert.equal(refused.length, 2, 'the one refusal plus the figure');
    for (const type of refused) {
        assert.equal(placeableOf(type, ''), null, `${type} is not placeable`);
    }
    // a variant the kind does not have
    assert.equal(placeableOf('uibutton', 'radio'), null);
});

test('a placed button is named Button and the next Button_2', async () => {
    const m = await fixtureModel('AApp.m');
    const request = buttonRequest();

    const [op1, reason1] = makeAddControl(m, request);
    assert.equal(reason1, '');
    assert.equal(op1.components[0].name, 'Button');

    // the first operation applied, the next drop names the next free candidate. AApp's file
    // already owns Button_2, Button_4 and Button_5, so the names skip them: Button_3, then
    // Button_6 once Button_3 is taken too.
    const [m1] = applyOps(m, op1);
    const [op2, reason2] = makeAddControl(m1, request);
    assert.equal(reason2, '');
    assert.equal(op2.components[0].name, 'Button_3');
    const [m2] = applyOps(m1, op2);
    const [op3] = makeAddControl(m2, request);
    assert.equal(op3.components[0].name, 'Button_6');

    // where the whole Button family is free, the names run Button, Button_2, Button_3
    let running = await fixtureModel('mini_app.m');
    for (const expected of ['Button', 'Button_2', 'Button_3']) {
        const [opRun] = makeAddControl(running, {
            type: 'uibutton', variant: 'push', parent: '', point: [100, 100],
        });
        assert.equal(opRun.components[0].name, expected);
        [running] = applyOps(running, opRun);
    }

    // a base that is taken is skipped to the next free name. The modified copy declares Button
    // in the properties block, carries a method Button_2, and an unowned statement that names
    // app.Button_3 - so the drop lands on Button_4.
    const text = (await fixtureText('mini_app.m'))
        .replace('        function StartButtonButtonPushedFcn(app, event)\n        end\n',
            '        function StartButtonButtonPushedFcn(app, event)\n        end\n\n'
            + '        function Button_2(app)\n        end\n')
        .replace('        function StartButtonButtonPushedFcn(app, event)\n',
            '        function StartButtonButtonPushedFcn(app, event)\n'
            + '            app.Button_3 = demoValue;\n')
        .replace('        UIFigure\n', '        UIFigure\n        Button\n');
    const mm = modelOf(text);
    const [op, reason] = makeAddControl(mm, {
        type: 'uibutton', variant: 'push', parent: '', point: [100, 100],
    });
    assert.equal(reason, '');
    assert.equal(op.components[0].name, 'Button_4');
});

test('a tab group is one operation with two names chosen together', async () => {
    const m = await fixtureModel('AApp.m');
    const [op, reason] = makeAddControl(m, {
        type: 'uitabgroup', variant: '', parent: 'Panel_3', point: [233, 566],
    });
    assert.equal(reason, '');
    assert.equal(op.components.length, 2, 'one drop, two components');
    // TabGroup is taken in AApp, so the pair advances together: TabGroup_2 and Tab_2, though a
    // plain Tab would be free on its own. A clash on either name refuses both.
    assert.equal(op.components[0].name, 'TabGroup_2');
    assert.equal(op.components[0].type, 'uitabgroup');
    assert.equal(op.components[1].name, 'Tab_2');
    assert.equal(op.components[1].type, 'uitab');
    assert.deepEqual(op.components[1].props, [{ name: 'Title', value: "'Tab'" }]);
    // the position belongs to the first component, the group; the tab has none of its own
    assert.equal(op.position.length, 4);

    // where TabGroup itself is free, the pair is TabGroup and Tab
    const plain = modelOf([
        'classdef PlainApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 800 600];',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));
    const [op2] = makeAddControl(plain, {
        type: 'uitabgroup', variant: '', parent: '', point: [400, 300],
    });
    assert.equal(op2.components[0].name, 'TabGroup');
    assert.equal(op2.components[1].name, 'Tab');
});

test("the declaration goes after the properties block in the block's own style", async () => {
    // typed: AApp's block aligns the class in a column, and the new declaration joins it
    const m = await fixtureModel('AApp.m');
    const column = m.lines[9].indexOf('matlab.ui.Figure');
    assert.ok(column > 0, 'the fixture line carries the class of UIFigure');
    const anchors = findAddControlAnchors(m.lines, m.methods);
    assert.deepEqual(
        { properties: anchors.properties, components: anchors.components },
        { properties: 150, components: 877 },
        'the anchors on AApp.m: the last declaration, and the last component block');

    const [op] = makeAddControl(m, buttonRequest());
    const [m2, report] = applyOps(m, op);
    assert.equal(report.skipped.length, 0);
    const declaration = '        Button'
        + ' '.repeat(column - 8 - 'Button'.length) + 'matlab.ui.control.Button';
    assert.equal(m2.lines[150], declaration, 'the typed declaration joins the class column');
    assert.equal(m2.lines[151], '    end', 'the declaration lands before the block end');

    // bare: mini_app's block carries bare names
    const mini = await fixtureModel('mini_app.m');
    const miniAnchors = findAddControlAnchors(mini.lines, mini.methods);
    assert.deepEqual(
        { properties: miniAnchors.properties, components: miniAnchors.components },
        { properties: 35, components: 81 },
        'the anchors on mini_app.m');
    const [opMini] = makeAddControl(mini, {
        type: 'uilabel', variant: '', parent: '', point: [100, 100],
    });
    const [mini2] = applyOps(mini, opMini);
    assert.equal(mini2.lines[35], '        Label', 'the bare declaration is the bare name');
    assert.equal(mini2.lines[36], '    end');

    // a block with comments gets the comment, at the column the block's comments share
    const commented = [
        'classdef CommentApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure    % matlab.ui.Figure',
        '        InfoPanel   % matlab.ui.container.Panel',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.InfoPanel = uipanel(app.UIFigure);',
        '            app.InfoPanel.Position = [20 20 200 150];',
        '        end',
        '    end',
        'end',
        '',
    ];
    const commentColumn = commented[2].indexOf('%');
    const [opComment] = makeAddControl(modelOf(commented.join('\n')), {
        type: 'uibutton', variant: 'push', parent: 'InfoPanel', point: [100, 100],
    });
    const [commented2] = applyOps(modelOf(commented.join('\n')), opComment);
    assert.equal(commented2.lines[4],
        '        Button' + ' '.repeat(commentColumn - 14) + '% matlab.ui.control.Button',
        'the commented declaration joins the comment column');
    assert.equal(commented2.lines[5], '    end');
});

test("the block goes after the last component's block", async () => {
    // on AApp the last component is TextArea_3; the new block follows its Position line
    const m = await fixtureModel('AApp.m');
    const [op] = makeAddControl(m, buttonRequest());
    const [m2] = applyOps(m, op);
    assert.equal(m2.lines[877], '            app.TextArea_3.Position = [12 12 728 802];',
        'the anchor line stays');
    assert.equal(m2.lines[878], '');
    assert.equal(m2.lines[879], '            % Create Button');
    assert.equal(m2.lines[880], '            app.Button = uibutton(app.Panel_3);');
    assert.equal(m2.lines[881], `            app.Button.Position = [${op.position.join(' ')}];`);
    assert.equal(m2.lines[882], "            app.Button.Text = 'Button';");
    assert.equal(m2.lines[883], '', 'the blank the file had stays after the new block');
    assert.equal(m2.lines[884], '        end');

    // on mini_app an unowned statement follows the last block; it is not part of the block,
    // and the new block lands before it
    const mini = await fixtureModel('mini_app.m');
    const [opMini] = makeAddControl(mini, {
        type: 'uilabel', variant: '', parent: '', point: [100, 100],
    });
    const [mini2] = applyOps(mini, opMini);
    const itemsAt = mini2.lines.indexOf("            app.ListBox.Items = {'alpha', 'beta'};");
    assert.equal(itemsAt, 81, 'the anchor is the last line of the ListBox block');
    assert.equal(mini2.lines[itemsAt + 1], '');
    assert.equal(mini2.lines[itemsAt + 2], '            % Create Label');
    assert.equal(mini2.lines[itemsAt + 3], '            app.Label = uilabel(app.UIFigure);');
    assert.equal(mini2.lines[itemsAt + 4],
        `            app.Label.Position = [${opMini.position.join(' ')}];`);
    assert.equal(mini2.lines[itemsAt + 5], "            app.Label.Text = 'Label';",
        'the default Text line is written');
    assert.equal(mini2.lines[itemsAt + 6], '            app.TagLabel.Icon = someIconPath;',
        'the unowned statement stays after the new block, outside it');

    // on a text whose createComponents creates only the figure, the block goes after the
    // figure's creation lines and before the lines that show the figure
    const template = [
        'classdef FreshApp < matlab.apps.AppBase',
        '',
        '    % Properties that correspond to app components',
        '    properties (Access = public)',
        '        UIFigure   % matlab.ui.Figure',
        '    end',
        '',
        '    methods (Access = private)',
        '',
        '        % Code that executes after component creation',
        '        function startupFcn(app)',
        '        end',
        '',
        '        % Close function',
        '        function UIFigureCloseRequest(app, event)',
        '            delete(app)',
        '        end',
        '    end',
        '',
        '    % App initialization and construction',
        '    methods (Access = private)',
        '',
        '        % Create UIFigure and components',
        '        function createComponents(app)',
        '',
        '            % Create UIFigure and hide until all components are created',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 480];',
        "            app.UIFigure.Name = 'MATLAB App';",
        '',
        '            % Show the figure after all components are created',
        "            app.UIFigure.Visible = 'on';",
        '        end',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        % Construct app',
        '        function app = FreshApp',
        '            createComponents(app)',
        '            registerApp(app, app.UIFigure)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const tm = modelOf(template);
    const [opPanel] = makeAddControl(tm, {
        type: 'uipanel', variant: '', parent: '', point: [320, 240],
    });
    const [tm2] = applyOps(tm, opPanel);
    const nameAt = tm2.lines.indexOf("            app.UIFigure.Name = 'MATLAB App';");
    assert.ok(nameAt > 0, 'the figure creation lines are there');
    assert.equal(tm2.lines[nameAt + 1], '', 'the blank line comes first');
    assert.equal(tm2.lines[nameAt + 2], '            % Create Panel');
    assert.equal(tm2.lines[nameAt + 3], '            app.Panel = uipanel(app.UIFigure);');
    assert.equal(tm2.lines[nameAt + 4],
        `            app.Panel.Position = [${opPanel.position.join(' ')}];`);
    assert.equal(tm2.lines[nameAt + 5], '', 'the blank the template had stays');
    assert.equal(tm2.lines[nameAt + 6],
        '            % Show the figure after all components are created',
        'the insertion is never after the line that shows the figure');
});

test('the parent under the pointer is the panel, the showing tab, the first panel among the ancestors, else the figure', async () => {
    // mini_app: a root grid, a grid-placed panel and tab group, two tabs - Tab1 showing
    const mini = await fixtureModel('mini_app.m');
    const miniRows = mini.controls.map((control) => control.type === 'uitab'
        ? { ...control, shown: control.name === 'Tab1' }
        : control);

    // the uipanel under the pointer
    assert.equal(parentUnderPointer(miniRows, 'InfoPanel'), 'InfoPanel');
    // a tab that is not showing: the tab showing there
    assert.equal(parentUnderPointer(miniRows, 'Tab2'), 'Tab1');
    // anything that lies on a tab: the tab showing there
    assert.equal(parentUnderPointer(miniRows, 'StartButton'), 'Tab1');
    assert.equal(parentUnderPointer(miniRows, 'CheckBox'), 'Tab1');
    // never a grid: a hit on the root grid, or on a control the grid places, answers the figure
    assert.equal(parentUnderPointer(miniRows, 'GridLayout'), '$root');
    assert.equal(parentUnderPointer(miniRows, 'TagLabel'), '$root');
    // no hit at all: the figure
    assert.equal(parentUnderPointer(miniRows, ''), '$root');

    // AApp: labels inside panels inside tabs. No shown flags, so a group shows its first tab.
    const aapp = await fixtureModel('AApp.m');
    const aappRows = aapp.controls;
    assert.equal(parentUnderPointer(aappRows, 'Label_8'), 'Panel_3',
        'the first uipanel among the ancestors');
    assert.equal(parentUnderPointer(aappRows, 'SharpenChk'), 'Panel_3',
        'a control directly on a panel: that panel');
    assert.equal(parentUnderPointer(aappRows, 'Axes_2'), 'Panel_8');
    assert.equal(parentUnderPointer(aappRows, 'Button_7'), 'MainTab',
        'a control on the tab that is not showing: the tab showing there');
    assert.equal(parentUnderPointer(aappRows, 'CalibTab'), 'MainTab',
        'a hit on a hidden tab: the tab showing there');
    assert.equal(parentUnderPointer(aappRows, 'TabGroup'), '$root',
        'a hit on the tab group itself: never the group');
});

test("the rectangle is clamped inside the parent's drawable area", async () => {
    const m = await fixtureModel('AApp.m');
    const absolute = controlRects(rectsOf(m));

    // the drawable area of Panel_3, absolute, as the rect tables compute it
    const draw = parentDrawOf(absolute, 'Panel_3');
    assert.deepEqual(draw, [14, 345, 438, 442]);

    // centred on the point when the default size fits: the expectation from the table
    const ask = buttonRequest();
    const [op, reason] = makeAddControl(m, ask);
    assert.equal(reason, '');
    assert.deepEqual(op.position, clampedPosition(KINDS.uibutton.size, draw, ask.point));
    assert.ok(op.position[0] >= 0 && op.position[1] >= 0
        && op.position[0] + op.position[2] <= draw[2]
        && op.position[1] + op.position[3] <= draw[3],
        'the rectangle lies inside the drawable area');

    // moved at the corner: a drop near the edge lands flush inside
    const cornerAsk = { type: 'uibutton', variant: 'push', parent: 'Panel_3', point: [15, 346] };
    const [corner] = makeAddControl(m, cornerAsk);
    assert.deepEqual(corner.position, clampedPosition(KINDS.uibutton.size, draw, cornerAsk.point));

    // shrunk on the smaller axis only: Panel_4's drawable is 438 x 50, shorter than the
    // text area's default height, so only the height shrinks
    const draw4 = parentDrawOf(absolute, 'Panel_4');
    assert.deepEqual(draw4, [14, 279, 438, 50]);
    const areaAsk = { type: 'uitextarea', variant: '', parent: 'Panel_4', point: [233, 304] };
    const [area] = makeAddControl(m, areaAsk);
    assert.deepEqual(area.position,
        clampedPosition(KINDS.uitextarea.size, draw4, areaAsk.point));

    // a parent whose drawable area is under 20 px in a direction refuses the drop
    const small = modelOf([
        'classdef SmallApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        TinyPanel',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.TinyPanel = uipanel(app.UIFigure);',
        '            app.TinyPanel.Position = [10 10 15 12];',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));
    const [nowhere, smallReason] = makeAddControl(small, {
        type: 'uibutton', variant: 'push', parent: 'TinyPanel', point: [15, 15],
    });
    assert.equal(nowhere, null);
    assert.match(smallReason, /20 px/);

    // a parent that is not there, and one that is no pixel container
    const [ghost, ghostReason] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: 'NoSuchPanel', point: [10, 10],
    });
    assert.equal(ghost, null);
    assert.match(ghostReason, /no control NoSuchPanel/);
    const [leaf, leafReason] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: 'Button_2', point: [10, 10],
    });
    assert.equal(leaf, null);
    assert.match(leafReason, /not a container that positions its children by pixels/);
});

test('a drop on one of the eleven amendment kinds refuses as on every leaf', () => {
    // a leaf is no parent that positions its children by pixels, whatever its kind: the
    // ListBox of Amendment B refuses the drop that names it, and so does the tree, whose
    // class sits in the container namespace - the container of a file's parent chain is a
    // uipanel or a uitab alone
    const text = [
        'classdef LeafApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        ListBox',
        '        Tree',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.ListBox = uilistbox(app.UIFigure);',
        '            app.ListBox.Position = [40 40 100 100];',
        '            app.Tree = uitree(app.UIFigure);',
        '            app.Tree.Position = [200 40 120 100];',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = modelOf(text);
    const [op, reason] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: 'ListBox', point: [60, 60],
    });
    assert.equal(op, null);
    assert.match(reason, /not a container that positions its children by pixels/);
    const [treeOp, treeReason] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: 'Tree', point: [240, 60],
    });
    assert.equal(treeOp, null);
    assert.match(treeReason, /not a container that positions its children by pixels/);
});

test('the components anchor never lands after the line that shows the figure', async () => {
    // a crafted, pathological order: a component created below the lines that show the
    // figure - the new block still goes above the show line
    const text = [
        'classdef OddApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        OKButton',
        '    end',
        '',
        '    methods (Access = private)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        "            app.UIFigure.Visible = 'on';",
        '            app.OKButton = uibutton(app.UIFigure);',
        '            app.OKButton.Position = [100 100 100 22];',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const showText = "            app.UIFigure.Visible = 'on';";
    const anchors = findAddControlAnchors(text.split(/\r?\n/), []);
    const showAt = text.split(/\r?\n/).indexOf(showText) + 1;
    assert.ok(anchors !== null, 'the anchors are found');
    assert.ok(anchors.components < showAt, 'the anchor is above the show line');

    const m = modelOf(text);
    const [op] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: '', point: [200, 150],
    });
    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));
    const showLine = m2.lines.indexOf(showText);
    const positionAt = m2.lines.indexOf(`            app.Button.Position = [${op.position.join(' ')}];`);
    assert.ok(positionAt > 0 && positionAt < showLine,
        'the new block is written above the line that shows the figure');
});

test('applyOps inserts the two parts and shifts the later operations', async () => {
    const m = await fixtureModel('AApp.m');
    const [op] = makeAddControl(m, buttonRequest());
    // a later operation, recorded before the insertion moves the lines below the block anchor
    const [later] = makeOp(m, 'setProperty', 'Button_5', 'Text', "'halt'");
    assert.ok(later.line > 150 && later.line < 877,
        'the later operation stands between the two anchors');
    const startupBefore = m.methods.find((method) => method.name === 'startupFcn');
    const delBefore = m.methods.find((method) => method.name === 'delete');
    assert.ok(delBefore !== undefined && delBefore.startLine > 877,
        'the delete method stands below the block anchor');

    const [m2, report] = applyOps(m, [op, later]);
    assert.deepEqual(report.applied, [true, true], JSON.stringify(report.skipped));

    // the declaration, byte-exact, after the last line of the properties block
    const column = m.lines[9].indexOf('matlab.ui.Figure');
    const declaration = '        Button'
        + ' '.repeat(column - 8 - 'Button'.length) + 'matlab.ui.control.Button';
    assert.equal(m2.lines[150], declaration);
    assert.equal(m2.lines[151], '    end');

    // the block, byte-exact, a blank line first, after the last line of the last block
    const block = [
        '',
        '            % Create Button',
        '            app.Button = uibutton(app.Panel_3);',
        `            app.Button.Position = [${op.position.join(' ')}];`,
        "            app.Button.Text = 'Button';",
    ];
    assert.equal(m2.lines[877], '            app.TextArea_3.Position = [12 12 728 802];');
    for (let k = 0; k < block.length; k += 1) {
        assert.equal(m2.lines[878 + k], block[k]);
    }
    assert.equal(m2.lines[883], '');
    assert.equal(m2.lines[884], '        end');

    // the whole file is the old lines with exactly the six spliced in, the later operation's
    // own rewrite included, terminators included
    const original = m.src.terminators;
    const expectedLines = [
        ...m.lines.slice(0, 150),
        declaration,
        ...m.lines.slice(150, 877),
        ...block,
        ...m.lines.slice(877),
    ];
    expectedLines[later.line] = later.text;   // the shifted line the setProperty rewrote
    const expectedTerminators = [
        ...original.slice(0, 150),
        original[149],
        ...original.slice(150, 877),
        ...block.map(() => original[876]),
        ...original.slice(877),
    ];
    assert.deepEqual(m2.lines, expectedLines);
    assert.deepEqual(m2.src.terminators, expectedTerminators);

    // the later operation was shifted by the declaration and still applied
    assert.equal(m2.lines[later.line], "            app.Button_5.Text = 'halt';",
        'the rewritten line sits one line below where it was recorded');

    // the method records shifted with the insertions
    const startup = m2.methods.find((method) => method.name === 'startupFcn');
    assert.equal(startup.startLine, startupBefore.startLine + 1,
        'a method between the anchors shifts by the declaration only');
    const del = m2.methods.find((method) => method.name === 'delete');
    assert.equal(del.startLine, delBefore.startLine + 6,
        'a method below the block anchor shifts by both insertions');
});

test('a name taken since the drop skips the operation with its reason', async () => {
    const m = await fixtureModel('AApp.m');
    const [op] = makeAddControl(m, buttonRequest());
    assert.equal(op.components[0].name, 'Button');

    // the agent edited the file after the drop: some line now names app.Button
    m.lines[156] = '        app.Button = demoValue; % the agent added this';
    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], false);
    assert.equal(report.skipped.length, 1);
    assert.equal(report.skipped[0].opIndex, 1);
    assert.match(report.skipped[0].reason, /Button/);
    assert.deepEqual(m2.lines, m.lines, 'nothing is written');
});

test('a parent gone or no longer a pixel container skips the operation with its reason', async () => {
    const creationLine = '            app.Panel_3 = uipanel(app.Panel_1);';
    const at = (await fixtureModel('AApp.m')).lines.indexOf(creationLine);
    assert.ok(at > 0, 'the fixture creates Panel_3');

    // the parent's creation became a grid: no longer a container that positions by pixels
    const m1 = await fixtureModel('AApp.m');
    m1.lines[at] = '            app.Panel_3 = uigridlayout(app.Panel_1);';
    const [op1] = makeAddControl(m1, buttonRequest());
    const [r1, report1] = applyOps(m1, op1);
    assert.equal(report1.applied[0], false);
    assert.match(report1.skipped[0].reason, /no longer a container that positions its children by pixels/);
    assert.deepEqual(r1.lines, m1.lines);

    // the parent's creation is gone
    const m2 = await fixtureModel('AApp.m');
    m2.lines[at] = '            app.SomethingElse = uilabel(app.Panel_1);';
    const [op2] = makeAddControl(m2, buttonRequest());
    const [r2, report2] = applyOps(m2, op2);
    assert.equal(report2.applied[0], false);
    assert.match(report2.skipped[0].reason, /gone from the file/);
    assert.deepEqual(r2.lines, m2.lines);
});

test('the operation survives a JSON round-trip unchanged', async () => {
    const m = await fixtureModel('AApp.m');
    const [button] = makeAddControl(m, buttonRequest());
    assert.deepEqual(JSON.parse(JSON.stringify(button)), button);
    const [group] = makeAddControl(m, {
        type: 'uitabgroup', variant: '', parent: 'Panel_3', point: [233, 566],
    });
    assert.deepEqual(JSON.parse(JSON.stringify(group)), group);
});

test('validateSave passes the result and the gate holds', async () => {
    const bytes = await fixtureBytes('AApp.m');
    const m = parseComponents(readAppSource(bytes, 'AApp.m'));
    const [op] = makeAddControl(m, buttonRequest());

    const report = validateSave(m, op, bytes);
    assert.deepEqual(report.problems, []);
    assert.equal(report.ok, true);

    // the re-read model holds the new control
    const [m2] = applyOps(m, op);
    const reread = parseComponents(
        readAppSource(new TextEncoder().encode(serializeModel(m2)), 'AApp.m'));
    const button = reread.controls.find((control) => control.name === 'Button');
    assert.ok(button !== undefined, 'the re-read model holds the new control');
    assert.equal(button.type, 'uibutton');
    assert.equal(button.parent, 'Panel_3');
    assert.equal(button.props.find((prop) => prop.name === 'Text').valueText, "'Button'");
    assert.equal(button.props.find((prop) => prop.name === 'Position').valueText,
        `[${op.position.join(' ')}]`);
});

test('a file without the properties block refuses the operation', async () => {
    const text = [
        'classdef BareApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = modelOf(text);
    const [op] = makeAddControl(m, {
        type: 'uibutton', variant: 'push', parent: '', point: [100, 100],
    });
    assert.notEqual(op, null, 'the drop itself is allowed; the apply refuses');
    const [m2, report] = applyOps(m, op);
    assert.equal(report.applied[0], false);
    assert.match(report.skipped[0].reason, /properties/);
    assert.deepEqual(m2.lines, m.lines);

    // a file with no component and no figure block to anchor on refuses too
    const empty = modelOf([
        'classdef EmptyApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n'));
    const [op2] = makeAddControl(empty, {
        type: 'uibutton', variant: 'push', parent: '', point: [50, 50],
    });
    const [, report2] = applyOps(empty, op2);
    assert.equal(report2.applied[0], false);
    assert.match(report2.skipped[0].reason, /anchor/);
});

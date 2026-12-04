// The mock import's pure core (Task 9, design 7.1 stages 3-4): the spike's rule table over
// measured rect tables, and the App Designer-style file the writer writes. No Edge here - the
// rect tables are written in the test, the shape measureMock answers (design 11.2's contract).
// Every expected Position is computed in a comment by the documented conversion:
//
//   written = [x0 - L + (1+k),  B - y1 + (1+k),  w, h]
//
// where (x0, y0, x1, y1) are the child's mock rect edges (half-up rounded), (L, B) is the
// parent's drawable LEFT and BOTTOM edge in root coordinates, and (1+k) is the measured
// MATLAB nesting offset (design 11.1: each control draws (1 + container levels) px left and
// down of its written Position, so the importer pre-shifts; a uipanel/uibuttongroup ancestor
// counts one level each, the tab group with its tab counts one together; the root is 0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { syntaxCheck } from '../../src/core/syntaxCheck.mjs';
import { planFromRects, generateApp } from '../../src/core/mockImport.mjs';

// One full annotated mock as rect tables, two states, root 400x300: every rule-table row of
// the design's stage 3 at least once. Entries align by index across the states; a rect
// [0, 0, 0, 0] is the measurer's "not rendered in this state".
const MAIN = [
    { type: 'uitabgroup', name: 'TabGroup', rect: [0, 0, 400, 300] },
    { type: 'uitab', name: 'MainTab', title: '重建 · 显示', rect: [0, 0, 400, 300] },
    { type: 'uilabel', name: 'LeftBar', title: '侧栏', rect: [-56, 20, 120, 260] },
    { type: 'uipanel', name: 'Panel_1', title: '参数', rect: [30, 40, 200, 100] },
    { type: 'uibutton', name: 'RunButton', rect: [50, 60, 100, 22] },
    { type: 'uibutton', variant: 'state', name: 'ModeSwitch', rect: [50, 84, 100, 22] },
    { type: 'uipanel', variant: 'scrollarea', rect: [10, 150, 200, 140] },
    { type: 'uilabel', title: '模式', rect: [16, 158, 40, 22] },
    { type: 'uidropdown', value: '自动|手动|调试', rect: [60, 156, 100, 22] },
    { type: 'uiradiobutton', group: 'MethodGroup', title: '手动', value: '1', rect: [16, 190, 84, 22] },
    { type: 'uiradiobutton', group: 'MethodGroup', title: '自动', rect: [16, 214, 84, 22] },
    { type: 'uicheckbox', title: '标定', value: '1', rect: [16, 240, 84, 22] },
    { type: 'uislider', rect: [220, 20, 160, 18] },
    { type: 'uitextarea', value: '第一行|第二行', rect: [240, 160, 120, 60] },
    { type: 'uiaxes', rect: [240, 230, 120, 60] },
    { type: 'uigauge', name: 'StrayGauge', rect: [350, 270, 40, 30] },
    { type: 'uipanel', name: 'GhostPanel', rect: [0, 0, 0, 0] },
    { type: 'uibutton', name: 'Button', rect: [300, 30, 100, 22] },
    { type: 'uibutton', rect: [300, 60, 100, 22] },
    { type: 'uieditfield', value: '试样 1', rect: [240, 20, 100, 22] },
    { type: 'uieditfield', variant: 'numeric', value: '3.5', rect: [240, 44, 100, 22] },
    { type: 'uitab', name: 'CalibTab', title: '标定', rect: [0, 0, 0, 0] },
    { type: 'uicheckbox', name: 'CalibDone', title: '已完成', value: '1', rect: [0, 0, 0, 0] },
];
// The same document, the cal state: only the tab group, CalibTab and its checkbox render.
const CAL = MAIN.map((entry) => ({ ...entry, rect: [0, 0, 0, 0] }));
CAL[0].rect = [0, 0, 400, 300];        // the tab group renders in every state
CAL[21].rect = [0, 0, 400, 300];       // CalibTab is the page cal shows
CAL[22].rect = [20, 20, 84, 22];       // its checkbox with it
const TABLES = { states: { main: MAIN, cal: CAL } };
const named = (plan, name) => plan.controls.find((control) => control.name === name);

test('the rule table maps the rect tables row by row', () => {
    const plan = planFromRects(TABLES, 'IDT mock');

    assert.equal(plan.className, 'IDT_mock', 'the classdef name is the sanitized mock stem');
    assert.deepEqual(plan.root, { w: 400, h: 300 }, 'the tab group\'s box is the app root');

    // --- win/root: the tab group's box is the root, so its Position sits at the root frame
    // [0 - 0 + 1, 300 - 300 + 1, 400, 300] = [1, 1, 400, 300] (k = 0, the +1 is the root-level
    // drawn offset, design 11.1).
    const group = named(plan, 'TabGroup');
    assert.equal(group.type, 'uitabgroup');
    assert.equal(group.parent, '', 'the tab group\'s parent is the figure');
    assert.deepEqual(group.position, [1, 1, 400, 300]);

    // --- the tab pair: each page is a tab, its own rect never used; the state that shows a
    // page owns its entry.
    const main = named(plan, 'MainTab');
    const cal = named(plan, 'CalibTab');
    assert.equal(main.position, null, 'MATLAB sizes a tab, the file writes no Position');
    assert.equal(main.parent, 'TabGroup', 'a tab whose nearest ancestor is the root joins the group');
    assert.equal(main.title, '重建 · 显示');
    assert.equal(main.state, 'main');
    assert.equal(cal.state, 'cal', 'the owning state is the one that rendered the page');
    assert.equal(cal.title, '标定');

    // --- off-viewport (Review Focus 1): the left bar overflows the root by 56 px; its true
    // rect flows through unclamped, and the conversion keeps the negative numbers:
    //   [-56 + 1, 300 - 280 + 1, 120, 260] = [-55, 21, 120, 260] (contained in no open
    //   container - the rect leaves the root box - so the parent is the figure, k = 0).
    const bar = named(plan, 'LeftBar');
    assert.deepEqual(bar.rect, [-56, 20, 120, 260], 'no clamp: the true mock rect is kept');
    assert.deepEqual(bar.position, [-55, 21, 120, 260], 'no clamp: the true numbers are written');

    // --- a panel with a title (bordered, so its drawable frame is 1 px in at left and
    // bottom): [30 - 1 + 2, 299 - 140 + 2, 200, 100] = [31, 161, 200, 100]. The frame is the
    // tab's: L = 0 + 1, B = 300 - 1 (TAB_INSET (1, 1), design 11.1); k = 1 (the tab chain).
    const panel = named(plan, 'Panel_1');
    assert.deepEqual(panel.position, [31, 161, 200, 100]);
    assert.equal(panel.title, '参数');
    assert.equal(panel.border, 'line');

    // --- nesting per level: RunButton lies in Panel_1 in the tab. Panel_1's drawable frame is
    // L = 30 + 1 = 31, B = 140 - 1 = 139; k = 2 (the panel + the tab chain), so the offset
    // is 3: [50 - 31 + 3, 139 - 82 + 3, 100, 22] = [22, 60, 100, 22].
    assert.deepEqual(named(plan, 'RunButton').position, [22, 60, 100, 22]);
    // ModeSwitch [50, 84, 100, 22] in the same panel: [50 - 31 + 3, 139 - 106 + 3, ...].
    assert.deepEqual(named(plan, 'ModeSwitch').position, [22, 36, 100, 22]);

    // --- a scrollarea: a borderless panel with Scrollable 'on' - no drawable inset. Its name
    // is auto: the base Panel (7.4), the pinned Panel_1 not colliding.
    const scroll = named(plan, 'Panel');
    assert.equal(scroll.type, 'uipanel');
    assert.equal(scroll.variant, 'scrollarea');
    assert.equal(scroll.border, 'none');
    assert.equal(scroll.scroll, 'on');
    assert.deepEqual(scroll.position, [11, 11, 200, 140], '[10 - 1 + 2, 299 - 290 + 2, ...]');
    // its child uses the borderless frame L = 10, B = 290: [16 - 10 + 3, 290 - 180 + 3, ...].
    assert.deepEqual(named(plan, 'Label').position, [9, 113, 40, 22]);

    // --- a dropdown with items: data-m-value carries the items and the value (contract 11.2),
    // pipe-separated; the first item is the value.
    const dropdown = named(plan, 'DropDown');
    assert.deepEqual(dropdown.items, ['自动', '手动', '调试']);
    assert.equal(dropdown.value, '自动');
    assert.deepEqual(dropdown.position, [53, 115, 100, 22]);

    // --- radios grouped: data-m-group synthesizes one virtual uibuttongroup before the first
    // member, its rect the members' union padded 2 px, border none, no title:
    //   union [16, 190]..[100, 236], padded -> [14, 188, 88, 50]; position in the borderless
    //   scroll panel's frame: [14 - 10 + 3, 290 - 238 + 3, 88, 50] = [7, 55, 88, 50].
    const groupNode = named(plan, 'MethodGroup');
    assert.equal(groupNode.type, 'uibuttongroup');
    assert.equal(groupNode.parent, 'Panel');
    assert.deepEqual(groupNode.rect, [14, 188, 88, 50]);
    assert.deepEqual(groupNode.position, [7, 55, 88, 50]);
    assert.equal(groupNode.border, 'none');
    assert.equal(groupNode.title, '');
    // each radio's parent is the group; the group is one more nesting level (k = 3 here), the
    // group's borderless frame is L = 14, B = 238:
    //   手动: [16 - 14 + 4, 238 - 212 + 4, 84, 22] = [6, 30, 84, 22]; value '1' -> true.
    const radio1 = named(plan, 'RadioButton');
    assert.equal(radio1.parent, 'MethodGroup');
    assert.deepEqual(radio1.position, [6, 30, 84, 22]);
    assert.equal(radio1.value, true);
    //   自动: [16 - 14 + 4, 238 - 236 + 4, 84, 22] = [6, 6, 84, 22]; no declaration -> false.
    const radio2 = named(plan, 'RadioButton_2');
    assert.deepEqual(radio2.position, [6, 6, 84, 22]);
    assert.equal(radio2.value, false);

    // --- a checkbox: state from data-m-checked, text from data-m-title.
    const checkbox = named(plan, 'CheckBox');
    assert.equal(checkbox.title, '标定');
    assert.equal(checkbox.value, true);
    assert.deepEqual(checkbox.position, [9, 31, 84, 22], '[16 - 10 + 3, 290 - 262 + 3, ...]');

    // --- a slider: the file height is forced to 3 px, the track centred on the mock's:
    //   px = 220 - 1 + 2 = 221; py = B - (y + h/2) - 1.5 + (1+k) = 299 - 29 - 1.5 + 2 = 270.5,
    //   half-up -> 271.
    assert.deepEqual(named(plan, 'Slider').position, [221, 271, 160, 3]);

    // --- a text area: the lines of data-m-value, pipe-separated.
    const area = named(plan, 'TextArea');
    assert.deepEqual(area.lines, ['第一行', '第二行']);
    assert.deepEqual(area.position, [241, 81, 120, 60], '[240 - 1 + 2, 299 - 220 + 2, ...]');

    // --- axes: the mock rect inset by the measured draw-area margin (left 16, top 9,
    // right 13, bottom 17): [240+16, 230+9, 120-29, 60-26] = [256, 239, 91, 34], then the
    // tab frame as any control: [256 - 1 + 2, 299 - 273 + 2, 91, 34] = [257, 28, 91, 34].
    assert.deepEqual(named(plan, 'UIAxes').position, [257, 28, 91, 34]);

    // --- an edit field pair: text by default, numeric by variant.
    const text = named(plan, 'EditField');
    assert.equal(text.variant, '');
    assert.deepEqual(text.position, [241, 259, 100, 22]);
    const numeric = named(plan, 'EditField_2');
    assert.equal(numeric.variant, 'numeric');
    assert.equal(numeric.value, '3.5');
    assert.deepEqual(numeric.position, [241, 235, 100, 22]);

    // --- names by the 7.4 rules: data-m-name pins; the base advances _2, _3, ...; an auto
    // name skips the pinned 'Button'.
    assert.equal(named(plan, 'Button').rect.join(' '), '300 30 100 22', 'the pinned name wins');
    assert.equal(named(plan, 'Button_2').rect.join(' '), '300 60 100 22', 'the auto name skips');

    // --- hidden in every declared state: skipped, named in the report, never generated.
    assert.equal(named(plan, 'GhostPanel'), undefined);
    assert.deepEqual(plan.report.skipped, [{
        name: 'GhostPanel', type: 'uipanel',
        reason: 'hidden in every declared state',
    }]);

    // --- an unknown data-m-type: a named unmapped entry, never a guess (D8/D9). uigauge is a
    // palette kind, but the contract's mapped vocabulary does not carry it.
    assert.equal(named(plan, 'StrayGauge'), undefined);
    assert.deepEqual(plan.report.unmapped, [{
        name: 'StrayGauge', type: 'uigauge',
        reason: 'data-m-type is not in the contract\'s mapped vocabulary',
    }]);

    // --- the generation report: mapped counts per kind, the state list.
    assert.deepEqual(plan.report.states, ['main', 'cal']);
    assert.deepEqual(plan.report.mapped, {
        uifigure: 1, uitabgroup: 1, uitab: 2, uilabel: 2, uipanel: 2, uibutton: 4,
        uidropdown: 1, uibuttongroup: 1, uiradiobutton: 2, uicheckbox: 2,
        uislider: 1, uitextarea: 1, uiaxes: 1, uieditfield: 2,
    });
    assert.equal(plan.controls.length, 23, 'the figure + 22 mapped controls');
});

test("generateApp emits the writer's shape and re-parses to the plan", () => {
    const plan = planFromRects(TABLES, 'IDT mock');
    const text = generateApp(plan);

    // the tool's own syntax gate passes, and the file reads back through the whole stack
    assert.equal(syntaxCheck(text)[0], true, syntaxCheck(text)[1].map((m) => m.message).join('; '));
    const src = readAppSource(new TextEncoder().encode(text), 'IDT_mock.m');
    assert.equal(src.className, 'IDT_mock', 'the classdef and the constructor carry the name');

    const model = parseComponents(src);
    assert.equal(model.problems.length, 0, JSON.stringify(model.problems));
    assert.equal(model.unowned.length, 0, JSON.stringify(model.unowned));
    assert.deepEqual(model.methods.map((method) => method.name),
        // the constructor `function app = IDT_mock` is an output form without an argument
        // list: the reader names it, as it names every declaration form
        ['startupFcn', 'UIFigureCloseRequest', 'IDT_mock', 'delete'],
        'the startup and close-request methods of Decision N are there');

    // every control of the plan is created, parented and positioned as the plan says
    assert.equal(model.controls.length, 23, 'the figure + 22 controls, in creation order');
    for (const control of plan.controls) {
        if (control.type === 'uifigure') continue;     // the figure block is the writer's own
        const parsed = model.controls.find((row) => row.name === control.name);
        assert.notEqual(parsed, undefined, `the file creates ${control.name}`);
        assert.equal(parsed.type, control.type, `${control.name}'s kind`);
        assert.equal(parsed.parent, control.parent === '' ? 'UIFigure' : control.parent,
            `${control.name}'s parent`);
        if (control.position === null) {
            assert.equal(parsed.props.some((prop) => prop.name === 'Position'), false,
                `${control.name} carries no Position`);
        } else {
            const position = parsed.props.find((prop) => prop.name === 'Position');
            assert.equal(position.valueText, `[${control.position.join(' ')}]`,
                `${control.name}'s Position is the converted rect`);
        }
    }

    // the texts and values the attributes carried, as the writer writes them
    const linesOf = (name) => model.lines.filter((line) => line.includes(`app.${name}.`));
    assert.ok(linesOf('UIFigure').includes("            app.UIFigure.Position = [100 100 400 300];"),
        'the figure is [100 100 W H], the mock root\'s size');
    assert.ok(linesOf('MainTab').some((line) => line.includes("app.MainTab.Title = '重建 · 显示';")),
        'the tab title from data-m-title');
    assert.ok(linesOf('Panel_1').some((line) => line.includes("app.Panel_1.Title = '参数';")),
        'the panel title from data-m-title');
    assert.ok(linesOf('Panel').some((line) => line.includes("app.Panel.BorderType = 'none';"))
        && linesOf('Panel').some((line) => line.includes("app.Panel.Scrollable = 'on';")),
        'the scrollarea is a borderless scrollable panel');
    assert.ok(linesOf('MethodGroup').some((line) => line.includes("app.MethodGroup.BorderType = 'none';")),
        'the virtual group is borderless');
    assert.ok(linesOf('DropDown').some((line) => line.includes("app.DropDown.Items = {'自动', '手动', '调试'};"))
        && linesOf('DropDown').some((line) => line.includes("app.DropDown.Value = '自动';")),
        'the dropdown carries its items and its value');
    assert.ok(linesOf('CheckBox').some((line) => line.includes('app.CheckBox.Value = true;')),
        'the checkbox state from data-m-checked');
    assert.ok(linesOf('RadioButton').some((line) => line.includes('app.RadioButton.Value = true;')),
        'the radio state from data-m-checked');
    assert.ok(text.includes("app.ModeSwitch = uibutton(app.Panel_1, 'State');"),
        'the state button is created with the pinned State argument (AApp.m:69)');
    assert.ok(linesOf('ModeSwitch').some((line) => line.includes('app.ModeSwitch.Value = false;')),
        'the state button carries its default');
    assert.ok(text.includes("app.EditField_2 = uieditfield(app.MainTab, 'numeric');"),
        'the numeric edit field is created with the pinned numeric argument')
        && assert.ok(linesOf('EditField_2').some((line) => line.includes('app.EditField_2.Value = 3.5;')),
            'the numeric edit field carries its number');
    assert.ok(linesOf('EditField').some((line) => line.includes("app.EditField.Value = '试样 1';")),
        'the text edit field carries its text');
    assert.ok(linesOf('TextArea').some((line) => line.includes("app.TextArea.Value = {'第一行', '第二行'};")),
        'the text area carries its lines as a cellstr');
    assert.ok(linesOf('Slider').some((line) => line.includes('app.Slider.Position = [221 271 160 3];')),
        'the slider writes 3 px with the track centred');
    assert.ok(linesOf('Label').some((line) => line.includes("app.Label.Text = '模式';")),
        'the label text from data-m-title');

    // the writer's shape: CRLF, a final newline, and the creation-block shape of addControlLines
    assert.equal(/(?<!\r)\n/.test(text), false, 'no line ends with a bare LF');
    assert.equal(/\r\n/.test(text), true, 'the file uses CRLF line endings');
    assert.ok(text.includes('\r\n            % Create RadioButton\r\n'),
        'each block opens with the blank line and the % Create <Base> comment');
});

test('the plan is JSON-able and the generation is deterministic', () => {
    const plan = planFromRects(TABLES, 'IDT mock');
    const revived = JSON.parse(JSON.stringify(plan));
    assert.deepEqual(revived, plan, 'the plan survives a JSON round-trip unchanged');
    assert.equal(generateApp(revived), generateApp(plan), 'the same plan generates the same text');
});

test('the classdef name is the sanitized mock stem', () => {
    assert.equal(planFromRects(TABLES).className, 'ImportedApp', 'the default name');
    assert.equal(planFromRects(TABLES, 'IDT mock').className, 'IDT_mock');
    assert.equal(planFromRects(TABLES, '1app').className, 'App1app', 'a letter comes first');
    assert.equal(planFromRects(TABLES, '我的mock').className, 'App__mock', 'CJK becomes underscores');
});

test('a mock whose states do not align is refused', () => {
    const short = { states: { main: MAIN, cal: CAL.slice(0, 22) } };
    assert.throws(() => planFromRects(short), /disagree/, 'the entry counts must agree');
});

test('a mock without exactly one tab group is refused', () => {
    const noTabs = { states: { main: [MAIN[3], MAIN[4]] } };
    assert.throws(() => planFromRects(noTabs), /uitabgroup/, 'the root size comes from the tab group');
    const twoTabs = { states: { main: [MAIN[0], MAIN[0], MAIN[4]] } };
    assert.throws(() => planFromRects(twoTabs), /uitabgroup/, 'exactly one');
});

test('a mock that pins one name twice is refused', () => {
    const twice = { states: { main: [MAIN[0], MAIN[1], { ...MAIN[4] }, { ...MAIN[4] }] } };
    assert.throws(() => planFromRects(twice), /Button is pinned twice/, 'first pinned, then refused');
});

// The corpus pair (Task 11, V1): the committed golden beside the corpus mock. The e2e pins the
// route's bytes and its double-run determinism; here the golden is pinned cheap and direct - it
// re-parses through the whole stack, and the salient conversions the corpus exercises read back
// as the documented numbers (the off-viewport rect, the slider's 3 px, the axes margin, the
// scrollarea and the virtual group's BorderType, the pipe-separated lists, the values).
const CORPUS_GOLDEN = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'fixtures', 'import-mock', 'expected.m');

test('the committed corpus golden re-parses to the corpus app', async () => {
    const bytes = await fs.readFile(CORPUS_GOLDEN);
    const text = bytes.toString('utf8');
    assert.equal(/(?<!\r)\n/.test(text), false, 'no bare LF: the writer\'s CRLF spell');
    assert.ok(text.endsWith('\r\n'), 'the file ends with a final newline');
    assert.equal(syntaxCheck(text)[0], true, syntaxCheck(text)[1].map((m) => m.message).join('; '));

    const src = readAppSource(new Uint8Array(bytes), 'annotated.m');
    assert.equal(src.className, 'annotated', 'the classdef is the sanitized mock stem');
    const model = parseComponents(src);
    assert.equal(model.problems.length, 0, JSON.stringify(model.problems));
    assert.equal(model.unowned.length, 0, JSON.stringify(model.unowned));
    assert.deepEqual(model.methods.map((method) => method.name),
        ['startupFcn', 'UIFigureCloseRequest', 'annotated', 'delete']);
    assert.deepEqual(model.controls.map((control) => control.name), [
        'UIFigure', 'TabGroup', 'ShowTab', 'SideBar', 'ParamsPanel', 'RunButton', 'SampleField',
        'ThresholdField', 'ViewSlider', 'ViewAxes', 'LogArea', 'CalTab', 'Panel', 'Label',
        'Label_2', 'Label_3', 'SourceDropDown', 'MethodGroup', 'RadioButton', 'RadioButton_2',
        'RadioButton_3', 'CalCheckBox', 'CalButton',
    ]);

    const linesOf = (name) => model.lines.filter((line) => line.includes(`app.${name}.`));
    // off-viewport: the negative numbers are written, never clamped
    assert.ok(linesOf('SideBar').some((line) => line.includes('app.SideBar.Position = [-55 501 120 260];')),
        'the off-viewport bar keeps its true rect');
    // the slider: 3 px with the track centred; the axes: the mock rect inset by the margin
    assert.ok(linesOf('ViewSlider').some((line) => line.includes('app.ViewSlider.Position = [361 711 160 3];')),
        'the slider writes 3 px, the track centred');
    assert.ok(linesOf('ViewAxes').some((line) => line.includes('app.ViewAxes.Position = [377 382 391 294];')),
        'the axes carries the margin-inset plot area');
    // the scrollarea: borderless and scrollable, the variant convention's product
    assert.ok(linesOf('Panel').some((line) => line.includes("app.Panel.BorderType = 'none';"))
        && linesOf('Panel').some((line) => line.includes("app.Panel.Scrollable = 'on';")),
        'the scrollarea is a borderless scrollable panel');
    // the virtual radio group: borderless, no title; one checked radio of three
    assert.ok(linesOf('MethodGroup').some((line) => line.includes("app.MethodGroup.BorderType = 'none';")),
        'the virtual group is borderless');
    assert.ok(linesOf('RadioButton').some((line) => line.includes('app.RadioButton.Value = true;'))
        && linesOf('RadioButton_2').some((line) => line.includes('app.RadioButton_2.Value = false;'))
        && linesOf('RadioButton_3').some((line) => line.includes('app.RadioButton_3.Value = false;')),
        'the radios carry their declared states');
    // the pipe-separated lists: the dropdown's items and the text area's lines
    assert.ok(linesOf('SourceDropDown').some((line) => line.includes("app.SourceDropDown.Items = {'自动', '手动', '调试'};"))
        && linesOf('SourceDropDown').some((line) => line.includes("app.SourceDropDown.Value = '自动';")),
        'the dropdown carries its items and its first item as the value');
    assert.ok(linesOf('LogArea').some((line) => line.includes("app.LogArea.Value = {'就绪', '测量结束'};")),
        'the text area carries its lines as a cellstr');
    // the values: the numeric and the text field, the checkbox, the titles
    assert.ok(linesOf('ThresholdField').some((line) => line.includes('app.ThresholdField.Value = 3.5;'))
        && linesOf('SampleField').some((line) => line.includes("app.SampleField.Value = '试样 1';")),
        'the edit fields carry their values');
    assert.ok(linesOf('CalCheckBox').some((line) => line.includes('app.CalCheckBox.Value = true;')),
        'the checkbox state from data-m-checked');
    assert.ok(linesOf('ParamsPanel').some((line) => line.includes("app.ParamsPanel.Title = '参数';"))
        && linesOf('ShowTab').some((line) => line.includes("app.ShowTab.Title = '显示';"))
        && linesOf('CalTab').some((line) => line.includes("app.CalTab.Title = '标定';")),
        'the titles from data-m-title');
    assert.ok(linesOf('RunButton').some((line) => line.includes("app.RunButton.Text = '运行';")),
        'the button text from data-m-title');
});

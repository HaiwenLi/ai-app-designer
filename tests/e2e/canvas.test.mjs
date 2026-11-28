// The canvas (Task 13): the controls of the file are drawn where the file puts them, inside
// their parents, one tab of a tab group at a time. The harness drives the page in headless
// Edge; the server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startTool, writeTempFile } from '../helpers/tool.mjs';

test('the controls are drawn where the file puts them, parents included', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const state = await tool.page.evaluate('window.designer.state()');
    const rect = (name) => state.controls.find((c) => c.name === name).rect;
    assert.deepEqual(rect('Panel'), [20, 20, 300, 200]);
    assert.deepEqual(rect('C'), [31, 31, 80, 22]);
    assert.deepEqual(rect('Big'), [100, 200, 200, 100]);
    assert.deepEqual(rect('Small'), [150, 230, 60, 22]);
    assert.deepEqual(rect('A'), [350, 300, 80, 22]);
    const root = await tool.page.box('#appRoot');
    const a = await tool.page.box('[data-name="A"]');
    assert.deepEqual([a.x - root.x, a.y - root.y, a.w, a.h], [350, 78, 80, 22]);    // y is counted from the top here: 400 - 300 - 22
});

test('a control that cannot be placed is not drawn and is said', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    assert.equal(await tool.page.evaluate("document.querySelector('[data-name=\"StartButton\"]') === null"), true);
    const state = await tool.page.evaluate('window.designer.state()');
    assert.equal(state.controls.find((c) => c.name === 'StartButton').rect, null);
    assert.ok(state.diagnostics.some((d) => d.includes('StartButton') && d.includes('Position')));
    // TagLabel is drawn at its solved cell now: Layout.Row [1 2] with no Layout.Column spans
    // both rows of the one column. The grid's drawable area is 780 x 580 at (10, 10), and its
    // two '1x' rows share the 570 that is left after the spacing as 285 and 285, so the span
    // is the whole drawable area.
    const tag = state.controls.find((c) => c.name === 'TagLabel');
    assert.deepEqual(tag.rect, [10, 10, 780, 580]);
    assert.equal(tag.onCanvas, true);
    assert.equal(await tool.page.evaluate("document.querySelector('[data-name=\"TagLabel\"]') !== null"), true);
    // the grid's one approximate diagnostic replaces the aggregate line
    assert.equal(state.diagnostics[0], 'GridLayout：网格使用 fit 或 1x，大小为近似值');
    assert.equal(state.diagnostics.filter((d) => d.includes('GridLayout')).length, 1,
        state.diagnostics.join(' / '));
    const grid = state.controls.find((c) => c.name === 'GridLayout');
    assert.deepEqual(grid.rect, [0, 0, state.root[0], state.root[1]]);                         // a grid fills its parent, as MATLAB places it
    // the tab group and the panel sit in their solved cells: rows 285 high, tops 295 and 0
    assert.deepEqual(state.controls.find((c) => c.name === 'TabGroup').rect, [10, 305, 780, 285]);
    assert.deepEqual(state.controls.find((c) => c.name === 'InfoPanel').rect, [10, 10, 780, 285]);
});

test('only the tab that is shown is on the canvas', async (t) => {
    const tool = await startTool({ fixture: 'BApp.m' });
    t.after(() => tool.close());
    const state = await tool.page.evaluate('window.designer.state()');
    const tabs = state.controls.filter((c) => c.type === 'uitab');
    assert.equal(tabs.length, 2);
    const withChildren = tabs.filter((tab) => state.controls.some((c) => c.parent === tab.name));
    assert.equal(withChildren.length, 2);                   // both tabs hold controls
    const inDocument = (name) => tool.page.evaluate(`document.querySelector('[data-name="${name}"]') !== null`);
    const drawnTabs = [];
    for (const tab of withChildren) {
        const children = state.controls.filter((c) => c.parent === tab.name);
        const drawn = await inDocument(children[0].name);    // what the document holds, not only what the page says
        assert.ok(children.every((c) => c.onCanvas === drawn), `${tab.name}: the page and the document disagree`);
        if (drawn) drawnTabs.push(tab);
    }
    assert.equal(drawnTabs.length, 1);
    const hiddenTab = withChildren.find((tab) => tab !== drawnTabs[0]);
    assert.equal(await inDocument(state.controls.find((c) => c.parent === hiddenTab.name).name), false);
});

test('every control of BApp.m is drawn where the file puts it', async (t) => {   // W13
    const tool = await startTool({ fixture: 'BApp.m' });
    t.after(() => tool.close());
    const plan = JSON.parse(readFileSync(new URL('../fixtures/B.plan.json', import.meta.url), 'utf8'));
    const state = await tool.page.evaluate('window.designer.state()');
    const rootH = state.root[1];
    let compared = 0;
    for (const c of plan.controls.filter((c) => c.rect)) {
        const got = state.controls.find((x) => x.name === c.name)?.rect;
        if (!got) continue;                      // on the tab that is not shown
        if (c.type === 'uitab') continue;        // the plan gives a tab 2 px more than the tab's drawable area
        const want = [c.rect.x, rootH - c.rect.y - c.rect.h, c.rect.w, c.rect.h];    // the plan counts y from the top
        for (let i = 0; i < 4; i++) {
            assert.ok(Math.abs(got[i] - want[i]) <= 1.5, `${c.name}[${i}]: ${got} against ${want}`);   // 1 px of the tab inset, 0.5 px of the generator's rounding
        }
        compared += 1;
    }
    assert.ok(compared >= 90, `only ${compared} controls compared`);   // 94 of the plan's rects lie on the shown tab
});

test('a control created with Visible off is drawn hidden and is not visible', async (t) => {
    const text = ['classdef created_hidden_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Shown',
        '        Hidden',
        '        Turned',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.Shown = uilabel(app.UIFigure);',
        '            app.Shown.Position = [20 20 100 22];',
        '            app.Shown.Text = \'shown\';',
        "            app.Hidden = uilabel(app.UIFigure, 'Visible', 'off');",
        '            app.Hidden.Position = [20 60 100 22];',
        "            app.Hidden.Text = 'hidden';",
        "            app.Turned = uilabel(app.UIFigure, 'Visible', 'off');",
        '            app.Turned.Position = [20 100 100 22];',
        "            app.Turned.Visible = 'on';",
        '        end',
        '    end',
        'end', ''].join('\n');
    const tool = await startTool({ filePath: await writeTempFile('created_hidden_app.m', text) });
    t.after(() => tool.close());
    const state = await tool.page.evaluate('window.designer.state()');
    const visible = (name) => state.controls.find((c) => c.name === name).visible;
    assert.equal(visible('Hidden'), false);
    assert.equal(visible('Shown'), true);
    assert.equal(visible('Turned'), true);          // the later assignment wins
    const classes = (name) => tool.page.evaluate(
        `document.querySelector('[data-name="${name}"]').className`);
    assert.ok(String(await classes('Hidden')).split(' ').includes('hidden'));
    assert.ok(!String(await classes('Shown')).split(' ').includes('hidden'));
    assert.ok(!String(await classes('Turned')).split(' ').includes('hidden'));
});

// ===========================================================================
test('a control whose parent the file does not create is not drawn and is said', async (t) => {
    const text = ['classdef orphan_app < matlab.apps.AppBase', '    properties (Access = public)', '        UIFigure', '        Host', '        Label', '    end',
        '    methods (Access = public)', '        function createComponents(app)', "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 300 200];', '            app.Host = app.makeHost(app.UIFigure);', '            app.Label = uilabel(app.Host);',
        '            app.Label.Position = [10 10 80 22];', '        end', '    end', 'end', ''].join('\n');
    const tool = await startTool({ filePath: await writeTempFile('orphan_app.m', text) });
    t.after(() => tool.close());
    const state = await tool.page.evaluate('window.designer.state()');
    const label = state.controls.find((c) => c.name === 'Label');
    assert.equal(label.rect, null);
    assert.equal(label.onCanvas, false);
    assert.ok(state.diagnostics.some((d) => d.includes('Label') && d.includes('Host')), state.diagnostics.join(' / '));
    assert.equal(await tool.page.evaluate("document.querySelector('[data-name=\"Label\"]') === null"), true);
});

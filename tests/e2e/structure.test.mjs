// Task 5 of version 2: the structural ops on the page - Delete/Backspace on the selection, the
// tree's double-click inline rename, and the drag onto another pixel container. The harness
// drives the page in headless Edge; the server runs in this process and the fixture in a temp
// folder. No native dialog: the save goes through the page's own #dlgSave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { fixtureBytes } from '../helpers/env.mjs';
import { stateOf, rectOf, centreOf, screenPoint, dragRect, clickElement, clickPoint, waitForSaveDialog } from '../helpers/page.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';

const A_RECT = [350, 300, 80, 22];
const B_RECT = [350, 250, 80, 22];

async function saveThroughDialog(tool) {
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');
}

// The fixture's own bytes, for the byte-exact expectations.
async function fixtureText(name) {
    return new TextDecoder().decode(await fixtureBytes(name));
}

test('Delete removes the selected control through the save, byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const at = centreOf(root, A_RECT);
    await tool.page.click(at.x, at.y);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    await tool.page.key('Delete');
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '已删除 A，未保存');
    assert.equal(state.controls.some((control) => control.name === 'A'), false,
        'the page no longer draws the deleted control');

    await saveThroughDialog(tool);
    const onDisk = await readFile(tool.filePath, 'utf8');
    const original = await fixtureText('canvas_app.m');
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    const expected = original.split(eol)
        .filter((line) => line !== '        A' && !/^ {12}app\.A(\.|\s*=)/.test(line))
        .join(eol);
    assert.equal(onDisk, expected, 'the file is byte-exact outside the removed unit');
});

test('Backspace does the same', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const at = centreOf(root, B_RECT);
    await tool.page.click(at.x, at.y);
    await tool.page.key('Backspace');
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '已删除 B，未保存');
    assert.equal(state.controls.some((control) => control.name === 'B'), false);
});

test('double-click a tree item renames inline, and the save says what kept its name', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await tool.page.evaluate(
        "document.querySelector('[data-tree=\"C\"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"C\"] input') !== null"), true, 'the row became an input');

    await tool.page.evaluate(`(() => {
        const input = document.querySelector('[data-tree="C"] input');
        input.value = 'Crenamed';
        return true;
    })()`);
    await tool.page.key('Enter');
    await tool.page.waitFor("document.querySelector('[data-tree=\"Crenamed\"]') !== null");
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '已重命名 C 为 Crenamed，未保存');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const note = await tool.page.evaluate(`(() => {
        const element = document.querySelector('#dlgSave .dlg-note');
        return element === null ? '' : element.textContent;
    })()`);
    assert.ok(note.includes('保持原名'), note);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const onDisk = await readFile(tool.filePath, 'utf8');
    assert.ok(onDisk.includes('        Crenamed'), onDisk);
    assert.ok(onDisk.includes('app.Crenamed = uibutton(app.Panel);'), onDisk);
    assert.ok(!onDisk.includes('app.C.'), onDisk);
});

test('Esc restores the name; a refusal keeps the input open with the reason on the bar', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    const dblclick = (name) => tool.page.evaluate(
        `document.querySelector('[data-tree="${name}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    const inputOpen = () => tool.page.evaluate("document.querySelector('[data-tree=\"B\"] input') !== null");
    const setValue = (value) => tool.page.evaluate(`(() => {
        const input = document.querySelector('[data-tree="B"] input');
        input.value = ${JSON.stringify(value)};
        return true;
    })()`);

    await dblclick('B');
    assert.equal(await inputOpen(), true);
    await setValue('B2');
    await tool.page.key('Escape');
    assert.equal(await inputOpen(), false, 'Esc restores');
    assert.equal((await stateOf(tool)).dirty, false);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"B\"]').textContent.includes('B')"), true);

    // a refusal keeps the input open and puts the reason on the status line
    await dblclick('B');
    await setValue('while');
    await tool.page.key('Enter');
    assert.equal(await inputOpen(), true, 'the input stays open on a refusal');
    assert.equal((await stateOf(tool)).status, '名字 while 是 MATLAB 关键字');
    assert.equal((await stateOf(tool)).dirty, false);

    await tool.page.key('Escape');
    assert.equal(await inputOpen(), false);
});

test('a drag onto another panel reparents; a drop within the parent moves as today', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // A onto the Panel: the release point is over the Panel, outside C
    const from = centreOf(root, A_RECT);
    const to = screenPoint(root, 170, 120);
    await tool.page.drag(from.x, from.y, to.x, to.y);
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '已移入 Panel');

    await saveThroughDialog(tool);
    const onDisk = await readFile(tool.filePath, 'utf8');
    assert.ok(onDisk.includes('app.A = uibutton(app.Panel);'), onDisk);
    // the Position is the opened one re-expressed in the Panel's drawable frame (V5's rule:
    // the test computes both frames from the fixture)
    const model = parseComponents(readAppSource(
        new TextEncoder().encode(await fixtureText('canvas_app.m')), 'canvas_app.m'));
    const panel = controlRects(rectsOf(model)).find((row) => row.name === 'Panel');
    const expected = [350 - panel.drawX, 300 - panel.drawY, 80, 22];
    assert.ok(onDisk.includes(`app.A.Position = [${expected.join(' ')}];`), onDisk);

    // B released over the empty canvas moves within its parent as today, the snap off so the
    // drag's own numbers stand (snap.test.mjs owns the snap)
    await clickElement(tool, '#swSnap');
    const freshRoot = await tool.page.box('#appRoot');
    await dragRect(tool, freshRoot, B_RECT, 10, 0);
    const after = await stateOf(tool);
    assert.deepEqual(rectOf(after, 'B'), [360, 250, 80, 22]);
    await clickElement(tool, '#swSnap');

    await saveThroughDialog(tool);
    const disk = await readFile(tool.filePath, 'utf8');
    assert.ok(disk.includes('app.B = uibutton(app.UIFigure);'), disk);
    assert.ok(disk.includes('app.B.Position = [360 250 80 22];'), disk);
});

test('a panel dropped over its own child moves within its parent', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // The press lands on the Panel outside C, the release over C: the release sits inside
    // the dragged control's own subtree, so the drop is one of 7.8's anywhere-else drops -
    // the panel moves within the parent it already has, the drag's delta clamped to the
    // app root. (The v2 form of this test pinned the cycle refusal of makeReparentControl
    // - the drop resolved to reparent(Panel, Panel) and was refused, so the panel snapped
    // back - which the bug-fix round's defect 5 ruled the defect; the cycle refusal itself
    // stays pinned at the core level, opsReparent.test.mjs. Coordinator-adjudicated
    // adaptation, disclosed with the round's report.)
    const from = screenPoint(root, 170, 120);
    const to = screenPoint(root, 70, 42);
    await tool.page.drag(from.x, from.y, to.x, to.y);

    const state = await stateOf(tool);
    assert.equal(state.controls.find((control) => control.name === 'Panel').parent, 'UIFigure');
    assert.deepEqual(rectOf(state, 'Panel'), [0, 0, 300, 200]);
    assert.equal(state.dirty, true, 'the move queued a step');
    assert.equal(state.status, '', 'no refusal is said');
});

// ===========================================================================
// Task 6: the layer buttons. The two delivered-disabled buttons follow the primary
// selection - enabled when it is a movable, placed control of the file, disabled on
// nothing, a draft, a grid-placed child or a tab - and press through the session's
// reorderControl, whose boundary refusals say the page's words on the status line.

// The disabled property of the two buttons, as the page holds it.
function layerDisabled(tool) {
    return tool.page.evaluate(`(() => ({
        up: document.querySelector('#btnLayerUp').disabled,
        down: document.querySelector('#btnLayerDown').disabled,
    }))()`);
}

test('the layer buttons enable on a placed control and stay disabled on nothing selected', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    assert.deepEqual(await layerDisabled(tool), { up: true, down: true },
        'nothing selected: both buttons stand disabled');

    const at = centreOf(root, A_RECT);
    await tool.page.click(at.x, at.y);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);
    assert.deepEqual(await layerDisabled(tool), { up: false, down: false },
        'the primary is a placed control: both buttons enable');
});

test('a draft keeps the layer buttons disabled', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);
    assert.deepEqual((await stateOf(tool)).selection, ['Button']);
    assert.equal((await stateOf(tool)).dirty, true, 'the draft is pending, not saved');
    assert.deepEqual(await layerDisabled(tool), { up: true, down: true },
        'a draft has no order in the file yet');
});

test('a grid-placed child and a tab keep the layer buttons disabled', async (t) => {
    // TabGroup, not TagLabel: the tree's list is a fixed-height span and this fixture's last
    // rows stand under the inspector's body, where a click cannot reach them - TabGroup is the
    // grid-placed child whose row stands in the clickable span.
    const grid = await startTool({ fixture: 'mini_app.m' });
    t.after(() => grid.close());
    await clickElement(grid, '[data-tree="TabGroup"]');
    const gridState = await stateOf(grid);
    assert.deepEqual(gridState.selection, ['TabGroup']);
    assert.equal(gridState.controls.find((control) => control.name === 'TabGroup').placedByGrid,
        true, 'the pre-condition: the grid places TabGroup');
    assert.deepEqual(await layerDisabled(grid), { up: true, down: true },
        'a grid-placed child has no place of its own to order');

    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, [300, 200]);
    assert.deepEqual((await stateOf(tool)).selection, ['First']);
    assert.deepEqual(await layerDisabled(tool), { up: true, down: true },
        'a tab has no place of its own to order');
});

test('上移一层 moves the block group backward, saved through the dialog', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const at = centreOf(root, A_RECT);
    await tool.page.click(at.x, at.y);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);
    await clickElement(tool, '#btnLayerUp');

    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '已上移 A 一层，未保存');

    await saveThroughDialog(tool);
    const onDisk = await readFile(tool.filePath, 'utf8');
    // A steps backward past Small: it now stands between Big and Small
    const order = [
        'app.A = uibutton(app.UIFigure);',
        'app.Small = uilabel(app.UIFigure);',
        'app.B = uibutton(app.UIFigure);',
    ].map((line) => onDisk.indexOf(line));
    assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
        `A now stands before Small and before B: ${order.join(' < ')}`);
    assert.ok(onDisk.includes('app.A.Position = [350 300 80 22];'),
        "the moved block's own lines are untouched");
});

// A file whose panel and its child stand adjacent, so the panel's block group is one run of
// blocks and can step past its neighbour as one unit - canvas_app's Panel cannot, for its child
// C is created at the file's end. The planner refuses such a group, so the page-level carry
// needs this shape.
const GROUP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '        Big',
    '        C',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            % Create Panel',
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [20 20 200 260];',
    '            app.C = uibutton(app.Panel);',
    '            app.C.Position = [10 10 80 22];',
    '',
    '            % Create Big',
    '            app.Big = uilabel(app.UIFigure);',
    '            app.Big.Position = [240 20 200 100];',
    '        end',
    '    end',
    'end',
    '',
].join('\r\n');

test('下移一层 moves the block group forward, the container\'s child carried', async (t) => {
    const filePath = await writeTempFile('layer_app.m', GROUP_LINES);
    const tool = await startTool({ filePath });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, [170, 120]);                // the Panel, outside C
    assert.deepEqual((await stateOf(tool)).selection, ['Panel']);
    await clickElement(tool, '#btnLayerDown');

    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(state.status, '已下移 Panel 一层，未保存');
    assert.deepEqual(rectOf(state, 'Panel'), [20, 20, 200, 260],
        'the canvas re-derives: the Panel stands where it stood');

    await saveThroughDialog(tool);
    const onDisk = await readFile(tool.filePath, 'utf8');
    // the Panel's group carries C past Big: Big first, then parent, then child
    const order = [
        'app.Big = uilabel(app.UIFigure);',
        'app.Panel = uipanel(app.UIFigure);',
        'app.C = uibutton(app.Panel);',
    ].map((line) => onDisk.indexOf(line));
    assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
        `the whole group moved past Big, parent before child: ${order.join(' < ')}`);
    assert.ok(onDisk.includes('app.Panel.Position = [20 20 200 260];'), onDisk);
    assert.ok(onDisk.includes('app.C.Position = [10 10 80 22];'),
        "the carried child's own lines travel untouched");
    assert.ok(onDisk.includes('app.Big.Position = [240 20 200 100];'),
        "the neighbour's lines keep their place");
});

test('the boundary refusals say the page\'s words on the status line', async (t) => {
    // the first of the figure's children cannot move backward
    const first = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => first.close());
    const firstRoot = await first.page.box('#appRoot');
    await clickPoint(first, firstRoot, [170, 120]);
    assert.deepEqual((await stateOf(first)).selection, ['Panel']);
    await clickElement(first, '#btnLayerUp');
    const firstState = await stateOf(first);
    assert.equal(firstState.dirty, false, 'a refusal queues nothing');
    assert.equal(firstState.status, 'Panel 已经是第一个子控件，不能再上移');

    // the last cannot move forward
    const last = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => last.close());
    const lastRoot = await last.page.box('#appRoot');
    const at = centreOf(lastRoot, B_RECT);
    await last.page.click(at.x, at.y);
    assert.deepEqual((await stateOf(last)).selection, ['B']);
    await clickElement(last, '#btnLayerDown');
    const lastState = await stateOf(last);
    assert.equal(lastState.dirty, false, 'a refusal queues nothing');
    assert.equal(lastState.status, 'B 已经是最后一个子控件，不能再下移');
});

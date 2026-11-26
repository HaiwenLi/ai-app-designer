// The gestures of the page (Task 14): a click selects the smallest control under the point, the
// tree and the canvas select the same control, a drag moves the selection inside its parent and
// records one operation per control, and a control that is not drawn cannot be hit. The harness
// drives the page in headless Edge; the server runs in this process and the fixture in a temp
// folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool, writeTempFile } from '../helpers/tool.mjs';

// The screen point of a file point: the app root's box, y counted down here and up in the file.
function screenPoint(root, x, y) {
    return { x: root.x + x, y: root.y + root.h - y };
}

// The screen point of the centre of a file rectangle.
function centreOf(root, rect) {
    return screenPoint(root, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2);
}

function rectOf(state, name) {
    return state.controls.find((control) => control.name === name).rect;
}

async function stateOf(tool) {
    return tool.page.evaluate('window.designer.state()');
}

// ===========================================================================
// One pointer event, dispatched on the element SELECTOR names - the control itself or the body -
// because the driver's drag has no step between a press and its release. The place is taken from
// the control's box, as the page's own pointer events would carry it.
async function pointerEvent(tool, selector, type, x, y, pointerId = 7) {
    const buttons = type === 'pointerup' || type === 'pointercancel' ? 0 : 1;
    await tool.page.evaluate(`(() => {
        const target = document.querySelector(${JSON.stringify(selector)});
        target.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, {
            pointerId: ${pointerId}, clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true,
            button: 0, buttons: ${buttons},
        }));
        return true;
    })()`);
}

test('a click selects the smallest control under the point', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const small = centreOf(root, [150, 230, 60, 22]);           // the centre of Small
    await tool.page.click(small.x, small.y);
    assert.deepEqual((await stateOf(tool)).selection, ['Small']);

    const big = screenPoint(root, 120, 210);                    // inside Big, outside Small
    await tool.page.click(big.x, big.y);
    assert.deepEqual((await stateOf(tool)).selection, ['Big']);
});

test('the tree and the canvas select the same control', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    const row = await tool.page.box('[data-tree="C"]');
    await tool.page.click(row.x + row.w / 2, row.y + row.h / 2);
    assert.deepEqual((await stateOf(tool)).selection, ['C']);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"C\"]').classList.contains('sel')"), true);
});

test('a click on empty canvas clears the selection', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const onA = centreOf(root, [350, 300, 80, 22]);
    await tool.page.click(onA.x, onA.y);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    const empty = screenPoint(root, 550, 100);                  // under no control
    await tool.page.click(empty.x, empty.y);
    assert.deepEqual((await stateOf(tool)).selection, []);
});

test('a drag moves the control, and the file is marked changed', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const start = centreOf(root, [350, 300, 80, 22]);           // the centre of A
    await tool.page.drag(start.x, start.y, start.x + 10, start.y - 5);   // 10 px right, 5 px up on the screen

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 305, 80, 22]);
    assert.equal(state.dirty, true);
    const bar = await tool.page.evaluate(`(() => ({
        selected: document.getElementById('statusSel').textContent,
        x: document.getElementById('statusX').value,
        y: document.getElementById('statusY').value,
        w: document.getElementById('statusW').value,
        h: document.getElementById('statusH').value,
    }))()`);
    assert.ok(bar.selected.includes('A'), bar.selected);
    assert.deepEqual([bar.x, bar.y, bar.w, bar.h], ['360', '305', '80', '22']);
});

test('a drag that ends where it started changes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const start = centreOf(root, [350, 300, 80, 22]);           // press and release on A
    await tool.page.drag(start.x, start.y, start.x, start.y);

    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
});

test('a second drag of the same control starts where the first ended', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const first = centreOf(root, [350, 300, 80, 22]);
    await tool.page.drag(first.x, first.y, first.x + 10, first.y);

    const between = centreOf(root, rectOf(await stateOf(tool), 'A'));
    await tool.page.drag(between.x, between.y, between.x + 10, between.y);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [370, 300, 80, 22]);
    assert.equal(state.dirty, true);
});

test('a release away from the last move lands the control where it was released', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const a = await tool.page.box('[data-name="A"]');
    const x = a.x + a.w / 2, y = a.y + a.h / 2;

    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', x, y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', x + 10, y);
    // the release is heard on the document, so a release anywhere ends the gesture
    await pointerEvent(tool, 'body', 'pointerup', x + 20, y);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [370, 300, 80, 22]);
    assert.equal(state.dirty, true);
});

test('a cancelled gesture records nothing and puts the control back', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const a = await tool.page.box('[data-name="A"]');
    const x = a.x + a.w / 2, y = a.y + a.h / 2;

    await pointerEvent(tool, '[data-name="A"]', 'pointerdown', x, y);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', x + 10, y - 10);
    await pointerEvent(tool, 'body', 'pointercancel', x + 10, y - 10);

    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    const style = await tool.page.evaluate(`(() => {
        const element = document.querySelector('[data-name="A"]');
        return { transform: element.style.transform, zIndex: element.style.zIndex };
    })()`);
    assert.deepEqual(style, { transform: '', zIndex: '' });
});

test('a drag back leaves no edit when the file wrote the position with two spaces', async (t) => {
    const text = ['classdef spaced_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        A',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 600 400];',
        '            app.A = uibutton(app.UIFigure);',
        '            app.A.Position = [350  300  80  22];',
        "            app.A.Text = 'A';",
        '        end',
        '    end',
        'end', ''].join('\n');
    const source = await writeTempFile('spaced_app.m', text);
    const tool = await startTool({ filePath: source });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    const start = centreOf(root, [350, 300, 80, 22]);

    await tool.page.drag(start.x, start.y, start.x + 10, start.y);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [360, 300, 80, 22]);

    const back = centreOf(root, [360, 300, 80, 22]);
    await tool.page.drag(back.x, back.y, back.x - 10, back.y);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [350, 300, 80, 22]);
    assert.equal(state.dirty, false);                    // the value is the file's, whatever its spacing

    // nothing to save: the line as edited is the line as the file has it
    const save = await tool.page.box('#btnSave');
    await tool.page.click(save.x + save.w / 2, save.y + save.h / 2);
    await tool.page.waitFor('window.designer.state().status === "没有要保存的修改"');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgSave') === null"), true);
    const onDisk = await readFile(tool.filePath, 'utf8');
    assert.ok(onDisk.includes('app.A.Position = [350  300  80  22];'), onDisk);
});

test('a control stops at the edge of its parent', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    const start = centreOf(root, [31, 31, 80, 22]);             // the centre of C, inside Panel
    await tool.page.drag(start.x, start.y, start.x - 50, start.y);

    assert.deepEqual(rectOf(await stateOf(tool), 'C'), [21, 31, 80, 22]);
});

test('a control on a tab that is not shown is not hit', async (t) => {
    const tool = await startTool({ fixture: 'BApp.m' });
    t.after(() => tool.close());

    const state = await stateOf(tool);
    const hidden = state.controls.find((control) => control.onCanvas === false
        && control.rect !== null && control.type !== 'uitab' && control.type !== 'uifigure');
    assert.ok(hidden, 'BApp.m has a control on the tab that is not shown');

    const root = await tool.page.box('#appRoot');
    const at = centreOf(root, hidden.rect);
    await tool.page.click(at.x, at.y);

    const after = await stateOf(tool);
    assert.ok(!after.selection.includes(hidden.name), `the click selected ${hidden.name}`);
    assert.equal(await tool.page.evaluate(
        `document.querySelector('[data-name="${hidden.name}"]') === null`), true);
});

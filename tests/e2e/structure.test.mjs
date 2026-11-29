// Task 5 of version 2: the structural ops on the page - Delete/Backspace on the selection, the
// tree's double-click inline rename, and the drag onto another pixel container. The harness
// drives the page in headless Edge; the server runs in this process and the fixture in a temp
// folder. No native dialog: the save goes through the page's own #dlgSave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { fixtureBytes } from '../helpers/env.mjs';
import { stateOf, rectOf, centreOf, screenPoint, dragRect, clickElement, waitForSaveDialog } from '../helpers/page.mjs';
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

test('a panel dropped over its own child refuses, in Chinese on the bar', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // the press lands on the Panel outside C, the release over C: the drop's parent resolves
    // to the Panel itself, the cycle refusal of makeReparentControl
    const from = screenPoint(root, 170, 120);
    const to = screenPoint(root, 70, 42);
    await tool.page.drag(from.x, from.y, to.x, to.y);

    const state = await stateOf(tool);
    assert.equal(state.dirty, false, 'a refusal queues nothing');
    assert.equal(state.status, '不能把 Panel 移入它自己或它的子控件 Panel 中');
});

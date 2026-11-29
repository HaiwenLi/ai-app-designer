// Placing on the page (Task 37b): the palette arms, the gesture places, the draft folds into
// its one pending operation, and the rest of the page treats the draft like any control. The
// page is driven in headless Edge; the server runs in this process and the fixture in a temp
// folder. Every placement reads back through the page's own state and, where the brief names
// it, through the file on disk and the journal in local storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import {
    stateOf, rectOf, clickElement, clickPoint, screenPoint, pointerEvent, dragRect,
    linesOf, terminatorsOf, waitForSaveDialog, saveDialogChanges, waitForReloadDialog,
} from '../helpers/page.mjs';
import { sha256Hex } from '../helpers/env.mjs';
import { journalKey } from '../../src/web/journal.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { rectsOf, positionOf, literalOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';
import { makeAddControl, findAddControlAnchors, addControlLines } from '../../src/core/place.mjs';
import { KINDS } from '../../src/core/kinds.mjs';

// The words the status line shows while the tool is armed and after a place.
const ARMED = (word) => `在画布上单击放置${word}，Esc 取消`;
const ADDED = (word, name) => `已添加${word} ${name}，未保存`;
const OUTSIDE_ROOT = '请在应用内放置';

// The model of the fixture copy as the server opened it, for computing the operation the page
// plans from the same core functions the page calls.
async function modelOf(tool, name) {
    const bytes = await readFile(tool.filePath);
    return parseComponents(readAppSource(bytes, name));
}

// The records the page holds in the journal of local storage, under the key of the open file's
// path and the fingerprint of the file as opened.
async function journalRecords(tool) {
    const bytes = await readFile(tool.filePath);
    const key = journalKey(tool.filePath, sha256Hex(bytes).toLowerCase());
    const raw = await tool.page.evaluate(`localStorage.getItem(${JSON.stringify(key)})`);
    return raw === null ? [] : JSON.parse(raw);
}

// A file point inside the drawn area of NAME that lies under no drawn control (a scan over the
// page's own placement), for a drop that must hit NAME or one of the children it holds. The
// containers that hold NAME whole - its ancestors, a root grid - are not in the way.
function freePointIn(state, name) {
    const rect = state.controls.find((control) => control.name === name).rect;
    const holds = (outer, inner) => outer[0] <= inner[0] && outer[1] <= inner[1]
        && outer[0] + outer[2] >= inner[0] + inner[2]
        && outer[1] + outer[3] >= inner[1] + inner[3];
    const taken = state.controls.filter((control) => control.name !== name
        && control.rect !== null && control.onCanvas === true
        && !holds(control.rect, rect));
    for (let dy = 40; dy < rect[3] - 10; dy += 6) {
        for (let dx = 40; dx < rect[2] - 40; dx += 6) {
            const x = rect[0] + dx;
            const y = rect[1] + dy;
            const covered = taken.some((control) => x > control.rect[0] - 30
                && x < control.rect[0] + control.rect[2] + 30
                && y > control.rect[1] - 30
                && y < control.rect[1] + control.rect[3] + 30);
            if (!covered) return [x, y];
        }
    }
    return null;
}

// The expected lines of a save that inserts exactly the operation's declaration(s) and block:
// the same two insertions applyOps makes, computed here over the original lines.
function expectedLinesOf(originalText, op) {
    const anchors = findAddControlAnchors(linesOf(originalText), []);
    const written = addControlLines(op, anchors.style);
    const expected = linesOf(originalText).slice();
    expected.splice(anchors.properties, 0, ...written.declarations);
    expected.splice(anchors.components + written.declarations.length, 0, ...written.block);
    return expected;
}

// The line endings of a save that only inserts: every line stays terminated (the final newline
// kept), and the file gains exactly WRITTEN's lines' worth of its dominant terminator - the
// original lines keep their own endings, the inserted ones carry the dominant one.
function assertInsertedTerminators(afterText, beforeText, written) {
    const beforeTerms = terminatorsOf(beforeText);
    const afterTerms = terminatorsOf(afterText);
    const inserted = written.declarations.length + written.block.length;
    assert.equal(afterTerms.length, linesOf(afterText).length, 'the final newline is kept');
    assert.equal(afterTerms.length, beforeTerms.length + inserted);
    const dominant = beforeTerms.filter((term) => term === '\r\n').length * 2 >= beforeTerms.length
        ? '\r\n' : '\n';
    assert.equal(afterTerms.filter((term) => term === dominant).length,
        beforeTerms.filter((term) => term === dominant).length + inserted,
        'the original line endings are kept, the inserted lines carry the dominant one');
}

test('a click on 按钮 and a press on the canvas places a button', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    assert.equal((await stateOf(tool)).status, ARMED('按钮'));
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') !== null"), true);

    await clickPoint(tool, root, [500, 50]);          // under no control

    const state = await stateOf(tool);
    assert.deepEqual(state.selection, ['Button']);
    assert.deepEqual(rectOf(state, 'Button'), [450, 39, 100, 22]);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"Button\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#inspector [data-insp-prop=\"Text\"]') !== null"), true);
    assert.equal(state.status, ADDED('按钮', 'Button'));
    assert.equal(state.dirty, true);
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') === null"), true);
});

test('a drag from the palette onto a panel places the button in that panel', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    const leaf = await tool.page.box('[data-kind="uibutton"]');

    await pointerEvent(tool, '[data-kind="uibutton"]', 'pointerdown',
        leaf.x + leaf.w / 2, leaf.y + leaf.h / 2);
    const over = screenPoint(root, 60, 210);           // the title band of Panel, by Big
    await pointerEvent(tool, '#canvas', 'pointermove', over.x, over.y);

    // the outline follows the pointer over the canvas viewport, at the kind's default size
    const outline = await tool.page.box('.place-outline');
    assert.ok(Math.abs(outline.x + outline.w / 2 - over.x) < 1.5,
        `the outline centres on the pointer: ${JSON.stringify(outline)}`);
    assert.ok(Math.abs(outline.y + outline.h / 2 - over.y) < 1.5,
        `the outline centres on the pointer: ${JSON.stringify(outline)}`);
    assert.ok(Math.abs(outline.w - 100) < 1.5 && Math.abs(outline.h - 22) < 1.5,
        `the outline holds the kind's default size: ${JSON.stringify(outline)}`);

    await pointerEvent(tool, '#canvas', 'pointerup', over.x, over.y);

    const state = await stateOf(tool);
    assert.deepEqual(state.selection, ['Button']);
    const placed = state.controls.find((control) => control.name === 'Button');
    assert.equal(placed.parent, 'Panel');
    const panel = state.controls.find((control) => control.name === 'Panel').rect;
    const rect = rectOf(state, 'Button');
    assert.ok(rect[0] >= panel[0] && rect[1] >= panel[1]
        && rect[0] + rect[2] <= panel[0] + panel[2] && rect[1] + rect[3] <= panel[1] + panel[3],
        `the button lies inside the panel: ${JSON.stringify(rect)} in ${JSON.stringify(panel)}`);
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') === null"), true);
    assert.equal(await tool.page.evaluate("document.querySelector('.place-outline') === null"), true);
});

test('Esc disarms and a press then places nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    assert.equal((await stateOf(tool)).status, ARMED('按钮'));

    await tool.page.key('Escape');
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') === null"), true);
    assert.equal((await stateOf(tool)).status, '');

    await clickPoint(tool, root, [500, 50]);
    const state = await stateOf(tool);
    assert.equal(state.controls.some((control) => control.name === 'Button'), false);
    assert.deepEqual(state.selection, []);
    assert.equal(state.status, '');
});

test('a release over the chrome places nothing, and one outside the app root says so', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    const leaf = await tool.page.box('[data-kind="uibutton"]');

    // a press-drag released over the toolbar: nothing placed, the tool stays armed
    await pointerEvent(tool, '[data-kind="uibutton"]', 'pointerdown',
        leaf.x + leaf.w / 2, leaf.y + leaf.h / 2);
    const chrome = await tool.page.box('#btnSave');
    const chromeAt = { x: chrome.x + chrome.w / 2, y: chrome.y + chrome.h / 2 };
    await pointerEvent(tool, '.toolbar', 'pointermove', chromeAt.x, chromeAt.y);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('.place-outline') === null"), true);
    await pointerEvent(tool, '.toolbar', 'pointerup', chromeAt.x, chromeAt.y);
    let state = await stateOf(tool);
    assert.equal(state.controls.some((control) => control.name === 'Button'), false);
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') !== null"), true);

    // a press on another placeable leaf switches the kind
    await clickElement(tool, '[data-kind="uilabel"]');
    assert.equal((await stateOf(tool)).status, ARMED('标签'));

    // a release over the viewport but outside the app root places nothing and says so
    const leaf2 = await tool.page.box('[data-kind="uilabel"]');
    await pointerEvent(tool, '[data-kind="uilabel"]', 'pointerdown',
        leaf2.x + leaf2.w / 2, leaf2.y + leaf2.h / 2);
    const margin = { x: root.x + root.w + 40, y: root.y + root.h / 2 };
    await pointerEvent(tool, '#canvas', 'pointermove', margin.x, margin.y);
    assert.equal(await tool.page.evaluate("document.querySelector('.place-outline') !== null"), true);
    await pointerEvent(tool, '#canvas', 'pointerup', margin.x, margin.y);
    state = await stateOf(tool);
    assert.equal(state.controls.some((control) => control.name === 'Button'), false);
    assert.equal(state.controls.some((control) => control.name === 'Label'), false);
    assert.equal(state.status, OUTSIDE_ROOT);
    assert.equal(await tool.page.evaluate("document.querySelector('.pi.leaf.on') !== null"), true);
});

test('a drop at the edge of a panel lands inside it', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [25, 25]);            // the panel's lower-left corner

    // the operation the page planned, computed again here from the same core
    const model = await modelOf(tool, 'canvas_app.m');
    const [op] = makeAddControl(model, { type: 'uibutton', variant: 'push', parent: 'Panel', point: [25, 25] });
    const panelRow = controlRects(rectsOf(model)).find((row) => row.name === 'Panel');
    assert.deepEqual(rectOf((await stateOf(tool)), 'Button'), [
        panelRow.drawX + op.position[0],
        panelRow.drawY + op.position[1],
        op.position[2],
        op.position[3],
    ]);
    const panel = (await stateOf(tool)).controls.find((control) => control.name === 'Panel').rect;
    const rect = rectOf((await stateOf(tool)), 'Button');
    assert.ok(rect[0] >= panel[0] && rect[1] >= panel[1]
        && rect[0] + rect[2] <= panel[0] + panel[2] && rect[1] + rect[3] <= panel[1] + panel[3],
        `the clamped button lies inside the panel: ${JSON.stringify(rect)}`);
});

test('the parent is the panel under the pointer, the showing tab, and the root grid answers the figure', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // a drop on a control inside a panel: the panel
    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [70, 41]);            // the centre of C, which Panel holds
    const state = await stateOf(tool);
    assert.equal(state.controls.find((control) => control.name === 'Button').parent, 'Panel');
    await tool.close();

    // on the showing tab: a drop on the tab's own area
    const mini = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => mini.close());
    const miniRoot = await mini.page.box('#appRoot');
    const miniState = await stateOf(mini);
    const at = freePointIn(miniState, 'First');
    assert.ok(at !== null, 'the test found a free point on the showing tab');
    await clickElement(mini, '[data-kind="uibutton"]');
    await clickPoint(mini, miniRoot, at, { zoom: miniState.zoom });
    const afterTab = await stateOf(mini);
    assert.equal(afterTab.controls.find((control) => control.name === 'Button').parent, 'First');
    await mini.close();

    // on mini_app the root grid's background places a child of the figure: the press lands on
    // the tab group's own strip, which no panel and no tab claims, and the figure takes the child
    const grid = await startTool({ fixture: 'mini_app.m' });
    t.after(() => grid.close());
    const gridRoot = await grid.page.box('#appRoot');
    const gridState = await stateOf(grid);
    const group = gridState.controls.find((control) => control.name === 'TabGroup').rect;
    const overGrid = [group[0] + 40, group[1] + group[3] - 8];    // the strip zone of the group
    await clickElement(grid, '[data-kind="uibutton"]');
    await clickPoint(grid, gridRoot, overGrid, { zoom: gridState.zoom });
    const afterGrid = await stateOf(grid);
    assert.equal(afterGrid.controls.find((control) => control.name === 'Button').parent, 'UIFigure');
    await grid.close();
});

test('two buttons are named Button and Button_2', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);
    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 100]);

    const state = await stateOf(tool);
    assert.deepEqual(state.selection, ['Button_2']);
    assert.deepEqual(rectOf(state, 'Button'), [450, 39, 100, 22]);
    assert.deepEqual(rectOf(state, 'Button_2'), [450, 89, 100, 22]);
    assert.equal((await journalRecords(tool)).length, 2);
});

test("a draft's move and its text edit leave one addControl and no setPosition or setProperty", async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);
    await clickElement(tool, '#swSnap');               // the drag off the snap, for the numbers
    await dragRect(tool, root, [450, 39, 100, 22], 10, 10);

    // the inspector's text edit
    await tool.page.evaluate(`(() => {
        const input = document.querySelector('#inspector [data-insp-editor="Text"]');
        input.focus();
        input.value = 'Placed';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);

    const records = await journalRecords(tool);
    assert.equal(records.length, 1, JSON.stringify(records));
    assert.equal(records[0].kind, 'addControl');
    assert.deepEqual(records[0].position, [460, 49, 100, 22]);
    assert.deepEqual(records[0].components[0].props, [{ name: 'Text', value: "'Placed'" }]);
});

test('the alignment commands and the arrow keys treat a draft like any other selected control', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);           // [450 39 100 22], selected

    // an arrow-key nudge folds
    await tool.page.key('ArrowLeft');
    assert.deepEqual(rectOf((await stateOf(tool)), 'Button'), [449, 39, 100, 22]);
    assert.equal((await journalRecords(tool)).length, 1);

    // an alignment command folds: the draft takes A's top edge, A keeps its own
    await clickPoint(tool, root, [390, 311], { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Button', 'A']);
    await clickElement(tool, '#btnAlignTop');
    assert.deepEqual(rectOf((await stateOf(tool)), 'Button'), [449, 300, 100, 22]);

    const records = await journalRecords(tool);
    assert.equal(records.length, 1, JSON.stringify(records));
    assert.equal(records[0].kind, 'addControl');
    assert.deepEqual(records[0].position, [449, 300, 100, 22]);
});

test('Add callback on a draft is refused at the press', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);           // the draft, selected

    const message = await tool.page.evaluate(`(() => {
        const btn = [...document.querySelectorAll('#inspector button')]
            .find((el) => el.textContent === '添加回调');
        if (!btn) return null;
        btn.click();
        const note = document.querySelector('#inspector .inote.err');
        return note === null ? '' : note.textContent;
    })()`);
    assert.equal(message, '先保存，再添加回调');

    const records = await journalRecords(tool);
    assert.equal(records.length, 1, JSON.stringify(records));
    assert.equal(records[0].kind, 'addControl');
});

test('Revert removes the draft', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    const root = await tool.page.box('#appRoot');
    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);
    assert.equal((await stateOf(tool)).dirty, true);

    const text = await readFile(tool.filePath, 'utf8');
    await writeFile(tool.filePath, text.replace("            app.B.Text = 'B';",
        "            app.B.Text = 'beta';"), 'utf8');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadDiscard');     // 放弃 is revert, then the open
    await tool.page.waitFor('window.designer.state().dirty === false');

    const state = await stateOf(tool);
    assert.equal(state.controls.some((control) => control.name === 'Button'), false);
    const onDisk = await readFile(tool.filePath, 'utf8');
    assert.ok(onDisk.includes("app.B.Text = 'beta';"), 'the reload took the disk text');
    assert.ok(!onDisk.includes('app.Button'), 'nothing of the draft reached the file');
});

test('Reload with 重新应用 keeps the draft', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    const root = await tool.page.box('#appRoot');
    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);
    const kept = rectOf((await stateOf(tool)), 'Button');

    const text = await readFile(tool.filePath, 'utf8');
    await writeFile(tool.filePath, text.replace("            app.B.Text = 'B';",
        "            app.B.Text = 'beta';"), 'utf8');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadReapply');
    await tool.page.waitFor("document.querySelector('#dlgReload') === null");

    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.deepEqual(rectOf(state, 'Button'), kept);
    assert.ok(!state.diagnostics.some((line) => line.includes('已跳过')), state.diagnostics.join(' / '));
});

test('a name the model introduced skips the draft with its reason', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    const root = await tool.page.box('#appRoot');
    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, [500, 50]);

    const text = await readFile(tool.filePath, 'utf8');
    await writeFile(tool.filePath, text.replace("            app.C.Text = 'C';",
        "            app.C.Text = 'C';\n"
        + '            app.Button = uibutton(app.UIFigure);\n'
        + '            app.Button.Position = [10 10 60 20];'), 'utf8');
    await waitForReloadDialog(tool);
    await clickElement(tool, '#dlgReloadReapply');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'Button'), [10, 10, 60, 20]);   // the file's own Button
    const line = state.diagnostics.find((text2) => text2.includes('Button') && text2.includes('已跳过'));
    assert.ok(line !== undefined, state.diagnostics.join(' / '));
});

test('the save inserts exactly the declaration and the block', async (t) => {
    const tool = await startTool({ fixture: 'BApp.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    // the drop: inside LogPanel's title band, at an integer file point
    const panel = state.controls.find((control) => control.name === 'LogPanel').rect;
    const point = [panel[0] + 200, panel[1] + panel[3] - 10];
    await clickElement(tool, '[data-kind="uibutton"]');
    await clickPoint(tool, root, point, { zoom: state.zoom });

    // the operation the page planned, computed again here from the same core
    const model = parseComponents(readAppSource(before, 'BApp.m'));
    const [op] = makeAddControl(model,
        { type: 'uibutton', variant: 'push', parent: 'LogPanel', point });
    assert.equal(op.components[0].name, 'Button');

    // the draft dragged 30 px right, its text set, then saved through the confirmation
    await clickElement(tool, '#swSnap');
    const rect = rectOf((await stateOf(tool)), 'Button');
    await dragRect(tool, root, rect, 30, 0, state.zoom);
    await tool.page.evaluate(`(() => {
        const input = document.querySelector('#inspector [data-insp-editor="Text"]');
        input.focus();
        input.value = 'Placed';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    assert.ok(changes.length > 0, 'the dialog lists the lines');
    assert.ok(changes.every((entry) => entry.kind === 'added' && entry.old === ''),
        JSON.stringify(changes));
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const after = await readFile(tool.filePath);
    const afterText = after.toString('utf8');
    const saved = {
        ...op,
        position: [op.position[0] + 30, op.position[1], op.position[2], op.position[3]],
        components: [{
            ...op.components[0],
            props: [{ name: 'Text', value: "'Placed'" }],
        }],
    };
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, saved));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(saved, findAddControlAnchors(linesOf(beforeText), []).style));

    // the file read again holds the button at the drafted position and text
    const again = parseComponents(readAppSource(after, 'BApp.m'));
    const placed = again.controls.find((control) => control.name === 'Button');
    assert.equal(placed.type, 'uibutton');
    assert.deepEqual(positionOf(placed), saved.position);
    assert.equal(literalOf(placed, 'Text'), 'Placed');
    assert.ok(afterText.includes('app.Button = uibutton(app.LogPanel);'),
        'the creation names the panel');
});

test('a tab group drop creates the group and its tab', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    const at = freePointIn(state, 'Tab1');
    assert.ok(at !== null, 'the test found a free point on the showing tab');
    await clickElement(tool, '[data-kind="uitabgroup"]');
    assert.equal((await stateOf(tool)).status, ARMED('选项卡组'));
    await clickPoint(tool, root, at, { zoom: state.zoom });

    // the selection is the group, both controls exist, the file is untouched
    let placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['TabGroup_2']);
    assert.equal(placed.controls.find((control) => control.name === 'TabGroup_2').type, 'uitabgroup');
    const tab = placed.controls.find((control) => control.name === 'Tab_2');
    assert.equal(tab.type, 'uitab');
    assert.equal(tab.parent, 'TabGroup_2');
    assert.deepEqual(await readFile(tool.filePath), before);

    // saved: both declared, the tab inside the group's block. The drop's parent is the
    // figure: the point lies on the tab group's own drawing in the gesture table (a root grid
    // holds the group, so Tab1's own row is a placeholder there), and the group is never a
    // parent, so the figure takes the drop - makeAddControl plans it on '$root'.
    const model = parseComponents(readAppSource(before, 'mini_app.m'));
    const [op] = makeAddControl(model, { type: 'uitabgroup', variant: '', parent: '$root', point: at });
    assert.ok(op !== null, 'the operation the page planned is plannable here too');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'mini_app.m'));
    const group = again.controls.find((control) => control.name === 'TabGroup_2');
    const tabAgain = again.controls.find((control) => control.name === 'Tab_2');
    assert.equal(group.type, 'uitabgroup');
    assert.equal(tabAgain.type, 'uitab');
    assert.equal(tabAgain.parent, 'TabGroup_2');
    assert.equal(literalOf(tabAgain, 'Title'), 'Tab');
});

// The three kinds of the owner's amendment (Task 41): one click-place round trip each, on
// canvas_app's free canvas - arm, click, the draft selected, an edit through the inspector
// folded into the one operation, saved, and the file read back byte-exact.
test('a click on 单选钮 places a radio button and its text edit saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uiradiobutton"]');
    assert.equal((await stateOf(tool)).status, ARMED('单选钮'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    // the draft, selected, at the checkbox sibling's default size, the inspector serving it
    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uiradiobutton', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'RadioButton');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['RadioButton']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'RadioButton'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), [84, 22], 'the checkbox sibling is the default size');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#inspector [data-insp-prop=\"Text\"]') !== null"), true);
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    // the text edit folds into the one pending operation
    await tool.page.evaluate(`(() => {
        const input = document.querySelector('#inspector [data-insp-editor="Text"]');
        input.focus();
        input.value = 'Mode';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    const records = await journalRecords(tool);
    assert.equal(records.length, 1, JSON.stringify(records));
    assert.equal(records[0].kind, 'addControl');
    assert.deepEqual(records[0].components[0].props, [{ name: 'Text', value: "'Mode'" }]);

    // saved: the declaration and the block byte-exact, the file otherwise untouched
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const saved = {
        ...op,
        components: [{ ...op.components[0], props: [{ name: 'Text', value: "'Mode'" }] }],
    };
    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, saved));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(saved, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.RadioButton = uiradiobutton(app.UIFigure);'),
        'the creation names the figure');
    assert.ok(afterText.includes("app.RadioButton.Text = 'Mode';"), 'the folded text line');

    // the file read again holds the radio button
    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'RadioButton');
    assert.equal(control.type, 'uiradiobutton');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.equal(literalOf(control, 'Text'), 'Mode');
});

test('a click on 按钮组 places a button group and its title edit saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uibuttongroup"]');
    assert.equal((await stateOf(tool)).status, ARMED('按钮组'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    // the draft, selected, at the panel sibling's default size
    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uibuttongroup', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'ButtonGroup');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['ButtonGroup']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'ButtonGroup'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), [320, 240], 'the panel sibling is the default size');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#inspector [data-insp-prop=\"Title\"]') !== null"), true);
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    // the title edit folds into the one pending operation
    await tool.page.evaluate(`(() => {
        const input = document.querySelector('#inspector [data-insp-editor="Title"]');
        input.focus();
        input.value = 'Group';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    const records = await journalRecords(tool);
    assert.equal(records.length, 1, JSON.stringify(records));
    assert.equal(records[0].kind, 'addControl');
    assert.deepEqual(records[0].components[0].props, [{ name: 'Title', value: "'Group'" }]);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const saved = {
        ...op,
        components: [{ ...op.components[0], props: [{ name: 'Title', value: "'Group'" }] }],
    };
    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, saved));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(saved, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.ButtonGroup = uibuttongroup(app.UIFigure);'),
        'the creation names the figure');
    assert.ok(afterText.includes("app.ButtonGroup.Title = 'Group';"), 'the folded title line');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'ButtonGroup');
    assert.equal(control.type, 'uibuttongroup');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.equal(literalOf(control, 'Title'), 'Group');
});

test('a click on 滑块 places a slider and its typed position saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uislider"]');
    assert.equal((await stateOf(tool)).status, ARMED('滑块'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    // the draft, selected, at the value controls' default size; the inspector shows
    // 位置和大小, 值 and 回调, and the typed position fields work like any movable control
    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uislider', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Slider');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Slider']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Slider'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), [100, 22], 'the spinner sibling is the default size');
    assert.deepEqual(await tool.page.evaluate(
        "[...document.querySelectorAll('#inspector .psec')].map((el) => el.textContent)"),
        ['位置和大小', '值', '交互', '回调']);
    assert.equal(await tool.page.evaluate(
        "[...document.querySelectorAll('#inspector [data-insp-field]')]"
        + ".every((el) => !el.readOnly)"), true);
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    // the typed X in the inspector folds into the one pending operation
    const moved = rootRow.drawX + op.position[0] + 20;
    await tool.page.evaluate(`(() => {
        const input = document.querySelector('#inspector [data-insp-field="X"]');
        input.focus();
        input.value = '${moved}';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    const records = await journalRecords(tool);
    assert.equal(records.length, 1, JSON.stringify(records));
    assert.equal(records[0].kind, 'addControl');
    assert.deepEqual(records[0].position,
        [op.position[0] + 20, op.position[1], op.position[2], op.position[3]]);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const saved = {
        ...op,
        position: [op.position[0] + 20, op.position[1], op.position[2], op.position[3]],
    };
    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, saved));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(saved, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Slider = uislider(app.UIFigure);'),
        'the creation names the figure, and carries no property line: the slider has none');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Slider');
    assert.equal(control.type, 'uislider');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), saved.position);
});

// The eleven kinds of the owner's second amendment (Task 42, 2026-11-29): one click-place
// round trip each, on canvas_app's free canvas - arm, click, the draft selected, saved, and
// the file read back byte-exact. The default size a case names comes from KINDS - no size
// literal stands in a test.
test('a click on 列表框 places a list box and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uilistbox"]');
    assert.equal((await stateOf(tool)).status, ARMED('列表框'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    // the draft, selected, at the kind's default size from the table
    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uilistbox', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'ListBox');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['ListBox']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'ListBox'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uilistbox.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    // saved: the declaration and the block byte-exact, the file otherwise untouched
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.ListBox = uilistbox(app.UIFigure);'),
        'the creation names the figure');

    // the file read again holds the list box
    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'ListBox');
    assert.equal(control.type, 'uilistbox');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 图像 places an image and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uiimage"]');
    assert.equal((await stateOf(tool)).status, ARMED('图像'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uiimage', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Image');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Image']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Image'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uiimage.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Image = uiimage(app.UIFigure);'),
        'the creation names the figure');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Image');
    assert.equal(control.type, 'uiimage');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 超链接 places a hyperlink whose default text saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uihyperlink"]');
    assert.equal((await stateOf(tool)).status, ARMED('超链接'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uihyperlink', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Hyperlink');
    assert.deepEqual(op.components[0].props, [{ name: 'Text', value: "'Hyperlink'" }],
        'the row\'s default display text rides in the operation');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Hyperlink']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Hyperlink'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uihyperlink.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Hyperlink = uihyperlink(app.UIFigure);'),
        'the creation names the figure');
    assert.ok(afterText.includes("app.Hyperlink.Text = 'Hyperlink';"),
        "the default text line the row pins");

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Hyperlink');
    assert.equal(control.type, 'uihyperlink');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.equal(literalOf(control, 'Text'), 'Hyperlink', 'the default display text');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 微调器 places a spinner and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uispinner"]');
    assert.equal((await stateOf(tool)).status, ARMED('微调器'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uispinner', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Spinner');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Spinner']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Spinner'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uispinner.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Spinner = uispinner(app.UIFigure);'),
        'the creation names the figure');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Spinner');
    assert.equal(control.type, 'uispinner');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 开关 places a switch and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uiswitch"]');
    assert.equal((await stateOf(tool)).status, ARMED('开关'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uiswitch', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Switch');
    assert.deepEqual(op.components[0].props, [],
        'the style words stay unpinned: the creation carries no property line');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Switch']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Switch'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uiswitch.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Switch = uiswitch(app.UIFigure);'),
        'the creation names the figure');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Switch');
    assert.equal(control.type, 'uiswitch');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 日期选择器 places a date picker and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uidatepicker"]');
    assert.equal((await stateOf(tool)).status, ARMED('日期选择器'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uidatepicker', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'DatePicker');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['DatePicker']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'DatePicker'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uidatepicker.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.DatePicker = uidatepicker(app.UIFigure);'),
        'the creation names the figure');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'DatePicker');
    assert.equal(control.type, 'uidatepicker');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 表 places a table and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uitable"]');
    assert.equal((await stateOf(tool)).status, ARMED('表'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uitable', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Table');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Table']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Table'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uitable.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Table = uitable(app.UIFigure);'),
        'the creation names the figure');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Table');
    assert.equal(control.type, 'uitable');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 树 places a tree and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uitree"]');
    assert.equal((await stateOf(tool)).status, ARMED('树'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uitree', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Tree');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Tree']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Tree'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uitree.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Tree = uitree(app.UIFigure);'),
        'the creation names the figure, the container namespace notwithstanding');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Tree');
    assert.equal(control.type, 'uitree');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 灯 places a lamp and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uilamp"]');
    assert.equal((await stateOf(tool)).status, ARMED('灯'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uilamp', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Lamp');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Lamp']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Lamp'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uilamp.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Lamp = uilamp(app.UIFigure);'),
        'the creation names the figure');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Lamp');
    assert.equal(control.type, 'uilamp');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 仪表 places a gauge and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uigauge"]');
    assert.equal((await stateOf(tool)).status, ARMED('仪表'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uigauge', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Gauge');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Gauge']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Gauge'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uigauge.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Gauge = uigauge(app.UIFigure);'),
        'the creation names the figure, the default circular style');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Gauge');
    assert.equal(control.type, 'uigauge');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

test('a click on 旋钮 places a knob and saves byte-exact', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const root = await tool.page.box('#appRoot');
    const state = await stateOf(tool);

    await clickElement(tool, '[data-kind="uiknob"]');
    assert.equal((await stateOf(tool)).status, ARMED('旋钮'));
    await clickPoint(tool, root, [500, 50], { zoom: state.zoom });

    const model = parseComponents(readAppSource(before, 'canvas_app.m'));
    const [op] = makeAddControl(model,
        { type: 'uiknob', variant: '', parent: '$root', point: [500, 50] });
    assert.equal(op.components[0].name, 'Knob');
    const placed = await stateOf(tool);
    assert.deepEqual(placed.selection, ['Knob']);
    const rootRow = controlRects(rectsOf(model)).find((row) => row.name === '$root');
    assert.deepEqual(rectOf(placed, 'Knob'), [
        rootRow.drawX + op.position[0], rootRow.drawY + op.position[1],
        op.position[2], op.position[3],
    ]);
    assert.deepEqual(op.position.slice(2), KINDS.uiknob.size,
        'the default size is the kind table\'s');
    assert.deepEqual(await readFile(tool.filePath), before, 'the file on disk is unchanged');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    assert.deepEqual(linesOf(afterText), expectedLinesOf(beforeText, op));
    assertInsertedTerminators(afterText, beforeText,
        addControlLines(op, findAddControlAnchors(linesOf(beforeText), []).style));
    assert.ok(afterText.includes('app.Knob = uiknob(app.UIFigure);'),
        'the creation names the figure, the default continuous style');

    const again = parseComponents(readAppSource(await readFile(tool.filePath), 'canvas_app.m'));
    const control = again.controls.find((entry) => entry.name === 'Knob');
    assert.equal(control.type, 'uiknob');
    assert.equal(control.parent, 'UIFigure', 'the drop on free canvas made the figure the parent');
    assert.deepEqual(positionOf(control), op.position);
});

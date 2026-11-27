// The toolbar's commands over the selection (Task 20, W6): one case per command, and every
// case reads the file. Each test starts the tool with canvas_app.m, selects with trusted
// clicks at the centres of the controls - the first control of a case with a plain click and
// every later one with Ctrl held, which adds it to the group - then clicks the command's
// button, saves through the dialog and reads the file from disk: the lines the case names are
// as the plan computes them, and every other line is as it was. A refused command says its
// sentence on the status line, leaves the file unmarked and opens no dialog. The harness
// drives the page in headless Edge; the server runs in this process and the fixture in a temp
// folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, linesOf, terminatorsOf, clickElement, clickPoint,
    waitForSaveDialog } from '../helpers/page.mjs';

// The centres, in file points, of canvas_app.m's controls: Small [150 230 60 22],
// A [350 300 80 22], B [350 250 80 22], C [31 31 80 22] in the panel's frame;
// [120 280] is a point of Big [100 200 200 100] outside Small.
const AT_SMALL = [180, 241];
const AT_A = [390, 311];
const AT_B = [390, 261];
const AT_BIG = [120, 280];
const AT_C = [71, 42];

// The lines the cases name, 1-based in the file: Small is line 23, A line 26,
// B line 29 and C line 32, each `            app.<name>.Position = [x y w h];`.
const LINE_SMALL = 23;
const LINE_A = 26;
const LINE_B = 29;
const LINE_C = 32;

test('左对齐 puts every left edge on the leftmost', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignLeft');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_A - 1] = '            app.A.Position = [150 300 80 22];';
    assert.deepEqual(linesOf(afterText), expected);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('水平居中 centres each on the centre line of the group', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignHCenter');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_SMALL - 1] = '            app.Small.Position = [260 230 60 22];';
    expected[LINE_A - 1] = '            app.A.Position = [250 300 80 22];';
    assert.deepEqual(linesOf(afterText), expected);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('右对齐 puts every right edge on the greatest', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignRight');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_SMALL - 1] = '            app.Small.Position = [370 230 60 22];';
    assert.deepEqual(linesOf(afterText), expected);    // A's line is as it was
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('顶端对齐 puts every top edge on the highest', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignTop');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_SMALL - 1] = '            app.Small.Position = [150 300 60 22];';
    assert.deepEqual(linesOf(afterText), expected);    // A keeps its top edge
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('垂直居中 centres each on the centre line of the group', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignVCenter');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_SMALL - 1] = '            app.Small.Position = [150 265 60 22];';
    expected[LINE_A - 1] = '            app.A.Position = [350 265 80 22];';
    assert.deepEqual(linesOf(afterText), expected);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('底端对齐 puts every bottom edge on the lowest', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnAlignBottom');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_A - 1] = '            app.A.Position = [350 230 80 22];';
    assert.deepEqual(linesOf(afterText), expected);    // Small owns the lowest bottom edge
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('横向等间距 makes the gaps equal', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A', 'B']);

    await clickElement(tool, '#btnDistH');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_B - 1] = '            app.B.Position = [240 250 80 22];';
    assert.deepEqual(linesOf(afterText), expected);    // Small and A, the outer two, keep theirs

    // the gaps between the three are 30 and 30: Small ends at 150 + 60 = 210,
    // B stands at 240, B ends at 240 + 80 = 320 and A stands at 350
    const lines = linesOf(afterText);
    assert.deepEqual([
        Number(lines[LINE_B - 1].match(/Position = \[(\d+)/)[1]) - (150 + 60),
        Number(lines[LINE_A - 1].match(/Position = \[(\d+)/)[1]) - (240 + 80),
    ], [30, 30]);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('纵向等间距 makes the gaps equal', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A', 'B']);

    await clickElement(tool, '#btnDistV');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_B - 1] = '            app.B.Position = [350 265 80 22];';
    assert.deepEqual(linesOf(afterText), expected);    // Small and A, the outer two, keep theirs

    // the gaps are 13 and 13: Small tops out at 230 + 22 = 252, B stands at
    // 265, B tops out at 265 + 22 = 287 and A stands at 300
    const lines = linesOf(afterText);
    assert.deepEqual([
        Number(lines[LINE_B - 1].match(/= \[(\d+) (\d+)/)[2]) - (230 + 22),
        Number(lines[LINE_A - 1].match(/= \[(\d+) (\d+)/)[2]) - (265 + 22),
    ], [13, 13]);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('相同宽度 gives every control the width of the first picked', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_SMALL);            // Small picked first
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Small', 'A']);

    await clickElement(tool, '#btnSameWidth');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_A - 1] = '            app.A.Position = [350 300 60 22];';
    assert.deepEqual(linesOf(afterText), expected);    // Small owns the width already
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('相同高度 gives every control the height of the first picked', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_BIG);              // Big picked first
    await clickPoint(tool, root, AT_A, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['Big', 'A']);

    await clickElement(tool, '#btnSameHeight');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_A - 1] = '            app.A.Position = [350 300 80 100];';
    assert.deepEqual(linesOf(afterText), expected);    // Big owns the height already
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
});

test('one control is aligned against the content area of its parent', async (t) => {
    // A against the app root: 水平居中, then 垂直居中.
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    assert.deepEqual((await stateOf(tool)).selection, ['A']);

    await clickElement(tool, '#btnAlignHCenter');
    await clickElement(tool, '#btnAlignVCenter');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const expected = linesOf(before.toString('utf8'));
    expected[LINE_A - 1] = '            app.A.Position = [260 189 80 22];';
    assert.deepEqual(linesOf(afterText), expected);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(before.toString('utf8')));
    await tool.close();

    // C against the panel's drawable area, in a second tool: 左对齐, then 顶端对齐 -
    // the edge of the content area, where the outer edge of the panel would write
    // -1 and 177.
    const second = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => second.close());
    const root2 = await second.page.box('#appRoot');

    await clickPoint(second, root2, AT_C);
    assert.deepEqual((await stateOf(second)).selection, ['C']);

    await clickElement(second, '#btnAlignLeft');
    await clickElement(second, '#btnAlignTop');
    await clickElement(second, '#btnSave');
    await waitForSaveDialog(second);
    await clickElement(second, '#dlgSaveOk');
    await second.page.waitFor('window.designer.state().dirty === false');

    const secondText = (await readFile(second.filePath)).toString('utf8');
    const secondExpected = linesOf(before.toString('utf8'));
    secondExpected[LINE_C - 1] = '            app.C.Position = [0 157 80 22];';
    assert.deepEqual(linesOf(secondText), secondExpected);
    assert.equal(linesOf(secondText).length, 36);
    assert.deepEqual(terminatorsOf(secondText), terminatorsOf(before.toString('utf8')));
});

test('controls in different parents are refused with the reason', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    await clickPoint(tool, root, AT_C, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'C']);

    await clickElement(tool, '#btnAlignLeft');
    const state = await stateOf(tool);
    assert.equal(state.status, '所选控件不在同一个父控件中');
    assert.equal(state.dirty, false);

    await clickElement(tool, '#btnSave');
    await tool.page.waitFor('window.designer.state().status === "没有要保存的修改"');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgSave') === null"), true);
    assert.deepEqual(await readFile(tool.filePath), before);
});

test('等间距 with two controls is refused with the reason', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    await clickPoint(tool, root, AT_B, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'B']);

    await clickElement(tool, '#btnDistH');
    const state = await stateOf(tool);
    assert.equal(state.status, '等间距至少需要三个控件');
    assert.equal(state.dirty, false);
    assert.deepEqual(await readFile(tool.filePath), before);
});

test('相同宽度 over two parents is refused with the reason', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const root = await tool.page.box('#appRoot');

    await clickPoint(tool, root, AT_A);
    await clickPoint(tool, root, AT_C, { modifiers: ['ctrl'] });
    assert.deepEqual((await stateOf(tool)).selection, ['A', 'C']);

    await clickElement(tool, '#btnSameWidth');
    const state = await stateOf(tool);
    assert.equal(state.status, '所选控件不在同一个父控件中');
    assert.equal(state.dirty, false);
    assert.deepEqual(await readFile(tool.filePath), before);
});

test('a command with nothing selected is refused with the reason', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);

    await clickElement(tool, '#btnAlignBottom');
    const state = await stateOf(tool);
    assert.equal(state.status, '没有选中控件');
    assert.equal(state.dirty, false);
    assert.deepEqual(await readFile(tool.filePath), before);
});

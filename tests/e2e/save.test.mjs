// Saving from the page (Task 15): the owner clicks 保存 (or presses Ctrl+S), sees the lines that
// would change, confirms, and the file on disk is replaced through the server - with a backup
// beside it - or the save is refused with the reason. The harness drives the page in headless
// Edge; the server runs in this process and the fixture in a temp folder, and every test checks
// the file on disk itself, not only what the page says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startTool } from '../helpers/tool.mjs';

const OLD_LINE = '            app.A.Position = [350 300 80 22];';
const NEW_LINE = '            app.A.Position = [360 310 80 22];';

// The lines of TEXT, without their terminators, split as readAppSource splits them.
function linesOf(text) {
    const lines = text.split(/\r\n|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
}

// The terminators of TEXT, in order: two lines are byte-identical when their texts and their
// endings are.
function terminatorsOf(text) {
    return text.match(/\r\n|\n/g) ?? [];
}

async function stateOf(tool) {
    return tool.page.evaluate('window.designer.state()');
}

// Drags A ten points right and ten points up on the screen, which is 10 px right and 10 px up in
// the file: [350 300 80 22] becomes [360 310 80 22].
async function dragA(tool) {
    const root = await tool.page.box('#appRoot');
    const x = root.x + 350 + 80 / 2;
    const y = root.y + root.h - (300 + 22 / 2);
    await tool.page.drag(x, y, x + 10, y - 10);
}

async function clickButton(tool, selector) {
    const box = await tool.page.box(selector);
    await tool.page.click(box.x + box.w / 2, box.y + box.h / 2);
}

async function waitForDialog(tool) {
    await tool.page.waitFor("document.querySelector('#dlgSave') !== null");
}

// The changes the save dialog lists, as the dialog itself shows them.
async function dialogChanges(tool) {
    return tool.page.evaluate(`(() => [...document.querySelectorAll('#dlgSave .dlg-change')].map((row) => ({
        line: Number(row.dataset.line),
        kind: row.dataset.kind,
        old: row.querySelector('.dlg-old').textContent,
        new: row.querySelector('.dlg-new').textContent,
    })))()`);
}

test('a save writes the moved control and nothing else', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);

    await dragA(tool);
    assert.equal((await stateOf(tool)).dirty, true);

    await clickButton(tool, '#btnSave');
    await waitForDialog(tool);
    assert.deepEqual(await dialogChanges(tool), [
        { line: 26, kind: 'changed', old: OLD_LINE, new: NEW_LINE },
    ]);

    await clickButton(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const after = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const afterText = after.toString('utf8');
    const expected = linesOf(beforeText);
    expected[25] = NEW_LINE;
    assert.deepEqual(linesOf(afterText), expected);
    assert.equal(linesOf(afterText).length, 36);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(beforeText));

    const names = await readdir(tool.folder);
    const backups = names.filter((name) => /^canvas_app\.\d{8}-\d{6}\.ai-app-designer\.bak$/.test(name));
    assert.equal(backups.length, 1, names.join(' / '));
    assert.deepEqual(await readFile(join(tool.folder, backups[0])), before);

    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.equal(typeof state.saveTime, 'string');
    assert.ok(state.status.startsWith('已保存'), state.status);
});

test('a cancelled save writes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);

    await dragA(tool);
    await clickButton(tool, '#btnSave');
    await waitForDialog(tool);
    await clickButton(tool, '#dlgSaveCancel');
    await tool.page.waitFor("document.querySelector('#dlgSave') === null");

    assert.deepEqual(await readFile(tool.filePath), before);
    assert.deepEqual(await readdir(tool.folder), ['canvas_app.m']);
    assert.equal((await stateOf(tool)).dirty, true);

    // Esc is 取消 too.
    await clickButton(tool, '#btnSave');
    await waitForDialog(tool);
    await tool.page.key('Escape');
    await tool.page.waitFor("document.querySelector('#dlgSave') === null");

    assert.deepEqual(await readFile(tool.filePath), before);
    assert.deepEqual(await readdir(tool.folder), ['canvas_app.m']);
    assert.equal((await stateOf(tool)).dirty, true);
});

test('a save is refused when the file changed on disk', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await appendFile(tool.filePath, '% another program\n');

    await clickButton(tool, '#btnSave');
    await tool.page.waitFor('window.designer.state().status.includes("文件在磁盘上已更改")');

    assert.equal(await tool.page.evaluate(
        "document.querySelector('#dlgSave') === null"), true);
    const state = await stateOf(tool);
    assert.ok(state.diagnostics.some((line) => line.includes('文件在磁盘上已更改')),
        state.diagnostics.join(' / '));

    const onDisk = await readFile(tool.filePath, 'utf8');
    assert.ok(onDisk.endsWith('% another program\n'), JSON.stringify(onDisk.slice(-40)));
    assert.deepEqual(await readdir(tool.folder), ['canvas_app.m']);
});

test('a save with nothing pending only says so', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await clickButton(tool, '#btnSave');
    await tool.page.waitFor('window.designer.state().status === "没有要保存的修改"');

    assert.equal((await stateOf(tool)).status, '没有要保存的修改');
    assert.deepEqual(await readdir(tool.folder), ['canvas_app.m']);
});

// ===========================================================================
test('a second save of the same open file writes the second line and keeps two backups', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const beforeFirst = await readFile(tool.filePath);

    await dragA(tool);
    await clickButton(tool, '#btnSave');
    await waitForDialog(tool);
    await clickButton(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');
    const afterFirst = await readFile(tool.filePath);

    await dragA(tool);                                    // the same control, from where the save left it
    assert.equal((await stateOf(tool)).dirty, true);
    await clickButton(tool, '#btnSave');
    await waitForDialog(tool);
    assert.deepEqual(await dialogChanges(tool), [
        { line: 26, kind: 'changed', old: NEW_LINE, new: '            app.A.Position = [370 320 80 22];' },
    ]);
    await clickButton(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterSecond = await readFile(tool.filePath);
    assert.equal(linesOf(afterSecond.toString('utf8'))[25], '            app.A.Position = [370 320 80 22];');

    const backups = (await readdir(tool.folder)).filter((name) => name.endsWith('.ai-app-designer.bak'));
    assert.equal(backups.length, 2, backups.join(' / '));
    // two saves in one second: the second backup gets the -2 suffix, and holds the first save
    const suffixed = backups.find((name) => /\.\d{8}-\d{6}-\d+\.ai-app-designer\.bak$/.test(name));
    const second = suffixed ?? backups.slice().sort().pop();
    const first = backups.find((name) => name !== second);
    assert.deepEqual(await readFile(join(tool.folder, second)), afterFirst);
    assert.deepEqual(await readFile(join(tool.folder, first)), beforeFirst);
});

test('Ctrl+S is 保存', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await tool.page.key('s', { modifiers: ['ctrl'] });
    await tool.page.waitFor('window.designer.state().status === "没有要保存的修改"');

    await dragA(tool);
    await tool.page.key('s', { modifiers: ['ctrl'] });
    await waitForDialog(tool);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#dlgSave').textContent.includes('行 26')"), true);

    await tool.page.key('Escape');
    await tool.page.waitFor("document.querySelector('#dlgSave') === null");
});

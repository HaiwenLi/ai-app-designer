// The auto-placement fixture on the page (Tasks 5 and 8): the auto children render on the
// canvas with their computed cells, and the inspector shows those cells read-only - 行 and 列
// carry the integers and the reason, and neither row takes an editor. A drag of an auto child
// refuses with the auto sentence and writes nothing, and a save that edits only Text diffs the
// one creation line - no Layout line is invented. The harness drives the page in headless
// Edge; the server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, rectOf, centreOf, screenPoint, linesOf, terminatorsOf,
    waitForSaveDialog, saveDialogChanges } from '../helpers/page.mjs';

test('auto children are on the canvas with their cells', async (t) => {
    const tool = await startTool({ fixture: 'auto_grid_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    const entry = (name) => state.controls.find((control) => control.name === name);

    for (const name of ['$autoA', '$autoB', '$autoC', '$autoD', '$tg', '$tabLabel', '$posChild']) {
        assert.equal(entry(name).onCanvas, true, `${name} renders on the canvas`);
    }
    assert.deepEqual(entry('$autoA').cell, [1, 1], 'the walk gave $autoA the first cell');
    assert.deepEqual(entry('$growC').cell, [2, 1], 'the grown grid placed $growC in the new row');
    assert.deepEqual(entry('$posChild').cell, [1, 1]);
    assert.notDeepEqual(entry('$posChild').rect, [5, 6, 70, 18],
        'the Position line loses to the computed cell');
    assert.equal(entry('$held').onCanvas, false,
        'the non-literal Layout stays unplaced');
});

test('the inspector shows the computed cell read-only', async (t) => {
    const tool = await startTool({ fixture: 'auto_grid_app.m' });
    t.after(() => tool.close());

    const rowOf = (prop) => tool.page.evaluate(`((prop) => {
        const el = document.querySelector('#inspector [data-insp-prop="' + prop + '"]');
        if (el === null) return null;
        const ro = el.querySelector('[data-insp-readonly]');
        const note = el.querySelector('.inote');
        return {
            ro: ro === null ? '' : ro.textContent,
            input: el.querySelector('input[data-insp-editor]') !== null,
            note: note === null ? null : note.textContent,
        };
    })(${JSON.stringify(prop)})`);

    await clickElement(tool, '#tree [data-tree="$mixA"]');

    const row = await rowOf('Row');
    assert.ok(row !== null, 'the inspector holds the 行 row');
    assert.equal(row.ro, '2', 'the computed row is shown');
    assert.equal(row.input, false, 'the computed cell takes no editor');
    assert.equal(row.note, 'MATLAB 自动放置，文件中没有 Layout 行');

    const col = await rowOf('Column');
    assert.ok(col !== null, 'the inspector holds the 列 row');
    assert.equal(col.ro, '1', 'the computed column is shown');
    assert.equal(col.input, false, 'the computed column takes no editor');
    assert.equal(col.note, 'MATLAB 自动放置，文件中没有 Layout 行');

    await clickElement(tool, '#tree [data-tree="$autoB"]');
    const autoBRow = await rowOf('Row');
    assert.equal(autoBRow.ro, '1', '$autoB sits in row 1');
    assert.equal(autoBRow.input, false, '$autoB\'s row takes no editor');
    const autoBCol = await rowOf('Column');
    assert.equal(autoBCol.ro, '2', '$autoB sits in column 2');
    assert.equal(autoBCol.input, false, '$autoB\'s column takes no editor');
});

// The inspector edit the way localInspector.test.mjs makes it: the field's value set and a
// change event dispatched, so the page plans the edit the owner's way.
async function setInspectorField(tool, editor, value) {
    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === ${JSON.stringify(editor)});
        if (input === null) throw new Error('no inspector editor for ' + ${JSON.stringify(editor)});
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
}

// The zh sentences the page says, copied byte-exact from the source: refusalFor's auto
// sentence (src/web/gestures.mjs) and the read-only 行 note (src/core/propertyTable.mjs).
const AUTO_DRAG_SENTENCE = '控件 $autoA 由 MATLAB 自动放置，位置不能在此修改';
const AUTO_ROW_NOTE = 'MATLAB 自动放置，文件中没有 Layout 行';

// The creation line the Text edit splices, as the fixture pins it (12-space body indent).
const OLD_CREATE = "            autoA = uilabel(gAuto, 'Text', 'A');";
const NEW_CREATE = "            autoA = uilabel(gAuto, 'Text', 'Z');";

test('a drag of an auto child says the position sentence and writes nothing', async (t) => {
    const tool = await startTool({ fixture: 'auto_grid_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);

    const root = await tool.page.box('#appRoot');
    const rect = rectOf(await stateOf(tool), '$autoA');

    // The gesture the way dragNoReparent.test.mjs sets it up: a trusted drag from the centre
    // of the control's rectangle by a few pixels (file y counts up, the screen's down).
    const from = centreOf(root, rect);
    const to = screenPoint(root, rect[0] + rect[2] / 2 + 6, rect[1] + rect[3] / 2 + 4);
    await tool.page.drag(from.x, from.y, to.x, to.y);

    const state = await stateOf(tool);
    assert.equal(state.status, AUTO_DRAG_SENTENCE,
        `the drag refusal names the auto child: ${state.status}`);
    assert.equal(state.dirty, false, `the refusal recorded nothing: ${state.status}`);
    assert.deepEqual(await readFile(tool.filePath), before,
        'the file on disk keeps the original bytes');
});

test('a Text edit is the only diff', async (t) => {
    const tool = await startTool({ fixture: 'auto_grid_app.m' });
    t.after(() => tool.close());
    const beforeText = (await readFile(tool.filePath)).toString('utf8');
    const beforeLines = linesOf(beforeText);

    // The line the Text pair splice touches, and no other line may equal what it becomes.
    const createIdx = beforeLines.indexOf(OLD_CREATE);
    assert.ok(createIdx >= 0, 'the fixture holds the autoA creation line');
    assert.equal(beforeLines[createIdx].replace("'A'", "'Z'"), NEW_CREATE,
        'the creation line differs from its replacement by the Text pair alone');

    await clickElement(tool, '#tree [data-tree="$autoA"]');
    await setInspectorField(tool, 'Text', 'Z');
    assert.equal((await stateOf(tool)).dirty, true);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    assert.deepEqual(changes, [
        { line: createIdx + 1, kind: 'changed', old: OLD_CREATE, new: NEW_CREATE },
    ], 'the dialog lists the one spliced creation line and nothing else');
    for (const row of changes) {
        assert.ok(!row.old.includes('Layout') && !row.new.includes('Layout'),
            `no change text contains Layout: ${JSON.stringify(row)}`);
    }

    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const afterText = (await readFile(tool.filePath)).toString('utf8');
    const afterLines = linesOf(afterText);
    assert.equal(afterLines.length, beforeLines.length);
    for (let i = 0; i < beforeLines.length; i += 1) {
        if (i === createIdx) continue;
        assert.equal(afterLines[i], beforeLines[i], `line ${i + 1} changed unexpectedly`);
    }
    assert.equal(afterLines[createIdx], NEW_CREATE);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(beforeText),
        'not even a terminator changed');

    // A reopen of the file as saved: the Text edit took, and the computed cell's read-only
    // 行 note still says the file has no Layout line.
    const reopen = await startTool({ filePath: tool.filePath });
    t.after(() => reopen.close());
    await clickElement(reopen, '#tree [data-tree="$autoA"]');

    const textValue = await reopen.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        return input ? input.value : null;
    })()`);
    assert.equal(textValue, 'Z');

    const rowNote = await reopen.page.evaluate(`(() => {
        const row = document.querySelector('#inspector [data-insp-prop="Row"]');
        if (row === null) return null;
        const note = row.querySelector('.inote');
        return note === null ? null : note.textContent;
    })()`);
    assert.equal(rowNote, AUTO_ROW_NOTE);
});

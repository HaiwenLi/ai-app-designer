// The save red line over the local containers (Task 8): after 保存 the file on disk differs
// from what it held by exactly the two edited lines - the creation line whose 'Text' pair is
// spliced, and the titleLbl.Layout.Row assignment - and nothing else, not even a terminator.
// A reopen of the saved file shows the edited values again. The harness drives the page in
// headless Edge; the server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, linesOf, terminatorsOf, clickElement, waitForSaveDialog,
    saveDialogChanges } from '../helpers/page.mjs';

// The two lines the edits touch, as the fixture pins them (12-space body indent).
const OLD_CREATE = "            titleLbl = uilabel(gMain, 'Text', 'Title');";
const NEW_CREATE = "            titleLbl = uilabel(gMain, 'Text', 'Renamed');";
const OLD_ROW = '            titleLbl.Layout.Row = 1;';
const NEW_ROW = '            titleLbl.Layout.Row = 2;';

// The inspector edit the way Task 4's e2e makes it: the field's value set and a change event
// dispatched, so the page plans the edit the owner's way.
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

test('a save writes the two edited lines and nothing else', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath);
    const beforeText = before.toString('utf8');
    const beforeLines = linesOf(beforeText);

    // The two lines found by their text, and no other line may equal what they become.
    const createIdx = beforeLines.indexOf(OLD_CREATE);
    const rowIdx = beforeLines.indexOf(OLD_ROW);
    assert.ok(createIdx >= 0, 'the fixture holds the titleLbl creation line');
    assert.ok(rowIdx >= 0, 'the fixture holds the titleLbl.Layout.Row line');
    assert.equal(beforeLines[createIdx].replace("'Title'", "'Renamed'"), NEW_CREATE,
        'the creation line differs from its replacement by the Text pair alone');
    assert.equal(beforeLines[rowIdx].replace('= 1;', '= 2;'), NEW_ROW,
        'the row line differs from its replacement by the 1 alone');

    await clickElement(tool, '#tree [data-tree="$titleLbl"]');
    await setInspectorField(tool, 'Text', 'Renamed');
    await setInspectorField(tool, 'Row', '2');
    assert.equal((await stateOf(tool)).dirty, true);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    assert.deepEqual(await saveDialogChanges(tool), [
        { line: createIdx + 1, kind: 'changed', old: OLD_CREATE, new: NEW_CREATE },
        { line: rowIdx + 1, kind: 'changed', old: OLD_ROW, new: NEW_ROW },
    ]);

    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const after = await readFile(tool.filePath);
    const afterText = after.toString('utf8');
    const afterLines = linesOf(afterText);
    assert.equal(afterLines.length, beforeLines.length);
    for (let i = 0; i < beforeLines.length; i += 1) {
        if (i === createIdx || i === rowIdx) continue;
        assert.equal(afterLines[i], beforeLines[i], `line ${i + 1} changed unexpectedly`);
    }
    assert.equal(afterLines[createIdx], NEW_CREATE);
    assert.equal(afterLines[rowIdx], NEW_ROW);
    assert.deepEqual(terminatorsOf(afterText), terminatorsOf(beforeText));

    const state = await stateOf(tool);
    assert.equal(state.dirty, false);
    assert.ok(state.status.startsWith('已保存'), state.status);
});

test('a reopen shows the edited values', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '#tree [data-tree="$titleLbl"]');
    await setInspectorField(tool, 'Text', 'Renamed');
    await setInspectorField(tool, 'Row', '2');
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    // The tool again, on the file as saved: the copy startTool makes of it is the save's bytes.
    const reopen = await startTool({ filePath: tool.filePath });
    t.after(() => reopen.close());
    await clickElement(reopen, '#tree [data-tree="$titleLbl"]');

    const fields = await reopen.page.evaluate(`(() => {
        const read = (name) => {
            const input = [...document.querySelectorAll('#inspector input')]
                .find((el) => el.dataset.inspEditor === name);
            return input ? input.value : null;
        };
        return { text: read('Text'), row: read('Row') };
    })()`);
    assert.equal(fields.text, 'Renamed');
    assert.equal(fields.row, '2');

    const state = await stateOf(reopen);
    const titleLbl = state.controls.find((control) => control.name === '$titleLbl');
    assert.ok(titleLbl !== undefined, 'the reopened model holds $titleLbl');
    assert.equal(titleLbl.parent, '$gMain');
});

// The bool editor speaks the file's own vocabulary (the G2C2 slice, F2 / ruling C1): the
// fixture's uifigure carries ('Visible', 'off') in its creation pair, the checkbox renders
// UNCHECKED, toggling it on writes the STRING 'on' through the pair splice, and toggling
// back is a no-op round trip - the pending set empties, so the bytes are untouched. The
// gate proves this file; the implementer never runs the e2e suites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, waitForSaveDialog, saveDialogChanges } from '../helpers/page.mjs';

const CHECKBOX = '#inspector .arow.attr[data-insp-prop="Visible"] input[type="checkbox"]';

async function checkboxState(tool) {
    return tool.page.evaluate(`(() => {
        const box = document.querySelector(${JSON.stringify(CHECKBOX)});
        return box === null ? null : box.checked;
    })()`);
}

test('the figure Visible checkbox derives from the string pair and writes the string back', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '#tree [data-tree="UIFigure"]');
    // ('Visible', 'off') in the creation pair: unchecked
    assert.equal(await checkboxState(tool), false);
    assert.equal((await stateOf(tool)).dirty, false);

    // on: the write preserves the literal's kind - the string 'on', through the pair splice
    await clickElement(tool, CHECKBOX);
    await tool.page.waitFor("window.designer.state().dirty === true");
    assert.equal(await checkboxState(tool), true);
    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    const changes = await saveDialogChanges(tool);
    const visible = changes.find((change) => change.old.includes('Visible')
        || change.new.includes('Visible'));
    assert.ok(visible !== undefined, 'the Visible pair splice is among the save changes');
    assert.ok(visible.new.includes("'on'"),
        `the pair is spliced with the string, not a logical: ${visible.new}`);
    await clickElement(tool, '#dlgSaveCancel');
    await tool.page.waitFor("document.querySelector('#dlgSave') === null");

    // back off: the value the opened file holds again - the record leaves the pending set,
    // a no-op round trip is byte-identical
    await clickElement(tool, CHECKBOX);
    await tool.page.waitFor("window.designer.state().dirty === false");
    assert.equal(await checkboxState(tool), false);
});

// The honest baseline and the redraw (M2a, ruling C2): the status bar's committed Enter
// updates the SHARED baseline - a later Escape restores the value the file holds, not the
// value the focus caught - and a committed Enter on an inspector position field redraws
// the row from the committed state. The page is driven in headless Edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, rectOf, clickPoint, centreOf } from '../helpers/page.mjs';

const A_RECT = [350, 300, 80, 22];

async function selectA(tool) {
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, [A_RECT[0] + A_RECT[2] / 2, A_RECT[1] + A_RECT[3] / 2]);
    await tool.page.waitFor('window.designer.state().selection.length === 1');
}

async function keydown(field, key) {
    field.dispatchEvent(new KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
    }));
}

test('a committed position edit updates the baseline: a later Escape restores the file value', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await selectA(tool);

    const { old: oldValue } = await tool.page.evaluate(`(() => {
        const field = document.getElementById('statusX');
        field.focus();
        return { old: field.value };
    })()`);
    await tool.page.evaluate(`(() => {
        const field = document.getElementById('statusX');
        field.value = '400';
        ${keydown.toString()}
        keydown(field, 'Enter');
        return true;
    })()`);
    await tool.page.waitFor('window.designer.state().controls.find((c) => c.name === "A").rect[0] === 400',
        3000);

    // The baseline the closure keeps is now the file's value: an Escape on the field
    // restores 400, never the value the focus caught.
    const restored = await tool.page.evaluate(`(() => {
        const field = document.getElementById('statusX');
        ${keydown.toString()}
        keydown(field, 'Escape');
        return field.value;
    })()`);
    assert.equal(restored, '400', 'Escape restores the file value, not the stale baseline');
    assert.notEqual(restored, oldValue);
    assert.deepEqual(rectOf(await stateOf(tool), 'A')[0], 400);
});

test('a committed Enter on an inspector position field redraws the row', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await selectA(tool);

    await tool.page.evaluate(`(() => {
        const field = document.querySelector('#inspector [data-insp-field="X"]');
        field.focus();
        field.__probe = true;                       // the drawn node carries the mark
        field.value = '420';
        ${keydown.toString()}
        keydown(field, 'Enter');
        return true;
    })()`);
    // The redraw replaces the row's node: the fresh X field holds the committed value and
    // no mark, without a second edit.
    await tool.page.waitFor(`(() => {
        const field = document.querySelector('#inspector [data-insp-field="X"]');
        return field !== null && field.__probe === undefined && field.value === '420';
    })()`, 3000);
    assert.deepEqual(rectOf(await stateOf(tool), 'A'), [420, A_RECT[1], A_RECT[2], A_RECT[3]]);
});

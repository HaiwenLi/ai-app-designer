// Typed X Y width and height in the status bar and inspector (Task 25).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import {
    stateOf, rectOf, clickElement, centreOf, screenPoint, pointerEvent,
} from '../helpers/page.mjs';

test('typing X in the status bar moves the control', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');
    const before = await readFile(tool.filePath, 'utf8');

    await tool.page.evaluate(`(() => {
        const input = document.getElementById('statusX');
        input.focus();
        input.value = '360';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    })()`);

    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [360, 300, 80, 22]);
    assert.equal(state.dirty, true);
    assert.equal(await readFile(tool.filePath, 'utf8'), before);
});

test('Esc restores the field', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    const snapshot = await tool.page.evaluate(`(() => ({
        y: document.getElementById('statusY').value,
        rect: window.designer.state().controls.find((c) => c.name === 'A').rect,
    }))()`);

    await tool.page.evaluate(`(() => {
        const input = document.getElementById('statusY');
        input.focus();
        input.value = '999';
    })()`);
    await tool.page.key('Escape');

    const after = await tool.page.evaluate(`(() => ({
        y: document.getElementById('statusY').value,
        rect: window.designer.state().controls.find((c) => c.name === 'A').rect,
    }))()`);
    assert.deepEqual(after.rect, snapshot.rect);
    assert.equal(after.y, snapshot.y);
});

test('typing 宽 below 10 is refused', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');
    const before = await readFile(tool.filePath, 'utf8');

    const answer = await tool.page.evaluate(`(() => {
        const input = document.getElementById('statusW');
        input.focus();
        input.value = '5';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        const msg = input.title
            || input.closest('span')?.querySelector('.inote')?.textContent
            || document.querySelector('.status .inote')?.textContent
            || '';
        return {
            msg,
            w: input.value,
            rect: window.designer.state().controls.find((c) => c.name === 'A').rect,
        };
    })()`);

    assert.ok(answer.msg.length > 0, 'the field shows the message');
    assert.deepEqual(answer.rect, [350, 300, 80, 22]);
    assert.equal(await readFile(tool.filePath, 'utf8'), before);
});

test("the inspector's 高 matches the status bar", async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    const on = centreOf(root, [350, 300, 80, 22]);
    await tool.page.click(on.x, on.y);

    const at = screenPoint(root, 390, 300);
    await pointerEvent(tool, '.hh[data-handle="s"]', 'pointerdown', at.x, at.y);
    const to = screenPoint(root, 390, 290);
    await pointerEvent(tool, '[data-name="A"]', 'pointermove', to.x, to.y);
    await pointerEvent(tool, 'body', 'pointerup', to.x, to.y);

    const heights = await tool.page.evaluate(`(() => {
        const bar = document.getElementById('statusH')?.value ?? '';
        const insp = document.querySelector('#inspector input[data-insp-field="H"]')?.value ?? '';
        return { bar, insp };
    })()`);
    assert.equal(heights.bar, heights.insp);
    assert.equal(heights.bar, '32');
});
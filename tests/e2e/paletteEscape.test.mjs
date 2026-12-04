// The palette's Escape and the second press (M2a, ruling C1): a disarm ends the live
// press-drag - the document listeners off, the outline down, no move handler left to
// throw - and a second press while a drag is live ends the first, so nothing leaks.
// The page is driven in headless Edge; the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, pointerEvent } from '../helpers/page.mjs';

// A press on the leaf and a move over the canvas viewport: the live drag with its outline.
async function startLiveDrag(tool, root) {
    await pointerEvent(tool, '[data-kind="uibutton"]', 'pointerdown', root.x + 50, root.y + 50);
    await pointerEvent(tool, 'body', 'pointermove', root.x + 200, root.y + 200);
}

async function collectPageErrors(tool) {
    await tool.page.evaluate(`(() => {
        window.__pageErrors = [];
        window.addEventListener('error', (event) => window.__pageErrors.push(String(event.message)));
        return true;
    })()`);
}

test('Escape ends the live drag: the outline goes down and a later move errors nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    await collectPageErrors(tool);

    await clickElement(tool, '[data-kind="uibutton"]');          // the tool arms
    assert.ok((await stateOf(tool)).status.includes('放置'), 'the tool is armed');
    await startLiveDrag(tool, root);
    assert.equal(await tool.page.evaluate("document.querySelector('.place-outline') !== null"),
        true, 'the outline follows over the canvas');

    await tool.page.key('Escape');
    assert.equal(await tool.page.evaluate("document.querySelector('.place-outline') === null"),
        true, 'the outline is down after Escape');
    assert.equal((await stateOf(tool)).status, '', 'the tool is disarmed');

    await pointerEvent(tool, 'body', 'pointermove', root.x + 220, root.y + 220);
    assert.deepEqual(await tool.page.evaluate('window.__pageErrors'), [],
        'no error from a move after the Escape');
    const state = await stateOf(tool);
    assert.equal(state.dirty, false, 'nothing was placed');
    assert.deepEqual(state.selection, []);
});

test('a second press while a drag is live ends the first: one placement, no leak', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');
    await collectPageErrors(tool);

    // One placement per press-move-second press-release sequence.
    await clickElement(tool, '[data-kind="uibutton"]');
    await startLiveDrag(tool, root);
    await pointerEvent(tool, '[data-kind="uibutton"]', 'pointerdown', root.x + 50, root.y + 50);
    await pointerEvent(tool, 'body', 'pointerup', root.x + 200, root.y + 200);
    const placed = await stateOf(tool);
    assert.equal(placed.dirty, true, 'the release placed');
    assert.equal(placed.selection.length, 1, 'exactly one placement');

    // A second live drag ended by Escape leaves no listener behind: the release places
    // nothing and the next move throws nothing.
    await collectPageErrors(tool);
    await clickElement(tool, '[data-kind="uibutton"]');
    await startLiveDrag(tool, root);
    await pointerEvent(tool, '[data-kind="uibutton"]', 'pointerdown', root.x + 50, root.y + 50);
    await tool.page.key('Escape');
    await pointerEvent(tool, 'body', 'pointerup', root.x + 200, root.y + 200);
    await pointerEvent(tool, 'body', 'pointermove', root.x + 220, root.y + 220);

    assert.deepEqual(await tool.page.evaluate('window.__pageErrors'), [],
        'no error from the leaked listeners of the first drag');
    assert.equal((await stateOf(tool)).selection.length, 1, 'the release after Escape placed nothing');
});

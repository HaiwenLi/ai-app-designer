// The local containers on the canvas (Task 3): the grid-idiom fixture's grids and their
// children are drawn at their solved cells, a label whose text is a constructor pair shows
// it, the controls of the tab the group does not show are neither drawn nor in the tree,
// and a grid that uses fit or 1x says its one diagnostic. The harness drives the page in
// headless Edge; the server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

test('local grids are on the canvas', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);

    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"$gMain\"] .d-grid') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"$titleLbl\"]') !== null"), true);
    assert.equal(await tool.page.text('[data-name="$titleLbl"] .d-label'), 'Title');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"$modeA\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"$rebound\"]') === null"), true);
    assert.ok(state.diagnostics.includes('$gMain：网格使用 fit 或 1x，大小为近似值'),
        state.diagnostics.join(' / '));
});

test('showing the other tab draws the rebound label', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());

    // the tab strip's data-tab is the tab's name, the hook tests/e2e/tabs.test.mjs clicks
    await clickElement(tool, '[data-tab="$otherTab"]');

    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"$rebound\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"$titleLbl\"]') === null"), true);
});

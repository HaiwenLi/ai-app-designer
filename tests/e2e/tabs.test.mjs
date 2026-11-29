// One tab of a tab group at a time (Task 23): the page opens the file on the tab the group's
// literal SelectedTab names, else the first, a press on a tab's title on the canvas and a click
// on the tab's row in the tree show that tab and select it, a control of the tab that is not
// shown is neither drawn nor hit, and a pick of a tab is for the eye alone - the model does not
// change and nothing of it is ever saved. The harness drives the page in headless Edge; the
// server runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, clickPoint } from '../helpers/page.mjs';

// The centre of OnFirst, as a file point of the app root: First's frame stands at [21 21] of
// the app root's frame already - 1 px inside TabGroup [20 20 460 260] on the left and the
// bottom, the tabInset - not inside a frame of the group's own. First holds OnFirst at
// [40 40], so OnFirst is [61 61 100 22] of the root and its centre is [111, 72].
const AT_ON_FIRST = [111, 72];

test('the first tab is shown when the file names none', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());
    const state = await stateOf(tool);
    assert.equal(state.controls.find((c) => c.name === 'OnFirst').onCanvas, true);
    assert.equal(state.controls.find((c) => c.name === 'OnSecond').onCanvas, false);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnFirst\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnSecond\"]') === null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tab=\"First\"]').classList.contains('on')"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tab=\"Second\"]').classList.contains('on')"), false);
    assert.equal(await tool.page.text('[data-tab="First"]'), '第一个');
    assert.equal(await tool.page.text('[data-tab="Second"]'), '第二个');
});

test('a click on a tab title shows that tab', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '[data-tab="Second"]');

    const state = await stateOf(tool);
    assert.deepEqual(state.selection, ['Second']);
    assert.equal(state.controls.find((c) => c.name === 'OnSecond').onCanvas, true);
    assert.equal(state.controls.find((c) => c.name === 'OnFirst').onCanvas, false);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnSecond\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnFirst\"]') === null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tab=\"Second\"]').classList.contains('on')"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tab=\"First\"]').classList.contains('on')"), false);
});

test('picking a tab in the tree shows it', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '[data-tree="Second"]');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnSecond\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnFirst\"]') === null"), true);

    await clickElement(tool, '[data-tree="First"]');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnFirst\"]') !== null"), true);
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnSecond\"]') === null"), true);
});

test('nothing of it is saved', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '[data-tab="Second"]');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-name=\"OnSecond\"]') !== null"), true);
    assert.equal((await stateOf(tool)).dirty, false);

    await clickElement(tool, '#btnSave');
    await tool.page.waitFor('window.designer.state().status === "没有要保存的修改"');
    assert.equal((await stateOf(tool)).status, '没有要保存的修改');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgSave') === null"), true);
});

test('the controls of the other tab are not hit', async (t) => {
    const tool = await startTool({ fixture: 'tabs_app.m' });
    t.after(() => tool.close());

    await clickElement(tool, '[data-tab="Second"]');
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, AT_ON_FIRST);

    const state = await stateOf(tool);
    assert.ok(!state.selection.includes('OnFirst'));
});

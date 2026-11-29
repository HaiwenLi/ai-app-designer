// The page shell (Task 12): the chrome of the approved mock at 1600x1000, opened on a fixture,
// with the one global window.designer. The harness drives the page in headless Edge; the server
// runs in this process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { launchEdge } from '../helpers/edge.mjs';

test('the page loads with a file and shows the chrome of the mock', async (t) => {
    const tool = await startTool({ fixture: 'mini_app.m' });
    t.after(() => tool.close());
    assert.deepEqual(await tool.page.viewport(), [1600, 1000]);
    const state = await tool.page.evaluate('window.designer.state()');
    assert.equal(state.name, 'mini_app.m');
    assert.equal(state.dirty, false);
    const size = async (selector) => tool.page.box(selector);
    assert.equal((await size('.toolbar')).h, 38);
    assert.equal((await size('.palette')).w, 208);
    assert.equal((await size('.right')).w, 324);
    assert.equal((await size('.diag')).h, 26);
    assert.equal((await size('.status')).h, 26);
    assert.equal(await tool.page.text('.doctab'), 'mini_app.m');
    assert.equal(await tool.page.evaluate(
        "['statusX', 'statusY', 'statusW', 'statusH'].every((id) => !document.getElementById(id).readOnly)"), true);
});

test('the two layer buttons are disabled, and the palette only says why', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    assert.equal(await tool.page.evaluate("document.getElementById('btnLayerUp').disabled && document.getElementById('btnLayerDown').disabled"), true);
    assert.equal(await tool.page.evaluate("document.getElementById('btnUndo').disabled && document.getElementById('btnRedo').disabled"), true);

    const leafBox = (index) => tool.page.evaluate(`(() => {
        const leaf = document.querySelectorAll('#palette .pi.leaf')[${index}];
        const r = leaf.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
    })()`);
    const marked = () => tool.page.evaluate(
        "[...document.querySelectorAll('#palette .pi.leaf')].map((leaf) => leaf.classList.contains('on'))");

    // The leaves that cannot place say so with their own word (Task 37b): since Task 42's
    // amendment (2026-11-29) places 列表框 and the ten beside it, 网格布局 is the one leaf
    // of the palette that still refuses - leaf 2, 按钮组, arms the tool, and leaf 3 beside
    // it says the word (the recount of Task 42).
    const first = await leafBox(2);
    await tool.page.click(first.x + 10, first.y + first.h / 2);
    assert.equal(await tool.page.evaluate('window.designer.state().status'), '在画布上单击放置按钮组，Esc 取消');
    const one = await marked();
    assert.equal(one.filter((on) => on).length, 1);
    assert.equal(one[2], true);                     // the leaf clicked holds the class
    assert.equal(await tool.page.text('#palette .p-hint'), '选择控件，在画布上放置');

    // the class leaves the first leaf at the next click on a leaf - the one leaf that still
    // refuses says its own word (the recount of Task 42)
    const second = await leafBox(3);
    await tool.page.click(second.x + 10, second.y + second.h / 2);
    assert.equal(await tool.page.evaluate('window.designer.state().status'), '此版本还不能放置网格布局');
    assert.deepEqual((await marked()).indexOf(true), 3);

    // and leaves every leaf when a control of the canvas is selected
    const root = await tool.page.box('#appRoot');
    await tool.page.click(root.x + 350 + 40, root.y + root.h - (300 + 11));
    assert.deepEqual((await tool.page.evaluate('window.designer.state()')).selection, ['A']);
    assert.deepEqual((await marked()).filter((on) => on), []);
});

test('a file that is not an app is refused with a message that says what was looked for', async (t) => {
    const tool = await startTool({ filePath: await writeTempFile('plain.m', 'x = 1;\n') });
    t.after(() => tool.close());
    const state = await tool.page.evaluate('window.designer.state()');
    assert.equal(state.name, 'plain.m');
    assert.ok(state.diagnostics.some((d) => d.includes('uifigure')), state.diagnostics.join(' / '));
    assert.equal(await tool.page.evaluate("document.querySelector('#tree').children.length"), 0);
});

test('a launch that cannot find Edge leaves no folder behind', async () => {
    const own = (names) => names.filter((name) => name.startsWith('ai-app-designer-edge-'));   // the harness's folders only: another process may write in temp
    const before = own(await readdir(tmpdir()));
    await assert.rejects(launchEdge({ env: { ...process.env, EDGE_PATH: 'no-such-folder-of-Edge' } }), /Edge was not found/);
    assert.deepEqual(own(await readdir(tmpdir())).filter((name) => !before.includes(name)), []);
});

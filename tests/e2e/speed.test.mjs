// The speed of the real apps (Task 35, design 10's W14 row): the OTF copy (1,234 lines, 61
// controls) opens in under one second, and a drag redraws at 50 frames per second or more. The
// open is measured through the page's own path - the tool starts with no file (the empty state),
// the dialog stub answers the file the server already holds, and the clock runs from the click
// on 打开 to the page answering the file with its controls drawn. The copy is the one
// tests/helpers/env.mjs makes of the app OTF_APP_FILE names; without the variable the test is
// skipped with the variable's name, as the corpus tests skip. The frames are read over about
// one second of a paced trusted drag of A of canvas_app.m.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { startTool } from '../helpers/tool.mjs';
import { corpusCopy, skipWithout } from '../helpers/env.mjs';
import { stateOf, rectOf, centreOf, screenPoint, clickElement, startFrameCounter, readFrames }
    from '../helpers/page.mjs';

const A_RECT = [350, 300, 80, 22];      // control A of canvas_app.m, in file pixels
const DRAG = [50, 20];                  // the drag's delta, in file pixels: 50 right, 20 up

// A page with no file: a fresh marker goes into the QUERY, not the hash - a hash-only change is
// a same-document navigation that never reopens the page, and an identical URL does not navigate
// at all (the reopen technique of the journal test). The page reads only token and file from the
// URL, so the extra parameter changes nothing about how it boots. The pattern of open.test.mjs.
let emptyCount = 0;

async function openEmptyPage(tool) {
    await tool.page.evaluate('sessionStorage.clear()');
    emptyCount += 1;
    const url = `${tool.origin}/?empty=${emptyCount}#token=${tool.token}`;
    // The reopen drives the navigation through the page: the navigate helper waits for
    // location.href to equal its argument, which the page's one-time handshake makes false
    // for a fragment URL. The boot mark tells the new document from the old one, which has
    // window.designer already.
    await tool.page.evaluate('window.__bootMark = 1');
    await tool.page.evaluate(`location.href = ${JSON.stringify(url)}`);
    await tool.page.waitFor("typeof window.designer !== 'undefined' && window.__bootMark === undefined");
    await tool.page.evaluate('window.designer.ready');
}

// The open answer the server already holds for the file startTool opened: the stub hands it back
// as /api/dialog would, so the page opens exactly what the server registered - the test names
// no path of its own. The pattern of open.test.mjs.
async function registeredAnswer(tool) {
    const answer = await fetch(`${tool.origin}/api/file/${tool.id}`, {
        headers: { 'x-designer-token': tool.token },
    });
    assert.equal(answer.status, 200);
    return answer.json();
}

// The page's fetch, wrapped so that a POST of /api/dialog is counted and answered here; every
// other route goes through to the server. The pattern of open.test.mjs.
async function stubDialog(tool, fileAnswer) {
    await tool.page.evaluate(`(() => {
        const file = ${JSON.stringify(fileAnswer)};
        const realFetch = window.fetch.bind(window);
        window.__dialogCalls = 0;
        window.fetch = (route, options) => {
            if (route === '/api/dialog') {
                window.__dialogCalls += 1;
                return Promise.resolve({ ok: true, json: async () => ({ path: file.path, file }) });
            }
            return realFetch(route, options);
        };
        return true;
    })()`);
}

test('the OTF copy opens in under one second', async (t) => {
    const copy = await corpusCopy('otf');
    if (copy === null) {
        skipWithout(t, 'otf');
        return;
    }
    const tool = await startTool({ filePath: copy.path });
    t.after(async () => {
        copy.cleanup();                    // startTool has its own copy under its own folder
        await tool.close();
    });

    // The empty start: the file the server registered is the copy, but no file is open in the
    // page until 打开 answers it.
    await openEmptyPage(tool);
    const name = path.basename(tool.filePath);
    assert.equal((await stateOf(tool)).empty, true);

    const file = await registeredAnswer(tool);
    await stubDialog(tool, file);

    // The observable signal of the open answered: the state names the copy and the canvas holds
    // every control the state says is on the canvas - waited on, never slept for.
    const drawn = 'window.designer.state().controls.filter((entry) => entry.onCanvas).length';
    const t0 = performance.now();
    await clickElement(tool, '#emptyOpen');
    await tool.page.waitFor(`window.designer.state().empty === false
        && window.designer.state().name === ${JSON.stringify(name)}
        && (${drawn}) > 0
        && document.querySelectorAll('#appRoot .ctl').length === (${drawn})`);
    const elapsed = performance.now() - t0;

    assert.equal(await tool.page.evaluate('window.__dialogCalls'), 1);
    const state = await stateOf(tool);
    assert.equal(state.name, name);
    assert.equal(state.dirty, false);
    assert.ok(state.controls.length > 0, 'the copy answered controls');
    assert.ok(elapsed < 1000,
        `the copy of ${state.controls.length} controls opened in ${elapsed.toFixed(0)} ms`);
});

test('a drag redraws at 50 frames per second or more', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // A of canvas_app.m, at the zoom the page opened the file at, dragged by 60 trusted moves
    // paced across about one second - a burst shorter than that would be too short a window to
    // judge the frames in.
    const zoom = (await stateOf(tool)).zoom;
    const root = await tool.page.box('#appRoot');
    const from = centreOf(root, A_RECT, zoom);
    const to = screenPoint(root,
        A_RECT[0] + A_RECT[2] / 2 + DRAG[0], A_RECT[1] + A_RECT[3] / 2 + DRAG[1], zoom);

    await startFrameCounter(tool);
    const t0 = performance.now();
    await tool.page.drag(from.x, from.y, to.x, to.y, { steps: 60, paceMs: 16 });
    const { frames, ms } = await readFrames(tool, performance.now() - t0);

    // The drag really was a drag of A: the release recorded it, and the window was long enough
    // for the paced moves to be an honest second.
    const state = await stateOf(tool);
    assert.deepEqual(rectOf(state, 'A'), [A_RECT[0] + DRAG[0], A_RECT[1] + DRAG[1], 80, 22]);
    assert.ok(ms >= 800, `the drag window is ${ms.toFixed(0)} ms`);

    const fps = frames / (ms / 1000);
    assert.ok(fps >= 50, `${frames} frames in ${ms.toFixed(0)} ms is ${fps.toFixed(1)} fps`);
});

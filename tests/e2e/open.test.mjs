// The empty state and 打开 (Task 30, design 9.1): with no file in the URL the page stands
// empty - a centred message, the 打开 button and the files opened earlier in this session.
// 打开 asks the server for the native dialog through POST /api/dialog, and the page never names
// a path of its own. A test never opens the real dialog (it would spawn PowerShell): it wraps
// the page's window.fetch so that a POST of /api/dialog is answered with a file the server has
// already registered in-process - startTool's open gave the server that file - or it drives only
// the empty state and the recent list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { launchEdge } from '../helpers/edge.mjs';
import { stateOf, rectOf, clickElement } from '../helpers/page.mjs';

const A_RECT = [350, 300, 80, 22];      // control A of canvas_app.m, in file pixels

// A page with no file: a fresh marker goes into the QUERY, not the hash - a hash-only change is
// a same-document navigation that never reopens the page, and an identical URL does not navigate
// at all (the reopen technique of the journal test). The page reads only token and file from the
// URL, so the extra parameter changes nothing about how it boots.
let emptyCount = 0;

async function openEmptyPage(tool, { keepRecents = false } = {}) {
    // The recents of the session stand under their own key; the launcher hand-off does not -
    // a page with no file must boot empty, so keeping the recents still drops the hand-off's
    // file id, which is a one-time thing.
    if (keepRecents) {
        await tool.page.evaluate("sessionStorage.removeItem('designer-file')");
    } else {
        await tool.page.evaluate('sessionStorage.clear()');
    }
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
// no path of its own.
async function registeredAnswer(tool) {
    const answer = await fetch(`${tool.origin}/api/file/${tool.id}`, {
        headers: { 'x-designer-token': tool.token },
    });
    assert.equal(answer.status, 200);
    return answer.json();
}

// The page's fetch, wrapped so that a POST of /api/dialog is counted and answered here. With
// HOLD the answer waits for window.__releaseDialog(), so a test can stand in the middle of a
// live dialog ask; every other route goes through to the server.
async function stubDialog(tool, fileAnswer, hold) {
    await tool.page.evaluate(`(() => {
        const file = ${JSON.stringify(fileAnswer)};
        const realFetch = window.fetch.bind(window);
        window.__dialogCalls = 0;
        let release = null;
        window.__releaseDialog = () => {
            if (release !== null) { const run = release; release = null; run(); }
        };
        window.fetch = (route, options) => {
            if (route === '/api/dialog') {
                window.__dialogCalls += 1;
                if (${hold ? 'true' : 'false'}) {
                    return new Promise((resolve) => {
                        release = () => resolve({ ok: true, json: async () => ({ path: file.path, file }) });
                    });
                }
                return Promise.resolve({ ok: true, json: async () => ({ path: file.path, file }) });
            }
            return realFetch(route, options);
        };
        return true;
    })()`);
}

// The page's fetch, wrapped only to count the asks of /api/dialog: everything goes through.
async function countDialogCalls(tool) {
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        window.__dialogCalls = 0;
        window.fetch = (route, options) => {
            if (route === '/api/dialog') window.__dialogCalls += 1;
            return realFetch(route, options);
        };
        return true;
    })()`);
}

test('with no file the empty state is shown', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // The session storage of the tab is cleared, so the list of the files opened earlier is
    // empty: the empty state of a page that has opened nothing yet.
    await openEmptyPage(tool);

    const state = await stateOf(tool);
    assert.equal(state.empty, true);
    assert.equal(await tool.page.evaluate("document.querySelector('#emptyState') !== null"), true);
    assert.ok(await tool.page.evaluate(
        "document.querySelector('#emptyState').textContent.includes('没有打开的文件')"));

    // The 打开 button is there and stands on the screen.
    assert.equal(await tool.page.text('#emptyOpen'), '打开');
    const box = await tool.page.box('#emptyOpen');
    assert.ok(box.w > 0 && box.h > 0);

    // Nothing of an app is drawn: no #appRoot, and no list without files opened earlier.
    assert.equal(await tool.page.evaluate("document.querySelector('#appRoot') === null"), true);
    assert.equal(await tool.page.evaluate("document.querySelector('#emptyRecents') === null"), true);
    assert.deepEqual(state.recents, []);
});

test('打开 uses the server dialog seam', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    const file = await registeredAnswer(tool);
    await stubDialog(tool, file, false);

    await clickElement(tool, '#emptyOpen');
    await tool.page.waitFor('window.designer.state().empty === false');

    // The canvas shows the app the seam answered - the file the server registered - as a boot
    // open would leave it.
    assert.equal(await tool.page.evaluate("document.querySelector('#emptyState') === null"), true);
    const state = await stateOf(tool);
    assert.equal(state.name, 'canvas_app.m');
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);

    // The ask went to the seam, once; the file opened this way counts as opened in this session.
    assert.equal(await tool.page.evaluate('window.__dialogCalls'), 1);
    assert.deepEqual(state.recents, ['canvas_app.m']);
});

test('a recent file can be opened again', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // The recents stand: startTool's own open went through the page's open path, which keeps
    // the files opened in this session.
    await openEmptyPage(tool, { keepRecents: true });
    assert.deepEqual((await stateOf(tool)).recents, ['canvas_app.m']);

    const recent = await tool.page.evaluate(`(() => {
        const button = document.querySelector('#emptyRecents .dlg-empty-recent');
        return button === null ? null : { name: button.textContent, id: button.dataset.id };
    })()`);
    assert.deepEqual(recent, { name: 'canvas_app.m', id: tool.id });

    // Choosing it opens it again through the server, by the id the server already registered -
    // no ask of the native dialog on the way.
    await countDialogCalls(tool);
    await clickElement(tool, '#emptyRecents .dlg-empty-recent');
    await tool.page.waitFor('window.designer.state().empty === false');

    const state = await stateOf(tool);
    assert.equal(state.name, 'canvas_app.m');
    assert.equal(state.dirty, false);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);
    assert.equal(await tool.page.evaluate('window.__dialogCalls'), 0);
    assert.equal(await tool.page.evaluate("document.querySelector('#emptyState') === null"), true);
});

test('a second dialog is not opened while one is live', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    const file = await registeredAnswer(tool);
    await stubDialog(tool, file, true);      // the ask stays live until the test releases it

    await clickElement(tool, '#emptyOpen');
    await clickElement(tool, '#emptyOpen');

    // One ask, and the empty state still stands: the second click was turned away.
    assert.equal(await tool.page.evaluate('window.__dialogCalls'), 1);
    assert.equal((await stateOf(tool)).empty, true);

    await tool.page.evaluate('window.__releaseDialog()');
    await tool.page.waitFor('window.designer.state().empty === false');
    const state = await stateOf(tool);
    assert.equal(state.name, 'canvas_app.m');
    assert.equal(state.dirty, false);
    assert.equal(await tool.page.evaluate('window.__dialogCalls'), 1);
});

// The one-time launcher handshake (the two reviews' P1 residual): the launcher prints
// /#token=…&file=…, and the page carries the fragment only through the first load - the pair
// moves into the tab's session storage and the fragment leaves the address bar and the
// history row. A fresh navigation in the same tab boots without any fragment and opens the
// file again out of the session storage; a context that never saw the fragment stands empty.
test('the launcher fragment is stripped after the first load', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // startTool booted through the launcher URL. After the load the fragment is gone from the
    // address bar, the session storage holds both values, and the file stands open as a
    // fragment boot leaves it.
    assert.equal(await tool.page.evaluate('location.hash'), '');
    assert.equal(await tool.page.evaluate("sessionStorage.getItem('designer-token')"), tool.token);
    assert.equal(await tool.page.evaluate("sessionStorage.getItem('designer-file')"), tool.id);
    const state = await stateOf(tool);
    assert.equal(state.name, 'canvas_app.m');
    assert.equal(state.empty, false);
    assert.deepEqual(rectOf(state, 'A'), A_RECT);

    // The harness's real reload path - a navigate, with the fresh-query marker the reopen
    // technique takes (an identical URL does not navigate at all). The URL navigated to is
    // the one the page reduced to: no fragment anywhere, so the boot's token can only come
    // from the session storage, and the file opens again - the API-backed action working
    // under that token.
    const stripped = await tool.page.evaluate('location.href');
    const sep = stripped.includes('?') ? '&' : '?';
    await tool.page.evaluate('window.__bootMark = 1');
    await tool.page.navigate(`${stripped}${sep}reload=1`);
    // The __bootMark sentinel keys the wait onto the new document: a stale sample of the old
    // page still has window.designer, and would prove nothing about this boot.
    await tool.page.waitFor("typeof window.designer !== 'undefined' && window.__bootMark === undefined");
    await tool.page.evaluate('window.designer.ready');
    assert.equal(await tool.page.evaluate('window.__bootMark'), undefined);
    assert.equal(await tool.page.evaluate('location.hash'), '');
    const reloaded = await stateOf(tool);
    assert.equal(reloaded.name, 'canvas_app.m');
    assert.equal(reloaded.empty, false);
    assert.deepEqual(rectOf(reloaded, 'A'), A_RECT);

    // A context that never saw the fragment - a fresh Edge, an empty session storage - on the
    // same stripped URL: the standing no-token behaviour, the empty state.
    const fresh = await launchEdge();
    t.after(() => fresh.close());
    await fresh.navigate(stripped);
    await fresh.waitFor("typeof window.designer !== 'undefined'");
    await fresh.evaluate('window.designer.ready');
    assert.equal(await fresh.evaluate("sessionStorage.getItem('designer-token')"), null);
    const emptyState = await fresh.evaluate('window.designer.state()');
    assert.equal(emptyState.empty, true);
    assert.equal(await fresh.evaluate('location.hash'), '');
});

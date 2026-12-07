// Gemini round-3 web fixes that need the real page (findings 23, 24 and the palette half
// of 26 - the app.mjs and enum lifecycle behaviors a Node harness cannot reach):
//   23  a failed open must not leave the journal offer's flag stuck: the sync of a later
//       file's edits must keep writing the journal
//   24  the enum list's document click listener is registered on EVERY open and taken down
//       on close - the reopened editor's closer still answers a redraw's sweep
//   26  while a palette tool is armed, a selection keeps the armed leaf's mark
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement, clickPoint, dragRect } from '../helpers/page.mjs';
import { sha256Hex, fixtureBytes } from '../helpers/env.mjs';
import { journalKey } from '../../src/web/journal.mjs';

const A_RECT = [350, 300, 80, 22];
const L_RECT = [40, 200, 100, 22];
const LEAF_MARK = `document.querySelector('[data-kind="uibutton"]').classList.contains('on')`;

// The enum fixture of the lifecycle pin: a label whose HorizontalAlignment is a plain
// editable enum row.
const ENUM_FIXTURE = `classdef enum_round3_app < matlab.apps.AppBase
    properties (Access = public)
        UIFigure
        L
    end
    methods (Access = public)
        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 400 300];
            app.L = uilabel(app.UIFigure);
            app.L.Position = [40 200 100 22];
            app.L.HorizontalAlignment = 'left';
            app.L.Text = 'L';
        end
    end
end
`;

// The dialog seam: the page's fetch, wrapped so a POST of /api/dialog is answered here.
async function stubDialog(tool, fileAnswer) {
    await tool.page.evaluate(`(() => {
        const file = ${JSON.stringify(fileAnswer)};
        const realFetch = window.fetch.bind(window);
        window.fetch = (route, options) => {
            if (route === '/api/dialog') {
                window.__stubDialogDone = false;
                const done = new Response(JSON.stringify({ path: '/stub/bad_app.m', file }), {
                    status: 200, headers: { 'Content-Type': 'application/json' } });
                return done.json().then((json) => {
                    window.__stubDialogDone = true;
                    return new Response(JSON.stringify(json), {
                        status: 200, headers: { 'Content-Type': 'application/json' } });
                });
            }
            return realFetch(route, options);
        };
        return true;
    })()`);
}

// The document click listener spy: counts the registrations and removals from here on.
async function spyDocumentClick(tool) {
    await tool.page.evaluate(`(() => {
        window.__docClickAdds = 0;
        window.__docClickRemoves = 0;
        const add = document.addEventListener.bind(document);
        const rem = document.removeEventListener.bind(document);
        document.addEventListener = (kind, fn, opts) => {
            if (kind === 'click') window.__docClickAdds += 1;
            return add(kind, fn, opts);
        };
        document.removeEventListener = (kind, fn, opts) => {
            if (kind === 'click') window.__docClickRemoves += 1;
            return rem(kind, fn, opts);
        };
        return true;
    })()`);
}

async function selectL(tool) {
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, [L_RECT[0] + L_RECT[2] / 2, L_RECT[1] + L_RECT[3] / 2]);
    await tool.page.waitFor('window.designer.state().selection.length === 1');
}

async function openList(tool) {
    await clickElement(tool, '#inspector [data-insp-editor="HorizontalAlignment"]');
    await tool.page.waitFor("document.querySelector('#inspector .dd-list') !== null");
}

test('an enum list reopened after a close still closes with a redraw', async (t) => {
    const filePath = await writeTempFile('enum_round3_app.m', ENUM_FIXTURE);
    const tool = await startTool({ filePath });
    t.after(() => tool.close());
    await selectL(tool);
    await spyDocumentClick(tool);

    await openList(tool);                                        // open: +1 add
    // a close that carries no announce: a click on the status bar - so the SAME editor's
    // wrap reopens below, which is the case the construction-time registration misses
    await clickElement(tool, '#statusMsg');
    await tool.page.waitFor("document.querySelector('#inspector .dd-list') === null");
    await openList(tool);                                        // the SAME editor reopens: +1 add

    // a redraw while the list stands: a Ctrl+wheel zoom step announces without a press
    // (a click outside would close the list itself, both ways), and the closers sweep
    // must take the reopened list's document listener down
    const root = await tool.page.box('#appRoot');
    const pointer = { x: root.x + 300, y: root.y + 200 };
    await tool.page.wheel(pointer.x, pointer.y, -120, { modifiers: ['ctrl'] });
    await tool.page.waitFor("document.querySelector('#inspector .dd-list') === null");

    const adds = await tool.page.evaluate('window.__docClickAdds');
    const removes = await tool.page.evaluate('window.__docClickRemoves');
    assert.equal(adds - removes, 0,
        `every document click listener came down (adds ${adds}, removes ${removes})`);
});

test('while a palette tool is armed a selection keeps the armed mark', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const root = await tool.page.box('#appRoot');

    // A selection stands first: a canvas press while armed would place, so the finding's
    // shape is arm-while-selected, then any announce with the selection still held.
    await clickPoint(tool, root, [A_RECT[0] + A_RECT[2] / 2, A_RECT[1] + A_RECT[3] / 2]);
    await tool.page.waitFor('window.designer.state().selection.length === 1');
    await clickElement(tool, '[data-kind="uibutton"]');          // the leaf arms
    assert.ok((await stateOf(tool)).status.includes('放置'), 'the tool is armed');
    assert.equal(await tool.page.evaluate(LEAF_MARK), true, 'the armed leaf carries the mark');

    // An announce that is no press: a Ctrl+wheel zoom step. The base subscribe took the
    // armed mark off whenever a selection stood; the armed tool keeps its mark now.
    const pointer = { x: root.x + 300, y: root.y + 200 };
    await tool.page.wheel(pointer.x, pointer.y, -120, { modifiers: ['ctrl'] });
    const zoomed = await stateOf(tool);
    assert.equal(zoomed.selection.length, 1, 'the selection stands');
    assert.ok(zoomed.status.includes('放置'), 'the tool is still armed behind the announce');
    assert.equal(await tool.page.evaluate(LEAF_MARK), true,
        'the announce with a selection did not clear the armed mark');

    // legal control: the disarm still takes the mark off
    await tool.page.key('Escape');
    assert.equal(await tool.page.evaluate(LEAF_MARK), false, 'the disarm takes the mark off');
});

test('a failed open does not stick the journal offer: later edits still journal', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    // A file whose bytes make session.open throw, with a journal seeded under its own key -
    // the flag the offer carries is set BEFORE the open runs.
    const badBytes = new TextEncoder().encode('classdef');
    const badSha = sha256Hex(badBytes).toLowerCase();
    const badKey = journalKey('/bad/bad_app.m', badSha);
    const badAnswer = {
        id: 'bad',
        name: 'bad_app.m',
        path: '/bad/bad_app.m',
        size: badBytes.length,
        sha256: badSha,
        bytes: Buffer.from(badBytes).toString('base64'),
    };
    // a non-empty record list, the shape journalOfOpen offers (an empty list is no offer)
    const seeded = JSON.stringify([{ kind: 'setProperty', control: 'A', prop: 'Text', value: "'z'" }]);
    await tool.page.evaluate(
        `localStorage.setItem(${JSON.stringify(badKey)}, ${JSON.stringify(seeded)})`);
    await stubDialog(tool, badAnswer);

    await clickElement(tool, '#btnOpen');                        // the open that throws
    // wait until the failed ask has fully run: the stub counted it, and a beat of real
    // time lets the throw's catch take its diagnostics and leave the flag as it stands
    await tool.page.waitFor('window.__stubDialogDone === true');
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(await tool.page.evaluate('window.designer.state().dirty'), false,
        'the failed open wrote nothing');

    // The page stands on the old file: an edit must journal it as always.
    const root = await tool.page.box('#appRoot');
    await dragRect(tool, root, A_RECT, 10, 10);
    const state = await stateOf(tool);
    assert.equal(state.dirty, true, 'the edit landed');

    const openedSha = sha256Hex(await fixtureBytes('canvas_app.m')).toLowerCase();
    const openedKey = journalKey(tool.filePath, openedSha);
    const journaled = await tool.page.evaluate(
        `localStorage.getItem(${JSON.stringify(openedKey)})`);
    assert.ok(journaled !== null,
        'the sync still writes the journal after a failed open stuck the offer flag');
});

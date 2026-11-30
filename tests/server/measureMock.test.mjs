// The measurer (Task 8): measureMock spawns headless Edge itself, loads an annotated mock, and
// answers one rect table per declared state. The mock here is the test's own, written into the
// test's temp folder (never the corpus): two pages switched by the mock's own URL-hash convention,
// a full-viewport element, an element beyond the fold, a bordered panel, and the contract's
// attributes.
//
// The numbers pin the viewport compensation the html2matlab spike measured for this machine's
// headless Edge (Edge 158, 2026-11-25): under --window-size of WxH the page lays out at
// (W-24)x(H-92). The measurer asks for (W+24)x(H+92) - here 824x692 - when it wants an 800x600
// layout, and verifies the page reports exactly that. #fill fills the root, whose outer box is the
// whole layout viewport and whose 1px border puts the content box at (1,1), so its rect proves the
// layout was exactly 800x600: without the compensation the same spawn would lay out 776x508 and
// the rect would read [0, 0, 774, 506].
//
// Every rect is a true DOCUMENT rect: getBoundingClientRect plus the window's scroll offsets,
// relative to the root's content box, y down. The cal page scrolls itself 90px, so a viewport
// rect would read 90px high - the table must not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { measureMock } from '../../src/server/measureMock.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';

// The tiny annotated mock. .win is the root (data-m-root) and fills the layout viewport; the two
// pages open and close on the hash; #beyond sits below the 600px fold and makes the document
// scrollable in BOTH states (the scrollbars are hidden so the layout keeps its full width).
const MOCK = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<title>mini mock</title>',
    '<style>',
    '    html { scrollbar-width: none; }',
    '    ::-webkit-scrollbar { width: 0; height: 0; }',
    '    html, body { margin: 0; }',
    '    .win { position: relative; width: 100vw; height: 100vh; box-sizing: border-box;',
    '           border: 1px solid #000; }',
    '    .page { position: absolute; inset: 0; display: none; }',
    '    .page.open { display: block; }',
    '    #fill { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }',
    '    #beyond { position: absolute; left: 20px; top: 650px; width: 120px; height: 40px; }',
    '    #mainOnly { position: absolute; left: 30px; top: 70px; width: 90px; height: 28px; }',
    '    #mainField { position: absolute; left: 150px; top: 70px; width: 100px; height: 24px; }',
    '    #mainRadio { position: absolute; left: 150px; top: 110px; width: 80px; height: 18px; }',
    '    #joined { position: absolute; left: 250px; top: 150px; width: 10px; height: 10px; }',
    '    #joinA { position: absolute; left: 300px; top: 160px; width: 40px; height: 16px; }',
    '    #joinB { position: absolute; left: 200px; top: 120px; width: 30px; height: 16px; }',
    '    .panel { position: absolute; left: 50px; top: 40px; width: 200px; height: 100px;',
    '              box-sizing: border-box; border: 3px solid #000; }',
    '    #calBtn { position: absolute; left: 0; top: 0; width: 60px; height: 24px; }',
    '    #calOnly { position: absolute; left: 10px; top: 10px; width: 80px; height: 20px; }',
    '</style>',
    '<script>',
    '    // The mock\'s own hash convention: the hash names the page the mock shows.',
    '    function show() {',
    '        var name = (location.hash || \'#main\').slice(1);',
    '        var cap = name.charAt(0).toUpperCase() + name.slice(1);',
    '        var pages = document.querySelectorAll(\'.page\');',
    '        for (var i = 0; i < pages.length; i += 1) { pages[i].classList.remove(\'open\'); }',
    '        var page = document.getElementById(\'page\' + cap);',
    '        if (page !== null) { page.classList.add(\'open\'); }',
    '        window.scrollTo(0, name === \'cal\' ? 90 : 0);',
    '    }',
    '    window.addEventListener(\'hashchange\', show);',
    '    document.addEventListener(\'DOMContentLoaded\', show);',
    '</script>',
    '</head>',
    '<body>',
    '<div class="win" data-m-root>',
    '    <div id="fill" data-m-type="uiaxes" data-m-name="FillAxes"></div>',
    '    <div id="gone" data-m-type="uibutton" data-m-name="GoneButton" style="display:none"></div>',
    '    <div id="beyond" data-m-type="uitextarea" data-m-name="BeyondArea"></div>',
    '    <div id="pageMain" class="page" data-m-type="uitab" data-m-name="MainTab" data-m-title="Main">',
    '        <div id="mainOnly" data-m-type="uibutton" data-m-name="MainButton"></div>',
    '        <div id="mainField" data-m-type="uieditfield" data-m-variant="numeric" data-m-name="MainField" data-m-value="42"></div>',
    '        <div id="mainRadio" data-m-type="uiradiobutton" data-m-group="MethodGroup" data-m-name="MainRadio" data-m-checked="1"></div>',
    '        <div id="joined" data-m-type="uilabel" data-m-name="JoinedLabel" data-m-join="#joinA,#joinB"></div>',
    '        <span id="joinA"></span>',
    '        <span id="joinB"></span>',
    '    </div>',
    '    <div id="pageCal" class="page" data-m-type="uitab" data-m-name="CalTab" data-m-title="Cal">',
    '        <div id="calPanel" class="panel" data-m-type="uipanel" data-m-name="CalPanel" data-m-title="Calibration">',
    '            <div id="calBtn" data-m-type="uibutton" data-m-name="CalButton"></div>',
    '        </div>',
    '        <div id="calOnly" data-m-type="uilabel" data-m-name="CalLabel" data-m-box="root"></div>',
    '    </div>',
    '</div>',
    '</body>',
    '</html>',
    '',
].join('\n');

// Every mapped element, in document order, in both tables; a page's own element is rendered only
// while its page is open.
const ORDER = ['uiaxes', 'uibutton', 'uitextarea', 'uitab', 'uibutton', 'uieditfield',
    'uiradiobutton', 'uilabel', 'uitab', 'uipanel', 'uibutton', 'uilabel'];

test('measureMock answers one rect table per declared state, in true document coordinates', async (t) => {
    const { folder, cleanup } = await makeTempFolder('measure-mock-');
    t.after(cleanup);
    const mock = path.join(folder, 'mini_mock.html');
    await fs.writeFile(mock, MOCK, 'utf8');

    const { states } = await measureMock(mock, ['main', 'cal'], { width: 800, height: 600 });
    const main = states.main;
    const cal = states.cal;
    const byName = (table, name) => table.find((entry) => entry.name === name) ?? null;

    assert.deepEqual(Object.keys(states), ['main', 'cal']);
    assert.deepEqual(main.map((entry) => entry.type), ORDER);
    assert.deepEqual(cal.map((entry) => entry.type), ORDER);

    // The compensation pinned numerically: the spawn asked --window-size=824,692 for an 800x600
    // layout; the root's content box is 800x600 less its 1px border, and #fill fills it.
    assert.deepEqual(byName(main, 'FillAxes').rect, [0, 0, 798, 598]);
    assert.deepEqual(byName(cal, 'FillAxes').rect, [0, 0, 798, 598]);

    // The beyond-the-fold element keeps its true document rect - no clamp to the 600px viewport -
    // in both states, although the cal page has scrolled itself 90px by then.
    assert.deepEqual(byName(main, 'BeyondArea').rect, [20, 650, 120, 40]);
    assert.deepEqual(byName(cal, 'BeyondArea').rect, [20, 650, 120, 40]);

    // The hashes actually switched the pages: a per-page element is rendered only in its own
    // state's table, and reads [0, 0, 0, 0] in the other's.
    assert.deepEqual(byName(main, 'MainButton').rect, [30, 70, 90, 28]);
    assert.deepEqual(byName(cal, 'MainButton').rect, [0, 0, 0, 0]);
    assert.deepEqual(byName(main, 'CalLabel').rect, [0, 0, 0, 0]);
    // data-m-box="root" shapes the rect from the box it names - the root's content box
    // [0, 0, 798, 598] - not from the element's own layout, which is [10, 10, 80, 20] here; the
    // named box also outranks the page's 90px scroll. Unrendered (the main state above) is still
    // the zero rect: the unrendered rule outranks the box rule.
    assert.deepEqual(byName(cal, 'CalLabel').rect, [0, 0, 798, 598]);

    // The cal page is scrolled 90px: the rects are document rects, not the scrolled viewport's.
    assert.deepEqual(byName(cal, 'CalPanel').rect, [50, 40, 200, 100]);
    // Inside the 3px-bordered panel the button's true laid-out rect, in root coordinates.
    assert.deepEqual(byName(cal, 'CalButton').rect, [53, 43, 60, 24]);

    // The label-joining rule of the contract: the label's rect is its own unioned with every
    // listed selector's rendered rect - here the bounds of the label and the two unmapped spans
    // (min left 200, min top 120, max right 340, max bottom 176). The spans themselves map to
    // nothing and are in no table.
    assert.deepEqual(byName(main, 'JoinedLabel').rect, [200, 120, 140, 56]);

    // An entry is exactly the annotation contract's fields, nothing more; the unrendered element
    // is present with the zero rect.
    assert.deepEqual(byName(main, 'MainField'),
        { type: 'uieditfield', name: 'MainField', variant: 'numeric', value: '42', rect: [150, 70, 100, 24] });
    assert.deepEqual(byName(main, 'MainRadio'),
        { type: 'uiradiobutton', name: 'MainRadio', group: 'MethodGroup', value: '1', rect: [150, 110, 80, 18] });
    assert.deepEqual(byName(main, 'GoneButton'),
        { type: 'uibutton', name: 'GoneButton', rect: [0, 0, 0, 0] });
    assert.deepEqual(byName(main, 'MainTab'),
        { type: 'uitab', name: 'MainTab', title: 'Main', rect: [0, 0, 798, 598] });
    assert.deepEqual(byName(main, 'CalTab'),
        { type: 'uitab', name: 'CalTab', title: 'Cal', rect: [0, 0, 0, 0] });
    assert.deepEqual(byName(cal, 'CalTab'),
        { type: 'uitab', name: 'CalTab', title: 'Cal', rect: [0, 0, 798, 598] });
});

test('the measurer pins Chromium CDP to loopback', async () => {
    const src = await fs.readFile(new URL('../../src/server/measureMock.mjs', import.meta.url), 'utf8');
    assert.match(src, /--remote-debugging-address=127\.0\.0\.1/);
});

test('measureMock refuses a mock that declares no root, and a state list that is empty', async (t) => {
    const { folder, cleanup } = await makeTempFolder('measure-mock-noroot-');
    t.after(cleanup);
    const mock = path.join(folder, 'no_root.html');
    await fs.writeFile(mock, '<!doctype html><html><body><p>no data-m-root here</p></body></html>', 'utf8');

    // The empty list is refused before anything is spawned.
    await assert.rejects(measureMock(mock, []), /state/);
    // The missing root is read in the page and fails the run with its words.
    await assert.rejects(measureMock(mock, ['main']), /data-m-root/);
});

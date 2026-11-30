// The toolbar's 导入 mock (Task 10, spec 9.13's second amendment): beside 新建 and 打开, the
// dialog's import mode, the POST /api/import route and the transient generation report. The
// real routes run through the stand-in dialog script (the technique of new.test.mjs); the mock
// is the test's own, written into the tool's temp folder (never the corpus), and the native
// dialog is never opened. The route's measurement spawns the tool's own headless Edge, the way
// tests/server/measureMock.test.mjs does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool } from '../helpers/tool.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';

// The stand-in dialog script (tests/helpers/dialog-stub.ps1): the server starts it the way it
// starts the real one, with the mode as the first argument. The import mode answers the path
// DESIGNER_DIALOG_STUB_IMPORT_PATH names - nothing at all when it is unset, the cancelled
// dialog's word.
const DIALOG_STUB = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'helpers', 'dialog-stub.ps1');

// The single-page mock: no uitab, so the route derives the one state whose name is empty (the
// no-hash full load). Every mapped element carries its own absolute position, the way
// measureMock's own tiny mock does; the gauge's data-m-type is outside the contract's mapped
// vocabulary and the hidden button renders in no state, so the report has one entry of each to
// name.
const INV_MOCK = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<title>import mock</title>',
    '<style>',
    '    html { scrollbar-width: none; }',
    '    ::-webkit-scrollbar { width: 0; height: 0; }',
    '    html, body { margin: 0; }',
    '    .win { position: relative; width: 100vw; height: 100vh; box-sizing: border-box;',
    '           border: 1px solid #000; }',
    '    .el { position: absolute; }',
    '</style>',
    '</head>',
    '<body>',
    '<div class="win" data-m-root>',
    '    <div class="el" data-m-type="uitabgroup" data-m-name="TabGroup" data-m-box="root"',
    '         style="left:0;top:0;width:100%;height:100%"></div>',
    '    <div class="el" data-m-type="uibutton" data-m-name="MockButton"',
    '         style="left:40px;top:60px;width:90px;height:28px"></div>',
    '    <div class="el" data-m-type="uieditfield" data-m-variant="text" data-m-name="MockField"',
    '         style="left:150px;top:60px;width:120px;height:24px"></div>',
    '    <div class="el" data-m-type="uilabel" data-m-name="MockLabel"',
    '         style="left:40px;top:110px;width:80px;height:18px"></div>',
    '    <div class="el" data-m-type="uigauge" data-m-name="Gauge"',
    '         style="left:40px;top:150px;width:60px;height:60px"></div>',
    '    <div class="el" data-m-type="uibutton" data-m-name="GoneButton" style="display:none"></div>',
    '</div>',
    '</body>',
    '</html>',
    '',
].join('\n');

// The two-page mock: its own hash convention with a page element per tab, whose ids are the
// data-m-name values - so the states the route derives from the uitab names navigate the same
// pages an explicit list names.
const TAB_MOCK = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<title>tab mock</title>',
    '<style>',
    '    html { scrollbar-width: none; }',
    '    ::-webkit-scrollbar { width: 0; height: 0; }',
    '    html, body { margin: 0; }',
    '    .win { position: relative; width: 100vw; height: 100vh; box-sizing: border-box;',
    '           border: 1px solid #000; }',
    '    .page { position: absolute; inset: 0; display: none; }',
    '    .page.open { display: block; }',
    '    .el { position: absolute; }',
    '</style>',
    '<script>',
    '    function show() {',
    '        var name = (location.hash || \'#MainTab\').slice(1);',
    '        var pages = document.querySelectorAll(\'.page\');',
    '        for (var i = 0; i < pages.length; i += 1) { pages[i].classList.remove(\'open\'); }',
    '        var page = document.getElementById(\'page\' + name);',
    '        if (page !== null) { page.classList.add(\'open\'); }',
    '    }',
    '    window.addEventListener(\'hashchange\', show);',
    '    document.addEventListener(\'DOMContentLoaded\', show);',
    '</script>',
    '</head>',
    '<body>',
    '<div class="win" data-m-root>',
    '    <div data-m-type="uitabgroup" data-m-name="TabGroup" data-m-box="root"',
    '         style="position:absolute;left:0;top:0;width:100%;height:100%"></div>',
    '    <div id="pageMainTab" class="page" data-m-type="uitab" data-m-name="MainTab" data-m-title="Main">',
    '        <div class="el" data-m-type="uibutton" data-m-name="MainButton"',
    '             style="left:30px;top:70px;width:90px;height:28px"></div>',
    '    </div>',
    '    <div id="pageCalTab" class="page" data-m-type="uitab" data-m-name="CalTab" data-m-title="Cal">',
    '        <div class="el" data-m-type="uilabel" data-m-name="CalLabel"',
    '             style="left:50px;top:90px;width:80px;height:18px"></div>',
    '    </div>',
    '</div>',
    '</body>',
    '</html>',
    '',
].join('\n');

// The corpus pair (Task 11, V1's determinism): the committed annotated mock and its golden .m,
// produced by the tool itself. The import never imports in place - the route writes beside the
// mock, and the corpus under tests/fixtures/** is frozen - so each run copies the mock to a
// fresh temp folder first.
const CORPUS_MOCK = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'fixtures', 'import-mock', 'annotated.html');
const CORPUS_GOLDEN = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'fixtures', 'import-mock', 'expected.m');

// The corpus mock's declared hidden set: the elements rendered in no state, which the report
// must name - exactly these, nothing guessed.
const CORPUS_HIDDEN = [{ name: 'DraftPanel', type: 'uipanel' }];

// The corpus app's controls in creation order: the figure, the mapped corpus elements, the
// auto-named scrollarea, label row, radio group and its members (the 7.4 rules at work).
const CORPUS_CONTROLS = [
    'UIFigure', 'TabGroup', 'ShowTab', 'SideBar', 'ParamsPanel', 'RunButton', 'SampleField',
    'ThresholdField', 'ViewSlider', 'ViewAxes', 'LogArea', 'CalTab', 'Panel', 'Label', 'Label_2',
    'Label_3', 'SourceDropDown', 'MethodGroup', 'RadioButton', 'RadioButton_2', 'RadioButton_3',
    'CalCheckBox', 'CalButton',
];

// A direct call of the route from Node: the token in the header, no Origin. The path the
// import writes beside comes from a one-shot ticket the import-mode dialog issued, not from
// a free mockPath in the body.
async function importRoute(tool, body) {
    const answer = await fetch(`${tool.origin}/api/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': tool.token },
        body: JSON.stringify(body),
    });
    return { status: answer.status, body: await answer.json() };
}

async function importTicket(t, tool, mockPath) {
    process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH = mockPath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH; });
    const answer = await fetch(`${tool.origin}/api/dialog`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-designer-token': tool.token },
        body: JSON.stringify({ mode: 'import' }),
    });
    assert.equal(answer.status, 200);
    const body = await answer.json();
    assert.equal(body.path, mockPath);
    assert.equal(typeof body.ticket, 'string');
    return body.ticket;
}

test('the toolbar 导入 mock writes the app beside the mock, opens it and shows the report', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const mockPath = path.join(tool.folder, 'InvMock.html');
    await fs.writeFile(mockPath, INV_MOCK, 'utf8');
    const mockBefore = await fs.readFile(mockPath);

    process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH = mockPath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH; });

    await clickElement(tool, '#btnImport');
    await tool.page.waitFor("window.designer.state().name === 'InvMock.m'");

    // The generated app is open: the tree carries the mapped controls, the file leads the
    // session's recent list, nothing counts as an edit.
    const state = await stateOf(tool);
    assert.equal(state.empty, false);
    assert.deepEqual(state.controls.map((control) => control.name),
        ['UIFigure', 'TabGroup', 'MockButton', 'MockField', 'MockLabel']);
    assert.equal(state.dirty, false);
    assert.equal(state.recents[0], 'InvMock.m');

    // The written file: the class the mock's stem names, with the mapped controls - neither the
    // skipped nor the unmapped element is one.
    const written = await fs.readFile(path.join(tool.folder, 'InvMock.m'));
    const model = parseComponents(readAppSource(new Uint8Array(written), 'InvMock.m'));
    assert.equal(model.src.className, 'InvMock');
    assert.deepEqual(model.controls.map((control) => control.name),
        ['UIFigure', 'TabGroup', 'MockButton', 'MockField', 'MockLabel']);

    // The mock stands byte-identical, and the folder gained only the app: the report is kept
    // nowhere, no file beside the mock or the app.
    assert.deepEqual([...(await fs.readFile(mockPath))], [...mockBefore]);
    assert.deepEqual((await fs.readdir(tool.folder)).sort(),
        ['InvMock.html', 'InvMock.m', 'canvas_app.m']);

    // The transient report: the counts and the two named elements. Esc takes it down.
    await tool.page.waitFor("document.querySelector('#dlgImport') !== null");
    const reportText = await tool.page.text('#dlgImport');
    assert.ok(reportText.includes('已映射 5 个控件'), reportText);
    assert.ok(reportText.includes('已跳过 1 个元素'), reportText);
    assert.ok(reportText.includes('未映射 1 个元素'), reportText);
    assert.ok(reportText.includes('GoneButton：在每个状态中都未显示'), reportText);
    assert.ok(reportText.includes('Gauge：data-m-type 不在映射词表内'), reportText);
    await tool.page.key('Escape');
    await tool.page.waitFor("document.querySelector('#dlgImport') === null");
});

test('a cancelled import dialog writes nothing', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    // The stand-in runs with the import variable unset, so the dialog round trip answers 取消.
    // The pass-through counter waits for the round trip's own completion instead of a clock.
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        window.__dialogDone = 0;
        window.fetch = (route, options) => {
            const call = realFetch(route, options);
            if (String(route).includes('/api/dialog')) {
                call.then(() => { window.__dialogDone += 1; }, () => {});
            }
            return call;
        };
        return true;
    })()`);
    const before = await fs.readFile(tool.filePath);

    await clickElement(tool, '#btnImport');
    await tool.page.waitFor('window.__dialogDone >= 1');

    assert.equal((await stateOf(tool)).name, 'canvas_app.m');
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgImport') === null"), true);
    assert.deepEqual(await fs.readdir(tool.folder), ['canvas_app.m']);
    assert.deepEqual([...(await fs.readFile(tool.filePath))], [...before]);
});

test('an existing target name is refused outright, the original byte-identical', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const mockPath = path.join(tool.folder, 'InvMock.html');
    await fs.writeFile(mockPath, INV_MOCK, 'utf8');
    const original = 'classdef InvMock\n% the original bytes, never touched\n';
    const target = path.join(tool.folder, 'InvMock.m');
    await fs.writeFile(target, original, 'utf8');

    process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH = mockPath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_IMPORT_PATH; });

    await clickElement(tool, '#btnImport');
    await tool.page.waitFor("document.querySelector('#diag').textContent.includes('文件已存在，没有写入')");

    assert.equal((await stateOf(tool)).name, 'canvas_app.m');
    assert.equal(await fs.readFile(target, 'utf8'), original);
    assert.equal(await tool.page.evaluate("document.querySelector('#dlgImport') === null"), true);
});

test('the import route refuses a bad call shape before it touches anything', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    const call = async (raw) => {
        const answer = await fetch(`${tool.origin}/api/import`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-designer-token': tool.token },
            body: raw,
        });
        return { status: answer.status, body: await answer.json() };
    };

    let r = await call('not json');
    assert.deepEqual([r.status, r.body.code], [400, 'BadRequest']);
    r = await call(JSON.stringify({}));
    assert.deepEqual([r.status, r.body.code], [400, 'NoTicket']);
    r = await call(JSON.stringify({ mockPath: 'InvMock.html' }));
    assert.deepEqual([r.status, r.body.code], [400, 'NoTicket']);
    const gone = path.join(tool.folder, 'gone.html');
    r = await importRoute(tool, { ticket: await importTicket(t, tool, gone) });
    assert.deepEqual([r.status, r.body.path, r.body.error.code], [200, null, 'ImportFailed']);
    assert.ok(r.body.error.message.length > 0);
    r = await importRoute(tool, { ticket: await importTicket(t, tool, tool.filePath) });
    assert.deepEqual([r.status, r.body.path, r.body.error.code], [200, null, 'ImportFailed']);
    r = await importRoute(tool, { mockPath: tool.filePath, states: 'MainTab' });
    assert.deepEqual([r.status, r.body.code], [400, 'BadRequest']);
    r = await importRoute(tool, { mockPath: tool.filePath, states: [] });
    assert.deepEqual([r.status, r.body.code], [400, 'BadRequest']);
    assert.deepEqual(await fs.readdir(tool.folder), ['canvas_app.m']);
});

test('the route honors explicit states and answers the generation report', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const mockPath = path.join(tool.folder, 'TabMock.html');
    await fs.writeFile(mockPath, TAB_MOCK, 'utf8');

    const r = await importRoute(tool, {
        ticket: await importTicket(t, tool, mockPath),
        states: ['MainTab', 'CalTab'],
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.path, path.join(tool.folder, 'TabMock.m'));
    assert.equal(r.body.file.name, 'TabMock.m');
    assert.equal(typeof r.body.file.id, 'string');      // registered the way an open registers
    assert.deepEqual(r.body.report.states, ['MainTab', 'CalTab']);
    assert.deepEqual(r.body.report.mapped,
        { uifigure: 1, uitabgroup: 1, uitab: 2, uibutton: 1, uilabel: 1 });
    assert.deepEqual(r.body.report.skipped, []);
    assert.deepEqual(r.body.report.unmapped, []);

    const written = await fs.readFile(r.body.path);
    const model = parseComponents(readAppSource(new Uint8Array(written), 'TabMock.m'));
    assert.deepEqual(model.controls.map((control) => control.name),
        ['UIFigure', 'TabGroup', 'MainTab', 'MainButton', 'CalTab', 'CalLabel']);
});

test('without states the route derives them from the mock\'s own uitab names', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const { folder, cleanup } = await makeTempFolder('import-mock-');
    t.after(cleanup);
    const mockPath = path.join(folder, 'TabMock.html');
    await fs.writeFile(mockPath, TAB_MOCK, 'utf8');

    const r = await importRoute(tool, { ticket: await importTicket(t, tool, mockPath) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.report.states, ['MainTab', 'CalTab']);

    const written = await fs.readFile(r.body.path);
    const model = parseComponents(readAppSource(new Uint8Array(written), 'TabMock.m'));
    assert.deepEqual(model.controls.map((control) => control.name),
        ['UIFigure', 'TabGroup', 'MainTab', 'MainButton', 'CalTab', 'CalLabel']);
});

test('the corpus mock imports byte-identical to its committed golden', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const { folder, cleanup } = await makeTempFolder('corpus-import-');
    t.after(cleanup);
    const mockPath = path.join(folder, 'annotated.html');
    const mockBytes = await fs.readFile(CORPUS_MOCK);
    await fs.writeFile(mockPath, mockBytes);

    const r = await importRoute(tool, { ticket: await importTicket(t, tool, mockPath) });
    assert.equal(r.status, 200);
    assert.equal(r.body.path, path.join(folder, 'annotated.m'));

    // the report: the states the mock's own tab names declare, the mapped tally, the skips -
    // exactly the declared hidden set, named - and nothing unmapped (D10: a clean interface).
    assert.deepEqual(r.body.report.states, ['ShowTab', 'CalTab']);
    assert.deepEqual(r.body.report.mapped, {
        uifigure: 1, uitabgroup: 1, uitab: 2, uilabel: 4, uipanel: 2, uibutton: 2,
        uidropdown: 1, uibuttongroup: 1, uiradiobutton: 3, uicheckbox: 1,
        uislider: 1, uitextarea: 1, uiaxes: 1, uieditfield: 2,
    });
    assert.deepEqual(r.body.report.skipped,
        CORPUS_HIDDEN.map((hidden) => ({ ...hidden, reason: 'hidden in every declared state' })));
    assert.deepEqual(r.body.report.unmapped, []);

    // V1: the file is byte-identical to the committed golden, and the mock stood read-only.
    const written = await fs.readFile(r.body.path);
    assert.deepEqual([...written], [...(await fs.readFile(CORPUS_GOLDEN))]);
    assert.deepEqual([...(await fs.readFile(mockPath))], [...mockBytes]);

    // the golden re-reads through the whole stack to the corpus controls
    const model = parseComponents(readAppSource(new Uint8Array(written), 'annotated.m'));
    assert.equal(model.problems.length, 0, JSON.stringify(model.problems));
    assert.deepEqual(model.controls.map((control) => control.name), CORPUS_CONTROLS);
});

test('the corpus mock imports twice to byte-identical files', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());
    const golden = [...(await fs.readFile(CORPUS_GOLDEN))];
    const runs = [];
    for (let run = 0; run < 2; run += 1) {
        const { folder, cleanup } = await makeTempFolder('corpus-twice-');
        t.after(cleanup);
        const mockPath = path.join(folder, 'annotated.html');
        await fs.writeFile(mockPath, await fs.readFile(CORPUS_MOCK));
        const r = await importRoute(tool, { ticket: await importTicket(t, tool, mockPath) });
        assert.equal(r.status, 200);
        runs.push([...(await fs.readFile(r.body.path))]);
    }

    // each run measured with its own headless Edge navigation and generated from its own
    // tables: the two files are byte-identical to each other and to the committed golden.
    assert.deepEqual(runs[0], runs[1]);
    assert.deepEqual(runs[0], golden);
});

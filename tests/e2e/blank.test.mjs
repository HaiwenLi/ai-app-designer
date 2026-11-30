// A blank app (Task 38, the shelved design's 7.7): the empty state's 新建空白应用 beside 打开,
// the New flow through the server's dialog save mode and POST /api/new, placing every leaf on
// the figure-only template, and Decision N - the first callback of a class lands right before
// its close-request function, and the two impossible cases refuse at the press. The harness's
// stub answers the dialog ask; the native dialog is never opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement, clickPoint, linesOf, waitForSaveDialog } from '../helpers/page.mjs';
import { blankAppTemplate, blankAppBytes } from '../../src/core/blankTemplate.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { positionOf } from '../../src/core/rectsOf.mjs';

// The stand-in dialog script (tests/helpers/dialog-stub.ps1): the REAL /api/dialog route runs
// and answers the path the environment variable names. It never shows anything.
const DIALOG_STUB = path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'helpers', 'dialog-stub.ps1');

// A page with no file: a fresh marker goes into the QUERY, not the hash - a hash-only change is
// a same-document navigation that never reopens the page (the technique of the open test).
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

// The page's fetch, wrapped so that the asks of /api/dialog and /api/new are counted. Every
// route goes through to the server: the stand-in dialog script answers ANSWERPATH (so the
// ticket /api/new will accept is minted there), and a test can see whether the writer was
// reached. The native dialog is never opened.
async function stubDialog(tool, answerPath, t) {
    process.env.DESIGNER_DIALOG_STUB_PATH = answerPath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        window.__dialogCalls = 0;
        window.__newCalls = 0;
        window.fetch = (route, options) => {
            if (route === '/api/dialog') window.__dialogCalls += 1;
            if (route === '/api/new') window.__newCalls += 1;
            return realFetch(route, options);
        };
        return true;
    })()`);
}

// The click on the empty state's 新建空白应用, through the empty state's own button.
async function clickNew(tool) {
    await clickElement(tool, '#emptyNew');
}

// The error the refusal left in the empty state's centred box.
async function emptyError(tool) {
    await tool.page.waitFor("document.querySelector('#emptyError') !== null");
    return tool.page.text('#emptyError');
}

// A point inside the 640 x 480 root that keeps GROWN (20 px) clear of every placed rect. The
// placed rects are the page's own rows, in the file's frame, y up.
function freePoint(placed) {
    const grown = placed.map((rect) => ({
        x0: rect[0] - 20, y0: rect[1] - 20,
        x1: rect[0] + rect[2] + 20, y1: rect[1] + rect[3] + 20,
    }));
    for (let y = 440; y >= 60; y -= 20) {
        for (let x = 60; x <= 560; x += 20) {
            if (grown.every((rect) => x < rect.x0 || x > rect.x1 || y < rect.y0 || y > rect.y1)) {
                return [x, y];
            }
        }
    }
    return null;
}

// Selects TREE in the tree and presses the inspector's callback button whose title is the
// method name. Answers what the field shows after the press.
async function pressAddCallback(tool, tree, method) {
    await tool.page.evaluate(`(() => {
        document.querySelector('[data-tree=${JSON.stringify(tree)}]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    return tool.page.evaluate(`(() => {
        const btn = [...document.querySelectorAll('#inspector button')]
            .find((el) => el.title === ${JSON.stringify(method)});
        if (!btn) return { pressed: false, msg: 'no button' };
        btn.click();
        const note = document.querySelector('#inspector .inote.err');
        return { pressed: true, msg: note === null ? '' : note.textContent };
    })()`);
}

// The leaves of the first slices that this blank round trip places (their PLACEABLE rows are
// pinned by committed fixtures; the amendment kinds' round trips live in place.test.mjs):
// the selector that arms each, the kind it places, the creation arg that names a variant when
// there is one, and the text property the placement writes when there is one.
const LEAVES = [
    { selector: '[data-kind="uibutton"]', kind: 'uibutton', variant: 'push', arg: null,
        textProp: 'Text', textValue: "'Button'" },
    { selector: '[data-kind="uibutton"][data-variant="state"]', kind: 'uibutton',
        variant: 'state', arg: 'state', textProp: 'Text', textValue: "'State Button'" },
    { selector: '[data-kind="uilabel"]', kind: 'uilabel', variant: '', arg: null,
        textProp: 'Text', textValue: "'Label'" },
    { selector: '[data-kind="uieditfield"][data-variant="text"]', kind: 'uieditfield',
        variant: 'text', arg: null, textProp: '', textValue: '' },
    { selector: '[data-kind="uieditfield"][data-variant="numeric"]', kind: 'uieditfield',
        variant: 'numeric', arg: 'numeric', textProp: '', textValue: '' },
    { selector: '[data-kind="uidropdown"]', kind: 'uidropdown', variant: '', arg: null,
        textProp: '', textValue: '' },
    { selector: '[data-kind="uicheckbox"]', kind: 'uicheckbox', variant: '', arg: null,
        textProp: 'Text', textValue: "'CheckBox'" },
    { selector: '[data-kind="uitextarea"]', kind: 'uitextarea', variant: '', arg: null,
        textProp: '', textValue: '' },
    { selector: '[data-kind="uipanel"]', kind: 'uipanel', variant: '', arg: null,
        textProp: '', textValue: '' },
    { selector: '[data-kind="uitabgroup"]', kind: 'uitabgroup', variant: '', arg: null,
        textProp: '', textValue: '' },
    { selector: '[data-kind="uiaxes"]', kind: 'uiaxes', variant: '', arg: null,
        textProp: '', textValue: '' },
];

test('the empty state holds 新建空白应用 beside 打开', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    assert.equal(await tool.page.evaluate("document.querySelector('#emptyNew') !== null"), true);
    assert.equal(await tool.page.text('#emptyNew'), '新建空白应用');

    // The two buttons stand on one row of the box, the new one at the left of 打开.
    const fresh = await tool.page.box('#emptyNew');
    const open = await tool.page.box('#emptyOpen');
    assert.equal(fresh.y, open.y);
    assert.ok(fresh.x < open.x, 'the new button stands at the left of 打开');
    assert.equal((await stateOf(tool)).empty, true);
});

test('New writes the template and opens it', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    const fresh = path.join(tool.folder, 'Blank1.m');
    await stubDialog(tool, fresh, t);

    await clickNew(tool);
    await tool.page.waitFor('window.designer.state().empty === false');

    // The file exists on disk with the template's bytes, and nothing else was written.
    const written = await readFile(fresh);
    assert.deepEqual([...written], [...blankAppBytes('Blank1')]);

    // The page opened it: the tree shows one control, the figure, and the status bar names it.
    assert.equal(await tool.page.evaluate("document.querySelector('#emptyState') === null"), true);
    const state = await stateOf(tool);
    assert.equal(state.name, 'Blank1.m');
    assert.equal(state.controls.length, 1);
    assert.equal(state.controls[0].name, 'UIFigure');
    assert.equal(state.controls[0].type, 'uifigure');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('[data-tree=\"UIFigure\"]') !== null"), true);
    assert.deepEqual(state.recents, ['Blank1.m']);

    // One ask of the dialog seam, one call of the writer.
    assert.equal(await tool.page.evaluate('window.__dialogCalls'), 1);
    assert.equal(await tool.page.evaluate('window.__newCalls'), 1);
});

test('New refuses a name that exists', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    await stubDialog(tool, tool.filePath, t);        // the open fixture's copy: already on disk
    const before = await readFile(tool.filePath);

    await clickNew(tool);
    const message = await emptyError(tool);

    assert.equal(message, '文件已存在，没有写入');
    assert.ok((await stateOf(tool)).diagnostics.includes('文件已存在，没有写入'),
        'the refusal reaches the diagnostics');
    assert.equal((await stateOf(tool)).empty, true, 'the empty state still stands');
    assert.deepEqual([...(await readFile(tool.filePath))], [...before],
        'the file on disk is byte-identical');
    assert.equal(await tool.page.evaluate('window.__newCalls'), 1,
        'the writer was reached, and refused there');
});

test('New refuses a base name that is not a legal MATLAB identifier', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    const spaced = path.join(tool.folder, 'my app.m');
    await stubDialog(tool, spaced, t);

    await clickNew(tool);
    const message = await emptyError(tool);

    assert.equal(message, '文件名须是合法的 MATLAB 类名');
    assert.ok((await stateOf(tool)).diagnostics.includes('文件名须是合法的 MATLAB 类名'),
        'the refusal reaches the diagnostics');
    await assert.rejects(access(spaced), 'nothing was written');
    assert.equal(await tool.page.evaluate('window.__newCalls'), 0,
        'the name never reached the writer');
});

test("the first slices' leaves placed on the blank app round-trip", async (t) => {
    const text = blankAppTemplate('RoundTripApp');
    const tool = await startTool({ filePath: await writeTempFile('RoundTripApp.m', text) });
    t.after(() => tool.close());

    const root = await tool.page.box('#appRoot');
    const zoom = (await stateOf(tool)).zoom;
    const placedNames = [];
    const placedRects = [];

    for (const leaf of LEAVES) {
        await clickElement(tool, leaf.selector);
        const state = await stateOf(tool);
        const point = freePoint(placedRects);
        assert.ok(point !== null, `no free point left for ${leaf.kind} ${leaf.variant}`);
        await clickPoint(tool, root, point, { zoom });

        const after = await stateOf(tool);
        assert.equal(after.dirty, true, `${leaf.kind} ${leaf.variant} placed`);
        const name = after.selection[0];
        const row = after.controls.find((control) => control.name === name);
        assert.ok(row !== undefined, `${leaf.kind} ${leaf.variant} is in the placement`);
        assert.ok(row.rect !== null, `${name} has a rectangle on the page`);
        placedNames.push({ leaf, name, rect: row.rect.slice() });
        placedRects.push(row.rect);
    }
    assert.equal(placedNames.length, LEAVES.length);

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    // The written file reads back: the same kind, variant, parent, position and properties.
    const written = await readFile(tool.filePath);
    const model = parseComponents(readAppSource(written, 'RoundTripApp.m'));
    for (const placed of placedNames) {
        const { leaf, name } = placed;
        const control = model.controls.find((entry) => entry.name === name);
        assert.ok(control !== undefined, `${name} is in the written file`);
        assert.equal(control.type, leaf.kind, `${name} keeps its kind`);
        assert.equal(control.parent, 'UIFigure', `${name} sits on the figure`);
        // The creation variant rides in the args: a positional literal names itself, so
        // 'State' is recorded as the name State. Compare without the case.
        const variantArgs = control.args.filter((entry) => typeof entry.name === 'string'
            && ['state', 'push', 'text', 'numeric'].includes(entry.name.toLowerCase()));
        assert.equal(variantArgs.length, leaf.arg === null ? 0 : 1,
            `${name} keeps its creation variant`);
        if (leaf.arg !== null) {
            assert.equal(variantArgs[0].name.toLowerCase(), leaf.arg.toLowerCase());
        }
        const rect = positionOf(control);
        assert.notEqual(rect, null, `${name} has a Position line`);
        assert.deepEqual(rect, placed.rect, `${name} keeps its position`);
        if (leaf.textProp !== '') {
            const prop = control.props.find((entry) => entry.name === leaf.textProp);
            assert.ok(prop !== undefined, `${name} keeps its ${leaf.textProp} line`);
            assert.equal(prop.valueText, leaf.textValue);
        }
        if (leaf.kind === 'uitabgroup') {
            const tab = model.controls.find((entry) => entry.type === 'uitab'
                && entry.parent === name);
            assert.ok(tab !== undefined, 'the tab group keeps its tab');
        }
    }
    assert.equal(model.controls.filter((entry) => entry.type === 'uifigure').length, 1,
        'the figure still is the one root');
});

test('the first Add callback on the blank app lands before the close-request function', async (t) => {
    const text = blankAppTemplate('BlankApp');
    const tool = await startTool({ filePath: await writeTempFile('BlankApp.m', text) });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath, 'utf8');

    const press = await pressAddCallback(tool, 'UIFigure', 'UIFigureButtonDown');
    assert.equal(press.pressed, true, 'the figure offers the callback button');
    assert.equal((await stateOf(tool)).dirty, true, 'the press queued the callback');

    await clickElement(tool, '#btnSave');
    await waitForSaveDialog(tool);
    await clickElement(tool, '#dlgSaveOk');
    await tool.page.waitFor('window.designer.state().dirty === false');

    const lines = linesOf(await readFile(tool.filePath, 'utf8'));
    const startupEnd = lines.indexOf('        end', lines.indexOf('        function startupFcn(app)'));
    const closeComment = lines.indexOf('        % Close function');
    const methodAt = lines.indexOf('        function UIFigureButtonDown(app, event)');
    assert.notEqual(methodAt, -1, 'the empty method is written');
    assert.ok(methodAt > startupEnd, 'the method stands after startupFcn');
    assert.ok(methodAt < closeComment, 'the method stands before the close-request function');
    const bindingAt = lines.findIndex((line) =>
        line.includes('app.UIFigure.ButtonDownFcn = createCallbackFcn(app, @UIFigureButtonDown'));
    assert.notEqual(bindingAt, -1, 'the binding line is written');
    assert.equal(linesOf(before).length + 5, lines.length,
        'the binding and the four method lines are the only change');
});

test('a class with no callback and no close-request function refuses Add callback at the press',
    async (t) => {
        const text = [
            'classdef NoAnchorApp < matlab.apps.AppBase',
            '    methods (Access = public)',
            '        function createComponents(app)',
            "            app.UIFigure = uifigure('Visible', 'off');",
            '            app.B = uibutton(app.UIFigure);',
            '        end',
            '    end',
            '    methods (Access = private)',
            '        function UnusedFcn(app, event)',
            '        end',
            '    end',
            'end',
            '',
        ].join('\n');
        const tool = await startTool({ filePath: await writeTempFile('NoAnchorApp.m', text) });
        t.after(() => tool.close());
        const before = await readFile(tool.filePath, 'utf8');

        const press = await pressAddCallback(tool, 'B', 'BButtonPushed');
        assert.equal(press.pressed, true);
        // The core's English reason, as the page's row shows it - the sweep's Chinese.
        assert.equal(press.msg, '类里既没有回调方法，也没有 CloseRequest 函数，回调方法无处放置');

        assert.equal((await stateOf(tool)).dirty, false, 'nothing is queued');
        assert.equal(await readFile(tool.filePath, 'utf8'), before, 'the file is unchanged');
    });

test('a class with no methods block refuses Add callback at the press', async (t) => {
    // The class's methods hold nothing but createComponents: there is no methods block to add
    // the callback method to. Today the replay skips the operation at Save and the Save path
    // discards the report, so the callback is lost without a word; the amendment refuses it at
    // the press instead.
    const text = [
        'classdef NoMethodsApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.B = uibutton(app.UIFigure);',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const tool = await startTool({ filePath: await writeTempFile('NoMethodsApp.m', text) });
    t.after(() => tool.close());
    const before = await readFile(tool.filePath, 'utf8');

    const press = await pressAddCallback(tool, 'B', 'BButtonPushed');
    assert.equal(press.pressed, true);
    // The core's English reason, as the page's row shows it - the sweep's Chinese.
    assert.equal(press.msg, '文件里没有 methods 块，无法添加回调方法');

    assert.equal((await stateOf(tool)).dirty, false, 'nothing is queued');
    assert.equal(await readFile(tool.filePath, 'utf8'), before, 'the file is unchanged');
});

test('the real save-mode route writes the template, registers it and opens it', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    const fresh = path.join(tool.folder, 'Real1.m');
    process.env.DESIGNER_DIALOG_STUB_PATH = fresh;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });

    await clickNew(tool);
    await tool.page.waitFor('window.designer.state().empty === false');

    // The server wrote the template and registered it: the page opened the answer.
    assert.deepEqual([...(await readFile(fresh))], [...blankAppBytes('Real1')]);
    const state = await stateOf(tool);
    assert.equal(state.name, 'Real1.m');
    assert.equal(state.controls.length, 1);
    assert.equal(state.controls[0].name, 'UIFigure');
    assert.equal(state.controls[0].type, 'uifigure');
    assert.deepEqual(state.recents, ['Real1.m']);
});

test('the real save-mode route refuses a name that exists', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m', dialogScript: DIALOG_STUB });
    t.after(() => tool.close());

    await openEmptyPage(tool);
    process.env.DESIGNER_DIALOG_STUB_PATH = tool.filePath;
    t.after(() => { delete process.env.DESIGNER_DIALOG_STUB_PATH; });
    const before = await readFile(tool.filePath);

    await clickNew(tool);
    const message = await emptyError(tool);

    assert.equal(message, '文件已存在，没有写入');
    assert.equal((await stateOf(tool)).empty, true);
    assert.deepEqual([...(await readFile(tool.filePath))], [...before],
        'the file on disk is byte-identical');
});

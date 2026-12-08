// The approved look (Task 31, W11): the chrome of the tool equals the approved mock's, pixel for
// pixel, inside six crops that makereference.mjs built once from the mock, compared through
// imagediff.py under tests/golden/chrome/masks.json; one golden image of the whole window pins
// the rest. The masks hold what W11 masks: the two layer buttons (disabled in the tool, drawn
// enabled in the mock), the count in the tree's header, the kind name in the inspector's header,
// and the fields that depend on the open file (the file name with its 已修改 badge, the
// selection, X, Y, 宽, 高) plus the zoom, the one thing the tool adds to the mock's status bar.
// Three rectangles go further, for reasons the report carries: the palette's hint block (the
// tool's footer invites placing - pick a control, place it on the canvas; the mock's footer
// words are the mock's own), the diagnostics line's message band (the messages depend on the open file, and
// the mock's two lines are sample content no fixture reproduces), and the diagonal shift those
// file-dependent status fields take between the mock's layout and the tool's, which the zoom
// display's width causes.
//
// The other cases pin the spec's numbers at 1280x800, the disabled state of the two layer
// buttons on the DOM, and the two folds of this task: an open failure raised into the empty
// state's box, and the enum editor that follows the mock's .dd.pdd dropdown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

const GOLDEN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'golden');
const IMAGEDIFF = path.join(GOLDEN, '..', 'helpers', 'imagediff.py');

// The six crop rectangles, in the tool's window coordinates, each element measured with box()
// on the tool at 1600x1000 and on the mock with its caption strip removed; the mock's own boxes
// equal these less its window's whole-pixel offset (x + 1, y + 14), so every crop is
// element-exact on both pages.
const CROPS = {
    toolbar: [1, 1, 1598, 38],            // the toolbar strip
    palette: [1, 39, 208, 908],           // the left palette, its 控件库 header included
    capTree: [1276, 39, 323, 30],         // the tree's header (组件)
    capInspector: [1276, 335, 323, 30],   // the inspector's header (属性)
    diag: [1, 947, 1598, 26],             // the diagnostics line
    status: [1, 973, 1598, 26],           // the status bar
};

// The per-crop spec imagediff.py takes: the entry of the committed masks.json that NAME names.
async function specOf(name) {
    const masks = JSON.parse(await fs.readFile(path.join(GOLDEN, 'chrome', 'masks.json'), 'utf8'));
    if (masks[name] === undefined) throw new Error(`masks.json holds no ${name}`);
    return masks[name];
}

// The one line imagediff.py answers, with its exit: 0 exactly when the images are equal
// outside the masks. The Python is spawned hidden, like every process of the tool.
function runImagediff(golden, actual, spec) {
    return new Promise((resolve, reject) => {
        const child = spawn('python', [IMAGEDIFF, golden, actual, spec], {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        child.stdout.on('data', (chunk) => { out += chunk; });
        child.stderr.on('data', (chunk) => { out += chunk; });
        child.once('error', reject);
        child.once('close', (code) => resolve({ code, line: out.trim() }));
    });
}

// The crop of the tool's screenshot PNG against the golden NAME.png under the masks of
// masks.json. Fails with imagediff.py's own line, so a differing pixel names itself.
async function diffAgainstGolden(tool, name, png) {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-app-designer-look-'));
    try {
        const actual = path.join(folder, `${name}.png`);
        const spec = path.join(folder, `${name}.json`);
        await fs.writeFile(actual, png);
        await fs.writeFile(spec, JSON.stringify(await specOf(name)));
        const { code, line } = await runImagediff(path.join(GOLDEN, 'chrome', `${name}.png`), actual, spec);
        assert.equal(code, 0, `${name}: imagediff.py answered ${line}`);
    } finally {
        await fs.rm(folder, { recursive: true, force: true });
    }
}

// The crop of the whole window against the committed golden of it (the same masks, in window
// coordinates).
async function diffWindow(tool, png) {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-app-designer-look-'));
    try {
        const actual = path.join(folder, 'window.png');
        const spec = path.join(folder, 'window.json');
        await fs.writeFile(actual, png);
        await fs.writeFile(spec, JSON.stringify(await specOf('window')));
        const { code, line } = await runImagediff(path.join(GOLDEN, 'window.png'), actual, spec);
        assert.equal(code, 0, `window: imagediff.py answered ${line}`);
    } finally {
        await fs.rm(folder, { recursive: true, force: true });
    }
}

// The tool at 1600x1000 with nothing selected: the state the crop cases compare, except the
// toolbar's, whose 撤销 button must stand enabled as the mock draws it.
async function startPlain(fixture = 'canvas_app.m', size = {}) {
    return startTool({ fixture, ...size });
}

// The 撤销 button of the toolbar crop: the mock draws it enabled, so the case makes one edit
// (a nudge of the selection) before it crops - canUndo is then true and 重做 stands grey.
async function startWithUndoAvailable() {
    const tool = await startPlain();
    await clickElement(tool, '[data-name="A"]');
    await tool.page.key('ArrowRight');
    assert.equal((await stateOf(tool)).dirty, true);
    return tool;
}

test('the toolbar matches the mock\'s crop', async (t) => {
    const tool = await startWithUndoAvailable();
    t.after(() => tool.close());
    const [x, y, w, h] = CROPS.toolbar;
    await diffAgainstGolden(tool, 'toolbar', await tool.page.screenshot({ x, y, w, h }));
});

test('the palette matches the mock\'s crop', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    const [x, y, w, h] = CROPS.palette;
    await diffAgainstGolden(tool, 'palette', await tool.page.screenshot({ x, y, w, h }));
});

test('the two headers of the right pane match the mock\'s crops', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    const [x, y, w, h] = CROPS.capTree;
    await diffAgainstGolden(tool, 'capTree', await tool.page.screenshot({ x, y, w, h }));
    const [ix, iy, iw, ih] = CROPS.capInspector;
    await diffAgainstGolden(tool, 'capInspector', await tool.page.screenshot({ x: ix, y: iy, w: iw, h: ih }));
});

test('the diagnostics line matches the mock\'s crop', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    const [x, y, w, h] = CROPS.diag;
    await diffAgainstGolden(tool, 'diag', await tool.page.screenshot({ x, y, w, h }));
});

test('the status bar matches the mock\'s crop', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    const [x, y, w, h] = CROPS.status;
    await diffAgainstGolden(tool, 'status', await tool.page.screenshot({ x, y, w, h }));
});

test('the whole window with BApp.m open matches the golden image', async (t) => {
    const tool = await startPlain('BApp.m');
    t.after(() => tool.close());
    await diffWindow(tool, await tool.page.screenshot());
});

test('at 1280x800 the panes keep their widths and the canvas shrinks', async (t) => {
    const small = await startPlain('canvas_app.m', { width: 1280, height: 800 });
    t.after(() => small.close());
    assert.equal((await small.page.box('.toolbar')).h, 38);
    assert.equal((await small.page.box('.palette')).w, 208);
    assert.equal((await small.page.box('.right')).w, 324);
    assert.equal((await small.page.box('#diag')).h, 26);
    assert.equal((await small.page.box('#status')).h, 26);
    const smallCanvas = await small.page.box('#canvas');

    const large = await startPlain();
    t.after(() => large.close());
    const largeCanvas = await large.page.box('#canvas');
    assert.ok(smallCanvas.w < largeCanvas.w, `${smallCanvas.w} !< ${largeCanvas.w}`);
    assert.ok(smallCanvas.h < largeCanvas.h, `${smallCanvas.h} !< ${largeCanvas.h}`);
});

test('inspector rows keep labels, values and notes inside their own boxes', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    await clickElement(tool, '[data-name="A"]');

    const rows = await tool.page.evaluate(`(() => [...document.querySelectorAll('#inspector .arow.attr')]
        .map((row) => {
            const box = row.getBoundingClientRect();
            const label = row.querySelector('.pl').getBoundingClientRect();
            const value = row.querySelector('.pv').getBoundingClientRect();
            const descendants = [...row.querySelectorAll('*')].map((el) => el.getBoundingClientRect());
            return {
                display: getComputedStyle(row).display,
                top: box.top, bottom: box.bottom, right: box.right, height: box.height,
                labelCenter: label.top + label.height / 2, labelRight: label.right,
                valueCenter: value.top + value.height / 2, valueLeft: value.left,
                contentBottom: Math.max(...descendants.map((rect) => rect.bottom)),
                contentRight: Math.max(...descendants.map((rect) => rect.right)),
            };
        }))()`);
    assert.ok(rows.length > 0, 'the selected control has property rows');
    for (const [index, row] of rows.entries()) {
        assert.equal(row.display, 'flex', `row ${index} lays its label and value out side by side`);
        assert.ok(row.height >= 26, `row ${index} keeps the 26 px minimum`);
        assert.ok(row.valueLeft >= row.labelRight, `row ${index} keeps the value after the label`);
        assert.ok(Math.abs(row.labelCenter - row.valueCenter) <= 1,
            `row ${index} centres the label and value in the same row`);
        assert.ok(row.contentBottom <= row.bottom + 1,
            `row ${index} contains its content vertically: ${JSON.stringify(row)}`);
        assert.ok(row.contentRight <= row.right + 1,
            `row ${index} contains its content horizontally: ${JSON.stringify(row)}`);
        if (index > 0) assert.ok(row.top >= rows[index - 1].bottom - 1,
            `row ${index} does not overlap the previous row`);
    }
});

test('the two layer buttons are disabled', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    assert.equal(await tool.page.evaluate(
        'document.querySelector("#btnLayerUp").disabled'), true);
    assert.equal(await tool.page.evaluate(
        'document.querySelector("#btnLayerDown").disabled'), true);
});

// A page with no file: a fresh marker goes into the QUERY, not the hash - a hash-only change is
// a same-document navigation that never reopens the page (the technique of open.test.mjs).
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

test('an open failure lands in the empty state\'s box', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    await openEmptyPage(tool);

    // The open seam answers an error, as the server does for a file that fails its gate.
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        window.fetch = (route, options) => {
            if (route === '/api/dialog') {
                return Promise.resolve({ ok: true, json: async () => ({
                    path: 'unused.m', file: null, error: { code: 'NotUtf8' } }) });
            }
            return realFetch(route, options);
        };
        return true;
    })()`);
    await clickElement(tool, '#emptyOpen');
    await tool.page.waitFor("document.querySelector('#emptyError') !== null");

    const message = '文件不是 UTF-8 编码';
    assert.equal(await tool.page.text('#emptyError'), message);
    assert.equal((await stateOf(tool)).empty, true);
    const diag = await tool.page.text('#diag');
    assert.ok(diag.includes(message), diag);
});

test('a cancelled open takes the empty state\'s error box back down', async (t) => {
    const tool = await startPlain();
    t.after(() => tool.close());
    await openEmptyPage(tool);

    // The first dialog answers a failure - the box comes up - and the second is cancelled
    // ({ path: null }, the server's word for 取消): the stale box must not stand.
    await tool.page.evaluate(`(() => {
        const realFetch = window.fetch.bind(window);
        let calls = 0;
        window.fetch = (route, options) => {
            if (route === '/api/dialog') {
                calls += 1;
                if (calls === 1) {
                    return Promise.resolve({ ok: true, json: async () => ({
                        path: 'unused.m', file: null, error: { code: 'NotUtf8' } }) });
                }
                return Promise.resolve({ ok: true, json: async () => ({ path: null }) });
            }
            return realFetch(route, options);
        };
        return true;
    })()`);
    await clickElement(tool, '#emptyOpen');
    await tool.page.waitFor("document.querySelector('#emptyError') !== null");

    await clickElement(tool, '#emptyOpen');
    await tool.page.waitFor("document.querySelector('#emptyError') === null");
    assert.equal((await stateOf(tool)).empty, true);     // the empty state itself stands
});

test('the enum editor follows the mock\'s dropdown', async (t) => {
    // canvas_app.m's Small has no HorizontalAlignment line, and the row would be read-only:
    // this app assigns it, as the mock's inspector shows 居中 assigned.
    const app = [
        'classdef enum_app < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Small',
        '        A',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 400 300];',
        '            app.Small = uilabel(app.UIFigure);',
        '            app.Small.Position = [20 60 60 22];',
        "            app.Small.Text = 'small';",
        "            app.Small.HorizontalAlignment = 'center';",
        '            app.A = uibutton(app.UIFigure);',
        '            app.A.Position = [20 20 80 22];',
        "            app.A.Text = 'A';",
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const tool = await startTool({ filePath: await writeTempFile('enum_app.m', app) });
    t.after(() => tool.close());

    // The label's table has the alignment row; the button's has none.
    await clickElement(tool, '[data-name="Small"]');
    const rowOf = () => tool.page.evaluate(
        `(() => {
            const row = document.querySelector('#inspector .arow.attr[data-insp-prop="HorizontalAlignment"]');
            if (row === null) return null;
            const editor = row.querySelector('[data-insp-editor="HorizontalAlignment"]');
            return editor === null ? null
                : { classes: editor.className, word: editor.textContent };
        })()`);
    const smallRow = await rowOf();
    assert.ok(smallRow !== null, 'Small has no HorizontalAlignment row');
    assert.deepEqual(smallRow.classes.split(' ').sort(), ['dd', 'pdd', 'w']);
    assert.equal(smallRow.word, '居中');
    await clickElement(tool, '[data-name="A"]');
    assert.equal(await rowOf(), null, 'the button A has no alignment row');
    await clickElement(tool, '[data-name="Small"]');

    // A click opens the list of words; a pick commits and writes the line.
    await clickElement(tool, '#inspector [data-insp-editor="HorizontalAlignment"]');
    const words = await tool.page.evaluate(
        `(() => [...document.querySelectorAll('#inspector .dd-item')].map((el) => el.textContent))()`);
    assert.deepEqual(words, ['左', '居中', '右']);
    await clickElement(tool, '#inspector .dd-item:nth-child(3)');
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal((await rowOf()).word, '右');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#inspector .dd-list') === null"), true);
});

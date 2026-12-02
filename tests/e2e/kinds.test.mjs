// The other ten kinds of the palette (Task 33): each draws its kind's face, has an inspector
// table and a tree icon; the image is a placeholder, and what the file sets is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, rectOf, clickElement } from '../helpers/page.mjs';

// name, constructor, face class, tree icon, literal Position - one control of every new kind.
const TEN = [
    ['Pic', 'uiimage', 'image', 'mi-image', [20, 320, 60, 40]],
    ['Link', 'uihyperlink', 'hyperlink', 'mi-link', [100, 320, 70, 22]],
    ['Spin', 'uispinner', 'spinner', 'mi-spin', [100, 280, 100, 22]],
    ['Sw', 'uiswitch', 'switch', 'mi-sw', [100, 240, 45, 20]],
    ['Pick', 'uidatepicker', 'datepicker', 'mi-date', [100, 200, 150, 22]],
    ['Tbl', 'uitable', 'table', 'mi-table', [100, 60, 160, 100]],
    ['Tree', 'uitree', 'tree', 'mi-tree', [300, 200, 120, 80]],
    ['Lmp', 'uilamp', 'lamp', 'mi-lamp', [300, 160, 20, 20]],
    ['Gge', 'uigauge', 'gauge', 'mi-gauge', [360, 60, 60, 60]],
    ['Knb', 'uiknob', 'knob', 'mi-knob', [440, 60, 60, 60]],
];

// One row the inspector shows for the kind, so the table shown is the kind's own.
const ROW_OF = {
    uiimage: 'ScaleMethod',
    uihyperlink: 'URL',
    uispinner: 'Limits',
    uiswitch: 'Items',
    uidatepicker: 'DisplayFormat',
    uitable: 'ColumnName',
    uitree: 'Multiselect',
    uilamp: 'Color',
    uigauge: 'Value',
    uiknob: 'Limits',
};

// The temp app, in the corpus's shape: classdef, typed properties, createComponents, one control
// per kind with a literal Position. The switch's Value off and the lamp's Colour are literals.
function kindsAppText() {
    const props = [
        'app.Pic = uiimage(app.UIFigure);',
        "app.Pic.ImageSource = 'logo.png';",
        'app.Pic.Position = [20 320 60 40];',
        'app.Link = uihyperlink(app.UIFigure);',
        "app.Link.Text = '文档';",
        'app.Link.Position = [100 320 70 22];',
        'app.Spin = uispinner(app.UIFigure);',
        'app.Spin.Position = [100 280 100 22];',
        'app.Sw = uiswitch(app.UIFigure);',
        "app.Sw.Value = 'Off';",
        'app.Sw.Position = [100 240 45 20];',
        'app.Pick = uidatepicker(app.UIFigure);',
        'app.Pick.Position = [100 200 150 22];',
        'app.Tbl = uitable(app.UIFigure);',
        "app.Tbl.ColumnName = {'名称', '数量'};",
        'app.Tbl.Position = [100 60 160 100];',
        'app.Tree = uitree(app.UIFigure);',
        'app.Tree.Position = [300 200 120 80];',
        'app.Lmp = uilamp(app.UIFigure);',
        'app.Lmp.Color = [1 0 0];',
        'app.Lmp.Position = [300 160 20 20];',
        'app.Gge = uigauge(app.UIFigure);',
        'app.Gge.Position = [360 60 60 60];',
        'app.Knb = uiknob(app.UIFigure);',
        'app.Knb.Position = [440 60 60 60];',
    ].map((line) => `            ${line}`);
    return [
        'classdef TenKindsApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        '        Pic',
        '        Link',
        '        Spin',
        '        Sw',
        '        Pick',
        '        Tbl',
        '        Tree',
        '        Lmp',
        '        Gge',
        '        Knb',
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 400];',
        "            app.UIFigure.Name = 'TenKinds';",
        ...props,
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
}

async function startTenKinds(t) {
    const text = kindsAppText();
    const tool = await startTool({ filePath: await writeTempFile('ten_kinds_app.m', text) });
    t.after(() => tool.close());
    return tool;
}

test('each of the ten kinds draws its frame', async (t) => {
    const tool = await startTenKinds(t);
    const state = await stateOf(tool);
    for (const [name, type, kind, , rect] of TEN) {
        assert.deepEqual(rectOf(state, name), rect, `${type} sits at its Position`);
        const got = await tool.page.evaluate(`(() => {
            const element = document.querySelector('[data-name="${name}"]');
            const face = element === null ? null : element.querySelector('.d');
            return {
                here: element !== null,
                kind: face === null ? '' : face.className,
                left: element === null ? '' : element.style.left,
                top: element === null ? '' : element.style.top,
                width: element === null ? '' : element.style.width,
                height: element === null ? '' : element.style.height,
            };
        })()`);
        assert.ok(got.here, `${name} is on the canvas`);
        assert.ok(got.kind.includes(`d-${kind}`), `${type} draws as d-${kind}, got ${got.kind}`);
        assert.ok(!got.kind.includes('d-frame'), `${type} is not a bare frame: ${got.kind}`);
        const [x, y, w, h] = rect;
        assert.equal(got.left, `${x}px`, `${name}: the left of the frame`);
        assert.equal(got.top, `${400 - y - h}px`, `${name}: the top of the frame`);
        assert.equal(got.width, `${w}px`, `${name}: the width of the frame`);
        assert.equal(got.height, `${h}px`, `${name}: the height of the frame`);
    }
});

test('each of the ten kinds has an inspector table', async (t) => {
    const tool = await startTenKinds(t);
    for (const [name, type] of TEN) {
        await clickElement(tool, `[data-name="${name}"]`);
        const rows = await tool.page.evaluate(`(() => {
            const root = document.querySelector('#inspector');
            const pick = (p) => root === null ? null
                : root.querySelector('.arow.attr[data-insp-prop="' + p + '"]');
            return {
                count: root === null ? 0 : root.querySelectorAll('.arow.attr').length,
                row: pick('${ROW_OF[type]}') !== null,
            };
        })()`);
        assert.ok(rows.count > 0, `${type} has inspector rows`);
        assert.ok(rows.row, `${type} has a ${ROW_OF[type]} row`);
    }
});

test('each of the ten kinds has a tree icon', async (t) => {
    const tool = await startTenKinds(t);
    const names = TEN.map(([name]) => name);
    const got = await tool.page.evaluate(`(() => {
        const names = ${JSON.stringify(names)};
        const out = {};
        for (const name of names) {
            const icon = document.querySelector('[data-tree="' + name + '"] i');
            out[name] = icon === null ? '' : icon.className;
        }
        return out;
    })()`);
    for (const [name, , , icon] of TEN) {
        assert.ok(String(got[name]).includes(icon), `${name} carries ${icon}, got ${got[name]}`);
    }
});

test('an image draws a placeholder, not the image file', async (t) => {
    const tool = await startTenKinds(t);
    const got = await tool.page.evaluate(`(() => {
        const element = document.querySelector('[data-name="Pic"]');
        const face = element === null ? null : element.querySelector('.d');
        return {
            kind: face === null ? '' : face.className,
            images: element === null ? -1 : element.querySelectorAll('img').length,
            text: face === null ? '' : face.textContent,
        };
    })()`);
    assert.ok(got.kind.includes('d-image'), `the face is the image's, got ${got.kind}`);
    assert.equal(got.images, 0, 'the face holds no loaded image');
    assert.ok(got.text.includes('logo.png'), `the face names the source the file set: ${got.text}`);
});

test('what the file sets is drawn on the new kinds', async (t) => {
    const tool = await startTenKinds(t);
    const got = await tool.page.evaluate(`(() => {
        const faceOf = (name) => {
            const element = document.querySelector('[data-name="' + name + '"]');
            return element === null ? null : element.querySelector('.d');
        };
        const sw = faceOf('Sw');
        const lmp = faceOf('Lmp');
        const link = faceOf('Link');
        const spin = faceOf('Spin');
        return {
            switchKind: sw === null ? '' : sw.className,
            knobHere: sw !== null && sw.querySelector('.knob') !== null,
            switchOn: sw !== null && sw.classList.contains('on'),
            lampColor: lmp === null ? '' : lmp.style.background,
            linkText: link === null ? '' : link.textContent,
            spinText: spin === null ? '' : spin.textContent,
        };
    })()`);
    assert.ok(got.switchKind.includes('d-switch'), `the switch has its face, got ${got.switchKind}`);
    assert.ok(got.knobHere, 'the switch draws its knob');
    assert.equal(got.switchOn, false, "the switch with Value 'Off' is not drawn on");
    assert.equal(got.lampColor, 'rgb(255, 0, 0)',
        `the lamp with Color [1 0 0] is red, got ${got.lampColor}`);
    assert.equal(got.linkText, '文档', 'the hyperlink draws its Text');
    assert.equal(got.spinText, '0', "the spinner without a Value line shows MATLAB's default 0");
});

// --- the tree scrolls (the review's G14): .tlist held overflow hidden at a fixed 266 px, so
// a many-control app's tree was dead past about twelve rows. The wheel over the list must
// bring the last row into the window, and the row must take a click there.

// A temp app of TWENTY-TWO buttons, one per row of the tree, stacked up the figure so the
// rows sit past the 266 px window the list shows.
const MANY_ROWS = 22;

function manyRowsAppText() {
    const props = [];
    for (let i = 1; i <= MANY_ROWS; i += 1) {
        const y = 24 + (i - 1) * 24;
        props.push(`app.C${i} = uibutton(app.UIFigure);`,
            `app.C${i}.Position = [20 ${y} 80 22];`);
    }
    const names = Array.from({ length: MANY_ROWS }, (_, i) => `C${i + 1}`);
    return [
        'classdef ManyRowsApp < matlab.apps.AppBase',
        '    properties (Access = public)',
        '        UIFigure',
        ...names.map((name) => `        ${name}`),
        '    end',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 620];',
        ...props.map((line) => `            ${line}`),
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
}

test('the last row of a many-control tree scrolls into view and takes the click', async (t) => {
    const text = manyRowsAppText();
    const tool = await startTool({ filePath: await writeTempFile('many_rows_app.m', text) });
    t.after(() => tool.close());

    // UIFigure plus the twenty-two buttons: the last row starts below the list's window.
    const last = `#tree [data-tree="C${MANY_ROWS}"]`;
    const list = await tool.page.box('#tree');
    const before = await tool.page.box(last);
    assert.ok(before.y >= list.y + list.h, `the last row starts below the window: ${before.y}`);

    // The wheel over the list scrolls it; the list is the page's own scroll of the tree.
    await tool.page.wheel(list.x + list.w / 2, list.y + list.h / 2, 600);
    const after = await tool.page.box('#tree');
    const scrolled = await tool.page.box(last);
    assert.ok(scrolled.y >= after.y && scrolled.y + scrolled.h <= after.y + after.h,
        `the last row stands inside the list after the wheel: ${scrolled.y}`);

    // And the row takes the click there: the selection says it.
    await clickElement(tool, last);
    assert.deepEqual((await stateOf(tool)).selection, [`C${MANY_ROWS}`]);
});

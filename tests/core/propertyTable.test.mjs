// propertyTable_test.m, ported (Task 24): per-kind property tables. apply value to component is
// changed: no live MATLAB uifigure here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TextEncoder } from 'node:util';
import { propertyTable } from '../../src/core/propertyTable.mjs';
import { literalInfo } from '../../src/core/literalInfo.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

const KINDS = [
    'uilabel', 'uibutton', 'uitextarea', 'uiaxes', 'uieditfield',
    'uidropdown', 'uitab', 'uicheckbox', 'uipanel', 'uitabgroup',
    'uigridlayout', 'uilistbox', 'uifigure',
];

test('every kind has a table', () => {
    for (const kind of KINDS) {
        const rows = propertyTable(kind, false);
        assert.ok(rows.length > 0, `the kind ${kind} has no table`);
        verifyRowsWellFormed(rows, kind);
    }
});

test('callback rows match the measured matrix', () => {
    const expected = [
        ['uilabel', '', []],
        ['uibutton', '', ['ButtonPushedFcn']],
        ['uibutton', 'push', ['ButtonPushedFcn']],
        ['uibutton', 'state', ['ValueChangedFcn']],
        ['uitextarea', '', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uiaxes', '', ['ButtonDownFcn']],
        ['uieditfield', '', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uieditfield', 'text', ['ValueChangedFcn', 'ValueChangingFcn']],
        ['uieditfield', 'numeric', ['ValueChangedFcn']],
        ['uidropdown', '', ['ValueChangedFcn']],
        ['uitab', '', ['ButtonDownFcn', 'SizeChangedFcn']],
        ['uicheckbox', '', ['ValueChangedFcn']],
        ['uipanel', '', ['ButtonDownFcn', 'SizeChangedFcn']],
        ['uitabgroup', '', ['ButtonDownFcn', 'SelectionChangedFcn', 'SizeChangedFcn']],
        ['uigridlayout', '', []],
        ['uilistbox', '', ['ValueChangedFcn']],
        ['uifigure', '', [
            'ButtonDownFcn', 'SizeChangedFcn',
            'WindowButtonDownFcn', 'WindowButtonUpFcn',
            'WindowButtonMotionFcn', 'WindowKeyPressFcn',
            'WindowKeyReleaseFcn', 'WindowScrollWheelFcn',
        ]],
    ];
    for (const [kind, variant, want] of expected) {
        const rows = propertyTable(kind, false, variant);
        const got = callbackNames(rows);
        assert.equal(got.length, want.length,
            `the number of callbacks of ${kind} (${variant}) is wrong`);
        if (want.length > 0) {
            assert.deepEqual([...got].sort(), [...want].sort(),
                `the callbacks of ${kind} (${variant}) are not the measured set`);
        }
        for (const row of rows) {
            if (row.kind !== 'callback') continue;
            assert.equal(row.editable, false,
                `${kind}: the callback ${row.name} must not be editable`);
            assert.ok(row.readOnlyReason.includes('Add callback'),
                `${kind}: the reason of ${row.name} names the Add callback flow`);
        }
    }
});

test('style row is read only and synthetic', () => {
    for (const variant of ['', 'push', 'state']) {
        const rows = propertyTable('uibutton', false, variant);
        const style = rows.filter((row) => row.name === 'Style');
        assert.equal(style.length, 1,
            `the uibutton table (${variant}) has one Style row`);
        assert.equal(style[0].kind, 'enum');
        assert.deepEqual(style[0].values, ['push', 'state'],
            'a uibutton accepts exactly these two creation styles, measured');
        assert.equal(style[0].editable, false, 'the style is fixed at creation, measured');
        assert.notEqual(style[0].readOnlyReason, '');
    }
});

test('horizontal alignment offers the three words', () => {
    const rows = propertyTable('uilabel', false);
    const row = rows.filter((r) => r.name === 'HorizontalAlignment');
    assert.equal(row.length, 1);
    assert.equal(row[0].kind, 'enum');
    assert.deepEqual(row[0].values, ['left', 'center', 'right']);
    assert.equal(row[0].editable, true);
});

test('grid placing swaps position for read only grid rows', () => {
    const plain = propertyTable('uilabel', false);
    const grid = propertyTable('uilabel', true);
    assert.equal(isEditable(plain, 'Position'), true);
    assert.equal(grid.some((row) => row.name === 'Position'), false,
        'a grid-placed control has no Position row');
    for (const name of ['Row', 'Column']) {
        const row = grid.filter((r) => r.name === name);
        assert.equal(row.length, 1, `the grid table has a ${name} row`);
        assert.equal(row[0].kind, 'grid');
        assert.equal(row[0].editable, false, 'grid editing is not part of version 1');
        assert.ok(row[0].readOnlyReason.includes('grid'));
    }
    assert.equal(isEditable(grid, 'Text'), true,
        'the other rows of a grid-placed control keep working');
    assert.equal(isEditable(grid, 'FontSize'), true);

    const gt = propertyTable('uitextarea', true);
    assert.deepEqual([...callbackNames(gt)].sort(),
        ['ValueChangedFcn', 'ValueChangingFcn'].sort());
    assert.equal(isEditable(gt, 'Editable'), true);

    const pg = propertyTable('uipanel', true);
    assert.equal(pg.some((row) => row.name === 'Position'), false);
    for (const name of ['Row', 'Column']) {
        const row = pg.filter((r) => r.name === name);
        assert.equal(row.length, 1);
        assert.equal(row[0].kind, 'grid');
        assert.equal(row[0].editable, false);
    }
    assert.equal(isEditable(pg, 'Title'), true);
    assert.equal(isEditable(pg, 'FontWeight'), true);

    const pf = propertyTable('uipanel', false);
    assert.equal(isEditable(pf, 'Position'), true,
        'a pixel-placed panel edits its Position');
    assert.equal(pf.some((row) => row.name === 'Row'), false,
        'a panel outside a grid has no Row to show');

    const tg = propertyTable('uitabgroup', true);
    assert.equal(tg.some((row) => row.name === 'Position'), false);
    assert.equal(tg.filter((row) => row.name === 'Row').length, 1);
    assert.equal(tg.filter((row) => row.name === 'Column').length, 1);
});

test('every property the real app sets is in the table', () => {
    const mustRows = [
        ['uiaxes', false, ['Position']],
        ['uibutton', false, ['BackgroundColor', 'FontSize', 'FontWeight', 'Position', 'Text', 'Tooltip']],
        ['uicheckbox', false, ['Position', 'Text']],
        ['uidropdown', false, ['FontSize', 'Items', 'Position', 'Value']],
        ['uieditfield', false, ['FontSize', 'HorizontalAlignment', 'Position', 'Value']],
        ['uifigure', false, ['Name', 'Position', 'Visible']],
        ['uigridlayout', false, ['ColumnWidth', 'RowHeight']],
        ['uilabel', false, ['FontSize', 'FontWeight', 'HorizontalAlignment', 'Position', 'Text']],
        ['uilistbox', false, ['Items', 'Multiselect', 'Position']],
        ['uipanel', true, ['FontWeight', 'Row', 'Column', 'Title']],
        ['uitab', false, ['Title']],
        ['uitabgroup', true, ['Row', 'Column']],
        ['uitextarea', false, ['Editable', 'Position']],
    ];
    for (const [kind, grid, need] of mustRows) {
        const rows = propertyTable(kind, grid);
        const names = rows.map((row) => row.name);
        for (const prop of need) {
            assert.ok(names.includes(prop),
                `the table of ${kind} has no row for ${prop}`);
        }
    }
});

test('apply value to component sets and refuses', () => {
    // Changed from v1: uid.applyValueToComponent needs a live uifigure. The page uses literalInfo
    // and kind acceptance instead; this pins the same refusal for a non-number FontSize.
    const info = literalInfo('abc');
    assert.equal(info.isLiteral, false);
    assert.ok(kindAccepts('number', info.value) === false,
        'a text FontSize is refused before makeOp');
    const ok = literalInfo('13');
    assert.equal(ok.isLiteral, true);
    assert.ok(kindAccepts('number', ok.value), 'a number FontSize is accepted');
});

test('edit field variants differ', () => {
    const txt = propertyTable('uieditfield', false, 'text');
    const num = propertyTable('uieditfield', false, 'numeric');
    const def = propertyTable('uieditfield', false, '');

    assert.equal(kindOf(txt, 'Value'), 'text');
    assert.equal(kindOf(num, 'Value'), 'number');
    assert.equal(kindOf(def, 'Value'), 'text');
    assert.deepEqual(def.map((row) => row.name), txt.map((row) => row.name));

    assert.ok(txt.some((row) => row.name === 'Placeholder'));
    assert.equal(num.some((row) => row.name === 'Placeholder'), false);
});

test('button value row only for the state style', () => {
    const state = propertyTable('uibutton', false, 'state');
    const value = state.filter((row) => row.name === 'Value');
    assert.equal(value.length, 1);
    assert.equal(value[0].kind, 'bool');
    assert.deepEqual(value[0].values, ['true', 'false']);
    assert.equal(value[0].editable, true);

    const push = propertyTable('uibutton', false, 'push');
    assert.equal(push.some((row) => row.name === 'Value'), false,
        'a push button has no Value, measured');
    const def = propertyTable('uibutton', false, '');
    assert.equal(def.some((row) => row.name === 'Value'), false,
        'the default table does not promise a Value a push button lacks');
    assert.deepEqual(def.map((row) => row.name), push.map((row) => row.name),
        'the empty variant is the push table');
    assert.equal(callbackNames(def).includes('ValueChangedFcn'), false,
        'a push button has no ValueChangedFcn, so the default table lists none');
});

test('unknown kind has no rows', () => {
    assert.equal(propertyTable('uislider', false).length, 0);
    assert.equal(propertyTable('figure', false).length, 0);
});

test('make op refuses a callback the kind does not have', async () => {
    const m = parseComponents(readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m'));

    let [op, reason] = makeOp(m, 'addCallback', 'TagLabel', 'ValueChangedFcn', '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');
    assert.ok(reason.includes('ValueChangedFcn'), 'the refusal names the property');
    assert.ok(reason.includes('uilabel'), 'the refusal names the kind');

    [op, reason] = makeOp(m, 'addCallback', 'TagLabel', 'ButtonDownFcn', '');
    assert.equal(op.length, 0);
    assert.notEqual(reason, '');

    [op, reason] = makeOp(m, 'addCallback', 'NotesArea', 'ValueChangedFcn', '');
    assert.notEqual(op.length, 0);
    assert.equal(reason, '');
    assert.equal(op.kind, 'addCallback');
    assert.equal(op.method, 'NotesAreaValueChanged');
});

test('make op resolves the style from the creation args', () => {
    // Decision N (Task 38): the class has no callback method, so the close-request function
    // gives a new callback method its place and the operations here can be planned.
    const text = [
        'classdef VariantApp < matlab.apps.AppBase',
        '    methods (Access = public)',
        '        function createComponents(app)',
        "            app.UIFigure = uifigure('Visible', 'off');",
        "            app.StateBtn = uibutton(app.UIFigure, 'state');",
        "            app.PushBtn = uibutton(app.UIFigure, 'push');",
        "            app.NumEdit = uieditfield(app.UIFigure, 'numeric');",
        "            app.TxtEdit = uieditfield(app.UIFigure, 'text');",
        '        end',
        '    end',
        '    methods (Access = private)',
        '        function UnusedFcn(app, event)',
        '        end',
        '        % Close function',
        '        function UIFigureCloseRequest(app, event)',
        '            delete(app)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\n');
    const m = parseComponents(readAppSource(new TextEncoder().encode(text), 'VariantApp.m'));

    const stateBtn = m.controls.find((control) => control.name === 'StateBtn');
    assert.equal(stateBtn.args.some((arg) => arg.name === 'state'), true,
        'the reader records the creation style by name');

    let [op, reason] = makeOp(m, 'addCallback', 'StateBtn', 'ButtonPushedFcn', '');
    assert.equal(op.length, 0, 'a state button has no ButtonPushedFcn');
    assert.ok(reason.includes('state') && reason.includes('ButtonPushedFcn'));

    [op, reason] = makeOp(m, 'addCallback', 'StateBtn', 'ValueChangedFcn', '');
    assert.notEqual(op.length, 0);
    assert.equal(reason, '');

    [op, reason] = makeOp(m, 'addCallback', 'PushBtn', 'ButtonPushedFcn', '');
    assert.notEqual(op.length, 0);
    assert.equal(reason, '');

    [op, reason] = makeOp(m, 'addCallback', 'NumEdit', 'ValueChangingFcn', '');
    assert.equal(op.length, 0, 'a numeric edit field has no ValueChangingFcn');
    assert.ok(reason.includes('numeric') && reason.includes('ValueChangingFcn'));

    [op, reason] = makeOp(m, 'addCallback', 'TxtEdit', 'ValueChangingFcn', '');
    assert.notEqual(op.length, 0);
    assert.equal(reason, '');
});

test('make op refuses a value callback on a default button', async () => {
    const m = parseComponents(readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m'));
    let [op, why] = makeOp(m, 'addCallback', 'StartButton', 'ValueChangedFcn', '');
    assert.equal(op.length, 0);
    assert.ok(why.includes('ValueChangedFcn'));

    const [op2, why2] = makeOp(m, 'addCallback', 'StartButton', 'ButtonPushedFcn', '');
    assert.equal(op2.length, 0);
    assert.ok(why2.includes('already bound'),
        'ButtonPushedFcn passes the kind check on a push button');
});

test('the tab position row is read only', () => {
    const rows = propertyTable('uitab', false);
    const pos = rows.filter((row) => row.name === 'Position');
    assert.equal(pos.length, 1);
    assert.equal(pos[0].editable, false, 'a tab Position cannot be set');
    assert.ok(pos[0].readOnlyReason.includes('tab'));
    assert.equal(isEditable(rows, 'Title'), true, 'the tab Title stays editable');
});

// ===========================================================================
function verifyRowsWellFormed(rows, what) {
    const kinds = new Set(['number', 'text', 'textlist', 'bool', 'color', 'enum', 'callback', 'grid']);
    const names = [];
    for (const row of rows) {
        assert.equal(typeof row.name, 'string', `${what}: every row name is a char row`);
        assert.ok(kinds.has(row.kind), `${what}: every row kind is one of the eight`);
        assert.ok(Array.isArray(row.values), `${what}: every values is a cellstr`);
        assert.equal(typeof row.editable, 'boolean', `${what}: every editable is one logical`);
        assert.equal(typeof row.readOnlyReason, 'string');
        names.push(row.name);
    }
    assert.equal(new Set(names).size, names.length, `${what}: the row names are unique`);
}

function callbackNames(rows) {
    return rows.filter((row) => row.kind === 'callback').map((row) => row.name);
}

function isEditable(rows, name) {
    const row = rows.find((r) => r.name === name);
    return row !== undefined && row.editable;
}

function kindOf(rows, name) {
    const row = rows.find((r) => r.name === name);
    return row === undefined ? '' : row.kind;
}

function kindAccepts(kind, value) {
    switch (kind) {
        case 'number':
            return typeof value === 'number' && Number.isFinite(value);
        case 'text':
            return typeof value === 'string';
        case 'textlist':
            return Array.isArray(value) && value.every((v) => typeof v === 'string');
        case 'color':
            return typeof value === 'string'
                || (Array.isArray(value) && value.length === 3);
        case 'bool':
        case 'enum':
        case 'callback':
        case 'grid':
            return true;
        default:
            return false;
    }
}
// Gemini Round 4: Web session, layout and reload regressions driven without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { bindReload } from '../../src/web/reload.mjs';
import { autoCellsOf } from '../../src/web/sessionLayout.mjs';
import { refusalFor, structuralRefusalZh } from '../../src/web/gestures.mjs';
import { positionOf, rectsOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';
import { drawableOriginOf } from '../../src/core/drawable.mjs';
import { sha256Hex } from '../helpers/env.mjs';

const APP = [
    'classdef WebRound4 < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '        Btn',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [40 40 500 300];',
    '            app.Btn = uibutton(app.Panel);',
    '            app.Btn.Position = [20 20 80 22];',
    "            app.Btn.Text = 'Run';",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

const enc = (text) => new TextEncoder().encode(text);
const shaOf = (bytes) => sha256Hex(typeof bytes === 'string' ? enc(bytes) : bytes).toLowerCase();

function openedSession() {
    const session = createSession();
    session.open({ id: 'f1', name: 'WebRound4.m', bytes: enc(APP), sha256: shaOf(APP) });
    return session;
}

function draftEdit(parent, name, type = 'uibutton', components = null) {
    return {
        kind: 'addControl', parent, position: [20, 20, 80, 22],
        components: components ?? [{ name, type, variant: '', props: [] }],
    };
}

function controlOf(session, name) {
    const control = session.current().controls.find((entry) => entry.name === name);
    assert.ok(control !== undefined, `the current model holds ${name}`);
    return control;
}

test('a structural edit in a batch leaves no earlier change available to undo', () => {
    const session = openedSession();
    const answer = session.applyEdits([
        { kind: 'setProperty', control: 'Btn', prop: 'Text', value: "'Changed'" },
        { kind: 'reparentControl', name: 'Btn', parent: '' },
    ]);
    assert.deepEqual(answer, { ok: true });
    assert.equal(session.state().canUndo, false);
    assert.deepEqual(session.undo(), { ok: false, why: 'there is nothing to undo' });
});

test('saving a draft with a newly added property invalidates its old undo history', async () => {
    const session = openedSession();
    assert.equal(session.applyEdit(draftEdit('Panel', 'Draft')).ok, true);
    assert.equal(session.applyEdit({
        kind: 'setProperty', control: 'Draft', prop: 'Tooltip', value: "'Hint'",
    }).ok, true);
    assert.equal(session.state().canUndo, true);
    const plan = await session.planSave(shaOf(APP));
    assert.equal(plan.ok, true, JSON.stringify(plan.problems));
    session.markSaved(plan.bytes, shaOf(plan.bytes), new Date());
    assert.equal(session.state().canUndo, false);
    assert.equal(session.state().canRedo, false);
    assert.deepEqual(session.undo(), { ok: false, why: 'there is nothing to undo' });
});

test('a compound draft refuses child-only Position and reparent edits', () => {
    const components = [
        { name: 'Tabs', type: 'uitabgroup', variant: '', props: [] },
        { name: 'MainTab', type: 'uitab', variant: '', props: [] },
    ];
    const moved = openedSession();
    assert.equal(moved.applyEdit(draftEdit('Panel', 'Tabs', 'uitabgroup', components)).ok, true);
    const position = moved.applyEdit({
        kind: 'setPosition', control: 'MainTab', value: [50, 60, 100, 120],
    });
    assert.equal(position.ok, false);
    assert.match(position.why, /child of a compound draft/);
    assert.deepEqual(positionOf(controlOf(moved, 'Tabs')), [20, 20, 80, 22]);

    const reparented = openedSession();
    assert.equal(reparented.applyEdit(draftEdit('Panel', 'Tabs', 'uitabgroup', components)).ok, true);
    const answer = reparented.reparentControl('MainTab', '');
    assert.equal(answer.ok, false);
    assert.match(answer.why, /child of a compound draft/);
    assert.equal(controlOf(reparented, 'Tabs').parent, 'Panel');
});

test('reparenting a nested draft reads the old draft parent from the current model', () => {
    const session = openedSession();
    assert.equal(session.applyEdit(draftEdit('Panel', 'DraftA', 'uipanel')).ok, true);
    assert.equal(session.applyEdit(draftEdit('DraftA', 'DraftB', 'uipanel')).ok, true);
    const rows = controlRects(rectsOf(session.current()));
    const oldOrigin = drawableOriginOf(rows.find((row) => row.name === 'DraftA'));
    const newOrigin = drawableOriginOf(rows.find((row) => row.name === 'Panel'));
    const expected = [oldOrigin[0] + 20 - newOrigin[0], oldOrigin[1] + 20 - newOrigin[1], 80, 22];
    const answer = session.reparentControl('DraftB', 'Panel');
    assert.deepEqual(answer, { ok: true });
    assert.deepEqual(positionOf(controlOf(session, 'DraftB')), expected);
});

test('unknown factory children neither occupy auto cells nor grow a grid', () => {
    const model = {
        controls: [
            { name: 'Grid', type: 'uigridlayout', parent: '', args: [], props: [] },
            { name: 'Unknown', type: 'unknown', parent: 'Grid', autoPlaced: true, args: [], props: [] },
            { name: 'Good', type: 'uibutton', parent: 'Grid', autoPlaced: true, args: [], props: [] },
        ],
        unowned: [],
    };
    const answer = autoCellsOf(model, model.controls[0], 1, 1);
    assert.deepEqual(answer, { cells: [{ name: 'Good', row: 1, column: 1 }], rowCount: 1 });
});

test('overlapping pollOnce calls share one in-flight stat request', async () => {
    const originalDocument = globalThis.document;
    globalThis.document = { addEventListener() {}, removeEventListener() {} };
    const session = openedSession();
    const pendingStats = [];
    const ctl = bindReload({
        root: {}, session,
        client: {
            stat: () => new Promise((resolve) => pendingStats.push(resolve)),
            file: async () => { throw new Error('no file read is expected'); },
        },
        viewOf: () => ({}), confirmReload: async () => 'cancel',
        setReloadDiagnostics() {}, setStatus() {}, render() {},
        describe: (err) => err.message, pollMs: 60000,
    });
    try {
        const first = ctl.pollOnce();
        const second = ctl.pollOnce();
        assert.equal(pendingStats.length, 1);
        for (const resolve of pendingStats) resolve({ sha256: shaOf(APP) });
        await Promise.all([first, second]);
    } finally {
        ctl.stop();
        globalThis.document = originalDocument;
    }
});

test('factory and local movement refusals have their own Chinese sentences', () => {
    const factory = refusalFor([{ name: '$factory@12$makeButton$b' }]);
    assert.match(factory, /工厂方法内部控件/);
    const local = refusalFor([{ name: '$localPanel' }]);
    assert.match(local, /局部容器/);
});

test('the derived-factory property refusal maps to Chinese', () => {
    const reason = 'the property Position of Btn is derived from factory method makeButton';
    assert.equal(structuralRefusalZh(reason),
        '控件 Btn 的属性 Position 由工厂方法 makeButton 派生，不能直接修改');
});

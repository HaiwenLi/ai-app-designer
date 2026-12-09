import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createSession } from '../../src/web/session.mjs';
import { bindReload } from '../../src/web/reload.mjs';

const APP = [
    'classdef Probe < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel1',
    '        Panel2',
    '        Btn',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.Panel1 = uipanel(app.UIFigure);',
    '            app.Panel1.Position = [40 40 200 200];',
    '            app.Panel2 = uipanel(app.UIFigure);',
    '            app.Panel2.Position = [260 40 200 200];',
    '            app.Btn = uibutton(app.Panel1);',
    '            app.Btn.Position = [20 20 80 22];',
    "            app.Btn.Text = 'Run';",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

const appBytes = new TextEncoder().encode(APP);
const appHash = crypto.createHash('sha256').update(APP).digest('hex');

test('W1: reapplyReload preserves disambiguated rename-cycle keys', () => {
    const file = { id: 'f1', name: 'Probe.m', kind: 'm', bytes: appBytes, sha256: appHash };
    const s = createSession();
    s.open(file);
    assert.equal(s.renameControl('Btn', 'BtnX').ok, true);
    assert.equal(s.renameControl('BtnX', 'Btn').ok, true);
    assert.equal(s.renameControl('Btn', 'BtnZ').ok, true);
    const res = s.reapplyReload({ ...file, sha256: 'bbb' });
    assert.deepEqual(res.skipped, []);
    assert.equal(s.pending.size, 3);

    const replay = createSession();
    replay.open({ ...file, sha256: 'bbb' });
    assert.equal(replay.applyEdits(s.pendingEdits()).ok, true);
    assert.equal(s.renameControl('BtnZ', 'BtnW').ok, true);
});

test('W2: deleting a container refuses when a descendant has a pending reparentControl', () => {
    const s = createSession();
    s.open({ id: 'f1', name: 'Probe.m', kind: 'm', bytes: appBytes, sha256: appHash });
    assert.equal(s.reparentControl('Btn', 'Panel2').ok, true);
    const del = s.deleteControl(['Panel1']);
    assert.equal(del.ok, false);
    assert.ok(s.current().controls.some((c) => c.name === 'Btn'));
});

test('W3: reload askPending and hash-change guards ignore stale file id or sha256', async () => {
    const prevDoc = globalThis.document;
    globalThis.document = {
        hidden: false,
        querySelector: () => null,
        addEventListener: () => {},
        removeEventListener: () => {},
    };
    let reloader = null;
    let reloader2 = null;
    try {
        let opened = { id: 'fileA', name: 'A.m', sha256: 'shaA1' };
        const pending = new Map([['Btn:Text', { kind: 'setProperty' }]]);
        const events = [];
        const session = {
            get opened() { return opened; },
            get pending() { return pending; },
            revert() { pending.clear(); events.push(`revert:${opened.id}`); },
            reapplyReload(f) { opened = f; events.push(`reapply:${f.id}`); return { skipped: [] }; },
        };
        let resolveDialog;
        reloader = bindReload({
            client: {
                async stat() { return { sha256: 'shaA2' }; },
                async file(id) { return { id, name: 'A.m', sha256: 'shaA2' }; },
            },
            session,
            root: {},
            confirmReload: () => new Promise((r) => { resolveDialog = r; }),
            openFile: async (f) => { opened = f; events.push(`open:${f.id}`); },
            viewOf: () => ({}),
            setStatus: (m) => events.push(`status:${m}`),
            setReloadDiagnostics: () => {},
            render: () => {},
            intervalMs: 60000,
        });
        const p1 = reloader.pollOnce();
        await new Promise((r) => setTimeout(r, 10));
        opened = { id: 'fileB', name: 'B.m', sha256: 'shaB1' };
        resolveDialog('discard');
        await p1;
        assert.equal(session.opened.id, 'fileB');
        assert.deepEqual(events, []);

        // sha256 changed (e.g. save completed) while readOpenFile was in flight
        opened = { id: 'fileA', name: 'A.m', sha256: 'shaA1' };
        pending.clear();
        let resolveFile;
        reloader2 = bindReload({
            client: {
                async stat() { return { sha256: 'sha_ext' }; },
                file: () => new Promise((r) => { resolveFile = r; }),
            },
            session,
            root: {},
            confirmReload: async () => 'discard',
            openFile: async (f) => { opened = f; events.push(`open:${f.sha256}`); },
            viewOf: () => ({}),
            setStatus: () => {},
            setReloadDiagnostics: () => {},
            render: () => {},
            intervalMs: 60000,
        });
        const p2 = reloader2.pollOnce();
        await new Promise((r) => setTimeout(r, 10));
        opened = { id: 'fileA', name: 'A.m', sha256: 'sha_saved' };
        resolveFile({ id: 'fileA', name: 'A.m', sha256: 'sha_ext' });
        await p2;
        assert.equal(session.opened.sha256, 'sha_saved');
        assert.deepEqual(events, []);

    } finally {
        reloader?.stop();
        reloader2?.stop();
        globalThis.document = prevDoc;
    }
});

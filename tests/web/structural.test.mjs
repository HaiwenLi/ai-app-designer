// Task 2 of version 2: the session-level behaviour of the rename op - session.renameControl
// plans at the press (the refusal why surfaces, nothing pending), adds the rename op to the
// pending set, and MIGRATES the pending records keyed onto the old name so they replay onto the
// new one. The journal records are the session's own pendingEdits() list (design 9.10), so a
// stored journal record keyed Old, rewritten after the migration, replays onto New through the
// same applyEdits path the page's 恢复未保存的修改 answer takes. Task 5 extends this file with
// the other three structural ops and the in-order replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { journalKey, readJournal, writeJournal } from '../../src/web/journal.mjs';
import { sha256Hex } from '../helpers/env.mjs';

// A small app whose every app.OldButton reference sits in the OWNED regions, so the rename
// succeeds: the binding keeps @OldButtonPushed and the binding comment keeps the old name.
const APP_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        OldAxes',
    '        OldButton',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            % Create OldAxes',
    '            app.OldAxes = uiaxes(app.UIFigure);',
    "            title(app.OldAxes, 'Trend')",
    '            app.OldAxes.Position = [20 20 300 200];',
    '            app.OldAxes.ButtonPushedFcn = createCallbackFcn(app, @OldAxesPushed, true);',
    '',
    '            % Create OldButton',
    '            app.OldButton = uibutton(app.UIFigure);',
    "            app.OldButton.Text = 'Run';",
    '            app.OldButton.Position = [340 160 100 22];',
    '            app.OldButton.ButtonPushedFcn = createCallbackFcn(app, @OldButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        % button pushed function: OldAxes',
    '        function OldAxesPushed(app, event)',
    '        end',
    '',
    '        % button pushed function: OldButton',
    '        function OldButtonPushed(app, event)',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The file after OldButton -> RunButton with the pending Text edit ('Stop') replayed onto the
// renamed control: the record the rename migrated lands on app.RunButton.Text.
const APP_AFTER_RENAME_AND_EDIT = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        OldAxes',
    '        RunButton',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '',
    '            % Create OldAxes',
    '            app.OldAxes = uiaxes(app.UIFigure);',
    "            title(app.OldAxes, 'Trend')",
    '            app.OldAxes.Position = [20 20 300 200];',
    '            app.OldAxes.ButtonPushedFcn = createCallbackFcn(app, @OldAxesPushed, true);',
    '',
    '            % Create OldButton',
    '            app.RunButton = uibutton(app.UIFigure);',
    "            app.RunButton.Text = 'Stop';",
    '            app.RunButton.Position = [340 160 100 22];',
    '            app.RunButton.ButtonPushedFcn = createCallbackFcn(app, @OldButtonPushed, true);',
    '        end',
    '',
    '    end',
    '',
    '    methods (Access = private)',
    '',
    '        % button pushed function: OldAxes',
    '        function OldAxesPushed(app, event)',
    '        end',
    '',
    '        % button pushed function: OldButton',
    '        function OldButtonPushed(app, event)',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// The records-only storage the journal.mjs takes from a Node test.
function fakeStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => {
            map.set(key, String(value));
        },
        removeItem: (key) => {
            map.delete(key);
        },
    };
}

function openedSession(bytes) {
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'sample_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return session;
}

function textOf(session, ops) {
    const [replayed] = applyOps(session.opened.model, ops);
    return serializeModel(replayed);
}

test('a pending record keyed Old replays onto New', () => {
    const session = openedSession(new TextEncoder().encode(APP_LINES.join('\n')));

    session.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" });
    assert.equal(session.pending.size, 1);
    assert.equal(session.state().version, 2);

    const answer = session.renameControl('OldButton', 'RunButton');
    assert.deepEqual(answer, { ok: true });

    // the rename op goes first, then the migrated record, re-keyed onto the new name
    assert.deepEqual([...session.pending.keys()], ['rename:OldButton', 'RunButton:Text']);
    const record = session.pending.get('RunButton:Text');
    assert.equal(record.kind, 'setProperty');
    assert.equal(record.control, 'RunButton');
    assert.equal(record.expect, "            app.RunButton.Text = 'Run';",
        'the record is re-anchored on the line the rename writes');
    assert.equal(record.text, "            app.RunButton.Text = 'Stop';");

    // the replay - the no-reload apply a save writes - lands the pending record on New
    const text = textOf(session, [...session.pending.values()]);
    assert.equal(text, APP_AFTER_RENAME_AND_EDIT.join('\n'),
        'the migrated record replays onto the renamed control');
    assert.ok(!text.includes('app.OldButton'), 'no app.OldButton reference is left owned');
    assert.ok(text.includes('@OldButtonPushed'), 'the method name kept the old name');
});

test('a stored journal record keyed Old replays onto New', () => {
    const bytes = new TextEncoder().encode(APP_LINES.join('\n'));
    const storage = fakeStorage();
    const key = journalKey('sample_app.m', sha256Hex(bytes).toLowerCase());

    // the page stores the pending records after every change: the record is keyed Old
    const sessionA = openedSession(bytes);
    sessionA.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" });
    writeJournal(storage, key, sessionA.pendingEdits());
    const stored = readJournal(storage, key);
    assert.deepEqual(stored, [
        { kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" },
    ], 'the journal holds the record under the old name before the rename');

    // the rename migrates the pending set, so the sync's next write stores the migrated
    // records - the rename entry first, then the records the rename re-keyed
    assert.deepEqual(sessionA.renameControl('OldButton', 'RunButton'), { ok: true });
    writeJournal(storage, key, sessionA.pendingEdits());
    const migrated = readJournal(storage, key);
    assert.deepEqual(migrated, [
        {
            kind: 'renameControl',
            control: '',
            prop: '',
            value: null,
            from: 'OldButton',
            to: 'RunButton',
        },
        { kind: 'setProperty', control: 'RunButton', prop: 'Text', value: "'Stop'" },
    ], 'the stored record keyed Old became a record keyed New, the rename entry before it');

    // a fresh session over the same bytes replays the stored records in order - the same path
    // the page's journal answer takes - and the record lands on New
    const sessionB = openedSession(bytes);
    const answer = sessionB.applyEdits(migrated);
    assert.deepEqual(answer, { ok: true });
    assert.deepEqual([...sessionB.pending.keys()], [...sessionA.pending.keys()],
        'the replay rebuilt the migrated pending set');
    assert.equal(
        textOf(sessionB, [...sessionB.pending.values()]),
        textOf(sessionA, [...sessionA.pending.values()]),
        'the replayed file equals the no-reload apply');
    assert.equal(textOf(sessionB, [...sessionB.pending.values()]),
        APP_AFTER_RENAME_AND_EDIT.join('\n'));
});

test('a refusal at the press surfaces the why and nothing is pending', () => {
    const session = openedSession(new TextEncoder().encode(APP_LINES.join('\n')));
    const version = session.state().version;

    assert.deepEqual(session.renameControl('OldButton', 'while'),
        { ok: false, why: 'the name while is a MATLAB keyword, so the rename is refused' });
    assert.deepEqual(session.renameControl('Ghost', 'Whatever'), {
        ok: false,
        why: 'the file does not create a control called Ghost, so no operation can name it',
    });
    assert.deepEqual(session.renameControl('OldButton', 'OldAxes'),
        { ok: false, why: 'the name OldAxes is taken in the file, so the rename is refused' });
    assert.equal(session.pending.size, 0, 'a refused rename queues nothing');
    assert.equal(session.state().version, version, 'a refused rename changes nothing');
    assert.equal(session.state().dirty, false);

    // no file open refuses too
    assert.deepEqual(createSession().renameControl('A', 'B'), { ok: false, why: 'no file is open' });
});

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
import { structuralRefusalZh } from '../../src/web/gestures.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { rectsOf } from '../../src/core/rectsOf.mjs';
import { controlRects } from '../../src/core/controlRects.mjs';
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

// ===========================================================================
// Task 5: the other three structural ops on the session - delete, reparent, reorder - the
// pending-set fold rules of design 7.6, the journal's structural entries, and the in-order
// replay of a reload.

// A two-panel app for the reparent: Btn sits in PanelA and moves onto PanelB.
const TWO_PANEL_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        PanelA',
    '        PanelB',
    '        Btn',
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
    '            % Create PanelA',
    '            app.PanelA = uipanel(app.UIFigure);',
    '            app.PanelA.Position = [20 20 200 260];',
    '',
    '            % Create PanelB',
    '            app.PanelB = uipanel(app.UIFigure);',
    '            app.PanelB.Position = [240 20 200 260];',
    '',
    '            % Create Btn',
    '            app.Btn = uibutton(app.PanelA);',
    '            app.Btn.Position = [30 30 100 22];',
    '        end',
    '',
    '    end',
    'end',
    '',
];

// A three-panel app for the reparent replacement: Btn opens in PanelA and can be dropped
// on PanelB or PanelC. PanelA [20 20], PanelB [240 20], PanelC [400 20] - their drawable
// origins [21 21], [241 21], [401 21]; Btn opens at [30 30] = absolute [51 51].
const THREE_PANEL_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        PanelA',
    '        PanelB',
    '        PanelC',
    '        Btn',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    '',
    '            % Create UIFigure',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 640 320];',
    '',
    '            % Create PanelA',
    '            app.PanelA = uipanel(app.UIFigure);',
    '            app.PanelA.Position = [20 20 200 260];',
    '',
    '            % Create PanelB',
    '            app.PanelB = uipanel(app.UIFigure);',
    '            app.PanelB.Position = [240 20 200 260];',
    '',
    '            % Create PanelC',
    '            app.PanelC = uipanel(app.UIFigure);',
    '            app.PanelC.Position = [400 20 200 260];',
    '',
    '            % Create Btn',
    '            app.Btn = uibutton(app.PanelA);',
    '            app.Btn.Position = [30 30 100 22];',
    '        end',
    '',
    '    end',
    'end',
    '',
];

function encode(lines) {
    return new TextEncoder().encode(lines.join('\n'));
}

// The drawable origin [x, y] of a control in the model's absolute rect table - the same table
// the reparent re-expresses a Position through (V5's rule: the test computes both frames).
function drawOriginOf(model, name) {
    const row = controlRects(rectsOf(model)).find((entry) => entry.name === name);
    assert.ok(row !== undefined, `the model has a row for ${name}`);
    return [row.drawX, row.drawY];
}

test('each structural method plans at the press, and a refusal queues nothing', () => {
    const session = openedSession(encode(APP_LINES));
    const version = session.state().version;

    assert.deepEqual(session.deleteControl(['Ghost']), {
        ok: false,
        why: 'the file does not create a control called Ghost, so no operation can name it',
    });
    assert.equal(session.deleteControl('OldButton').ok, false,
        'a delete must be given an array of names');
    assert.equal(session.deleteControl([]).ok, false, 'a delete must name at least one control');
    assert.deepEqual(session.reorderControl('OldButton', 'forward'), {
        ok: false,
        why: "the control OldButton is already the last of its parent's children, so it "
            + 'cannot move forward',
    });
    assert.equal(session.reorderControl('OldButton', 'sideways').ok, false);
    assert.deepEqual(session.reparentControl('OldButton', 'NoPanel'), {
        ok: false,
        why: 'the file has no control NoPanel to place the control in, so the reparent is refused',
    });
    assert.deepEqual(session.reparentControl('OldButton', 'OldButton'), {
        ok: false,
        why: 'the parent OldButton is not a container that positions its children by pixels, '
            + 'so the reparent is refused',
    });

    // no file open refuses on every method
    assert.deepEqual(createSession().deleteControl(['A']), { ok: false, why: 'no file is open' });
    assert.deepEqual(createSession().reparentControl('A', 'B'), { ok: false, why: 'no file is open' });
    assert.deepEqual(createSession().reorderControl('A', 'forward'), { ok: false, why: 'no file is open' });

    assert.equal(session.pending.size, 0, 'a refused op queues nothing');
    assert.equal(session.state().version, version, 'a refused op changes nothing');
    assert.equal(session.state().dirty, false);
});

test('a delete drops the set\'s pending records and records a structural journal entry', () => {
    const bytes = encode(APP_LINES);
    const session = openedSession(bytes);

    session.applyEdit({ kind: 'setPosition', control: 'OldAxes', value: [25, 25, 300, 200] });
    session.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" });
    assert.deepEqual([...session.pending.keys()], ['OldAxes:Position', 'OldButton:Text']);

    assert.deepEqual(session.deleteControl(['OldAxes']), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['OldButton:Text', 'delete:OldAxes'],
        'the deleted control\'s pending record is dropped, the survivor\'s kept');
    assert.equal(session.state().dirty, true);
    assert.equal(session.state().version, 4, 'the press grows the version');
    assert.deepEqual(session.state().selection, [], 'the deleted names leave the selection');

    // the journal carries the records and the structural entry beside them
    const storage = fakeStorage();
    const key = journalKey('sample_app.m', sha256Hex(bytes).toLowerCase());
    writeJournal(storage, key, session.pendingEdits());
    const stored = readJournal(storage, key);
    assert.deepEqual(stored, [
        { kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" },
        {
            kind: 'structural',
            control: '',
            prop: '',
            value: null,
            op: { kind: 'deleteControl', names: ['OldAxes'] },
        },
    ], 'the structural op stands in the journal beside the records');

    // a fresh session replays the journal IN ORDER - the same path the page's answer takes
    const replayed = openedSession(bytes);
    assert.deepEqual(replayed.applyEdits(stored), { ok: true });
    assert.deepEqual([...replayed.pending.keys()], [...session.pending.keys()]);
    const text = textOf(replayed, [...replayed.pending.values()]);
    assert.equal(text, textOf(session, [...session.pending.values()]),
        'the replay equals the no-reload apply');
    assert.ok(!text.includes('OldAxes'), 'the declaration, the block and the sole method are gone');
    assert.ok(text.includes("app.OldButton.Text = 'Stop';"), 'the surviving record replays');
});

test('an edit and the other structural ops refuse on a pending delete', () => {
    const session = openedSession(encode(APP_LINES));
    assert.deepEqual(session.deleteControl(['OldButton']), { ok: true });

    assert.deepEqual(
        session.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'X'" }),
        { ok: false, why: '该控件在待定的删除中' });
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'OldButton', value: [0, 0, 10, 10] }),
        { ok: false, why: '该控件在待定的删除中' });
    assert.deepEqual(session.applyEdit({
        kind: 'addCallback', control: 'OldButton', prop: 'ButtonPushedFcn',
    }), { ok: false, why: '该控件在待定的删除中' });
    assert.deepEqual(session.renameControl('OldButton', 'NewName'), {
        ok: false, why: '该控件在待定的删除中' });
    assert.deepEqual(session.reparentControl('OldButton', ''), {
        ok: false, why: '该控件在待定的删除中' });
    assert.deepEqual(session.reorderControl('OldButton', 'forward'), {
        ok: false, why: '该控件在待定的删除中' });
    assert.deepEqual(session.deleteControl(['OldButton']), {
        ok: false, why: '该控件在待定的删除中' });

    // another control's delete still goes
    assert.deepEqual(session.deleteControl(['OldAxes']), { ok: true });
});

test('deleting a draft cancels its placement op', () => {
    const session = openedSession(encode(APP_LINES));
    assert.deepEqual(session.applyEdit({
        kind: 'addControl',
        parent: '',
        position: [30, 250, 90, 22],
        components: [{ name: 'NewBtn', type: 'uibutton', variant: '', props: [] }],
    }), { ok: true });
    assert.equal(session.state().dirty, true);

    assert.deepEqual(session.deleteControl(['NewBtn']), { ok: true });
    assert.equal(session.pending.size, 0, 'the placement op is gone');
    assert.equal(session.state().dirty, false);
});

test('a drag and a pending reparent fold into one another', () => {
    const bytes = encode(TWO_PANEL_LINES);
    const model = openedSession(bytes).opened.model;
    const [ax, ay] = drawOriginOf(model, 'PanelA');
    const [bx, by] = drawOriginOf(model, 'PanelB');

    // Ruling 2 of the review-fixes design: a drag BEFORE the drop speaks the OLD parent's
    // frame - the layout still holds Btn in PanelA - and the reparent's migration rebases
    // the record behind the op. A drag AFTER the drop speaks the NEW parent's frame
    // already (filePositionOf converts through the current layout, whose press-time rows
    // sit under the new parent), so the fold writes it as it stands. Each drag is chosen
    // to land Position [40 60 100 22] in PanelB's drawable frame.
    const dragOldFrame = {
        kind: 'setPosition',
        control: 'Btn',
        value: [40 + bx - ax, 60 + by - ay, 100, 22],
    };
    const dragNewFrame = { kind: 'setPosition', control: 'Btn', value: [40, 60, 100, 22] };

    // the drag first, the reparent second: the record migrates behind the op
    const draggedFirst = openedSession(bytes);
    assert.deepEqual(draggedFirst.applyEdit(dragOldFrame), { ok: true });
    assert.deepEqual(draggedFirst.reparentControl('Btn', 'PanelB'), { ok: true });
    assert.deepEqual([...draggedFirst.pending.keys()], ['reparent:Btn', 'Btn:Position']);

    // the reparent first, the drag second: the drag folds into the op, no second conversion
    const reparentedFirst = openedSession(bytes);
    assert.deepEqual(reparentedFirst.reparentControl('Btn', 'PanelB'), { ok: true });
    assert.deepEqual(reparentedFirst.applyEdit(dragNewFrame), { ok: true });
    assert.deepEqual([...reparentedFirst.pending.keys()], ['reparent:Btn', 'Btn:Position']);

    // both orders land the dragged Position [40 60 100 22] in PanelB's drawable frame
    const textA = textOf(draggedFirst, [...draggedFirst.pending.values()]);
    const textB = textOf(reparentedFirst, [...reparentedFirst.pending.values()]);
    assert.equal(textB, textA, 'the two orders land the same file');
    assert.ok(textB.includes('app.Btn.Position = [40 60 100 22];'), textB);
});

test('a drag after a pending reparent folds without a second conversion', () => {
    // Review P1: filePositionOf converts the drag through the CURRENT layout, and while
    // the reparent is pending the press-time rows already sit under the new parent - the
    // value the edit carries is PanelB's frame. The fold must write it as it stands; a
    // second rebase would subtract PanelB's drawable origin once more (the 21 px
    // title-inset class: [50 60] would land [-170 60] at base, since PanelA's drawable
    // origin is [21 21] and PanelB's is [241 21]).
    const bytes = encode(TWO_PANEL_LINES);
    const session = openedSession(bytes);
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });

    // [50 60] is expressed in PanelB's drawable frame - what filePositionOf would send
    assert.deepEqual(session.applyEdits([
        { kind: 'setPosition', control: 'Btn', value: [50, 60, 100, 22] },
    ]), { ok: true });

    // the pending record's position IS the dragged value, on the line the op writes
    const record = session.pending.get('Btn:Position');
    assert.ok(record !== undefined, 'the drag folded into the pending reparent');
    assert.ok(record.text.includes('app.Btn.Position = [50 60 100 22];'), record.text);

    // the trial replay lands exactly there: the op first, the folded record behind it
    const text = textOf(session, [...session.pending.values()]);
    assert.ok(text.includes('app.Btn = uibutton(app.PanelB);'), text);
    assert.ok(text.includes('app.Btn.Position = [50 60 100 22];'), text);
});

test('a snap-back to the opened position keeps a history step, and its undo restores the record', () => {
    // Review P2: the snap-back removes the folded record and the property returns to the
    // opened value - and the edit still answers the change it made, so a step exists and
    // the move is undoable. The sentinel is the opened spot expressed in PanelB's frame
    // ([-190 30] = absolute [51 51], the cross-review fix round's honest frame): the fold
    // compares the edit against the opened value rebased into the pending op's parent's
    // frame, not against the opened model's own PanelA numbers.
    const bytes = encode(TWO_PANEL_LINES);
    const session = openedSession(bytes);
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });

    // a folded drag in PanelB's frame
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [50, 60, 100, 22] }),
        { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position']);

    // the snap-back: the opened spot in the pending op's parent's frame
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [-190, 30, 100, 22] }),
        { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn'],
        'the snap-back removes the folded record');
    assert.equal(session.state().canUndo, true, 'the snap-back took a step of its own');

    // its undo restores the folded record with the dragged value, its redo makes the
    // snap-back again
    assert.deepEqual(session.undo(), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position'],
        'the undo restores the folded record');
    const record = session.pending.get('Btn:Position');
    assert.ok(record.text.includes('app.Btn.Position = [50 60 100 22];'), record.text);
    assert.deepEqual(session.redo(), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn'],
        'the redo makes the snap-back again');
});

// ===========================================================================
// The reparent replacement flow (the cross-review fix round): a second drop REPLACES
// the pending reparent, its record migrates from the replaced op's target frame, and a
// refusal leaves the pending maps as they were.

test('a plain second reparent replaces the pending one', () => {
    // P1: the trial must compose the new op alone, not the replaced op beside it - the
    // old op rewrites the creation line first and the new op's expect would not match.
    const session = openedSession(encode(THREE_PANEL_LINES));
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });

    assert.deepEqual(session.reparentControl('Btn', 'PanelC'), { ok: true },
        'the second drop replaces the pending reparent');
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn']);

    const text = textOf(session, [...session.pending.values()]);
    assert.ok(text.includes('app.Btn = uibutton(app.PanelC);'), text);
    assert.ok(text.includes('app.Btn.Position = [-350 30 100 22];'), text,
        'the opened absolute spot [51 51] in PanelC\'s frame');
});

test('a folded second reparent rebases the record from the replaced target frame', () => {
    // P2: the folded record's numbers stand in PanelB's frame once the first reparent is
    // pending, so the replacement rebases them from PanelB, not from the opened PanelA.
    // The drag to B-frame [-180 40] is absolute [61 61]; in PanelC's frame that is
    // [-340 40]. recordValues agrees in the new frame (the pendingEdits value below).
    const session = openedSession(encode(THREE_PANEL_LINES));
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [-180, 40, 100, 22] }),
        { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position']);

    assert.deepEqual(session.reparentControl('Btn', 'PanelC'), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position']);

    const text = textOf(session, [...session.pending.values()]);
    assert.ok(text.includes('app.Btn = uibutton(app.PanelC);'), text);
    assert.ok(text.includes('app.Btn.Position = [-340 40 100 22];'), text,
        'the drag lands where the user released it');
    assert.deepEqual(
        session.pendingEdits().find((entry) => entry.control === 'Btn'
            && entry.prop === 'Position').value,
        [-340, 40, 100, 22], 'recordValues stands in the new frame');

    // a third drop threads the frame again, PanelC's -> PanelB's: the same drag lands
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });
    const third = textOf(session, [...session.pending.values()]);
    assert.ok(third.includes('app.Btn = uibutton(app.PanelB);'), third);
    assert.ok(third.includes('app.Btn.Position = [-180 40 100 22];'), third,
        'the record reads the frame the last migration left it in');
});

test('the snap-back fires at the honest opened spot', () => {
    // P3: the fold's as-opened comparison uses the opened value rebased into the pending
    // op's parent's frame. [-190 30] is the true opened spot in PanelB's frame (absolute
    // [51 51]); at base the A-frame numbers remove the record instead of this one.
    const session = openedSession(encode(THREE_PANEL_LINES));
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [-180, 40, 100, 22] }),
        { ok: true });

    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [-190, 30, 100, 22] }),
        { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn'],
        'the honest snap-back removes the record');
    assert.equal(session.state().canUndo, true, 'the snap-back took a step of its own');

    assert.deepEqual(session.undo(), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position'],
        'the undo restores the folded record');
    const record = session.pending.get('Btn:Position');
    assert.ok(record.text.includes('app.Btn.Position = [-180 40 100 22];'), record.text);
    assert.deepEqual(session.redo(), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn'],
        'the redo makes the snap-back again');
});

test('a refused replacement leaves the pending maps byte-identical', () => {
    // P4: the pending delete of PanelC makes the replacement's replay refuse at the plan
    // stage (the parent is gone from the replayed lines). At base the record and its value
    // were deleted before the trial and never restored; the fix must not touch them.
    const session = openedSession(encode(THREE_PANEL_LINES));
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [-180, 40, 100, 22] }),
        { ok: true });
    assert.deepEqual(session.deleteControl(['PanelC']), { ok: true });
    assert.deepEqual([...session.pending.keys()],
        ['reparent:Btn', 'Btn:Position', 'delete:PanelC']);

    const recordBefore = session.pending.get('Btn:Position');
    const editsBefore = session.pendingEdits();
    const answer = session.reparentControl('Btn', 'PanelC');
    assert.equal(answer.ok, false, 'a reparent into a pending-deleted parent refuses');
    assert.equal(session.pending.get('Btn:Position'), recordBefore,
        'the refusal leaves the folded record, the very object');
    assert.deepEqual([...session.pending.keys()],
        ['reparent:Btn', 'Btn:Position', 'delete:PanelC'],
        'the refusal leaves the pending map byte-identical');
    assert.deepEqual(session.pendingEdits(), editsBefore,
        'the refusal leaves recordValues byte-identical');
});

test('undoing the first folded drag removes the record and stands at the opened spot', () => {
    // P5 (regression guard): green at base through the frame-confused comparison; after
    // the fix it holds by construction - the step's before-value is the opened value in
    // the pending op's frame, so the undo's comparison removes the record honestly.
    const session = openedSession(encode(THREE_PANEL_LINES));
    assert.deepEqual(session.reparentControl('Btn', 'PanelB'), { ok: true });
    assert.deepEqual(
        session.applyEdit({ kind: 'setPosition', control: 'Btn', value: [50, 60, 100, 22] }),
        { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position']);

    assert.deepEqual(session.undo(), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn'],
        'the undo of the first folded drag removes the record');
    const text = textOf(session, [...session.pending.values()]);
    assert.ok(text.includes('app.Btn.Position = [-190 30 100 22];'), text,
        'PanelB frame [-190 30] is the opened absolute spot [51 51]');
});

test('a reload replays records and structural entries in order, equal to a no-reload apply', async () => {
    const bytes0 = encode(APP_LINES);
    const session = openedSession(bytes0);
    session.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" });
    assert.deepEqual(session.deleteControl(['OldAxes']), { ok: true });

    // the disk changes without moving a line: every pending op replays
    const changed = APP_LINES.map((line) => line.replace('[100 100 480 320]', '[100 100 480 321]'));
    const bytes1 = encode(changed);
    const reload = session.reapplyReload({ bytes: bytes1, sha256: sha256Hex(bytes1).toLowerCase() });
    assert.deepEqual(reload.skipped, [], 'nothing was skipped');
    assert.deepEqual([...session.pending.keys()], ['OldButton:Text', 'delete:OldAxes']);

    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);

    // the same ops pressed fresh on the changed file - no reload - answer the same bytes
    const fresh = openedSession(bytes1);
    fresh.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" });
    assert.deepEqual(fresh.deleteControl(['OldAxes']), { ok: true });
    const freshPlan = await fresh.planSave(fresh.opened.sha256);
    assert.equal(freshPlan.ok, true);
    assert.ok(Buffer.from(plan.bytes).equals(Buffer.from(freshPlan.bytes)),
        'the file after the replay equals the no-reload apply');

    // a disk change that moves the record's anchored line skips it and says so
    const bytes2 = encode(['% a comment inserted above', ...APP_LINES]);
    const second = session.reapplyReload({ bytes: bytes2, sha256: sha256Hex(bytes2).toLowerCase() });
    assert.equal(second.skipped.length, 1);
    assert.ok(second.skipped[0].includes('已跳过'), second.skipped[0]);
    assert.deepEqual([...session.pending.keys()], ['delete:OldAxes'],
        'the structural op survived, the shifted record is gone');
});

test('the save plan reports that callback methods keep their names', async () => {
    const session = openedSession(encode(APP_LINES));
    assert.deepEqual((await session.planSave(session.opened.sha256)).notes, [],
        'no rename pending, no note');

    session.applyEdit({ kind: 'setProperty', control: 'OldButton', prop: 'Text', value: "'Stop'" });
    assert.deepEqual((await session.planSave(session.opened.sha256)).notes, [],
        'a property edit alone says nothing of the methods');

    assert.deepEqual(session.renameControl('OldButton', 'RunButton'), { ok: true });
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);
    assert.deepEqual(plan.notes, ['回调方法名与其绑定注释保持原名（App Designer 的行为）'],
        'the rename\'s success path tells the save report design 7.3\'s sentence');
});

test('a draft\'s reparent folds into its placement op', () => {
    const session = openedSession(encode(TWO_PANEL_LINES));
    assert.deepEqual(session.applyEdit({
        kind: 'addControl',
        parent: 'PanelA',
        position: [10, 10, 80, 22],
        components: [{ name: 'NewBtn', type: 'uibutton', variant: '', props: [] }],
    }), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['addControl:NewBtn']);

    // design 7.4: the draft's parent and position change in place - no second op joins
    assert.deepEqual(session.reparentControl('NewBtn', 'PanelB'), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['addControl:NewBtn'],
        'the placement op is the only pending record');
    const [op] = [...session.pending.values()];
    assert.equal(op.kind, 'addControl');
    assert.equal(op.parent, 'PanelB');
    const [ax, ay] = drawOriginOf(session.opened.model, 'PanelA');
    const [bx, by] = drawOriginOf(session.opened.model, 'PanelB');
    assert.deepEqual(op.position, [(ax + 10) - bx, (ay + 10) - by, 80, 22],
        'the draft\'s position is re-expressed in PanelB\'s drawable frame');
    assert.equal(session.state().dirty, true);
});

test('a rename chains on the renamed model', () => {
    const session = openedSession(encode(APP_LINES));
    assert.deepEqual(session.renameControl('OldButton', 'MidName'), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['rename:OldButton']);

    // the second press plans against current(), the model the first rename replays to -
    // opened.model still holds the old name, so planning there would refuse outright
    assert.deepEqual(session.renameControl('MidName', 'EndName'), { ok: true });
    assert.deepEqual([...session.pending.keys()], ['rename:OldButton', 'rename:MidName'],
        'the second rename joins after the first, before the records it re-keys');

    session.applyEdit({ kind: 'setProperty', control: 'EndName', prop: 'Text', value: "'Go'" });
    const text = textOf(session, [...session.pending.values()]);
    assert.ok(text.includes('app.EndName = uibutton(app.UIFigure);'), text);
    assert.ok(text.includes("app.EndName.Text = 'Go';"), 'the chain\'s record lands on the final name');
    assert.ok(!text.includes('app.MidName'), text);
    assert.ok(!text.includes('app.OldButton'), text);
    assert.ok(text.includes('@OldButtonPushed'), 'the method kept the original name');
});

test('the structural refusals say the page\'s Chinese', () => {
    // every planner sentence the drop path and the session methods can reach, mapped
    assert.equal(structuralRefusalZh(
        'the parent PanelB is the control PanelA itself or one of its descendants, '
        + 'so the reparent is refused'),
        '不能把 PanelA 移入它自己或它的子控件 PanelB 中');
    assert.equal(structuralRefusalZh(
        'the parent Ghost is not a container that positions its children by pixels, '
        + 'so the reparent is refused'),
        '父控件 Ghost 不是按像素放置子控件的容器');
    assert.equal(structuralRefusalZh(
        'the control C is placed by a grid, so it has no position of its own'),
        '此控件由网格布局放置');
    assert.equal(structuralRefusalZh(
        'the control UIFigure is the app root itself, so the reparent is refused'),
        'UIFigure 是应用根，不能移入其他容器');
    assert.equal(structuralRefusalZh(
        'a later statement (line 12) assigns A.Position a value that is not a literal, '
        + 'so this edit could be overridden at run time'),
        '第 12 行的语句会在运行时由别的语句覆盖');
    assert.equal(structuralRefusalZh(
        'the Position of A is written across continuation lines, so it must stand on '
        + 'one line before it can be reparented'),
        '控件 A 的 Position 跨行书写，须写成一行后才能重挂');
    // the shared-line refusal's reparented tail (the fix round): the same family, the
    // Position that shares its line with another statement
    assert.equal(structuralRefusalZh(
        'the Position of A shares its line with another statement, so it must stand on '
        + 'its own line before it can be reparented'),
        '控件 A 的 Position 与其他语句同行，须独占一行后才能重挂');
    assert.equal(structuralRefusalZh(
        'the Position of A is written across continuation lines, so it must stand on '
        + 'one line before it can be edited'),
        '控件 A 的 Position 跨行书写，须写成一行后才能修改');
    assert.equal(structuralRefusalZh(
        'the file has no control DraftPanel to place the control in, so the reparent is refused'),
        '文件里没有控件 DraftPanel');
    assert.equal(structuralRefusalZh('该控件在待定的删除中'), '该控件在待定的删除中',
        'the session\'s own fold words pass through');
});

// The drag / resize / nudge legs: their setPosition refusals come from the session's
// applyEdits, and the three say sites (gestures' endDrag, endResize, nudgeSelection) map
// the why through structuralRefusalZh before it is said - the mapping this file pins above.
// The say calls themselves are DOM-bound (ruling 6): this pins the seam they sit on.
const CONTINUATION_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '        Button',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.Button = uibutton(app.UIFigure);',
    "            app.Button.Text = 'Run';",
    '            app.Button.Position = [30 40 ...',
    '                100 22];',
    '        end',
    '    end',
    'end',
    '',
];

test('a position edit on a continuation-line Position refuses with the mapped words', () => {
    const session = openedSession(encode(CONTINUATION_LINES));

    const answer = session.applyEdits([
        { kind: 'setPosition', control: 'Button', value: [10, 30, 100, 22] },
    ]);
    assert.equal(answer.ok, false);
    assert.equal(answer.why,
        'the Position of Button is written across continuation lines, so it must '
            + 'stand on one line before it can be edited');
    assert.equal(structuralRefusalZh(answer.why),
        '控件 Button 的 Position 跨行书写，须写成一行后才能修改');
});

// ===========================================================================
// Session atomicity (the review-fixes slice, task 3): the draft fold's empty-value rule -
// a draft property edited to '' means the row LEAVES the draft's props - and the undo/redo
// step's rollback - a step whose later edit refuses leaves the maps, the stacks and the
// version exactly as they were.

// A three-button app: NewBtn binds no callback yet, so an addCallback edit of it can go,
// and its Text is a plain assignment line the save can rewrite.
const NEWBTN_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        OldAxes',
    '        OldButton',
    '        NewBtn',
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
    '',
    '            % Create NewBtn',
    '            app.NewBtn = uibutton(app.UIFigure);',
    "            app.NewBtn.Text = 'Go';",
    '            app.NewBtn.Position = [340 40 100 22];',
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

test('undoing a draft property\'s first edit removes the row, it does not leave a bare value', () => {
    const session = openedSession(encode(APP_LINES));
    assert.deepEqual(session.applyEdit({
        kind: 'addControl',
        parent: '',
        position: [30, 250, 90, 22],
        components: [{ name: 'NewBtn', type: 'uibutton', variant: '', props: [] }],
    }), { ok: true });

    // the inspector's first edit of a NEW property: the fold creates the row, and the step
    // records before '' - the value the property had, no row meaning no value
    assert.deepEqual(session.applyEdit({
        kind: 'setProperty', control: 'NewBtn', prop: 'Text', value: "'Stop'",
    }), { ok: true });
    const [op] = [...session.pending.values()];
    assert.deepEqual(op.components[0].props, [{ name: 'Text', value: "'Stop'" }]);
    assert.equal(session.state().canUndo, true);

    // the undo replays before '': the row LEAVES the draft's props - no row holds the empty
    // string, so the replayed text carries no bare `= ;` the save's syntax gate would refuse
    assert.deepEqual(session.undo(), { ok: true });
    const [undone] = [...session.pending.values()];
    assert.deepEqual(undone.components[0].props, [],
        'the row leaves the draft\'s props instead of holding \'\'');
    const text = textOf(session, [...session.pending.values()]);
    assert.ok(!text.includes('app.NewBtn.Text'), text);

    // the redo makes the row again - the empty value never re-creates it as a bare ''
    assert.deepEqual(session.redo(), { ok: true });
    const [redone] = [...session.pending.values()];
    assert.deepEqual(redone.components[0].props, [{ name: 'Text', value: "'Stop'" }]);
});

test('a redo whose second edit refuses leaves the pending state byte-identical', async () => {
    const session = openedSession(encode(NEWBTN_LINES));

    // a real step of two edits: the text, then the new binding - both go at the press
    assert.deepEqual(session.applyEdits([
        { kind: 'setProperty', control: 'NewBtn', prop: 'Text', value: "'Stop'" },
        { kind: 'addCallback', control: 'NewBtn', prop: 'ButtonPushedFcn' },
    ]), { ok: true });

    // a further step on top, so the saved Text is not this step's own 'Stop'
    assert.deepEqual(session.applyEdit(
        { kind: 'setProperty', control: 'NewBtn', prop: 'Text', value: "'Halt'" }), { ok: true });

    // the save forgets the records and KEEPS the history - its steps hold values, so the
    // undos replay on the saved model
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true);
    session.markSaved(plan.bytes, session.opened.sha256, new Date(0));

    // both steps taken back: the text stands at its opened value again, and the undo of the
    // added callback cleared the binding's record (its before was '')
    assert.deepEqual(session.undo(), { ok: true });
    assert.deepEqual(session.undo(), { ok: true });
    const editsBefore = session.pendingEdits();
    assert.deepEqual(editsBefore, [
        { kind: 'setProperty', control: 'NewBtn', prop: 'Text', value: "'Go'" },
    ], 'both steps are taken back: the text is the opened value, the binding is gone');
    const recordBefore = session.pending.get('NewBtn:Text');
    const version = session.state().version;

    // the redo of the two-edit step: the text edit applies, then the binding edit refuses -
    // the saved file already binds ButtonPushedFcn, and the save forgot the record
    const answer = session.redo();
    assert.equal(answer.ok, false);
    assert.equal(answer.why,
        'the callback ButtonPushedFcn of NewBtn is already bound, to the method NewBtnButtonPushed');

    // the failed call changes nothing: the maps hold what they held, the stacks are
    // unmoved, the version did not grow
    assert.deepEqual(session.pendingEdits(), editsBefore,
        'the failed redo leaves the pending records byte-identical');
    assert.equal(session.pending.get('NewBtn:Text'), recordBefore,
        'the record that was there is still there, the very object');
    assert.equal(session.pending.has('NewBtn:ButtonPushedFcn'), false,
        'the record that was absent is still absent');
    assert.equal(session.state().canUndo, false, 'the undo stack is unchanged');
    assert.equal(session.state().canRedo, true, 'the redo stack is unchanged');
    assert.equal(session.state().version, version, 'the version did not grow');
});

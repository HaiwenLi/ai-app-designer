// G2C2 / INVARIANTS 1 (ruling C5, verified reachable): the draft reparent fold applies the
// reparent planner's parent rules. The fold re-expresses the draft's Position through
// originOfParent, which answers a silent [0, 0] for a parent with no drawable area - the
// same parent the opened path's planner refuses - so the fold refuses here too, with the
// planner's own sentence; into the figure and into a panel with a frame it still folds and
// re-expresses. On the base commit the fold accepts the drawable-less parent and
// re-expresses through [0, 0]; that pin was proven RED at b67bd7f. session.mjs is
// DOM-free, so the fold is pinned here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { fixtureBytes, sha256Hex } from '../helpers/env.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';

async function openedSessionOf(name, text) {
    const bytes = new TextEncoder().encode(text);
    const session = createSession();
    session.open({
        id: 'f1',
        name,
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return session;
}

async function canvasSession() {
    const bytes = await fixtureBytes('canvas_app.m');
    const session = createSession();
    session.open({
        id: 'f1',
        name: 'canvas_app.m',
        bytes,
        sha256: sha256Hex(bytes).toLowerCase(),
    });
    return session;
}

function placeDraft(session) {
    const placed = session.applyEdit({
        kind: 'addControl',
        parent: '',
        position: [20, 20, 80, 22],
        components: [{ name: 'DraftButton', type: 'uibutton', variant: '', props: [] }],
    });
    assert.equal(placed.ok, true, placed.why);
}

// A panel the file creates but never gives a Position: it exists, and it has no drawable
// area - the originOfParent table answers [0, 0] for it.
const NO_FRAME_LINES = [
    'classdef noframe_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        BarePanel',
    '    end',
    '    methods (Access = public)',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '            app.BarePanel = uipanel(app.UIFigure);',
    '        end',
    '    end',
    'end',
    '',
];

test('a draft reparented into a drawable-less parent refuses with the planner sentence', async () => {
    const session = await openedSessionOf('noframe_app.m', NO_FRAME_LINES.join('\n'));
    placeDraft(session);
    const answer = session.reparentControl('DraftButton', 'BarePanel');
    assert.equal(answer.ok, false, 'the fold must refuse a parent with no drawable area');
    assert.equal(answer.why,
        'the parent BarePanel is not a container that positions its children by pixels, '
        + 'so the reparent is refused');
});

test('a draft reparented into the figure still folds and re-expresses', async () => {
    const session = await canvasSession();
    placeDraft(session);
    const answer = session.reparentControl('DraftButton', '$root');
    assert.equal(answer.ok, true, answer.why);
    const op = session.pending.get('addControl:DraftButton');
    assert.equal(op.parent, '', 'the fold re-parented the draft onto the figure');
    assert.deepEqual(op.position, [20, 20, 80, 22], 'the root frame is the origin frame');
});

test('a draft reparented into a panel with a frame folds and re-expresses', async () => {
    const session = await canvasSession();
    placeDraft(session);
    const answer = session.reparentControl('DraftButton', 'Panel');
    assert.equal(answer.ok, true, answer.why);
    const op = session.pending.get('addControl:DraftButton');
    assert.equal(op.parent, 'Panel', 'the fold re-parented the draft onto the panel');
    // the re-expressed position must replay at the save (the [20 20] root-frame point sits
    // just off the panel's drawable origin, so the frame math answers [-1 -1] here)
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true, `the save replays cleanly: ${plan.problems.join('; ')}`);
    const text = Buffer.from(plan.bytes).toString('utf8');
    assert.ok(text.includes('app.DraftButton = uibutton(app.Panel);'), text);
    assert.ok(/app\.DraftButton\.Position = \[-?\d+ -?\d+ 80 22\];/.test(text), text);
    assert.deepEqual(op.position.slice(2), [80, 22], 'the size carried through unchanged');
});

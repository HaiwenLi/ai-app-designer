// The gemini round-2 Medium core honesty quartet (slice M1), one pin per ruling:
//   C1 (#11) - the pair splice refuses a shared creation line (the mirror-argument
//              neighbor case refuses at the press);
//   C2 (#10) - the reparent apply reads the semicolonless Position, and rechecks the
//              descendant cycle against the replayed lines;
//   C3 (#5)  - axes labels obey the block rule (an in-block title is unowned);
//   C4 (#16) - SHOW_FIGURE matches 'on' and "on" alike.
// Nothing touches a file: the fixtures are small apps written here, in the
// array-of-lines style the other core tests use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { makeOp, makeReparentControl } from '../../src/core/makeOp.mjs';
import { findAddControlAnchors } from '../../src/core/place.mjs';

function modelOf(text) {
    return parseComponents(readAppSource(new TextEncoder().encode(text), 'test app'));
}

// ---------------------------------------------------------------------------
// C1 (#11): the pair splice refuses a shared creation line.
//
// BtnA and BtnB are created on ONE physical line, with mirrored arguments. The
// reader owns both creations (every part of the line is an owned shape), so
// both carry the same createLine. Editing BtnA's Text pair must refuse: the
// splice would rewrite the trailing call's span - the neighbor's bytes.
const MIRROR_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        BtnA',
    '        BtnB',
    '        BtnC',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    "            app.BtnA = uibutton(app.UIFigure, 'Text', 'a'); app.BtnB = uibutton(app.UIFigure, 'Text', 'b');",
    '            app.BtnA.Position = [10 10 100 22];',
    '            app.BtnB.Position = [10 40 100 22];',
    "            app.BtnC = uibutton(app.UIFigure, 'Text', 'c');",
    '            app.BtnC.Position = [10 70 100 22];',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

const SHARED_LINE_EDITED = (name, prop) => `the ${prop} of ${name} shares its line `
    + 'with another statement, so it must stand on its own line before it can be edited';

test('C1: the pair splice refuses a shared creation line, the mirror neighbor case', () => {
    const m = modelOf(MIRROR_LINES);
    const btnA = m.controls.find((c) => c.name === 'BtnA');
    const btnB = m.controls.find((c) => c.name === 'BtnB');
    assert.equal(btnA.createLine, btnB.createLine, 'the two creations share the line');

    for (const name of ['BtnA', 'BtnB']) {
        const [op, reason] = makeOp(m, 'setProperty', name, 'Text', "'z'");
        assert.deepEqual(op, [], `the splice of ${name} refuses`);
        assert.equal(reason, SHARED_LINE_EDITED(name, 'Text'),
            `the shared-line sentence for the edited prop of ${name}`);
    }
});

test('C1: a single-statement creation line still splices', () => {
    const m = modelOf(MIRROR_LINES);
    const [op, reason] = makeOp(m, 'setProperty', 'BtnC', 'Text', "'z'");
    assert.equal(reason, '', 'BtnC on its own line splices');
    assert.equal(op.line, m.controls.find((c) => c.name === 'BtnC').createLine,
        'the op anchors on the creation line');
    assert.ok(op.text.includes("'z'"), 'the new value rides the line');
});

// ---------------------------------------------------------------------------
// C2 (#10): the reparent apply reads the semicolonless Position, and the
// descendant cycle is rechecked against the replayed lines.
//
// The same layout as opsReparent's, with Button's Position line carrying no
// ';'. The planner plans (a semicolonless one-line Position is no
// continuation), so the apply must rebase too - no lying "has no Position
// line" skip. PanelA holds PanelB, so the stale op into the descendant skips
// with the planner's own words.
const SEMI_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        PanelA',
    '        PanelB',
    '        Button',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.PanelA = uipanel(app.UIFigure);',
    "            app.PanelA.Title = 'A';",
    '            app.PanelA.Position = [20 20 200 240];',
    '            app.PanelB = uipanel(app.PanelA);',
    "            app.PanelB.Title = 'B';",
    '            app.PanelB.Position = [40 30 100 100];',
    '            app.Button = uibutton(app.PanelA);',
    "            app.Button.Text = 'Run';",
    '            app.Button.Position = [30 40 100 22]',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('C2: a semicolonless Position reparent plans AND applies, the re-read parses', () => {
    const m = modelOf(SEMI_LINES);
    const [op, reason] = makeReparentControl(m, 'Button', 'PanelB');
    assert.equal(reason, '', 'the planner plans the move');
    const [out, report] = applyOps(m, [op]);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));

    const after = parseComponents(out.src);
    const button = after.controls.find((c) => c.name === 'Button');
    assert.equal(button.parent, 'PanelB', 'the creation line names the new parent');
    const position = button.props.find((p) => p.name === 'Position');
    assert.ok(position !== undefined, 'the Position line is still read');
    assert.equal(after.lines[button.createLine - 1].includes('app.PanelB'), true,
        'the replayed line carries the new parent');
});

test('C2: a stale op whose parent is the control\'s descendant skips with the planner sentence', () => {
    const m = modelOf(SEMI_LINES);
    const sentence = 'the parent PanelB is the control PanelA itself or one of its '
        + 'descendants, so the reparent is refused';
    // sanity: the planner refuses the same move on the opened model
    const [, planReason] = makeReparentControl(m, 'PanelA', 'PanelB');
    assert.equal(planReason, sentence, 'the planner refuses the descendant move');

    const [, report] = applyOps(m, [{ kind: 'reparentControl', name: 'PanelA', parent: 'PanelB' }]);
    assert.equal(report.applied[0], false, 'the replay skips the descendant move');
    assert.equal(report.skipped[0]?.reason, sentence, 'the planner\'s standing sentence');
});

test('C2: a trailing-space semicolonless Position reparents AND applies, the tail kept', () => {
    const lines = SEMI_LINES.split('\n');
    const at = lines.indexOf('            app.Button.Position = [30 40 100 22]');
    assert.ok(at > 0, 'the fixture carries the semicolonless Position line');
    lines[at] = '            app.Button.Position = [30 40 100 22]   ';
    const m = modelOf(lines.join('\n'));
    const [op, reason] = makeReparentControl(m, 'Button', 'PanelB');
    assert.equal(reason, '', 'the planner plans the move');
    const [out, report] = applyOps(m, [op]);
    assert.equal(report.applied[0], true, JSON.stringify(report.skipped));

    const after = parseComponents(out.src);
    const button = after.controls.find((c) => c.name === 'Button');
    assert.equal(button.parent, 'PanelB', 'the creation line names the new parent');
    assert.ok(button.props.find((p) => p.name === 'Position') !== undefined,
        'the Position line is still read');
    assert.equal(after.lines[button.createLine - 1].includes('app.PanelB'), true,
        'the replayed line carries the new parent');
    assert.equal(after.lines[at], '            app.Button.Position = [-11 9 100 22]   ',
        'the rebased numbers and the trailing spaces ride the rewrite byte for byte');
});

// ---------------------------------------------------------------------------
// C3 (#5): axes labels obey the block rule.
//
// An axes on the figure; one title inside an `if` (unowned - the block rule),
// one at the top level (owned). Before the ruling both were owned.
const LABEL_LINES = [
    'classdef sample_app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        AX',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.AX = uiaxes(app.UIFigure);',
    '            app.AX.Position = [20 20 200 240];',
    '            if app.AX.Position(1) > 0',
    "                title(app.AX, 'Inside');",
    '            end',
    "            title(app.AX, 'Top');",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('C3: a title inside an if is unowned; the top-level title stays owned', () => {
    const m = modelOf(LABEL_LINES);
    const insideLine = 16;

    assert.equal(m.axesLabels.length, 1, 'only the top-level label is owned');
    assert.deepEqual(
        { control: m.axesLabels[0]?.control, kind: m.axesLabels[0]?.kind, text: m.axesLabels[0]?.text },
        { control: 'AX', kind: 'title', text: 'Top' },
        'the top-level title is the axesLabel');

    const nested = m.unowned.find((entry) => entry.line === insideLine);
    assert.ok(nested !== undefined, 'the in-block title is unowned');
    assert.equal(nested.kind, 'nested', 'the unowned kind of the block rule');
    assert.equal(nested.reason, 'the statement is inside a block of createComponents');
});

// ---------------------------------------------------------------------------
// C4 (#16): the figure-show rule speaks both quotes.
//
// A figure-only text whose show line uses double quotes: the anchor must sit
// above the show line (the show line is found), not on it.
const SHOW_TEXT = [
    'classdef ShowApp < matlab.apps.AppBase',
    '    properties (Access = public)',
    '        UIFigure',
    '    end',
    '',
    '    methods (Access = public)',
    '',
    '        function createComponents(app)',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 480 320];',
    '            app.UIFigure.Visible = "on";',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

test('C4: the show rule matches a double-quoted "on", the anchor stays above it', () => {
    const lines = SHOW_TEXT.split('\n');
    const anchors = findAddControlAnchors(lines, []);
    assert.ok(anchors !== null, 'the anchors are found');
    const showAt = lines.indexOf('            app.UIFigure.Visible = "on";') + 1;
    assert.equal(anchors.components, 10,
        'the anchor is the figure\'s last assignment above the show line');
    assert.ok(anchors.components < showAt, 'the show line was found through "on"');
});

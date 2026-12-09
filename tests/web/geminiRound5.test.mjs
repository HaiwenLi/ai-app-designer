// Gemini Round 5: pending transaction, replay and history regressions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createSession } from '../../src/web/session.mjs';

const APP = [
  'classdef Probe < matlab.apps.AppBase',
  '    properties (Access = public)',
  '        UIFigure', '        Panel', '        Panel2', '        Btn', '        Other',
  '    end',
  '    methods (Access = public)',
  '        function createComponents(app)',
  "            app.UIFigure = uifigure('Visible', 'off');",
  '            app.UIFigure.Position = [100 100 600 400];',
  '            app.Panel = uipanel(app.UIFigure);',
  '            app.Panel.Position = [40 40 300 300];',
  '            app.Panel2 = uipanel(app.UIFigure);',
  '            app.Panel2.Position = [350 40 200 300];',
  '            app.Btn = uibutton(app.Panel);',
  '            app.Btn.Position = [20 20 80 22];',
  "            app.Btn.Text = 'Run';",
  '            app.Other = uibutton(app.UIFigure);',
  '            app.Other.Position = [20 340 80 22];',
  '        end',
  '    end',
  'end', '',
].join('\n');
const bytes = (text) => new TextEncoder().encode(text);
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
function sessionOf() {
  const session = createSession();
  session.open({ id: 'f1', name: 'Probe.m', bytes: bytes(APP), sha256: sha(APP) });
  return session;
}

test('W1: a renamed control accepts a second property edit', () => {
  const session = sessionOf();
  assert.equal(session.applyEdit({ kind: 'setProperty', control: 'Btn', prop: 'Text', value: "'One'" }).ok, true);
  assert.equal(session.renameControl('Btn', 'BtnRenamed').ok, true);
  const answer = session.applyEdit({ kind: 'setProperty', control: 'BtnRenamed', prop: 'Text', value: "'Two'" });
  assert.equal(answer.ok, true, answer.why);
});



test('W2: replayed structural records invalidate earlier undo history', () => {
  const first = sessionOf();
  first.applyEdit({ kind: 'setProperty', control: 'Btn', prop: 'Text', value: "'One'" });
  first.deleteControl(['Other']);
  const replay = sessionOf();
  const answer = replay.applyEdits(first.pendingEdits());
  assert.deepEqual(answer, { ok: true });
  assert.equal(replay.state().canUndo, false);
});



test('W3: deletion refuses a container targeted by a pending reparent', () => {
  const session = sessionOf();
  assert.equal(session.reparentControl('Btn', 'Panel2').ok, true);
  const answer = session.deleteControl(['Panel2']);
  assert.equal(answer.ok, false);
});



test('W4: a draft cannot move into a pending-deleted parent', () => {
  const session = sessionOf();
  assert.equal(session.applyEdit({ kind: 'addControl', parent: 'Panel', position: [20, 20, 80, 22],
    components: [{ name: 'Draft', type: 'uibutton', variant: '', props: [] }] }).ok, true);
  assert.equal(session.deleteControl(['Panel2']).ok, true);
  const answer = session.reparentControl('Draft', 'Panel2');
  assert.equal(answer.ok, false);
});



test('W5: rename A -> B -> A -> C preserves chain order', () => {
  const session = sessionOf();
  assert.equal(session.renameControl('Btn', 'BtnB').ok, true);
  assert.equal(session.renameControl('BtnB', 'Btn').ok, true);
  const answer = session.renameControl('Btn', 'BtnC');
  assert.equal(answer.ok, true, answer.why);
  assert.ok(session.current().controls.some((entry) => entry.name === 'BtnC'));
});

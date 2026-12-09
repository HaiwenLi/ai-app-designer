// Gemini Round 5: Core lexical, statement-boundary, replay and projection regressions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { serializeModel } from '../../src/core/serializeModel.mjs';
import { makeOp, makeReparentControl, makeDeleteControl, makeRenameControl } from '../../src/core/makeOp.mjs';
import { findAddControlAnchors } from '../../src/core/place.mjs';
import { literalInfo } from '../../src/core/literalInfo.mjs';
import { planFromRects } from '../../src/core/mockImport.mjs';
import { blockGroup, spansInLines } from '../../src/core/opsSpans.mjs';
import { validateSave } from '../../src/core/validateSave.mjs';
import { syntaxCheck } from '../../src/core/syntaxCheck.mjs';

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
function modelOf(text = APP) { return parseComponents(readAppSource(bytes(text), 'Probe.m')); }

test('C1: insertion advances beyond a continued creation', () => {
  const text = APP.replace("app.Other = uibutton(app.UIFigure);", "app.Other = uibutton(app.UIFigure, ...\n                'Text', 'OK');");
  const model = modelOf(text);
  const anchors = findAddControlAnchors(model.lines, model.methods);
  const createLine = model.lines.findIndex((line) => line.includes('uibutton(app.UIFigure, ...')) + 1;
  assert.ok(anchors.components > createLine, `anchor ${anchors.components} splits creation at ${createLine}`);
});



test('C1: a top-level creation wins over a later nested creation', () => {
  const text = APP.replace("            app.Other.Position = [20 340 80 22];", "            app.Other.Position = [20 340 80 22];\n            if true\n                app.Nested = uibutton(app.UIFigure);\n            end")
    .replace('        Other', '        Other\n        Nested');
  const model = modelOf(text);
  const anchors = findAddControlAnchors(model.lines, model.methods);
  const otherLine = model.lines.findIndex((line) => line.includes('app.Other = uibutton')) + 1;
  const nestedLine = model.lines.findIndex((line) => line.includes('app.Nested = uibutton')) + 1;
  assert.ok(anchors.components >= otherLine && anchors.components < nestedLine,
    `anchor ${anchors.components}, top ${otherLine}, nested ${nestedLine}`);
});



test('C3: callback insertion does not split a continued creation', () => {
  const text = APP.replace("app.Btn = uibutton(app.Panel);", "app.Btn = uibutton(app.Panel, ...\n                'Text', 'OK');")
    .replace("            app.Btn.Position = [20 20 80 22];\n", '')
    .replace("            app.Btn.Text = 'Run';\n", '')
    .replace("        end\n    end\nend", "            app.Other.ButtonPushedFcn = createCallbackFcn(app, @OtherButtonPushed, true);\n        end\n    end\n    methods (Access = private)\n        function OtherButtonPushed(app, event)\n        end\n    end\nend");
  const model = modelOf(text);
  const [op, reason] = makeOp(model, 'addCallback', 'Btn', 'ButtonPushedFcn');
  assert.ok(op, reason);
  const [changed, report] = applyOps(model, [op]);
  assert.equal(report.applied[0], true);
  const output = serializeModel(changed);
  if (process.env.PROBE_DEBUG === '1') console.log('C3DEBUG', op, output.split(/\r?\n/).slice(10, 19).join('\n'));
  assert.doesNotMatch(output, /uibutton\(app\.Panel, \.\.\.\r?\n\s*app\.Btn\.ButtonPushed/);
});



test('C5: a string containing end cannot disable cycle refusal', () => {
  const text = APP.replace('        Panel2', '        Child').replaceAll('Panel2', 'Child')
    .replace('app.Child = uipanel(app.UIFigure);', "if true; app.Btn.Text = 'end';\n            end\n            app.Child = uipanel(app.Panel);");
  const model = modelOf(text);
  const [op, reason] = [makeReparentControl(model, 'Panel', 'Child')[0] ?? { kind: 'reparentControl', name: 'Panel', parent: 'Child' }, ''];
  assert.ok(op, reason);
  const [, report] = applyOps(model, [op]);
  assert.notEqual(report.applied[0], true, 'the descendant reparent must be refused');
});



test('C6: $root reparent writes the figure, not app.$root', () => {
  const model = modelOf();
  const op = { kind: 'reparentControl', name: 'Btn', parent: '$root' };
  const reason = '';
  assert.ok(op, reason);
  const [changed, report] = applyOps(model, [op]);
  assert.equal(report.applied[0], true);
  assert.doesNotMatch(serializeModel(changed), /app\.\$root/);
});



test('C10: raw newlines in quoted literals are rejected', () => {
  assert.equal(literalInfo("'first\nsecond'").isLiteral, false);
  assert.equal(literalInfo('"first\rsecond"').isLiteral, false);
});



test('C12: an invalid pinned MATLAB identifier is rejected', () => {
  const tables = { states: { Main: [
    { type: 'uitabgroup', rect: [0, 0, 400, 300], name: 'Tabs' },
    { type: 'uibutton', rect: [10, 10, 80, 22], name: 'my-btn' },
  ] } };
  assert.throws(() => planFromRects(tables), /not a valid MATLAB identifier/);
});



test('C2a: a demoted multi-statement label does not leak into axesLabels', () => {
  const text = APP.replace('        Other', '        Other\n        Ax')
    .replace('            app.Other = uibutton(app.UIFigure);', "            app.Ax = uiaxes(app.UIFigure);\n            title(app.Ax, 'hi'); disp('x');\n            app.Other = uibutton(app.UIFigure);");
  const model = modelOf(text);
  assert.equal(model.axesLabels.length, 0);
});



test('C2b: a demoted multi-statement callback does not leak into callbacks', () => {
  const text = APP.replace("            app.Btn.Text = 'Run';", "            app.Btn.Text = 'Run';\n            app.Btn.ButtonPushedFcn = createCallbackFcn(app, @OtherButtonPushed, true); disp('x');")
    .replace("        end\n    end\nend", "        end\n    end\n    methods (Access = private)\n        function OtherButtonPushed(app, event)\n        end\n    end\nend");
  const model = modelOf(text);
  assert.equal(model.controls.find((entry) => entry.name === 'Btn').callbacks.length, 0);
});



test('C4: deleting below a block comment leaves both markers intact', () => {
  const text = APP.replace('            app.Btn = uibutton(app.Panel);', '            %{\n            Owned comment\n            %}\n            app.Btn = uibutton(app.Panel);');
  const model = modelOf(text);
  const [op, reason] = makeDeleteControl(model, ['Btn']);
  assert.ok(op, reason);
  const [changed, report] = applyOps(model, [op]);
  assert.equal(report.applied[0], true);
  const output = serializeModel(changed);
  assert.match(output, /%\{[\s\S]*Owned comment[\s\S]*%\}/);
  assert.equal(syntaxCheck(output)[0], true);
});



test('C8: autoPlaced reparent agrees with validateSave', async () => {
  const text = APP.replace('        Other', '        Other\n        Grid\n        Auto')
    .replace('            app.Other = uibutton(app.UIFigure);', "            app.Grid = uigridlayout(app.UIFigure, [1 1]);\n            app.Grid.RowHeight = {'1x'};\n            app.Grid.ColumnWidth = {'1x'};\n            app.Auto = uibutton(app.Grid);\n            app.Auto.Position = [1 2 80 22];\n            app.Other = uibutton(app.UIFigure);");
  const model = modelOf(text);
  const control = model.controls.find((entry) => entry.autoPlaced === true
    && !entry.name.startsWith('$') && entry.props.some((prop) => prop.name === 'Position'));
  assert.ok(control, 'fixture has an app-bound autoPlaced child with literal Position');
  const [op, reason] = makeReparentControl(model, control.name, '');
  assert.ok(op, reason);
  const answer = validateSave(model, [op], model.src.bytes);
  assert.equal(answer.ok, true, JSON.stringify(answer.problems));
});



test('C9: a descendant sharing a line blocks the whole container reorder', () => {
  const text = APP.replace('        Panel2\n', '')
    .replace('            app.Panel2 = uipanel(app.UIFigure);\n', '')
    .replace('            app.Panel2.Position = [350 40 200 300];\n', '')
    .replace("            app.Btn = uibutton(app.Panel);", "            app.Btn = uibutton(app.Panel); app.Other = uibutton(app.UIFigure);")
    .replace("            app.Other = uibutton(app.UIFigure);\n", '');
  const model = modelOf(text);
  if (process.env.PROBE_DEBUG === '1') console.log('C9DEBUG', model.controls.map((c) => [c.name,c.parent]), blockGroup(model, 'Panel'), spansInLines(model.lines, 'Panel'), spansInLines(model.lines, 'Btn'));
  assert.deepEqual(blockGroup(model, 'Panel'), { firstLine: 0, lastLine: 0 });
});



test('C11: semicolonless Position with a trailing comment reparents', () => {
  const text = APP.replace('app.Btn.Position = [20 20 80 22];', 'app.Btn.Position = [20 20 80 22] % position');
  const model = modelOf(text);
  const [op, reason] = makeReparentControl(model, 'Btn', '');
  assert.ok(op, reason);
  const [, report] = applyOps(model, [op]);
  assert.equal(report.applied[0], true, JSON.stringify(report.skipped));
});



test('C13: attached declaration initializer is still an anchor declaration', () => {
  const text = APP.replace('        Other', '        Other\n        Count=0;');
  const model = modelOf(text);
  const anchors = findAddControlAnchors(model.lines, model.methods);
  assert.equal(model.lines[anchors.properties - 1].trim(), 'Count=0;');
});



test('C14: an outside reference inside a block comment does not refuse rename', () => {
  const text = APP.replace("            app.Other = uibutton(app.UIFigure);", "            %{\n            app.Btn.Text = 'outside';\n            %}\n            app.Other = uibutton(app.UIFigure);");
  const model = modelOf(text);
  const [op, reason] = makeRenameControl(model, 'Btn', 'BtnNew');
  assert.ok(op, reason);
});



test('C7: a string end in a method cannot hide a later properties block', () => {
  const text = APP.replace("            app.Btn.Text = 'Run';", "            app.Btn.Text = 'end';")
    .replace('    end\nend\n', '    end\n    properties (Access = public)\n        Late\n    end\nend\n');
  const model = modelOf(text);
  const anchors = findAddControlAnchors(model.lines, model.methods);
  assert.equal(model.lines[anchors.properties - 1].trim(), 'Late');
});

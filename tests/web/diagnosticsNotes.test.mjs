// The two new unowned kinds are Chinese on the page (Task 2): a creation that is not assigned
// and a creation whose parent the scan does not track each say their own sentence in
// unownedText, not the generic one, and neither sentence shows the English reason.
// Task C owns the fixture's unassigned creation now (design Q7), so the unassigned vocabulary
// speaks from a minimal inline app whose unassigned call stays unowned - an unresolved parent
// keeps it out of the anonymous arm - while the fixture keeps supplying the unresolvedParent.
// Aggregation and the cap are Task 7's file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { fileNotesOf } from '../../src/web/diagnostics.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

test('a new unowned kind is Chinese on the page', async () => {
    const src = readAppSource(await fixtureBytes('local_grid_app.m'), 'local_grid_app.m');
    const model = parseComponents(src);
    const notes = fileNotesOf(model);

    // the fixture's own unassigned creation is an anonymous control now (Q7), so the
    // unassigned vocabulary comes from an inline app whose unassigned call has an
    // unresolved parent - the exact case Task C still leaves unowned
    const looseSrc = readAppSource(new TextEncoder().encode([
        'classdef loose_app < matlab.apps.AppBase',
        '',
        '    properties (Access = public)',
        '        UIFigure',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        function createComponents(app)',
        '            app.UIFigure = uifigure(\'Visible\', \'off\');',
        '            uibutton(missing);',
        '        end',
        '',
        '    end',
        'end',
        '',
    ].join('\n')), 'loose_app.m');
    const looseModel = parseComponents(looseSrc);
    const looseNotes = fileNotesOf(looseModel);
    const loose = looseModel.unowned.find((entry) => entry.kind === 'unassignedCreation');
    assert.ok(loose !== undefined, 'the inline app holds an unassigned creation');
    const looseNote = looseNotes.find((note) => note.line === loose.line);
    assert.ok(looseNote !== undefined, 'the note is in the list');
    assert.equal(looseNote.text, '这条语句创建了控件但没有赋值，保存时原样保留');
    assert.ok(!looseNote.text.includes(loose.reason), 'the English reason stays off the page');

    const orphan = model.unowned.find((entry) => entry.kind === 'unresolvedParent');
    assert.ok(orphan !== undefined, 'the fixture holds an unresolved parent');
    const orphanNote = notes.find((note) => note.line === orphan.line);
    assert.ok(orphanNote !== undefined, 'the note is in the list');
    assert.equal(orphanNote.text, '这条语句的父容器不是已跟踪的变量或 app 属性，保存时原样保留');
    assert.ok(!orphanNote.text.includes(orphan.reason), 'the English reason stays off the page');
});

// The two new unowned kinds are Chinese on the page (Task 2): a creation that is not assigned
// and a creation whose parent the scan does not track each say their own sentence in
// unownedText, not the generic one, and neither sentence shows the English reason.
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

    const loose = model.unowned.find((entry) => entry.kind === 'unassignedCreation');
    assert.ok(loose !== undefined, 'the fixture holds an unassigned creation');
    const looseNote = notes.find((note) => note.line === loose.line);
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

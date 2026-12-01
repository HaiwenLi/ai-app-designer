// Diagnostics aggregation and the stock Chinese (Task 7): identical texts add up with a ×N
// suffix, the shown list caps at five with a 还有 N 条 count for the rest, the repeated
// assignment's note keeps its line in the model even when the cap leaves it off the page,
// and the stock English problem texts come out in the page's Chinese.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { fileNotesOf, presentDiagnostics } from '../../src/web/diagnostics.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

test('identical lines add up and six distinct lines leave one out', () => {
    const sixAlpha = presentDiagnostics(
        ['alpha', 'alpha', 'alpha', 'alpha', 'alpha', 'alpha'], () => 1);
    assert.equal(sixAlpha.rawCount, 6);
    assert.equal(sixAlpha.rest, 0);
    assert.deepEqual(sixAlpha.shown.map((entry) => entry.text), ['alpha ×6']);

    const sixDistinct = presentDiagnostics(['a', 'b', 'c', 'd', 'e', 'f'], () => 1);
    assert.equal(sixDistinct.rawCount, 6);
    assert.equal(sixDistinct.rest, 1);
    assert.deepEqual(sixDistinct.shown.map((entry) => entry.text), ['a', 'b', 'c', 'd', 'e']);

    const mixed = presentDiagnostics(
        ['alpha', 'one', 'two', 'alpha', 'three', 'alpha', 'four'], () => 1);
    assert.equal(mixed.rawCount, 7);
    assert.equal(mixed.rest, 0);
    assert.deepEqual(mixed.shown.map((entry) => entry.text),
        ['alpha ×3', 'one', 'two', 'three', 'four']);
});

test('the line comes from the first copy', () => {
    const messages = ['alpha', 'beta', 'gamma', 'alpha', 'alpha'];
    const pres = presentDiagnostics(messages, (message) => messages.indexOf(message) + 1);
    assert.deepEqual(pres.shown.map((entry) => entry.text), ['alpha ×3', 'beta', 'gamma']);
    assert.deepEqual(pres.shown.map((entry) => entry.line), [1, 2, 3]);
});

test("mini_app's repeated assignment keeps its line in the model", async () => {
    const src = readAppSource(await fixtureBytes('mini_app.m'), 'mini_app.m');
    const model = parseComponents(src);
    const notes = fileNotesOf(model);
    const repeated = notes.find((note) => note.text.startsWith('属性被重复赋值'));
    assert.ok(repeated !== undefined, notes.map((note) => note.text).join(' / '));
    assert.equal(repeated.line, 61);
});

test('stock English problem text is Chinese', () => {
    const structureNotes = fileNotesOf({
        unowned: [],
        problems: [{ line: 1, kind: 'structure',
            message: 'the file has no createComponents method, so it has no controls' }],
    });
    assert.deepEqual(structureNotes.map((note) => note.text),
        ['文件没有 createComponents 方法，因此没有控件']);
    assert.ok(!structureNotes.some((note) => note.text.includes('createComponents method')));

    const notLiteralNotes = fileNotesOf({
        unowned: [{ line: 5, kind: 'notLiteral', reason: 'the value is a function call' }],
        problems: [],
    });
    assert.deepEqual(notLiteralNotes.map((note) => note.text),
        ['这条语句的值不是字面量（它是一个函数调用），保存时原样保留']);
    assert.ok(!notLiteralNotes.some((note) => note.text.includes('function call')));
});

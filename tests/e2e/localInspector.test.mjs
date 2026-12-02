// The inspector over the local containers (Task 4): a local label's Text and Layout.Row edit
// through their own file lines (the variable head, no app.$), the row move lands on the canvas
// without a drag, and a constructor pair whose value is an expression is shown as that
// expression, read-only. The harness drives the page in headless Edge; the server runs in this
// process and the fixture in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement, rectOf } from '../helpers/page.mjs';

test('the inspector edits a local label', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '#tree [data-tree="$titleLbl"]');

    const crumb = await tool.page.evaluate(`(() => {
        const b = document.querySelector('#inspector .ibc b');
        return b ? b.textContent : '';
    })()`);
    assert.equal(crumb, '$titleLbl');

    const before = await readFile(tool.filePath, 'utf8');
    const textValue = await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        return input ? input.value : null;
    })()`);
    assert.equal(textValue, 'Title');

    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Text');
        input.value = 'Renamed';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(await readFile(tool.filePath, 'utf8'), before,
        'the file on disk keeps the original bytes before save');
});

test('Layout.Row moves the cell without a drag', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '#tree [data-tree="$titleLbl"]');

    const before = await readFile(tool.filePath, 'utf8');
    const rectBefore = rectOf(await stateOf(tool), '$titleLbl');

    const rowValue = await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Row');
        return input ? input.value : null;
    })()`);
    assert.equal(rowValue, '1', 'the 行 field shows the cell the file writes');

    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Row');
        input.value = '2';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    const state = await stateOf(tool);
    assert.equal(state.dirty, true);
    assert.equal(await readFile(tool.filePath, 'utf8'), before,
        'the file on disk keeps the original bytes before save');
    assert.notDeepEqual(rectOf(state, '$titleLbl'), rectBefore,
        'the control sits in its new cell without a drag');
});

test('a non-literal constructor value is the expression', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());

    // the expression button stands on the other tab: the tab click shows it (its drawn
    // button is the last assertion), and the tree row selects it. The tree holds every
    // control, more than its column shows, so the row comes into view the page's own way
    // (tree.mjs's scrollIntoView) before the trusted click.
    await clickElement(tool, '[data-tab="$otherTab"]');
    await tool.page.evaluate(`document.querySelector('#tree [data-tree="$exprBtn"]')
        .scrollIntoView({ block: 'nearest' })`);
    await clickElement(tool, '#tree [data-tree="$exprBtn"]');
    assert.deepEqual((await stateOf(tool)).selection, ['$exprBtn']);

    const row = await tool.page.evaluate(`(() => {
        const el = document.querySelector('#inspector [data-insp-prop="Text"]');
        return el === null ? null : {
            ro: el.querySelector('[data-insp-readonly]')?.textContent ?? '',
            input: el.querySelector('input[data-insp-editor]') !== null,
            note: el.textContent,
        };
    })()`);
    assert.ok(row !== null, 'the inspector holds the Text row');
    assert.equal(row.ro, 'someLabel', 'the expression itself is shown, not a computed value');
    assert.equal(row.input, false, 'the row takes no editor');
    assert.ok(row.note.includes('值不是字面量'), row.note);

    assert.equal(await tool.page.text('[data-name="$exprBtn"] .d-button'), '',
        'the canvas draws no text for an expression');
});

test('the 行 field says the span refusal in the page\'s Chinese', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '#tree [data-tree="$titleLbl"]');

    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Row');
        input.value = '[1 2 3]';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    const out = await tool.page.evaluate(`(() => {
        const row = document.querySelector('#inspector [data-insp-prop="Row"]');
        const note = row.querySelector('.inote');
        const input = row.querySelector('input[data-insp-editor="Row"]');
        return {
            note: note === null ? null : note.textContent,
            value: input === null ? null : input.value,
            dirty: window.designer.state().dirty,
        };
    })()`);
    assert.equal(out.note, '属性 行 需要数字或 [行 列] 形式的值',
        'the whole sentence is the page\'s Chinese, the label 行 not empty');
    assert.equal(out.value, '1', 'the field keeps the value the file wrote');
    assert.equal(out.dirty, false, 'the refusal changed nothing');
});

// The mixed size list of a grid's RowHeight (the review fix): the page's first gate
// accepts {25, '1x'} and kin the way the planner does (isSizeListProp), so the edit
// commits instead of refusing with 值不是字面量.
test('RowHeight commits a mixed size list through the page', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '#tree [data-tree="$gMain"]');

    const shown = await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'RowHeight');
        return input ? input.value : null;
    })()`);
    assert.equal(shown, "{25, '1x'}", 'the 行高 field shows the file\'s own list');

    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'RowHeight');
        input.value = "{30, '1x'}";
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    const out = await tool.page.evaluate(`(() => {
        const row = document.querySelector('#inspector [data-insp-prop="RowHeight"]');
        const note = row === null ? null : row.querySelector('.inote');
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'RowHeight');
        return {
            note: note === null ? null : note.textContent,
            value: input ? input.value : null,
            dirty: window.designer.state().dirty,
        };
    })()`);
    assert.equal(out.note, null, 'the mixed size list is not refused');
    assert.equal(out.value, "{30, '1x'}", 'the field keeps the committed value');
    assert.equal(out.dirty, true, 'the edit made the session dirty');
});

// The plan's Inspector row, e2e leg (the fix round's fifth finding): overlap is not
// refused - an edit that moves a control into an occupied cell commits through the page
// (the core leg is the two-occupants test of localSetProperty.test.mjs).
test('an overlapping cell edit commits through the page', async (t) => {
    const tool = await startTool({ fixture: 'local_grid_app.m' });
    t.after(() => tool.close());
    await clickElement(tool, '#tree [data-tree="$valueField"]');

    // $valueField sits at (2, 1); moving it to column 2 shares $choice's cell
    await tool.page.evaluate(`(() => {
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Column');
        input.value = '2';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    })()`);
    const out = await tool.page.evaluate(`(() => {
        const row = document.querySelector('#inspector [data-insp-prop="Column"]');
        const note = row === null ? null : row.querySelector('.inote');
        const input = [...document.querySelectorAll('#inspector input')]
            .find((el) => el.dataset.inspEditor === 'Column');
        return {
            note: note === null ? null : note.textContent,
            value: input ? input.value : null,
            dirty: window.designer.state().dirty,
        };
    })()`);
    assert.equal(out.note, null, 'the shared cell is not refused');
    assert.equal(out.value, '2', 'the field keeps the committed value');
    assert.equal(out.dirty, true, 'the overlap edit made the session dirty');
});

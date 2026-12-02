// V1 pin (the methodology review round): the parent field's vocabulary. Several sites
// normalize the app root in three ways ('', '$root', the figure's name) - endDrag,
// pixelAbove, parentUnderPointer, rebasedPosition's isRoot, applyOps' reorder and
// reparent cases - and they rely on the parse answering either a real control's name or
// the figure's name for root-level children, never '$root'. The premise is probed and
// holds; this pin keeps a parser change from drifting it silently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

test("the parse never yields '$root' as a control's parent", async () => {
    // AApp holds every parent shape: tabs, tab groups, button groups, nested panels
    const bytes = await fixtureBytes('AApp.m');
    const model = parseComponents(readAppSource(bytes, 'AApp.m'));

    assert.ok(model.controls.length > 20, 'the corpus loaded');
    for (const control of model.controls) {
        assert.notEqual(control.parent, '$root',
            `${control.name} carries '$root' as its parent, which no site normalizes`);
    }

    // the vocabulary that the sites do rely on: '' for the figure itself, the figure's
    // name for root-level children, the container's name for the rest
    const figure = model.controls.find((control) => control.type === 'uifigure');
    assert.notEqual(figure, undefined);
    assert.equal(figure.parent, '');
    assert.ok(model.controls.some((control) => control.parent === figure.name),
        'a root-level child carries the figure name');
    const tabChild = model.controls.find((control) => control.name === 'Label_2');
    assert.equal(tabChild.parent, 'MainTab');
    const groupChild = model.controls.find((control) => control.name === 'MIdt');
    assert.equal(groupChild.parent, 'MethodGroup');
});

test("a local container's parent is its container, never '$root'", async () => {
    // the grid-idiom fixture: every container is a local variable's creation, so every
    // parent but the figure's is a synthetic name - and none of them is '$root'
    const bytes = await fixtureBytes('local_grid_app.m');
    const model = parseComponents(readAppSource(bytes, 'local_grid_app.m'));

    const figure = model.controls.find((control) => control.type === 'uifigure');
    assert.notEqual(figure, undefined);
    assert.equal(figure.parent, '');
    const gMain = model.controls.find((control) => control.name === '$gMain');
    assert.notEqual(gMain, undefined);
    assert.equal(gMain.parent, '$mainTab');
    const titleLbl = model.controls.find((control) => control.name === '$titleLbl');
    assert.notEqual(titleLbl, undefined);
    assert.equal(titleLbl.parent, '$gMain');
    for (const control of model.controls) {
        assert.notEqual(control.name, '$root',
            `${control.name} carries '$root' as its name, which the parse never answers`);
        assert.notEqual(control.parent, '$root',
            `${control.name} carries '$root' as its parent, which the parse never answers`);
    }
});

test('the registry names the synthetic parent', async () => {
    // Task 6's registry edits, read back as text: rule 3's paragraph names the synthetic
    // parent and keeps the never-'$root' sentence; rules 1 and 4 carry their re-read
    // notes. Symbol names and sentences only - the registry keeps no line numbers.
    const registry = await readFile(new URL('../../INVARIANTS.md', import.meta.url), 'utf8');
    const section = (n) => {
        const start = registry.indexOf(`## ${n}. `);
        assert.notEqual(start, -1, `rule ${n} exists in the registry`);
        const next = registry.indexOf('\n## ', start + 1);
        // the sentences are read across the file's line wraps: whitespace collapses,
        // the words themselves are asserted exactly
        return registry.slice(start, next === -1 ? registry.length : next)
            .replace(/\s+/g, ' ');
    };

    const rule1 = section(1);
    assert.ok(rule1.includes('five sites are unchanged'),
        'rule 1 carries the re-read note that the five sites are unchanged');

    const rule3 = section(3);
    assert.ok(rule3.includes('A parent may be that synthetic name'),
        'rule 3 says a parent may be a synthetic name');
    assert.ok(rule3.includes("never answers '$root'"),
        "rule 3 still says the parse never answers '$root'");

    const rule4 = section(4);
    assert.ok(rule4.includes('A synthetic name cannot be renamed'),
        'rule 4 carries the re-read note that a synthetic name cannot be renamed');
});

test('the registry records autoPlaced as a derived flag', async () => {
    // Task 7's registry edits, read back as text: rule 3's section names the derived
    // flag autoPlaced, says the model does not store the cell, and names autoCellsOf;
    // it keeps the never-'$root' sentence; the registry gains no rule 11. Sentences
    // only - the registry keeps no line numbers.
    const registry = await readFile(new URL('../../INVARIANTS.md', import.meta.url), 'utf8');
    const section = (n) => {
        const start = registry.indexOf(`## ${n}. `);
        assert.notEqual(start, -1, `rule ${n} exists in the registry`);
        const next = registry.indexOf('\n## ', start + 1);
        // the sentences are read across the file's line wraps: whitespace collapses,
        // the words themselves are asserted exactly
        return registry.slice(start, next === -1 ? registry.length : next)
            .replace(/\s+/g, ' ');
    };

    const rule3 = section(3);
    assert.ok(rule3.includes('autoPlaced'),
        'rule 3 names the derived flag autoPlaced');
    assert.ok(rule3.includes('does not store the cell'),
        'rule 3 says the model does not store the cell');
    assert.ok(rule3.includes('autoCellsOf'),
        'rule 3 names autoCellsOf as the cell computation site');
    assert.ok(rule3.includes("never answers '$root'"),
        "rule 3 still says the parse never answers '$root'");

    assert.ok(!registry.includes('## 11'), 'the registry gains no rule 11');
});

// V1 pin (the methodology review round): the parent field's vocabulary. Several sites
// normalize the app root in three ways ('', '$root', the figure's name) - endDrag,
// pixelAbove, parentUnderPointer, rebasedPosition's isRoot, applyOps' reorder and
// reparent cases - and they rely on the parse answering either a real control's name or
// the figure's name for root-level children, never '$root'. The premise is probed and
// holds; this pin keeps a parser change from drifting it silently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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

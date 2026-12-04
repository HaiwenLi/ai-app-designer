// The focus trap's index math (the M2b slice, ruling C1): focusTrapTarget answers the
// focusable a Tab - or a Shift+Tab - goes to, wrapping at the ends of the dialog's list, and
// an activeElement that is not one of the list at all is taken to the first (Shift+Tab: the
// last) - never let out to the page behind the dialog. dialogs.mjs touches no DOM at import
// time, so the pure math is tested here, in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusTrapTarget } from '../../src/web/dialogs.mjs';

const buttons = ['first', 'middle', 'last'];

test('a Tab advances, and from the last it wraps to the first', () => {
    assert.equal(focusTrapTarget(buttons, 'first', false), 'middle');
    assert.equal(focusTrapTarget(buttons, 'middle', false), 'last');
    assert.equal(focusTrapTarget(buttons, 'last', false), 'first');
});

test('a Shift+Tab steps back, and from the first it wraps to the last', () => {
    assert.equal(focusTrapTarget(buttons, 'middle', true), 'first');
    assert.equal(focusTrapTarget(buttons, 'first', true), 'last');
    assert.equal(focusTrapTarget(buttons, 'last', true), 'middle');
});

test('an activeElement outside the list takes the first, or the last for Shift+Tab', () => {
    // a heading, the box, the body: nothing of the dialog's focusables
    assert.equal(focusTrapTarget(buttons, 'a-heading', false), 'first');
    assert.equal(focusTrapTarget(buttons, 'a-heading', true), 'last');
    assert.equal(focusTrapTarget(buttons, null, false), 'first');
    assert.equal(focusTrapTarget(buttons, null, true), 'last');
});

test('an empty list answers null - the trap takes no key it cannot place', () => {
    assert.equal(focusTrapTarget([], 'anything', false), null);
});

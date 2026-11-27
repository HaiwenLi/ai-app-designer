// The zoom of the canvas (Task 19), the module in Node: the steps of the wheel and the step a
// file opens at. zoom.mjs touches no DOM, so the conventions test it here, in Node, with
// nothing injected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepFrom, fittingStep } from '../../src/web/zoom.mjs';

test('a step up and a step down, and an end answers itself', () => {
    assert.equal(stepFrom(1, 1), 1.25);
    assert.equal(stepFrom(1, -1), 0.75);
    assert.equal(stepFrom(4, 1), 4);
    assert.equal(stepFrom(0.25, -1), 0.25);
});

test('a file opens at 100 % when it fits, else at the largest step under 100 % that fits', () => {
    const viewWidth = 1014, viewHeight = 734;    // the canvas of the tests less its margin
    assert.equal(fittingStep(600, 400, viewWidth, viewHeight), 1);
    assert.equal(fittingStep(1600, 900, viewWidth, viewHeight), 0.5);
    assert.equal(fittingStep(1238, 898, viewWidth, viewHeight), 0.75);
    assert.equal(fittingStep(3000, 2000, viewWidth, viewHeight), 0.25);
    assert.equal(fittingStep(5000, 4000, viewWidth, viewHeight), 0.25);   // fits at no step: the smallest
});

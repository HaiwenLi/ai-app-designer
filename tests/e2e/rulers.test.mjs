// The rulers of the canvas (Task 32): the number spans of .rx and .ry keep the file position
// they name at every zoom and every scroll, the origin (0, 0) is the app root's top-left
// corner, and the toolbar's 标尺 switch takes the strips and the corner off the document and
// brings them back. The numbers are read through the DOM - their boxes and their texts -
// never from screenshots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool } from '../helpers/tool.mjs';
import { stateOf, clickElement } from '../helpers/page.mjs';

// A moment between two wheel events, so that each is its own gesture (as zoom.test.mjs does).
const moment = () => new Promise((resolve) => setTimeout(resolve, 60));

// The mock's numbers sat 15 px to the left of / above the tick they name: the mock's script
// wrote 19+k*100 against ticks at 34+k*100, and 117+k*100 against ticks at 132+k*100. So the
// tick a span names sits NUMBER_OFFSET to the right of / below the span's own box.
const NUMBER_OFFSET = 15;

// The middle of the canvas, where the zoom's wheel goes (as zoom.test.mjs does).
async function middleOfCanvas(tool) {
    const canvas = await tool.page.box('#canvas');
    return { x: canvas.x + canvas.w / 2, y: canvas.y + canvas.h / 2 };
}

// Every ruler span of both strips, with its viewport box and text, read through the DOM -
// beside the app root's box, the corner the ticks measure from.
async function rulersOf(tool) {
    return tool.page.evaluate(`(() => {
        const read = (selector) => [...document.querySelectorAll(selector + ' span')]
            .map((span) => {
                const box = span.getBoundingClientRect();
                return { text: span.textContent, x: box.left, y: box.top };
            });
        const root = document.querySelector('#appRoot').getBoundingClientRect();
        return { root: { x: root.left, y: root.top }, rx: read('.rx'), ry: read('.ry') };
    })()`);
}

// The span whose text is TEXT; fails with its own line when the strip holds no such number.
function spanOf(numbers, text) {
    const span = numbers.find((entry) => entry.text === text);
    assert.ok(span !== undefined, `no ruler span reads ${text}`);
    return span;
}

test("the ruler numbers start at the app root's corner", async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    assert.equal((await stateOf(tool)).zoom, 1);         // canvas_app.m opens at 100 %
    const { root, rx, ry } = await rulersOf(tool);

    // The 0's tick is on the corner itself, and 100's tick one hundred file pixels along it -
    // the zoom is 1 and the scroll 0, so the file pixels are screen pixels here.
    const tickX0 = spanOf(rx, '0').x + NUMBER_OFFSET;
    const tickX100 = spanOf(rx, '100').x + NUMBER_OFFSET;
    assert.ok(Math.abs(tickX0 - root.x) <= 0.5,
        `the 0 of .rx names a tick at x ${tickX0}, the corner is at ${root.x}`);
    assert.ok(Math.abs(tickX100 - (root.x + 100)) <= 0.5,
        `the 100 of .rx names a tick at x ${tickX100}, file x = 100 is at ${root.x + 100}`);
    const tickY0 = spanOf(ry, '0').y + NUMBER_OFFSET;
    const tickY100 = spanOf(ry, '100').y + NUMBER_OFFSET;
    assert.ok(Math.abs(tickY0 - root.y) <= 0.5,
        `the 0 of .ry names a tick at y ${tickY0}, the corner is at ${root.y}`);
    assert.ok(Math.abs(tickY100 - (root.y + 100)) <= 0.5,
        `the 100 of .ry names a tick at y ${tickY100}, file y = 100 is at ${root.y + 100}`);
});

test('the 标尺 switch hides and shows the rulers', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());

    const offOrOn = () => tool.page.evaluate(
        `[...document.querySelectorAll('.rx, .ry, .rcorner')]
            .map((el) => el.hidden).every((hidden) => hidden)`);

    assert.equal(await offOrOn(), false);                // the mock's default: on
    await clickElement(tool, '#swRulers');
    assert.equal(await offOrOn(), true);                 // off the document: hidden, no box
    const gone = await tool.page.box('.rx');
    assert.equal(gone.w, 0);
    assert.equal(gone.h, 0);

    await clickElement(tool, '#swRulers');
    assert.equal(await offOrOn(), false);                // brought back, numbers with them
    assert.ok((await tool.page.box('.rx')).w > 0);
    assert.ok((await tool.page.box('.ry')).h > 0);
    assert.ok((await tool.page.box('.rcorner')).w > 0);
    const { rx } = await rulersOf(tool);
    assert.ok(spanOf(rx, '100') !== undefined);
});

test('the rulers scale with the zoom and keep file pixels', async (t) => {
    const tool = await startTool({ fixture: 'canvas_app.m' });
    t.after(() => tool.close());
    const at = await middleOfCanvas(tool);

    const before = await rulersOf(tool);
    const beforeX = spanOf(before.rx, '100').x + NUMBER_OFFSET - before.root.x;
    assert.ok(Math.abs(beforeX - 100) <= 0.5,
        `at 100 %, file x = 100 sits ${beforeX} px from the corner`);

    for (let step = 0; step < 3; step += 1) {
        await tool.page.wheel(at.x, at.y, -120, { modifiers: ['ctrl'] });
        await moment();
    }
    assert.equal((await stateOf(tool)).zoom, 2);

    const after = await rulersOf(tool);
    assert.equal(spanOf(after.rx, '100').text, '100');   // the number still names the file pixel
    const afterX = spanOf(after.rx, '100').x + NUMBER_OFFSET - after.root.x;
    assert.ok(Math.abs(afterX - 200) <= 0.5,
        `at 200 %, file x = 100 sits ${afterX} px from the corner`);
    assert.ok(Math.abs(afterX - 2 * beforeX) <= 1, 'twice as far from the corner');
    const beforeY = spanOf(before.ry, '100').y + NUMBER_OFFSET - before.root.y;
    const afterY = spanOf(after.ry, '100').y + NUMBER_OFFSET - after.root.y;
    assert.ok(Math.abs(beforeY - 100) <= 0.5,
        `at 100 %, file y = 100 sits ${beforeY} px from the corner`);
    assert.ok(Math.abs(afterY - 200) <= 0.5,
        `at 200 %, file y = 100 sits ${afterY} px from the corner`);
});

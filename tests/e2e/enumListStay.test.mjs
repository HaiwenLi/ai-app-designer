// The enum list stays closed and clean (M2a, ruling C5): a REFUSED pick does not reopen
// the list - the item's click does not bubble into the wrap's opener - and a redraw with
// the list open takes the list (and its document listener) down with the row. The fixture
// is a crafted app whose HorizontalAlignment shares its line with the Text, so the
// planner refuses the pick. The page is driven in headless Edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTool, writeTempFile } from '../helpers/tool.mjs';
import { stateOf, clickElement, clickPoint } from '../helpers/page.mjs';

const L_RECT = [40, 200, 100, 22];
const FIXTURE = `classdef enum_pin_app < matlab.apps.AppBase
    %ENUM_PIN_APP  A label whose HorizontalAlignment shares its line with the Text.
    properties (Access = public)
        UIFigure
        L
    end
    methods (Access = public)
        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 400 300];
            app.L = uilabel(app.UIFigure);
            app.L.Position = [40 200 100 22];
            app.L.HorizontalAlignment = 'left'; app.L.Text = 'L';
        end
    end
end
`;

async function selectL(tool) {
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, [L_RECT[0] + L_RECT[2] / 2, L_RECT[1] + L_RECT[3] / 2]);
    await tool.page.waitFor('window.designer.state().selection.length === 1');
}

async function openList(tool) {
    await clickElement(tool, '#inspector [data-insp-editor="HorizontalAlignment"]');
    await tool.page.waitFor("document.querySelector('#inspector .dd-list') !== null");
}

test('a refused enum pick does not reopen the list', async (t) => {
    const filePath = await writeTempFile('enum_pin_app.m', FIXTURE);
    const tool = await startTool({ filePath });
    t.after(() => tool.close());
    await selectL(tool);
    await openList(tool);

    const items = await tool.page.evaluate(
        "document.querySelectorAll('#inspector .dd-item').length");
    assert.ok(items >= 2, 'the list shows the enum values');
    await clickElement(tool, '#inspector .dd-list .dd-item:nth-child(2)');   // a refused pick

    const state = await stateOf(tool);
    assert.equal(await tool.page.evaluate("document.querySelector('#inspector .dd-list') === null"),
        true, 'the list stays closed after a refused pick');
    assert.equal(await tool.page.evaluate(
        "document.querySelector('#inspector [data-insp-editor=\"HorizontalAlignment\"].err') !== null"),
        true, 'the row says why the pick was refused');
    assert.equal(state.dirty, false, 'nothing was written');
});

test('a redraw with the list open takes the list down', async (t) => {
    const filePath = await writeTempFile('enum_pin_app.m', FIXTURE);
    const tool = await startTool({ filePath });
    t.after(() => tool.close());
    await selectL(tool);
    await openList(tool);

    // A click on the empty canvas clears the selection and redraws the rows: the open list
    // is gone, and no stale listener of it answers afterwards.
    const root = await tool.page.box('#appRoot');
    await clickPoint(tool, root, [500, 380]);
    await tool.page.waitFor('window.designer.state().selection.length === 0');
    assert.equal(await tool.page.evaluate("document.querySelector('#inspector .dd-list') === null"),
        true, 'the list is gone after the redraw');
});

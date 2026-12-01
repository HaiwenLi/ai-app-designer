// R1 regression (the re-review's finding): parentUnderPointer's ancestor walk honored
// uipanel only, so a group hosted on a TAB answered the figure - a child of that group,
// dropped inside its own tab, was reparented to the app root (the drag) or placed at the
// root (the placement). The walk now answers the nearest pixel container: a uipanel
// directly, a tab as the tab its group shows. Pinned here at the core level, on a
// synthetic control graph shaped like the corpus's own tab-hosted group.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parentUnderPointer } from '../../src/core/place.mjs';

// The AApp-shaped chain: a figure, a tab group, a shown tab, a button group ON THE TAB,
// the group's radios, and a panel-hosted group as the control case.
const ROWS = [
    { name: 'UIFigure', type: 'uifigure', parent: '' },
    { name: 'TabGroup', type: 'uitabgroup', parent: 'UIFigure' },
    { name: 'MainTab', type: 'uitab', parent: 'TabGroup', shown: true },
    { name: 'OtherTab', type: 'uitab', parent: 'TabGroup' },
    { name: 'MethodGroup', type: 'uibuttongroup', parent: 'MainTab' },
    { name: 'MIdt', type: 'uiradiobutton', parent: 'MethodGroup' },
    { name: 'MFpdt', type: 'uiradiobutton', parent: 'MethodGroup' },
    { name: 'EditField_2', type: 'uieditfield', parent: 'MainTab' },
    { name: 'Panel_1', type: 'uipanel', parent: 'MainTab' },
    { name: 'PanelGroup', type: 'uibuttongroup', parent: 'Panel_1' },
    { name: 'PRadio', type: 'uiradiobutton', parent: 'PanelGroup' },
];

test('a child of a group hosted on a tab answers that tab, not the app root', () => {
    // the walk passes the button group and answers the pixel container around it: the
    // shown tab (at the base commit this cell answered '$root', tearing such a child
    // out of its group and its tab on any in-tab drop)
    assert.equal(parentUnderPointer(ROWS, 'MIdt'), 'MainTab');
    assert.equal(parentUnderPointer(ROWS, 'MFpdt'), 'MainTab');
    // the group itself, hit directly, answers the same tab
    assert.equal(parentUnderPointer(ROWS, 'MethodGroup'), 'MainTab');
});

test('a child of a group hosted on a panel still answers that panel', () => {
    // the control case that was already right stays right: the walk finds the panel
    // before any tab above it
    assert.equal(parentUnderPointer(ROWS, 'PRadio'), 'Panel_1');
    assert.equal(parentUnderPointer(ROWS, 'PanelGroup'), 'Panel_1');
});

test('a direct child of a tab answers the shown tab, as it always did', () => {
    assert.equal(parentUnderPointer(ROWS, 'EditField_2'), 'MainTab');
    // a tab hit directly answers the tab its group shows
    assert.equal(parentUnderPointer(ROWS, 'MainTab'), 'MainTab');
    assert.equal(parentUnderPointer(ROWS, 'OtherTab'), 'MainTab');
});

test('the background and the figure still answer the figure', () => {
    assert.equal(parentUnderPointer(ROWS, ''), '$root');
    assert.equal(parentUnderPointer(ROWS, 'UIFigure'), '$root');
    assert.equal(parentUnderPointer(ROWS, 'TabGroup'), '$root');
});

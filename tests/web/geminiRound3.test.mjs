// Gemini round-3 web fixes: focused red-first pins for findings 19-26 and R14, at the seams
// the Node harness can drive without a browser:
//   19  the inspector's color rows (kindAccepts / colorSwatch, exported for this pin)
//   20  applyRenameControl must refuse on ANY failed trial op, not only the last
//   21  a delete or a draft cancel takes every nested draft record and its selection out
//   22  the reparent fold's Position pattern accepts a semicolon-less line
//   23  pinned in tests/e2e/geminiRound3.test.mjs (app.mjs needs the browser)
//   24  pinned in tests/e2e/geminiRound3.test.mjs (the enum lifecycle needs the page)
//   25  bindReload: no poll behind a busy ask or a dialog, and a stale opened id no-ops the
//       late success AND the late failure of every old-file await
//   26  bootState drops an empty stored file id; the position field's blur restores the
//       baseline; the tree's destroy takes the open rename editor's listeners down
//   R14 the core `no single creation block` delete refusal maps to the page's Chinese
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/web/session.mjs';
import { bindReload } from '../../src/web/reload.mjs';
import { bootState } from '../../src/web/bootState.mjs';
import { attachPositionInput } from '../../src/web/statusbar.mjs';
import { renderTree } from '../../src/web/tree.mjs';
import { structuralRefusalZh } from '../../src/web/gestures.mjs';
import { makeDeleteControl } from '../../src/core/makeOp.mjs';
import { literalInfo } from '../../src/core/literalInfo.mjs';
import { sha256Hex } from '../helpers/env.mjs';

// A small app with a panel and a button that carries a Text line, the shape the rename,
// the fold and the delete pins replay on.
const APP_LINES = [
    'classdef app < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
    '        Panel',
    '        Btn',
    '    end',
    '',
    '    methods (Access = public)',
    '        function createComponents(app)',
    '',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '',
    '            app.Panel = uipanel(app.UIFigure);',
    '            app.Panel.Position = [40 40 500 300];',
    '',
    '            app.Btn = uibutton(app.Panel);',
    '            app.Btn.Position = [20 20 80 22];',
    "            app.Btn.Text = 'Run';",
    '        end',
    '    end',
    'end',
    '',
].join('\n');

const enc = (text) => new TextEncoder().encode(text);
const shaOf = (text) => sha256Hex(enc(text)).toLowerCase();

function openedSession(text = APP_LINES, id = 'f1') {
    const session = createSession();
    session.open({ id, name: 'app.m', bytes: enc(text), sha256: shaOf(text) });
    return session;
}

function draftEdit(parent, name, type = 'uibutton') {
    return {
        kind: 'addControl',
        parent,
        position: [20, 20, 80, 22],
        components: [{ name, type, variant: '', props: [] }],
    };
}

// A chain of three nested drafts inside the opened Panel: a panel draft in the file's
// panel, a second in the first, a button in the second.
function nestedDrafts(session) {
    assert.equal(session.applyEdit(draftEdit('Panel', 'DraftA', 'uipanel')).ok, true);
    assert.equal(session.applyEdit(draftEdit('DraftA', 'DraftB', 'uipanel')).ok, true);
    assert.equal(session.applyEdit(draftEdit('DraftB', 'DraftC', 'uibutton')).ok, true);
    session.select(['DraftA', 'DraftB', 'DraftC']);
}

// ===========================================================================
// 19 - the color rows: a MATLAB [r g b] matrix is a 1x3 matrix, whose literal value is
// [[r, g, b]] - the old `value.length === 3` checks saw one row and refused. The swatch
// and the acceptance are exported for this pin.

const { colorSwatch, kindAccepts } = await import('../../src/web/inspector.mjs');

test('a [r g b] color literal is accepted and swatched, with legal controls', () => {
    const rgb = literalInfo('[0.1 0.5 1]');
    assert.equal(rgb.isLiteral, true);
    assert.equal(kindAccepts('color', rgb.value), true,
        'the 1x3 matrix the literal reader answers must be an accepted color');
    assert.equal(colorSwatch('[0.1 0.5 1]'), 'rgb(26,128,255)');

    // legal controls that must stay as they are
    assert.equal(kindAccepts('color', literalInfo("'#aabbcc'").value), true,
        'a string color stays accepted');
    assert.equal(colorSwatch("'#aabbcc'"), '#aabbcc', 'a string color swatches itself');
    assert.equal(kindAccepts('color', literalInfo('[0.1 0.5]').value), false,
        'a two-entry matrix is no color');
    assert.equal(colorSwatch("'auto'"), '#cccccc', 'a word color falls back to the neutral swatch');
});

test('the RGB swatch clamps each byte into 0-255', () => {
    assert.equal(colorSwatch('[1.5 0.5 -0.2]'), 'rgb(255,128,0)');
});

test('a non-finite RGB word is no color: refused and fallback-swatched', () => {
    // literalInfo reads the NaN/Inf words as null entries inside the matrix; a color row
    // must refuse the triplet and keep the neutral swatch, never rgb(null, ...)
    const nanTriplet = literalInfo('[NaN 0 1]');
    assert.equal(nanTriplet.isLiteral, true);
    assert.equal(kindAccepts('color', nanTriplet.value), false,
        'a NaN entry refuses the color row');
    assert.equal(kindAccepts('color', literalInfo('[Inf 0 1]').value), false,
        'an Inf entry refuses the color row');
    assert.equal(colorSwatch('[NaN 0 1]'), '#cccccc', 'the fallback swatch, not rgb(null,...)');
    assert.equal(colorSwatch('[Inf 0 1]'), '#cccccc');
});

// ===========================================================================
// 20 - the rename trial must refuse on the FIRST failed op: a pending draft whose name the
// rename makes colliding sat between the rename op and a property record that passed, and
// the last-op check accepted the whole composition.

test('a rename refuses when an intermediate pending op fails, not only the last', async () => {
    const session = openedSession();
    // a draft named New: legal at its press, colliding once the rename Btn -> New replays first
    assert.equal(session.applyEdit(draftEdit('Panel', 'New')).ok, true);
    // a property record on Btn that migrates onto New and replays fine
    assert.equal(session.applyEdit(
        { kind: 'setProperty', control: 'Btn', prop: 'Text', value: "'X'" }).ok, true);

    const answer = session.renameControl('Btn', 'New');
    assert.equal(answer.ok, false,
        'the colliding intermediate draft must refuse the whole rename');
    // the pending set stands exactly as it was: the draft and the property record, no rename
    assert.deepEqual([...session.pending.keys()].sort(), ['Btn:Text', 'addControl:New']);
});

test('a rename with a passing composition still lands (legal control)', async () => {
    const session = openedSession();
    assert.equal(session.applyEdit(
        { kind: 'setProperty', control: 'Btn', prop: 'Text', value: "'X'" }).ok, true);
    const answer = session.renameControl('Btn', 'Run2');
    assert.equal(answer.ok, true, answer.why ?? '');
    assert.deepEqual([...session.pending.keys()].sort(), ['Run2:Text', 'rename:Btn'],
        'the migrated record replays onto the new name');
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true, `the save replays cleanly: ${plan.problems.join('; ')}`);
});

// ===========================================================================
// 21 - the transitive draft cleanup (R11): BOTH pending records and the selection. The
// fixed-point closure takes the drafts of dropped drafts, on the delete of an opened
// container and on the cancel of a draft container alike.

test('deleting an opened container drops nested draft records and their selection', () => {
    const session = openedSession();
    nestedDrafts(session);

    const answer = session.deleteControl(['Panel']);
    assert.equal(answer.ok, true, answer.why ?? '');
    assert.deepEqual([...session.pending.keys()], ['delete:Panel'],
        'every nested draft record goes with the deleted container');
    assert.deepEqual(session.state().selection, [],
        'the dropped drafts leave the selection too');
});

test('cancelling a draft container drops its nested drafts and their selection', () => {
    const session = openedSession();
    nestedDrafts(session);

    const answer = session.deleteControl(['DraftA']);   // a draft: the cancel path
    assert.equal(answer.ok, true, answer.why ?? '');
    assert.deepEqual([...session.pending.keys()], [],
        'the nested drafts cannot replay without their parent draft');
    assert.deepEqual(session.state().selection, []);
});

test('a delete keeps records of untouched controls and its own name (legal control)', () => {
    const session = openedSession();
    // a record on the figure - a control the delete of the panel does not take
    assert.equal(session.applyEdit(
        { kind: 'setProperty', control: 'UIFigure', prop: 'Position',
            value: '[100 100 600 400]' }).ok, true);
    session.select(['UIFigure']);
    const answer = session.deleteControl(['Panel']);
    assert.equal(answer.ok, true, answer.why ?? '');
    assert.deepEqual(
        [...session.pending.keys()].sort(), ['UIFigure:Position', 'delete:Panel'],
        'an untouched control’s record survives the delete');
    assert.deepEqual(session.state().selection, ['UIFigure']);
});

// ===========================================================================
// 22 - the reparent fold's Position rewrite pattern must accept a semicolon-less line:
// the core apply already rebases one (it plans semicolonless Positions itself); the fold
// refused with `the control Panel has no Position line`.

const PANEL_NO_SEMICOLON = APP_LINES.replace(
    'app.Btn.Position = [20 20 80 22];',
    'app.Btn.Position = [20 20 80 22]');

test('a reparent-then-drag folds on a semicolon-less Position line', async () => {
    const session = openedSession(PANEL_NO_SEMICOLON);
    assert.equal(session.reparentControl('Btn', '').ok, true);
    const drag = session.applyEdit(
        { kind: 'setPosition', control: 'Btn', value: [60, 60, 80, 22] });
    assert.equal(drag.ok, true, `the fold must take the drag: ${drag.why}`);

    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true, `the save replays cleanly: ${plan.problems.join('; ')}`);
    const text = Buffer.from(plan.bytes).toString('utf8');
    // the file's own line style carries: the saved line keeps the semicolon-less shape
    assert.match(text, /app\.Btn\.Position = \[60 60 80 22\];?/,
        'the folded drag lands in the saved file');
});

test('a semicolon-less Position still folds when the line stands (legal control)', async () => {
    const session = openedSession(APP_LINES);
    assert.equal(session.reparentControl('Btn', '').ok, true);
    const drag = session.applyEdit(
        { kind: 'setPosition', control: 'Btn', value: [60, 60, 80, 22] });
    assert.equal(drag.ok, true, `the fold works today with the semicolon: ${drag.why}`);
});

// A no-op rebase: the rebase the reparent computes equals the Position the file already
// holds, so the folded record's `expect` equals `openedText` - legal, not a missing line.

const SAME_FRAME_APP = APP_LINES
    .replace('        Panel\n        Btn', '        Panel\n        OtherPanel\n        Btn')
    .replace('            app.Btn = uibutton(app.Panel);',
        '            app.OtherPanel = uipanel(app.UIFigure);\n'
        + '            app.OtherPanel.Position = [40 40 500 300];\n'
        + '\n'
        + '            app.Btn = uibutton(app.Panel);');

test('a same-parent no-op rebase accepts a folded Position edit', async () => {
    const session = openedSession();
    assert.equal(session.reparentControl('Btn', 'Panel').ok, true);
    const drag = session.applyEdit(
        { kind: 'setPosition', control: 'Btn', value: [30, 30, 80, 22] });
    assert.equal(drag.ok, true, drag.why);
    assert.deepEqual([...session.pending.keys()], ['reparent:Btn', 'Btn:Position']);
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true, plan.problems.join('; '));
    assert.match(Buffer.from(plan.bytes).toString('utf8'),
        /app\.Btn\.Position = \[30 30 80 22\]/);
});

test('a different-parent no-op rebase accepts a folded Position edit', async () => {
    const session = openedSession(SAME_FRAME_APP);
    assert.equal(session.reparentControl('Btn', 'OtherPanel').ok, true);
    const drag = session.applyEdit(
        { kind: 'setPosition', control: 'Btn', value: [30, 30, 80, 22] });
    assert.equal(drag.ok, true, drag.why);
    const plan = await session.planSave(session.opened.sha256);
    assert.equal(plan.ok, true, plan.problems.join('; '));
    const text = Buffer.from(plan.bytes).toString('utf8');
    assert.match(text, /app\.Btn = uibutton\(app\.OtherPanel\)/);
    assert.match(text, /app\.Btn\.Position = \[30 30 80 22\]/);
});

// ===========================================================================
// 25 - bindReload: the poll stands behind a busy ask or a live dialog, and after every
// await of an old file's stat/read BOTH the success and the failure no-op once the opened
// file's id changed (R13). A real session and controllable client fakes drive it.

// Minimal DOM stubs: reload.mjs and dialogs.mjs read the global document at call time.
function stubDocument() {
    const original = globalThis.document;
    globalThis.document = {        // no hidden flag, no live dialog, listener bookkeeping
        addEventListener() {},
        removeEventListener() {},
    };
    return () => { globalThis.document = original; };
}

function reloadHarness() {
    const restore = stubDocument();
    const session = openedSession();
    const f1File = { id: 'f1', name: 'app.m', bytes: enc(APP_LINES), sha256: shaOf(APP_LINES) };
    const f2Text = `${APP_LINES}% extra comment\n`;
    const diagnostics = [];
    const statuses = [];
    let statCalls = 0;
    const client = {
        stat: async () => { statCalls += 1; return { sha256: f1File.sha256 }; },
        file: async () => f1File,
    };
    const ctl = bindReload({
        root: {},
        client,
        session,
        viewOf: () => ({}),
        confirmReload: async () => 'cancel',
        setReloadDiagnostics: (list) => { diagnostics.push(...list); },
        setStatus: (text) => { statuses.push(text); },
        render: () => {},
        describe: (err) => `ERR:${err.message}`,
    });
    return {
        ctl, session, f1File, diagnostics, statuses, client,
        swapTo(other = 'f2') {
            session.open({ id: other, name: 'other_app.m', bytes: enc(f2Text), sha256: shaOf(f2Text) });
        },
        statCalls: () => statCalls,
        restore,
    };
}

test('a late stat success no-ops when the opened file changed', async () => {
    const h = reloadHarness();
    try {
        h.client.stat = async () => { h.swapTo(); return { sha256: 'zz' }; };
        await h.ctl.pollOnce();
        assert.equal(h.session.opened.id, 'f2',
            'the old file must not reload over the newly opened one');
        assert.deepEqual(h.diagnostics, []);
        assert.deepEqual(h.statuses, []);
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

test('a late stat failure no-ops when the opened file changed', async () => {
    const h = reloadHarness();
    try {
        h.client.stat = async () => { h.swapTo(); throw new Error('disk gone'); };
        await h.ctl.pollOnce();
        assert.deepEqual(h.diagnostics, [],
            'the old file’s error must not sit over the new file');
        assert.deepEqual(h.statuses, []);
        assert.equal(h.session.opened.id, 'f2');
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

test('a late read success no-ops when the opened file changed (poll path)', async () => {
    const h = reloadHarness();
    try {
        h.client.stat = async () => ({ sha256: 'zz' });
        h.client.file = async () => { h.swapTo(); return h.f1File; };
        await h.ctl.pollOnce();
        assert.equal(h.session.opened.id, 'f2');
        assert.deepEqual(h.diagnostics, []);
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

test('a late read failure no-ops when the opened file changed (poll path)', async () => {
    const h = reloadHarness();
    try {
        h.client.stat = async () => ({ sha256: 'zz' });
        h.client.file = async () => { h.swapTo(); throw new Error('read failed'); };
        await h.ctl.pollOnce();
        assert.deepEqual(h.diagnostics, []);
        assert.deepEqual(h.statuses, []);
        assert.equal(h.session.opened.id, 'f2');
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

test('a late read success no-ops when the opened file changed (manual F5 path)', async () => {
    const h = reloadHarness();
    try {
        h.client.stat = async () => ({ sha256: 'zz' });
        h.client.file = async () => { h.swapTo(); return h.f1File; };
        await h.ctl.askReload();
        assert.equal(h.session.opened.id, 'f2');
        assert.deepEqual(h.statuses, []);
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

test('a late read failure no-ops when the opened file changed (manual F5 path)', async () => {
    const h = reloadHarness();
    try {
        h.client.stat = async () => ({ sha256: 'zz' });
        h.client.file = async () => { h.swapTo(); throw new Error('read failed'); };
        await h.ctl.askReload();
        assert.deepEqual(h.diagnostics, []);
        assert.deepEqual(h.statuses, []);
        assert.equal(h.session.opened.id, 'f2');
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

test('the poll stands still while a manual reload ask holds the busy flag', async () => {
    const h = reloadHarness();
    try {
        let release;
        h.client.file = () => new Promise((resolve) => { release = resolve; });
        const asking = h.ctl.askReload();       // busy = true from here
        await Promise.resolve();
        let polled = 0;
        h.client.stat = async () => { polled += 1; return { sha256: 'zz' }; };
        await h.ctl.pollOnce();
        assert.equal(polled, 0, 'no stat behind a busy ask');
        release(h.f1File);                      // the ask finishes on the same file
        await asking;
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

// ===========================================================================
// 26 - bootState: an empty stored file id is no file.

test('bootState drops an empty stored file id', () => {
    const boot = bootState(new URLSearchParams(), { token: 't', fileId: '' });
    assert.equal(boot.fileId, null, "an empty stored id is absent, never GET /api/file/");
    // legal controls
    assert.equal(bootState(new URLSearchParams(), { token: 't', fileId: 'abc' }).fileId, 'abc');
    assert.equal(bootState(new URLSearchParams(), { token: 't' }).fileId, null);
    const fragment = bootState(new URLSearchParams('token=x'), { token: 't', fileId: '' });
    assert.equal(fragment.fileId, null, 'a fragment boot clears the stored id');
});

// ===========================================================================
// 26 - the position field's blur: an edit the owner walks away from restores the baseline
// instead of leaving an uncommitted number in the field.

class FakeElement {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.listeners = {};
        this.children = [];
        this.classList = { set: new Set(), add: (c) => this.classList.set.add(c), remove: (c) => this.classList.set.delete(c), has: (c) => this.classList.set.has(c) };
        this.dataset = {};
        this.style = { setProperty() {} };
        this.value = '';
        this.title = '';
        this.textContent = '';
        this.className = '';
        this.previousElementSibling = null;
        this.parentElement = null;
    }
    addEventListener(kind, fn) { (this.listeners[kind] ??= []).push(fn); }
    removeEventListener(kind, fn) {
        this.listeners[kind] = (this.listeners[kind] ?? []).filter((one) => one !== fn);
    }
    fire(kind, event = { preventDefault() {} }) {
        for (const fn of this.listeners[kind] ?? []) fn(event);
    }
    append(...kids) {
        for (const kid of kids) {
            kid.previousElementSibling = this.children[this.children.length - 1] ?? null;
            kid.parentElement = this;
            this.children.push(kid);
        }
    }
    replaceChildren(...kids) { this.children = kids; }
    closest(selector) {
        const parts = selector.replace(/^\./, '').split(' ');
        let node = this;
        while (node !== null && node !== undefined) {
            const classes = String(node.className).split(/\s+/);
            if (parts.every((part) => classes.includes(part))) return node;
            node = node.parentElement;
        }
        return null;
    }
    contains(node) {
        let at = node;
        while (at !== null && at !== undefined) {
            if (at === this) return true;
            at = at.parentElement;
        }
        return false;
    }
    replaceWith(el) {
        const parent = this.parentElement;
        if (parent === null) return;
        const at = parent.children.indexOf(this);
        parent.children[at] = el;
        el.previousElementSibling = this.previousElementSibling;
        el.parentElement = parent;
    }
    setAttribute() {}
    blur() {}
    focus() {}
    select() {}
}

function blurField() {
    const input = new FakeElement('input');
    const session = openedSession();
    session.select(['Btn']);
    const doc = { createElement: (tag) => new FakeElement(tag) };
    attachPositionInput(input, 0, session, doc);
    input.value = '20';
    input.fire('focus');
    input.value = '999';                    // typed, never committed
    input.fire('blur');
    return { input, session };
}

test('walking away from an uncommitted position field restores the baseline', () => {
    const { input } = blurField();
    assert.equal(input.value, '20', 'the blur restores the value the focus caught');
    assert.equal(input.classList.has('err'), false);
});

test('Enter still commits and a refusal still restores (legal controls)', () => {
    const input = new FakeElement('input');
    const session = openedSession();
    session.select(['Btn']);
    const doc = { createElement: (tag) => new FakeElement(tag) };
    attachPositionInput(input, 0, session, doc);

    input.value = '20';
    input.fire('focus');
    input.value = '50';
    input.fire('keydown', { key: 'Enter', preventDefault() {} });
    const record = session.pending.get('Btn:Position');
    assert.ok(record, 'the committed edit joined the pending set');
    assert.match(record.text, /app\.Btn\.Position = \[50 20 80 22\];/,
        'the committed edit landed');
    assert.equal(input.value, '50', 'the baseline follows the commit');

    const narrow = new FakeElement('input');
    attachPositionInput(narrow, 2, session, doc);
    narrow.value = '20';
    narrow.fire('focus');
    narrow.value = '5';
    narrow.fire('keydown', { key: 'Enter', preventDefault() {} });
    assert.equal(narrow.value, '20', 'a refused commit restores the baseline');
    assert.equal(narrow.classList.has('err'), true, 'the field says why');
});

// ===========================================================================
// 26 - the tree's destroy takes the open rename editor's key listeners down with it.

function treeProbe() {
    const restore = stubDocument();
    const originalCustom = globalThis.CustomEvent;
    globalThis.CustomEvent = class {
        constructor(type, opts) { this.type = type; this.detail = opts?.detail; }
    };
    const documentOriginal = globalThis.document;
    globalThis.document = { createElement: (tag) => new FakeElement(tag) };
    const session = openedSession();
    const root = new FakeElement('div');
    root.ownerDocument = {
        getElementById: () => null,
        createElement: (tag) => new FakeElement(tag),
        querySelector: () => ({ scrollIntoView() {} }),
    };
    const statusSaid = [];
    root.dispatchEvent = (event) => {
        if (event.type === 'designer-status') statusSaid.push(event.detail);
    };
    const handle = renderTree(root, session);
    return {
        handle, root, session, statusSaid,
        rowOf(name) { return root.children.find((row) => row.dataset.tree === name); },
        dblclick(row) {
            for (const fn of root.listeners.dblclick ?? []) {
                fn({ target: row, ctrlKey: false, shiftKey: false, preventDefault() {} });
            }
        },
        restore() {
            handle.destroy();
            restore();
            globalThis.CustomEvent = originalCustom;
            globalThis.document = documentOriginal;
        },
    };
}

test('the tree renames through the inline editor while it stands (legal control)', () => {
    const probe = treeProbe();
    try {
        const row = probe.rowOf('Btn');
        assert.ok(row, 'the tree drew the Btn row');
        probe.dblclick(row);
        const editor = row.children.find((child) => child.className === 'tree-rename');
        assert.ok(editor, 'the double-click opened the inline editor');
        editor.value = 'Renamed';
        editor.fire('keydown', { key: 'Enter', preventDefault() {} });
        assert.ok(probe.session.current().controls.some((c) => c.name === 'Renamed'),
            'Enter applied the rename');
    } finally {
        probe.restore();
    }
});

test('destroy takes the open rename editor’s listeners down', () => {
    const probe = treeProbe();
    try {
        const row = probe.rowOf('Btn');
        probe.dblclick(row);
        const editor = row.children.find((child) => child.className === 'tree-rename');
        assert.ok(editor);
        probe.handle.destroy();
        editor.value = 'Renamed';
        editor.fire('keydown', { key: 'Enter', preventDefault() {} });
        assert.equal(probe.session.current().controls.some((c) => c.name === 'Renamed'), false,
            'a destroyed tree renames nothing');
        assert.equal(editor.listeners.keydown.length, 0, 'the editor’s key listener is gone');
        assert.equal(editor.listeners.blur.length, 0, 'the editor’s blur listener is gone');
    } finally {
        probe.restore();
    }
});

test('the poll stands still while the tab is hidden', async () => {
    const h = reloadHarness();
    try {
        globalThis.document = { hidden: true, addEventListener() {}, removeEventListener() {} };
        let polled = 0;
        h.client.stat = async () => { polled += 1; return { sha256: 'zz' }; };
        await h.ctl.pollOnce();
        assert.equal(polled, 0, 'a hidden tab polls nothing');
        assert.equal(h.session.opened.id, 'f1');
    } finally {
        h.ctl.stop();
        h.restore();
    }
});

// ===========================================================================
// 26 - the typed position validates against the absolute table: a control whose row the
// drawn table does not hold (a child of a hidden tab) is in `absolute` all the same, so its
// typed position still checks the parent's box - the old `rows.find` let it through.

const TAB_APP_LINES = [
    'classdef tabapp < matlab.apps.AppBase',
    '',
    '    properties (Access = public)',
    '        UIFigure',
        'TabGroup',
        'Tab1',
        'Tab2',
        'Area',
        'Btn',
        'Back',
        'Hidden',
    '    end',
    '',
    '    methods (Access = public)',
    '        function createComponents(app)',
    '',
    "            app.UIFigure = uifigure('Visible', 'off');",
    '            app.UIFigure.Position = [100 100 600 400];',
    '',
    '            app.TabGroup = uitabgroup(app.UIFigure);',
    '            app.TabGroup.Position = [20 20 560 360];',
    '',
    "            app.Tab1 = uitab(app.TabGroup, 'Title', '一');",
    "            app.Tab2 = uitab(app.TabGroup, 'Title', '二');",
    '',
    '            app.Area = uipanel(app.Tab1);',
    '            app.Area.Position = [20 20 500 300];',
    '',
    '            app.Btn = uibutton(app.Area);',
    '            app.Btn.Position = [20 20 80 22];',
    '',
    '            app.Back = uipanel(app.Tab2);',
    '            app.Back.Position = [20 20 500 300];',
    '',
    '            app.Hidden = uibutton(app.Back);',
    '            app.Hidden.Position = [10 10 80 22];',
    '        end',
    '    end',
    'end',
    '',
].join('\n');

function hiddenTabField() {
    const session = openedSession(TAB_APP_LINES);
    session.select(['Hidden']);                 // a child of the hidden 二 tab
    const input = new FakeElement('input');
    const doc = { createElement: (tag) => new FakeElement(tag) };
    attachPositionInput(input, 0, session, doc);
    return { session, input };
}

test('a typed position of a hidden-tab child still checks the parent’s box', () => {
    const { session, input } = hiddenTabField();
    input.value = '10';
    input.fire('focus');
    input.value = '5000';                       // far outside Back's drawable box
    input.fire('keydown', { key: 'Enter', preventDefault() {} });
    assert.equal(session.pending.has('Hidden:Position'), false,
        'an out-of-parent position is refused even off the canvas');
    assert.equal(input.classList.has('err'), true, 'the field says why');
});

test('a legal typed position of a hidden-tab child still applies (legal control)', () => {
    const { session, input } = hiddenTabField();
    input.value = '10';
    input.fire('focus');
    input.value = '30';
    input.fire('keydown', { key: 'Enter', preventDefault() {} });
    assert.match(session.pending.get('Hidden:Position').text,
        /app\.Hidden\.Position = \[30 10 80 22\];/, 'an in-parent position applies');
});


// ===========================================================================
// R14 - the core delete refusal for a control with no single creation block says its
// sentence in the page's Chinese, through the shared structuralRefusalZh.

test('the no-single-creation-block delete refusal maps to the page’s Chinese', () => {
    const zh = structuralRefusalZh(
        'the control Ghost has no single creation block the delete can remove');
    assert.equal(zh, '控件 Ghost 没有可删除的单一创建块');
    assert.equal(/[\u4e00-\u9fff]/.test(zh), true, 'the page never says the raw English');
});

test('the core planner answers the exact sentence on a blockless control', () => {
    // A real model, forged one step: Btn keeps its model entry, its creation line is gone,
    // so no creation block is left for a delete to remove.
    const session = openedSession();
    const model = session.current();
    model.lines = model.lines.filter((line) => !line.includes('app.Btn = uibutton'));
    const [op, reason] = makeDeleteControl(model, ['Btn']);
    assert.equal(op, null);
    assert.equal(reason, 'the control Btn has no single creation block the delete can remove');
    assert.equal(structuralRefusalZh(reason), '控件 Btn 没有可删除的单一创建块');
});

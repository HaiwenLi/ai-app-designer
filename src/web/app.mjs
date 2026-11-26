/**
 * The page (Task 12, extended by Tasks 13 and 14): the shell of the approved mock, opened on the
 * file the URL names. It reads the token from location.search and the file id from location.hash,
 * asks /api/file/<id>, hands the answer to the session, and installs the page's one global:
 *
 *   window.designer = { ready: Promise, state(): object }
 *
 * ready resolves once the file is opened or its message is shown, with state(); state answers
 * { name, dirty, selection, zoom, saveTime, status, diagnostics, root, controls } - the root
 * and the controls are the session's placement of the file, dirty and selection are the session's
 * edits and selection, and diagnostics holds the layout's messages first and the file's own after
 * them. A file that is not 2xx, and an app with no uifigure in createComponents, puts a message on
 * the diagnostics line and draws nothing; the palette only says that this version cannot place a
 * control. renderCanvas draws the controls, renderTree fills the component tree, and bindGestures
 * gives the canvas its click and drag; all three read the session, and render() writes the shell
 * from the same state, so the document tab's dot, the status bar and the canvas always agree.
 *
 * The status line's message is written by render() alone: the gestures announce theirs with a
 * 'designer-status' event on the canvas, the palette sets its own, and a change of the session
 * keeps the last message.
 *
 * Nothing is written anywhere; the file is only read.
 */
import { createClient } from './client.mjs';
import { createSession } from './session.mjs';
import { createStatusBar } from './statusbar.mjs';
import { renderCanvas } from './canvas.mjs';
import { renderTree } from './tree.mjs';
import { bindGestures } from './gestures.mjs';
import { positionOf } from '../core/rectsOf.mjs';

const NO_APP = '没有找到 createComponents 里的 uifigure：这不是 App Designer 导出风格的 app';
const PALETTE_ONLY = '此版本还不能放置控件';

const token = new URLSearchParams(location.search).get('token') ?? '';
const fileId = new URLSearchParams(location.hash.replace(/^#/, '')).get('file');

const client = createClient({ token });
const session = createSession();
const bar = createStatusBar(document);
renderCanvas(document.getElementById('canvas'), session);
renderTree(document.getElementById('tree'), session);
bindGestures(document.getElementById('canvas'), session);

const diagnosticsElement = document.getElementById('diag');
const docName = document.getElementById('docName');
const docDot = document.querySelector('.doctab .dot');
const paletteCount = document.getElementById('palCount');

let fileDiagnostics = [];
let status = '';

// ===========================================================================
// What the tests read: the page's one global.
function state() {
    const view = session.state();
    return {
        name: view.name,
        dirty: view.dirty,
        selection: view.selection,
        zoom: view.zoom,
        saveTime: view.saveTime,
        status,
        diagnostics: view.diagnostics.concat(fileDiagnostics),
        root: view.root,
        controls: view.controls,
    };
}

// ===========================================================================
// The page's picture of the session, written into the shell in one place.
function render() {
    const view = session.state();
    docName.textContent = view.name ?? '';
    if (docDot !== null) docDot.hidden = view.dirty !== true;

    const fields = primaryFields(view);
    bar.update({
        name: view.name,
        dirty: view.dirty,
        selection: view.selection,
        zoom: view.zoom,
        x: fields === null ? null : fields[0],
        y: fields === null ? null : fields[1],
        w: fields === null ? null : fields[2],
        h: fields === null ? null : fields[3],
        status,
    });
    renderDiagnostics(view.diagnostics.concat(fileDiagnostics));
}

// ===========================================================================
// The [x y w h] of the primary selection - the last name of the selection - in its parent's
// frame: the file's literal Position when it has one (the value an edit would write), else the
// rectangle the page places it at. null when nothing is selected, or the control has no place.
function primaryFields(view) {
    if (view.selection.length === 0) return null;
    const name = view.selection[view.selection.length - 1];
    const model = session.current();
    const control = model === null ? undefined : model.controls.find((entry) => entry.name === name);
    if (control !== undefined) {
        const position = positionOf(control);
        if (position !== null) return position.slice();
    }
    const placed = view.controls.find((entry) => entry.name === name);
    if (placed !== undefined && placed.rect !== null) return placed.rect.slice();
    return null;
}

function renderDiagnostics(messages) {
    diagnosticsElement.replaceChildren();
    if (messages.length === 0) return;
    const caption = document.createElement('b');
    caption.textContent = `▸ 诊断 (${messages.length})`;
    diagnosticsElement.append(caption);
    for (const message of messages) {
        const line = document.createElement('span');
        line.textContent = message;
        diagnosticsElement.append(line);
    }
}

// The message a failed call shows: the answer's own, with the line of a syntax error.
function describe(err) {
    if (err !== null && typeof err === 'object') {
        if (err.code === 'SourceHasSyntaxError') {
            return Number.isInteger(err.line) ? `第 ${err.line} 行有语法错误` : '文件有语法错误';
        }
        if (err.code === 'NotUtf8') return '文件不是 UTF-8 编码';
        if (err.code === 'NotFound') return '服务器上已经没有这个文件';
        if (typeof err.message === 'string' && err.message !== '') return err.message;
    }
    return String(err);
}

// ===========================================================================
// Opening the file the URL names.
async function boot() {
    if (fileId !== null) {
        try {
            const file = await client.file(fileId);
            session.open(file);
            const controls = session.opened.model.controls;
            if (!controls.some((control) => control.type === 'uifigure')) {
                fileDiagnostics = [NO_APP];
            }
        } catch (err) {
            fileDiagnostics = [describe(err)];
        }
    }
    render();
    return state();
}

// ===========================================================================
// The palette of this version: it says why it does nothing.
document.getElementById('palette').addEventListener('click', (event) => {
    const leaf = event.target.closest('.pi.leaf');
    if (leaf === null) return;
    status = PALETTE_ONLY;
    render();
});

// A gesture's own sentence on the status line, from bindGestures.
document.addEventListener('designer-status', (event) => {
    status = String(event.detail ?? '');
    render();
});

// The shell is written from the session after every change: an open, an edit, a selection.
session.subscribe(() => render());

// The palette's count, as the mock's own script counted it.
if (paletteCount !== null) {
    paletteCount.textContent = `${document.querySelectorAll('.pi.leaf').length} 种`;
}

render();

// The handle is in place before the file is read, so a test can wait on it.
const ready = boot().catch((err) => {
    fileDiagnostics = [describe(err)];
    render();
    return state();
});

window.designer = { ready, state };

/**
 * The page (Task 12, extended by Tasks 13 and 14): the shell of the approved mock, opened on the
 * file the URL names. It reads the token from location.search and the file id from location.hash,
 * asks /api/file/<id>, hands the answer to the session with the canvas's client size less the
 * sizer's margin - so a file larger than the canvas opens at the largest zoom step that fits,
 * for the eye alone, and the status bar shows the zoom (Task 19) - and installs the page's one
 * global:
 *
 *   window.designer = { ready: Promise, state(): object }
 *
 * ready resolves once the file is opened or its message is shown, with state(); state answers
 * { name, dirty, selection, zoom, saveTime, status, diagnostics, root, controls } - the root
 * and the controls are the session's placement of the file, dirty and selection are the session's
 * edits and selection, and diagnostics holds the layout's messages first and the file's own after
 * them. A file that is not 2xx, and an app with no uifigure in createComponents, puts a message on
 * the diagnostics line and draws nothing; a click on a leaf of the palette marks that leaf and the
 * status line says that this version cannot place a control, and a press anywhere on the canvas
 * takes the mark off. renderCanvas draws the controls,
 * renderTree fills the component tree, bindInspector fills the property pane, bindGestures gives
 * the canvas its click and drag, and bindCommands gives the toolbar its alignment commands; all
 * five read the session, and render()
 * writes the shell from the same state, so the document tab's dot, the status bar and the canvas
 * always agree.
 *
 * The status line's message is written by render() alone: the gestures announce theirs with a
 * 'designer-status' event on the canvas, the palette sets its own, and a change of the session
 * keeps the last message. The snap's sentence on the bar's own field is kept the same way, from
 * a 'designer-snap' event; an empty one puts the bar's default 网格 10 px · 吸附 4 px back.
 *
 * 保存 (#btnSave, and Ctrl+S) is the page's only way to write the owner's file: the disk's hash,
 * then the session's plan, then the dialog of the changed lines, then the server's save. A save
 * that cannot go ahead says why on the diagnostics line and the status line and opens no dialog;
 * one that is confirmed but refused leaves the page's edits as they are. A stat or a save the
 * server does not answer within ten seconds is said as 「服务器没有应答」; a save written whose
 * re-read fails is said as well, so a throw after the file was written is never left unheard.
 * A call that never reached the server at all - the fetch could not connect - is said as
 * 「无法连接到服务器」, and 「保存失败：无法连接到服务器」 for a save.
 *
 * 撤销 (#btnUndo, and Ctrl+Z) and 重做 (#btnRedo, and Ctrl+Y or Ctrl+Shift+Z) are the two
 * buttons of the history: they are enabled as the session's canUndo and canRedo say - the
 * disabled property and the grey of the mock come and go together - and a click on them is an
 * undo or a redo. The status line says 已撤销 and 已重做.
 *
 * Nothing else is written anywhere; an open only reads the file.
 */
import { createClient } from './client.mjs';
import { createSession } from './session.mjs';
import { createStatusBar, bindPositionFields } from './statusbar.mjs';
import { renderCanvas } from './canvas.mjs';
import { renderTree } from './tree.mjs';
import { bindGestures, isField } from './gestures.mjs';
import { bindCommands } from './commands.mjs';
import { bindInspector } from './inspector.mjs';
import { confirmSave, confirmReload } from './dialogs.mjs';
import { bindDiagnostics, diagnosticsOf } from './diagnostics.mjs';
import { bindReload } from './reload.mjs';
import { positionOf } from '../core/rectsOf.mjs';

const NO_APP = '没有找到 createComponents 里的 uifigure：这不是 App Designer 导出风格的 app';
const PALETTE_ONLY = '此版本还不能放置控件';

const token = new URLSearchParams(location.search).get('token') ?? '';
const fileId = new URLSearchParams(location.hash.replace(/^#/, '')).get('file');

const client = createClient({ token });
const session = createSession();
const bar = createStatusBar(document);
bindPositionFields(document, session);
renderCanvas(document.getElementById('canvas'), session);
renderTree(document.getElementById('tree'), session);
bindInspector(document.getElementById('inspector'), session);
const swSnap = document.getElementById('swSnap');
const swGrid = document.getElementById('swGrid');
bindGestures(document.getElementById('canvas'), session, {
    snapOn: () => swSnap === null || swSnap.checked,
    gridOn: () => swGrid !== null && swGrid.checked,
});
bindCommands(document.querySelector('.toolbar'), session);

const diagnosticsElement = document.getElementById('diag');
let fileDiagnostics = [];
let saveDiagnostics = [];
let reloadDiagnostics = [];
const diagExtras = {
    get load() { return fileDiagnostics; },
    get save() { return saveDiagnostics; },
    get reload() { return reloadDiagnostics; },
};
const diagView = bindDiagnostics(diagnosticsElement, session, diagExtras);
const docName = document.getElementById('docName');
const docDot = document.querySelector('.doctab .dot');
const paletteCount = document.getElementById('palCount');
const undoButton = document.getElementById('btnUndo');
const redoButton = document.getElementById('btnRedo');
let status = '';
let snapText = '';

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
        diagnostics: diagnosticsOf(session, {
            load: fileDiagnostics,
            save: saveDiagnostics,
            reload: reloadDiagnostics,
        }),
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

    // The two buttons of the history say what there is to do: they are disabled, and grey, when
    // there is nothing to undo or to redo.
    setEnabled(undoButton, view.canUndo === true);
    setEnabled(redoButton, view.canRedo === true);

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
        snapText: snapText === '' ? undefined : snapText,
    });
    diagView.refresh();
}

// ===========================================================================
// A button of the toolbar and what it can do: the disabled property and the grey of the mock -
// the class 'off' - come and go together.
function setEnabled(button, enabled) {
    if (button === null) return;
    button.disabled = !enabled;
    button.classList.toggle('off', !enabled);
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

// The message a failed call shows: the answer's own, with the line of a syntax error. SAVING is
// true for a save: a call that never reached the server - no answer, so no status - is a save
// that failed, and is said so with its message. A call that never reached the server at all - the
// fetch could not connect, and the error carries neither a code nor a status - is said in
// Chinese, the way the page says everything.
function describe(err, saving = false) {
    if (err !== null && typeof err === 'object') {
        if (err.code === 'Timeout') return '服务器没有应答';
        if (err.code === 'SourceHasSyntaxError') {
            return Number.isInteger(err.line) ? `第 ${err.line} 行有语法错误` : '文件有语法错误';
        }
        if (err.code === 'NotUtf8') return '文件不是 UTF-8 编码';
        if (err.code === 'NotFound') return '服务器上已经没有这个文件';
        if (err.code === 'FileChanged') return '文件在磁盘上已更改，请先重新加载';
        if (err.code === 'SaveFailed') {
            return typeof err.message === 'string' && err.message !== ''
                ? `保存失败：${err.message}`
                : '保存失败';
        }
        if (err.code === undefined && err.status === undefined) {
            return saving ? '保存失败：无法连接到服务器' : '无法连接到服务器';
        }
        if (saving && !Number.isInteger(err.status)) {
            const message = typeof err.message === 'string' && err.message !== '' ? err.message : String(err);
            return `保存失败：${message}`;
        }
        if (typeof err.message === 'string' && err.message !== '') return err.message;
    }
    return String(err);
}

// ===========================================================================
// The view a file is fitted in at open: the canvas's client size less the margin the sizer
// keeps above the app root and to its left. The margin is read from the sizer's own style -
// the number is the stylesheet's, never this script's.
function viewOf() {
    const canvas = document.getElementById('canvas');
    const sizer = canvas.querySelector('#appSizer');
    const style = sizer === null ? null : getComputedStyle(sizer);
    const left = style === null ? 0 : parseFloat(style.marginLeft) || 0;
    const top = style === null ? 0 : parseFloat(style.marginTop) || 0;
    return {
        viewWidth: canvas.clientWidth - left,
        viewHeight: canvas.clientHeight - top,
    };
}

// ===========================================================================
// Reload: stat poll and F5 ask the same question when edits are pending (Task 28).
const reloadCtl = bindReload({
    root: document.body,
    client,
    session,
    viewOf,
    confirmReload,
    setReloadDiagnostics(messages) {
        reloadDiagnostics = messages.slice();
    },
    setStatus(value) {
        status = value;
    },
    render,
    describe,
});

// ===========================================================================
// Opening the file the URL names.
async function boot() {
    if (fileId !== null) {
        try {
            const file = await client.file(fileId);
            session.open(file, viewOf());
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
// Saving: the hash on disk, the session's plan, the changed lines, then the server's write. Only
// a plan with no problem and at least one change reaches the dialog; only 确定 reaches the server.
let saving = false;

async function saveFile() {
    if (saving) return;
    saving = true;
    try {
        if (session.opened === null) {
            saveDiagnostics = [];
            status = '没有打开的文件';
            render();
            return;
        }

        let stat;
        try {
            stat = await client.stat(session.opened.id);
        } catch (err) {
            saveDiagnostics = [describe(err, true)];
            status = saveDiagnostics[0];
            render();
            return;
        }

        const plan = await session.planSave(stat.sha256);
        if (!plan.ok) {
            saveDiagnostics = plan.problems.slice();
            status = saveDiagnostics[0] ?? '不能保存';
            render();
            return;
        }
        saveDiagnostics = [];

        if (plan.changes.length === 0) {
            status = '没有要保存的修改';
            render();
            return;
        }

        if (!await confirmSave(document.body, plan)) {
            status = '已取消保存';
            render();
            return;
        }

        const id = session.opened.id;
        const expected = session.opened.sha256;
        let answer;
        try {
            answer = await client.save(id, plan.bytes, expected);
        } catch (err) {
            saveDiagnostics = [describe(err, true)];
            status = saveDiagnostics[0];
            render();
            return;
        }

        // The file is written; the page re-reads it. A re-read that fails is said, not thrown:
        // the save did happen, and an unanswered promise would never be heard.
        try {
            session.markSaved(plan.bytes, answer.sha256,
                new Date(typeof answer.savedAt === 'string' ? answer.savedAt : Date.now()));
        } catch {
            saveDiagnostics = ['文件已写入，但页面未能重新读取：请重新打开'];
            status = saveDiagnostics[0];
            render();
            return;
        }
        status = `已保存 ${session.state().saveTime ?? ''}`.trimEnd();
        render();
    } finally {
        saving = false;
    }
}

// ===========================================================================
// The palette of this version: a click marks the kind it names, and the status line says why it
// does nothing. The mark leaves every leaf when a control of the canvas is selected.
const palette = document.getElementById('palette');
let paletteLeaf = null;

function markPaletteLeaf(leaf) {
    if (paletteLeaf !== null) paletteLeaf.classList.remove('on');
    paletteLeaf = leaf;
    if (leaf !== null) leaf.classList.add('on');
}

palette.addEventListener('click', (event) => {
    const leaf = event.target.closest('.pi.leaf');
    if (leaf === null) return;
    markPaletteLeaf(leaf);
    status = PALETTE_ONLY;
    render();
});

// A press anywhere on the canvas - a control or the empty canvas - takes the palette's mark off
// (the review of slice 1 found a click on the empty canvas leaving a leaf marked).
document.getElementById('canvas').addEventListener('pointerdown', () => {
    markPaletteLeaf(null);
});

// A gesture's own sentence on the status line, from bindGestures.
document.addEventListener('designer-status', (event) => {
    status = String(event.detail ?? '');
    render();
});

// A drag's snap sentence, also from bindGestures: kept until the next announcement, and an
// empty one puts the bar's default (网格 10 px · 吸附 4 px) back.
document.addEventListener('designer-snap', (event) => {
    snapText = String(event.detail ?? '');
    render();
});

// 保存, and Ctrl+S as the same command.
document.getElementById('btnSave').addEventListener('click', () => {
    void saveFile();
});

// 撤销 and 重做, and the three keys that are them: Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo.
if (undoButton !== null) {
    undoButton.addEventListener('click', () => {
        undoStep();
    });
}
if (redoButton !== null) {
    redoButton.addEventListener('click', () => {
        redoStep();
    });
}

// One step of the history taken back, or made again: the session answers whether there was one,
// and the status line says which of the two it was.
function undoStep() {
    const answer = session.undo();
    if (answer.ok !== true) return;
    status = '已撤销';
    render();
}

function redoStep() {
    const answer = session.redo();
    if (answer.ok !== true) return;
    status = '已重做';
    render();
}

document.addEventListener('keydown', (event) => {
    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (key === 's') {
        event.preventDefault();
        void saveFile();
        return;
    }
    // The undo and the redo are the field's own keys when a field of the page has the focus: the
    // field undoes its own text, the way the keyboard of the canvas leaves a key to a field.
    if (isField(event.target)) return;
    if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redoStep();
        else undoStep();
        return;
    }
    if (key === 'y') {
        event.preventDefault();
        redoStep();
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'F5') {
        event.preventDefault();
        void reloadCtl.askReload();
    }
});

window.addEventListener('beforeunload', (event) => {
    if (session.pending.size > 0) {
        event.preventDefault();
        event.returnValue = '';
    }
});

// The shell is written from the session after every change: an open, an edit, a selection. A
// selection of the canvas takes the palette's mark off.
session.subscribe(() => {
    if (session.selection.length > 0) markPaletteLeaf(null);
    render();
});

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

/**
 * The page (Task 12, extended by Tasks 13 and 14): the shell of the approved mock, opened on the
 * file the URL names. It reads the token and the file id from location.hash (the token stays
 * out of the query so the page request does not carry it), keeps them in the session storage
 * and strips the fragment from the address bar and the history row after the first load; a
 * load without the fragment reads them back from the session storage,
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
 * the diagnostics line and draws nothing; a click on a leaf of the palette marks that leaf and
 * says the leaf's word on the status line - a placeable leaf arms the place tool, a leaf that
 * cannot place yet says so - and a click or a drop on the canvas places the armed kind, a press
 * anywhere else takes the arm off. renderCanvas draws the controls,
 * renderTree fills the component tree, bindInspector fills the property pane, bindGestures gives
 * the canvas its click and drag, and bindCommands gives the toolbar its alignment commands; all
 * five read the session, and render()
 * writes the shell from the same state, so the document tab's dot, the status bar and the canvas
 * always agree.
 *
 * With no file in the URL the page stands empty (Task 30, design 9.1): the layer #emptyState -
 * the centred message 没有打开的文件, the 打开 button and the files opened earlier in this
 * session, names only, one button each. 打开 asks the server for the native dialog through
 * client.dialog() (POST /api/dialog); the page never names a path of its own - a path reaches it
 * only inside an answer the server gave, and a file the dialog answers is opened the way boot
 * opens one, through the same path of openFileAnswer. The files opened in this session stand in
 * the browser's session storage, id and name only; a click on one asks the server for it by the
 * id the server already registered. While a dialog ask is live a further ask of 打开 is turned
 * away: the native dialog is asked for once, not once per click. The empty state takes part in
 * the one dialog at a time of dialogs.mjs, and a state() answers `empty` for whether it stands
 * and `recents` for the names of the session's files.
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
 * 上移一层 (#btnLayerUp) and 下移一层 (#btnLayerDown) are the two buttons of the draw order
 * (design 7.5): they ride the selection - enabled while the primary is a movable, placed control
 * of the file, disabled on nothing, a draft, a grid-placed child and a tab, through the drag's
 * own canMove - and a click on them is session.reorderControl's op, whose words the command path
 * of commands.mjs says on the status line.
 *
 * Nothing else is written anywhere; an open only reads the file.
 */
import { createClient } from './client.mjs';
import { createSession } from './session.mjs';
import { createStatusBar, bindPositionFields } from './statusbar.mjs';
import { renderCanvas, marginOf, measureFace } from './canvas.mjs';
import { bindRulers } from './rulers.mjs';
import { renderTree } from './tree.mjs';
import { bindGestures, isField } from './gestures.mjs';
import { bindPalette } from './palette.mjs';
import { bindCommands } from './commands.mjs';
import { bindInspector } from './inspector.mjs';
import { confirmSave, confirmReload, confirmNew, confirmJournal, showEmptyState, dialogLive,
    claimDialog, isDialogLive, trapTab } from './dialogs.mjs';
import { bindDiagnostics, diagnosticsOf } from './diagnostics.mjs';
import { bindReload } from './reload.mjs';
import { journalKey, readJournal, writeJournal, clearJournal } from './journal.mjs';
import { bootState } from './bootState.mjs';
import { positionOf, canMove } from '../core/rectsOf.mjs';
import { blankAppBytes, classNameIsLegal } from '../core/blankTemplate.mjs';

const NO_APP = '没有找到 createComponents 里的 uifigure：这不是 App Designer 导出风格的 app';

// The one-time launcher handshake: the launcher hands the token and the file id over in the
// URL fragment - a fragment is never sent to any server, so the hand-off itself is private -
// but the fragment would keep riding the page after the first load: the history row, a
// screenshot and a saved state file would each carry the token (the two windows-cursor
// reviews' P1 residual). So the first boot moves the hand-off into this tab's session storage
// and strips the fragment from the address bar and the history row with replaceState; a later
// load of the same tab reads the pair back from there. What the move holds is bootState's
// decision (S3): a fragment that carries the token but no file - the launcher's no-file launch
// - clears the stored file id as well, so a new launch in the same tab never reopens the tab's
// previous file under the new token, where a later save would write that file. A storage that
// refuses the write keeps the old behaviour: the fragment stays, because a reload could not
// restore what was stripped. The launcher's printed URL, fragment and all, is unchanged.
const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
// A storage that refuses even the read answers nothing stored: the fragment decides this load,
// and the write below fails into the same catch it always did.
let stored = { token: null, fileId: null };
try {
    stored = {
        token: sessionStorage.getItem('designer-token'),
        fileId: sessionStorage.getItem('designer-file'),
    };
} catch {
    // the storage stays closed; the fragment answers this load
}
const handoff = bootState(hashParams, stored);
if (handoff.store !== null) {
    try {
        sessionStorage.setItem('designer-token', handoff.store.token);
        if (handoff.store.fileId === null) sessionStorage.removeItem('designer-file');
        else sessionStorage.setItem('designer-file', handoff.store.fileId);
        history.replaceState(null, '', location.pathname + location.search);
    } catch {
        // The fragment stays; this load already answered from the decision above.
    }
}
let token = handoff.token;
let fileId = handoff.fileId;

// The page's fetch is read at call time, not kept from the load of the module: 打开's call of
// /api/dialog then goes through whatever window.fetch stands there when the click comes, which
// is how a test answers the seam without ever opening the real dialog (Task 30).
const client = createClient({ token, fetchImpl: (input, init) => fetch(input, init) });
// The measurer goes to the session (Task 34): the grid solver's 'fit' sizes are the faces
// canvas.mjs builds, measured in the browser through measureFace.
const session = createSession({ measure: measureFace });
const bar = createStatusBar(document);
bindPositionFields(document, session);
renderCanvas(document.getElementById('canvas'), session);
bindRulers(document.querySelector('.cvwrap'), session);
renderTree(document.getElementById('tree'), session);
bindInspector(document.getElementById('inspector'), session);
const swSnap = document.getElementById('swSnap');
const swGrid = document.getElementById('swGrid');
const gestures = bindGestures(document.getElementById('canvas'), session, {
    snapOn: () => swSnap === null || swSnap.checked,
    gridOn: () => swGrid !== null && swGrid.checked,
    tool: {
        armedKind: () => palette.armedKind(),
        retire: () => palette.retire(),
    },
});
// The palette arms the place tool (Task 37b): its placeAt is the canvas's own, and the zoom is
// the session's, for the outline's size.
const palette = bindPalette(document.getElementById('palette'), {
    canvas: document.getElementById('canvas'),
    place: (clientX, clientY) => gestures.placeAt(clientX, clientY),
    zoom: () => session.state().zoom,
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
const layerUpButton = document.getElementById('btnLayerUp');
const layerDownButton = document.getElementById('btnLayerDown');
let status = '';
let snapText = '';
let empty = null;               // the empty state's layer (Task 30), or null once a file opened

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
        empty: empty !== null,
        recents: readRecents().map((entry) => entry.name),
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

    // The two layer buttons ride the selection: enabled while the primary is a movable, placed
    // control of the file (design 7.5).
    const layers = layerButtonsEnabled(view);
    setEnabled(layerUpButton, layers);
    setEnabled(layerDownButton, layers);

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
// The two layer buttons' rule (design 7.5): they enable while the primary selection - the last
// name picked - is a movable, placed control of the file. Movable is canMove, the drag's own
// word - the one definition the commands and the gestures share - so a tab, a grid-placed
// child, a control with no Position and the figure keep the buttons down; a draft - a control
// a pending placement holds, which no drag may move either - keeps them down as well, for its
// order in the file is the placement's to settle at the save. Nothing selected keeps them down.
function layerButtonsEnabled(view) {
    if (view.selection.length === 0) return false;
    const name = view.selection[view.selection.length - 1];
    const model = session.current();
    const control = model === null ? undefined : model.controls.find((entry) => entry.name === name);
    if (control === undefined || !canMove(control)) return false;
    for (const op of session.pending.values()) {
        if (op !== null && typeof op === 'object' && op.kind === 'addControl'
                && Array.isArray(op.components)
                && op.components.some((comp) => comp !== null && typeof comp === 'object'
                    && comp.name === name)) {
            return false;
        }
    }
    return true;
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
        if (err.code === 'Exists') return '文件已存在，没有写入';
        if (err.code === 'NoTicket' || err.code === 'BadTicket') return '没有对话框许可，没有写入';
        if (err.code === 'ClassMismatch') return '文件名和模板的类名不一致';
        if (err.code === 'SaveFailed') {
            return typeof err.message === 'string' && err.message !== ''
                ? `保存失败：${err.message}`
                : '保存失败';
        }
        if (err.code === 'ImportFailed') {
            return typeof err.message === 'string' && err.message !== ''
                ? `导入失败：${err.message}`
                : '导入失败';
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
// keeps above the app root and to its left. The margin is the one reading of the sizer's
// style that canvas.mjs answers - the number is the stylesheet's, never this script's.
function viewOf() {
    const canvas = document.getElementById('canvas');
    const margin = marginOf(canvas);
    return {
        viewWidth: canvas.clientWidth - margin.left,
        viewHeight: canvas.clientHeight - margin.top,
    };
}

// ===========================================================================
// The journal of the pending records (Task 29, design 9.10): after every change the records
// stand in the local storage under the key of the open file's absolute path and the fingerprint
// of the file as opened; an empty pending set takes them out again, so the journal mirrors what
// is pending - a save, a 丢弃, a revert and an undo to the opened state all leave nothing
// behind. While a journal offer waits for its answer the sync stands still, so that opening a
// file never clears the very journal it is about to offer. And a journal the owner kept with
// Esc stands until the model changes again: an announce that changes no model - a selection, a
// zoom, a tab pick - leaves it for the next open.
const journalStorage = typeof localStorage !== 'undefined' ? window.localStorage : null;
let journalOfferLive = false;
let journalKept = null;          // { key, version } of a journal kept with Esc, or null
let journalHeld = false;         // the sync stands still across a reload's open (see bindReload)

// The key of the file as it stands opened now, or null when there is no file or the page does
// not know its absolute path.
function journalKeyOfOpened() {
    if (session.opened === null) return null;
    const filePath = session.opened.path;
    if (typeof filePath !== 'string' || filePath === '') return null;
    return journalKey(filePath, session.opened.sha256);
}

function syncJournal() {
    if (journalStorage === null || journalOfferLive || journalHeld) return;
    const key = journalKeyOfOpened();
    if (key === null) return;
    if (session.pending.size > 0) {
        writeJournal(journalStorage, key, session.pendingEdits());
        journalKept = null;      // the kept journal is replaced by the records of real edits
    } else if (journalKept !== null
            && journalKept.key === key && journalKept.version === session.version) {
        // The keep stands: this announce changed no model, so the journal waits for the next
        // open. The first change of the model - an edit, a save, a revert, an undo - ends the
        // keep, and the mirror rule above takes over again.
    } else {
        clearJournal(journalStorage, key);
    }
}

// ===========================================================================
// Reload: stat poll and F5 ask the same question when edits are pending (Task 28). The reload's
// open is wrapped (Task 29): the journal sync stands still across it - the open's own announce
// would clear a keep of the same bytes before it could be re-armed - and after it the keep is
// re-armed when the bytes are the same, and the held announce's mirror rule is applied once.
const reloadCtl = bindReload({
    root: document.body,
    client,
    session,
    viewOf,
    confirmReload,
    openFile(file) {
        journalHeld = true;
        try {
            session.open(file, viewOf());
            const key = journalKeyOfOpened();
            if (journalKept !== null && key !== null && journalKept.key === key) {
                journalKept.version = session.version;     // the same bytes again: the keep stands
            }
        } finally {
            journalHeld = false;
        }
        syncJournal();           // the announce the hold skipped, applied now
    },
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
// The files opened earlier in this session (Task 30, design 9.1). The empty state lists their
// names, and a click on one opens it again by the id the server already registered - the page
// keeps the id and the name of an answer, never a path of its own. The list stands in the
// browser's session storage, which lives as long as the tab does: that is the session the spec
// means, and a page reopened in the same tab reads it. A storage that refuses the write leaves
// the list as it stands, the way the journal's storage does.
const recentsStorage = typeof sessionStorage !== 'undefined' ? window.sessionStorage : null;
const RECENTS_KEY = 'designer.recents';

// The files opened in this session, most recent first: [{ id, name }] of well-formed entries.
function readRecents() {
    if (recentsStorage === null) return [];
    let text = null;
    try {
        text = recentsStorage.getItem(RECENTS_KEY);
    } catch {
        return [];
    }
    if (typeof text !== 'string' || text === '') return [];
    try {
        const list = JSON.parse(text);
        if (!Array.isArray(list)) return [];
        return list.filter((entry) => entry !== null && typeof entry === 'object'
            && typeof entry.id === 'string' && typeof entry.name === 'string');
    } catch {
        return [];
    }
}

// FILE counts as opened in this session from now on: its entry goes to the front, and an entry
// of the same id - the same registration of the server - does not stand twice.
function rememberRecent(file) {
    if (recentsStorage === null || typeof file?.id !== 'string' || typeof file?.name !== 'string') {
        return;
    }
    const rest = readRecents().filter((entry) => entry.id !== file.id);
    try {
        recentsStorage.setItem(RECENTS_KEY, JSON.stringify([{ id: file.id, name: file.name }, ...rest]));
    } catch {
        // a storage that refuses the write leaves the list as it stands
    }
}

// ===========================================================================
// Opening the file the URL names. A journal of the same bytes offered on the way: read before
// the open (the open's own announce would clear it), offered while the page stands open, and
// replayed - or thrown away - through the paths the page itself uses. With no file in the URL
// the page stands empty instead: the empty state of design 9.1, closed by the first file that
// opens - the dialog's or a recent's, through openFileAnswer, the one path an open takes.
async function boot() {
    if (fileId !== null) {
        try {
            await openFileAnswer(await client.file(fileId));
        } catch (err) {
            journalOfferLive = false;      // a failed open offers nothing; the sync works on
            fileDiagnostics = [describe(err)];
        }
    } else {
        empty = showEmptyState(document.body, {
            recents: readRecents(),
            onOpen: () => {
                void openFromDialog();
            },
            onNew: () => {
                void newFromDialog();
            },
            onRecent: (id) => {
                void openRecent(id);
            },
        });
    }
    render();
    return state();
}

// The one path a file answer takes once the page has it, whichever way it came - the URL's id at
// boot, the dialog's answer, a recent's id read again: the journal of the same bytes read before
// the open, the open itself, the message for a file without a uifigure, the file counted as
// opened in this session, and the journal offered while the page stands open. The caller closes
// the empty state BEFORE this runs, so a journal offer is never turned away by the guard.
async function openFileAnswer(file) {
    const records = journalOfOpen(file);
    if (records !== null) journalOfferLive = true;
    // The new file's open starts with no diagnostics (G17b): the previous file's load, save and
    // reload notes must not sit over it.
    fileDiagnostics = [];
    saveDiagnostics = [];
    reloadDiagnostics = [];
    try {
        session.open(file, viewOf());
    } catch (err) {
        journalOfferLive = false;
        throw err;
    }
    const controls = session.opened.model.controls;
    if (!controls.some((control) => control.type === 'uifigure')) {
        fileDiagnostics = [NO_APP];
    }
    rememberRecent(file);
    if (records !== null) await offerJournal(file, records);
}

// ===========================================================================
// 打开 (Task 30, design 9.1): the native dialog through the server. The answer is
// { path: null } when the owner cancelled, { path, error } when the chosen file failed the
// server's gate, or { path, file } - and the file goes through openFileAnswer like a boot open.
// While one ask is live a further ask is turned away: the native dialog is asked for once, not
// once per click. An ask that fails leaves the page as it stands and says why on the diagnostics
// line and, while the empty state stands, in its box (failOpen), describe's way.
let opening = false;

async function openFromDialog() {
    if (opening) return;
    opening = true;
    try {
        const answer = await client.dialog();
        if (answer === null || typeof answer !== 'object' || typeof answer.path !== 'string') {
            clearOpenError();      // { path: null } - the owner cancelled the dialog
            return;
        }
        if (answer.error !== null && typeof answer.error === 'object') {
            failOpen(describe(errorOfBody(answer.error)));
            return;
        }
        if (answer.file === null || typeof answer.file !== 'object') {
            clearOpenError();      // the dialog answered no file: a cancelled open too
            return;
        }
        closeEmpty();
        await openFileAnswer(answer.file);
        render();
    } catch (err) {
        failOpen(describe(err));
    } finally {
        opening = false;
    }
}

// 新建空白应用 (Task 38, design 7.7), and, since the amendment of 2026-11-29 (Task 43), the
// toolbar's 新建 too: both entries run this one flow. The server's dialog in the save mode asks
// for the path - the native SaveFileDialog with its overwrite prompt stays, and the tool refuses
// an existing answer at the writer. The page takes the base name, refuses a name that is not a
// legal MATLAB class name before any bytes are built, writes the skeleton template through
// POST /api/new, and opens the window on the answer exactly the way 打开 opens its answer. A
// refusal's message reaches the diagnostics and, while the empty state stands, its box,
// failOpen's way. A file open with edits pending asks first (the guard below).
async function newFromDialog() {
    if (opening) return;
    opening = true;
    try {
        // The dirty guard (Task 43, ruling C2 of the G2C2 slice): the New flow's own
        // 重新应用/放弃 ask - the reload wording names the wrong cause, so the guard wears
        // its own copy (confirmNew). Pending records and an unsaved draft alike sit in
        // session.pending, so one check covers both. 放弃 lets the flow run on WITHOUT
        // reverting: the new file's open replaces the session, and a cancel or a refusal
        // from the save dialog below leaves every pending edit and the undo history
        // intact. 重新应用 keeps the records and cancels the flow; 取消 (Esc) cancels. The
        // empty state arrives here with nothing pending, so its New never asks.
        if (session.pending.size > 0) {
            const choice = await confirmNew(document.body);
            if (choice !== 'discard') return;
        }
        const answer = await client.dialog({ mode: 'save' });
        if (answer === null || typeof answer !== 'object' || typeof answer.path !== 'string') {
            clearOpenError();      // { path: null } - the owner cancelled the dialog
            return;
        }
        if (answer.error !== null && typeof answer.error === 'object') {
            failOpen(describe(errorOfBody(answer.error)));
            return;
        }
        const base = baseNameOf(answer.path);
        if (!classNameIsLegal(base)) {
            failOpen('文件名须是合法的 MATLAB 类名');
            return;
        }
        const file = await client.newFile(answer.ticket, blankAppBytes(base));
        closeEmpty();
        await openFileAnswer(file);
        render();
    } catch (err) {
        failOpen(describe(err));
    } finally {
        opening = false;
    }
}

// The name a path carries without its folder and without its .m extension, as a Windows or a
// POSIX path spells them. The page names no path of its own - this only reads the answer's.
function baseNameOf(value) {
    const name = value.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
    return name.replace(/\.m$/i, '');
}

// 导入 mock (Task 10, spec 9.13's second amendment): the native dialog in its import mode asks
// for the annotated mock, the server measures it and writes the generated app beside it - never
// over an existing name - and the page opens the answer exactly the way 打开 opens its own,
// then shows the generation report once, transiently (D8). The answer's { path: null } is the
// cancelled dialog; a refusal's message reaches the diagnostics and, while the empty state
// stands, its box, failOpen's way. The one-ask-at-a-time guard of 打开 applies; no dirty guard,
// the way an open has none: the import never touches the file that stands open.
async function importFromDialog() {
    if (opening) return;
    opening = true;
    try {
        const answer = await client.dialog({ mode: 'import' });
        if (answer === null || typeof answer !== 'object' || typeof answer.path !== 'string') {
            clearOpenError();      // { path: null } - the owner cancelled the dialog
            return;
        }
        const done = await client.importMock(answer.ticket);
        if (done === null || typeof done !== 'object' || typeof done.path !== 'string') {
            failOpen(describe(errorOfBody(done !== null && typeof done === 'object'
                && done.error !== null && typeof done.error === 'object'
                ? done.error : {})));
            return;
        }
        closeEmpty();
        await openFileAnswer(done.file);
        render();
        showImportReport(done.report);
    } catch (err) {
        failOpen(describe(err));
    } finally {
        opening = false;
    }
}

// A click on a file of the empty state's list: the server reads it again, by the id it already
// registered, and the answer goes through openFileAnswer. The guard of openFromDialog applies
// here too, so that a second open cannot start while one is on its way.
async function openRecent(id) {
    if (opening) return;
    opening = true;
    try {
        const file = await client.file(id);
        closeEmpty();
        await openFileAnswer(file);
        render();
    } catch (err) {
        failOpen(describe(err));
    } finally {
        opening = false;
    }
}

// What an open failure shows (Task 31, folding Task 30's deferred minor): the message lands on
// the diagnostics line as before - and, while the empty state stands, in the centred box too,
// for the line sits behind the empty state's backdrop, so the box is where the owner reads it.
// The message stays until the next open or the state goes away with the file that opens.
function failOpen(message) {
    fileDiagnostics = [message];
    if (empty !== null) {
        const box = document.querySelector('#emptyState .dlg-box');
        if (box !== null) {
            let note = document.querySelector('#emptyError');
            if (note === null) {
                note = document.createElement('div');
                note.id = 'emptyError';
                note.className = 'dlg-empty-error';
                const actions = box.querySelector('.dlg-actions');
                box.insertBefore(note, actions);
            }
            note.textContent = message;
        }
    }
    render();
}

// The empty state's layer, when it stands. Taken down before a file opens, never after: while
// the layer holds the one dialog of dialogs.mjs, a journal offer on the way would be refused.
function closeEmpty() {
    if (empty === null) return;
    empty.close();
    empty = null;
}

// The empty state's error box, taken down when an open is cancelled: a message about a file
// the owner has walked away from must not stand under the box the next dialog leaves.
function clearOpenError() {
    const note = document.querySelector('#emptyError');
    if (note !== null) note.remove();
}

// The error describe() reads out of a /api/dialog error body - the server's
// { code, message?, line? } as a thrown error would carry it.
function errorOfBody(body) {
    return Object.assign(new Error(typeof body.message === 'string' ? body.message : ''), body);
}

// ===========================================================================
// The generation report (Task 10, D8): the import's mapped and skipped counts, every skipped or
// unmapped element named with its reason, shown once over the opened app, taken down by 确定 or
// Esc - and kept nowhere: no file beside the mock or the app ever holds it. Its styles are the
// page's own, added once under #dlgImportStyle, for dialogs.mjs's installStyles is private to
// that module and this may be the first dialog the page ever shows.
const IMPORT_REASONS_ZH = new Map([
    ['hidden in every declared state', '在每个状态中都未显示'],
    ['data-m-type is not in the contract\'s mapped vocabulary', 'data-m-type 不在映射词表内'],
]);

// The report's release: the layer claims the one-dialog guard while it stands, so the page's
// keyboard guards read the import dialog like any other.
let releaseImportDialog = null;

function showImportReport(report) {
    if (document.getElementById('dlgImport') !== null) return;
    // The one-dialog rule (ruling C2): while a dialog of the page stands, no report is drawn
    // beside it - the ask on top answers first.
    if (isDialogLive()) return;
    if (document.getElementById('dlgImportStyle') === null) {
        const style = document.createElement('style');
        style.id = 'dlgImportStyle';
        style.textContent = `
.imp-layer{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.28)}
.imp-box{width:420px;max-width:calc(100vw - 80px);max-height:calc(100vh - 120px);display:flex;flex-direction:column;
  background:#fff;border:1px solid #999;color:#262626;font-family:"Segoe UI","Microsoft YaHei",sans-serif;font-size:13.333px}
.imp-head{height:32px;flex:none;display:flex;align-items:center;padding:0 12px;background:#f0f0f0;border-bottom:1px solid #d9d9d9;font-weight:700}
.imp-list{flex:1;min-height:0;overflow:auto;padding:8px 12px;line-height:20px}
.imp-sub{color:#666}
.imp-actions{flex:none;display:flex;justify-content:flex-end;padding:10px 12px;border-top:1px solid #d9d9d9}
.imp-btn{min-width:72px;height:26px;border:1px solid #999;background:#f5f5f5;font:inherit;cursor:pointer}
`;
        document.head.appendChild(style);
    }
    const safe = report !== null && typeof report === 'object' ? report : {};
    const named = Array.isArray(safe.states) ? safe.states.filter((name) => name !== '') : [];
    const mapped = safe.mapped !== null && typeof safe.mapped === 'object' ? safe.mapped : {};
    const mappedTotal = Object.values(mapped).reduce((sum, count) => sum + count, 0);
    const skipped = Array.isArray(safe.skipped) ? safe.skipped : [];
    const unmapped = Array.isArray(safe.unmapped) ? safe.unmapped : [];

    const layer = document.createElement('div');
    layer.id = 'dlgImport';
    layer.className = 'imp-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '导入 mock');
    const head = document.createElement('div');
    head.className = 'imp-head';
    head.textContent = '导入 mock';
    const list = document.createElement('div');
    list.className = 'imp-list';
    const line = (text, sub = false) => {
        const row = document.createElement('div');
        if (sub) row.className = 'imp-sub';
        row.textContent = text;
        list.appendChild(row);
    };
    if (named.length > 0) line(`状态：${named.join('、')}`);
    line(`已映射 ${mappedTotal} 个控件`);
    line(`已跳过 ${skipped.length} 个元素`);
    for (const entry of skipped) {
        line(`${entry?.name ?? ''}：${IMPORT_REASONS_ZH.get(entry?.reason) ?? entry?.reason}`, true);
    }
    line(`未映射 ${unmapped.length} 个元素`);
    for (const entry of unmapped) {
        line(`${entry?.name ?? ''}：${IMPORT_REASONS_ZH.get(entry?.reason) ?? entry?.reason}`, true);
    }
    const actions = document.createElement('div');
    actions.className = 'imp-actions';
    const ok = document.createElement('button');
    ok.id = 'dlgImportOk';
    ok.className = 'imp-btn';
    ok.textContent = '确定';
    ok.addEventListener('click', closeImportReport);
    actions.appendChild(ok);
    const box = document.createElement('div');
    box.className = 'imp-box';
    box.append(head, list, actions);
    layer.appendChild(box);
    document.body.appendChild(layer);
    releaseImportDialog = claimDialog(layer);
    importFocusable = [ok];
    ok.focus();
    document.addEventListener('keydown', importReportKeys, true);
}

// The report's focusables for the shared Tab trap, set while the report stands.
let importFocusable = [];

// The report's keys: Esc takes it down - stopped, so no handler of the page behind sees it -
// and a Tab moves inside the report, the shared trap's way.
function importReportKeys(event) {
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeImportReport();
        return;
    }
    trapTab(event, document, importFocusable);
}

function closeImportReport() {
    document.removeEventListener('keydown', importReportKeys, true);
    importFocusable = [];
    if (releaseImportDialog !== null) releaseImportDialog();
    releaseImportDialog = null;
    const layer = document.getElementById('dlgImport');
    if (layer !== null) layer.remove();
}

// The journal of the file an open answer names, when there is one: the records read under the
// key of the absolute path and the fingerprint of the answer's bytes, or null. A file the page
// has no absolute path of keeps no journal at all.
function journalOfOpen(file) {
    if (journalStorage === null) return null;
    if (typeof file.path !== 'string' || file.path === '') return null;
    const records = readJournal(journalStorage, journalKey(file.path, file.sha256));
    return records !== null && records.length > 0 ? records : null;
}

// The offer itself: 恢复未保存的修改 replays the records through applyEdits - the same path an
// edit of the page takes, one step of the history - and the announce writes them back as the
// pending records they now are; 丢弃 throws the journal away; Esc keeps it standing for the
// next open of the same bytes - until the model changes again, when the mirror rule of the
// sync takes over.
async function offerJournal(file, records) {
    const openedId = file.id;
    const openedSha = file.sha256;
    const key = journalKey(file.path, file.sha256);
    let choice = 'keep';
    try {
        choice = await confirmJournal(document.body);
    } finally {
        journalOfferLive = false;
    }
    if (session.opened === null || session.opened.id !== openedId || session.opened.sha256 !== openedSha) {
        return;
    }
    if (choice === 'replay') session.applyEdits(records);
    else if (choice === 'discard') clearJournal(journalStorage, key);
    else journalKept = { key, version: session.version };      // Esc: the keep stands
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

        const openedId = session.opened.id;
        const openedSha = session.opened.sha256;
        const savedJournalKey = journalStorage !== null ? journalKeyOfOpened() : null;
        const stillSameOpen = () => session.opened !== null
            && session.opened.id === openedId
            && session.opened.sha256 === openedSha;

        let stat;
        try {
            stat = await client.stat(openedId);
        } catch (err) {
            if (!stillSameOpen()) return;
            saveDiagnostics = [describe(err, true)];
            status = saveDiagnostics[0];
            render();
            return;
        }
        if (!stillSameOpen()) return;

        const plan = await session.planSave(stat.sha256);
        if (!stillSameOpen()) return;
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
            if (!stillSameOpen()) return;
            status = '已取消保存';
            render();
            return;
        }
        if (!stillSameOpen()) return;

        let answer;
        try {
            answer = await client.save(openedId, plan.bytes, openedSha);
        } catch (err) {
            if (!stillSameOpen()) return;
            saveDiagnostics = [describe(err, true)];
            status = saveDiagnostics[0];
            render();
            return;
        }

        // The file is written; the journal of the bytes as they were opened goes with it
        // (design 9.10) - before markSaved, whose opened names the new bytes from then on.
        if (journalStorage !== null && savedJournalKey !== null) {
            clearJournal(journalStorage, savedJournalKey);
        }
        if (!stillSameOpen()) return;

        // The page re-reads it. A re-read that fails is said, not thrown:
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
// The palette of this version arms the place tool (Task 37b): the leaves' kinds, the mark, the
// words and the gesture live in palette.mjs, wired above. What stays here is the canvas's own
// press rule: a press on the canvas takes the palette's mark off, as it has since the review of
// slice 1 - unless the tool is armed, for then the press places, and the placement itself
// retires the mark and the kind.
document.getElementById('canvas').addEventListener('pointerdown', () => {
    if (palette.armedKind() === null) palette.clearMark();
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

// 打开 (#btnOpen): the native dialog through the server - the same ask the empty state's own
// 打开 button makes, with its one-ask-at-a-time guard. openRecent guards the same way.
document.getElementById('btnOpen').addEventListener('click', () => {
    void openFromDialog();
});

// 新建 (#btnNew, the amendment of 2026-11-29, Task 43): the same New flow the empty state's own
// 新建空白应用 button runs, dirty guard included. Always enabled - a new app is valid with no
// file and with one open - and no shortcut key: the spec names none.
document.getElementById('btnNew').addEventListener('click', () => {
    void newFromDialog();
});

// 导入 mock (#btnImport, the second amendment of 2026-11-29, Task 10): the mock the dialog's
// import mode answers goes through POST /api/import and the page opens the generated app, then
// shows the transient report. Always enabled - an import needs no open file - and no shortcut
// key: the spec names none.
document.getElementById('btnImport').addEventListener('click', () => {
    void importFromDialog();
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
        event.preventDefault();      // the page keeps its save key, dialog or not
        if (dialogLive(document) !== null) return;
        void saveFile();
        return;
    }
    // Behind an open dialog the rest of the shortcuts are the dialog's: no step of the page's
    // history runs there.
    if (dialogLive(document) !== null) return;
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
        event.preventDefault();      // the page keeps its reload key, dialog or not
        if (dialogLive(document) !== null) return;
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
// selection takes the palette's mark off - unless the place tool is armed, whose mark the
// announce leaves standing (the disarm and the placement retire it their own way). The journal
// follows the same announce.
session.subscribe(() => {
    if (session.selection.length > 0 && palette.armedKind() === null) palette.clearMark();
    syncJournal();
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

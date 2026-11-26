/**
 * The page (Task 12): the shell of the approved mock, opened on the file the URL names. It reads
 * the token from location.search and the file id from location.hash, asks /api/file/<id>, hands
 * the answer to the session, and installs the page's one global:
 *
 *   window.designer = { ready: Promise, state(): object }
 *
 * ready resolves once the file is opened or its message is shown, with state(); state answers
 * { name, dirty, selection, zoom, saveTime, status, diagnostics, root, controls } - the root
 * and the controls are the session's placement of the file (Task 13), and diagnostics holds
 * the layout's messages first and the file's own after them. A file that is not 2xx, and an
 * app with no uifigure in createComponents, puts a message on the diagnostics line and draws
 * nothing; the palette only says that this version cannot place a control. The canvas of
 * renderCanvas draws the controls, and it redraws whenever the session changes.
 *
 * Nothing is written anywhere; the file is only read.
 */
import { createClient } from './client.mjs';
import { createSession } from './session.mjs';
import { createStatusBar } from './statusbar.mjs';
import { renderCanvas } from './canvas.mjs';

const NO_APP = '没有找到 createComponents 里的 uifigure：这不是 App Designer 导出风格的 app';
const PALETTE_ONLY = '此版本还不能放置控件';

const token = new URLSearchParams(location.search).get('token') ?? '';
const fileId = new URLSearchParams(location.hash.replace(/^#/, '')).get('file');

const client = createClient({ token });
const session = createSession();
const bar = createStatusBar(document);
renderCanvas(document.getElementById('canvas'), session);

const diagnosticsElement = document.getElementById('diag');
const docName = document.getElementById('docName');
const docDot = document.querySelector('.doctab .dot');
const paletteCount = document.getElementById('palCount');

let fileDiagnostics = [];
let status = '';
const zoom = 1;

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
// The page's picture of the session, written into the shell.
function render() {
    const opened = session.opened;
    const name = opened === null ? null : opened.name;
    docName.textContent = name ?? '';
    if (docDot !== null) docDot.hidden = true;
    bar.update({ name, dirty: false, selection: [], zoom, status });
    renderDiagnostics(session.state().diagnostics.concat(fileDiagnostics));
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

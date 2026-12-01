// The diagnostics line and list (Task 27): the count and the first messages on the bar; a click
// opens every note with its line number. The file's own notes are merged in app.mjs with the
// layout messages of the session.

const UNOWNED_REASON_ZH = new Map([
    ['the value is a variable', '值是变量'],
    ['the value is not a literal', '值不是字面量'],
    ['the statement is not a control, a property or a callback', '不是控件、属性或回调'],
    ['the statement is inside a block of createComponents', '在代码块内'],
]);

/**
 * NOTES = fileNotesOf(MODEL) is every note that comes from the file itself - unowned statements
 * and the reader's problems - each as { line, text } with Chinese text and a 1-based line.
 */
export function fileNotesOf(model) {
    if (model === null || typeof model !== 'object') return [];
    const notes = [];
    if (Array.isArray(model.unowned)) {
        for (const entry of model.unowned) {
            if (!Number.isInteger(entry.line)) continue;
            notes.push({ line: entry.line, text: unownedText(entry) });
        }
    }
    if (Array.isArray(model.problems)) {
        for (const problem of model.problems) {
            if (!Number.isInteger(problem.line)) continue;
            notes.push({ line: problem.line, text: problemText(problem) });
        }
    }
    notes.sort((a, b) => a.line - b.line || a.text.localeCompare(b.text, 'zh-CN'));
    return notes;
}

/**
 * MESSAGES = diagnosticsOf(SESSION, EXTRA) is the full list state() exposes: layout messages
 * first, then the file's notes, then load-time and save-time messages.
 */
export function diagnosticsOf(session, extra = {}) {
    const view = session.state();
    const load = Array.isArray(extra.load) ? extra.load : [];
    const save = Array.isArray(extra.save) ? extra.save : [];
    const reload = Array.isArray(extra.reload) ? extra.reload : [];
    const model = session.current();
    const notes = model === null ? [] : fileNotesOf(model);
    return view.diagnostics.concat(notes.map((note) => note.text), load, save, reload);
}

/**
 * BIND = bindDiagnostics(ROOT, SESSION, EXTRA) draws ROOT (#diag) and #diagList. EXTRA carries
 * load and save string arrays, the same ones diagnosticsOf uses. A click on the caption toggles
 * the list; Esc or a second click closes it.
 */
export function bindDiagnostics(root, session, extra = {}) {
    const list = document.getElementById('diagList');
    let open = false;
    let stopped = false;

    function messages() {
        return diagnosticsOf(session, extra);
    }

    function draw() {
        if (stopped) return;
        const msgs = messages();
        root.replaceChildren();
        if (msgs.length === 0) {
            if (list !== null) {
                list.hidden = true;
                list.replaceChildren();
            }
            open = false;
            return;
        }
        const caption = document.createElement('b');
        caption.textContent = `▸ 诊断 (${msgs.length})`;
        root.append(caption);
        for (const message of msgs) {
            const line = document.createElement('span');
            line.textContent = message;
            root.append(line);
        }
        drawList(msgs);
    }

    function drawList(msgs) {
        if (list === null) return;
        list.replaceChildren();
        if (!open || msgs.length === 0) {
            list.hidden = true;
            return;
        }
        list.hidden = false;
        const model = session.current();
        for (const message of msgs) {
            const row = document.createElement('div');
            row.className = 'diag-row';
            const lm = document.createElement('span');
            lm.className = 'lm';
            lm.textContent = String(lineOfMessage(message, model));
            const dm = document.createElement('span');
            dm.className = 'dm';
            dm.textContent = message;
            row.append(lm, dm);
            list.append(row);
        }
    }

    function toggle() {
        if (stopped || messages().length === 0) return;
        open = !open;
        drawList(messages());
    }

    function onClick(event) {
        if (stopped) return;
        if (event.target.closest('b') !== null) {
            event.preventDefault();
            toggle();
        }
    }

    function onKey(event) {
        if (stopped || !open) return;
        const key = typeof event.key === 'string' ? event.key : '';
        if (key === 'Escape') {
            open = false;
            drawList(messages());
        }
    }

    const unsubscribe = session.subscribe(draw);
    root.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    draw();

    return {
        refresh: draw,
        destroy() {
            if (stopped) return;
            stopped = true;
            open = false;
            root.removeEventListener('click', onClick);
            document.removeEventListener('keydown', onKey);
            unsubscribe();
            root.replaceChildren();
            if (list !== null) {
                list.hidden = true;
                list.replaceChildren();
            }
        },
    };
}

// ===========================================================================
// The sentence of one unowned statement. The two kinds the local containers brought say their
// own sentences; everything else falls through the kinds it had before.
function unownedText(entry) {
    const reason = typeof entry.reason === 'string' ? entry.reason : '';
    const tail = UNOWNED_REASON_ZH.get(reason) ?? reason;
    if (entry.kind === 'unassignedCreation') {
        return '这条语句创建了控件但没有赋值，保存时原样保留';
    }
    if (entry.kind === 'unresolvedParent') {
        return '这条语句的父容器不是已跟踪的变量或 app 属性，保存时原样保留';
    }
    if (entry.kind === 'notLiteral') {
        return `这条语句的值不是字面量（${tail}），保存时原样保留`;
    }
    if (reason.includes('block')) {
        return '这条语句在 createComponents 的代码块内，保存时原样保留';
    }
    return '这条语句不受设计器管理，保存时原样保留';
}

function problemText(problem) {
    if (problem.kind === 'repeatedAssignment') {
        const message = typeof problem.message === 'string' ? problem.message : '';
        const last = message.match(/line (\d+)/);
        const lastLine = last === null ? '?' : last[1];
        return `属性被重复赋值，第 ${lastLine} 行为有效值，设计器只改最后一次`;
    }
    if (problem.kind === 'structure') {
        return typeof problem.message === 'string' ? problem.message : '文件结构有问题';
    }
    return typeof problem.message === 'string' ? problem.message : '文件有问题';
}

function lineOfMessage(message, model) {
    if (model !== null && typeof model === 'object') {
        const hit = fileNotesOf(model).find((note) => note.text === message);
        if (hit !== undefined) return hit.line;
    }
    const fromText = message.match(/^第 (\d+) 行/);
    if (fromText !== null) return fromText[1];
    if (message.startsWith('此版本不绘制由网格布局放置的控件')) {
        const grid = model === null ? undefined
            : model.controls.find((control) => control.type === 'uigridlayout');
        return grid === undefined ? 1 : grid.createLine;
    }
    if (model === null) return 1;
    const head = message.match(/^([^：]+)：/);
    if (head !== null) {
        const control = model.controls.find((entry) => entry.name === head[1]);
        if (control !== undefined) return control.createLine;
    }
    const inlineLine = message.match(/第 (\d+) 行/);
    if (inlineLine !== null) return inlineLine[1];
    return 1;
}
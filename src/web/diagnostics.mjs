// The diagnostics line and list (Task 27): the count and the first messages on the bar; a click
// opens every note with its line number. The file's own notes are merged in app.mjs with the
// layout messages of the session. Task 7 groups identical texts, caps the page at the first
// SHOWN_CAP groups and counts the rest in a 还有 N 条 row; the caption keeps the raw count, and
// presentDiagnostics is the one place that shapes the raw list for the page.

import { dialogLive } from './dialogs.mjs';

const UNOWNED_REASON_ZH = new Map([
    ['the value is not a literal', '值不是字面量'],
    ['the statement is not a control, a property or a callback', '不是控件、属性或回调'],
    ['the statement is inside a block of createComponents', '在代码块内'],
]);

// The tails of the notLiteral unowned entries - literalInfo's own words (parseComponents keeps
// info.reason as the entry's reason), mapped with the same words the inspector's editors use.
// A tail that is not in this list passes through after the colon, as the inspector's does.
const NOT_LITERAL_TAILS_ZH = new Map([
    ['the value is a variable', '它是一个变量'],
    ['the value is a function call', '它是一个函数调用'],
    ['the value is a field of something', '它是某个值的字段'],
    ['the value is an expression', '它是一个表达式'],
    ['the value is empty', '值为空'],
    ['the value is not text', '值不是文本'],
    ['the string is not closed', '字符串没有闭合'],
    ['there is text after the string', '字符串后面还有内容'],
    ['the cell is not closed', '单元数组没有闭合'],
    ['the cell holds something that is not a string', '单元数组里有不是字符串的内容'],
    ['a string in the cell is not closed', '单元数组里的字符串没有闭合'],
    ['there is text after the cell', '单元数组后面还有内容'],
    ['the matrix is not closed', '矩阵没有闭合'],
    ['there is text after the matrix', '矩阵后面还有内容'],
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

// How many groups the page shows before the rest are counted in one row (Task 7).
const SHOWN_CAP = 5;

/**
 * PRESENT = presentDiagnostics(MESSAGES, LINEOF) shapes the raw list for the page: identical
 * texts group globally in the order they first occur, a group counted more than once displays
 * `text ×count`, and at most SHOWN_CAP groups are shown, each as { text, line } with the line
 * LINEOF answers for the group's first message. The answer is { rawCount, shown, rest }, with
 * rest the number of raw messages the shown groups leave out. MESSAGES is the raw list
 * diagnosticsOf returns; the page draws the caption from rawCount, the bar and the open list
 * from shown, and the 还有 N 条 row from rest.
 */
export function presentDiagnostics(messages, lineOf) {
    const raw = Array.isArray(messages) ? messages : [];
    const counts = new Map();
    const firstOf = new Map();
    const order = [];
    for (const message of raw) {
        const text = typeof message === 'string' ? message : String(message);
        if (!counts.has(text)) {
            counts.set(text, 0);
            firstOf.set(text, message);
            order.push(text);
        }
        counts.set(text, counts.get(text) + 1);
    }
    const shown = [];
    let shownRaw = 0;
    for (const text of order.slice(0, SHOWN_CAP)) {
        const count = counts.get(text);
        shown.push({
            text: count > 1 ? `${text} ×${count}` : text,
            line: typeof lineOf === 'function' ? lineOf(firstOf.get(text)) : 1,
        });
        shownRaw += count;
    }
    return { rawCount: raw.length, shown, rest: raw.length - shownRaw };
}

/**
 * BIND = bindDiagnostics(ROOT, SESSION, EXTRA) draws ROOT (#diag) and #diagList. EXTRA carries
 * load and save string arrays, the same ones diagnosticsOf uses. A click on the caption toggles
 * the list; Esc or a second click closes it. The bar lists the shown texts, the open list the
 * shown rows with their line numbers and, when rest > 0, a last row 还有 N 条 with an empty
 * line cell.
 */
export function bindDiagnostics(root, session, extra = {}) {
    const list = document.getElementById('diagList');
    let open = false;
    let stopped = false;

    function messages() {
        return diagnosticsOf(session, extra);
    }

    function lineOf(message) {
        return lineOfMessage(message, session.current());
    }

    function present() {
        return presentDiagnostics(messages(), lineOf);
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
        const pres = present();
        const caption = document.createElement('b');
        caption.textContent = `▸ 诊断 (${pres.rawCount})`;
        root.append(caption);
        for (const entry of pres.shown) {
            const line = document.createElement('span');
            line.textContent = entry.text;
            root.append(line);
        }
        drawList(pres);
    }

    function drawList(pres) {
        if (list === null) return;
        list.replaceChildren();
        if (!open || pres.rawCount === 0) {
            list.hidden = true;
            return;
        }
        list.hidden = false;
        for (const entry of pres.shown) {
            list.append(diagRow(String(entry.line), entry.text));
        }
        if (pres.rest > 0) {
            list.append(diagRow('', `还有 ${pres.rest} 条`));
        }
    }

    function diagRow(line, text) {
        const row = document.createElement('div');
        row.className = 'diag-row';
        const lm = document.createElement('span');
        lm.className = 'lm';
        lm.textContent = line;
        const dm = document.createElement('span');
        dm.className = 'dm';
        dm.textContent = text;
        row.append(lm, dm);
        return row;
    }

    function toggle() {
        if (stopped || messages().length === 0) return;
        open = !open;
        drawList(present());
    }

    function onClick(event) {
        if (stopped) return;
        if (event.target.closest('b') !== null) {
            event.preventDefault();
            toggle();
        }
    }

    function onKey(event) {
        if (stopped || !open || dialogLive(document)) return;
        const key = typeof event.key === 'string' ? event.key : '';
        if (key === 'Escape') {
            open = false;
            drawList(present());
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
    const tail = NOT_LITERAL_TAILS_ZH.get(reason) ?? UNOWNED_REASON_ZH.get(reason) ?? reason;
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
        const message = typeof problem.message === 'string' ? problem.message : '';
        if (message === 'the file has no createComponents method, so it has no controls') {
            return '文件没有 createComponents 方法，因此没有控件';
        }
        return message === '' ? '文件结构有问题' : message;
    }
    if (problem.kind === 'unknownControl') {
        const message = typeof problem.message === 'string' ? problem.message : '';
        let hit = message.match(/^the line assigns the property (\S+), but the file does not create the control (\S+)$/);
        if (hit !== null) {
            return `文件没有控件 ${hit[2]}，属性 ${hit[1]} 的赋值在保存时原样保留`;
        }
        hit = message.match(/^the line binds the callback (\S+), but the file does not create the control (\S+)$/);
        if (hit !== null) {
            return `文件没有控件 ${hit[2]}，回调 ${hit[1]} 的绑定在保存时原样保留`;
        }
        return message === '' ? '文件有问题' : message;
    }
    return typeof problem.message === 'string' ? problem.message : '文件有问题';
}

/**
 * LINE = lineOfMessage(MESSAGE, MODEL) is the 1-based line a diagnostics row shows: the file
 * note of the same text, a leading 第 N 行, the control the head 前缀 names, a line number
 * anywhere in the text, else 1. A multiplied row's text carries a trailing ` ×count`, which
 * the lookup strips first, so an aggregated row still finds its note's line. Exported for the
 * tests that build the page's own lineOf (tests/e2e/diagnostics.test.mjs).
 */
export function lineOfMessage(message, model) {
    const text = typeof message === 'string' ? message.replace(/ ×\d+$/, '') : '';
    if (model !== null && typeof model === 'object') {
        const hit = fileNotesOf(model).find((note) => note.text === text);
        if (hit !== undefined) return hit.line;
    }
    const fromText = text.match(/^第 (\d+) 行/);
    if (fromText !== null) return fromText[1];
    if (text.startsWith('此版本不绘制由网格布局放置的控件')) {
        const grid = model === null ? undefined
            : model.controls.find((control) => control.type === 'uigridlayout');
        return grid === undefined ? 1 : grid.createLine;
    }
    if (model === null) return 1;
    const head = text.match(/^([^：]+)：/);
    if (head !== null) {
        const control = model.controls.find((entry) => entry.name === head[1]);
        if (control !== undefined) return control.createLine;
    }
    const inlineLine = text.match(/第 (\d+) 行/);
    if (inlineLine !== null) return inlineLine[1];
    return 1;
}
// The session's pure value and text helpers: reading a property's value out of a model,
// writing an edit's value, comparing two values, the rename's whole-word token rewrite, the
// save clock, and the reload-skip sentences. Every function here takes what it reads as a
// parameter - no session state, no DOM - so session.mjs and sessionOps.mjs import them as
// they are.
import { positionOf } from '../core/rectsOf.mjs';
import { replaceInCode } from '../core/matlabLex.mjs';
import { isSizeListProp } from '../core/makeOp.mjs';

// ===========================================================================
// Whether an edit leaves the property as the opened model has it. The values are compared, never
// the text of the line: a Position the file wrote with two spaces between its numbers and a drag
// back over it hold the same four numbers, so the record goes and the file stays as it is. The
// opened value is the model's own - the four numbers positionOf reads, the value text of the last
// assignment - and the edit's is the value it names: [x y w h] for a Position, the text otherwise.
export function leavesPropertyAsOpened(model, edit, prop) {
    const control = model.controls.find((entry) => entry.name === edit.control);
    if (control === undefined) return false;
    if (prop === 'Position') {
        const opened = positionOf(control);
        const value = edit.value;
        return opened !== null && Array.isArray(value) && value.length === opened.length
            && opened.every((number, index) => number === value[index]);
    }
    const opened = valueTextOf(control, prop);
    return opened !== null && typeof edit.value === 'string'
        && opened.trim() === edit.value.trim();
}

// ===========================================================================
// The value the opened model holds for the property an edit names: the four numbers of a
// Position, the value text of a property. null when the model holds none - a control the file
// does not create, a Position that is not four numbers, a property the file never assigns.
export function openedValue(model, edit, prop) {
    const control = model.controls.find((entry) => entry.name === edit.control);
    if (control === undefined) return null;
    if (prop === 'Position') {
        const position = positionOf(control);
        return position === null ? null : position.slice();
    }
    const text = valueTextOf(control, prop);
    return text === null ? null : text.trim();
}

// ===========================================================================
// The value an edit writes: the four numbers of a Position, the text of a property. A copy of
// the array, so that the history holds its own value.
export function valueWritten(edit, prop) {
    if (prop === 'Position') {
        return Array.isArray(edit.value) ? edit.value.slice() : null;
    }
    return typeof edit.value === 'string' ? edit.value.trim() : null;
}

// ===========================================================================
// Whether two values are the same: the four numbers of a position, one by one, and the text of
// a property.
export function sameValue(a, b) {
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b)) return false;
        return a.length === b.length && a.every((value, index) => value === b[index]);
    }
    return a === b;
}

// ===========================================================================
// TEXT with every whole-word app.<from> token replaced by app.<to> - the same rule the
// renameControl op applies to the lines it owns, so a migrated record's anchored expect and
// text match the lines the rename writes. The scope is the rename's own (INVARIANTS 6): the
// code head only, outside quoted strings - a string literal and a trailing comment keep
// app.<from> as the data they carry.
export function renameAppTokens(text, from, to) {
    if (typeof text !== 'string') return text;
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // the look-around shape the noTrace guard's own rules use: the backslash-b word-boundary
    // spelling of the token would read as a UNC path to the guard's scanner
    return replaceInCode(text,
        new RegExp(`(?<![A-Za-z0-9_])app\\.${escaped}(?![A-Za-z0-9_])`, 'g'), `app.${to}`);
}

// ===========================================================================
// The value text of the last literal assignment of a property - or, when the file assigns
// the property nowhere, the bytes of the creation pair that carries it, the same pair the
// splice finds (a literal, or a size list for the grid's size lists) - or null. The undo's
// before-value and the leaves-as-opened check read the same source: what the splice can
// write back is exactly what this answers.
export function valueTextOf(control, name) {
    let text = null;
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) text = prop.valueText;
    }
    if (text !== null) return text;
    const pair = control.args.find((arg) => arg.paired && arg.name === name &&
        (arg.isLiteral === true || isSizeListProp(name, arg.valueText)));
    return pair === undefined ? null : pair.valueText;
}

// ===========================================================================
// The method bound to a callback property on a control, or '' when none.
export function callbackMethodOf(control, propName) {
    for (const callback of control.callbacks) {
        if (callback.prop === propName) return callback.method;
    }
    return '';
}

// ===========================================================================
// The hour, minute and second of TIME as 'HH:MM:SS' - the clock the status line shows for a save.
export function clockOf(time) {
    const date = time instanceof Date && !Number.isNaN(time.getTime()) ? time : new Date();
    const pad = (value) => String(value).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// ===========================================================================
// One sentence for a record the reload dropped because its line no longer matched. An
// addControl record has no line and no control of its own - it names its first component. A
// renameControl record names the pair it would have renamed.
export function skippedReloadMessage(op, reason) {
    const detail = reloadSkipReason(reason);
    if (op !== null && typeof op === 'object' && op.kind === 'addControl') {
        const name = Array.isArray(op.components) && op.components.length > 0
            && op.components[0] !== null && typeof op.components[0] === 'object'
            && typeof op.components[0].name === 'string'
            ? op.components[0].name
            : '';
        return `操作 ${name} 已跳过：${detail}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'renameControl') {
        return `操作 ${op.from} 重命名为 ${op.to} 已跳过：${detail}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'deleteControl') {
        const first = Array.isArray(op.names) && op.names.length > 0 ? op.names[0] : '';
        return `操作 删除 ${first} 已跳过：${detail}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'reparentControl') {
        const to = op.parent === '' || op.parent === undefined || op.parent === '$root'
            ? '应用根' : op.parent;
        return `操作 ${op.name} 移入 ${to} 已跳过：${detail}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'reorderControl') {
        return `操作 ${op.name} ${op.direction === 'forward' ? '下移' : '上移'}已跳过：${detail}`;
    }
    const prop = typeof op.prop === 'string' ? op.prop : 'Position';
    const line = Number.isInteger(op.line) ? `第 ${op.line} 行` : '';
    const where = line === '' ? '' : `${line}：`;
    return `操作 ${op.control}.${prop} 已跳过：${where}${detail}`;
}

function reloadSkipReason(reason) {
    if (typeof reason !== 'string' || reason === '') return '磁盘上的内容与预期不符';
    if (reason.includes('no longer matches what the operation expects at line')) {
        const match = reason.match(/line (\d+)/);
        return match === null
            ? '磁盘上的内容与预期不符'
            : `磁盘上第 ${match[1]} 行的内容与预期不符`;
    }
    if (reason.includes('outside the file')) return '行号已不在文件中';
    if (reason.includes('no methods block')) return '文件没有 methods 代码块';
    if (reason.includes('is taken in the file')) return '名字已被文件占用';
    if (reason.includes('is gone from the file')) return '文件里已没有它锚定的控件';
    if (reason.includes('no longer a container')) return '父控件已不再是按像素放置子控件的容器';
    if (reason.includes('no properties (Access = public) block')) return '文件没有可锚定的 properties 代码块';
    return '磁盘上的内容与预期不符';
}

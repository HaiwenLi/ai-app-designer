// The status bar of the page (Task 12): the file, whether it changed, the selection, X, Y, 宽,
// 高, the zoom and the snap distances, written into the mock's own markup. Task 25 wires typing
// on the four position fields through the session.
import { canMove, positionOf } from '../core/rectsOf.mjs';
import { placementRows, parentRowOf, originOf, drawableAreaOf } from './gestures.mjs';

const MIN_SIZE = 10;
const REFUSAL_MIN = '控件不能小于 10×10 像素';
const REFUSAL_NUMBER = '不是有效数字';
const REFUSAL_PARENT = '位置超出父级可绘制区域';

/**
 * BAR = createStatusBar(DOC = document) finds the status bar's elements in DOC and answers BAR:
 *
 *   update(view)  writes VIEW into the bar. Every field is optional:
 *                   name        the file's name, '' when none
 *                   dirty       true shows 已修改, false hides it
 *                   selection   string[] of control names; the field reads 已选：name、name,
 *                               and 已选：— when the array is empty
 *                   x, y, w, h  numbers or null, written into the four fields ('' for null)
 *                   zoom        1 is 100 %; the field shows the nearest whole percent
 *                   status      the text of the status line
 *                   snapText    the snap distance text; the default is 网格 10 px · 吸附 4 px
 *
 * The message's element is the bar's first spacer. Its width is fixed by the bar's layout, not by
 * its text: the spacer keeps a flex basis of 0 and a minimum width of 0, and a message longer than
 * the spacer is cut with an ellipsis. A message therefore never moves the fields after it, and the
 * bar looks the same whether there is one or not (the mock's spacer is empty).
 *
 * It creates nothing and leaves nothing behind: the elements are the page's.
 */
export function createStatusBar(doc = document) {
    const file = doc.getElementById('statusFile');
    const dirty = doc.getElementById('statusDirty');
    const message = doc.getElementById('statusMsg');
    const selection = doc.getElementById('statusSel');
    const x = doc.getElementById('statusX');
    const y = doc.getElementById('statusY');
    const w = doc.getElementById('statusW');
    const h = doc.getElementById('statusH');
    const zoom = doc.getElementById('statusZoom');
    const snap = doc.getElementById('statusSnap');

    // The first spacer holds the message; its width comes from the bar, never from the text.
    if (message !== null) {
        message.style.minWidth = '0';
        message.style.overflow = 'hidden';
        message.style.textOverflow = 'ellipsis';
        message.style.whiteSpace = 'nowrap';
    }

    function field(input, value) {
        if (input === null) return;
        if (input === doc.activeElement) return;
        input.value = value === null || value === undefined ? '' : String(value);
    }

    function update(view = {}) {
        file.textContent = view.name ?? '';
        dirty.style.display = view.dirty ? 'flex' : 'none';
        const names = Array.isArray(view.selection) ? view.selection : [];
        selection.textContent = `已选：${names.length === 0 ? '—' : names.join('、')}`;
        field(x, view.x);
        field(y, view.y);
        field(w, view.w);
        field(h, view.h);
        zoom.textContent = `${Math.round((view.zoom ?? 1) * 100)} %`;
        message.textContent = view.status ?? '';
        snap.textContent = view.snapText ?? '网格 10 px · 吸附 4 px';
    }

    return { update, fields: { x, y, w, h } };
}

// ===========================================================================
// BIND = bindPositionFields(DOC, SESSION) listens on the four status-bar fields and on inspector
// inputs that carry data-insp-field. Enter commits through SESSION; Esc restores the value from
// focus.
export function bindPositionFields(doc, session) {
    const ids = ['statusX', 'statusY', 'statusW', 'statusH'];
    const indexes = [0, 1, 2, 3];
    for (let i = 0; i < ids.length; i += 1) {
        const input = doc.getElementById(ids[i]);
        if (input === null) continue;
        attachPositionInput(input, indexes[i], session, doc);
    }
}

// Shared editor wiring for one numeric position component (status bar or inspector).
export function attachPositionInput(input, index, session, doc = document) {
    let baseline = input.value;
    input.addEventListener('focus', () => {
        baseline = input.value;
        clearFieldError(input);
    });
    input.addEventListener('blur', () => {
        if (input.value !== baseline) {
            input.value = baseline;
            clearFieldError(input);
        }
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            input.value = baseline;
            clearFieldError(input);
            input.blur();
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            // C2: the commit's answer is the baseline the closure keeps, so a later Escape
            // restores the value the file holds, not the value the focus caught.
            baseline = commitPositionField(session, input, index, baseline, doc);
            input.blur();
        }
    });
}

// Parse, clamp to slice-2 rules, and apply one position edit for the primary selection. The
// answer is the baseline the caller keeps: the committed value when the edit applied, the
// given baseline when it refused (the field already shows it again).
export function commitPositionField(session, input, index, baseline, doc = document) {
    const view = session.state();
    if (view.selection.length === 0) {
        input.value = baseline;
        return baseline;
    }
    const controlName = view.selection[view.selection.length - 1];
    const model = session.current();
    if (model === null) {
        input.value = baseline;
        return baseline;
    }
    const control = model.controls.find((entry) => entry.name === controlName);
    if (control === undefined || !canMove(control)) {
        input.value = baseline;
        return baseline;
    }
    const current = positionOf(control);
    if (current === null) {
        input.value = baseline;
        return baseline;
    }
    const raw = input.value.trim();
    const num = Number(raw);
    if (raw === '' || !Number.isFinite(num)) {
        input.value = baseline;
        showFieldError(input, REFUSAL_NUMBER, doc);
        return baseline;
    }
    const next = current.slice();
    next[index] = num;
    const fail = validateFilePosition(session, controlName, next);
    if (fail !== '') {
        input.value = baseline;
        showFieldError(input, fail, doc);
        return baseline;
    }
    const answer = session.applyEdit({ kind: 'setPosition', control: controlName, value: next });
    if (answer.ok !== true) {
        input.value = baseline;
        showFieldError(input, reasonToChinese(answer.why), doc);
        return baseline;
    }
    clearFieldError(input);
    return String(next[index]);
}

// ===========================================================================
function validateFilePosition(session, controlName, pos) {
    if (!pos.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        return REFUSAL_NUMBER;
    }
    if (pos[2] < MIN_SIZE || pos[3] < MIN_SIZE) return REFUSAL_MIN;

    const model = session.current();
    const view = session.state();
    if (model === null) return REFUSAL_PARENT;
    const table = placementRows(model, view);
    if (table === null) return '';
    const row = table.absolute.get(controlName);
    if (row === undefined) return '';
    const parent = parentRowOf(row, table.absolute);
    const area = drawableAreaOf(parent);
    if (area === null) return '';
    const [originX, originY] = originOf(row, table.absolute);
    const left = originX + pos[0];
    const bottom = originY + pos[1];
    const right = left + pos[2];
    const top = bottom + pos[3];
    if (left < area.x || bottom < area.y || right > area.x + area.w || top > area.y + area.h) {
        return REFUSAL_PARENT;
    }
    return '';
}

function showFieldError(input, message, doc) {
    input.classList.add('err');
    input.title = message;
    const host = input.closest('.status, .arow.attr');
    if (host === null) return;
    const old = host.querySelector('.inote.err');
    if (old !== null) old.remove();
    const note = doc.createElement('span');
    note.className = 'inote err';
    note.style.color = '#a33';
    note.style.fontSize = 'var(--fs9)';
    note.textContent = message;
    const pv = host.classList.contains('arow') ? host.querySelector('.pv') : null;
    if (pv !== null) note.style.flexBasis = '100%';
    (pv ?? host).append(note);
}

export function clearFieldError(input) {
    input.classList.remove('err');
    input.title = '';
    const host = input.closest('.status, .arow.attr');
    if (host === null) return;
    const old = host.querySelector('.inote.err');
    if (old !== null) old.remove();
}

// The reasons the four fields' commit can receive, in Chinese. The commit pre-validates the
// number and the parent's box, and canMove and positionOf gate the grid-placed and the
// no-Position-line refusals away, so the sentences the core can still answer beyond the
// checks below are the later unowned assignment that is not a literal and the
// continuation-line Position refusal (both makeSetPosition's) - the same sentences the
// inspector maps, the same words. What cannot reach here - the draft
// fold's shape refusal, the replay's skip reasons, the grid and no-line refusals - passes
// through as it is. Exported for the Node test that pins the mappings
// (tests/web/refusals.test.mjs).
export function reasonToChinese(reason) {
    if (reason === '') return '';
    const later = reason.match(/^a later statement \(line (\d+)\) assigns \S+ a value that is not a literal, so this edit could be overridden at run time$/);
    if (later !== null) return `第 ${later[1]} 行的语句会在运行时由别的语句覆盖`;
    // the local container's Position refusal (Task 5): canMove gates every setPosition entry
    // the fields have, so nothing hands this here today - the entry is the net, the same
    // belt as the shape refusal below
    const localPosition = reason.match(/^the control (\S+) is a local container, so its Position cannot be edited$/);
    if (localPosition !== null) return `局部容器 ${localPosition[1]} 的位置不能在此修改`;
    // the anonymous Position refusal of Task C (ruling Q5): the belt the local container's
    // entry above is, the same words the inspector maps
    const anonPosition = reason.match(/^the control (\S+) is anonymous, so its Position cannot be edited$/);
    if (anonPosition !== null) return `匿名控件 ${anonPosition[1]} 的位置不能在此修改`;
    // the auto-placement Position refusal (slice A, Task 6): the same sentence the drag
    // refusal says, mapped the way the local container's Position refusal above is
    const autoPosition = reason.match(/^the control (\S+) is auto-placed by MATLAB, so its Position cannot be edited$/);
    if (autoPosition !== null) return `控件 ${autoPosition[1]} 由 MATLAB 自动放置，位置不能在此修改`;
    // the continuation-line Position refusal (the review round's re-rule): the fields'
    // commit reaches it on a control whose Position spans `...` continuation lines - the
    // edited tail of the two-sentence family, the same words the inspector maps
    const continuation = reason.match(/^the Position of (\S+) is written across continuation lines, so it must stand on one line before it can be edited$/);
    if (continuation !== null) return `控件 ${continuation[1]} 的 Position 跨行书写，须写成一行后才能修改`;
    // the generic continuation refusal (the gemini round-2 core family): the Position
    // sentence generalized to every prop, the same words the inspector maps - the matcher
    // runs after the Position one above, whose zh pair stays byte-identical
    const genericContinuation = reason.match(/^the (\S+) of (\S+) is written across continuation lines, so it must stand on one line before it can be edited$/);
    if (genericContinuation !== null) {
        return `控件 ${genericContinuation[2]} 的 ${genericContinuation[1]} 跨行书写，须写成一行后才能修改`;
    }
    // the shared-line refusal (the multi-statement-lines slice): the fields' commit can
    // reach it on a prop the reader landed on a line that carries another statement
    const shared = reason.match(/^the (\S+) of (\S+) shares its line with another statement, so it must stand on its own line before it can be edited$/);
    if (shared !== null) return `控件 ${shared[2]} 的 ${shared[1]} 与其他语句同行，须独占一行后才能修改`;
    // the factory-DISPLAY slice's two pairs (ruling Q6): the fields' commit and the
    // page's flows say them whole, the same words the inspector maps
    const derived = reason.match(/^the property (\S+) of (\S+) is derived from factory method (\S+), so it has no direct call-site assignment to edit$/);
    if (derived !== null) {
        return `属性 ${derived[1]} 来自工厂方法 ${derived[3]}，控件 ${derived[2]} 没有可直接编辑的调用处赋值`;
    }
    const factoryInternal = reason.match(/^the control (\S+) belongs to the factory call at line (\d+), so it cannot be edited as a standalone control$/);
    if (factoryInternal !== null) {
        return `控件 ${factoryInternal[1]} 属于第 ${factoryInternal[2]} 行的工厂调用，不能作为独立控件编辑`;
    }
    if (reason.includes('not a finite number') || reason.includes('four finite numbers')) {
        return REFUSAL_NUMBER;
    }
    if (reason.includes('10 by 10')) return REFUSAL_MIN;
    return reason;
}

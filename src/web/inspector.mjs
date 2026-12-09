// The property inspector (Task 24): rows from propertyTable, grouped as the mock. No node: import in
// the core path; the page loads this module.
import { propertyTable } from '../core/propertyTable.mjs';
import { literalInfo } from '../core/literalInfo.mjs';
import { callbackMethodName } from '../core/callbackMethodName.mjs';
import { isSizeListProp } from '../core/makeOp.mjs';
import { canMove, numbersOf, positionOf } from '../core/rectsOf.mjs';
import { attachPositionInput } from './statusbar.mjs';

const GROUP_ORDER = ['位置和大小', '值', '文本和字体', '颜色', '交互', '回调'];

const LABELS = new Map([
    ['Row', '行'],
    ['Column', '列'],
    ['Text', '文本'],
    ['FontSize', '字号'],
    ['FontWeight', '字重'],
    ['FontColor', '字色'],
    ['BackgroundColor', '背景色'],
    ['HorizontalAlignment', '水平对齐'],
    ['Visible', '可见'],
    ['Tooltip', '工具提示'],
    ['Value', '值'],
    ['Style', '样式'],
    ['Title', '标题'],
    ['Name', '名称'],
    ['Items', '条目'],
    ['Editable', '可编辑'],
    ['Placeholder', '占位符'],
    ['Interpreter', '解释器'],
    ['Scrollable', '可滚动'],
    ['Multiselect', '多选'],
    ['RowHeight', '行高'],
    ['ColumnWidth', '列宽'],
]);

const ENUM_ZH = new Map([
    ['left', '左'],
    ['center', '居中'],
    ['right', '右'],
    ['normal', '正常'],
    ['bold', '粗体'],
    ['light', '细'],
    ['demi', '半粗'],
    ['push', '普通'],
    ['state', '状态'],
    ['none', '无'],
    ['tex', 'TeX'],
    ['latex', 'LaTeX'],
]);

const REFUSALS_ZH = new Map([
    ['the value is not a literal', '值不是字面量'],
    ['the property', '属性'],
    ['needs a value of kind', '需要'],
    ['has no line that assigns', '没有可编辑的行'],
    ['is placed by a grid', '由网格布局放置'],
    ['could be overridden at run time', '运行时会由别的语句覆盖'],
    ['is not a finite number', '不是有效数字'],
]);

// The whole sentences the page's own flows can receive, each mapped as one line and tried
// before the word-for-word map above, so a mapped reason never comes out as mixed text:
// the later-override refusal of makeOp, the addCallback refusals of makeOp and
// callbackMethodName, and the read-only reasons of propertyTable the rows show. A reason
// that matches nothing here falls through REFUSALS_ZH and, if nothing matches there either,
// passes through as it is - the unreachable ones (the replay's skip net, the shape refusals
// the page pre-validates) are the pass-through the doc block of each call site keeps.
const SENTENCES_ZH = [
    [/^the value is not a literal, so it is read-only$/, '值不是字面量，因此该行只读'],
    [/^a later statement \(line (\d+)\) assigns \S+ a value that is not a literal, so this edit could be overridden at run time$/,
        '第 $1 行的语句会在运行时由别的语句覆盖'],
    [/^the method name (\S+) already exists in the class; (\S+) does not exist yet$/,
        '方法名 $1 已存在于类中，可改用 $2'],
    [/^the file has no methods block to add the callback method to$/, '文件里没有 methods 块，无法添加回调方法'],
    [/^the class has no callback method and no close-request function, so the callback method has no place$/,
        '类里既没有回调方法，也没有 CloseRequest 函数，回调方法无处放置'],
    [/^the method name is a MATLAB keyword$/, '方法名是 MATLAB 的关键字'],
    [/^the method name is not a legal MATLAB identifier$/, '方法名不是合法的 MATLAB 标识符'],
    [/^the method name is empty$/, '方法名为空'],
    [/^another pending edit splices the same creation line; apply or revert it first$/,
        '同一创建行已有待应用的编辑，先应用或放弃后再修改'],
    [/^a callback is added with the Add callback button, which writes the binding line and an empty method; it is not edited here$/,
        '回调通过「添加回调」按钮添加，它写入绑定行和一个空方法；不能在此编辑'],
    [/^the control is placed by a grid, and editing the grid is not part of version 1$/,
        '此控件由网格布局放置，网格的行列不能在此编辑'],
    [/^the tab group places its tabs: R2021b refuses a Position on a tab, and the file writes none$/,
        '选项卡的位置由选项卡组决定，文件不给选项卡写 Position 行'],
    [/^the source names an image file on disk; the page does not serve the file, so the line is read-only$/,
        '图像来源是磁盘上的图像文件，页面不读取文件内容，因此该行只读'],
    [/^the value is a two-number vector, and the page edits one number per row, so the line is read-only$/,
        '该值是两个数的向量，页面每行只编辑一个数，因此该行只读'],
    [/^the value is a datetime, and the page does not write datetime literals, so the line is read-only$/,
        '该值是 datetime，页面不写 datetime 字面量，因此该行只读'],
    [/^the data is a matrix or a cell of values, and the page does not edit a table array, so the line is read-only$/,
        '该数据是矩阵或由值组成的单元数组，页面不编辑 table 数组，因此该行只读'],
    // the local container's Position refusal of Task 5's guard: canMove gates every
    // setPosition entry the page has, so no flow hands this here today - the entry is the
    // mapper net, the same belt the status bar carries for its own shape refusal
    [/^the control (\S+) is a local container, so its Position cannot be edited$/,
        '局部容器 $1 的位置不能在此修改'],
    // the callback planner's local refusal (the fix round): the Add callback button's
    // applyEdit hands this reason to the page, so the entry is live
    [/^the control (\S+) is a local container, so it cannot gain a callback$/,
        '局部容器 $1 不能添加回调'],
    // the anonymous family of Task C (ruling Q5): the Position entry is the belt the local
    // container's is (canMove gates the fields), the callback entry is live through the
    // Add callback button's applyEdit
    [/^the control (\S+) is anonymous, so its Position cannot be edited$/,
        '匿名控件 $1 的位置不能在此修改'],
    [/^the control (\S+) is anonymous, so it cannot gain a callback$/,
        '匿名控件 $1 不能添加回调'],
    // the auto-placement refusals of slice A's guard (Task 6): the Layout edit has no line
    // to anchor on by definition, and the Position (when the file writes one) is not the
    // rectangle the page places with - (\S+) is the name, so a '$' name matches
    [/^the control (\S+) is auto-placed by MATLAB, so the file has no Layout line to edit$/,
        '控件 $1 由 MATLAB 自动放置，没有可编辑的 Layout 行'],
    [/^the control (\S+) is auto-placed by MATLAB, so its Position cannot be edited$/,
        '控件 $1 由 MATLAB 自动放置，位置不能在此修改'],
    // the continuation-line Position refusal (the review round's re-rule), the same words
    // the drag path maps: the planner refuses at the press what no single line can carry
    [/^the Position of (\S+) is written across continuation lines, so it must stand on one line before it can be edited$/,
        '控件 $1 的 Position 跨行书写，须写成一行后才能修改'],
    // the generic continuation refusal (the gemini round-2 core family): the Position
    // sentence generalized to every prop - the entry runs after the Position one above,
    // whose zh pair stays byte-identical
    [/^the (\S+) of (\S+) is written across continuation lines, so it must stand on one line before it can be edited$/,
        '控件 $2 的 $1 跨行书写，须写成一行后才能修改'],
    // the shared-line refusal (the multi-statement-lines slice), the continuation family's
    // wording: the prop stands on a line that carries another statement, so the edit refuses
    [/^the (\S+) of (\S+) shares its line with another statement, so it must stand on its own line before it can be edited$/,
        '控件 $2 的 $1 与其他语句同行，须独占一行后才能修改'],
    // the factory-DISPLAY slice's two pairs (ruling Q6): a derived-only property has no
    // call-site line to edit, and an internal factory control is no standalone control -
    // both whole sentences, before the word-for-word map
    [/^the property (\S+) of (\S+) is derived from factory method (\S+), so it has no direct call-site assignment to edit$/,
        '属性 $1 来自工厂方法 $3，控件 $2 没有可直接编辑的调用处赋值'],
    [/^the control (\S+) belongs to the factory call at line (\d+), so it cannot be edited as a standalone control$/,
        '控件 $1 属于第 $2 行的工厂调用，不能作为独立控件编辑'],
];

// The tails of `the value is not a literal: <tail>` - literalInfo's own words, which the
// editors' first gate (validateMatlab) puts under the 值不是字面量 sentence. A tail that is
// not one of these passes through after the colon.
const LITERAL_TAILS_ZH = new Map([
    ['the value is a variable', '它是一个变量'],
    ['the value is a function call', '它是一个函数调用'],
    ['the value is a field of something', '它是某个值的字段'],
    ['the value is an expression', '它是一个表达式'],
    ['the string is not closed', '字符串没有闭合'],
    ['there is text after the string', '字符串后面还有内容'],
    ['the cell is not closed', '单元数组没有闭合'],
    ['the cell holds something that is not a string', '单元数组里有不是字符串的内容'],
    ['a string in the cell is not closed', '单元数组里的字符串没有闭合'],
    ['there is text after the cell', '单元数组后面还有内容'],
    ['the matrix is not closed', '矩阵没有闭合'],
    ['the matrix holds something that is not a number', '矩阵里有不是数字的内容'],
    ['the rows of the matrix have different lengths', '矩阵各行的长度不一致'],
    ['there is text after the matrix', '矩阵后面还有内容'],
    ['the value is not text', '值不是文本'],
]);

/**
 * BIND = bindInspector(ROOT, SESSION) fills ROOT (#inspector) from the primary selection (the last
 * name in selection). Groups: 位置和大小, 值, 文本和字体, 颜色, 交互, 回调. Commits call
 * session.applyEdit({ kind: 'setProperty', control, prop, value }) with a MATLAB literal string.
 *
 * Deviations from v1 (buildWindow refreshInspector):
 *   - no live uifigure: refusal uses literalInfo, kindAccepts and makeOp instead of
 *     applyValueToComponent.
 *   - 添加回调 plans addCallback through session.applyEdit; refusal lands in the row. A draft -
 *     a control a pending addControl op holds - is refused at the press with
 *     「先保存，再添加回调」, nothing queued: a callback needs the control's lines in the file,
 *     and no draft has them (Task 37b).
 *   - X/Y/宽/高 accept typing when canMove is true; Enter applies setPosition, Esc restores.
 *   - multi-select shows a short message, not v1's nudge row.
 */
export function bindInspector(root, session) {
    let stopped = false;
    const cap = root.querySelector('.cap');
    let body = root.querySelector('.insp-body');
    if (body === null) {
        body = document.createElement('div');
        body.className = 'insp-body';
        body.style.flex = '1';
        body.style.minHeight = '0';
        body.style.overflow = 'auto';
        root.append(body);
    }

    function draw() {
        if (stopped) return;
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.dataset.inspField !== undefined
            && body.contains(active)) {
            return;
        }
        for (const close of [...enumClosers]) close();
        body.replaceChildren();
        const view = session.state();
        const model = session.current();
        if (cap !== null) {
            const cnt = cap.querySelector('.cnt');
            if (cnt !== null) cnt.textContent = '';
        }
        if (model === null || view.selection.length === 0) return;

        const name = view.selection[view.selection.length - 1];
        const control = model.controls.find((entry) => entry.name === name);
        if (control === undefined) return;

        if (view.selection.length > 1) {
            const msg = document.createElement('div');
            msg.className = 'ibc';
            msg.textContent = `已选 ${view.selection.length} 个控件`;
            body.append(msg);
            return;
        }

        if (cap !== null) {
            const cnt = cap.querySelector('.cnt');
            if (cnt !== null) cnt.textContent = ` · ${control.type}`;
        }

        const bc = document.createElement('div');
        bc.className = 'ibc';
        const parent = control.parent === '' || control.parent === control.type
            ? '应用根' : control.parent;
        bc.append(`${parent}\u00a0 › \u00a0`);
        const strong = document.createElement('b');
        strong.textContent = name;
        bc.append(strong);
        body.append(bc);

        const variant = variantOf(control);
        // The layout entry carries the computed cell of an auto-placed child (Task 4): an
        // array reaches the table as the read-only auto variant, anything else keeps
        // today's rows. The entry is read-only here - the cell is never written back.
        const entry = view.controls.find((item) => item.name === name);
        const autoCell = Array.isArray(entry?.cell) ? entry.cell : null;
        const rows = propertyTable(control.type, control.gridPlaced, variant, autoCell);
        const grouped = groupRows(rows);
        for (const group of GROUP_ORDER) {
            if (!grouped.has(group)) continue;
            const sec = document.createElement('div');
            sec.className = 'psec';
            sec.textContent = group;
            body.append(sec);
            for (const row of grouped.get(group)) {
                if (row.name === 'Position' && group === '位置和大小') {
                    appendPositionRows(body, control, row, model, name, session, autoCell, enumClosers);
                } else {
                    appendRow(body, control, row, model, name, session, autoCell, enumClosers);
                }
            }
        }
    }

    // C2: a committed Enter on a position field blurs before the page can redraw, and the
    // draw guard above skips a focused field - so the row draws once the field lets the
    // focus go, from the state the commit left. The listener is named so destroy() can take
    // it off the body (the coordinator's correction: an anonymous listener would survive).
    const onFieldBlur = (event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.dataset.inspField !== undefined
                && !target.classList.contains('err')) {
            setTimeout(draw, 0);
        }
    };
    body.addEventListener('focusout', onFieldBlur);

    // C5: the close of every enum list now open - a redraw or the destroy takes the open
    // lists and their document listeners down with the rows that held them.
    const enumClosers = new Set();

    const stop = session.subscribe(draw);
    draw();

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            stop();
            for (const close of [...enumClosers]) close();
            body.removeEventListener('focusout', onFieldBlur);
            body.replaceChildren();
            if (cap !== null) {
                const cnt = cap.querySelector('.cnt');
                if (cnt !== null) cnt.textContent = '';
            }
        },
    };
}

// ===========================================================================
function groupRows(rows) {
    const map = new Map();
    const add = (group, row) => {
        if (!map.has(group)) map.set(group, []);
        map.get(group).push(row);
    };
    for (const row of rows) {
        if (row.kind === 'callback') {
            add('回调', row);
            continue;
        }
        if (row.name === 'Position' || row.name === 'Row' || row.name === 'Column') {
            add('位置和大小', row);
            continue;
        }
        const g = valueGroupOf(row.name);
        add(g, row);
    }
    return map;
}

function valueGroupOf(name) {
    if (['Value', 'Items', 'Style', 'RowHeight', 'ColumnWidth', 'Editable', 'Scrollable', 'Multiselect'].includes(name)) {
        return '值';
    }
    if (['FontColor', 'BackgroundColor'].includes(name)) return '颜色';
    if (['Visible', 'Tooltip'].includes(name)) return '交互';
    if (['Text', 'Title', 'Name', 'FontSize', 'FontWeight', 'HorizontalAlignment', 'Interpreter', 'Placeholder'].includes(name)) {
        return '文本和字体';
    }
    return '值';
}

// ===========================================================================
function appendPositionRows(parent, control, row, model, controlName, session, autoCell, closers = null) {
    if (row.name === 'Row' || row.name === 'Column') {
        appendRow(parent, control, row, model, controlName, session, autoCell, closers);
        return;
    }
    const pos = positionOf(control);
    const fields = pos === null ? ['', '', '', ''] : pos.map((n) => String(n));
    const keys = ['X', 'Y', 'W', 'H'];
    const labels = ['X', 'Y', '宽', '高'];
    const movable = canMove(control);
    for (let i = 0; i < 4; i += 1) {
        const arow = document.createElement('div');
        arow.className = 'arow attr';
        const pl = document.createElement('span');
        pl.className = 'pl';
        pl.textContent = labels[i];
        const pv = document.createElement('span');
        pv.className = 'pv';
        const input = document.createElement('input');
        input.className = 'pf';
        input.readOnly = !movable;
        input.value = fields[i];
        input.dataset.inspField = keys[i];
        if (movable) attachPositionInput(input, i, session);
        pv.append(input);
        arow.append(pl, pv);
        parent.append(arow);
    }
}

// ===========================================================================
// True when NAME is a component of a pending addControl operation: the control exists only as
// the session's draft, and a callback binding needs its lines in the file, which no draft has.
function isDraftOf(session, name) {
    for (const op of session.pending.values()) {
        if (op === null || typeof op !== 'object' || op.kind !== 'addControl') continue;
        if (Array.isArray(op.components) && op.components.some((comp) => comp !== null
                && typeof comp === 'object' && comp.name === name)) {
            return true;
        }
    }
    return false;
}

// ===========================================================================
function appendRow(parent, control, row, model, controlName, session, autoCell, closers = null) {
    const arow = document.createElement('div');
    arow.className = 'arow attr';
    arow.dataset.inspProp = row.name;

    const pl = document.createElement('span');
    pl.className = 'pl';
    pl.textContent = labelOf(row);

    const pv = document.createElement('span');
    pv.className = 'pv';

    const { valueText, assigned, readOnly, reason } = rowState(control, row, model, autoCell);

    if (row.kind === 'callback') {
        const bound = boundMethod(control, row.name);
        const text = document.createElement('span');
        text.className = 'ro';
        text.textContent = bound === '' ? '未设置' : bound;
        pv.append(text);
        if (bound === '') {
            const [proposed] = callbackMethodName(controlName, row.name);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pf w';
            btn.textContent = '添加回调';
            if (proposed !== '') btn.title = proposed;
            btn.addEventListener('click', () => {
                if (isDraftOf(session, controlName)) {
                    showFieldError(btn, '先保存，再添加回调');
                    return;
                }
                const answer = session.applyEdit({
                    kind: 'addCallback',
                    control: controlName,
                    prop: row.name,
                });
                if (answer.ok !== true) {
                    showFieldError(btn, reasonToChinese(answer.why));
                }
            });
            pv.append(btn);
        }
    } else if (!assigned) {
        pv.append(readOnlyNote('未设置', '文件没有对应行，无法在此编辑'));
    } else if (!row.editable || readOnly) {
        const note = control.type === 'uifigure' && row.name === 'Position'
            ? '应用窗口的位置由文件决定，画布大小由此处显示'
            : reasonToChinese(row.readOnlyReason || reason);
        pv.append(readOnlyNote(displayValue(row, valueText), note));
    } else if (!propIsLiteral(control, commitProp(row))) {
        pv.append(readOnlyNote(valueText, reasonToChinese('the value is not a literal, so it is read-only')));
    } else if (row.kind === 'bool') {
        pv.append(boolEditor(controlName, row, valueText, session, pv));
    } else if (row.kind === 'enum') {
        pv.append(enumEditor(controlName, row, valueText, session, pv, closers));
    } else if (row.kind === 'color') {
        pv.append(colorEditor(controlName, row, valueText, session, pv));
    } else {
        pv.append(textEditor(controlName, row, valueText, session, pv));
    }

    arow.append(pl, pv);
    parent.append(arow);
}

// ===========================================================================
function textEditor(controlName, row, valueText, session, pv) {
    const wrap = document.createElement('span');
    wrap.style.display = 'contents';
    const input = document.createElement('input');
    input.className = row.kind === 'number' ? 'pf w' : 'pf';
    input.value = displayValue(row, valueText);
    input.dataset.inspEditor = row.name;
    const commit = () => {
        const raw = input.value;
        const matlab = matlabTextFor(row, raw, valueText);
        const fail = validateMatlab(row, matlab);
        if (fail !== '') {
            input.value = displayValue(row, valueText);
            input.title = fail;
            showFieldError(input, fail);
            return;
        }
        const answer = session.applyEdit({
            kind: 'setProperty',
            control: controlName,
            prop: commitProp(row),
            value: matlab,
        });
        if (answer.ok !== true) {
            const msg = reasonToChinese(answer.why);
            input.value = displayValue(row, valueText);
            showFieldError(input, msg);
            return;
        }
        input.title = '';
        input.classList.remove('err');
    };
    // G15a (the review-fixes slice): one Enter commits once. The old Enter path blurred
    // first, and the blur fired the field's change event, so commit ran once from the
    // change listener and again from the explicit call - the edit applied twice. The guard
    // stays up while the commit and the blur run, so a re-entrant change-commit from the
    // blur is a no-op, and the Enter path commits before it blurs, both behind the guard.
    let committing = false;
    const commitOnce = () => {
        if (committing) return;
        committing = true;
        commit();
        input.blur();
        committing = false;
    };
    input.addEventListener('change', commitOnce);
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commitOnce();
        }
    });
    wrap.append(input);
    return wrap;
}

// THE BOOL VOCABULARY (ruling C1, the G2C2 slice): the file writes bools in two
// vocabularies - the string literals 'on'/'off' (the creation pairs, and what App Designer
// exports) and the logicals true/false. The checkbox's checked state derives from the
// value, and the write-back preserves the current literal's kind, so a no-op round trip is
// byte-identical. Both helpers are exported pure: the unit pins read the table where it
// lives. An unset property (or a non-literal) takes the tool's own vocabulary - the
// property table's true/false.
export function boolCheckedOf(valueText) {
    const lit = literalInfo(valueText);
    if (!lit.isLiteral) return false;
    return lit.value === true || lit.value === 'on' || lit.value === 1;
}

export function boolWriteOf(valueText, checked) {
    const lit = literalInfo(valueText);
    if (lit.isLiteral && typeof lit.value === 'string') return checked ? "'on'" : "'off'";
    return checked ? 'true' : 'false';
}

function boolEditor(controlName, row, valueText, session, pv) {
    const wrap = document.createElement('label');
    wrap.className = 'chk';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = boolCheckedOf(valueText);
    input.addEventListener('change', () => {
        const matlab = boolWriteOf(valueText, input.checked);
        const answer = session.applyEdit({
            kind: 'setProperty',
            control: controlName,
            prop: row.name,
            value: matlab,
        });
        if (answer.ok !== true) {
            input.checked = !input.checked;
            showFieldError(input, reasonToChinese(answer.why));
        }
    });
    wrap.append(input, document.createTextNode('开'));
    return wrap;
}

// The enum editor, as the mock's dropdown (Task 31, folding Task 24's deferred minor): the field
// carries the mock's .dd.pdd look and shows the word of the value; a click opens the list of
// words (spec 9.9), a pick commits the value and closes the list, and a click outside closes it.
// A refusal keeps the old value and says why in the row, showFieldError's way. The list lives
// inside the field, so a redraw that replaces the row takes both away together.
function enumEditor(controlName, row, valueText, session, pv, closers = null) {
    const wrap = document.createElement('div');
    wrap.className = 'dd pdd w';
    wrap.tabIndex = 0;
    const items = row.values;
    let cur = stripQuotes(valueText);
    if (cur === '' || !items.includes(cur)) cur = items[0];
    const wordOf = (value) => ENUM_ZH.get(value) ?? value;
    wrap.textContent = wordOf(cur);
    wrap.dataset.inspValue = cur;
    wrap.dataset.inspEditor = row.name;

    let list = null;
    function onDocumentClick(event) {
        if (list !== null && event.target instanceof Node && wrap.contains(event.target)) return;
        close();
    }
    function close() {
        if (list !== null) {
            list.remove();
            list = null;
        }
        document.removeEventListener('click', onDocumentClick, true);
        if (closers !== null) closers.delete(close);
    }
    // C5: the registration goes on the OPEN, not at construction - a close deletes itself
    // from the set, so a list reopened on the same wrap registers again for the sweep
    function commit(value) {
        close();
        const answer = session.applyEdit({
            kind: 'setProperty',
            control: controlName,
            prop: row.name,
            value: quoteMatlab(value, delimiterOf(valueText)),
        });
        if (answer.ok === true) {
            wrap.dataset.inspValue = value;
            wrap.textContent = wordOf(value);
        } else {
            showFieldError(wrap, reasonToChinese(answer.why));
        }
    }
    wrap.addEventListener('click', () => {
        if (list !== null) {
            close();                       // a second click of the field takes the list back
            return;
        }
        list = document.createElement('div');
        list.className = 'dd-list';
        for (const value of items) {
            const item = document.createElement('div');
            item.className = 'dd-item';
            item.textContent = wordOf(value);
            item.addEventListener('click', (event) => {
                // C5: the pick's click must not bubble into the wrap's opener - a refused
                // commit leaves the list closed, not reopened by its own click.
                event.stopPropagation();
                commit(value);
            });
            list.append(item);
        }
        wrap.append(list);
        if (closers !== null) closers.add(close);
        document.addEventListener('click', onDocumentClick, true);
    });
    return wrap;
}

function colorEditor(controlName, row, valueText, session, pv) {
    const wrap = document.createElement('span');
    wrap.style.display = 'flex';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '6px';
    wrap.style.flex = '1';
    wrap.style.minWidth = '0';
    const sw = document.createElement('i');
    sw.className = 'sw';
    sw.style.background = colorSwatch(valueText);
    const input = document.createElement('input');
    input.className = 'pf';
    input.value = displayValue(row, valueText);
    const commit = () => {
        const matlab = input.value.trim();
        const fail = validateMatlab(row, matlab);
        if (fail !== '') {
            input.value = displayValue(row, valueText);
            showFieldError(input, fail);
            return;
        }
        const answer = session.applyEdit({
            kind: 'setProperty',
            control: controlName,
            prop: row.name,
            value: matlab,
        });
        if (answer.ok !== true) {
            input.value = displayValue(row, valueText);
            showFieldError(input, reasonToChinese(answer.why));
            return;
        }
        sw.style.background = colorSwatch(matlab);
    };
    input.addEventListener('change', commit);
    wrap.append(sw, input);
    return wrap;
}

function readOnlyNote(value, reason) {
    const wrap = document.createElement('span');
    wrap.style.display = 'contents';
    const v = document.createElement('span');
    v.className = 'ro';
    v.textContent = value;
    v.dataset.inspReadonly = '1';
    wrap.append(v);
    if (reason !== '') {
        const n = document.createElement('span');
        n.className = 'inote';
        n.style.fontSize = 'var(--fs9)';
        n.style.color = 'var(--mut)';
        n.textContent = reason;
        wrap.append(n);
    }
    return wrap;
}

function showFieldError(el, message) {
    el.classList.add('err');
    el.title = message;
    const note = document.createElement('span');
    note.className = 'inote';
    note.style.color = '#a33';
    note.style.fontSize = 'var(--fs9)';
    note.textContent = message;
    const row = el.closest('.arow.attr');
    if (row !== null) {
        const old = row.querySelector('.inote.err');
        if (old !== null) old.remove();
        note.classList.add('err');
        note.style.flexBasis = '100%';
        const pv = row.querySelector('.pv');
        (pv ?? row).append(note);
    }
}

// ===========================================================================
function rowState(control, row, model, autoCell) {
    if (row.name === 'Style') {
        const v = variantOf(control) || 'push';
        return { valueText: `'${v}'`, assigned: true, readOnly: !row.editable, reason: row.readOnlyReason };
    }
    if (row.name === 'Row' || row.name === 'Column') {
        // An auto-placed child has no Layout line (design R1): the computed cell the entry
        // carries is the whole truth, so the pair shows it read-only with the row's reason,
        // and no Layout line is read or written.
        if (isAutoCell(autoCell)) {
            const valueText = row.name === 'Row' ? String(autoCell[0]) : String(autoCell[1]);
            return { valueText, assigned: true, readOnly: true, reason: row.readOnlyReason };
        }
        // the span row edits the cell the file writes: the Layout.Row / Layout.Column line
        // when the file assigns one (design 7.1), the value's own text as written
        const layoutProp = commitProp(row);
        const props = control.props.filter((p) => p.name === layoutProp);
        if (props.length > 0) {
            return { valueText: props[props.length - 1].valueText, assigned: true, readOnly: false, reason: '' };
        }
        const arg = Array.isArray(control.args)
            ? [...control.args].reverse().find((a) => a.paired && a.name === layoutProp)
            : undefined;
        if (arg !== undefined) {
            return { valueText: arg.valueText, assigned: true, readOnly: true, reason: arg.derived ? '此属性由工厂方法派生' : '' };
        }
        return { valueText: '', assigned: false, readOnly: true, reason: '' };
    }
    const props = control.props.filter((p) => p.name === row.name);
    if (props.length === 0) {
        // a property the file only sets through the creation line: the pair's value is what
        // the file wrote, and one that is not a literal is shown read-only by the caller
        const arg = control.args.find((a) => a.paired && a.name === row.name);
        if (arg !== undefined) {
            return { valueText: arg.valueText, assigned: true, readOnly: false, reason: '' };
        }
        return { valueText: '', assigned: false, readOnly: true, reason: '' };
    }
    const valueText = props[props.length - 1].valueText;
    const readOnly = !row.editable;
    return { valueText, assigned: true, readOnly, reason: row.readOnlyReason };
}

// The auto cell the layout entry carries (Task 5): a [row, column] pair of integers of 1 or
// more. Mirrors propertyTable's own test - the two must agree, or the read-only swap and
// the shown values would diverge.
function isAutoCell(autoCell) {
    return Array.isArray(autoCell) && autoCell.length === 2
        && Number.isInteger(autoCell[0]) && autoCell[0] >= 1
        && Number.isInteger(autoCell[1]) && autoCell[1] >= 1;
}

function propIsLiteral(control, propName) {
    const props = control.props.filter((p) => p.name === propName);
    if (props.length > 0) return props[props.length - 1].isLiteral === true;
    // a property the creation line carries as a pair: the pair's own literalness decides
    const arg = control.args.find((a) => a.paired && a.name === propName);
    if (arg !== undefined) return arg.isLiteral === true;
    return false;
}

function boundMethod(control, propName) {
    const hit = control.callbacks.find((cb) => cb.prop === propName);
    return hit === undefined ? '' : hit.method;
}

function variantOf(control) {
    if (control === undefined || !Array.isArray(control.args)) return '';
    const words = control.type === 'uibutton'
        ? ['push', 'state']
        : control.type === 'uieditfield'
            ? ['text', 'numeric']
            : [];
    for (const word of words) {
        if (control.args.some((arg) => arg.name === word)) return word;
    }
    return '';
}

// ===========================================================================
function labelOf(row) {
    if (row.name === 'Row') return '行';
    if (row.name === 'Column') return '列';
    return LABELS.get(row.name) ?? row.name;
}

// The property an edit of ROW commits: the span row shows the cell as 行 and 列, and its
// edit lands on the Layout.Row / Layout.Column line the file writes (design 7.1). Every
// other row commits its own property.
function commitProp(row) {
    if (row.name === 'Row') return 'Layout.Row';
    if (row.name === 'Column') return 'Layout.Column';
    return row.name;
}

function displayValue(row, valueText) {
    if (row.kind === 'text' || row.kind === 'enum' || row.kind === 'bool') {
        return stripQuotes(valueText);
    }
    if (row.kind === 'number' && valueText !== '') {
        const info = literalInfo(valueText);
        if (info.isLiteral && typeof info.value === 'number') return String(info.value);
    }
    return valueText;
}

// Unwrap exactly ONE pair of wrapping quotes - of EITHER kind, the apostrophe or the double
// quote - then the doubled quotes of that kind become one: the literal '''' (a single quote
// character) and '''hello' (a quote then hello) round-trip back to themselves through
// quoteMatlab, and so do the double-quoted literals, while stripping every leading and
// trailing quote of the old form took pieces of them away and a no-op Enter saved the
// damaged value.
export function stripQuotes(text) {
    let s = text;
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
        return s.slice(1, -1).replace(/""/g, '"');
    }
    if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
        s = s.slice(1, -1);
    }
    return s.replace(/''/g, "'");
}

// Exported for the Node color-row pin (tests/web/geminiRound3.test.mjs): a MATLAB [r g b]
// matrix literal reads as a 1x3 matrix, whose value is [[r, g, b]] - the old
// `value.length === 3` checks saw one row and refused every matrix color. The three
// numbers must be finite: the NaN/Inf words read as null entries and keep the fallback.
export function colorSwatch(valueText) {
    const info = literalInfo(valueText);
    if (info.isLiteral && typeof info.value === 'string' && info.value.startsWith('#')) {
        return info.value;
    }
    const nums = info.isLiteral ? numbersOf(info.value) : null;
    if (nums !== null && nums.length === 3 && nums.every(Number.isFinite)) {
        const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
        return `rgb(${byte(nums[0])},${byte(nums[1])},${byte(nums[2])})`;
    }
    return '#cccccc';
}

// ===========================================================================
// Exported for the round-trip pin (tests/web/inspectorQuoteRoundTrip.test.mjs), the way
// stripQuotes and quoteMatlab are: the Node harness has no DOM, so the commit's text rule
// is pinned at this seam.
export function matlabTextFor(row, raw, valueText = '') {
    const text = raw.trim();
    if (row.kind === 'number') return text;
    // a text row wraps the field text exactly as typed: the spaces the field shows are part
    // of the literal, and trimming them here would break the round-trip rule (INVARIANTS 5) -
    // a no-op Enter on ' hello ' must keep ' hello ', not save 'hello'. The delimiter is the
    // one the value came wrapped in: a value the file wrote as "..." re-wraps with ", so a
    // no-op Enter on it is a byte no-op (the cursor round-2 fix).
    if (row.kind === 'text') return quoteMatlab(raw, delimiterOf(valueText));
    if (row.kind === 'textlist') return text;
    if (row.kind === 'color') return text;
    // a span is a number or a [row column] vector, both already MATLAB as typed
    if (row.kind === 'span') return text;
    return text;
}

export function quoteMatlab(text, quote = "'") {
    const doubled = quote === '"' ? text.replace(/"/g, '""') : text.replace(/'/g, "''");
    return `${quote}${doubled}${quote}`;
}

// The delimiter the VALUE came wrapped in: a double quote when the value's literal opens and
// closes with ", the apostrophe otherwise - quoteMatlab's own default.
function delimiterOf(valueText) {
    return typeof valueText === 'string' && valueText.length >= 2
        && valueText.startsWith('"') && valueText.endsWith('"') ? '"' : "'";
}

function validateMatlab(row, valueText) {
    const info = literalInfo(valueText);
    // A grid's size list ({25, '1x'} and kin) is a literal the way the planner takes it
    // (isSizeListProp): the page's first gate accepts exactly what makeSetProperty accepts,
    // never less - the gate used to refuse the mixed cell the planner takes (the review fix).
    if (!info.isLiteral && !isSizeListProp(commitProp(row), valueText)) {
        return reasonToChinese(`the value is not a literal: ${info.reason}`);
    }
    if (!kindAccepts(row.kind, info.value)) {
        // the span row says the shape in the page's own words, the row's label 行/列 carried
        if (row.kind === 'span') {
            return `属性 ${labelOf(row)} 需要数字或 [行 列] 形式的值`;
        }
        return `属性 ${row.name} 需要 ${row.kind} 类型的值`;
    }
    return '';
}

// Exported for the Node color-row pin (tests/web/geminiRound3.test.mjs), the same seam
// colorSwatch is: the row's acceptance must take exactly what the swatch renders.
export function kindAccepts(kind, value) {
    switch (kind) {
        case 'number':
            return typeof value === 'number' && Number.isFinite(value);
        case 'text':
            return typeof value === 'string';
        case 'textlist':
            return Array.isArray(value) && value.every((v) => typeof v === 'string');
        case 'color': {
            // the NaN/Inf words read as null entries in the matrix: three finite numbers,
            // no fewer, are the only matrix a color row takes
            const nums = numbersOf(value);
            return typeof value === 'string'
                || (nums !== null && nums.length === 3 && nums.every(Number.isFinite));
        }
        // a span: one finite number, or a one-row matrix of two - [2] and [1 2], the shapes
        // literalInfo answers for `2` and `[1 2]`
        case 'span':
            return typeof value === 'number' && Number.isFinite(value)
                || (Array.isArray(value) && value.length === 1
                    && Array.isArray(value[0]) && value[0].length === 2
                    && value[0].every((v) => typeof v === 'number' && Number.isFinite(v)));
        default:
            return true;
    }
}

// The reasons of the surface, in Chinese: the sentences first, the literalInfo tails under
// their 值不是字面量 sentence, then the word-for-word map and its fallbacks. Exported for the
// Node test that pins the mappings (tests/web/refusals.test.mjs).
export function reasonToChinese(reason) {
    if (reason === '') return '';
    for (const [pattern, zh] of SENTENCES_ZH) {
        if (pattern.test(reason)) return reason.replace(pattern, zh);
    }
    const literal = reason.match(/^the value is not a literal: (.+)$/);
    if (literal !== null) {
        return `值不是字面量：${LITERAL_TAILS_ZH.get(literal[1]) ?? literal[1]}`;
    }
    let out = reason;
    for (const [en, zh] of REFUSALS_ZH) {
        if (out.includes(en)) out = out.replaceAll(en, zh);
    }
    if (out === reason) {
        if (reason.includes('not a literal')) return '值不是字面量';
        if (reason.includes('not one of setProperty')) return '无法保存该修改';
    }
    return out;
}
// The commands of the toolbar (Task 20): the six alignments, the two distributions and the two
// commands of a size, over the selection of the session. No node: import and no file access - the
// page loads this module, and the file's rectangles come from the session's own placement.
import { alignRects } from '../core/alignRects.mjs';
import { distributeRects } from '../core/distributeRects.mjs';
import { canMove } from '../core/rectsOf.mjs';
import { parentKey } from '../core/rectTable.mjs';
import { drawableAreaOf as drawableArea } from '../core/drawable.mjs';
import { placementRows, refusalFor, fileRectOf, say, structuralRefusalZh } from './gestures.mjs';

// The twelve buttons of the toolbar, by their id, and what each of them does.
const ACTIONS = new Map([
    ['btnAlignLeft', { kind: 'align', command: 'left' }],
    ['btnAlignHCenter', { kind: 'align', command: 'hcenter' }],
    ['btnAlignRight', { kind: 'align', command: 'right' }],
    ['btnAlignTop', { kind: 'align', command: 'top' }],
    ['btnAlignVCenter', { kind: 'align', command: 'vcenter' }],
    ['btnAlignBottom', { kind: 'align', command: 'bottom' }],
    ['btnDistH', { kind: 'distribute', axis: 'horizontal' }],
    ['btnDistV', { kind: 'distribute', axis: 'vertical' }],
    ['btnSameWidth', { kind: 'size', size: 'w' }],
    ['btnSameHeight', { kind: 'size', size: 'h' }],
    ['btnLayerUp', { kind: 'reorder', direction: 'backward' }],
    ['btnLayerDown', { kind: 'reorder', direction: 'forward' }],
]);

// The sentences the page says. The page shows Chinese, so v1's English reasons are translated
// here - the two the design names, and the ones the ports can answer besides.
const NO_SELECTION = '没有选中控件';
const DIFFERENT_PARENTS = '所选控件不在同一个父控件中';
const TOO_FEW = '等间距至少需要三个控件';
const GRID_PLACED = '此控件由网格布局放置';
const NOT_ON_CANVAS = '所选控件不在画布上';
const REFUSED = '无法执行该命令';

// The reason of a port, in Chinese.
const REFUSALS = new Map([
    ['the selected controls are in different parents', DIFFERENT_PARENTS],
    ['a selected control is placed by a grid', GRID_PLACED],
    ['at least three controls are needed to distribute', TOO_FEW],
    ['one selected control spans both outer edges', '一个选中控件同时占据两端，无法等间距分布'],
    ['no control is selected', NO_SELECTION],
    ['a selected control is not on the canvas', NOT_ON_CANVAS],
    ['the parent of the selected control is not on the canvas', NOT_ON_CANVAS],
]);

// The refusal a command says, in Chinese: a port's reason through REFUSALS, and the two
// reasons applyEdits can answer beyond them - a later unowned assignment that is not a
// literal, and the continuation-line Position refusal of makeSetPosition - with the same
// words the inspector, the status bar and the gestures map them to. The continuation
// refusal is reachable although the selection is canMove-checked: a control whose Position
// spans continuation lines is movable (positionOf reads the joined literal, so it stands on
// the canvas), and every toolbar command - the align and distribute roads and the two
// same-size commands alike - lands its edits through the shared loop as setPosition edits,
// so a selection holding it can reach this sentence. The 'edited' tail is the only tail a
// command can produce: the 'reparented' tail of the family belongs to the session's
// structural move, which rewrites a parent, never to the toolbar's edits. What can never
// reach the command - the port's caller-mistake reasons, the replay's skip net - says the
// default 无法执行该命令. Exported for the Node test that pins the mappings
// (tests/web/refusals.test.mjs).
const LATER_OVERRIDE = /^a later statement \(line (\d+)\) assigns \S+ a value that is not a literal, so this edit could be overridden at run time$/;
const CONTINUATION_EDITED = /^the Position of (\S+) is written across continuation lines, so it must stand on one line before it can be edited$/;
// The shared-line refusal (the multi-statement-lines slice): the reader now owns a line
// whose every statement is an owned shape, and the edit of a prop on such a line refuses -
// the write side cannot rewrite one statement of a line without the neighbor's bytes.
const SHARED_LINE_EDITED = /^the (\S+) of (\S+) shares its line with another statement, so it must stand on its own line before it can be edited$/;

export function refusalZh(reason) {
    if (typeof reason !== 'string' || reason === '') return REFUSED;
    const later = reason.match(LATER_OVERRIDE);
    if (later !== null) return `第 ${later[1]} 行的语句会在运行时由别的语句覆盖`;
    const continuation = reason.match(CONTINUATION_EDITED);
    if (continuation !== null) return `控件 ${continuation[1]} 的 Position 跨行书写，须写成一行后才能修改`;
    const shared = reason.match(SHARED_LINE_EDITED);
    if (shared !== null) return `控件 ${shared[2]} 的 ${shared[1]} 与其他语句同行，须独占一行后才能修改`;
    // the factory-DISPLAY slice's two pairs (ruling Q6), said whole - the commands' apply
    // path can carry either, the same words the other tables map
    const derived = reason.match(/^the property (\S+) of (\S+) is derived from factory method (\S+), so it has no direct call-site assignment to edit$/);
    if (derived !== null) {
        return `属性 ${derived[1]} 来自工厂方法 ${derived[3]}，控件 ${derived[2]} 没有可直接编辑的调用处赋值`;
    }
    const factoryInternal = reason.match(/^the control (\S+) belongs to the factory call at line (\d+), so it cannot be edited as a standalone control$/);
    if (factoryInternal !== null) {
        return `控件 ${factoryInternal[1]} 属于第 ${factoryInternal[2]} 行的工厂调用，不能作为独立控件编辑`;
    }
    return REFUSALS.get(reason) ?? REFUSED;
}

/**
 * BIND = bindCommands(ROOT, SESSION) binds the commands of the toolbar to ROOT - the page's
 * .toolbar - and answers { destroy() }.
 *
 * One click listener stands on ROOT. A click on one of the twelve buttons of the toolbar - the
 * ones index.html gives the ids #btnAlignLeft, #btnAlignHCenter, #btnAlignRight, #btnAlignTop,
 * #btnAlignVCenter, #btnAlignBottom, #btnDistH, #btnDistV, #btnSameWidth, #btnSameHeight,
 * #btnLayerUp and #btnLayerDown - runs the command the button names; a click on anything else
 * is left to the page. The two layer buttons are enabled by app.mjs's rule over the selection
 * (design 7.5), so their command runs only when the primary is a movable, placed control.
 *
 * THE RULE OF A COMMAND.
 *
 *   1. The selection is the session's, in the order the controls were picked. Nothing selected is
 *      refused with 「没有选中控件」. A selected control that canMove answers false for is refused
 *      with the sentence a drag of it would say - 「选项卡不能拖动」, 「此控件由网格布局放置」 or
 *      「此控件没有 Position 行，不能拖动」 - and nothing is moved.
 *   2. The table is the page's own: placementRows of the session's model and view, written once
 *      per command.
 *   3. The six align commands and the two distribute commands are the ports of the core, called
 *      with the selection. The two commands of a size are the page's own: every selected control
 *      gets the width, or the height, of selection[0] - the first control picked, as design 9.8
 *      says, where the session's primary is the last picked. They are refused with
 *      「所选控件不在同一个父控件中」 when the selection spans two parents.
 *   4. One selected control is aligned against the drawable area of its parent, not against the
 *      parent's outer edge: the table the port gets carries the parent's row as its drawable
 *      area. A group is aligned on its own box, over the page's table as it stands.
 *   5. A refusal of a port is said on the status line, in Chinese.
 *   6. Every selected control whose rectangle changed becomes one edit - a setPosition with the
 *      new rectangle less the drawable origin of its parent, each number rounded to a whole
 *      pixel - and the edits of the command are one applyEdits, so that the page is drawn once
 *      and the command is one step of the history. A control whose rectangle did not change gets
 *      no edit, so the file keeps its line. A command that moved nothing says nothing.
 *   7. The two layer buttons take the other road: the reorder is the session's own structural
 *      op, planned at the press on the primary selection and said the structural way - the
 *      success word names the control and the direction (「已上移 A 一层，未保存」), a refusal
 *      goes through the structural refusals' Chinese. A structural op is not undoable and makes
 *      no step of the history (design 3, D6).
 *
 * A refusal of applyEdits is said the way a drag says the refusal of its own edit - the first
 * reason it answers, through refusalZh, so the page shows Chinese here as everywhere else.
 *
 * destroy() removes the listener; it is idempotent.
 */
export function bindCommands(root, session) {
    let stopped = false;

    function onClick(event) {
        if (stopped) return;
        const target = event.target instanceof Element ? event.target : null;
        const button = target === null ? null : target.closest('button');
        if (button === null || !root.contains(button)) return;
        const action = ACTIONS.get(button.id);
        if (action === undefined) return;
        run(action);
    }

    // One command over the session's selection.
    function run(action) {
        if (action.kind === 'reorder') {
            reorder(action.direction);
            return;
        }
        const view = session.state();
        const selection = view.selection;
        if (selection.length === 0) {
            say(root, NO_SELECTION);
            return;
        }

        const model = session.current();
        if (model === null) return;

        // A control that cannot be moved is refused with the sentence a drag of it would say.
        const byName = new Map(model.controls.map((control) => [control.name, control]));
        const immovable = selection
            .map((name) => byName.get(name))
            .filter((control) => control !== undefined && !canMove(control));
        if (immovable.length > 0) {
            say(root, refusalFor(immovable));
            return;
        }

        const table = placementRows(model, view);
        if (table === null) return;

        let out = null;
        let reason = '';
        if (action.kind === 'align') {
            [out, reason] = alignRects(alignTable(table, selection), selection, action.command);
        } else if (action.kind === 'distribute') {
            [out, reason] = distributeRects(table.rows, selection, action.axis);
        } else {
            const sized = sameSize(action, table, selection);
            if (sized.reason !== '') {
                say(root, sized.reason);
                return;
            }
            out = sized.rows;
        }
        if (reason !== '') {
            say(root, refusalZh(reason));
            return;
        }

        // The edits of the command: one per selected control whose rectangle changed.
        const after = new Map(out.map((row) => [row.name, row]));
        const edits = [];
        for (const name of selection) {
            const before = table.absolute.get(name);
            const moved = after.get(name);
            if (before === undefined || moved === undefined) continue;
            if (before.x === moved.x && before.y === moved.y
                    && before.w === moved.w && before.h === moved.h) {
                continue;                       // the control stands where it stood: no edit
            }
            edits.push({
                kind: 'setPosition',
                control: name,
                value: fileRectOf(before, moved, table.absolute),
            });
        }
        if (edits.length === 0) return;

        const answer = session.applyEdits(edits);
        if (answer.ok !== true) say(root, refusalZh(answer.why));
    }

    root.addEventListener('click', onClick);

    // The layer buttons' command (design 7.5, 7.8): the primary selection - the last name
    // picked - goes to session.reorderControl, which plans the op at the press and joins it to
    // the pending set; the file's block group moves at the save, and the canvas re-derives.
    // Nothing selected is refused with the standing words; a refusal of the op is said the way
    // the other structural ops say theirs, through structuralRefusalZh.
    function reorder(direction) {
        const selection = session.state().selection;
        if (selection.length === 0) {
            say(root, NO_SELECTION);
            return;
        }
        const primary = selection[selection.length - 1];
        const answer = session.reorderControl(primary, direction);
        if (answer.ok !== true) {
            say(root, structuralRefusalZh(answer.why));
            return;
        }
        say(root, direction === 'backward'
            ? `已上移 ${primary} 一层，未保存`
            : `已下移 ${primary} 一层，未保存`);
    }

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            root.removeEventListener('click', onClick);
        },
    };
}

// ===========================================================================
// The table an alignment gets: the page's own table, with the row of the parent of a single
// selected control carrying its drawable area - the content area of the parent, not its outer
// edge (design 9.8). A group is aligned on its own box, over the table as it stands.
function alignTable(table, selection) {
    if (selection.length !== 1) return table.rows;
    const row = table.absolute.get(selection[0]);
    if (row === undefined) return table.rows;
    const parentName = row.parent === '' ? '$root' : row.parent;
    const parent = table.absolute.get(parentName);
    if (parent === undefined) return table.rows;
    const area = drawableArea(parent);
    if (area === null) return table.rows;
    return table.rows.map((entry) => (entry.name === parentName
        ? { ...entry, x: area.x, y: area.y, w: area.w, h: area.h }
        : entry));
}

// ===========================================================================
// The two commands of a size are the page's own: every selected control gets the width, or the
// height, of the first control picked, and the selection must be of one parent.
function sameSize(action, table, selection) {
    const drawn = new Set(table.rows.map((row) => row.name));
    if (selection.some((name) => !drawn.has(name))) {
        return { rows: table.rows, reason: NOT_ON_CANVAS };
    }

    const first = table.absolute.get(selection[0]);
    if (first === undefined) return { rows: table.rows, reason: NOT_ON_CANVAS };
    const parent = parentKey(first.parent);
    for (const name of selection) {
        const row = table.absolute.get(name);
        if (row === undefined) return { rows: table.rows, reason: NOT_ON_CANVAS };
        if (parentKey(row.parent) !== parent) {
            return { rows: table.rows, reason: DIFFERENT_PARENTS };
        }
    }

    const size = first[action.size];
    const rows = table.rows.map((row) => (selection.includes(row.name)
        ? { ...row, [action.size]: size }
        : row));
    return { rows, reason: '' };
}

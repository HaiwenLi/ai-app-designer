// The session's edit and structural operations: applyOne and the whole application block -
// the draft folds, the addControl, rename, delete, reparent and reorder paths, their folds,
// and the pending-hold rules of design 7.6. These functions are the closures that
// createSession used to nest; they now take ONE explicit context parameter - the ctx object
// session.mjs builds once per session - which carries exactly what they read and write of the
// session's state (see the ctx block in session.mjs). The bodies are the closures' own, in
// the same order of statements. The pending-hold page words (the PENDING_*_WHY constants)
// live here, beside the holds that answer them. Imports stay one direction: core, and the
// pure helpers of sessionValues.mjs - never session.mjs.
import { rectsOf } from '../core/rectsOf.mjs';
import { controlRects } from '../core/controlRects.mjs';
import { makeOp, makeRenameControl, makeDeleteControl, makeReparentControl, makeReorderControl, positionText } from '../core/makeOp.mjs';
import { rebasedPosition } from '../core/place.mjs';
import { applyOps } from '../core/applyOps.mjs';
import { drawableAreaOf, drawableOriginOf } from '../core/drawable.mjs';
import { parseComponents } from '../core/parseComponents.mjs';
import { leavesPropertyAsOpened, openedValue, valueWritten, sameValue, renameAppTokens, callbackMethodOf } from './sessionValues.mjs';

// The page's words for an edit a pending structural op invalidates (design 7.6): a property
// edit on a control a pending delete holds refuses at the press, and a structural op pressed
// on a control another pending structural op holds refuses with the held op's word - one
// structural op per control, except a rename chain (the op is planned on the renamed model)
// and a reparent that replaces a reparent (the newest parent wins).
const PENDING_DELETE_WHY = '该控件在待定的删除中';
const PENDING_RENAME_WHY = '该控件在待定的重命名中';
const PENDING_REPARENT_WHY = '该控件在待定的移动中';
const PENDING_REORDER_WHY = '该控件在待定的排序中';

// One edit, applied as applyEdit applies it: the operation is planned on the file as opened,
// replayed over the pending records, and stored under the control's own key. The caller grows
// the version and announces the page - once for a call of applyEdits, whatever its number of
// edits. The answer carries the change the edit made - the value the property had and the
// value it has now - which is the step the history takes, and null when the edit changed
// nothing.
export function applyOne(ctx, edit) {
    if (ctx.opened() === null) return { ok: false, why: 'no file is open', change: null };
    if (edit === null || typeof edit !== 'object') {
        return { ok: false, why: 'the edit must be an object', change: null };
    }

    let arg = null;
    let valueText = '';
    let prop = '';
    if (edit.kind === 'setPosition') {
        prop = 'Position';
        arg = edit.value;
    } else if (edit.kind === 'setProperty') {
        if (typeof edit.prop !== 'string' || edit.prop === '') {
            return { ok: false, why: 'a setProperty edit must name the property', change: null };
        }
        prop = edit.prop;
        arg = edit.prop;
        valueText = edit.value;
    } else if (edit.kind === 'addCallback') {
        if (typeof edit.prop !== 'string' || edit.prop === '') {
            return { ok: false, why: 'an addCallback edit must name the callback property', change: null };
        }
        prop = edit.prop;
        arg = edit.prop;
        valueText = '';
    } else if (edit.kind === 'addControl') {
        return applyAddControl(ctx, edit);
    } else if (edit.kind === 'renameControl') {
        return applyRenameControl(ctx, edit);
    } else if (edit.kind === 'structural' || edit.kind === 'deleteControl'
            || edit.kind === 'reparentControl' || edit.kind === 'reorderControl') {
        return applyStructural(ctx, edit);
    } else {
        return {
            ok: false,
            why: `the edit kind ${String(edit.kind)} is not setPosition, setProperty or addCallback`,
            change: null,
        };
    }

    // THE DRAFT FOLD. An edit whose control is a component of a pending addControl
    // operation updates that operation instead of making a record of its own: the draft is
    // the operation, so a drag, a resize, a typed position, an inspector edit, an alignment
    // command, a distribute and an arrow nudge all land here, and no setPosition or
    // setProperty ever joins the pending list for a control the file does not hold yet.
    if (edit.kind === 'setPosition' || edit.kind === 'setProperty') {
        const draft = draftOf(ctx, edit.control);
        if (draft !== null) return foldIntoDraft(ctx, draft, edit, prop);
    }

    // THE STRUCTURAL FOLD RULES (design 7.6): an edit on a control a pending delete
    // holds refuses at the press, the way the callback guard refuses a draft. A Position
    // edit on a control a pending reparent holds folds into the op - the drag lands
    // re-expressed in the new parent's frame. A pending rename folds through
    // modelForPlanning (Task 2), a pending reorder through the replay's own anchor shift.
    if (edit.kind === 'setPosition' || edit.kind === 'setProperty' || edit.kind === 'addCallback') {
        if (pendingDeleteHolds(ctx, edit.control)) {
            return { ok: false, why: PENDING_DELETE_WHY, change: null };
        }
    }
    if (edit.kind === 'setPosition') {
        const heldBy = pendingReparentOf(ctx, edit.control);
        if (heldBy !== null) return foldIntoReparent(ctx, heldBy, edit, prop);
    }

    const key = `${edit.control}:${prop}`;

    if (edit.kind === 'addCallback' && edit.clearPending === true) {
        ctx.pending.delete(key);
        ctx.recordValues.delete(key);
        return { ok: true, why: '', change: null };
    }

    if (edit.kind === 'addCallback') {
        const existing = ctx.pending.get(key);
        if (existing !== undefined && existing.kind === 'addCallback') {
            return {
                ok: false,
                why: `${edit.control}.${edit.prop} is already queued as a new binding`,
                change: null,
            };
        }
    }

    // The value the property has now, before this edit: the pending record's, or the opened
    // model's when there was no record.
    const before = valueBefore(ctx, key, edit, prop);
    let after = valueWritten(edit, prop);

    // Always planned on the file as opened - except for a control a pending rename has
    // renamed: opened.model still holds the old name, so the operation is planned on the
    // renames-only replay, the model that knows the new name on the opened file's line
    // numbers (modelForPlanning). The rename precedes this record in the pending order,
    // and the replay re-lands the operation the same way.
    const [op, reason] = makeOp(modelForPlanning(ctx, edit.control), edit.kind, edit.control, arg, valueText);
    if (Array.isArray(op)) return { ok: false, why: reason, change: null };

    // Two splices of the same creation line cannot ride together: each op is planned from
    // the line as opened, so a second applied write would put the first edit back away.
    // The same property folds into its own record under its own key; a different paired
    // property of the same creation line refuses until the first edit is applied or
    // reverted. Line equality is the same-creation-line test - an assignment-backed edit
    // anchors on its own line, and no two records of one control share a line otherwise.
    if (edit.kind === 'setProperty') {
        for (const [heldKey, held] of ctx.pending) {
            if (heldKey === `${edit.control}:${prop}`) continue;
            if (held.kind !== 'setProperty' || held.control !== edit.control) continue;
            if (held.line === op.line) {
                return {
                    ok: false,
                    why: 'another pending edit splices the same creation line; apply or revert it first',
                    change: null,
                };
            }
        }
    }

    if (edit.kind === 'addCallback') {
        after = op.method;
    }

    const ops = [...ctx.pending.entries()].filter(([k]) => k !== key).map(([, r]) => r);
    ops.push(op);
    const [model, report] = applyOps(ctx.opened().model, ops);
    if (report.applied[ops.length - 1] !== true) {
        const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }

    if (edit.kind !== 'addCallback' && leavesPropertyAsOpened(modelForPlanning(ctx, edit.control), edit, prop)) {
        // The property's value is the planning model's again (INVARIANTS 4 - the renamed
        // model, when a pending rename holds the control's new name): there is nothing to save.
        ctx.pending.delete(key);
        ctx.recordValues.delete(key);
    } else {
        ctx.pending.set(key, op);
        ctx.recordValues.set(key, after);
    }

    const change = sameValue(before, after)
        ? null
        : { key, kind: edit.kind, control: edit.control, prop, before, after };
    return { ok: true, why: '', change };
}

// The pending addControl record whose components name CONTROL, or null. An addControl
// record lives under its own key (see pendingKeyOf), so the scan by component name is the
// one way to find the record a draft folds into.
function draftOf(ctx, control) {
    if (typeof control !== 'string' || control === '') return null;
    for (const op of ctx.pending.values()) {
        if (op === null || typeof op !== 'object' || op.kind !== 'addControl') continue;
        if (Array.isArray(op.components) && op.components.some((comp) => comp !== null
                && typeof comp === 'object' && comp.name === control)) {
            return op;
        }
    }
    return null;
}

// One edit of a draft, folded into the operation that creates it. The change the edit made
// is the step the history takes, so undo restores the draft's previous value through the
// same path; the operation itself never leaves the pending list here.
function foldIntoDraft(ctx, op, edit, prop) {
    const key = pendingKeyOf(op);
    if (edit.kind === 'setPosition') {
        if (op.components[0]?.name !== edit.control) {
            return {
                ok: false,
                why: `the control ${edit.control} is a child of a compound draft, so its Position cannot be edited`,
                change: null,
            };
        }
        if (!Array.isArray(edit.value) || edit.value.length !== 4
                || !edit.value.every((value) => typeof value === 'number' && Number.isFinite(value))) {
            return {
                ok: false,
                why: 'a position must be four numbers in the parent\'s frame',
                change: null,
            };
        }
        const before = op.position.slice();
        const after = [edit.value[0], edit.value[1], edit.value[2], edit.value[3]];
        if (sameValue(before, after)) return { ok: true, why: '', change: null };
        ctx.pending.set(key, { ...op, position: after });
        return { ok: true, why: '', change: { key, kind: edit.kind, control: edit.control, prop, before, after } };
    }

    // setProperty: the component's property list, in the inspector's row order - the value
    // a property of the list has is replaced, a new one joins at the end.
    if (typeof edit.value !== 'string') {
        return { ok: false, why: 'a property value must be text', change: null };
    }
    const components = op.components.map((comp) => ({
        ...comp,
        props: comp.props.map((row) => ({ ...row })),
    }));
    const comp = components.find((entry) => entry.name === edit.control);
    const existing = comp.props.find((row) => row.name === edit.prop);
    if (existing !== undefined && sameValue(existing.value, edit.value)) {
        return { ok: true, why: '', change: null };     // the value the draft already has
    }
    // THE EMPTY-VALUE RULE: a draft property edited to '' has its row LEAVE the draft's
    // props. The only producer of a bare '' is the undo of a new property's first edit
    // (the step's before is ''), and a row holding '' would save as `app.X.Prop = ;` -
    // invalid MATLAB the save's own syntax gate refuses, leaving the user stuck.
    if (edit.value === '') {
        if (existing === undefined) return { ok: true, why: '', change: null };
        comp.props = comp.props.filter((row) => row !== existing);
        ctx.pending.set(key, { ...op, components });
        return {
            ok: true,
            why: '',
            change: { key, kind: edit.kind, control: edit.control, prop, before: existing.value, after: '' },
        };
    }
    const before = existing === undefined ? '' : existing.value;
    if (existing === undefined) comp.props.push({ name: edit.prop, value: edit.value });
    else existing.value = edit.value;
    ctx.pending.set(key, { ...op, components });
    return { ok: true, why: '', change: { key, kind: edit.kind, control: edit.control, prop, before, after: edit.value } };
}

// A pending placement: the page plans the operation with makeAddControl and hands it over
// as an edit of its own kind, and the journal replay hands the same shape back. The record
// makes no step of the history - undo walks the edits of a draft, and Revert and the next
// save remove the draft itself - and it is replay-checked like any other record, so a name
// or a parent the file as it stands now refuses is refused here too.
function applyAddControl(ctx, edit) {
    const problem = addControlShapeProblem(edit);
    if (problem !== '') return { ok: false, why: problem, change: null };
    const op = {
        kind: 'addControl',
        parent: edit.parent,
        position: [edit.position[0], edit.position[1], edit.position[2], edit.position[3]],
        components: edit.components.map((comp) => ({
            name: comp.name,
            type: comp.type,
            variant: typeof comp.variant === 'string' ? comp.variant : '',
            props: comp.props.map((row) => ({ name: row.name, value: row.value })),
        })),
    };
    const key = pendingKeyOf(op);
    if (ctx.pending.has(key)) {
        return {
            ok: false,
            why: `${op.components[0].name} is already pending as a new control`,
            change: null,
        };
    }
    const ops = [...ctx.pending.values(), op];
    const [, report] = applyOps(ctx.opened().model, ops);
    if (report.applied[ops.length - 1] !== true) {
        const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }
    ctx.pending.set(key, op);
    return { ok: true, why: '', change: null };
}

// What an addControl edit misses, or '' when the shape is the one makeAddControl makes.
function addControlShapeProblem(edit) {
    const missing = 'the operation does not carry the fields makeAddControl makes';
    if (typeof edit.parent !== 'string') return missing;
    if (!Array.isArray(edit.position) || edit.position.length !== 4
            || !edit.position.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        return missing;
    }
    if (!Array.isArray(edit.components) || edit.components.length === 0) return missing;
    for (const comp of edit.components) {
        if (comp === null || typeof comp !== 'object'
                || typeof comp.name !== 'string' || comp.name === ''
                || typeof comp.type !== 'string' || comp.type === ''
                || !Array.isArray(comp.props)
                || !comp.props.every((row) => row !== null && typeof row === 'object'
                    && typeof row.name === 'string' && typeof row.value === 'string')) {
            return missing;
        }
    }
    return '';
}

// The pending record's key: the other kinds live under control:prop; an addControl record
// lives under the first component's name, which no other record can take - makeAddControl
// refuses a name the file or another pending record already has. A renameControl record
// lives under rename:<from>.
export function pendingKeyOf(op) {
    if (op !== null && typeof op === 'object' && op.kind === 'addControl'
            && Array.isArray(op.components) && op.components.length > 0
            && op.components[0] !== null && typeof op.components[0] === 'object'
            && typeof op.components[0].name === 'string') {
        return `addControl:${op.components[0].name}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'renameControl') {
        return `rename:${op.from}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'deleteControl'
            && Array.isArray(op.names) && op.names.length > 0) {
        return `delete:${op.names[0]}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'reparentControl'
            && typeof op.name === 'string') {
        return `reparent:${op.name}`;
    }
    if (op !== null && typeof op === 'object' && op.kind === 'reorderControl'
            && typeof op.name === 'string') {
        return `reorder:${op.name}`;
    }
    return `${op.control}:${op.prop}`;
}

// The model an operation on CONTROL is planned on: opened.model - unless a pending rename
// holds the name CONTROL as its `to`, for opened.model does not know the new name yet. In
// that case the operation is planned on the model the pending RENAMES replay to: a rename
// is an in-place rewrite (no line moves), so that model knows the new name while it keeps
// the opened file's line numbers, and a line planned on it is shifted once by the earlier
// line-moving operations of the full replay - never twice. Planning on current(), the model
// every pending operation replays to, double-shifts instead: its line numbers already count
// each pending insert and delete, and the replay applies those shifts again, so the
// expect check fails and the edit is refused (place a control, rename one, then edit the
// renamed control's text).
function modelForPlanning(ctx, control) {
    let renamed = false;
    const renames = [];
    for (const op of ctx.pending.values()) {
        if (op !== null && typeof op === 'object' && op.kind === 'renameControl') {
            renames.push(op);
            if (op.to === control) renamed = true;
        }
    }
    if (!renamed) return ctx.opened().model;
    const [replayed] = applyOps(ctx.opened().model, renames);
    return parseComponents(replayed.src);
}

// A pending rename: the page (and the journal replay) plans the operation with
// makeRenameControl and hands it over as an edit of its own kind. On success the op joins
// the pending set FIRST - before the records the migration re-keys - and every pending
// record keyed onto the old name is migrated onto the new one, so the replay (in the
// pending order) re-lands each record on the renamed control. The record makes no step of
// the history: a structural op is not undoable (design 3, D6), and the steps the history
// already held cannot be replayed across the rename, so the history is cleared - Revert is
// the out. The record is replay-checked like any other: the apply case re-runs the
// whole-word scan on the lines the replay holds.
export function applyRenameControl(ctx, edit) {
    if (ctx.opened() === null) return { ok: false, why: 'no file is open', change: null };
    if (typeof edit.from !== 'string' || edit.from === ''
            || typeof edit.to !== 'string' || edit.to === '') {
        return {
            ok: false,
            why: 'the operation does not carry the fields makeRenameControl makes',
            change: null,
        };
    }
    // the hold check is the delete trio (ruling C3): a pending delete, reparent OR reorder
    // of FROM refuses - the migration re-keys only records whose `control` is FROM, so a
    // reparent or a reorder record (keyed by `name`) would silently skip at the save's
    // replay. A pending rename of FROM stays allowed: the chain folds, the op is planned on
    // the renames-only replay (modelForPlanning), which knows the earlier rename's new
    // name on the opened file's line numbers.
    const holdWhy = pendingDeleteHolds(ctx, edit.from) ? PENDING_DELETE_WHY
        : pendingReparentOf(ctx, edit.from) !== null ? PENDING_REPARENT_WHY
        : pendingReorderOf(ctx, edit.from) !== null ? PENDING_REORDER_WHY
        : '';
    if (holdWhy !== '') return { ok: false, why: holdWhy, change: null };
    const [op, reason] = makeRenameControl(modelForPlanning(ctx, edit.from), edit.from, edit.to);
    if (op === null) return { ok: false, why: reason, change: null };

    // THE STORED ORDER FIRST (ruling C3): the migration and the insertion are built before
    // the trial, so the composition the trial validates is exactly the composition that is
    // stored - the rename before the non-rename records, the records re-keyed onto TO.
    const stored = renamePendingMap(ctx, edit.from, edit.to, op);
    const ops = [...stored.map.values()];
    const [, report] = applyOps(ctx.opened().model, ops);
    const failedIndex = report.applied.findIndex((ok) => ok !== true);
    if (failedIndex !== -1) {
        const skipped = report.skipped.find((entry) => entry.opIndex === failedIndex + 1);
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }

    // the trial passed: commit the stored composition and its record values
    for (const [oldKey, newKey] of stored.valueMoves) {
        if (ctx.recordValues.has(oldKey)) {
            const value = ctx.recordValues.get(oldKey);
            ctx.recordValues.delete(oldKey);
            ctx.recordValues.set(newKey, value);
        }
    }
    ctx.pending.clear();
    for (const [key, record] of stored.map) ctx.pending.set(key, record);

    // the pending set changed without the version growing yet (the caller grows it), so
    // the current model's version-keyed cache is stale within this batch - the canvas
    // and the commands read current() after this, and they must see the renamed model
    ctx.currentVersion = -1;
    ctx.undoStack.length = 0;
    ctx.redoStack.length = 0;
    // the selection follows the renamed control (ruling C3): every selected name that was
    // FROM stands as TO
    ctx.selection = ctx.selection.map((name) => (name === edit.from ? edit.to : name));
    return { ok: true, why: '', change: null };
}

// THE RENAME MIGRATION (design 7.3), built as a map the caller trials and then stores: the
// op stands FIRST - before the records the migration re-keys, the order the replay needs -
// and every pending record keyed onto the old name is re-keyed onto the new one - the
// record's control field and its anchored expect/text re-written with the same
// code-scoped, string-aware app.<from> rule the op applies (INVARIANTS 6) - so a replay
// (in the pending order, the rename first) re-lands the record on the renamed control, and
// pendingEdits() - what the journal stores - carries the record under the new name. The
// record values' key moves travel in valueMoves (old key -> new key) and are applied only
// after the trial passes, so a refused rename leaves the values as they were. A draft
// addControl record carries no control of its own and is left as it is (the page's fold
// rules are Task 5's).
function renamePendingMap(ctx, from, to, op) {
    const map = new Map();
    const valueMoves = [];
    const nextKey = pendingKeyOf(op);
    let inserted = false;
    // the op joins before the first record that is not a pending rename - the replay
    // re-lands the chain in order, the first rename's rewrite being what the second's
    // spans are found on, and the migrated records carry the new name already
    const insert = () => {
        if (!inserted) {
            let key = nextKey;
            let suffix = 2;
            while (map.has(key)) {
                key = `${nextKey}#${suffix}`;
                suffix += 1;
            }
            map.set(key, op);
            inserted = true;
        }
    };
    for (const [key, record] of ctx.pending) {
        const isOwn = record !== null && typeof record === 'object'
            && record.kind !== 'addControl' && record.kind !== 'renameControl'
            && record.control === from;
        if (!isOwn) {
            if (!(record !== null && typeof record === 'object'
                    && record.kind === 'renameControl')) insert();
            map.set(key, record);
            continue;
        }
        insert();
        const movedKey = `${to}:${record.prop}`;
        map.set(movedKey, {
            ...record,
            control: to,
            expect: renameAppTokens(record.expect, from, to),
            text: renameAppTokens(record.text, from, to),
        });
        if (ctx.recordValues.has(key)) valueMoves.push([key, movedKey]);
    }
    insert();
    return { map, valueMoves };
}

// ===========================================================================
// The pending structural op that holds NAME, or null/'' when none does. The fold rules
// of design 7.6 and the one-op-per-control rule read these: the delete whose set names
// NAME (a descendant included), the rename whose from it is, the reparent or the reorder
// whose name it is.
function pendingDeleteHolds(ctx, name) {
    if (typeof name !== 'string' || name === '') return false;
    for (const op of ctx.pending.values()) {
        if (op === null || typeof op !== 'object' || op.kind !== 'deleteControl') continue;
        if (Array.isArray(op.names) && op.names.includes(name)) return true;
    }
    return false;
}

function pendingRenameOf(ctx, name) {
    if (typeof name !== 'string' || name === '') return null;
    for (const op of ctx.pending.values()) {
        if (op !== null && typeof op === 'object' && op.kind === 'renameControl'
                && op.from === name) return op;
    }
    return null;
}

function pendingReparentOf(ctx, name) {
    if (typeof name !== 'string' || name === '') return null;
    for (const op of ctx.pending.values()) {
        if (op !== null && typeof op === 'object' && op.kind === 'reparentControl'
                && op.name === name) return op;
    }
    return null;
}

function pendingReorderOf(ctx, name) {
    if (typeof name !== 'string' || name === '') return null;
    for (const op of ctx.pending.values()) {
        if (op !== null && typeof op === 'object' && op.kind === 'reorderControl'
                && op.name === name) return op;
    }
    return null;
}

// The word for the pending structural op that holds NAME, or '' when none holds it. One
// structural op per control: a rename chain folds (the next op is planned on the renamed
// model) and a reparent replaces a reparent; every other combination refuses at the
// press, because the replay would skip the second op - the first rewrote or removed the
// lines and records it anchors on.
function structuralHoldWhy(ctx, name) {
    if (pendingDeleteHolds(ctx, name)) return PENDING_DELETE_WHY;
    if (pendingRenameOf(ctx, name) !== null) return PENDING_RENAME_WHY;
    if (pendingReparentOf(ctx, name) !== null) return PENDING_REPARENT_WHY;
    if (pendingReorderOf(ctx, name) !== null) return PENDING_REORDER_WHY;
    return '';
}

// ===========================================================================
// A pending structural op handed over as an edit: the page's own methods, and the
// journal's replay through applyEdits - the entry shape { kind: 'structural', op }
// beside the records, or the op's own kind, the way addControl and renameControl edits
// are the ops themselves. The caller grows the version and announces the page.
export function applyStructural(ctx, edit) {
    if (ctx.opened() === null) return { ok: false, why: 'no file is open', change: null };
    const op = edit.kind === 'structural' ? edit.op : edit;
    if (op === null || typeof op !== 'object') {
        return {
            ok: false,
            why: 'the operation does not carry the fields the structural planners make',
            change: null,
        };
    }
    if (op.kind === 'deleteControl') return applyDeleteControl(ctx, op);
    if (op.kind === 'reparentControl') return applyReparentControl(ctx, op);
    if (op.kind === 'reorderControl') return applyReorderControl(ctx, op);
    return {
        ok: false,
        why: 'the operation does not carry the fields the structural planners make',
        change: null,
    };
}

// ===========================================================================
// The delete at the press (design 7.2): planned with makeDeleteControl on the file as
// opened, replay-checked against the pending set, joined under `delete:<first name>`.
// The deleted set's pending records are dropped here (they cannot replay once the set's
// lines are gone), the history is cleared - a structural op is not undoable (design 3,
// D6) - and the set's names leave the selection. A draft of the named control cannot
// exist beside a delete: the placement op is cancelled instead.
export function applyDeleteControl(ctx, edit) {
    if (ctx.opened() === null) return { ok: false, why: 'no file is open', change: null };
    const names = Array.isArray(edit.names) ? edit.names : null;
    if (names === null) {
        return {
            ok: false,
            why: 'the delete must be given an array of the control names to delete',
            change: null,
        };
    }

    // a draft is cancelled alone: one name that a pending placement holds
    const drafts = names.filter((name) => draftOf(ctx, name) !== null);
    if (drafts.length === 1 && names.length === 1) return cancelDraftOf(ctx, drafts[0]);
    if (drafts.length > 0) return { ok: false, why: '草稿只能单独取消', change: null };

    for (const name of names) {
        const why = structuralHoldWhy(ctx, name);
        if (why !== '') return { ok: false, why, change: null };
    }

    const [op, reason] = makeDeleteControl(ctx.opened().model, names);
    if (op === null) return { ok: false, why: reason, change: null };

    for (const member of op.names) {
        const why = structuralHoldWhy(ctx, member);
        if (why !== '') return { ok: false, why, change: null };
    }

    const deletedSet = new Set(op.names);
    for (const record of ctx.pending.values()) {
        if (record !== null && typeof record === 'object'
                && record.kind === 'reparentControl'
                && typeof record.parent === 'string' && deletedSet.has(record.parent)) {
            return { ok: false, why: PENDING_REPARENT_WHY, change: null };
        }
    }

    const ops = [...ctx.pending.values(), op];
    const [, report] = applyOps(ctx.opened().model, ops);
    if (report.applied[ops.length - 1] !== true) {
        const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }

    // R11: the dropped set is the transitive closure - every descendant draft the deleted
    // records take with them - and it leaves the selection as well as the pending set.
    const dropped = dropRecordsOfSet(ctx, op.names);
    ctx.pending.set(pendingKeyOf(op), op);
    ctx.selection = ctx.selection.filter((name) => !dropped.has(name));
    ctx.undoStack.length = 0;
    ctx.redoStack.length = 0;
    ctx.currentVersion = -1;
    return { ok: true, why: '', change: null };
}

// Cancelling a draft's placement op (design 7.2): the op and its key go, the history with
// them (the draft's steps cannot replay without the draft), and the draft's names leave
// the selection. A draft stores no record values of its own.
function cancelDraftOf(ctx, name) {
    const draft = draftOf(ctx, name);
    if (draft === null) {
        return {
            ok: false,
            why: `the file does not create a control called ${name}, so no operation can name it`,
            change: null,
        };
    }
    const names = draft.components.map((comp) => comp.name);
    ctx.pending.delete(pendingKeyOf(draft));
    const dropped = dropRecordsOfSet(ctx, names);
    ctx.undoStack.length = 0;
    ctx.redoStack.length = 0;
    ctx.selection = ctx.selection.filter((entry) => !dropped.has(entry));
    ctx.currentVersion = -1;
    return { ok: true, why: '', change: null };
}

// The pending records the deleted set takes with it (design 7.2): a property record whose
// control is in the set, a rename/reparent/reorder op that names a set member, and a draft
// whose parent is in the set - none of them can replay once the set is gone. The fixed-point
// closure takes the drafts of dropped drafts too (a nested draft's parent is a name the
// closure itself added). Answers the whole dropped-name set, the caller's selection filter.
function dropRecordsOfSet(ctx, set) {
    const inSet = new Set(set);
    let grew = true;
    while (grew) {
        grew = false;
        for (const [, record] of ctx.pending) {
            if (record !== null && typeof record === 'object'
                    && record.kind === 'addControl' && inSet.has(record.parent)) {
                for (const comp of record.components) {
                    if (!inSet.has(comp.name)) {
                        inSet.add(comp.name);
                        grew = true;
                    }
                }
            }
        }
    }
    for (const [key, record] of [...ctx.pending]) {
        let drop = false;
        if (record !== null && typeof record === 'object') {
            if (record.kind === 'addControl') drop = inSet.has(record.parent);
            else if (record.kind === 'renameControl') drop = inSet.has(record.from);
            else if (record.kind === 'reparentControl' || record.kind === 'reorderControl') {
                drop = inSet.has(record.name);
            } else if (record.kind !== 'deleteControl') drop = inSet.has(record.control);
        }
        if (drop) {
            ctx.pending.delete(key);
            ctx.recordValues.delete(key);
        }
    }
    return inSet;
}

// ===========================================================================
// The reparent at the press (design 7.4): planned with makeReparentControl on the file
// as opened, replay-checked, joined under `reparent:<name>` - a further reparent of the
// same control replaces the pending one (the newest parent wins). The parent is '' or
// '$root' for the figure; the op carries ''. A reparent of a DRAFT folds into its
// placement op. A Position record the control already carries migrates behind the op,
// re-expressed into the new parent's frame - from the frame it was last expressed in
// (the opened parent's, or the replaced op's target when it is being replaced) - and the
// refusal leaves the pending set and its values as they were.
export function applyReparentControl(ctx, edit) {
    if (ctx.opened() === null) return { ok: false, why: 'no file is open', change: null };
    if (typeof edit.name !== 'string' || edit.name === '' || typeof edit.parent !== 'string') {
        return {
            ok: false,
            why: 'the operation does not carry the fields makeReparentControl makes',
            change: null,
        };
    }
    const name = edit.name;
    const parent = edit.parent === '$root' ? '' : edit.parent;

    // one structural op per control: delete/rename/reorder held refuse, a reparent held
    // is replaced by this one below
    const held = pendingDeleteHolds(ctx, name) || pendingRenameOf(ctx, name) !== null
        || pendingReorderOf(ctx, name) !== null;
    if (held) return { ok: false, why: structuralHoldWhy(ctx, name), change: null };

    // THE DRAFT FOLD (design 7.4): the draft's parent and position change in place
    const draft = draftOf(ctx, name);
    if (draft !== null) return foldReparentIntoDraft(ctx, draft, parent, edit.name);

    const [op, reason] = makeReparentControl(ctx.opened().model, name, parent);
    if (op === null) return { ok: false, why: reason, change: null };

    // A Position record the control already carries migrates behind the op: the op
    // rewrites the Position line, so the record re-anchors on the line the op writes.
    // The record's value stands in the frame it was last expressed in: the opened
    // parent's for a plain record, the REPLACED reparent's target for one that op has
    // already migrated or folded (a record under this key exists beside a pending
    // reparent only once that op expressed it in its target's frame).
    const key = `${name}:Position`;
    const replaced = pendingReparentOf(ctx, name);
    const existing = ctx.pending.get(key);
    let record = null;
    let migratedValue = null;
    if (existing !== undefined && existing.kind === 'setPosition') {
        const source = ctx.recordValues.has(key)
            ? ctx.recordValues.get(key)
            : openedValue(ctx.opened().model, { control: name }, 'Position');
        const built = buildReparentFoldRecord(ctx, op, source, false,
            replaced === null ? undefined : replaced.parent);
        if (built.ok !== true) return { ok: false, why: built.why, change: null };
        record = built.record;
        migratedValue = built.value;
    }

    // The trial replays the NEW op in the pending set's place: the replaced reparent op
    // (this op's key) and the migrating record leave the composition, so the new op is
    // planned against the lines the replaced op has not rewritten yet. The commit below
    // writes the same order the trial reads: the other records, the new op, the record.
    const ops = reparentTrialOps(ctx, pendingKeyOf(op), key, op, record);
    const [, report] = applyOps(ctx.opened().model, ops);
    const opIndex = ops.length - (record === null ? 1 : 2);
    if (report.applied[opIndex] !== true
            || (record !== null && report.applied[ops.length - 1] !== true)) {
        const skipped = report.skipped.find((entry) => entry.opIndex === opIndex + 1)
            ?? report.skipped.find((entry) => entry.opIndex === ops.length)
            ?? report.skipped[0];
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }

    // the record's numbers and its bookkeeping agree in the new parent's frame
    commitReparentOps(ctx, pendingKeyOf(op), key, op, record);
    if (record !== null) ctx.recordValues.set(key, migratedValue);
    ctx.undoStack.length = 0;
    ctx.redoStack.length = 0;
    ctx.currentVersion = -1;
    return { ok: true, why: '', change: null };
}

// The ops the replacement's trial replays: the pending records in their order, without
// the replaced reparent op (its key is this op's) and without the record the migration
// re-anchors (only when there is one to migrate), then the new op and the migrated record.
function reparentTrialOps(ctx, opKey, recordKey, op, record) {
    const ops = [];
    for (const [pendingKey, pendingOp] of ctx.pending) {
        if (pendingKey === opKey) continue;
        if (record !== null && pendingKey === recordKey) continue;
        ops.push(pendingOp);
    }
    ops.push(op);
    if (record !== null) ops.push(record);
    return ops;
}

// The commit of a successful replacement: the pending set in the order the trial replayed,
// the new op under the replaced op's key and the migrated record under its own. The record's
// value is the caller's (it stands in the new frame); a plain replacement leaves it alone.
function commitReparentOps(ctx, opKey, recordKey, op, record) {
    const migrated = new Map();
    for (const [pendingKey, pendingOp] of ctx.pending) {
        if (pendingKey === opKey) continue;
        if (record !== null && pendingKey === recordKey) continue;
        migrated.set(pendingKey, pendingOp);
    }
    migrated.set(opKey, op);
    if (record !== null) migrated.set(recordKey, record);
    ctx.pending.clear();
    for (const [pendingKey, pendingOp] of migrated) ctx.pending.set(pendingKey, pendingOp);
}

// A reparent of a DRAFT folds into its placement op (design 7.4): the op's parent and
// position change in place, the position re-expressed into the new parent's drawable
// frame - the same frames the rebase of a placed control reads. Not undoable, like the
// structural op it stands for.
function foldReparentIntoDraft(ctx, draft, parent, name = draft.components[0]?.name) {
    if (draft.components[0]?.name !== name) {
        return {
            ok: false,
            why: `the control ${name} is a child of a compound draft, so it cannot be reparented`,
            change: null,
        };
    }
    if (parent !== '' && pendingDeleteHolds(ctx, parent)) {
        return { ok: false, why: PENDING_DELETE_WHY, change: null };
    }
    if (parent !== '' && !ctx.opened().model.controls.some((entry) => entry.name === parent)) {
        return {
            ok: false,
            why: `the file has no control ${parent} to place the control in`,
            change: null,
        };
    }
    // THE DRAWABLE-AREA REFUSAL (INVARIANTS 1, ruling C5): a parent with no drawable area
    // would answer a silent [0, 0] origin below - the re-expression would move the draft to
    // the app root's corner - so the fold refuses here, where the opened path's planner
    // (makeReparentControl) refuses, with the planner's own sentence.
    if (parent !== '') {
        const rows = controlRects(rectsOf(ctx.opened().model));
        const parentRow = rows.find((entry) => entry.name === parent);
        if (drawableAreaOf(parentRow) === null) {
            return {
                ok: false,
                why: `the parent ${parent} is not a container that positions its children by `
                    + 'pixels, so the reparent is refused',
                change: null,
            };
        }
    }
    const ownParent = draft.parent === '$root' ? '' : draft.parent;
    const liveModel = ctx.current() ?? ctx.opened().model;
    const [oldX, oldY] = originOfParent(liveModel, ownParent);
    const [newX, newY] = originOfParent(liveModel, parent);
    ctx.pending.set(pendingKeyOf(draft), {
        ...draft,
        parent,
        position: [
            (oldX + draft.position[0]) - newX,
            (oldY + draft.position[1]) - newY,
            draft.position[2],
            draft.position[3],
        ],
    });
    ctx.undoStack.length = 0;
    ctx.redoStack.length = 0;
    ctx.currentVersion = -1;
    return { ok: true, why: '', change: null };
}

// ===========================================================================
// The reorder at the press (design 7.5): planned with makeReorderControl - the boundary
// refusals are its own, the words the layer buttons say (Task 6) - replay-checked, and
// joined under `reorder:<name>`. One per control: the op is content-anchored at every
// apply, and the second one's neighbour would be read from the records' order, which the
// first one has already left behind.
export function applyReorderControl(ctx, edit) {
    if (ctx.opened() === null) return { ok: false, why: 'no file is open', change: null };
    if (typeof edit.name !== 'string' || edit.name === ''
            || (edit.direction !== 'forward' && edit.direction !== 'backward')) {
        return {
            ok: false,
            why: 'the operation does not carry the fields makeReorderControl makes',
            change: null,
        };
    }
    const why = structuralHoldWhy(ctx, edit.name);
    if (why !== '') return { ok: false, why, change: null };

    const [op, reason] = makeReorderControl(ctx.opened().model, edit.name, edit.direction);
    if (op === null) return { ok: false, why: reason, change: null };

    const ops = [...ctx.pending.values(), op];
    const [, report] = applyOps(ctx.opened().model, ops);
    if (report.applied[ops.length - 1] !== true) {
        const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }

    ctx.pending.set(pendingKeyOf(op), op);
    ctx.undoStack.length = 0;
    ctx.redoStack.length = 0;
    ctx.currentVersion = -1;
    return { ok: true, why: '', change: null };
}

// ===========================================================================
// The Position record a pending reparent folds a drag into: the record anchors on the
// line THE OP WRITES (the opened Position line carrying the rebase's numbers), and its
// text writes VALUE. ALREADY_IN_NEW_FRAME marks the fold of an edit pressed while the
// reparent is pending - filePositionOf converted it through the current layout, so the
// value stands in the NEW parent's frame and lands as it is (review-fixes ruling 2).
// Otherwise the value stands in the frame SOURCE_PARENT names: the replaced reparent's
// target for a record that op already expressed there, or - without SOURCE_PARENT - the
// opened parent's frame, the frame every drag produced and every undo wrote back there.
// The answer carries VALUE re-expressed in the new parent's frame (the same numbers the
// record's text writes), so the caller's recordValues agree with the record.
function buildReparentFoldRecord(ctx, op, value, alreadyInNewFrame, sourceParent) {
    if (!Array.isArray(value) || value.length !== 4
            || !value.every((number) => typeof number === 'number' && Number.isFinite(number))) {
        return { ok: false, why: 'a position must be four numbers in the parent\'s frame' };
    }
    const [rebased, reason] = rebasedPosition(ctx.opened().model, op.name, op.parent);
    if (rebased === null) return { ok: false, why: reason };

    const control = ctx.opened().model.controls.find((entry) => entry.name === op.name);
    const line = Math.max(...control.props
        .filter((prop) => prop.name === 'Position')
        .map((prop) => prop.line));
    const openedText = ctx.opened().model.lines[line - 1];
    const pattern = positionLinePattern(op.name);
    // A no-op rebase (the file's Position already stands in the new parent's frame) leaves
    // the rewritten line equal to `openedText` - that is legal, not a missing Position
    // line. Refuse only when the pattern does not match the line at all (absent or not of
    // the shape the rewrite can hold).
    if (!pattern.test(openedText)) {
        return { ok: false, why: `the control ${op.name} has no Position line` };
    }
    const expect = openedText.replace(pattern, `$1${positionText(rebased)}$2`);

    let moved;
    if (alreadyInNewFrame) {
        moved = value.slice();
    } else {
        // the record's value, through the frame it stands in, into the new parent's frame
        const ownParent = typeof sourceParent === 'string'
            ? sourceParent
            : (control.parent === '$root' ? '' : control.parent);
        moved = positionBetweenFrames(ctx.opened().model, ownParent, op.parent, value);
    }
    return {
        ok: true,
        record: {
            kind: 'setPosition',
            control: op.name,
            prop: 'Position',
            line,
            expect,
            text: openedText.replace(pattern, `$1${positionText(moved)}$2`),
        },
        value: moved,
    };
}

// One Position edit on a control a pending reparent holds (design 7.6's fold): the
// record folds into the op - re-anchored on the line the op writes, the edit's value
// kept as it stands, already in the new parent's frame (filePositionOf converted it
// through the current layout; review-fixes ruling 2) - so the replay lands the drag
// there. A drag back onto the opened position removes the record: the reparent alone
// stands - and the edit still answers the change it made, so the step stays undoable.
// The record joins at the end of the pending order, behind the op it folds into.
// The as-opened comparison and the step's before-value both stand in the pending op's
// parent's frame: the opened value is rebased there first (the edit's value already
// stands there), so the snap-back fires at the true physical spot and the undo of a
// folded drag writes numbers the record's line can hold.
function foldIntoReparent(ctx, op, edit, prop) {
    const key = `${op.name}:Position`;
    const built = buildReparentFoldRecord(ctx, op, edit.value, true);
    if (built.ok !== true) return { ok: false, why: built.why, change: null };

    const trial = [...ctx.pending.entries()]
        .filter(([existingKey]) => existingKey !== key)
        .map(([, record]) => record);
    trial.push(built.record);
    const [, report] = applyOps(ctx.opened().model, trial);
    if (report.applied[trial.length - 1] !== true) {
        const skipped = report.skipped.find((entry) => entry.opIndex === trial.length);
        return {
            ok: false,
            why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
            change: null,
        };
    }

    const openedHere = openedPositionInParentFrame(ctx, op);
    const before = ctx.recordValues.has(key)
        ? ctx.recordValues.get(key)
        : openedHere;
    const after = valueWritten(edit, prop);
    const change = sameValue(before, after)
        ? null
        : { key, kind: 'setPosition', control: edit.control, prop, before, after };
    ctx.pending.delete(key);
    if (sameValue(openedHere, after)) {
        ctx.recordValues.delete(key);
        return { ok: true, why: '', change };
    }
    ctx.pending.set(key, built.record);
    ctx.recordValues.set(key, after);
    return { ok: true, why: '', change };
}

// The opened Position of OP's control re-expressed in the pending op's parent's frame -
// the edit's frame at the fold (filePositionOf converted the drag through the current
// layout). null when the opened model holds no Position for the control.
function openedPositionInParentFrame(ctx, op) {
    const model = ctx.opened().model;
    const control = model.controls.find((entry) => entry.name === op.name);
    if (control === undefined) return null;
    const opened = openedValue(model, { control: op.name }, 'Position');
    if (opened === null) return null;
    const ownParent = control.parent === '$root' ? '' : control.parent;
    return positionBetweenFrames(model, ownParent, op.parent, opened);
}

// VALUE (a [x y w h] Position) re-expressed from the drawable frame of FROM_PARENT into
// the drawable frame of TO_PARENT - the same through-the-root arithmetic rebasedPosition
// states, with the four numbers' size carried through unchanged.
function positionBetweenFrames(model, fromParent, toParent, value) {
    const [oldX, oldY] = originOfParent(model, fromParent);
    const [newX, newY] = originOfParent(model, toParent);
    return [
        (oldX + value[0]) - newX,
        (oldY + value[1]) - newY,
        value[2],
        value[3],
    ];
}

// The rewrite pattern of a control's Position line - the shape applyOps's reparentControl
// case matches - so the fold-record's expect is the line the op will have written.
function positionLinePattern(name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(
        `^([ \\t]*app\\.${escaped}\\.Position[ \\t]*=[ \\t]*)\\[[^\\]]*\\]([ \\t]*;?.*)$`);
}

// The drawable origin [x, y] of a parent in absolute pixels - drawableOriginOf of the
// '$root' row for the figure, [0, 0] when the table holds no row - the same table
// rebasedPosition re-expresses a Position through.
function originOfParent(model, parentName) {
    const rows = controlRects(rectsOf(model));
    const row = parentName === '' || parentName === '$root'
        ? rows.find((entry) => entry.name === '$root')
        : rows.find((entry) => entry.name === parentName);
    return drawableOriginOf(row);
}

// The value a property has now, before an edit: the pending record's, or the planning
// model's when there was no record - the model the operation is planned on (the renamed
// one, when a pending rename holds the control's new name).
function valueBefore(ctx, key, edit, prop) {
    if (ctx.recordValues.has(key)) return ctx.recordValues.get(key);
    const model = modelForPlanning(ctx, edit.control);
    if (edit.kind === 'addCallback') {
        const control = model.controls.find((entry) => entry.name === edit.control);
        if (control === undefined) return '';
        return callbackMethodOf(control, prop);
    }
    return openedValue(model, edit, prop);
}

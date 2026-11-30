// The page's session (Task 12, extended by Tasks 13 and 14): one opened app, its bytes read by
// the pure reader, its model parsed by the pure parser, the edits made since it was opened, and
// the placement of every control on the canvas computed once per version by the pure core.
import { readAppSource } from '../core/readAppSource.mjs';
import { parseComponents } from '../core/parseComponents.mjs';
import { rectsOf, positionOf, literalOf, numbersOf, numberPropOf, sizeList, assignedValueText } from '../core/rectsOf.mjs';
import { solveGrid } from '../core/grid.mjs';
import { controlRects } from '../core/controlRects.mjs';
import { makeOp, makeRenameControl, makeDeleteControl, makeReparentControl, makeReorderControl, positionText } from '../core/makeOp.mjs';
import { rebasedPosition } from '../core/place.mjs';
import { applyOps } from '../core/applyOps.mjs';
import { validateSave } from '../core/validateSave.mjs';
import { serializeModel } from '../core/serializeModel.mjs';
import { sourceBytes } from '../core/readAppSource.mjs';
import { diffLines } from '../core/diffLines.mjs';
import { METRICS } from '../core/metrics.mjs';
import { drawableOriginOf } from '../core/drawable.mjs';
import { fittingStep } from './zoom.mjs';

// The page's words for an edit a pending structural op invalidates (design 7.6): a property
// edit on a control a pending delete holds refuses at the press, and a structural op pressed
// on a control another pending structural op holds refuses with the held op's word - one
// structural op per control, except a rename chain (the op is planned on the renamed model)
// and a reparent that replaces a reparent (the newest parent wins).
const PENDING_DELETE_WHY = '该控件在待定的删除中';
const PENDING_RENAME_WHY = '该控件在待定的重命名中';
const PENDING_REPARENT_WHY = '该控件在待定的移动中';
const PENDING_REORDER_WHY = '该控件在待定的排序中';

/**
 * SESSION = createSession() answers the page's session:
 *
 *   opened          { id, name, path, sha256, bytes, source, model } of the open file, or null.
 *                   bytes is the Uint8Array the reader decoded; source is readAppSource's
 *                   Source; model is parseComponents' Model; path is the absolute path the
 *                   server's open answer carried, or null when the caller gave none (the tests
 *                   of session.mjs in Node do). The model is never changed: every
 *                   edit is replayed on it, and opened.model is what an operation is anchored on.
 *   version         a number that grows by one each time the MODEL changes (an open, an edit, a
 *                   save)
 *   pending         Map<string, Op>, one record per edit made since the file was opened: the
 *                   other kinds under `${control}:${prop}`, an addControl record under
 *                   `addControl:<first component's name>`, a renameControl record under
 *                   `rename:<from>` - the latest value of each property
 *                   only, and the operation of each draft the page placed. dirty is pending
 *                   being non-empty.
 *   selection       string[], the names of the selected controls; the last is the primary. A
 *                   change of selection is announced with subscribe but does not grow version.
 *   open(file, { viewWidth, viewHeight } = {})
 *                   reads file.bytes (a Uint8Array, or the server's base64 text) with
 *                   readAppSource under file.name, parses it with parseComponents, keeps the
 *                   result as opened - with file.path as opened.path when it is a non-empty
 *                   string, else null - shows no control selected and no edit pending, and
 *                   answers it. With VIEWWIDTH and VIEWHEIGHT - the canvas's client size less the margin
 *                   the sizer keeps above the app root and to its left - the zoom becomes the
 *                   fitting step of the app root in that view (zoom.mjs); without them it is 1.
 *                   The reader's and parser's errors are thrown unchanged, and opened and
 *                   version stay as they were.
 *   subscribe(fn)   calls fn(session) after every change (an open, an edit, a selection);
 *                   answers a function that stops it.
 *   setZoom(zoom)   the zoom of the canvas, for the eye alone (design 9.4): the model did not
 *                   change, so the version does not grow - the change is announced with
 *                   subscribe alone, and whatever caches by version keeps its cache. A zoom
 *                   already held is left alone: nothing is announced and nothing is redrawn.
 *   current()       the model as the edits have left it: applyOps(opened.model,
 *                   [...pending.values()])[0]'s text, read again with parseComponents. The replay
 *                   rewrites the lines and leaves the reader's records as the file was opened
 *                   (applyOps' doc block), so only a parse of the edited text gives an edited
 *                   Position or value and the page must show the edited model (design 9.10). It is
 *                   computed once per version and answered from the cache after that. Never null
 *                   while opened is not null.
 *   pendingEdits()  the pending records as the edits that would make them again: one
 *                   { kind, control, prop, value } per record, in the records' order - an edit
 *                   applyEdit takes as it is, the value being the record's (the Position's four
 *                   numbers, the text of a property, the method name of a new binding). The
 *                   journal stores this list (design 9.10), and a replay applies it through
 *                   applyEdits, the same path an edit of the page takes.
 *   applyEdit(edit)  { ok: true } | { ok: false, why: string }.
 *                   edit is { kind: 'setPosition', control, value: [x y w h] },
 *                   { kind: 'setProperty', control, prop, value: string },
 *                   { kind: 'addCallback', control, prop }, or the addControl op the page's
 *                   place gesture planned: { kind: 'addControl', parent, position, components }.
 *                   A setPosition or a setProperty whose control is a component of a pending
 *                   addControl op folds into that op - the op's position, or the component's
 *                   property list in the inspector's row order - and makes no record of its
 *                   own; the fold is one step of the history. An addCallback on such a draft
 *                   is refused by the inspector before it reaches here, and the ordinary path
 *                   refuses it too, for the file holds no such control. The addControl op
 *                   makes no step of the history: Revert and the next save remove the draft.
 *                   The operation comes from makeOp(opened.model, ...) and is always replayed on
 *                   opened.model, never on current(): v1 anchors an operation on the text its line
 *                   holds in the model it was made from (op.expect), so an operation made from the
 *                   edited model would be skipped at the replay. The record's key is
 *                   `${control}:${prop}`, and the prop of a position is 'Position'. An edit that
 *                   leaves the property as the opened model has it removes the record instead of
 *                   storing one: the values are compared, not the text of the line, so a drag
 *                   back over a position the file wrote with two spaces is no edit at all. A
 *                   replay that skips the operation is answered { ok: false, why } and changes
 *                   nothing.
 *                   A position's value is [x y w h] in the parent's frame, as the file has it.
 *   applyEdits(edits) { ok: true } | { ok: false, why: string }.
 *                   EDITS is a list of edits of the kind applyEdit takes. They are applied in
 *                   their order, as applyEdit would apply them each, and the first refusal is the
 *                   answer: the edits before it stay, the ones after it are not applied. One
 *                   call is one step: the page is announced once and the version grows by one,
 *                   whatever the number of edits - so a command that moves three controls is one
 *                   redraw and one step of the history (Task 22). A call that applies no edit at
 *                   all announces nothing and grows no version.
 *   undo()          { ok: true } | { ok: false, why: string }.
 *                   The last step of the history is taken back: every edit of the step is set
 *                   back to the value the property had before the edit, through the path
 *                   applyEdit takes. The step moves to the redo stack and no step is made.
 *                   Nothing to undo is answered { ok: false, why }.
 *   redo()          { ok: true } | { ok: false, why: string }.
 *                   A step that was taken back is made again: every edit of the step is set to
 *                   the value the edit wrote. The step moves to the undo stack and no step is
 *                   made. Nothing to redo is answered { ok: false, why }.
 *   revert()        every record is thrown away, and the history with them: the file is shown as
 *                   it was opened, and there is nothing to undo or to redo.
 *   reapplyReload(file, { viewWidth, viewHeight } = {})
 *                   the file on disk changed while edits are pending: FILE is the server's open
 *                   answer with the new bytes and sha256. The pending records are replayed on the
 *                   text just read with applyOps; records whose anchored line no longer matches
 *                   expect are dropped. The answer is { skipped: string[] } with one Chinese
 *                   sentence per dropped record. opened becomes the disk text; kept records stay
 *                   in pending; the selection and the history are cleared; the zoom is refit.
 *   renameControl(from, to)
 *                   { ok: true } | { ok: false, why: string }. The rename is planned with
 *                   makeRenameControl at the press - a refusal answers the why and leaves
 *                   nothing pending - and the op joins the pending set under `rename:<from>`,
 *                   FIRST in the pending order, so every replay applies it before the records
 *                   it renames. THE MIGRATION (design 7.3): every pending record keyed
 *                   `from:<prop>` is re-keyed onto `to:<prop>` - the record's control and its
 *                   anchored expect/text re-written with the same whole-word app.<from> rule
 *                   the op applies - so the replay re-lands each record on the renamed
 *                   control, and pendingEdits() (what the journal stores) carries the rename
 *                   entry followed by the re-keyed records. A structural op is not undoable
 *                   (design 3, D6): the history is cleared, Revert is the out, and the method
 *                   makes no step of its own.
 *   deleteControl(names)
 *                   { ok: true } | { ok: false, why: string }. The delete of the controls
 *                   NAMES (a container's descendants join the set) is planned with
 *                   makeDeleteControl at the press and joins the pending set under
 *                   `delete:<first name>`; the deleted set's pending records are dropped, the
 *                   names leave the selection, the history is cleared. A delete of a draft
 *                   cancels the draft's placement op instead (design 7.2).
 *   reparentControl(name, parent)
 *                   { ok: true } | { ok: false, why: string }. The reparent of NAME onto
 *                   PARENT - '' or '$root' for the figure, else a control that positions its
 *                   children by pixels - is planned with makeReparentControl at the press and
 *                   joins the pending set under `reparent:<name>`; a further reparent replaces
 *                   the pending one. The Position is computed at the apply (the rebase of
 *                   design 7.4); a Position record the control already carries folds behind
 *                   the op, so a drag lands re-expressed in the new parent's frame. A draft's
 *                   reparent folds into its placement op.
 *   reorderControl(name, direction)
 *                   { ok: true } | { ok: false, why: string }. The reorder of NAME -
 *                   direction 'forward' or 'backward' - is planned with makeReorderControl at
 *                   the press and joins the pending set under `reorder:<name>`, one per
 *                   control. The boundary refusals are the planner's. The history is cleared
 *                   with every structural op: not undoable (design 3, D6).
 *   THE HISTORY. A step is made by applyEdit and by applyEdits - one call is one step, so a drag
 *                   of three controls, an alignment and a resize are each one step:
 *                     { edits: [{ key, kind, control, prop, before, after }] }
 *                   before is the value the property had - the pending record's, or the opened
 *                   model's when there was no record - and after is the value written; both are
 *                   concrete values, never null. A new step empties the redo stack. An edit that
 *                   is refused, and an edit that changes nothing, make no step. A value the
 *                   opened model cannot read - a Position that does not hold four numbers -
 *                   leaves the edit out of the history: there is no value to write back.
 *                   undo sets every edit of the last step back to its before, and redo sets
 *                   after, through the path applyEdit takes: the operation is made from
 *                   opened.model, and a value the opened model already has removes the record
 *                   (the rule of Task 14). Neither pushes a step: the step moves from one stack
 *                   to the other.
 *                   markSaved forgets the records and KEEPS the history - its steps hold values,
 *                   not operations. An undo after a save therefore writes a value the saved file
 *                   no longer has, which is a new record to be saved again (design 9.10).
 *                   open() clears the history, the records, the selection and saveTime; until
 *                   now it left the time of the last save standing.
 *   async planSave(diskSha256)
 *                   the save as it would be, computed without writing anything: a Plan, plain
 *                   object with ok, problems, changes and bytes.
 *                     problems  string[], everything wrong with the save, in the order of the
 *                               checks. The first is the disk: when DISKSHA256 - the hash stat
 *                               answered - is not the hash of the file as opened (or as last
 *                               saved), 「文件在磁盘上已更改，请先重新加载」, before the five
 *                               checks of validateSave over opened.model, the pending operations
 *                               and opened.bytes (which the disk was just proven to equal). A
 *                               validateSave problem reads '第 <line> 行：<message>' when it has a
 *                               line.
 *                     changes   Change[], the differing lines from the text as opened to the text
 *                               as edited, found with diffLines: { line, kind, old, new }, kind
 *                               'changed' or 'added' (an inserted line), old and new the exact
 *                               line texts.
 *                     ok        true when problems is empty.
 *                     bytes     the bytes of the new file (sourceBytes of the current model's
 *                               source), or null when there is a problem.
 *                     notes     string[], the clauses the save report says beside the
 *                               changes - while a rename stands in the pending set, the
 *                               sentence of design 7.3: the callback methods' names kept
 *                               theirs.
 *   markSaved(bytes, sha256, time)
 *                   the file was saved: BYTES is read again as the opened file, through
 *                   readAppSource and parseComponents, and becomes opened (with sha256), so what
 *                   the page holds as opened is what is on disk now. The pending records are
 *                   forgotten, the selection is kept, the saveTime is TIME's clock, and the
 *                   version grows by one. A reader or parser error is thrown unchanged, and
 *                   nothing changes.
 *   select(names)   replaces the selection with NAMES (string[]) and announces it; a selection
 *                   that is already exactly NAMES is left alone.
 *   toggle(name)    the one rule of a click with Ctrl or Shift: NAME out of the selection comes
 *                   in at its end, which makes it the primary; a name in it goes out; the others
 *                   keep their order. It announces through subscribe, does not grow version, and
 *                   answers the selection.
 *   showTab(group, tab)
 *                   the tab TAB of the tab group GROUP is the one the page draws (design 9.4).
 *                   The pick is kept per group, for the eye alone: the model did not change, so
 *                   the version does not grow and nothing of a pick is ever saved - the change
 *                   is announced with subscribe alone, and the placement is computed again at
 *                   the next state(). A pick that is already the one held announces nothing.
 *                   open(file) forgets every pick; markSaved keeps them. A group the owner has
 *                   not picked keeps the tab its literal SelectedTab names, else its first, as
 *                   until now.
 *   state()         { id, name, version, dirty, selection, zoom, saveTime, canUndo, canRedo,
 *                   root, controls, diagnostics } - the part of the page's state the session alone
 *                   knows. dirty is pending being non-empty, selection a copy of selection, zoom
 *                   a number of ZOOM_STEPS - 1 until a file is opened, the fitting step of the
 *                   canvas at open, what setZoom last set after - saveTime the clock of the last
 *                   save as 'HH:MM:SS' or null. canUndo says that the history holds a step to
 *                   take back, canRedo that it holds one to make again.
 *                   root, controls and diagnostics are the placement of current(), computed once
 *                   per version, so an edit's new positions are in them, and once more when the
 *                   tab a group shows changes (showTab).
 *                   root is the app root as [w, h], [] when the file has no uifigure.
 *                   controls is one entry per control of the model, in file order:
 *                     { name, type, parent, rect, onCanvas, placedByGrid, visible }.
 *                   rect is the control's absolute rectangle in file pixels ([x y w h], y up
 *                   from the app root's bottom), or null when the control cannot be placed:
 *                   it has no literal Position (a uitab and a uigridlayout are excepted - the
 *                   tab's and the grid's rectangles are computed), or its parent chain leaves
 *                   the figure (its parent is not a control the file creates, or has no
 *                   rectangle of its own). A control a uigridlayout places carries the cell
 *                   the grid solver answered for it (Task 34) - the solve runs once per
 *                   version, keyed by the session's version, so a redraw measures no face
 *                   again - and its rect is null when the grid's sizes cannot be computed.
 *                   onCanvas says whether the page
 *                   draws it (a control on a tab that is not the one shown has a rectangle but
 *                   is not drawn); placedByGrid says that a uigridlayout places it; visible
 *                   says the file does not give it Visible
 *                   'off', in the creation's arguments or in a property assignment.
 *                   diagnostics names, in file order, every control that cannot be placed -
 *                   a control without a Position line, and a control whose parent has no
 *                   rectangle - and says when the app root fell back to 800 x 600. Each grid
 *                   whose sizes use 'fit' or '1x' says the one line of design 9.5,
 *                   「<名称>：网格使用 fit 或 1x，大小为近似值」, and a grid whose sizes are none
 *                   of number, 'fit' or '1x' says 「<名称>：网格行列的大小不可计算，其子控件不绘制」
 *                   and places no child of its own; the diagnostics list gives each such line
 *                   the grid's own line number, read from the name it starts with.
 *                   (Task 13 fills root, controls and diagnostics; Task 14 adds the
 *                   rest of the state.)
 *
 * OPTIONS is { measure }: measure(control) answers the natural size [w, h] of the control's
 * face, measured in the browser (canvas.mjs's measureFace), and is what the grid solver's
 * 'fit' sizes are computed from. Without it the grids are not solved: no face is measured,
 * a grid-placed control keeps rect null, and no grid line is said - the shape the tests of
 * this module in Node see, where there is no browser to measure in.
 *
 * Nothing is written anywhere, and nothing from the file is evaluated.
 */
export function createSession({ measure = null } = {}) {
    let opened = null;
    let version = 0;
    let layout = emptyLayout();
    const listeners = new Set();
    const pending = new Map();    // The value each pending record holds, by the record's key: the value the property has now,
    // which is what the history writes back when a step is taken back.
    const recordValues = new Map();
    // The history: the steps that were made, and the steps that were taken back.
    const undoStack = [];
    const redoStack = [];
    let selection = [];
    let saveTime = null;
    let zoom = 1;
    let currentModel = null;
    let currentVersion = -1;
    let layoutVersion = -1;
    // The tab of each tab group the owner has picked (Task 23): group name to tab name, for
    // the eye alone. The layout reads them when it decides what the page draws; open()
    // forgets every pick, markSaved keeps them.
    const shownTabs = new Map();
    let shownDirty = false;    // a pick changed: the placement is computed again at the next state()

    // The grid solver's answers, one solve per version (Task 34): grid name to solveGrid's
    // answer. A redraw of the same version - the canvas draws at every announcement - takes
    // the answers from here, so no redraw measures a face again; a version bump recomputes
    // once. Empty while there is no measurer (the Node tests of this module): no grid is
    // solved, no grid-placed control is drawn.
    let solveCache = { version: -1, answers: new Map() };

    // SOLVE = solveOf(MODEL, ROUGHROWS) answers the map of the model's grids' answers. The
    // grid's outer box comes from its row of ROUGHROWS - the first rectsOf run, where the
    // placed rows are still placeholders but every grid's own row stands - and the sizes,
    // padding and spacings from the file through sizeList and numberPropOf. A grid that has
    // no row (its parent chain leaves the figure) is not solved: its children stay unplaced
    // with no line of their own, the way an unplaced parent's children are said today.
    function solveOf(model, roughRows) {
        if (solveCache.version === version) return solveCache.answers;
        const answers = new Map();
        if (typeof measure === 'function') {
            const byName = new Map(model.controls.map((control) => [control.name, control]));
            for (const grid of model.controls) {
                if (grid.type !== 'uigridlayout') continue;
                const row = roughRows.find((entry) => entry.name === grid.name);
                if (row === undefined) continue;
                answers.set(grid.name, solveGrid(gridParamsOf(grid, row, model), (name) => {
                    const control = byName.get(name);
                    return control === undefined ? null : measure(control);
                }));
            }
        }
        solveCache = { version, answers };
        return answers;
    }

    function notify() {
        for (const listener of listeners) listener(session);
    }

    // The model as the edits have left it, computed once per version.
    function current() {
        if (opened === null) return null;
        if (currentModel !== null && currentVersion === version) return currentModel;
        const [replayed] = applyOps(opened.model, [...pending.values()]);
        currentModel = parseComponents(replayed.src);
        currentVersion = version;
        return currentModel;
    }

    // The placement of the current model, computed once per version, and once more when the
    // tab a group shows changes (showTab) - never at any other announcement.
    function placement() {
        if (opened === null) return emptyLayout();
        if (layoutVersion !== version || shownDirty) {
            layout = layoutOf(current(), shownTabs, solveOf);
            layoutVersion = version;
            shownDirty = false;
        }
        return layout;
    }

    // One edit, applied as applyEdit applies it: the operation is planned on the file as opened,
    // replayed over the pending records, and stored under the control's own key. The caller grows
    // the version and announces the page - once for a call of applyEdits, whatever its number of
    // edits. The answer carries the change the edit made - the value the property had and the
    // value it has now - which is the step the history takes, and null when the edit changed
    // nothing.
    function applyOne(edit) {
        if (opened === null) return { ok: false, why: 'no file is open', change: null };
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
            return applyAddControl(edit);
        } else if (edit.kind === 'renameControl') {
            return applyRenameControl(edit);
        } else if (edit.kind === 'structural' || edit.kind === 'deleteControl'
                || edit.kind === 'reparentControl' || edit.kind === 'reorderControl') {
            return applyStructural(edit);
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
            const draft = draftOf(edit.control);
            if (draft !== null) return foldIntoDraft(draft, edit, prop);
        }

        // THE STRUCTURAL FOLD RULES (design 7.6): an edit on a control a pending delete
        // holds refuses at the press, the way the callback guard refuses a draft. A Position
        // edit on a control a pending reparent holds folds into the op - the drag lands
        // re-expressed in the new parent's frame. A pending rename folds through
        // modelForPlanning (Task 2), a pending reorder through the replay's own anchor shift.
        if (edit.kind === 'setPosition' || edit.kind === 'setProperty' || edit.kind === 'addCallback') {
            if (pendingDeleteHolds(edit.control)) {
                return { ok: false, why: PENDING_DELETE_WHY, change: null };
            }
        }
        if (edit.kind === 'setPosition') {
            const heldBy = pendingReparentOf(edit.control);
            if (heldBy !== null) return foldIntoReparent(heldBy, edit, prop);
        }

        const key = `${edit.control}:${prop}`;

        if (edit.kind === 'addCallback' && edit.clearPending === true) {
            pending.delete(key);
            recordValues.delete(key);
            return { ok: true, why: '', change: null };
        }

        if (edit.kind === 'addCallback') {
            const existing = pending.get(key);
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
        const before = valueBefore(key, edit, prop);
        let after = valueWritten(edit, prop);

        // Always planned on the file as opened - except for a control a pending rename has
        // renamed: opened.model still holds the old name, so the operation is planned on
        // current(), the model the pending operations replay to. The rename precedes this
        // record in the pending order, and the replay re-lands the operation the same way.
        const [op, reason] = makeOp(modelForPlanning(edit.control), edit.kind, edit.control, arg, valueText);
        if (Array.isArray(op)) return { ok: false, why: reason, change: null };

        if (edit.kind === 'addCallback') {
            after = op.method;
        }

        const ops = [...pending.values(), op];
        const [model, report] = applyOps(opened.model, ops);
        if (report.applied[ops.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }

        if (edit.kind !== 'addCallback' && leavesPropertyAsOpened(opened.model, edit, prop)) {
            // The property's value is the opened model's again: there is nothing to save.
            pending.delete(key);
            recordValues.delete(key);
        } else {
            pending.set(key, op);
            recordValues.set(key, after);
        }

        const change = sameValue(before, after)
            ? null
            : { key, kind: edit.kind, control: edit.control, prop, before, after };
        return { ok: true, why: '', change };
    }

    // The pending addControl record whose components name CONTROL, or null. An addControl
    // record lives under its own key (see pendingKeyOf), so the scan by component name is the
    // one way to find the record a draft folds into.
    function draftOf(control) {
        if (typeof control !== 'string' || control === '') return null;
        for (const op of pending.values()) {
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
    function foldIntoDraft(op, edit, prop) {
        const key = pendingKeyOf(op);
        if (edit.kind === 'setPosition') {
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
            pending.set(key, { ...op, position: after });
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
        const before = existing === undefined ? '' : existing.value;
        if (existing === undefined) comp.props.push({ name: edit.prop, value: edit.value });
        else existing.value = edit.value;
        pending.set(key, { ...op, components });
        return { ok: true, why: '', change: { key, kind: edit.kind, control: edit.control, prop, before, after: edit.value } };
    }

    // A pending placement: the page plans the operation with makeAddControl and hands it over
    // as an edit of its own kind, and the journal replay hands the same shape back. The record
    // makes no step of the history - undo walks the edits of a draft, and Revert and the next
    // save remove the draft itself - and it is replay-checked like any other record, so a name
    // or a parent the file as it stands now refuses is refused here too.
    function applyAddControl(edit) {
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
        if (pending.has(key)) {
            return {
                ok: false,
                why: `${op.components[0].name} is already pending as a new control`,
                change: null,
            };
        }
        const ops = [...pending.values(), op];
        const [, report] = applyOps(opened.model, ops);
        if (report.applied[ops.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }
        pending.set(key, op);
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
    function pendingKeyOf(op) {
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
    // that case the operation is planned on current(), the model the pending operations replay
    // to: the rename op precedes the record in the pending order, so the replay re-lands the
    // operation on the renamed control the same way the planning saw it.
    function modelForPlanning(control) {
        for (const op of pending.values()) {
            if (op !== null && typeof op === 'object' && op.kind === 'renameControl'
                    && op.to === control) {
                return current();
            }
        }
        return opened.model;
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
    function applyRenameControl(edit) {
        if (opened === null) return { ok: false, why: 'no file is open', change: null };
        if (typeof edit.from !== 'string' || edit.from === ''
                || typeof edit.to !== 'string' || edit.to === '') {
            return {
                ok: false,
                why: 'the operation does not carry the fields makeRenameControl makes',
                change: null,
            };
        }
        // a control a pending delete holds is on its way out: the rename would skip at the
        // replay, so it refuses at the press. A rename CHAIN folds - the op is planned on
        // current(), the model the pending renames replay to.
        if (pendingDeleteHolds(edit.from)) {
            return { ok: false, why: PENDING_DELETE_WHY, change: null };
        }
        const [op, reason] = makeRenameControl(modelForPlanning(edit.from), edit.from, edit.to);
        if (op === null) return { ok: false, why: reason, change: null };

        const ops = [...pending.values(), op];
        const [, report] = applyOps(opened.model, ops);
        if (report.applied[ops.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }

        renamePendingRecords(edit.from, edit.to);
        // the op joins after any pending rename - the replay re-lands the chain in order,
        // the first rename's rewrite being what the second's spans are found on - and before
        // the records the migration re-keyed
        const migrated = new Map();
        const nextKey = pendingKeyOf(op);
        let inserted = false;
        for (const [key, record] of pending) {
            if (!inserted
                    && !(record !== null && typeof record === 'object'
                        && record.kind === 'renameControl')) {
                migrated.set(nextKey, op);
                inserted = true;
            }
            migrated.set(key, record);
        }
        if (!inserted) migrated.set(nextKey, op);
        pending.clear();
        for (const [key, record] of migrated) pending.set(key, record);

        // the pending set changed without the version growing yet (the caller grows it), so
        // the current model's version-keyed cache is stale within this batch: a record of the
        // same replay planned on the renamed control reads current() next
        currentVersion = -1;
        undoStack.length = 0;
        redoStack.length = 0;
        return { ok: true, why: '', change: null };
    }

    // THE RENAME MIGRATION (design 7.3): every pending record whose control is FROM is re-keyed
    // onto TO - the record's control field and its anchored expect/text re-written with the
    // same whole-word app.<from> rule the op applies - so a replay (in the pending order, the
    // rename first) re-lands the record on the renamed control, and pendingEdits() - what the
    // journal stores - carries the record under the new name. The value the record holds keeps
    // its key moved with it. A draft addControl record carries no control of its own and is
    // left as it is (the page's fold rules are Task 5's).
    function renamePendingRecords(from, to) {
        const migrated = new Map();
        for (const [key, record] of pending) {
            const isOwn = record !== null && typeof record === 'object'
                && record.kind !== 'addControl' && record.kind !== 'renameControl'
                && record.control === from;
            if (!isOwn) {
                migrated.set(key, record);
                continue;
            }
            const nextKey = `${to}:${record.prop}`;
            migrated.set(nextKey, {
                ...record,
                control: to,
                expect: renameAppTokens(record.expect, from, to),
                text: renameAppTokens(record.text, from, to),
            });
            if (recordValues.has(key)) {
                const value = recordValues.get(key);
                recordValues.delete(key);
                recordValues.set(nextKey, value);
            }
        }
        pending.clear();
        for (const [key, record] of migrated) pending.set(key, record);
    }

    // ===========================================================================
    // The pending structural op that holds NAME, or null/'' when none does. The fold rules
    // of design 7.6 and the one-op-per-control rule read these: the delete whose set names
    // NAME (a descendant included), the rename whose from it is, the reparent or the reorder
    // whose name it is.
    function pendingDeleteHolds(name) {
        if (typeof name !== 'string' || name === '') return false;
        for (const op of pending.values()) {
            if (op === null || typeof op !== 'object' || op.kind !== 'deleteControl') continue;
            if (Array.isArray(op.names) && op.names.includes(name)) return true;
        }
        return false;
    }

    function pendingRenameOf(name) {
        if (typeof name !== 'string' || name === '') return null;
        for (const op of pending.values()) {
            if (op !== null && typeof op === 'object' && op.kind === 'renameControl'
                    && op.from === name) return op;
        }
        return null;
    }

    function pendingReparentOf(name) {
        if (typeof name !== 'string' || name === '') return null;
        for (const op of pending.values()) {
            if (op !== null && typeof op === 'object' && op.kind === 'reparentControl'
                    && op.name === name) return op;
        }
        return null;
    }

    function pendingReorderOf(name) {
        if (typeof name !== 'string' || name === '') return null;
        for (const op of pending.values()) {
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
    function structuralHoldWhy(name) {
        if (pendingDeleteHolds(name)) return PENDING_DELETE_WHY;
        if (pendingRenameOf(name) !== null) return PENDING_RENAME_WHY;
        if (pendingReparentOf(name) !== null) return PENDING_REPARENT_WHY;
        if (pendingReorderOf(name) !== null) return PENDING_REORDER_WHY;
        return '';
    }

    // ===========================================================================
    // A pending structural op handed over as an edit: the page's own methods, and the
    // journal's replay through applyEdits - the entry shape { kind: 'structural', op }
    // beside the records, or the op's own kind, the way addControl and renameControl edits
    // are the ops themselves. The caller grows the version and announces the page.
    function applyStructural(edit) {
        if (opened === null) return { ok: false, why: 'no file is open', change: null };
        const op = edit.kind === 'structural' ? edit.op : edit;
        if (op === null || typeof op !== 'object') {
            return {
                ok: false,
                why: 'the operation does not carry the fields the structural planners make',
                change: null,
            };
        }
        if (op.kind === 'deleteControl') return applyDeleteControl(op);
        if (op.kind === 'reparentControl') return applyReparentControl(op);
        if (op.kind === 'reorderControl') return applyReorderControl(op);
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
    function applyDeleteControl(edit) {
        if (opened === null) return { ok: false, why: 'no file is open', change: null };
        const names = Array.isArray(edit.names) ? edit.names : null;
        if (names === null) {
            return {
                ok: false,
                why: 'the delete must be given an array of the control names to delete',
                change: null,
            };
        }

        // a draft is cancelled alone: one name that a pending placement holds
        const drafts = names.filter((name) => draftOf(name) !== null);
        if (drafts.length === 1 && names.length === 1) return cancelDraftOf(drafts[0]);
        if (drafts.length > 0) return { ok: false, why: '草稿只能单独取消', change: null };

        for (const name of names) {
            const why = structuralHoldWhy(name);
            if (why !== '') return { ok: false, why, change: null };
        }

        const [op, reason] = makeDeleteControl(opened.model, names);
        if (op === null) return { ok: false, why: reason, change: null };

        const ops = [...pending.values(), op];
        const [, report] = applyOps(opened.model, ops);
        if (report.applied[ops.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }

        dropRecordsOfSet(op.names);
        pending.set(pendingKeyOf(op), op);
        selection = selection.filter((name) => !op.names.includes(name));
        undoStack.length = 0;
        redoStack.length = 0;
        currentVersion = -1;
        return { ok: true, why: '', change: null };
    }

    // Cancelling a draft's placement op (design 7.2): the op and its key go, the history with
    // them (the draft's steps cannot replay without the draft), and the draft's names leave
    // the selection. A draft stores no record values of its own.
    function cancelDraftOf(name) {
        const draft = draftOf(name);
        if (draft === null) {
            return {
                ok: false,
                why: `the file does not create a control called ${name}, so no operation can name it`,
                change: null,
            };
        }
        const names = draft.components.map((comp) => comp.name);
        pending.delete(pendingKeyOf(draft));
        undoStack.length = 0;
        redoStack.length = 0;
        selection = selection.filter((entry) => !names.includes(entry));
        currentVersion = -1;
        return { ok: true, why: '', change: null };
    }

    // The pending records the deleted set takes with it (design 7.2): a property record whose
    // control is in the set, a rename/reparent/reorder op that names a set member, and a
    // draft whose parent is in the set - none of them can replay once the set is gone.
    function dropRecordsOfSet(set) {
        const inSet = new Set(set);
        for (const [key, record] of [...pending]) {
            let drop = false;
            if (record !== null && typeof record === 'object') {
                if (record.kind === 'addControl') drop = inSet.has(record.parent);
                else if (record.kind === 'renameControl') drop = inSet.has(record.from);
                else if (record.kind === 'reparentControl' || record.kind === 'reorderControl') {
                    drop = inSet.has(record.name);
                } else if (record.kind !== 'deleteControl') drop = inSet.has(record.control);
            }
            if (drop) {
                pending.delete(key);
                recordValues.delete(key);
            }
        }
    }

    // ===========================================================================
    // The reparent at the press (design 7.4): planned with makeReparentControl on the file
    // as opened, replay-checked, joined under `reparent:<name>` - a further reparent of the
    // same control replaces the pending one (the newest parent wins; the op keeps its place
    // in the pending order). The parent is '' or '$root' for the figure; the op carries ''.
    // A reparent of a DRAFT folds into its placement op. A Position record the control
    // already carries migrates behind the op, its value kept in the OLD parent's frame.
    function applyReparentControl(edit) {
        if (opened === null) return { ok: false, why: 'no file is open', change: null };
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
        const held = pendingDeleteHolds(name) || pendingRenameOf(name) !== null
            || pendingReorderOf(name) !== null;
        if (held) return { ok: false, why: structuralHoldWhy(name), change: null };

        // THE DRAFT FOLD (design 7.4): the draft's parent and position change in place
        const draft = draftOf(name);
        if (draft !== null) return foldReparentIntoDraft(draft, parent);

        const [op, reason] = makeReparentControl(opened.model, name, parent);
        if (op === null) return { ok: false, why: reason, change: null };

        // a Position record the control already carries migrates behind the op: the op
        // rewrites the Position line, so the record re-anchors on the line the op writes
        const key = `${name}:Position`;
        const existing = pending.get(key);
        let record = null;
        let value = null;
        if (existing !== undefined && existing.kind === 'setPosition') {
            value = recordValues.has(key)
                ? recordValues.get(key)
                : openedValue(opened.model, { control: name }, 'Position');
            const built = buildReparentFoldRecord(op, value);
            if (built.ok !== true) return { ok: false, why: built.why, change: null };
            record = built.record;
            pending.delete(key);
            recordValues.delete(key);
        }

        const ops = [...pending.values(), op];
        if (record !== null) ops.push(record);
        const [, report] = applyOps(opened.model, ops);
        if (report.applied[ops.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }

        pending.set(pendingKeyOf(op), op);
        if (record !== null) {
            pending.set(key, record);
            recordValues.set(key, value);
        }
        undoStack.length = 0;
        redoStack.length = 0;
        currentVersion = -1;
        return { ok: true, why: '', change: null };
    }

    // A reparent of a DRAFT folds into its placement op (design 7.4): the op's parent and
    // position change in place, the position re-expressed into the new parent's drawable
    // frame - the same frames the rebase of a placed control reads. Not undoable, like the
    // structural op it stands for.
    function foldReparentIntoDraft(draft, parent) {
        if (parent !== '' && !opened.model.controls.some((entry) => entry.name === parent)) {
            return {
                ok: false,
                why: `the file has no control ${parent} to place the control in`,
                change: null,
            };
        }
        const ownParent = draft.parent === '$root' ? '' : draft.parent;
        const [oldX, oldY] = originOfParent(opened.model, ownParent);
        const [newX, newY] = originOfParent(opened.model, parent);
        pending.set(pendingKeyOf(draft), {
            ...draft,
            parent,
            position: [
                (oldX + draft.position[0]) - newX,
                (oldY + draft.position[1]) - newY,
                draft.position[2],
                draft.position[3],
            ],
        });
        undoStack.length = 0;
        redoStack.length = 0;
        currentVersion = -1;
        return { ok: true, why: '', change: null };
    }

    // ===========================================================================
    // The reorder at the press (design 7.5): planned with makeReorderControl - the boundary
    // refusals are its own, the words the layer buttons say (Task 6) - replay-checked, and
    // joined under `reorder:<name>`. One per control: the op is content-anchored at every
    // apply, and the second one's neighbour would be read from the records' order, which the
    // first one has already left behind.
    function applyReorderControl(edit) {
        if (opened === null) return { ok: false, why: 'no file is open', change: null };
        if (typeof edit.name !== 'string' || edit.name === ''
                || (edit.direction !== 'forward' && edit.direction !== 'backward')) {
            return {
                ok: false,
                why: 'the operation does not carry the fields makeReorderControl makes',
                change: null,
            };
        }
        const why = structuralHoldWhy(edit.name);
        if (why !== '') return { ok: false, why, change: null };

        const [op, reason] = makeReorderControl(opened.model, edit.name, edit.direction);
        if (op === null) return { ok: false, why: reason, change: null };

        const ops = [...pending.values(), op];
        const [, report] = applyOps(opened.model, ops);
        if (report.applied[ops.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === ops.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }

        pending.set(pendingKeyOf(op), op);
        undoStack.length = 0;
        redoStack.length = 0;
        currentVersion = -1;
        return { ok: true, why: '', change: null };
    }

    // ===========================================================================
    // The Position record a pending reparent folds a drag into: the record anchors on the
    // line THE OP WRITES (the opened Position line carrying the rebase's numbers), and its
    // text writes VALUE - the dragged position in the OLD parent's frame, the frame every
    // drag produces and every undo writes back - re-expressed into the new parent's frame.
    // The replay order [op, record] then lands the drag rebased, whichever of the two was
    // pressed first.
    function buildReparentFoldRecord(op, value) {
        if (!Array.isArray(value) || value.length !== 4
                || !value.every((number) => typeof number === 'number' && Number.isFinite(number))) {
            return { ok: false, why: 'a position must be four numbers in the parent\'s frame' };
        }
        const [rebased, reason] = rebasedPosition(opened.model, op.name, op.parent);
        if (rebased === null) return { ok: false, why: reason };

        const control = opened.model.controls.find((entry) => entry.name === op.name);
        const line = Math.max(...control.props
            .filter((prop) => prop.name === 'Position')
            .map((prop) => prop.line));
        const openedText = opened.model.lines[line - 1];
        const pattern = positionLinePattern(op.name);
        const expect = openedText.replace(pattern, `$1${positionText(rebased)}$2`);
        if (expect === openedText) {
            return { ok: false, why: `the control ${op.name} has no Position line` };
        }

        // the drag's value, through the old parent's drawable origin, into the new frame
        const ownParent = control.parent === '$root' ? '' : control.parent;
        const [oldX, oldY] = originOfParent(opened.model, ownParent);
        const [newX, newY] = originOfParent(opened.model, op.parent);
        const moved = [
            (oldX + value[0]) - newX,
            (oldY + value[1]) - newY,
            value[2],
            value[3],
        ];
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
        };
    }

    // One Position edit on a control a pending reparent holds (design 7.6's fold): the
    // record folds into the op - re-anchored on the line the op writes, the dragged value
    // kept in the old parent's frame - so the replay lands the drag rebased. A drag back
    // onto the opened position removes the record: the reparent alone stands. The record
    // joins at the end of the pending order, behind the op it folds into.
    function foldIntoReparent(op, edit, prop) {
        const key = `${op.name}:Position`;
        const value = recordValues.has(key)
            ? recordValues.get(key)
            : openedValue(opened.model, { control: edit.control }, prop);
        const built = buildReparentFoldRecord(op, edit.value);
        if (built.ok !== true) return { ok: false, why: built.why, change: null };

        const trial = [...pending.entries()]
            .filter(([existingKey]) => existingKey !== key)
            .map(([, record]) => record);
        trial.push(built.record);
        const [, report] = applyOps(opened.model, trial);
        if (report.applied[trial.length - 1] !== true) {
            const skipped = report.skipped.find((entry) => entry.opIndex === trial.length);
            return {
                ok: false,
                why: skipped === undefined ? 'the operation was not applied' : skipped.reason,
                change: null,
            };
        }

        const before = valueBefore(key, edit, prop);
        const after = valueWritten(edit, prop);
        pending.delete(key);
        if (leavesPropertyAsOpened(opened.model, edit, prop)) {
            recordValues.delete(key);
            return { ok: true, why: '', change: null };
        }
        pending.set(key, built.record);
        recordValues.set(key, after);
        const change = sameValue(before, after)
            ? null
            : { key, kind: 'setPosition', control: edit.control, prop, before, after };
        return { ok: true, why: '', change };
    }

    // The rewrite pattern of a control's Position line - the shape applyOps's reparentControl
    // case matches - so the fold-record's expect is the line the op will have written.
    function positionLinePattern(name) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(
            `^([ \\t]*app\\.${escaped}\\.Position[ \\t]*=[ \\t]*)\\[[^\\]]*\\]([ \\t]*;.*)$`);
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


    // The step of the history a call of edits makes: one step, with the changes the edits made.
    // A new step empties the redo stack - the steps that were taken back are gone for good.
    function pushStep(changes) {
        if (changes.length === 0) return;
        undoStack.push({ edits: changes });
        redoStack.length = 0;
    }

    // A step of the history applied again - taken back with 'before', made again with 'after' -
    // through the path applyEdit takes. It makes no step of its own.
    function applyStep(step, field) {
        for (const entry of step.edits) {
            const edit = { kind: entry.kind, control: entry.control, value: entry[field] };
            if (entry.kind === 'setProperty' || entry.kind === 'addCallback') edit.prop = entry.prop;
            if (entry.kind === 'addCallback' && field === 'before' && entry.before === '') {
                edit.clearPending = true;
            }
            const answer = applyOne(edit);
            if (answer.ok !== true) return { ok: false, why: answer.why };
        }
        return { ok: true };
    }

    // The value a property has now, before an edit: the pending record's, or the planning
    // model's when there was no record - the model the operation is planned on (the renamed
    // one, when a pending rename holds the control's new name).
    function valueBefore(key, edit, prop) {
        if (recordValues.has(key)) return recordValues.get(key);
        const model = modelForPlanning(edit.control);
        if (edit.kind === 'addCallback') {
            const control = model.controls.find((entry) => entry.name === edit.control);
            if (control === undefined) return '';
            return callbackMethodOf(control, prop);
        }
        return openedValue(model, edit, prop);
    }

    const session = {
        get opened() {
            return opened;
        },
        get version() {
            return version;
        },

        pending,

        get selection() {
            return selection.slice();
        },

        current,

        // The pending records as the edits that would make them again: one entry per record, in
        // the records' order - an edit applyEdit takes as it is, the value being the record's
        // (the Position's four numbers, the text of a property, the method name of a new
        // binding). An addControl record comes back as the operation itself, the parent, the
        // position and the components, and a renameControl record as the entry with its from
        // and to, so the journal's JSON carries the ops and a replay makes the same records
        // again. The journal stores this list (design 9.10), and a replay applies it through
        // applyEdits, the same path an edit of the page takes.
        pendingEdits() {
            const edits = [];
            for (const [key, op] of pending) {
                if (op !== null && typeof op === 'object' && op.kind === 'addControl') {
                    edits.push({
                        kind: 'addControl',
                        control: '',
                        prop: '',
                        value: null,
                        parent: op.parent,
                        position: op.position,
                        components: op.components,
                    });
                    continue;
                }
                if (op !== null && typeof op === 'object' && op.kind === 'renameControl') {
                    edits.push({
                        kind: 'renameControl',
                        control: '',
                        prop: '',
                        value: null,
                        from: op.from,
                        to: op.to,
                    });
                    continue;
                }
                if (op !== null && typeof op === 'object' && op.kind === 'deleteControl') {
                    edits.push({
                        kind: 'structural',
                        control: '',
                        prop: '',
                        value: null,
                        op: { kind: 'deleteControl', names: op.names.slice() },
                    });
                    continue;
                }
                if (op !== null && typeof op === 'object' && op.kind === 'reparentControl') {
                    edits.push({
                        kind: 'structural',
                        control: '',
                        prop: '',
                        value: null,
                        op: { kind: 'reparentControl', name: op.name, parent: op.parent },
                    });
                    continue;
                }
                if (op !== null && typeof op === 'object' && op.kind === 'reorderControl') {
                    edits.push({
                        kind: 'structural',
                        control: '',
                        prop: '',
                        value: null,
                        op: { kind: 'reorderControl', name: op.name, direction: op.direction },
                    });
                    continue;
                }
                edits.push({
                    kind: op.kind,
                    control: op.control,
                    prop: op.prop,
                    value: recordValues.get(key),
                });
            }
            return edits;
        },

        open(file, { viewWidth, viewHeight } = {}) {
            const bytes = bytesOf(file.bytes);
            const source = readAppSource(bytes, file.name ?? '');
            const model = parseComponents(source);
            opened = {
                id: file.id,
                name: file.name,
                path: typeof file.path === 'string' && file.path !== '' ? file.path : null,
                sha256: file.sha256,
                bytes,
                source,
                model,
            };
            pending.clear();
            recordValues.clear();
            undoStack.length = 0;
            redoStack.length = 0;
            selection = [];
            shownTabs.clear();         // a new file opens on its own tab, not the one picked before
            saveTime = null;
            version += 1;
            currentModel = model;          // the file as opened is the current model
            currentVersion = version;
            layout = layoutOf(model, shownTabs, solveOf);      // shownTabs was cleared above
            layoutVersion = version;
            // The zoom the file opens at: the fitting step of the app root in the view the page
            // measured, 1 without a view or without an app root.
            zoom = layout.root.length === 2
                && Number.isFinite(viewWidth) && Number.isFinite(viewHeight)
                ? fittingStep(layout.root[0], layout.root[1], viewWidth, viewHeight)
                : 1;
            notify();
            return opened;
        },

        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },

        // One edit is one step of the history: the change it made is the step, and the step
        // empties the redo stack. An edit that changed nothing makes no step.
        applyEdit(edit) {
            const answer = applyOne(edit);
            if (answer.ok === true) {
                pushStep(answer.change === null ? [] : [answer.change]);
                version += 1;
                notify();
                return { ok: true };
            }
            return { ok: false, why: answer.why };
        },

        // The edits of one command, applied in their order as applyEdit would apply them each.
        // One call is one step of the history: the page is announced once and the version grows by
        // one, whatever the number of edits. The first refusal is the answer, and the edits before
        // it stay - a call that applies nothing announces nothing and grows no version.
        applyEdits(edits) {
            const list = Array.isArray(edits) ? edits : [];
            const changes = [];
            let applied = 0;
            for (const edit of list) {
                const answer = applyOne(edit);
                if (answer.ok !== true) {
                    if (applied > 0) {
                        pushStep(changes);
                        version += 1;
                        notify();
                    }
                    return { ok: false, why: answer.why };
                }
                applied += 1;
                if (answer.change !== null) changes.push(answer.change);
            }
            if (applied > 0) {
                pushStep(changes);
                version += 1;
                notify();
            }
            return { ok: true };
        },

        // The rename, planned at the press (the refusal why surfaces, nothing pending), the op
        // applied to the pending set and the records migrated by applyRenameControl. A
        // structural op is not undoable and makes no step of the history (design 3, D6): the
        // version grows and the page is announced, the history does not.
        renameControl(from, to) {
            const answer = applyRenameControl({
                kind: 'renameControl',
                from,
                to,
            });
            if (answer.ok !== true) return { ok: false, why: answer.why };
            version += 1;
            notify();
            return { ok: true };
        },

        // The delete, planned at the press (the refusal why surfaces, nothing pending): the
        // op joins the pending set under delete:<first name>, the deleted set's records go
        // with it, and the history is cleared - a structural op is not undoable (design 3,
        // D6). A draft's delete cancels its placement op instead (design 7.2).
        deleteControl(names) {
            const answer = applyDeleteControl({ kind: 'deleteControl', names });
            if (answer.ok !== true) return { ok: false, why: answer.why };
            version += 1;
            notify();
            return { ok: true };
        },

        // The reparent, planned at the press and joined under reparent:<name>: the new
        // parent is '' or '$root' for the figure, or a control that positions children by
        // pixels. The Position is computed at the apply (the rebase of design 7.4); a drag
        // of the control folds into the op so the drag lands rebased.
        reparentControl(name, parent) {
            const answer = applyReparentControl({ kind: 'reparentControl', name, parent });
            if (answer.ok !== true) return { ok: false, why: answer.why };
            version += 1;
            notify();
            return { ok: true };
        },

        // The reorder, planned at the press and joined under reorder:<name>: the control's
        // block group moves past its neighbour's. The boundary refusals - first backward,
        // last forward - are the planner's, the words the layer buttons say (Task 6).
        reorderControl(name, direction) {
            const answer = applyReorderControl({ kind: 'reorderControl', name, direction });
            if (answer.ok !== true) return { ok: false, why: answer.why };
            version += 1;
            notify();
            return { ok: true };
        },

        // The last step of the history is taken back: every edit of the step is set to the value
        // the property had before it, through the path applyEdit takes. The step moves to the
        // redo stack, and no step is made.
        undo() {
            if (undoStack.length === 0) return { ok: false, why: 'there is nothing to undo' };
            const step = undoStack[undoStack.length - 1];
            const answer = applyStep(step, 'before');
            if (answer.ok !== true) return answer;
            undoStack.pop();
            redoStack.push(step);
            version += 1;
            notify();
            return { ok: true };
        },

        // A step that was taken back is made again: every edit of the step is set to the value it
        // wrote. The step moves to the undo stack, and no step is made.
        redo() {
            if (redoStack.length === 0) return { ok: false, why: 'there is nothing to redo' };
            const step = redoStack[redoStack.length - 1];
            const answer = applyStep(step, 'after');
            if (answer.ok !== true) return answer;
            redoStack.pop();
            undoStack.push(step);
            version += 1;
            notify();
            return { ok: true };
        },

        // Every record is thrown away, and the history with them: the file is shown as it was
        // opened, and there is nothing to undo or to redo.
        revert() {
            if (opened === null) return;
            pending.clear();
            recordValues.clear();
            undoStack.length = 0;
            redoStack.length = 0;
            version += 1;
            notify();
        },

        reapplyReload(file, { viewWidth, viewHeight } = {}) {
            if (opened === null) {
                return { skipped: [] };
            }
            const oldValues = new Map(recordValues);
            const ops = [...pending.values()];
            const bytes = bytesOf(file.bytes);
            const name = typeof file.name === 'string' ? file.name : opened.name;
            const source = readAppSource(bytes, name);
            const diskModel = parseComponents(source);
            const [, report] = applyOps(diskModel, ops);
            const skipped = [];
            pending.clear();
            recordValues.clear();
            for (let index = 0; index < ops.length; index += 1) {
                const op = ops[index];
                if (report.applied[index] !== true) {
                    const entry = report.skipped.find((row) => row.opIndex === index + 1);
                    skipped.push(skippedReloadMessage(op, entry?.reason ?? ''));
                    continue;
                }
                const key = pendingKeyOf(op);
                pending.set(key, op);
                if (oldValues.has(key)) recordValues.set(key, oldValues.get(key));
            }
            opened = {
                id: typeof file.id === 'string' ? file.id : opened.id,
                name,
                path: typeof file.path === 'string' && file.path !== '' ? file.path : opened.path,
                sha256: file.sha256,
                bytes,
                source,
                model: diskModel,
            };
            undoStack.length = 0;
            redoStack.length = 0;
            selection = [];
            saveTime = null;
            version += 1;
            const [replayed] = applyOps(diskModel, [...pending.values()]);
            currentModel = parseComponents(replayed.src);
            currentVersion = version;
            layout = layoutOf(currentModel, shownTabs, solveOf);
            layoutVersion = version;
            zoom = layout.root.length === 2
                && Number.isFinite(viewWidth) && Number.isFinite(viewHeight)
                ? fittingStep(layout.root[0], layout.root[1], viewWidth, viewHeight)
                : zoom;
            notify();
            return { skipped };
        },

        async planSave(diskSha256) {
            if (opened === null) {
                return { ok: false, problems: ['没有打开的文件'], changes: [], bytes: null };
            }

            const problems = [];
            if (typeof diskSha256 !== 'string' || diskSha256.toLowerCase() !== opened.sha256) {
                problems.push('文件在磁盘上已更改，请先重新加载');
            }

            const model = current();
            const newText = serializeModel(model);
            const report = validateSave(opened.model, [...pending.values()], opened.bytes);
            for (const problem of report.problems) {
                problems.push(problem.line > 0
                    ? `第 ${problem.line} 行：${problem.message}`
                    : problem.message);
            }

            const changes = diffLines(opened.source.text, newText);

            // THE RENAME'S REPORT CLAUSE (design 7.3, D3): the methods' names and their
            // binding comments keep the old name - App Designer's own behaviour - and the
            // save report says so while a rename stands in the pending set.
            const notes = [];
            for (const op of pending.values()) {
                if (op !== null && typeof op === 'object' && op.kind === 'renameControl') {
                    notes.push('回调方法名与其绑定注释保持原名（App Designer 的行为）');
                    break;
                }
            }

            return {
                ok: problems.length === 0,
                problems,
                changes,
                bytes: problems.length === 0 ? sourceBytes(model.src) : null,
                notes,
            };
        },

        markSaved(bytes, sha256, time) {
            if (opened === null) return;
            const raw = bytesOf(bytes);
            const source = readAppSource(raw, opened.name);
            const model = parseComponents(source);
            opened = {
                id: opened.id,
                name: opened.name,
                path: opened.path,
                sha256: String(sha256),
                bytes: raw,
                source,
                model,
            };
            pending.clear();
            recordValues.clear();
            saveTime = clockOf(time);
            version += 1;
            currentModel = model;
            currentVersion = version;
            layout = layoutOf(model, shownTabs, solveOf);      // a save keeps the picks of the tabs
            layoutVersion = version;
            notify();
        },

        select(names) {
            const next = Array.isArray(names)
                ? names.filter((name) => typeof name === 'string')
                : [];
            if (next.length === selection.length
                    && next.every((name, index) => name === selection[index])) {
                return;
            }
            selection = next;
            notify();
        },

        // The one rule of a click with Ctrl or Shift (Task 21), for the canvas and the tree
        // alike: a control out of the selection comes in at its end, which makes it the
        // primary; a control in it goes out; the others keep their order. The model did not
        // change, so the version does not grow - the change is announced with subscribe alone,
        // and the selection is answered.
        toggle(name) {
            if (typeof name !== 'string') return selection.slice();
            const rest = selection.filter((entry) => entry !== name);
            selection = rest.length === selection.length ? [...selection, name] : rest;
            notify();
            return selection.slice();
        },

        // The tab of a tab group the page draws (Task 23): the owner's pick, kept per group and
        // for the eye alone - the model did not change, so the version does not grow and
        // nothing of a pick is ever saved. The change is announced with subscribe, and the
        // placement is computed again at the next state(). A pick that is already the one held
        // announces nothing. A group without a pick keeps the tab its literal SelectedTab
        // names, else its first, as until now.
        showTab(group, tab) {
            if (typeof group !== 'string' || typeof tab !== 'string') return;
            if (shownTabs.get(group) === tab) return;
            shownTabs.set(group, tab);
            shownDirty = true;
            notify();
        },

        setZoom(value) {
            const next = typeof value === 'number' && Number.isFinite(value) ? value : zoom;
            if (next === zoom) return;     // the same step: nothing announced, nothing redrawn
            zoom = next;
            notify();                      // the view changed, the model did not: no version
        },

        state() {
            const placed = placement();
            return {
                id: opened === null ? null : opened.id,
                name: opened === null ? null : opened.name,
                version,
                dirty: pending.size > 0,
                selection: selection.slice(),
                zoom,
                saveTime,
                canUndo: undoStack.length > 0,
                canRedo: redoStack.length > 0,
                root: placed.root.slice(),
                controls: placed.controls.map((control) => ({
                    ...control,
                    rect: control.rect === null ? null : control.rect.slice(),
                })),
                diagnostics: placed.diagnostics.slice(),
            };
        },
    };

    return session;
}

// ===========================================================================
// The placement of the current model on the canvas: the app root, one entry per control, and the
// diagnostics of what cannot be placed. SHOWN is the Map of the tabs the owner has picked,
// group name to tab name - the tab a group shows is the pick, else its literal SelectedTab,
// else the first. SOLVE is the session's solveOf (Task 34): it answers the grids' answers,
// once per version. Nothing here touches the DOM.
function layoutOf(model, shown, solve) {
    if (model === null) return emptyLayout();
    const figure = model.controls.find((control) => control.type === 'uifigure');
    if (figure === undefined) return emptyLayout();

    // The first run: the grids' own rows stand, the placed rows are placeholders. The solve
    // reads the grids' boxes from it, and the second run carries the solved cells, so that a
    // grid-placed tab group's tabs are sized from the real cell.
    const roughRows = rectsOf(model);
    const answers = typeof solve === 'function' ? solve(model, roughRows) : new Map();
    const cells = new Map();
    const gridDiagnostics = [];
    for (const grid of model.controls) {
        if (grid.type !== 'uigridlayout') continue;
        const answer = answers.get(grid.name);
        if (answer === undefined) continue;          // no row, or no measurer: not solved here
        if (answer.failed === true) {
            gridDiagnostics.push(`${grid.name}：网格行列的大小不可计算，其子控件不绘制`);
            continue;
        }
        if (answer.approximate === true) {
            gridDiagnostics.push(`${grid.name}：网格使用 fit 或 1x，大小为近似值`);
        }
        for (const child of gridChildrenOf(model, grid)) {
            const cell = cellIn(answer, child.row, child.column);
            if (cell !== null) cells.set(child.name, cell);
        }
    }

    const relative = rectsOf(model, cells);
    const rootRow = relative.find((row) => row.name === '$root');
    const rows = controlRects(relative);
    const rowByName = new Map(rows.map((row) => [row.name, row]));

    const diagnostics = [];
    if (positionOf(figure) === null) {
        diagnostics.push(`${figure.name}：没有 Position 行，应用根按 ${rootRow.w} × ${rootRow.h} 显示`);
    }

    // One line per grid that uses fit or 1x, or whose sizes cannot be computed: the grid's
    // own name leads the sentence, which is where the diagnostics list reads its line number.
    for (const line of gridDiagnostics) diagnostics.push(line);

    const controls = [];
    const byControl = new Map(model.controls.map((control) => [control.name, control]));
    const entries = new Map();
    for (const control of model.controls) {
        const entry = {
            name: control.name,
            type: control.type,
            parent: control.parent,
            rect: null,
            onCanvas: false,
            placedByGrid: control.gridPlaced === true,
            visible: isVisible(control),
        };
        entries.set(control.name, entry);
        controls.push(entry);
    }

    // Whether a control has a rectangle: its row exists and every ancestor's does too. A
    // control on a tab that is not shown keeps its rectangle - the tab itself has one.
    const withRect = new Map();
    function hasRect(name) {
        if (withRect.has(name)) return withRect.get(name);
        withRect.set(name, false);      // a cycle in the parent chain stops here
        const control = byControl.get(name);
        if (control === undefined) return false;
        let answer = rowByName.has(name);
        if (answer) {
            const parentIsRoot = control.parent === '' || control.parent === figure.name;
            answer = parentIsRoot ? true : hasRect(control.parent);
        }
        withRect.set(name, answer);
        return answer;
    }

    for (const control of model.controls) {
        if (control.type === 'uifigure') continue;
        const parentIsRoot = control.parent === '' || control.parent === figure.name;
        const parentHasRect = parentIsRoot || hasRect(control.parent);

        if (control.gridPlaced) {
            // A control its grid places: its cell is the solver's answer, and the grid's own
            // line - approximate, or not computable - is what Diagnostics says of it. No
            // per-control line: the grid speaks for its children.
        } else {
            if (!parentHasRect) {
                diagnostics.push(`${control.name}：父控件 ${control.parent} 没有矩形，无法放置`);
            }
            if (control.type !== 'uitab' && control.type !== 'uigridlayout'
                    && positionOf(control) === null) {
                diagnostics.push(`${control.name}：没有 Position 行，无法放置`);
            }
        }

        if (!parentHasRect || !hasRect(control.name)) continue;
        if (control.gridPlaced && !cells.has(control.name)) continue;    // the grid failed, or the child's indexes do not name a cell
        const row = rowByName.get(control.name);
        entries.get(control.name).rect = [row.x, row.y, row.w, row.h];
    }

    // --- the tab a group shows: the owner's pick, else its literal SelectedTab, else the first
    const selected = new Map();
    for (const group of model.controls) {
        if (group.type !== 'uitabgroup') continue;
        const tabs = model.controls.filter((tab) => tab.type === 'uitab'
            && tab.parent === group.name);
        if (tabs.length === 0) continue;
        const picked = shown.get(group.name);
        const pickedTab = typeof picked === 'string'
            ? tabs.find((tab) => tab.name === picked)
            : undefined;
        if (pickedTab !== undefined) {
            selected.set(group.name, pickedTab.name);
            continue;
        }
        const named = literalOf(group, 'SelectedTab');
        const chosen = typeof named === 'string'
            ? tabs.find((tab) => tab.name === named || literalOf(tab, 'Title') === named)
            : undefined;
        selected.set(group.name, (chosen ?? tabs[0]).name);
    }

    // --- what the page draws: placed, and inside a parent it draws ---------------
    const drawn = new Map();
    function isDrawn(name) {
        if (drawn.has(name)) return drawn.get(name);
        const entry = entries.get(name);
        if (entry === undefined) return false;
        drawn.set(name, false);      // a cycle in the parent chain stops here
        let answer = entry.rect !== null;
        if (answer && entry.type === 'uitab') answer = selected.get(entry.parent) === entry.name;
        if (answer) {
            answer = entry.parent === '' || entry.parent === figure.name
                ? true
                : isDrawn(entry.parent);
        }
        drawn.set(name, answer);
        entry.onCanvas = answer;
        return answer;
    }
    for (const control of controls) isDrawn(control.name);

    return { root: [rootRow.w, rootRow.h], controls, diagnostics };
}

// ===========================================================================
function emptyLayout() {
    return { root: [], controls: [], diagnostics: [] };
}

// ===========================================================================
// The children of one grid, as solveGrid takes them: the controls the grid places, each with
// its Layout.Row and Layout.Column. A property no line of the file assigns defaults to 1 -
// the first row or column stands in, MATLAB's auto-placement into the first free cell is NOT
// modelled - and a property whose last assignment is not a literal places nothing, for
// nothing from the file is evaluated. A span ([1 2]) is carried as it is.
function gridChildrenOf(model, grid) {
    const children = [];
    for (const control of model.controls) {
        if (control.parent !== grid.name || control.gridPlaced !== true) continue;
        const row = gridIndexOf(model, control, 'Layout.Row');
        const column = gridIndexOf(model, control, 'Layout.Column');
        if (row === null || column === null) continue;
        children.push({ name: control.name, row, column });
    }
    return children;
}

// ===========================================================================
// A child's Layout.Row or Layout.Column as the solver takes it: a number, a [first, last]
// pair, 1 when no line of the file assigns it, null when the last assignment that names it
// is not a literal (the statement stands in the model's unowned list, and its value is a
// variable or a call).
function gridIndexOf(model, control, name) {
    let owned = null;                        // the last literal assignment: { line, literal }
    let unownedLine = -1;                    // the last assignment that is not a literal
    for (const prop of control.props) {
        if (prop.name !== name) continue;
        if (prop.isLiteral) owned = { line: prop.line, literal: prop.literal };
    }
    if (model !== null && typeof model === 'object' && Array.isArray(model.unowned)) {
        for (const entry of model.unowned) {
            if (entry.kind !== 'notLiteral') continue;
            if (assignedValueText(entry.text, control.name, name) === null) continue;
            if (typeof entry.line === 'number' && entry.line > unownedLine) unownedLine = entry.line;
        }
    }
    if (owned !== null && owned.line >= unownedLine) {
        // literalInfo reads a vector [1 2] as an array of one row [[1 2]], and a span may
        // also stand as a cell {1 2}'s array - both flatten to the pair.
        const value = Array.isArray(owned.literal) && owned.literal.length === 1
            && Array.isArray(owned.literal[0]) ? owned.literal[0] : owned.literal;
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (Array.isArray(value) && value.length === 2
                && value.every((number) => Number.isFinite(number))) {
            return [value[0], value[1]];
        }
        return null;
    }
    if (unownedLine >= 0) return null;       // a variable holds the place: nothing is evaluated
    return 1;
}

// ===========================================================================
// One grid's input to solveGrid: the sizes as the file holds them (sizeList reads a cell
// element by element), the grid's outer box from its row, the padding and the spacings
// through the one literal reading, the defaults METRICS carries. A size line the file does
// not assign is MATLAB's default '1x'.
function gridParamsOf(grid, row, model) {
    return {
        rows: sizeList(model, grid, 'RowHeight') ?? ['1x'],
        columns: sizeList(model, grid, 'ColumnWidth') ?? ['1x'],
        width: row.w,
        height: row.h,
        padding: numberPropOf(grid, 'Padding', METRICS.gridPadding),
        rowSpacing: numberPropOf(grid, 'RowSpacing', METRICS.gridSpacing),
        columnSpacing: numberPropOf(grid, 'ColumnSpacing', METRICS.gridSpacing),
        children: gridChildrenOf(model, grid),
    };
}

// ===========================================================================
// The cell one child fills, from the solver's lines: the union of its row span and its
// column span, in the grid's drawable frame, y up. Null when an index is not a whole number
// of 1 or more, or names no line the grid has - such a child is not placed.
function cellIn(answer, row, column) {
    const rows = spanBounds(row, answer.rows.length);
    const columns = spanBounds(column, answer.columns.length);
    if (rows === null || columns === null) return null;
    const bottom = answer.rows[rows[1]].top;                              // the lowest row's bottom edge
    const top = answer.rows[rows[0]].top + answer.rows[rows[0]].height;   // the highest row's top edge
    const left = answer.columns[columns[0]].left;
    const right = answer.columns[columns[1]].left + answer.columns[columns[1]].width;
    return [left, bottom, right - left, top - bottom];
}

// ===========================================================================
// A span as 0-based [first, last] into COUNT lines, or null when it names none of them.
function spanBounds(span, count) {
    const first = Array.isArray(span) ? span[0] : span;
    const last = Array.isArray(span) ? span[1] : span;
    if (!Number.isInteger(first) || !Number.isInteger(last)) return null;
    if (first < 1 || last < first || last > count) return null;
    return [first - 1, last - 1];
}

// ===========================================================================
// Whether the file leaves a control visible: the creation's Visible argument first, then a
// property assignment, the last value the app would have - a control the file creates as
// uilabel(parent, 'Visible', 'off') is hidden until a line shows it again.
function isVisible(control) {
    let value = null;
    for (const arg of control.args) {
        if (arg.name === 'Visible' && arg.isLiteral) value = arg.literal;
    }
    for (const prop of control.props) {
        if (prop.name === 'Visible' && prop.isLiteral) value = prop.literal;
    }
    return value !== 'off';
}

// ===========================================================================
// Whether an edit leaves the property as the opened model has it. The values are compared, never
// the text of the line: a Position the file wrote with two spaces between its numbers and a drag
// back over it hold the same four numbers, so the record goes and the file stays as it is. The
// opened value is the model's own - the four numbers positionOf reads, the value text of the last
// assignment - and the edit's is the value it names: [x y w h] for a Position, the text otherwise.
function leavesPropertyAsOpened(model, edit, prop) {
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
function openedValue(model, edit, prop) {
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
function valueWritten(edit, prop) {
    if (prop === 'Position') {
        return Array.isArray(edit.value) ? edit.value.slice() : null;
    }
    return typeof edit.value === 'string' ? edit.value.trim() : null;
}

// ===========================================================================
// Whether two values are the same: the four numbers of a position, one by one, and the text of
// a property.
function sameValue(a, b) {
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b)) return false;
        return a.length === b.length && a.every((value, index) => value === b[index]);
    }
    return a === b;
}

// ===========================================================================
// TEXT with every whole-word app.<from> token replaced by app.<to> - the same rule the
// renameControl op applies to the lines it owns, so a migrated record's anchored expect and
// text match the lines the rename writes.
function renameAppTokens(text, from, to) {
    if (typeof text !== 'string') return text;
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // the look-around shape the noTrace guard's own rules use: the backslash-b word-boundary
    // spelling of the token would read as a UNC path to the guard's scanner
    return text.replace(
        new RegExp(`(?<![A-Za-z0-9_])app\\.${escaped}(?![A-Za-z0-9_])`, 'g'), `app.${to}`);
}

// ===========================================================================
// The value text of the last literal assignment of a property, or null.
function valueTextOf(control, name) {
    let text = null;
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) text = prop.valueText;
    }
    return text;
}

// ===========================================================================
// The method bound to a callback property on a control, or '' when none.
function callbackMethodOf(control, propName) {
    for (const callback of control.callbacks) {
        if (callback.prop === propName) return callback.method;
    }
    return '';
}

// ===========================================================================
// The hour, minute and second of TIME as 'HH:MM:SS' - the clock the status line shows for a save.
function clockOf(time) {
    const date = time instanceof Date && !Number.isNaN(time.getTime()) ? time : new Date();
    const pad = (value) => String(value).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// ===========================================================================
// One sentence for a record the reload dropped because its line no longer matched. An
// addControl record has no line and no control of its own - it names its first component. A
// renameControl record names the pair it would have renamed.
function skippedReloadMessage(op, reason) {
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

// ===========================================================================
// The bytes of the file the server answered: the Uint8Array itself, or its base64 text decoded.
function bytesOf(bytes) {
    if (bytes instanceof Uint8Array) return bytes;
    if (Array.isArray(bytes)) return Uint8Array.from(bytes);
    if (typeof bytes === 'string') {
        const binary = atob(bytes);
        const out = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
        return out;
    }
    throw Object.assign(new Error('open needs the file\'s bytes'), { code: 'OpenFailed' });
}

// The page's session (Task 12, extended by Tasks 13 and 14): one opened app, its bytes read by
// the pure reader, its model parsed by the pure parser, the edits made since it was opened, and
// the placement of every control on the canvas computed once per version by the pure core.
// The placement cluster lives in sessionLayout.mjs, the edit and structural operations in
// sessionOps.mjs (they take the ctx object this factory builds below), and the pure value
// helpers in sessionValues.mjs; this file keeps the state, createSession and the session
// object. Imports stay one direction: this file -> the three modules -> the core.
import { readAppSource, sourceBytes } from '../core/readAppSource.mjs';
import { parseComponents } from '../core/parseComponents.mjs';
import { solveGrid } from '../core/grid.mjs';
import { applyOps } from '../core/applyOps.mjs';
import { validateSave } from '../core/validateSave.mjs';
import { serializeModel } from '../core/serializeModel.mjs';
import { diffLines } from '../core/diffLines.mjs';
import { fittingStep } from './zoom.mjs';
import { emptyLayout, gridParamsOf, layoutOf } from './sessionLayout.mjs';
import { applyDeleteControl, applyOne, applyRenameControl, applyReparentControl, applyReorderControl, pendingKeyOf } from './sessionOps.mjs';
import { clockOf, skippedReloadMessage } from './sessionValues.mjs';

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
 *                   The operation comes from makeOp on the planning model - opened.model,
 *                   or, for a control a pending rename renamed, the renames-only replay
 *                   that knows the new name on the opened file's line numbers
 *                   (modelForPlanning) - and is always replayed on opened.model, never on
 *                   current(): v1 anchors an operation on the text its line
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
 *                   A step that was taken back is made again: every edit of the step is set to the
 *                   value the edit wrote. The step moves to the undo stack and no step is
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
 *                     { name, type, parent, rect, onCanvas, placedByGrid, cell, visible }.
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

    // THE GRID SOLVE. Each layoutOf pass calls solveOf afresh (ruling Q4): the bounded
    // passes must every one receive fresh answers, so there is no per-version solve cache
    // here - the first pass's answers must never be handed to a later pass, and the
    // settled layout alone is cached, once per version, by placement()'s layoutVersion.
    // SOLVE = solveOf(MODEL, ROUGHROWS) answers the map of the model's grids' answers. The
    // grid's outer box comes from its row of ROUGHROWS - the pass's rectsOf run, where the
    // placed rows may be placeholders but every grid's own row stands - and the sizes,
    // padding and spacings from the file through sizeList and numberPropOf. A grid that has
    // no row (its parent chain leaves the figure) is not solved: its children stay unplaced
    // with no line of their own, the way an unplaced parent's children are said today.
    function solveOf(model, roughRows) {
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

    // THE OPS CONTEXT. The edit and structural operations of sessionOps.mjs are the closures
    // this factory used to nest; each now takes this one object as its first parameter, and
    // it carries exactly what those functions read and write of the session's state:
    //   opened          a getter FUNCTION - the file as opened, null when none. open(),
    //                   markSaved() and reapplyReload() replace the object, so the ops call
    //                   ctx.opened() afresh at every use (they only ever read it).
    //   pending         the Map of the pending records, by reference - the ops mutate it in
    //                   place (set, delete, clear) and it is never replaced.
    //   recordValues    the Map of the records' values, by reference - the same rule.
    //   selection       getter and setter ACCESSORS - the ops re-assign the array (a delete
    //                   takes the deleted names out of it, a cancelled draft its own), and a
    //                   function could not carry the write.
    //   undoStack,
    //   redoStack       the history stacks, by reference - the structural ops truncate them
    //                   in place; they are never replaced.
    //   currentVersion  getter and setter ACCESSORS - an applied structural op invalidates
    //                   the current-model cache by resetting the version the cache is keyed
    //                   on (a write only, today).
    //   current         the model as the edits have left it, for the readers that need the
    //                   edits applied - the canvas, the commands, the diagnostics. The ops
    //                   themselves are planned by modelForPlanning, on opened.model or on
    //                   the renames-only replay, never on this model.
    const ctx = {
        opened: () => opened,
        pending,
        recordValues,
        get selection() {
            return selection;
        },
        set selection(value) {
            selection = value;
        },
        undoStack,
        redoStack,
        get currentVersion() {
            return currentVersion;
        },
        set currentVersion(value) {
            currentVersion = value;
        },
        current,
    };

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
        // The edits apply one by one, each mutating the maps in place - so a failure
        // part-way must leave the maps as they were: the snapshots restore them before the
        // failure is answered. The stacks and the version are untouched - the step moves
        // only once every edit of it has gone through. The snapshots are shallow: every
        // arm of applyOne REPLACES map entries with fresh values (pending.set /
        // recordValues.set, deletes aside) and never mutates an entry already in a map.
        const savedPending = new Map(pending);
        const savedRecordValues = new Map(recordValues);
        for (const entry of step.edits) {
            const edit = { kind: entry.kind, control: entry.control, value: entry[field] };
            if (entry.kind === 'setProperty' || entry.kind === 'addCallback') edit.prop = entry.prop;
            if (entry.kind === 'addCallback' && field === 'before' && entry.before === '') {
                edit.clearPending = true;
            }
            const answer = applyOne(ctx, edit);
            if (answer.ok !== true) {
                pending.clear();
                for (const [key, record] of savedPending) pending.set(key, record);
                recordValues.clear();
                for (const [key, value] of savedRecordValues) recordValues.set(key, value);
                return { ok: false, why: answer.why };
            }
        }
        return { ok: true };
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
            const answer = applyOne(ctx, edit);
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
                const answer = applyOne(ctx, edit);
                if (answer.ok !== true) {
                    if (applied > 0) {
                        pushStep(changes);
                        version += 1;
                        notify();
                    }
                    return { ok: false, why: answer.why };
                }
                applied += 1;
                if (edit.kind === 'structural'
                        || edit.kind === 'renameControl' || edit.kind === 'deleteControl'
                        || edit.kind === 'reparentControl' || edit.kind === 'reorderControl') {
                    changes.length = 0;
                } else if (answer.change !== null) {
                    changes.push(answer.change);
                }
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
            const answer = applyRenameControl(ctx, {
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
            const answer = applyDeleteControl(ctx, { kind: 'deleteControl', names });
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
            const answer = applyReparentControl(ctx, { kind: 'reparentControl', name, parent });
            if (answer.ok !== true) return { ok: false, why: answer.why };
            version += 1;
            notify();
            return { ok: true };
        },

        // The reorder, planned at the press and joined under reorder:<name>: the control's
        // block group moves past its neighbour's. The boundary refusals - first backward,
        // last forward - are the planner's, the words the layer buttons say (Task 6).
        reorderControl(name, direction) {
            const answer = applyReorderControl(ctx, { kind: 'reorderControl', name, direction });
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
            const entries = [...pending.entries()];
            const ops = entries.map(([, op]) => op);
            const bytes = bytesOf(file.bytes);
            const name = typeof file.name === 'string' ? file.name : opened.name;
            const source = readAppSource(bytes, name);
            const diskModel = parseComponents(source);
            const [, report] = applyOps(diskModel, ops);
            const skipped = [];
            pending.clear();
            recordValues.clear();
            for (let index = 0; index < entries.length; index += 1) {
                const [key, op] = entries[index];
                if (report.applied[index] !== true) {
                    const entry = report.skipped.find((row) => row.opIndex === index + 1);
                    skipped.push(skippedReloadMessage(op, entry?.reason ?? ''));
                    continue;
                }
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
            let hadDraftOrStructural = false;
            for (const op of pending.values()) {
                if (op !== null && typeof op === 'object' && (op.kind === 'addControl'
                        || op.kind === 'renameControl' || op.kind === 'deleteControl'
                        || op.kind === 'reparentControl' || op.kind === 'reorderControl')) {
                    hadDraftOrStructural = true;
                    break;
                }
            }
            if (hadDraftOrStructural) {
                undoStack.length = 0;
                redoStack.length = 0;
            }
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

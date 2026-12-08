// The gestures of the page (Tasks 14, 16, 17, 18, 21 and 22): a press selects the smallest control
// under the point - with Ctrl or Shift it toggles the control in or out of the selection - a
// press on the empty canvas draws a rubber band that selects what it fully encloses, a drag
// moves the selection inside its parents and snaps it, a press on a resize handle resizes the
// single selection, the arrow keys nudge the selection and Esc ends a gesture in progress, and
// the release records one call of edits - one step of the history. No node: import and no file
// access - the page loads this module.
import { rectsOf, canMove, clampDelta } from '../core/rectsOf.mjs';
import { resizeRect, clampResizeDelta } from '../core/resizeRect.mjs';
import { controlRects } from '../core/controlRects.mjs';
import { selectAt } from '../core/selectAt.mjs';
import { selectInBand } from '../core/selectInBand.mjs';
import { makeAddControl, parentUnderPointer } from '../core/place.mjs';
import { dragDelta } from '../core/snapMove.mjs';
import { METRICS } from '../core/metrics.mjs';
import { isAnonymousName } from '../core/anonymousControls.mjs';
import { drawableAreaOf, drawableOriginOf } from '../core/drawable.mjs';
import { stepFrom } from './zoom.mjs';
import { dialogLive } from './dialogs.mjs';

export { drawableAreaOf };

// A release over the canvas viewport but outside the app root: the margin is not part of the
// app, so nothing is placed and the status line says so (the shelved design's rule of 7.2).
const OUTSIDE_ROOT = '请在应用内放置';

// The wheel's own step: a deltaY of 100 or more in size is a step by itself, smaller deltas are
// summed until they reach it, and a sum is dropped when half a second passes without an event.
const WHEEL_STEP = 100;
const WHEEL_DROP_MS = 500;

/**
 * BIND = bindGestures(ROOT, SESSION, OPTIONS = {}) binds the pointer gestures of the canvas.
 * ROOT is the page's scroll container #canvas, and the events are bound there:
 *
 *   - pointerdown  the event's place relative to #appRoot, divided by the zoom and with y flipped,
 *                  is a point of the app-root frame and goes to selectAt over the rectangles of
 *                  the controls the page draws. A press without Ctrl or Shift selects the control
 *                  under the point alone (session.select([name])) - unless that control is already
 *                  one of the selection, which is kept whole, so a group is dragged from any of
 *                  its members. A press with Ctrl, or with Shift, on a control toggles it in or
 *                  out of the selection (session.toggle(name)), and a drag that follows moves
 *                  whatever the toggle left selected. A hit on empty canvas - with a modifier or
 *                  without - starts a rubber band instead of selecting. A press whose target is a
 *                  resize handle (a .hh with data-handle) starts a resize of the single selected
 *                  control instead of a drag: the selection stays as it is, and the gesture holds
 *                  the handle and the control's row as the press caught it. A press on a handle
 *                  changes no selection. A press whose target is a tab title - an element
 *                  carrying data-tab, on the strip of a tab group - shows that tab
 *                  (session.showTab(group, tab)) and selects the tab alone
 *                  (session.select([tab])), before any hit test: the title stands on the tab
 *                  group's own drawing, and the hit test would take the press for a press on the
 *                  group. Such a press starts no drag, no resize and no band. Every press is
 *                  cancelled - preventDefault - and the
 *                  cancel keeps the browser from taking the focus out of a field, so the press
 *                  blurs first whatever holds the focus outside ROOT: a press on the canvas gives
 *                  the canvas its keys back.
 *   - pointermove  a drag moves the selection as one: the delta of EVERY drag is dragDelta(rows,
 *                  the names that move, the pointer's delta, { snap: options.snapOn(),
 *                  grid: options.gridOn() }) - the grid first, the snap second, clampDelta
 *                  third - and each selected control that can be dragged is translated by its
 *                  delta, whole pixels; z-order above its neighbours while it moves. The guides
 *                  of the drag are put inside #appRoot while it is live and a snap holds, and
 *                  the sentence of `by` and `correction` is announced at every move. A resize
 *                  moves the element's left, top, width and height to resizeRect of the caught
 *                  row and the delta of clampResizeDelta, rounded, each move computed from the
 *                  row and the pointer's whole delta since the press - never incrementally; top
 *                  is the app root's height less the rectangle's top, the one flip of y. A
 *                  resize neither snaps nor lands on the grid. Nothing is recorded here.
 *   - pointerup    the gesture ends; the delta it records is the place of THIS event against the
 *                  place of the press through dragDelta - never the last move's, so a release
 *                  away from the last move lands the control where the pointer was let go. A
 *                  drag's delta other than [0, 0] becomes one session.applyEdits call with one
 *                  edit per control moved - { kind: 'setPosition', control, value }, the value
 *                  [x y w h] in the parent's frame - so a drag of three controls is one step of
 *                  the history (Task 22); a resize's rectangle other than the caught row's
 *                  becomes one such call too. A drag or a resize that ends where it started
 *                  records nothing and leaves the file unchanged (design 9.7). A refused
 *                  operation's reason is said on the status line.
 *   - pointercancel, lostpointercapture
 *                  the gesture ends without a record, and the elements go back where they stood.
 *   - keydown      the keyboard of the canvas, bound on the document: an arrow key moves every
 *                  selected control that canMove by METRICS.nudge, or METRICS.nudgeFast with
 *                  Shift, up towards the top of the app - ArrowUp is [0, 1] in the file, whose y
 *                  counts up - each keydown one move, so a key held down repeats. The delta is
 *                  clampDelta's alone: a nudge is never snapped and the grid does not catch it,
 *                  it is worth exactly its pixels, and a delta clamped to [0, 0] records nothing.
 *                  Otherwise the move becomes one applyEdits call with one edit per control, a
 *                  setPosition in the parent's frame, as a drag's release does - so a nudge is
 *                  one step of the history. Esc ends a gesture that is live - a
 *                  drag, a resize - as a cancelled pointer does: the elements go back and nothing
 *                  is recorded, and the pointerup that follows finds no gesture. A key with Ctrl,
 *                  Alt or Meta held - the page's shortcuts are Ctrl's - a key whose target is a
 *                  field (an input, a textarea, a select, anything contentEditable), and a key
 *                  that comes while a dialog is live (dialogs.mjs's guard) are left to the
 *                  page, as is every key the canvas does not use.
 *   - wheel        with Ctrl held, one step of ZOOM_STEPS per gesture of the wheel, taken around
 *                  the pointer: the file point under the pointer is read before the step and put
 *                  back under it after, the canvas scrolling by the difference, each way, as far
 *                  as it can scroll - the browser clamps - and when the app fits the canvas
 *                  nothing can scroll, and the app root stays where it is, at its margin. The
 *                  listener stands on ROOT with passive: false, and the event is prevented -
 *                  without it the default would be the browser's own zoom of the page. While a
 *                  gesture is live - a drag or a resize - the wheel takes no step, the default
 *                  still prevented and the sum left as it was: the press and the release of a
 *                  gesture are read as file points with the zoom of their moment, so a step
 *                  between them would write a delta other than the one the owner dragged. An
 *                  event whose deltaY is 100 or more in size is one step; smaller deltas are
 *                  summed until they reach 100, and a sum is dropped when half a second passes
 *                  without an event. A negative deltaY is a step up. At an end of the steps
 *                  stepFrom answers the same step: nothing is announced and nothing is redrawn.
 *                  The zoom is for the eye alone - setZoom announces and does not grow
 *                  version - so the rectangles and the deltas of the gestures stay in file
 *                  pixels.
 *
 * OPTIONS is { snapOn, gridOn, tool }: the two functions without arguments, which the page binds
 * to the switches #swSnap and #swGrid, and TOOL - the page's palette side of the place gesture
 * (Task 37b): { armedKind, retire }, where armedKind answers the kind the tool is armed for
 * ({ type, variant, word }) or null, and retire consumes it after a place. While armedKind
 * answers a kind, a press anywhere on the canvas places there at once - no drag, no resize and
 * no band starts - and bindGestures answers placeAt(clientX, clientY) beside destroy(), which
 * the page wires for the palette's press-drag release, whose press never reaches the canvas.
 * Without it the defaults of the page hold - 吸附 on and 网格
 * off. The gesture layer reads no element of the page by its id: whether a dialog has the
 * keys it asks dialogs.mjs's guard.
 *
 * While a gesture is live, the events that end it - pointerup, pointercancel and
 * lostpointercapture - are heard on the document, not on ROOT, so a release anywhere in the page
 * ends the gesture and a lost capture does not leave it live.
 *
 * While any gesture is live - a drag, a resize or a band - the overlay of the handles is hidden,
 * and it is shown again when the gesture ends: renderCanvas holds the overlay, and the gesture
 * says 'hide' and 'show' with a 'designer-handles' CustomEvent on ROOT. The review of Task 14
 * found the handles standing at the rectangle of before a drag.
 *
 * The band of a press on the empty canvas is one div.band inside #appRoot, from the press to the
 * pointer, in file pixels: a dashed outline that keeps its 1 px on the screen at every zoom (the
 * stylesheet divides by --zoom), and takes no pointer. The selection is not touched before the
 * release. At the release the band's rectangle [x y w h] in the app-root frame - the smaller x
 * and y, the distances - goes to selectInBand over the rows as the press caught them, and what
 * it fully encloses, in the table's order, replaces the selection (session.select(names)). A
 * band that ends where it began is a click on the empty canvas and clears the selection. The
 * band is taken down at every end of the gesture - the release, a cancelled pointer, a lost
 * capture, Esc, destroy().
 *
 * The guides of a snap are div.gd.v and div.gd.h inside #appRoot: a vertical guide at the pos,
 * spanning the app root's height, a horizontal one at the root's height less the pos, spanning
 * its width. They are put up while a drag is live and a snap holds, and taken down when the
 * gesture ends, every way it ends; they take no pointer.
 *
 * The sentence of a snap is announced with a 'designer-snap' CustomEvent on ROOT whose detail
 * is the text - 吸附 x <dx> px · y <dy> px or 网格 x <dx> px · y <dy> px, the rule that moved
 * the lead and its correction, signed, in file pixels - and an empty detail when nothing moved
 * the lead or the gesture ends, so the bar's default comes back. The page keeps the text and
 * writes it through the status bar's snapText, the way it keeps the status line's sentence.
 *
 * translate writes file pixels and no zoom: the dragged element stands inside the scaled
 * #appRoot, where a pixel of the element's own transform is a pixel of the file - the pointer's
 * delta comes in file pixels already (filePoint divides it by the zoom), so the element moves
 * on the screen exactly as far as the pointer does, at 50 % as at 200 %.
 *
 * A resize the ROUNDED delta refuses - only a control of a fractional size can meet that, where
 * Math.round crosses the ten by ten the clamp keeps by construction - is answered again on the
 * clamp's own delta, unrounded, and that rectangle is what the element follows and the release
 * records. Any other refusal puts the element back and records nothing, and neither refusal is
 * said on the status line: v1's reasons are English and the page shows Chinese.
 *
 * A control can be dragged - and resized, for canMove is the one rule - when the file gives it a
 * literal Position, a uigridlayout does not place it, and it is not a tab or the figure. A
 * control that cannot be dragged says why on the status line, through the page's status bar: it
 * dispatches a 'designer-status' CustomEvent on ROOT whose detail is the sentence -
 * 「此控件由网格布局放置」 for a control a grid places, 「选项卡不能拖动」 for a tab, and
 * 「此控件没有 Position 行，不能拖动」 for a control the file places by nothing. The page shows
 * that sentence, so nothing else is global. A selection that MIXES movable controls with an
 * immovable member is dragged by its movable members, and the immovable member's sentence is
 * said once, at the first move of the drag; a command over the same selection stays a whole
 * refusal (commands.mjs's rule 1 - an alignment of a part is not the alignment of the group).
 *
 * Nothing is written anywhere and nothing from the file is evaluated. destroy() removes the
 * pointer listeners and the keyboard's keydown, clears any translation, resize or band that is
 * on the screen and drops the gesture in progress; it is idempotent.
 */
export function bindGestures(root, session, { snapOn = () => true, gridOn = () => false, tool = null } = {}) {
    let stopped = false;
    let gesture = null;
    const doc = root.ownerDocument ?? document;

    // The listeners that end a gesture, on the document: a release, a cancel or a lost capture
    // anywhere in the page ends it. They are attached while a gesture is live, and no longer.
    function listenForEnd(active) {
        const method = active ? 'addEventListener' : 'removeEventListener';
        doc[method]('pointerup', onPointerUp, true);
        doc[method]('pointercancel', onPointerCancel, true);
        doc[method]('lostpointercapture', onPointerCancel, true);
    }

    // A press on the canvas is cancelled - preventDefault, the drag's rule since Task 14 - and
    // the cancel keeps the browser from taking the focus out of whatever holds it outside the
    // canvas, as a click elsewhere would: a click on a field of the status bar left the focus
    // there after a press on a control, and the keys that followed were the field's. The press
    // blurs it itself, before anything else of the press, so a press gives the canvas its keys
    // back; a focus the canvas already holds is left alone.
    function giveKeysBack() {
        const active = doc.activeElement;
        if (!(active instanceof Element) || active === doc.body || root.contains(active)) return;
        active.blur();
    }

    function onPointerDown(event) {
        // A second pointer while a gesture is live - a pen during a mouse drag - starts
        // nothing: the live gesture keeps its press, its rows and its release.
        if (stopped || event.button !== 0 || gesture !== null) return;
        giveKeysBack();
        // An armed place press (Task 37b): the press itself places, the tool is consumed, and
        // no drag, no resize and no band starts. The strip of a tab group is canvas like the
        // rest - the rule of 7.2 is a press on the canvas, wherever on it.
        const armed = tool === null ? null : tool.armedKind();
        if (armed !== null) return placePress(event, armed);
        // A press on a tab's title shows that tab and selects it, before any hit test: the
        // strip stands on the tab group's own drawing, and the hit test would take the press
        // for a press on the group (design 9.4). The press starts no drag, no resize and no
        // band.
        const title = event.target instanceof Element ? event.target.closest('[data-tab]') : null;
        if (title !== null) {
            event.preventDefault();
            session.showTab(title.dataset.group, title.dataset.tab);
            session.select([title.dataset.tab]);
            return;
        }
        const canvas = root.querySelector('#appRoot');
        const model = session.current();
        if (canvas === null || model === null) return;
        const view = session.state();
        if (view.root.length !== 2) return;
        const table = placementRows(model, view);
        if (table === null) return;

        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);

        const handle = handleOf(event.target);
        if (handle !== '') return startResize(event, handle, point, table, view);

        const hit = selectAt(table.rows, point);
        event.preventDefault();

        if (hit === '') return startBand(event, point, table, view);

        if (event.ctrlKey || event.shiftKey) {
            session.toggle(hit);
        } else if (!view.selection.includes(hit)) {
            session.select([hit]);
        }

        // The drag moves the whole selection, each control measured from where it is now.
        // A selection that MIXES movable controls with an immovable member (a tab, a control
        // a grid places, a control with no Position line) moves its movable members, and the
        // immovable member's sentence is said once, at the first move - the owner's rule,
        // where a command over the same selection stays a whole refusal (an alignment of a
        // part is not the alignment of the group).
        const now = session.state();
        const byName = new Map(model.controls.map((control) => [control.name, control]));
        const movable = [];
        for (const name of now.selection) {
            const control = byName.get(name);
            const row = table.absolute.get(name);
            if (control === undefined || row === undefined) continue;
            if (!canMove(control)) continue;
            movable.push({ name, row, element: elementOf(root, name) });
        }
        const selected = now.selection
            .map((name) => byName.get(name))
            .filter((control) => control !== undefined);
        const immovable = selected.filter((control) => !canMove(control));
        const refusal = selected.length > 0 && immovable.length > 0 ? refusalFor(immovable) : '';

        gesture = {
            kind: 'drag',
            start: point,
            rows: table.rows,
            absolute: table.absolute,
            movable,
            refusal,
            refused: false,
        };
        listenForEnd(true);
        showHandles(root, false);
        capture(event);
    }

    // A press on a handle resizes the single selected control: the gesture holds the handle and
    // the control's row as the press caught it, and every move computes from that row and the
    // pointer's whole delta. A control the handles are not drawn for resizes not.
    function startResize(event, handle, point, table, view) {
        const model = session.current();
        const name = view.selection.length === 1 ? view.selection[0] : '';
        const control = name === '' ? undefined
            : model.controls.find((entry) => entry.name === name);
        const row = name === '' ? undefined : table.absolute.get(name);
        if (control === undefined || row === undefined || !canMove(control)) return;
        event.preventDefault();
        gesture = {
            kind: 'resize',
            handle,
            name,
            row,
            start: point,
            rows: table.rows,
            absolute: table.absolute,
            element: elementOf(root, name),
            refused: false,
        };
        listenForEnd(true);
        showHandles(root, false);
        capture(event);
    }

    // A press on the empty canvas - a modifier changes nothing here: a band replaces - starts a
    // rubber band. The selection is left as it is until the release; the band goes up at once,
    // a point at the press.
    function startBand(event, point, table, view) {
        gesture = {
            kind: 'band',
            start: point,
            rows: table.rows,
        };
        listenForEnd(true);
        showHandles(root, false);
        showBand(root.querySelector('#appRoot'), view, point, point);
        capture(event);
    }

    // The place press of an armed tool (Task 37b): the press converts like any canvas press and
    // places at once - the placement is placeAt's, which the page wires for the palette's
    // release as well. No gesture starts, so nothing listens for the release.
    function placePress(event, armed) {
        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        if (session.current() === null || view.root.length !== 2) return;
        event.preventDefault();
        placeAt(armed, event.clientX, event.clientY);
    }

    // The placement (Task 37b). The parent is the rule of 7.3: the smallest control under the
    // point the way a selecting click sees it, then parentUnderPointer over the model's controls
    // with the showing tab of each group flagged - the page knows it from the placement, whose
    // onCanvas says which tab the page draws. makeAddControl plans the op - the clamp and the
    // 20 px refusal of the core - and the session takes it as its addControl record; the new
    // control is selected, the tool consumed, and the status line says what was added. A point
    // outside the app root, in the viewport's margin, places nothing and says so; a refused
    // drop says why. Either way the tool stays armed. Answers whether a control was placed.
    function placeAt(armed, clientX, clientY) {
        const canvas = root.querySelector('#appRoot');
        const model = session.current();
        const view = session.state();
        if (canvas === null || model === null || view.root.length !== 2) return false;
        const point = pointAt(clientX, clientY, canvas.getBoundingClientRect(), view.zoom);
        const [rootW, rootH] = view.root;
        if (point[0] < 0 || point[0] > rootW || point[1] < 0 || point[1] > rootH) {
            say(root, OUTSIDE_ROOT);
            return false;
        }
        const table = placementRows(model, view);
        if (table === null) return false;
        const hit = selectAt(table.rows, point);
        const rows = view.controls.map((entry) => ({
            name: entry.name,
            type: entry.type,
            parent: entry.parent,
            shown: entry.type === 'uitab' && entry.onCanvas === true,
        }));
        const parent = parentUnderPointer(rows, hit);
        const [op, reason] = makeAddControl(model, {
            type: armed.type, variant: armed.variant, parent, point,
        });
        if (op === null) {
            say(root, reasonToChinese(reason));
            return false;
        }
        const answer = session.applyEdit({
            kind: 'addControl',
            parent: op.parent,
            position: op.position,
            components: op.components,
        });
        if (answer.ok !== true) {
            say(root, reasonToChinese(answer.why));
            return false;
        }
        session.select([op.components[0].name]);
        if (tool !== null) tool.retire();
        say(root, `已添加${armed.word} ${op.components[0].name}，未保存`);
        return true;
    }

    function onPointerMove(event) {
        if (stopped || gesture === null) return;
        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);
        const raw = [point[0] - gesture.start[0], point[1] - gesture.start[1]];

        if (gesture.kind === 'resize') return moveResize(raw, view);
        if (gesture.kind === 'band') return showBand(canvas, view, gesture.start, point);

        const drag = dragDelta(gesture.rows, gesture.movable.map((item) => item.name), raw, snapOptions());

        // The sentence of an immovable member, said once at the first move - whether or not
        // the drag also has movable members to move.
        if (gesture.refusal !== '' && !gesture.refused) {
            gesture.refused = true;
            say(root, gesture.refusal);
        }
        if (gesture.movable.length === 0) return;
        translate(gesture.movable, drag.delta);
        showGuides(canvas, drag.guides, view.root[1]);
        saySnap(root, snapSentence(drag));
    }

    // The switches of the page, read at every move and at the release: the gesture layer reads
    // no element of the page by its id.
    function snapOptions() {
        return { snap: snapOn(), grid: gridOn() };
    }

    // One move of a live resize: the delta is clampResizeDelta of the pointer's delta, rounded,
    // and the rectangle is resizedRect of the caught row - the element's left, top, width and
    // height follow it on the screen, and nothing is recorded here. A refusal puts the element
    // back where the canvas drew it and marks the gesture, whose release will record nothing;
    // only a refusal of both the rounded and the unrounded delta reaches it.
    function moveResize(raw, view) {
        const clamped = clampResizeDelta(gesture.rows, gesture.name, gesture.handle, raw);
        const delta = [Math.round(clamped[0]), Math.round(clamped[1])];
        const [out, reason] = resizedRect(gesture.row, gesture.handle, delta, clamped);
        if (reason !== '') {
            gesture.refused = true;
            placeResize(gesture.element, gesture.row, view.root[1]);
            return;
        }
        placeResize(gesture.element, out, view.root[1]);
    }

    function onPointerUp(event) {
        if (gesture === null) return;
        const ended = gesture;
        gesture = null;
        listenForEnd(false);
        releaseCapture(event);
        if (ended.kind === 'resize') endResize(ended, event);
        else if (ended.kind === 'band') endBand(ended, event);
        else endDrag(ended, event);
        endSnap();
        showHandles(root, true);
    }

    // The end of a drag: the elements go back where they stood, and the delta of the release
    // becomes one applyEdits call, one edit per control moved. A single-control drag whose
    // release lands ON a different container that positions children by pixels becomes the
    // reparent op instead (design 7.8), the same parentUnderPointer machinery the placement
    // uses; a drop anywhere else moves as today, so a panel child dropped on the empty
    // canvas still moves within its panel. The release over the dragged control's own
    // subtree of the rows the press caught is one of those anywhere-else drops - the
    // element followed the pointer, so a panel released over itself, over one of its own
    // children, or over a grandchild, is a move within the parent it already has, and a
    // zero delta changes nothing (9.7). The container the drop is compared against is the
    // control's own pixel container: parentUnderPointer never answers a button group or a
    // tab group, so a child of one is compared against the first pixel container above it,
    // and a drop that stayed inside that container moves the child instead of tearing it
    // out of its group.
    function endDrag(ended, event) {
        translate(ended.movable, [0, 0]);
        if (ended.movable.length === 0) return;

        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);

        if (ended.movable.length === 1) {
            const name = ended.movable[0].name;
            const hit = selectAt(ended.rows, point);
            if (hit !== '' && !chainHolds(view.controls, hit, name)) {
                const rows = view.controls.map((entry) => ({
                    name: entry.name,
                    type: entry.type,
                    parent: entry.parent,
                    shown: entry.type === 'uitab' && entry.onCanvas === true,
                }));
                const dropParent = parentUnderPointer(rows, hit);
                const model = session.current();
                const control = model === null ? undefined
                    : model.controls.find((entry) => entry.name === name);
                if (control !== undefined
                        && (dropParent === '$root' ? '' : dropParent) !== pixelAbove(rows, control)) {
                    const answer = session.reparentControl(name, dropParent);
                    if (answer.ok !== true) say(root, structuralRefusalZh(answer.why));
                    else say(root, dropParent === '$root' ? '已移入 应用根' : `已移入 ${dropParent}`);
                    return;
                }
            }
        }

        const delta = recordedDelta(ended, point, snapOptions());
        if (delta[0] === 0 && delta[1] === 0) return;

        const movableNames = new Set(ended.movable.map((item) => item.name));
        const edits = [];
        for (const item of ended.movable) {
            let ancestorSelected = false;
            for (const other of movableNames) {
                if (other !== item.name && chainHolds(view.controls, item.name, other)) {
                    ancestorSelected = true;
                    break;
                }
            }
            if (ancestorSelected) continue;
            edits.push({
                kind: 'setPosition',
                control: item.name,
                value: filePositionOf(item.row, delta, ended.absolute),
            });
        }
        const answer = session.applyEdits(edits);
        if (answer.ok !== true) say(root, structuralRefusalZh(answer.why));
    }

    // The end of a resize: the delta is taken from the place of the release against the place of
    // the press, as a drag's is; a rectangle other than the caught row's becomes one applyEdits
    // call with a setPosition in the parent's frame, and the rectangle of the row changes nothing. A
    // gesture a refusal marked records nothing. The element goes back where the canvas drew it
    // in every case; an edit's redraw replaces it at once.
    function endResize(ended, event) {
        const view = session.state();
        placeResize(ended.element, ended.row, view.root[1]);
        if (ended.refused) return;

        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);
        const raw = [point[0] - ended.start[0], point[1] - ended.start[1]];
        const clamped = clampResizeDelta(ended.rows, ended.name, ended.handle, raw);
        const delta = [Math.round(clamped[0]), Math.round(clamped[1])];
        const [out] = resizedRect(ended.row, ended.handle, delta, clamped);
        if (out.x === ended.row.x && out.y === ended.row.y
                && out.w === ended.row.w && out.h === ended.row.h) return;

        const answer = session.applyEdits([{
            kind: 'setPosition',
            control: ended.name,
            value: fileRectOf(ended.row, out, ended.absolute),
        }]);
        if (answer.ok !== true) say(root, structuralRefusalZh(answer.why));
    }

    // The end of a band: the band goes off the screen, and the rectangle from the press to the
    // place of the release - the smaller x and y, the distances - selects what it fully
    // encloses, over the rows as the press caught them. A band that ends where it began is a
    // click on the empty canvas and clears the selection.
    function endBand(ended, event) {
        removeBand(root);
        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);
        if (point[0] === ended.start[0] && point[1] === ended.start[1]) {
            session.select([]);
            return;
        }
        const band = [
            Math.min(ended.start[0], point[0]),
            Math.min(ended.start[1], point[1]),
            Math.abs(point[0] - ended.start[0]),
            Math.abs(point[1] - ended.start[1]),
        ];
        session.select(selectInBand(ended.rows, band));
    }

    function onPointerCancel() {
        if (gesture === null) return;
        const ended = gesture;
        gesture = null;
        listenForEnd(false);
        if (ended.kind === 'resize') restoreResize(ended);
        else if (ended.kind === 'band') removeBand(root);
        else translate(ended.movable, [0, 0]);
        endSnap();
        showHandles(root, true);
    }

    // The element of a cancelled resize goes back where the canvas drew it.
    function restoreResize(ended) {
        const view = session.state();
        placeResize(ended.element, ended.row, view.root[1]);
    }

    // The arrows the keyboard moves the selection by, in file pixels: up is towards the top of
    // the app, and the file counts y up from the app root's bottom, so ArrowUp is [0, 1].
    const ARROWS = new Map([
        ['ArrowLeft', [-1, 0]],
        ['ArrowUp', [0, 1]],
        ['ArrowRight', [1, 0]],
        ['ArrowDown', [0, -1]],
    ]);

    // One keydown on the document: an arrow moves the selection, Esc ends a gesture that is
    // live, and every other key - with Ctrl, Alt or Meta held (the page's shortcuts are Ctrl's),
    // on a field, while a dialog is open, or one the canvas does not use - is left to the page.
    function onKeyDown(event) {
        if (stopped) return;
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (isField(event.target)) return;
        if (dialogLive(doc) !== null) return;
        if (event.key === 'Escape') {
            if (gesture !== null) {
                onPointerCancel();
                event.preventDefault();
            }
            return;
        }
        // A gesture is live - a drag, a resize, a band: Delete and the arrows do nothing,
        // for they would act on the rows the press caught, and the release would overwrite
        // the nudge while its history step stood. Cancelling stays Escape's alone.
        if (gesture !== null) return;
        // THE DELETE KEY (design 7.8): Delete or Backspace on the selection deletes the
        // primary selection; a draft's delete cancels its placement op instead (design 7.2).
        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            deleteSelection();
            return;
        }
        const way = ARROWS.get(event.key);
        if (way === undefined) return;
        event.preventDefault();
        const step = event.shiftKey ? METRICS.nudgeFast : METRICS.nudge;
        nudgeSelection([way[0] * step, way[1] * step]);
    }

    // One arrow's move: clampDelta alone on the rows of the placement - a nudge is never snapped
    // and the grid does not catch it, it is worth exactly its pixels - then one applyEdits call
    // with one edit per selected control that can be moved, a setPosition in the parent's frame,
    // as a drag's release does. A delta of [0, 0] records nothing.
    function nudgeSelection(delta) {
        const model = session.current();
        if (model === null || root.querySelector('#appRoot') === null) return;
        const view = session.state();
        if (view.root.length !== 2 || view.selection.length === 0) return;
        const table = placementRows(model, view);
        if (table === null) return;

        const byName = new Map(model.controls.map((control) => [control.name, control]));
        const names = [];
        for (const name of view.selection) {
            const control = byName.get(name);
            if (control === undefined || !canMove(control)) continue;
            if (table.absolute.get(name) === undefined) continue;
            names.push(name);
        }
        if (names.length === 0) return;

        const clamped = clampDelta(table.rows, names, delta);
        if (clamped[0] === 0 && clamped[1] === 0) return;
        const nameSet = new Set(names);
        const edits = [];
        for (const name of names) {
            let ancestorSelected = false;
            for (const other of nameSet) {
                if (other !== name && chainHolds(view.controls, name, other)) {
                    ancestorSelected = true;
                    break;
                }
            }
            if (ancestorSelected) continue;
            edits.push({
                kind: 'setPosition',
                control: name,
                value: filePositionOf(table.absolute.get(name), clamped, table.absolute),
            });
        }
        const answer = session.applyEdits(edits);
        if (answer.ok !== true) say(root, structuralRefusalZh(answer.why));
    }

    // One press of Delete or Backspace: the primary selection - the last name picked - goes
    // to session.deleteControl, which cancels a draft's placement op instead of planning a
    // delete of one. The page's word says which of the two happened; a refusal's reason is
    // mapped and said.
    function deleteSelection() {
        const view = session.state();
        if (view.root.length !== 2) return;
        if (view.selection.length === 0) {
            say(root, '没有选中控件');
            return;
        }
        const primary = view.selection[view.selection.length - 1];
        let draft = false;
        for (const op of session.pending.values()) {
            if (op !== null && typeof op === 'object' && op.kind === 'addControl'
                    && Array.isArray(op.components)
                    && op.components.some((comp) => comp !== null && typeof comp === 'object'
                        && comp.name === primary)) {
                draft = true;
                break;
            }
        }
        const answer = session.deleteControl([primary]);
        if (answer.ok !== true) {
            say(root, structuralRefusalZh(answer.why));
            return;
        }
        say(root, draft ? `已取消放置 ${primary}` : `已删除 ${primary}，未保存`);
    }

    // The wheel: the sum of the small deltas since the last step, and the timer that drops it.
    let wheelSum = 0;
    let wheelDrop = null;

    function dropWheelSum() {
        if (wheelDrop !== null) {
            clearTimeout(wheelDrop);
            wheelDrop = null;
        }
    }

    // One wheel event on ROOT: Ctrl held takes a step of the zoom - one step per gesture, an
    // event whose deltaY is 100 or more in size by itself, smaller deltas summed until they
    // reach it, a sum dropped half a second after its last event - and the default, the
    // browser's own zoom of the page, is prevented. Without Ctrl the canvas scrolls as it does.
    // While a gesture is live the wheel takes no step, the sum left as it was: the press and
    // the release of a gesture are read as file points with the zoom of their moment, so a
    // step between them would write a delta other than the one the owner dragged.
    function onWheel(event) {
        if (stopped || !event.ctrlKey) return;
        event.preventDefault();
        if (gesture !== null) return;
        if (Math.abs(event.deltaY) >= WHEEL_STEP) {
            wheelSum = 0;
            dropWheelSum();
            zoomStep(event.deltaY < 0 ? 1 : -1, event.clientX, event.clientY);
            return;
        }
        wheelSum += event.deltaY;
        if (Math.abs(wheelSum) >= WHEEL_STEP) {
            const direction = wheelSum < 0 ? 1 : -1;
            wheelSum = 0;
            dropWheelSum();
            zoomStep(direction, event.clientX, event.clientY);
            return;
        }
        dropWheelSum();
        wheelDrop = setTimeout(() => {
            wheelSum = 0;
            wheelDrop = null;
        }, WHEEL_DROP_MS);
    }

    // One step of the zoom around the pointer: the file point under the pointer is read before
    // the step and put back under it after - the canvas scrolls by the difference, each way, as
    // far as it can scroll, the browser clamping. At an end of the steps stepFrom answers the
    // same step: nothing is announced and nothing is redrawn.
    function zoomStep(direction, clientX, clientY) {
        const view = session.state();
        const zoom = stepFrom(view.zoom, direction);
        if (zoom === view.zoom) return;
        const before = root.querySelector('#appRoot');
        if (before === null) return;
        const caught = before.getBoundingClientRect();
        const fileX = (clientX - caught.left) / view.zoom;
        const fileY = (clientY - caught.top) / view.zoom;

        session.setZoom(zoom);

        const after = root.querySelector('#appRoot');
        if (after === null) return;
        const scaled = after.getBoundingClientRect();
        root.scrollLeft += scaled.left + fileX * zoom - clientX;
        root.scrollTop += scaled.top + fileY * zoom - clientY;
    }

    // The end of a gesture, every way it ends: the guides come down and the snap text is said
    // empty, so the bar's default comes back - beside the handles, which are shown again.
    function endSnap() {
        const canvas = root.querySelector('#appRoot');
        if (canvas !== null) showGuides(canvas, [], 0);
        saySnap(root, '');
    }

    function capture(event) {
        if (typeof root.setPointerCapture !== 'function') return;
        try {
            root.setPointerCapture(event.pointerId);
        } catch {
            // no capture; the listeners on ROOT still see every move inside the canvas
        }
    }

    function releaseCapture(event) {
        if (typeof root.releasePointerCapture !== 'function') return;
        try {
            root.releasePointerCapture(event.pointerId);
        } catch {
            // it was never captured
        }
    }

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('wheel', onWheel, { passive: false });
    doc.addEventListener('keydown', onKeyDown);

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('pointermove', onPointerMove);
            root.removeEventListener('wheel', onWheel);
            doc.removeEventListener('keydown', onKeyDown);
            listenForEnd(false);
            dropWheelSum();
            if (gesture !== null) {
                const ended = gesture;
                gesture = null;
                if (ended.kind === 'resize') restoreResize(ended);
                else if (ended.kind === 'band') removeBand(root);
                else translate(ended.movable, [0, 0]);
                endSnap();
                showHandles(root, true);
            }
        },

        // The placement of an armed tool at a pointer place (Task 37b): the page wires it for
        // the palette's release, whose press-drag starts on a leaf and never reaches the
        // canvas's own pointerdown. TOOL - { armedKind, retire } - is the palette's side.
        placeAt(clientX, clientY) {
            const armed = tool === null ? null : tool.armedKind();
            if (armed === null) return false;
            return placeAt(armed, clientX, clientY);
        },
    };
}

// ===========================================================================
// True when TARGET is a field the keys belong to: an input, a textarea, a select, or anything
// contentEditable. The keyboard of the canvas leaves such a key to the page, and the page's own
// keys - the undo and the redo - leave it to the field as well.
// Exported for the page of Task 22, which asks the same question of a key.
export function isField(target) {
    if (!(target instanceof Element)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

// ===========================================================================
// The delta a release records: dragDelta of the place of the release against the place of the
// press - the same rule a live move follows, with the snap and the grid of the page's switches.
function recordedDelta(ended, point, options) {
    const raw = [point[0] - ended.start[0], point[1] - ended.start[1]];
    return dragDelta(ended.rows, ended.movable.map((item) => item.name), raw, options).delta;
}

// ===========================================================================
// The event's place as a point of the app-root frame: relative to #appRoot, divided by the zoom,
// and y flipped - the file counts y up from the bottom.
function filePoint(event, box, zoom) {
    return pointAt(event.clientX, event.clientY, box, zoom);
}

// The same conversion for a pointer's client place, the shape a pointer event carries it in -
// the place press reads it straight off the event, and the palette's release hands it over.
function pointAt(clientX, clientY, box, zoom) {
    const scale = typeof zoom === 'number' && zoom > 0 ? zoom : 1;
    return [
        (clientX - box.left) / scale,
        (box.height - (clientY - box.top)) / scale,
    ];
}

// ===========================================================================
// The table of the placed controls, absolute: controlRects' rows, cut down to what the page draws,
// with the '$root' row kept for selectAt's exclusion rule and for the parents' drawable areas.
// The rows a grid places carry the rectangles the solver answered (Task 34) - rectsOf alone
// gives them the [0 0 0 0] placeholder, and the entries of the state hold the solved numbers,
// so the table takes its placed rows from there: the same rectangles the canvas drew, of the
// one solve per version. A click selects a placed control through this table, and a drag of
// it refuses with the sentence of refusalFor.
// Exported for the commands of Task 20, which place a selection on the same table.
export function placementRows(model, view) {
    const onCanvas = new Set(view.controls.filter((control) => control.onCanvas).map((control) => control.name));
    if (view.root.length !== 2) return null;
    const absoluteRows = controlRects(rectsOf(model));
    const solved = new Map();
    for (const entry of view.controls) {
        if (entry.placedByGrid === true && Array.isArray(entry.rect)) {
            solved.set(entry.name, entry.rect);
        }
    }
    const patched = absoluteRows.map((row) => {
        const rect = solved.get(row.name);
        return rect === undefined ? row
            : { ...row, x: rect[0], y: rect[1], w: rect[2], h: rect[3] };
    });
    const rows = patched.filter((row) => row.name === '$root' || onCanvas.has(row.name));
    return {
        rows,
        absolute: new Map(patched.map((row) => [row.name, row])),
    };
}

// ===========================================================================
// The resize handle a press landed on: the data-handle of a .hh - nw, n, ne, w, e, sw, s, se -
// or '' when the target is no handle.
function handleOf(target) {
    if (!(target instanceof Element)) return '';
    const handle = target.dataset.handle;
    return typeof handle === 'string' && handle !== '' ? handle : '';
}

// ===========================================================================
// The rectangle a resize answers: resizeRect of the ROUNDED delta first, for the element and the
// file stand on whole pixels; when the rounding refuses it - only a control of a fractional size
// can meet that, where Math.round crosses the ten by ten the clamp keeps by construction -
// resizeRect of the clamp's own delta, unrounded. A refusal of both is a refusal, full stop.
function resizedRect(row, handle, rounded, clamped) {
    const [out, reason] = resizeRect(row, handle, rounded);
    if (reason === '') return [out, ''];
    return resizeRect(row, handle, clamped);
}

// ===========================================================================
// The sentence a selection that cannot be dragged says on the status line.
// Exported for the commands of Task 20, which refuse a selection that cannot be moved with the
// same sentence.
export function refusalFor(controls) {
    // an anonymous control's drag refusal (Task C, ruling Q5): the direct sentence, before
    // the tab, auto-placed and grid families - the name is the reserved one
    const anon = controls.find((control) => isAnonymousName(control.name));
    if (anon !== undefined) return `匿名控件 ${anon.name} 不能拖动`;
    if (controls.some((control) => control.type === 'uitab')) return '选项卡不能拖动';
    // an auto-placed child's drag refusal (slice A): the auto sentence names the first
    // such control, before the gridPlaced sentence
    const auto = controls.find((control) => control.autoPlaced === true);
    if (auto !== undefined) return `控件 ${auto.name} 由 MATLAB 自动放置，位置不能在此修改`;
    if (controls.some((control) => control.gridPlaced === true)) return '此控件由网格布局放置';
    const factoryInner = controls.find((control) => control.name.startsWith('$factory@'));
    if (factoryInner !== undefined) return `工厂方法内部控件 ${factoryInner.name} 仅作显示，不能拖动`;
    const localCtl = controls.find((control) => control.name.startsWith('$'));
    if (localCtl !== undefined) return `局部容器 ${localCtl.name} 不能拖动`;
    return '此控件没有 Position 行，不能拖动';
}

// ===========================================================================
// The sentence a place refusal says on the status line. The core answers in English - the
// drop's own reasons (makeAddControl) and the replay's skip reasons (the session's
// applyAddControl answers with what applyOps skipped the operation for) - and the page shows
// Chinese, like every other path that says a core reason (spec section 8, C.UI). The name a
// sentence carries - the parent's, the figure's - is kept. The palette arms only placeable
// kinds and the page plans every drop itself, so the not-placeable and the malformed-edit
// sentences answer calls the page does not make. A sentence that maps to nothing here comes
// through as it is, the way the inspector's reasonToChinese leaves an unknown one.
// Exported under its own name for the guard test of Task 5, which pins the local parent's
// add sentence through it.
export function reasonToChinese(reason) {
    let hit = reason.match(/the file has no control (\S+) to place the control in/);
    if (hit !== null) return `文件里没有控件 ${hit[1]}，无法放置其中`;
    hit = reason.match(/the parent (\S+) is not a container/);
    if (hit !== null) return `父控件 ${hit[1]} 不是按像素放置子控件的容器`;
    // the local ('$'-prefixed) parent refusal of Task 5's guard: a drop on a synthetic
    // container under the pointer plans nothing and says so
    // the anonymous-parent placement refusal of Task C (ruling Q5): a drop on an anonymous
    // container plans nothing and says so - before the local-container entry, whose family
    // shape it mirrors
    hit = reason.match(/the parent (\S+) is anonymous, so a new control cannot be placed in it/);
    if (hit !== null) return `不能在匿名控件 ${hit[1]} 里新建控件`;
    hit = reason.match(/the parent (\S+) is a local container, so a new control cannot be placed in it/);
    if (hit !== null) return `不能在局部容器 ${hit[1]} 里新建控件`;
    // the factory-DISPLAY slice's internal sentence (ruling Q6, the add-child arm): a
    // drop into a projected subtree plans nothing and says the reserved identity's words
    hit = reason.match(/the control (\S+) belongs to the factory call at line (\d+), so it cannot be edited as a standalone control/);
    if (hit !== null) return `控件 ${hit[1]} 属于第 ${hit[2]} 行的工厂调用，不能作为独立控件编辑`;
    hit = reason.match(/the parent (\S+) has no drawable area/);
    if (hit !== null) return `父控件 ${hit[1]} 在文件里没有可绘制区域`;
    hit = reason.match(/the drawable area of (.+?) is under (\d+) px in one direction/);
    if (hit !== null) {
        const label = hit[1] === 'the app root' ? '应用根' : hit[1];
        return `${label}的可绘制区域在某一方向不足 ${hit[2]} 像素`;
    }
    hit = reason.match(/the name (\S+) is taken in the file/);
    if (hit !== null) return `名字 ${hit[1]} 已被文件占用`;
    hit = reason.match(/the app root( \S+)? is gone from the file/);
    if (hit !== null) return hit[1] === undefined ? '文件里已没有应用根' : `文件里已没有应用根${hit[1]}`;
    hit = reason.match(/the parent (\S+) is gone from the file/);
    if (hit !== null) return `文件里已没有父控件 ${hit[1]}`;
    hit = reason.match(/the parent (\S+) is no longer a container/);
    if (hit !== null) return `父控件 ${hit[1]} 已不再是按像素放置子控件的容器`;
    if (reason.includes('is not placeable')) return '此版本还不能放置该控件';
    if (reason.includes('drop point is not two numbers')) return '放置点不在应用坐标系内';
    if (reason.includes('every candidate name is taken')) return '文件里所有候选名称都已被占用';
    if (reason.includes('is already pending as a new control')) {
        return `${reason.replace(' is already pending as a new control', '')} 已是待保存的新控件`;
    }
    if (reason.includes('does not carry the fields')) return '操作缺少放置所需的字段';
    if (reason.includes('the operation was not applied')) return '操作未能应用';
    return reason;
}

// ===========================================================================
// The sentence a structural op's refusal says on the status line. The core answers in
// English - the four planners' reasons and the replay's skip reasons - and the page shows
// Chinese, like every other path that says a core reason. The session's own fold words
// (该控件在待定的删除中 and its kin) are already the page's and pass through, as does any
// sentence that maps to nothing here. The names a sentence carries are kept.
// Exported for the tree of Task 5, whose double-click rename says its refusals the same way.
export function structuralRefusalZh(reason) {
    if (typeof reason !== 'string' || reason === '') return '无法执行该操作';
    let hit = reason.match(/the name (\S+) is not a legal MATLAB identifier/);
    if (hit !== null) return `名字 ${hit[1]} 不是合法的 MATLAB 标识符`;
    hit = reason.match(/the name (\S+) is a MATLAB keyword/);
    if (hit !== null) return `名字 ${hit[1]} 是 MATLAB 关键字`;
    hit = reason.match(/the name (\S+) is taken in the file/);
    if (hit !== null) return `名字 ${hit[1]} 已被文件占用`;
    hit = reason.match(/an app\.(\S+) reference sits at line (\d+), outside/);
    if (hit !== null) {
        return `app.${hit[1]} 的引用在第 ${hit[2]} 行，不在改名可改写的范围内，整个改名被拒绝`;
    }
    hit = reason.match(/the file does not create a control called (\S+)/);
    if (hit !== null) return `文件里没有控件 ${hit[1]}`;
    // the blockless delete (the gemini round-3 core family): a control whose creation block
    // the reader could not pin leaves nothing a delete may take out - the planner's own
    // sentence, said in the page's words
    hit = reason.match(/the control (\S+) has no single creation block the delete can remove/);
    if (hit !== null) return `控件 ${hit[1]} 没有可删除的单一创建块`;
    // the anonymous family of Task C (ruling Q5): the five structural verbs and the move
    // into an anonymous parent - the local family's own sentence shapes, the anonymous
    // entries first so a reserved `$anonymous@` name never hears the local-container words
    hit = reason.match(/the control (\S+) is anonymous, so it cannot be renamed/);
    if (hit !== null) return `匿名控件 ${hit[1]} 不能改名`;
    hit = reason.match(/the control (\S+) is anonymous, so it cannot be deleted/);
    if (hit !== null) return `匿名控件 ${hit[1]} 不能删除`;
    hit = reason.match(/the control (\S+) is anonymous, so it cannot be reparented/);
    if (hit !== null) return `匿名控件 ${hit[1]} 不能重挂`;
    hit = reason.match(/the control (\S+) is anonymous, so it cannot be reordered/);
    if (hit !== null) return `匿名控件 ${hit[1]} 不能重排`;
    hit = reason.match(/the parent (\S+) is anonymous, so a control cannot be moved into it/);
    if (hit !== null) return `不能把控件移入匿名控件 ${hit[1]}`;
    // the factory-DISPLAY slice's internal sentence (ruling Q6): a standalone structural
    // op on a projected subtree control - the reserved identity's own words, before the
    // local-container family whose namespace the identity rides
    hit = reason.match(/the control (\S+) belongs to the factory call at line (\d+), so it cannot be edited as a standalone control/);
    if (hit !== null) return `控件 ${hit[1]} 属于第 ${hit[2]} 行的工厂调用，不能作为独立控件编辑`;
    // the local ('$'-prefixed) container refusals of Task 5, the page's own sentences
    hit = reason.match(/the control (\S+) is a local container, so it cannot be renamed/);
    if (hit !== null) return `局部容器 ${hit[1]} 不能改名`;
    hit = reason.match(/the control (\S+) is a local container, so it cannot be deleted/);
    if (hit !== null) return `局部容器 ${hit[1]} 不能删除`;
    hit = reason.match(/the control (\S+) is a local container, so it cannot be reparented/);
    if (hit !== null) return `局部容器 ${hit[1]} 不能重挂`;
    hit = reason.match(/the control (\S+) is a local container, so it cannot be reordered/);
    if (hit !== null) return `局部容器 ${hit[1]} 不能重排`;
    hit = reason.match(/the parent (\S+) is a local container, so a control cannot be moved into it/);
    if (hit !== null) return `不能把控件移入局部容器 ${hit[1]}`;
    // a control created inside a local container (the slice-B review fix): the creation line
    // names the bare variable, which no rewrite may replace
    hit = reason.match(/the control (\S+) is created in the local container (\S+), so its parent cannot be rewritten/);
    if (hit !== null) return `控件 ${hit[1]} 创建于局部容器 ${hit[2]}，其父级无法改写`;
    // the factory-RHS slice: a factory-created control's reparent would rewrite the parent
    // argument inside a call the tool does not own - the reparented family's new sentence
    hit = reason.match(/the control (\S+) is created by a call the tool does not own, so it cannot be reparented/);
    if (hit !== null) return `控件 ${hit[1]} 由工具不拥有的调用创建，不能重挂`;
    hit = reason.match(/the callback method (\S+) is referenced at line (\d+), outside/);
    if (hit !== null) {
        return `回调方法 ${hit[1]} 在第 ${hit[2]} 行还有绑定之外的引用，无法决定它的去留`;
    }
    hit = reason.match(/a line of the control (\S+) sits at line (\d+), outside/);
    if (hit !== null) return `控件 ${hit[1]} 的第 ${hit[2]} 行在创建块之外，无法从文件中拆出`;
    hit = reason.match(/the control (\S+) is already the first of its parent's children/);
    if (hit !== null) return `${hit[1]} 已经是第一个子控件，不能再上移`;
    hit = reason.match(/the control (\S+) is already the last of its parent's children/);
    if (hit !== null) return `${hit[1]} 已经是最后一个子控件，不能再下移`;
    hit = reason.match(/the file has no control (\S+) to place the control in/);
    if (hit !== null) return `文件里没有控件 ${hit[1]}`;
    hit = reason.match(/a later statement \(line (\d+)\) assigns (\S+)\.Position a value that is not a literal/);
    if (hit !== null) return `第 ${hit[1]} 行的语句会在运行时由别的语句覆盖`;
    // the continuation-line Position refusals (the review round's re-rule), split by the
    // final verb the sentence was built with: the structural move re-parents, the value
    // and position edits modify
    hit = reason.match(/the Position of (\S+) is written across continuation lines, so it must stand on one line before it can be reparented/);
    if (hit !== null) return `控件 ${hit[1]} 的 Position 跨行书写，须写成一行后才能重挂`;
    hit = reason.match(/the Position of (\S+) is written across continuation lines, so it must stand on one line before it can be edited/);
    if (hit !== null) return `控件 ${hit[1]} 的 Position 跨行书写，须写成一行后才能修改`;
    // the generic continuation refusal (the gemini round-2 core family): the Position
    // sentence generalized to every prop - the matcher runs after the Position one above,
    // whose zh pair stays byte-identical
    hit = reason.match(/the (\S+) of (\S+) is written across continuation lines, so it must stand on one line before it can be edited/);
    if (hit !== null) return `控件 ${hit[2]} 的 ${hit[1]} 跨行书写，须写成一行后才能修改`;
    // the shared-line refusal (the multi-statement-lines slice), the continuation family's
    // edited tail: a prop on a line that carries another statement cannot be rewritten alone
    hit = reason.match(/the (\S+) of (\S+) shares its line with another statement, so it must stand on its own line before it can be edited/);
    if (hit !== null) return `控件 ${hit[2]} 的 ${hit[1]} 与其他语句同行，须独占一行后才能修改`;
    // the shared-line refusal's reparented tail (the fix round): the structural move's
    // rebase rewrites the Position line, so a Position that shares its line refuses at the
    // press
    hit = reason.match(/the (\S+) of (\S+) shares its line with another statement, so it must stand on its own line before it can be reparented/);
    if (hit !== null) return `控件 ${hit[2]} 的 ${hit[1]} 与其他语句同行，须独占一行后才能重挂`;
    // the shared-line refusal's structural tails (the cross-review fix round): a delete or
    // a rename would take or rewrite a line that carries a neighbor's statement
    hit = reason.match(/the control (\S+) shares its line with another statement, so it must stand on its own line before it can be deleted/);
    if (hit !== null) return `控件 ${hit[1]} 与其他语句同行，须独占一行后才能删除`;
    hit = reason.match(/the control (\S+) shares its line with another statement, so it must stand on its own line before it can be renamed/);
    if (hit !== null) return `控件 ${hit[1]} 与其他语句同行，须独占一行后才能重命名`;
    hit = reason.match(/the control (\S+) shares its line with another statement, so it must stand on its own line before it can be reparented/);
    if (hit !== null) return `控件 ${hit[1]} 与其他语句同行，须独占一行后才能重挂`;
    // the shared-line refusal's reordered tail (the gemini round-2 core family): a reorder
    // would carry a neighbor's bytes with the moved group, the planner's and the replay's
    // own sentence - the layer buttons and the tree say it through this belt
    hit = reason.match(/the control (\S+) shares its line with another statement, so it must stand on its own line before it can be reordered/);
    if (hit !== null) return `控件 ${hit[1]} 与其他语句同行，须独占一行后才能重排`;
    hit = reason.match(/the parent (\S+) is the control (\S+) itself or one of its descendants/);
    if (hit !== null) return `不能把 ${hit[2]} 移入它自己或它的子控件 ${hit[1]} 中`;
    hit = reason.match(/the control (\S+) is placed by a grid/);
    if (hit !== null) return '此控件由网格布局放置';
    hit = reason.match(/the control (\S+) is the app root itself/);
    if (hit !== null) return `${hit[1]} 是应用根，不能移入其他容器`;
    hit = reason.match(/the parent (\S+) is not a container/);
    if (hit !== null) return `父控件 ${hit[1]} 不是按像素放置子控件的容器`;
    hit = reason.match(/the property (\S+) of (\S+) is derived from factory method (\S+)/);
    if (hit !== null) return `控件 ${hit[2]} 的属性 ${hit[1]} 由工厂方法 ${hit[3]} 派生，不能直接修改`;
    if (reason.includes('the operation was not applied')) return '操作未能应用';
    return reason;
}

// ===========================================================================
// The row of ROW's parent in the page's absolute table: the '$root' row for a parentless control,
// undefined when the table holds no parent. The status bar's typed-position check imports this
// and the two helpers below - one definition each, where it kept copies beside gestures' until
// the owner's E-refactor folded them (the plan's Changes entry of 2026-11-29).
export function parentRowOf(row, absolute) {
    const parentIsRoot = row.parent === '' || row.parent === '$root';
    return parentIsRoot ? absolute.get('$root') : absolute.get(row.parent);
}

// ===========================================================================
// The drawable origin of ROW's parent, in absolute pixels: drawableOriginOf of the parent
// row, [0, 0] when the table holds no parent.
export function originOf(row, absolute) {
    return drawableOriginOf(parentRowOf(row, absolute));
}

// ===========================================================================
// The position the file gets for a moved control: the rectangle where it stands now plus the
// delta, less the drawable origin of its parent, in the parent's frame.
function filePositionOf(row, delta, absolute) {
    const [originX, originY] = originOf(row, absolute);
    return [
        Math.round(row.x + delta[0] - originX),
        Math.round(row.y + delta[1] - originY),
        row.w,
        row.h,
    ];
}

// ===========================================================================
// The position the file gets for a resized control: OUT's own rectangle, less the drawable origin
// of its parent, in the parent's frame.
// Exported for the commands of Task 20, which write the rectangle a command moved a control to.
export function fileRectOf(row, rect, absolute) {
    const [originX, originY] = originOf(row, absolute);
    return [Math.round(rect.x - originX), Math.round(rect.y - originY), rect.w, rect.h];
}

// ===========================================================================
// Puts the delta on the screen: the file's delta in file pixels, y up, becomes a translation down
// the screen. A zero delta takes the translation off again.
function translate(items, delta) {
    for (const item of items) {
        if (item.element === null) continue;
        if (delta[0] === 0 && delta[1] === 0) {
            item.element.style.transform = '';
            item.element.style.zIndex = '';
        } else {
            item.element.style.transform = `translate(${delta[0]}px, ${-delta[1]}px)`;
            item.element.style.zIndex = '10';
        }
    }
}

// ===========================================================================
// Puts a resized rectangle on the screen: the element's left, top, width and height follow it -
// top being the app root's height less the rectangle's top, the one flip of y, the same style
// the canvas drew with.
function placeResize(element, rect, rootHeight) {
    if (element === null) return;
    element.style.left = `${rect.x}px`;
    element.style.top = `${rootHeight - (rect.y + rect.h)}px`;
    element.style.width = `${rect.w}px`;
    element.style.height = `${rect.h}px`;
}

// ===========================================================================
// Says the overlay of the handles is to leave the page while a gesture is live and to come back
// when the gesture ends; renderCanvas holds the overlay and listens for this. A CustomEvent on
// ROOT, so nothing else is global and the gesture layer needs no second argument - the way the
// status line is said.
function showHandles(root, show) {
    root.dispatchEvent(new CustomEvent('designer-handles', {
        bubbles: true,
        detail: show ? 'show' : 'hide',
    }));
}

// ===========================================================================
// Whether NAME stands at or above FROM in the parent chain the CONTROLS hold: the release
// point sits inside NAME's own subtree of the rows the press caught. The element followed
// the pointer, so a release over the dragged control, over one of its own children, or
// over a grandchild, is a move within the parent it already has - never a reparent.
function chainHolds(controls, from, name) {
    const seen = new Set();
    let current = from;
    while (typeof current === 'string' && current !== '' && current !== '$root'
            && !seen.has(current)) {
        seen.add(current);
        if (current === name) return true;
        const row = controls.find((entry) => entry.name === current);
        if (row === undefined) return false;
        current = row.parent;
    }
    return false;
}

// ===========================================================================
// The pixel container the CONTROL answers to: the nearest ancestor that positions children
// by pixels - a panel, or a tab. A button group and a tab group hold no pixel frame of
// their own, so the walk passes them and answers the container around them; '' answers the
// app root. parentUnderPointer never answers a group either, so a child of one is compared
// against THIS, and a drop that stayed inside the container around its group moves the
// child instead of tearing it out (7.8).
function pixelAbove(controls, control) {
    const seen = new Set();
    let current = control.parent;
    while (typeof current === 'string' && current !== '' && current !== '$root'
            && !seen.has(current)) {
        seen.add(current);
        const row = controls.find((entry) => entry.name === current);
        if (row === undefined) return '';
        if (row.type === 'uipanel' || row.type === 'uitab') return current;
        current = row.parent;
    }
    return '';
}

// ===========================================================================
// The div.ctl of a control the page draws, by its data-name, or null.
function elementOf(root, name) {
    const canvas = root.querySelector('#appRoot');
    if (canvas === null) return null;
    return [...canvas.querySelectorAll('.ctl[data-name]')]
        .find((element) => element.dataset.name === name) ?? null;
}

// ===========================================================================
// Tells the page the sentence; the page's status bar shows it. A CustomEvent, so nothing else is
// global and the gesture layer needs no second argument.
// Exported for the commands of Task 20, which say their refusals the same way.
export function say(root, text) {
    root.dispatchEvent(new CustomEvent('designer-status', { bubbles: true, detail: String(text) }));
}

// ===========================================================================
// Tells the page the sentence of a snap, or '' at the end of a drag so the bar's default comes
// back. A CustomEvent on ROOT, the way the status line is said.
function saySnap(root, text) {
    root.dispatchEvent(new CustomEvent('designer-snap', { bubbles: true, detail: String(text) }));
}

// ===========================================================================
// The sentence of a snap: the rule that moved the lead and its correction, signed, in file
// pixels - 吸附 x -2 px · y 0 px or 网格 x +4 px · y +3 px; '' when nothing moved the lead. A
// zero is written 0, without a sign. The two numbers are rounded: raw goes fractional at a zoom
// other than 100 %, and the sentence is for the bar - a snapped delta itself is exact at any
// zoom, being a target less an edge.
function snapSentence(drag) {
    if (drag.by === '') return '';
    const word = drag.by === 'snap' ? '吸附' : '网格';
    const signed = (n) => (n > 0 ? `+${n}` : String(n));
    return `${word} x ${signed(Math.round(drag.correction[0]))} px · y ${signed(Math.round(drag.correction[1]))} px`;
}

// ===========================================================================
// The band of a press on the empty canvas: one div.band inside #appRoot, from START to POINT, in
// file pixels - left and width across, top the app root's height less the higher of the two y's,
// the file counting y up. It takes no pointer and keeps its 1 px outline on the screen at every
// zoom (the stylesheet divides by --zoom); the classes are the stylesheet's .band.
function showBand(canvas, view, start, point) {
    let band = canvas.querySelector('.band');
    if (band === null) {
        band = canvas.ownerDocument.createElement('div');
        band.className = 'band';
        canvas.append(band);
    }
    band.style.left = `${Math.min(start[0], point[0])}px`;
    band.style.top = `${view.root[1] - Math.max(start[1], point[1])}px`;
    band.style.width = `${Math.abs(point[0] - start[0])}px`;
    band.style.height = `${Math.abs(point[1] - start[1])}px`;
}

// ===========================================================================
// Takes the band off the canvas, at every end of a band gesture - the release, a cancelled
// pointer, a lost capture, Esc, destroy(). ROOT is the page's scroll container #canvas, for
// #appRoot may itself be gone.
function removeBand(root) {
    const canvas = root.querySelector('#appRoot');
    if (canvas !== null) {
        for (const element of canvas.querySelectorAll('.band')) element.remove();
    }
}

// ===========================================================================
// Puts the guides of a snap on the canvas and takes the ones of before down: a vertical guide
// at the pos, spanning the app root's height, a horizontal one at the root's height less the
// pos, spanning its width. The classes are the stylesheet's .gd.v and .gd.h; they take no
// pointer.
function showGuides(canvas, guides, rootHeight) {
    for (const element of canvas.querySelectorAll('.gd')) element.remove();
    for (const guide of guides) {
        const element = canvas.ownerDocument.createElement('div');
        element.className = guide.dir === 'v' ? 'gd v' : 'gd h';
        if (guide.dir === 'v') {
            element.style.left = `${guide.pos}px`;
            element.style.top = '0';
            element.style.bottom = '0';
        } else {
            element.style.top = `${rootHeight - guide.pos}px`;
            element.style.left = '0';
            element.style.right = '0';
        }
        canvas.append(element);
    }
}

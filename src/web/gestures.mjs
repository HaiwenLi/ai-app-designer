// The gestures of the page (Tasks 14 and 16): a press selects the smallest control under the
// point, a drag moves the selection inside its parents, a press on a resize handle resizes the
// single selection, and the release records one operation per control. No node: import and no
// file access - the page loads this module.
import { rectsOf, clampDelta, canMove } from '../core/rectsOf.mjs';
import { resizeRect, clampResizeDelta } from '../core/resizeRect.mjs';
import { controlRects } from '../core/controlRects.mjs';
import { selectAt } from '../core/selectAt.mjs';

/**
 * BIND = bindGestures(ROOT, SESSION) binds the pointer gestures of the canvas. ROOT is the page's
 * scroll container #canvas, and the events are bound there:
 *
 *   - pointerdown  the event's place relative to #appRoot, divided by the zoom and with y flipped,
 *                  is a point of the app-root frame and goes to selectAt over the rectangles of
 *                  the controls the page draws. A control under the point becomes the selection
 *                  (session.select([name])) - a hit on empty canvas clears it (session.select([])).
 *                  A press that lands on a control already selected keeps the whole selection.
 *                  A press whose target is a resize handle (a .hh with data-handle) starts a
 *                  resize of the single selected control instead of a drag: the selection stays
 *                  as it is, and the gesture holds the handle and the control's row as the press
 *                  caught it. A press on a handle changes no selection.
 *   - pointermove  a drag moves the selection as one: each selected control that can be dragged
 *                  is translated on the screen by the delta of clampDelta, rounded to whole
 *                  pixels; z-order above its neighbours while it moves. A resize moves the
 *                  element's left, top, width and height to resizeRect of the caught row and the
 *                  delta of clampResizeDelta, rounded, each move computed from the row and the
 *                  pointer's whole delta since the press - never incrementally; top is the app
 *                  root's height less the rectangle's top, the one flip of y. Nothing is
 *                  recorded here.
 *   - pointerup    the gesture ends; the delta it records is the place of THIS event against the
 *                  place of the press - never the last move's, so a release away from the last
 *                  move lands the control where the pointer was let go. A drag's delta other than
 *                  [0, 0] becomes one session.applyEdit({ kind: 'setPosition', control, value })
 *                  per control moved, the value [x y w h] in the parent's frame; a resize's
 *                  rectangle other than the caught row's becomes one such applyEdit too. A drag
 *                  or a resize that ends where it started records nothing and leaves the file
 *                  unchanged (design 9.7). A refused operation's reason is said on the status
 *                  line.
 *   - pointercancel, lostpointercapture
 *                  the gesture ends without a record, and the elements go back where they stood.
 *
 * While a gesture is live, the events that end it - pointerup, pointercancel and
 * lostpointercapture - are heard on the document, not on ROOT, so a release anywhere in the page
 * ends the gesture and a lost capture does not leave it live.
 *
 * While any gesture is live - a drag or a resize - the overlay of the handles is hidden, and it
 * is shown again when the gesture ends: renderCanvas holds the overlay, and the gesture says
 * 'hide' and 'show' with a 'designer-handles' CustomEvent on ROOT. The review of Task 14 found
 * the handles standing at the rectangle of before a drag.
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
 * that sentence, so nothing else is global.
 *
 * Nothing is written anywhere and nothing from the file is evaluated. destroy() removes the
 * pointer listeners, clears any translation or resize that is on the screen and drops the gesture
 * in progress; it is idempotent.
 */
export function bindGestures(root, session) {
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

    function onPointerDown(event) {
        if (stopped || event.button !== 0) return;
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

        if (hit === '') {
            gesture = null;
            session.select([]);
            return;
        }
        if (!view.selection.includes(hit)) session.select([hit]);

        // The drag moves the whole selection, each control measured from where it is now.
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
        const refusal = selected.length > 0 && movable.length === 0 ? refusalFor(selected) : '';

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

    function onPointerMove(event) {
        if (stopped || gesture === null) return;
        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);
        const raw = [point[0] - gesture.start[0], point[1] - gesture.start[1]];

        if (gesture.kind === 'resize') return moveResize(raw, view);

        const clamped = clampDelta(gesture.rows, gesture.movable.map((item) => item.name), raw);
        const delta = [Math.round(clamped[0]), Math.round(clamped[1])];

        if (gesture.movable.length === 0) {
            if (gesture.refusal !== '' && !gesture.refused) {
                gesture.refused = true;
                say(root, gesture.refusal);
            }
            return;
        }
        translate(gesture.movable, delta);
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
        else endDrag(ended, event);
        showHandles(root, true);
    }

    // The end of a drag: the elements go back where they stood, and the delta of the release
    // becomes one applyEdit per control moved.
    function endDrag(ended, event) {
        translate(ended.movable, [0, 0]);
        if (ended.movable.length === 0) return;

        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);
        const delta = recordedDelta(ended, point);
        if (delta[0] === 0 && delta[1] === 0) return;

        let failure = '';
        for (const item of ended.movable) {
            const value = filePositionOf(item.row, delta, ended.absolute);
            const answer = session.applyEdit({ kind: 'setPosition', control: item.name, value });
            if (answer.ok !== true && failure === '') failure = answer.why;
        }
        if (failure !== '') say(root, failure);
    }

    // The end of a resize: the delta is taken from the place of the release against the place of
    // the press, as a drag's is; a rectangle other than the caught row's becomes one applyEdit
    // with a setPosition in the parent's frame, and the rectangle of the row changes nothing. A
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

        const answer = session.applyEdit({
            kind: 'setPosition',
            control: ended.name,
            value: fileRectOf(ended.row, out, ended.absolute),
        });
        if (answer.ok !== true) say(root, answer.why);
    }

    function onPointerCancel() {
        if (gesture === null) return;
        const ended = gesture;
        gesture = null;
        listenForEnd(false);
        if (ended.kind === 'resize') restoreResize(ended);
        else translate(ended.movable, [0, 0]);
        showHandles(root, true);
    }

    // The element of a cancelled resize goes back where the canvas drew it.
    function restoreResize(ended) {
        const view = session.state();
        placeResize(ended.element, ended.row, view.root[1]);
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

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('pointermove', onPointerMove);
            listenForEnd(false);
            if (gesture !== null) {
                const ended = gesture;
                gesture = null;
                if (ended.kind === 'resize') restoreResize(ended);
                else translate(ended.movable, [0, 0]);
                showHandles(root, true);
            }
        },
    };
}

// ===========================================================================
// The delta a release records: the place of the release against the place of the press, clamped
// into the parent's drawable area and rounded to whole pixels.
function recordedDelta(ended, point) {
    const raw = [point[0] - ended.start[0], point[1] - ended.start[1]];
    const clamped = clampDelta(ended.rows, ended.movable.map((item) => item.name), raw);
    return [Math.round(clamped[0]), Math.round(clamped[1])];
}

// ===========================================================================
// The event's place as a point of the app-root frame: relative to #appRoot, divided by the zoom,
// and y flipped - the file counts y up from the bottom.
function filePoint(event, box, zoom) {
    const scale = typeof zoom === 'number' && zoom > 0 ? zoom : 1;
    return [
        (event.clientX - box.left) / scale,
        (box.height - (event.clientY - box.top)) / scale,
    ];
}

// ===========================================================================
// The table of the placed controls, absolute: controlRects' rows, cut down to what the page draws,
// with the '$root' row kept for selectAt's exclusion rule and for the parents' drawable areas.
function placementRows(model, view) {
    const onCanvas = new Set(view.controls.filter((control) => control.onCanvas).map((control) => control.name));
    if (view.root.length !== 2) return null;
    const absoluteRows = controlRects(rectsOf(model));
    const rows = absoluteRows.filter((row) => row.name === '$root' || onCanvas.has(row.name));
    return {
        rows,
        absolute: new Map(absoluteRows.map((row) => [row.name, row])),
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
function refusalFor(controls) {
    if (controls.some((control) => control.type === 'uitab')) return '选项卡不能拖动';
    if (controls.some((control) => control.gridPlaced === true)) return '此控件由网格布局放置';
    return '此控件没有 Position 行，不能拖动';
}

// ===========================================================================
// The drawable origin of ROW's parent, in absolute pixels: the parent's drawX and drawY when it
// has them, its outer origin otherwise; [0, 0] when the table holds no parent.
function originOf(row, absolute) {
    const parentIsRoot = row.parent === '' || row.parent === '$root';
    const parent = parentIsRoot ? absolute.get('$root') : absolute.get(row.parent);
    if (parent === undefined) return [0, 0];
    return [
        typeof parent.drawX === 'number' ? parent.drawX : parent.x,
        typeof parent.drawY === 'number' ? parent.drawY : parent.y,
    ];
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
function fileRectOf(row, rect, absolute) {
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
function say(root, text) {
    root.dispatchEvent(new CustomEvent('designer-status', { bubbles: true, detail: String(text) }));
}

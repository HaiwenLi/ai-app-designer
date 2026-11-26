// The gestures of the page (Task 14): a press selects the smallest control under the point, a drag
// moves the selection inside its parents, and the release records one operation per control. No
// node: import and no file access - the page loads this module.
import { rectsOf, clampDelta, positionOf } from '../core/rectsOf.mjs';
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
 *   - pointermove  the selection moves as one: each selected control that can be dragged is
 *                  translated on the screen by the delta of clampDelta, rounded to whole pixels;
 *                  z-order above its neighbours while it moves. Nothing is recorded here.
 *   - pointerup    the gesture ends; the delta it records is the place of THIS event against the
 *                  place of the press - never the last move's, so a release away from the last
 *                  move lands the control where the pointer was let go. A delta other than
 *                  [0, 0] becomes one session.applyEdit({ kind: 'setPosition', control, value })
 *                  per control moved, the value [x y w h] in the parent's frame; a drag that ends
 *                  where it started records nothing and leaves the file unchanged (design 9.7).
 *                  A refused operation's reason is said on the status line.
 *   - pointercancel, lostpointercapture
 *                  the gesture ends without a record, and the elements go back where they stood.
 *
 * While a gesture is live, the events that end it - pointerup, pointercancel and
 * lostpointercapture - are heard on the document, not on ROOT, so a release anywhere in the page
 * ends the gesture and a lost capture does not leave it live.
 *
 * A control can be dragged when the file gives it a literal Position, a uigridlayout does not
 * place it, and it is not a tab or the figure. A control that cannot be dragged says why on the
 * status line, through the page's status bar: it dispatches a 'designer-status' CustomEvent on
 * ROOT whose detail is the sentence - 「此控件由网格布局放置」 for a control a grid places,
 * 「选项卡不能拖动」 for a tab, and 「此控件没有 Position 行，不能拖动」 for a control the file
 * places by nothing. The page shows that sentence, so nothing else is global.
 *
 * Nothing is written anywhere and nothing from the file is evaluated. destroy() removes the
 * pointer listeners, clears any translation that is on the screen and drops the gesture in
 * progress; it is idempotent.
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
            if (!isMovable(control)) continue;
            movable.push({ name, row, element: elementOf(root, name) });
        }
        const selected = now.selection
            .map((name) => byName.get(name))
            .filter((control) => control !== undefined);
        const refusal = selected.length > 0 && movable.length === 0 ? refusalFor(selected) : '';

        gesture = {
            start: point,
            rows: table.rows,
            absolute: table.absolute,
            movable,
            refusal,
            refused: false,
        };
        listenForEnd(true);
        if (typeof root.setPointerCapture === 'function') {
            try {
                root.setPointerCapture(event.pointerId);
            } catch {
                // no capture; the listeners on ROOT still see every move inside the canvas
            }
        }
    }

    function onPointerMove(event) {
        if (stopped || gesture === null) return;
        const canvas = root.querySelector('#appRoot');
        if (canvas === null) return;
        const view = session.state();
        const point = filePoint(event, canvas.getBoundingClientRect(), view.zoom);
        const raw = [point[0] - gesture.start[0], point[1] - gesture.start[1]];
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

    function onPointerUp(event) {
        if (gesture === null) return;
        const ended = gesture;
        gesture = null;
        listenForEnd(false);
        if (typeof root.releasePointerCapture === 'function') {
            try {
                root.releasePointerCapture(event.pointerId);
            } catch {
                // it was never captured
            }
        }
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

    function onPointerCancel() {
        if (gesture === null) return;
        const ended = gesture;
        gesture = null;
        listenForEnd(false);
        translate(ended.movable, [0, 0]);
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
                translate(gesture.movable, [0, 0]);
                gesture = null;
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
// A control the gesture may move: the file gives it a literal Position, a grid does not place it,
// and it is neither a tab nor the figure.
function isMovable(control) {
    if (control.type === 'uitab' || control.type === 'uifigure') return false;
    if (control.gridPlaced === true) return false;
    return positionOf(control) !== null;
}

// ===========================================================================
// The sentence a selection that cannot be dragged says on the status line.
function refusalFor(controls) {
    if (controls.some((control) => control.type === 'uitab')) return '选项卡不能拖动';
    if (controls.some((control) => control.gridPlaced === true)) return '此控件由网格布局放置';
    return '此控件没有 Position 行，不能拖动';
}

// ===========================================================================
// The position the file gets for a moved control: the rectangle where it stands now plus the
// delta, less the drawable origin of its parent, in the parent's frame.
function filePositionOf(row, delta, absolute) {
    const parentIsRoot = row.parent === '' || row.parent === '$root';
    const parent = parentIsRoot ? absolute.get('$root') : absolute.get(row.parent);
    const originX = parent === undefined ? 0
        : typeof parent.drawX === 'number' ? parent.drawX : parent.x;
    const originY = parent === undefined ? 0
        : typeof parent.drawY === 'number' ? parent.drawY : parent.y;
    return [
        Math.round(row.x + delta[0] - originX),
        Math.round(row.y + delta[1] - originY),
        row.w,
        row.h,
    ];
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

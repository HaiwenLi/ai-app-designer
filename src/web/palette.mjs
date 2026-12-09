// The palette of the page and the placing half of the gesture (Task 37b, the shelved design's
// 7.2): a press on a placeable leaf arms the kind and keeps the mock's .on mark, a press-drag
// from the leaf shows an outline of the kind's default size over the canvas viewport and the
// release over the viewport places there, a release anywhere else leaves the tool armed, and
// while armed Esc disarms and a press anywhere except the canvas viewport disarms and does
// nothing else. The placement itself - the parent under the pointer, the operation, the
// selection, the tool consumed - is bindGestures' placeAt, which the page wires in as HOOKS.
// No node: import and nothing of the page is read by id; the leaves speak through their
// data-kind and data-variant, the status line through the 'designer-status' CustomEvent the
// gestures use.
import { placeableOf } from '../core/place.mjs';
import { say, isField } from './gestures.mjs';
import { showPlaceOutline, removePlaceOutline } from './canvas.mjs';
import { dialogLive } from './dialogs.mjs';

// The words the status line shows. <词> is the leaf's own word - the text the mock gives it.
const ARMED_OF = (word) => `在画布上单击放置${word}，Esc 取消`;
const NOT_PLACEABLE_OF = (word) => `此版本还不能放置${word}`;

/**
 * BIND = bindPalette(PALETTE, HOOKS) binds the palette's leaves and the placing gesture.
 * PALETTE is the page's #palette aside; HOOKS is
 *
 *   canvas  the page's #canvas element - the scroller the outline is drawn in and the element
 *           the status CustomEvents are said on;
 *   place(clientX, clientY)
 *           the placement, bindGestures' placeAt; it answers whether a control was placed, and
 *           it consumes the tool on a place and leaves it armed on a refusal;
 *   zoom()  the page's zoom, for the outline's size.
 *
 * BIND is { armedKind, disarm, retire, clearMark, destroy }:
 *
 *   armedKind()  the kind the tool is armed for - { type, variant, word } - or null; the page
 *                hands it to bindGestures' tool, whose place press and placeAt read it;
 *   disarm()     the Esc rule: the mark off, the kind dropped, the status line cleared;
 *   retire()     the placed rule: the mark off and the kind dropped, the status left standing;
 *   clearMark()  the mark off alone - the canvas's own press rule of before this task;
 *   destroy()    the listeners off, the tracking ended, the outline down; it is idempotent.
 */
export function bindPalette(palette, { canvas, place, zoom }) {
    let armed = null;       // { type, variant, word } while the tool is armed
    let marked = null;      // the leaf the mock's .on mark is on
    let endDrag = null;     // the end of the live press-drag, while one is live
    const doc = palette.ownerDocument ?? document;

    function mark(leaf) {
        if (marked !== null) marked.classList.remove('on');
        marked = leaf;
        if (leaf !== null) leaf.classList.add('on');
    }

    function disarm() {
        if (endDrag !== null) endDrag();    // C1: a disarm ends the live press-drag too -
        armed = null;                       // the document listeners off, the outline down
        mark(null);
        say(canvas, '');
    }

    function retire() {
        armed = null;
        mark(null);
    }

    function arm(leaf, kind) {
        armed = kind;
        mark(leaf);
        say(canvas, ARMED_OF(kind.word));
    }

    // The kind and the word a leaf names, or null when it names nothing. An empty variant is
    // the kind's own default, the way placeableOf normalizes it.
    function kindOfLeaf(leaf) {
        const type = leaf.dataset.kind;
        if (typeof type !== 'string' || type === '') return null;
        return { type, variant: leaf.dataset.variant ?? '', word: (leaf.textContent ?? '').trim() };
    }

    function leafOf(event) {
        const target = event.target instanceof Element ? event.target : null;
        const leaf = target === null ? null : target.closest('.pi.leaf');
        return leaf !== null && palette.contains(leaf) ? leaf : null;
    }

    function overCanvas(x, y) {
        const box = canvas.getBoundingClientRect();
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    }

    // A press on a placeable leaf arms the kind and starts the press-drag: the outline of the
    // kind's default size follows the pointer while it is over the canvas viewport, the release
    // over the viewport places, and the release anywhere else - and a cancelled pointer -
    // leaves the tool armed. A press on a leaf that is not placeable is said by the click.
    const onPaletteDown = (event) => {
        if (endDrag !== null) endDrag();    // C1: a second press ends the first, live drag
        if (event.button !== 0) return;
        const leaf = leafOf(event);
        if (leaf === null) return;
        const kind = kindOfLeaf(leaf);
        if (kind === null || placeableOf(kind.type, kind.variant) === null) return;
        arm(leaf, kind);

        const move = (moveEvent) => {
            if (armed === null) return;     // C1: a move of a drag that no longer lives acts not
            const box = canvas.getBoundingClientRect();
            const over = overCanvas(moveEvent.clientX, moveEvent.clientY);
            removePlaceOutline(canvas);
            if (!over) return;                       // the outline only follows over the viewport
            const scale = zoom();
            showPlaceOutline(canvas, {
                type: armed.type,
                x: moveEvent.clientX - box.left + canvas.scrollLeft,
                y: moveEvent.clientY - box.top + canvas.scrollTop,
                zoom: typeof scale === 'number' && scale > 0 ? scale : 1,
            });
        };
        const up = (upEvent) => {
            endTracking();
            if (armed === null) return;
            if (!overCanvas(upEvent.clientX, upEvent.clientY)) return;
            place(upEvent.clientX, upEvent.clientY); // the placement consumes the tool on a place
        };
        const endTracking = () => {
            doc.removeEventListener('pointermove', move, true);
            doc.removeEventListener('pointerup', up, true);
            doc.removeEventListener('pointercancel', endTracking, true);
            endDrag = null;
            removePlaceOutline(canvas);
        };
        doc.addEventListener('pointermove', move, true);
        doc.addEventListener('pointerup', up, true);
        doc.addEventListener('pointercancel', endTracking, true);
        endDrag = endTracking;
    };
    palette.addEventListener('pointerdown', onPaletteDown);

    // A click on a placeable leaf arms the kind again - the pointerdown of the same click did
    // that already, so this is the leaf's answer to a click that reaches it by any other way.
    // A click on a leaf that is not placeable keeps today's mark and says so; while armed it
    // disarms first, for the leaf it names is not a kind the page can place.
    const onPaletteClick = (event) => {
        const leaf = leafOf(event);
        if (leaf === null) return;
        const kind = kindOfLeaf(leaf);
        if (kind !== null && placeableOf(kind.type, kind.variant) !== null) {
            arm(leaf, kind);
            return;
        }
        disarm();
        mark(leaf);
        say(canvas, NOT_PLACEABLE_OF((leaf.textContent ?? '').trim()));
    };
    palette.addEventListener('click', onPaletteClick);

    // Esc disarms while the tool is armed, the way the canvas's keyboard keeps its guards: no
    // key with Ctrl, Alt or Meta, no key of a field, and no key while a dialog has the page.
    function onKeydown(event) {
        if (armed === null) return;
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (isField(event.target)) return;
        if (dialogLive(doc) !== null) return;
        if (event.key !== 'Escape') return;
        disarm();
        event.preventDefault();
    }

    // A press anywhere except the canvas viewport - and except a leaf of this palette, whose
    // own handlers answer - disarms and does nothing else.
    function onElsewhere(event) {
        if (armed === null || event.button !== 0) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target !== null && (leafOf(event) !== null || canvas.contains(target))) return;
        disarm();
    }

    doc.addEventListener('keydown', onKeydown);
    doc.addEventListener('pointerdown', onElsewhere, true);

    return {
        armedKind() {
            return armed;
        },
        disarm,
        retire,
        clearMark() {
            mark(null);
        },
        destroy() {
            if (endDrag !== null) endDrag();
            palette.removeEventListener('pointerdown', onPaletteDown);
            palette.removeEventListener('click', onPaletteClick);
            doc.removeEventListener('keydown', onKeydown);
            doc.removeEventListener('pointerdown', onElsewhere, true);
            if (armed !== null) disarm();
            removePlaceOutline(canvas);
        },
    };
}

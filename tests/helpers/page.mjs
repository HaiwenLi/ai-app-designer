// What every end-to-end test of the page needs (Task 16, lifted out of move.test.mjs): the state,
// a control's rectangle, a file point on the screen, and one dispatched pointer event. A test of
// the page imports these and writes none of its own.

// The page's state, as window.designer.state() holds it.
export async function stateOf(tool) {
    return tool.page.evaluate('window.designer.state()');
}

// The rectangle of the control NAME, as state().controls holds it: [x y w h] in file pixels.
export function rectOf(state, name) {
    return state.controls.find((control) => control.name === name).rect;
}

// The screen point of a file point: ROOT is the box of #appRoot, y is counted up in the file and
// down on the screen, and x and y are multiplied by the zoom (1 until Task 19, so that task
// changes no signature).
export function screenPoint(root, x, y, zoom = 1) {
    return { x: root.x + x * zoom, y: root.y + root.h - y * zoom };
}

// The screen point of the centre of a file rectangle.
export function centreOf(root, rect, zoom = 1) {
    return screenPoint(root, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2, zoom);
}

// One pointer event, dispatched on the element SELECTOR names - the control itself, a handle, or
// the body - because the driver's drag has no step between a press and its release. The place is
// taken from the control's box, as the page's own pointer events would carry it.
export async function pointerEvent(tool, selector, type, x, y, pointerId = 7) {
    const buttons = type === 'pointerup' || type === 'pointercancel' ? 0 : 1;
    await tool.page.evaluate(`(() => {
        const target = document.querySelector(${JSON.stringify(selector)});
        target.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, {
            pointerId: ${pointerId}, clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true,
            button: 0, buttons: ${buttons},
        }));
        return true;
    })()`);
}

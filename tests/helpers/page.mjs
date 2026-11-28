// What every end-to-end test of the page needs (Task 16, lifted out of move.test.mjs; Step 0 of
// Task 18 takes in what three tests had copied): the state, a control's rectangle, a file point
// on the screen, a trusted click at a file point, one dispatched pointer event, a trusted click
// of an element, a trusted drag from a file rectangle, a press and a move left live, the page's
// frame counter, the lines and the terminators of a text, and the save dialog's wait and
// changes. A test of the page imports these and writes none of its own.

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

// A trusted click at the file point POINT ([x, y]), as the owner would click it, with the keys
// of MODIFIERS ('ctrl', 'shift') held. ZOOM is the page's zoom (1 until Task 19), passed to
// screenPoint as the other helpers pass it.
export async function clickPoint(tool, root, point, { modifiers = [], zoom = 1 } = {}) {
    const at = screenPoint(root, point[0], point[1], zoom);
    await tool.page.click(at.x, at.y, { modifiers });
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

// A trusted click at the centre of the box of the element SELECTOR names, as the owner would
// click it, with the keys of MODIFIERS held. An empty list clicks with none, as the driver's
// click takes an empty list for the bits of none.
export async function clickElement(tool, selector, modifiers = []) {
    const box = await tool.page.box(selector);
    await tool.page.click(box.x + box.w / 2, box.y + box.h / 2, { modifiers });
}

// A trusted drag from the centre of the file rectangle RECT by [dx, dy], in file pixels - y up in
// the file, down on the screen. ZOOM is the page's zoom (1 until Task 19).
export async function dragRect(tool, root, rect, dx, dy, zoom = 1) {
    const from = centreOf(root, rect, zoom);
    const to = screenPoint(root, rect[0] + rect[2] / 2 + dx, rect[1] + rect[3] / 2 + dy, zoom);
    await tool.page.drag(from.x, from.y, to.x, to.y);
}

// A dispatched pointerdown at the file point FROM and a pointermove at the file point TO, both on
// the element SELECTOR names. The gesture is left live, for a test that looks at the page in the
// middle of one and then releases with pointerEvent. ZOOM is the page's zoom (1 until Task 19).
export async function pressMove(tool, root, selector, from, to, zoom = 1) {
    const start = screenPoint(root, from[0], from[1], zoom);
    await pointerEvent(tool, selector, 'pointerdown', start.x, start.y);
    const end = screenPoint(root, to[0], to[1], zoom);
    await pointerEvent(tool, selector, 'pointermove', end.x, end.y);
}

// The lines of TEXT without their terminators, split as readAppSource splits them.
export function linesOf(text) {
    const lines = text.split(/\r\n|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
}

// The terminators of TEXT, in order.
export function terminatorsOf(text) {
    return text.match(/\r\n|\n/g) ?? [];
}

// Waits until `#dlgSave` is in the document.
export async function waitForSaveDialog(tool) {
    await tool.page.waitFor("document.querySelector('#dlgSave') !== null");
}

// The changes the save dialog lists, as it shows them: { line, kind, old, new } for each.
export async function saveDialogChanges(tool) {
    return tool.page.evaluate(`(() => [...document.querySelectorAll('#dlgSave .dlg-change')].map((row) => ({
        line: Number(row.dataset.line),
        kind: row.dataset.kind,
        old: row.querySelector('.dlg-old').textContent,
        new: row.querySelector('.dlg-new').textContent,
    })))()`);
}

// Waits until `#dlgReload` is in the document.
export async function waitForReloadDialog(tool) {
    await tool.page.waitFor("document.querySelector('#dlgReload') !== null", 6000);
}

// The page's frame counter (Task 35). startFrameCounter installs a requestAnimationFrame tick in
// the page through its evaluate: window.__frames counts the frames since the install. The
// install is idempotent - a second call finds window.__frames already there and stacks no second
// counter. readFrames(TOOL, MS) reads window.__frames back and pairs it with MS, the elapsed
// time the caller measured around the window it wants the frames of (performance.now() taken
// before and after, say, a paced drag), answering { frames, ms }.
export async function startFrameCounter(tool) {
    return tool.page.evaluate(`(() => {
        if (window.__frames !== undefined) return false;    // installed once: no second counter
        window.__frames = 0;
        const tick = () => {
            window.__frames += 1;
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        return true;
    })()`);
}

export async function readFrames(tool, ms) {
    const frames = await tool.page.evaluate('window.__frames');
    return { frames, ms };
}

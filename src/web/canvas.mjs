// The canvas of the page (Task 13): the controls of the open file, drawn where the file puts
// them. No node: import and no file access - the page loads this module, and the texts of the
// file go in as text.
import { kindOf } from '../core/kinds.mjs';
import { canMove, literalOf, numbersOf } from '../core/rectsOf.mjs';
import { METRICS } from '../core/metrics.mjs';

/**
 * VIEW = renderCanvas(ROOT, SESSION) draws the app the session holds into ROOT - the page's
 * scroll container, #canvas - and keeps it current:
 *
 *   - one #appSizer div between ROOT and the app root: it carries the margin the stylesheet
 *     gives it (132 px above and 34 px to the left, where the rulers begin) and the scaled size
 *     of the drawing, so ROOT scrolls by the zoom;
 *   - inside it, one #appRoot div, exactly the app root in size (state().root) in file pixels,
 *     scaled for the eye alone by a transform: scale(zoom) with its origin at the top-left
 *     corner, and a custom property --zoom that the stylesheet's one-pixel rules are divided by
 *     (design 9.4: every number the tool shows or writes stays in file pixels);
 *   - one div.ctl per entry of state().controls whose onCanvas is true, in file order, with
 *     data-name="<name>" and left = x, top = <root height> - (y + h), width = w,
 *     height = h. The rectangle is the file's ([x y w h], y up from the app root's bottom); the
 *     page flips y exactly once, here, where it draws. The rectangles and the properties come from
 *     session.current(), the model the edits have left, so a drag is drawn where it was recorded;
 *   - inside it, one element of the kind's draw class (KINDS), holding what the file sets:
 *     the text, the title, the value or the items - always through textContent, never as
 *     HTML;
 *   - a control whose visible is false carries the class hidden and is drawn faint;
 *   - a selected control carries the class sel and an outline in the selection colour;
 *   - the primary selection, when it is the only one and the control can be moved (canMove -
 *     a tab, a grid child and the figure never show them: they cannot be resized, design 9.7),
 *     carries the eight resize handles - an overlay of one .hh per corner and edge midpoint,
 *     each anchored on its corner or midpoint, centred there by the stylesheet, and divided by
 *     the zoom with it, so a handle stays 6 px on the screen at every zoom;
 *   - while a gesture is live the overlay is taken out of the page, and it is put back when the
 *     gesture ends: bindGestures says so with a 'designer-handles' CustomEvent on ROOT (detail
 *     'hide' or 'show'), because the review of Task 14 found the handles standing at the
 *     rectangle of before a drag;
 *   - a uitabgroup draws its strip of every tab's title - each title carries
 *     data-tab="<the tab's name>" and data-group="<the name of its group>", which a press of
 *     the gestures catches (design 9.4); of its tabs only the one whose onCanvas is true is
 *     drawn - the one the owner picked, or the one the group's literal SelectedTab names, else
 *     the first (the session decides, and the canvas follows onCanvas);
 *   - a type with no spec is drawn as a frame that carries the type's name.
 *
 * The drawing is made again after every change of the session - an open, an edit, a selection,
 * a zoom: renderCanvas subscribes with session.subscribe and draws once at once. destroy()
 * stops the subscription and empties ROOT; it is idempotent.
 *
 * The outline of the place gesture (Task 37b) lives here too: showPlaceOutline puts one
 * div.place-outline into ROOT, and removePlaceOutline takes it down again. It is drawn in
 * screen pixels - the kind's default size scaled by the zoom, centred on the pointer - and it
 * takes no pointer, the rubber band's way.
 */
export function renderCanvas(root, session) {
    let stopped = false;
    let overlay = null;      // the handles overlay as the last draw made it

    function draw() {
        if (stopped) return;
        const view = session.state();
        const model = session.current();
        // The sizer stands even when nothing is drawn: the page reads the margin from its
        // style, to fit a file into the view the margin leaves.
        const sizer = document.createElement('div');
        sizer.id = 'appSizer';
        if (model !== null && view.root.length === 2) {
            const [width, height] = view.root;
            const zoom = view.zoom;
            sizer.style.width = `${width * zoom}px`;
            sizer.style.height = `${height * zoom}px`;

            const appRoot = document.createElement('div');
            appRoot.id = 'appRoot';
            appRoot.style.width = `${width}px`;
            appRoot.style.height = `${height}px`;
            appRoot.style.setProperty('--zoom', String(zoom));
            if (zoom !== 1) appRoot.style.transform = `scale(${zoom})`;

            const byName = new Map(model.controls.map((control) => [control.name, control]));
            const stateByName = new Map(view.controls.map((entry) => [entry.name, entry]));
            const selected = new Set(view.selection);

            for (const entry of view.controls) {
                if (!entry.onCanvas) continue;
                const control = byName.get(entry.name);
                if (control === undefined) continue;
                const element = controlElement(control, entry, height, byName, stateByName, model);
                if (selected.has(entry.name)) {
                    element.classList.add('sel');
                    element.style.outline = '1px solid var(--sel)';
                }
                appRoot.append(element);
            }

            overlay = null;
            if (view.selection.length === 1) {
                const name = view.selection[0];
                const primary = stateByName.get(name);
                const control = byName.get(name);
                if (primary !== undefined && control !== undefined && canMove(control)
                        && primary.onCanvas === true && primary.rect !== null) {
                    overlay = handlesOf(primary.rect, height);
                    appRoot.append(overlay);
                }
            }

            sizer.append(appRoot);
        }
        root.replaceChildren(sizer);
    }

    // The gestures hide the overlay while they are live and ask for it back when they end. Out
    // of the page while hidden - a count of the .hh elements goes to 0; back into the app root
    // when shown, which is the app root as the last draw made it: an edit's redraw replaces the
    // overlay anyway, so a stale re-append cannot happen.
    function onHandles(event) {
        if (overlay === null) return;
        if (event.detail === 'hide') {
            overlay.remove();
            return;
        }
        if (!overlay.isConnected) {
            const appRoot = root.querySelector('#appRoot');
            if (appRoot !== null) appRoot.append(overlay);
        }
    }
    root.addEventListener('designer-handles', onHandles);

    const unsubscribe = session.subscribe(draw);
    draw();

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            unsubscribe();
            root.removeEventListener('designer-handles', onHandles);
            root.replaceChildren();
        },
    };
}

/**
 * MARGIN = marginOf(ROOT) answers the margin the sizer keeps above the app root and to its
 * left - { left, top } in screen pixels, read from #appSizer's computed style inside ROOT,
 * the scroller: the numbers are the stylesheet's, never a script's. With no sizer in ROOT it
 * answers zeros. The page shares this one reading wherever the margin matters (viewOf fits a
 * file into the view the margin leaves; the rulers set their ticks and numbers by it).
 */
export function marginOf(root) {
    const sizer = root.querySelector('#appSizer');
    const style = sizer === null ? null : getComputedStyle(sizer);
    return {
        left: style === null ? 0 : parseFloat(style.marginLeft) || 0,
        top: style === null ? 0 : parseFloat(style.marginTop) || 0,
    };
}

// ===========================================================================
// The outline of the place gesture (Task 37b): one div.place-outline in the canvas host ROOT,
// in screen pixels - the kind's default size (KINDS[TYPE].size) scaled by ZOOM, its centre at
// the point X, Y relative to ROOT's box - with a dashed selection-colour border and no pointer
// of its own, the rubber band's way. Any outline of before comes down first, so a drag that
// crosses the viewport's edge leaves one outline behind. The page's redraws replace ROOT's
// children; a drag from the palette makes no announcement, so the outline stands while the
// drag is live, and the caller takes it down at every end.
export function showPlaceOutline(root, { type, x, y, zoom }) {
    removePlaceOutline(root);
    const spec = typeof type === 'string' ? kindOf(type) : null;
    const size = spec !== null && Array.isArray(spec.size) ? spec.size : [100, 22];
    const scale = typeof zoom === 'number' && zoom > 0 ? zoom : 1;
    const width = size[0] * scale;
    const height = size[1] * scale;
    const outline = root.ownerDocument.createElement('div');
    outline.className = 'place-outline';
    outline.style.cssText = 'position:absolute;pointer-events:none;'
        + 'border:1px dashed var(--sel);box-sizing:border-box;'
        + `left:${x - width / 2}px;top:${y - height / 2}px;`
        + `width:${width}px;height:${height}px`;
    root.append(outline);
    return outline;
}

// Takes the outline of the place gesture off the canvas host, at every end of the gesture.
export function removePlaceOutline(root) {
    for (const element of root.querySelectorAll('.place-outline')) element.remove();
}

// ===========================================================================
// The eight resize handles of the primary selection, in an overlay that lets the pointer through
// everywhere but on a handle: one .hh at each corner and at each edge midpoint, centred on the
// rectangle, each with its data-handle - nw, n, ne, w, e, sw, s, se, in the order they are
// drawn - and the cursor of its direction (app.css). The script writes only the point a handle
// is anchored on: the stylesheet centres the handle on it with translate(-50%, -50%) and keeps
// its 6 px on the screen at every zoom, dividing its size and its border by --zoom.
function handlesOf(rect, rootHeight) {
    const [x, y, w, h] = rect;
    const left = x;
    const right = x + w;
    const top = rootHeight - (y + h);
    const bottom = rootHeight - y;
    const middleX = x + w / 2;
    const middleY = rootHeight - (y + h / 2);

    const overlay = document.createElement('div');
    overlay.className = 'ov';
    const points = [
        ['nw', left, top], ['n', middleX, top], ['ne', right, top],
        ['w', left, middleY], ['e', right, middleY],
        ['sw', left, bottom], ['s', middleX, bottom], ['se', right, bottom],
    ];
    for (const [handle, px, py] of points) {
        const element = document.createElement('div');
        element.className = 'hh';
        element.dataset.handle = handle;
        element.style.left = `${px}px`;
        element.style.top = `${py}px`;
        overlay.append(element);
    }
    return overlay;
}

// ===========================================================================
// One div.ctl of a control that is on the canvas, and the inner element of its kind.
function controlElement(control, entry, rootHeight, byName, stateByName, model) {
    const [x, y, w, h] = entry.rect;
    const element = document.createElement('div');
    element.className = entry.visible ? 'ctl' : 'ctl hidden';
    element.dataset.name = control.name;
    element.style.left = `${x}px`;
    element.style.top = `${rootHeight - (y + h)}px`;
    element.style.width = `${w}px`;
    element.style.height = `${h}px`;

    const spec = kindOf(control.type);
    const kind = spec === null ? 'frame' : spec.draw;
    const drawing = document.createElement('div');
    drawing.className = `d d-${kind}`;
    styleOf(drawing, control);
    fill(drawing, control, kind, byName, stateByName, model);
    element.append(drawing);
    return element;
}

// ===========================================================================
// What the file sets, into the drawing: the text, the title, the value, the items, and the
// font, colour and alignment of the control. Text always goes in as text.
function fill(drawing, control, kind, byName, stateByName, model) {
    switch (kind) {
        case 'label': {
            drawing.textContent = textOf(control, 'Text');
            break;
        }
        case 'button': {
            drawing.textContent = textOf(control, 'Text');
            if (isStateButton(control) && literalOf(control, 'Value') === true) {
                drawing.classList.add('on');
            }
            break;
        }
        case 'editfield': {
            drawing.textContent = displayOf(literalOf(control, 'Value'));
            break;
        }
        case 'dropdown': {
            drawing.textContent = chosenOf(control);
            break;
        }
        case 'checkbox':
        case 'radiobutton': {
            const box = document.createElement('span');
            box.className = 'box';
            if (literalOf(control, 'Value') === true) box.classList.add('on');
            const label = document.createElement('span');
            label.className = 'label';
            label.textContent = textOf(control, 'Text');
            drawing.append(box, label);
            break;
        }
        case 'slider': {
            const thumb = document.createElement('span');
            thumb.className = 'thumb';
            thumb.style.left = `${sliderPercent(control)}%`;
            drawing.append(thumb);
            break;
        }
        case 'textarea': {
            drawing.textContent = linesOf(literalOf(control, 'Value'));
            break;
        }
        case 'listbox': {
            for (const item of itemsOf(control)) {
                const row = document.createElement('div');
                row.className = 'item';
                if (chosenOf(control) === item) row.classList.add('on');
                row.textContent = item;
                drawing.append(row);
            }
            break;
        }
        case 'axes': {
            const label = model.axesLabels.find((entry) => entry.control === control.name
                && entry.kind === 'title');
            if (label !== undefined) {
                const title = document.createElement('div');
                title.className = 'axistitle';
                title.textContent = String(label.text);
                drawing.append(title);
            }
            break;
        }
        case 'panel':
        case 'buttongroup': {
            const title = textOf(control, 'Title');
            if (title !== '') {
                const band = document.createElement('div');
                band.className = 'title';
                band.textContent = title;
                drawing.append(band);
            }
            break;
        }
        // The ten kinds of the last slice (Task 33): what the file sets is drawn, the rest is
        // MATLAB's default for the kind. The faces themselves are controls.css's approximations.
        case 'image': {
            // The server does not serve the image file, so the face is a placeholder frame
            // that carries the source's name; no <img> is ever loaded.
            drawing.textContent = textOf(control, 'ImageSource');
            break;
        }
        case 'hyperlink': {
            const text = textOf(control, 'Text');
            drawing.textContent = text === '' ? 'Hyperlink' : text;
            break;
        }
        case 'spinner': {
            const value = literalOf(control, 'Value');
            drawing.textContent = typeof value === 'number' ? displayOf(value) : '0';
            break;
        }
        case 'switch': {
            // A switch's Value is an element of its Items, whose defaults are Off and On.
            if (literalOf(control, 'Value') === 'On') drawing.classList.add('on');
            const knob = document.createElement('span');
            knob.className = 'knob';
            drawing.append(knob);
            break;
        }
        case 'datepicker': {
            drawing.textContent = textOf(control, 'Placeholder');
            break;
        }
        case 'table': {
            const names = literalOf(control, 'ColumnName');
            if (Array.isArray(names)) {
                const head = document.createElement('div');
                head.className = 'head';
                for (const item of names) {
                    const cell = document.createElement('div');
                    cell.className = 'hcell';
                    cell.textContent = String(item);
                    head.append(cell);
                }
                drawing.append(head);
            }
            break;
        }
        case 'tree': {
            // The nodes are child objects, not properties of the tree: the face is the frame.
            break;
        }
        case 'lamp': {
            const color = rgbOf(literalOf(control, 'Color'));
            if (color !== null) drawing.style.background = color;
            break;
        }
        case 'gauge': {
            // The approximate face is the scale ring alone; the value is not drawn.
            break;
        }
        case 'knob': {
            // The pointer turns with the value inside the limits (MATLAB's defaults 0 of
            // [0 100]; the CSS var holds the same -135 degrees then).
            const value = literalOf(control, 'Value');
            const limits = numbersOf(literalOf(control, 'Limits'));
            if (typeof value === 'number' && limits !== null && limits.length === 2
                    && limits[0] < limits[1]) {
                const part = (value - limits[0]) / (limits[1] - limits[0]);
                const turn = -135 + Math.max(0, Math.min(1, part)) * 270;
                drawing.style.setProperty('--turn', `${turn}deg`);
            }
            break;
        }
        case 'tabgroup': {
            const strip = document.createElement('div');
            strip.className = 'strip';
            for (const tab of byName.values()) {
                if (tab.type !== 'uitab' || tab.parent !== control.name) continue;
                const title = document.createElement('div');
                title.className = 'tabtitle';
                title.dataset.tab = tab.name;
                title.dataset.group = control.name;
                if (stateByName.get(tab.name)?.onCanvas === true) title.classList.add('on');
                const text = textOf(tab, 'Title');
                title.textContent = text === '' ? tab.name : text;
                strip.append(title);
            }
            drawing.append(strip);
            break;
        }
        case 'frame': {
            drawing.textContent = control.type;
            break;
        }
        default: {
            // a uitab, a uigridlayout and the figure carry no content of their own
            break;
        }
    }
}

// ===========================================================================
// textOf and the readings below take the one literalOf the core exports (rectsOf.mjs): the
// copies this module kept until Task 34 are folded into it.

// ===========================================================================
function textOf(control, name) {
    const value = literalOf(control, name);
    return typeof value === 'string' ? value : '';
}

// ===========================================================================
function isStateButton(control) {
    return control.type === 'uibutton' && control.args.some((arg) => arg.name === 'state');
}

// ===========================================================================
function itemsOf(control) {
    const value = literalOf(control, 'Items');
    if (Array.isArray(value)) return value.map((item) => String(item));
    if (typeof value === 'string') return [value];
    return [];
}

// ===========================================================================
// The value a dropdown or a list box shows: its own Value when it is a string, else the first
// item (a dropdown with no Value shows the first item, as MATLAB does).
function chosenOf(control) {
    const value = literalOf(control, 'Value');
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    const items = itemsOf(control);
    return items.length === 0 ? '' : items[0];
}

// ===========================================================================
function displayOf(value) {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
    return String(value);
}

// ===========================================================================
function linesOf(value) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((line) => String(line)).join('\n');
    if (value === null || value === undefined) return '';
    return String(value);
}

// ===========================================================================
// The thumb of a slider, as a percentage of the way from the minimum to the maximum.
function sliderPercent(control) {
    const limits = numbersOf(literalOf(control, 'Limits'));
    const low = limits !== null && limits.length === 2 ? limits[0] : 0;
    const high = limits !== null && limits.length === 2 ? limits[1] : 1;
    const value = literalOf(control, 'Value');
    if (typeof value !== 'number' || high === low) return 0;
    const percent = ((value - low) / (high - low)) * 100;
    return Math.max(0, Math.min(100, percent));
}

// ===========================================================================
// The font, colour and alignment the file sets.
function styleOf(drawing, control) {
    const size = literalOf(control, 'FontSize');
    if (typeof size === 'number') drawing.style.fontSize = `${size}px`;
    if (literalOf(control, 'FontWeight') === 'bold') drawing.style.fontWeight = '700';
    const alignment = literalOf(control, 'HorizontalAlignment');
    if (alignment === 'center') drawing.style.justifyContent = 'center';
    else if (alignment === 'right') drawing.style.justifyContent = 'flex-end';
    const background = rgbOf(literalOf(control, 'BackgroundColor'));
    if (background !== null) drawing.style.background = background;
    const color = rgbOf(literalOf(control, 'FontColor'));
    if (color !== null) drawing.style.color = color;
}

// ===========================================================================
// An RGB literal (three numbers from 0 to 1, as a matrix) as a CSS colour.
function rgbOf(literal) {
    const numbers = numbersOf(literal);
    if (numbers === null || numbers.length !== 3) return null;
    const byte = (value) => Math.max(0, Math.min(255, Math.round(value * 255)));
    return `rgb(${byte(numbers[0])}, ${byte(numbers[1])}, ${byte(numbers[2])})`;
}

/**
 * SIZE = measureFace(CONTROL) answers the natural size [w, h] of the control's face, in file
 * pixels - what the grid solver's 'fit' rows and columns are computed from (Task 34). The
 * face is built exactly as the canvas builds it, controlElement's div.ctl holding one .d
 * d-<kind> filled from the file's properties - and hung for a moment off #appRoot, where
 * the kinds' stylesheet lives, then read and taken down again, all inside this one call.
 *
 * The face is sized by nature, not by the cell it would land in: position static, its width
 * max-content - the text's own width, the kinds' white-space rules keeping it one line -
 * and its height the kind's natural height, METRICS.controlHeight (the one-row height
 * MATLAB gives a control), or the kind spec's own default where it carries one (the ten
 * kinds of Task 33). Deviations from MATLAB, said once here: a container's natural size is
 * its contents' in MATLAB, and is the one-row height here - a 'fit' row holding a panel is
 * 22 high; the axes title is not part of the measure (the stub model carries no labels); and
 * the first solve of a file runs before the canvas has drawn its first #appRoot, so it
 * measures on the body, where the kinds' padding and border do not reach - a 'fit' WIDTH
 * from that one measure can sit a few pixels off, and the next version's solve corrects it.
 * The heights, and every exact and '1x' size, are exact at every solve.
 *
 * Null answers for a control that is not an object, and [0, 0] does not answer: a measure
 * of nothing is not a size. This is the page's DOM work and nothing else; the solver in
 * src/core/grid.mjs stays pure and takes the numbers.
 */
export function measureFace(control) {
    if (control === null || typeof control !== 'object') return null;
    const spec = kindOf(control.type);
    const kind = spec === null ? 'frame' : spec.draw;
    const height = spec !== null && Array.isArray(spec.size) ? spec.size[1] : METRICS.controlHeight;

    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
    const face = document.createElement('div');
    face.className = `d d-${kind}`;
    face.style.cssText = 'position:static;inset:auto;width:max-content;'
        + `height:${height}px;box-sizing:border-box`;
    styleOf(face, control);
    fill(face, control, kind, new Map(), new Map(), { axesLabels: [] });
    host.append(face);
    (document.querySelector('#appRoot') ?? document.body).append(host);
    const size = [face.offsetWidth, face.offsetHeight];
    host.remove();
    return size;
}

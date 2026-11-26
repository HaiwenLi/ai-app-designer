// The canvas of the page (Task 13): the controls of the open file, drawn where the file puts
// them. No node: import and no file access - the page loads this module, and the texts of the
// file go in as text.
import { kindOf } from '../core/kinds.mjs';

/**
 * VIEW = renderCanvas(ROOT, SESSION) draws the app the session holds into ROOT - the page's
 * scroll container, #canvas - and keeps it current:
 *
 *   - one #appRoot div, exactly the app root in size (state().root), drawn 1:1 at 100 %;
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
 *   - the primary selection, when it is the only one, carries the eight resize handles - an
 *     overlay of one .hh per corner and edge midpoint; they resize from Task 16 on;
 *   - a uitabgroup draws its strip of every tab's title; of its tabs only the one whose
 *     onCanvas is true is drawn - the one the group's literal SelectedTab names, else the
 *     first (the session decides, and the canvas follows onCanvas);
 *   - a type with no spec is drawn as a frame that carries the type's name.
 *
 * The drawing is made again after every change of the session - an open, an edit, a selection:
 * renderCanvas subscribes with session.subscribe and draws once at once. destroy() stops the
 * subscription and empties ROOT; it is idempotent. The zoom, 1 here, is Task 19's.
 */
export function renderCanvas(root, session) {
    let stopped = false;

    function draw() {
        if (stopped) return;
        const view = session.state();
        const model = session.current();
        if (model === null || view.root.length !== 2) {
            root.replaceChildren();
            return;
        }

        const [width, height] = view.root;
        const appRoot = document.createElement('div');
        appRoot.id = 'appRoot';
        appRoot.style.width = `${width}px`;
        appRoot.style.height = `${height}px`;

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

        if (view.selection.length === 1) {
            const primary = stateByName.get(view.selection[0]);
            if (primary !== undefined && primary.onCanvas === true && primary.rect !== null) {
                appRoot.append(handlesOf(primary.rect, height));
            }
        }

        root.replaceChildren(appRoot);
    }

    const unsubscribe = session.subscribe(draw);
    draw();

    return {
        destroy() {
            if (stopped) return;
            stopped = true;
            unsubscribe();
            root.replaceChildren();
        },
    };
}

// ===========================================================================
// The eight resize handles of the primary selection, in an overlay that does not take the
// pointer: one .hh at each corner and at each edge midpoint, 6 px square, centred on the rectangle.
function handlesOf(rect, rootHeight) {
    const [x, y, w, h] = rect;
    const left = x;
    const right = x + w;
    const top = rootHeight - (y + h);
    const bottom = rootHeight - y;
    const middleX = x + w / 2;
    const middleY = rootHeight - (y + h / 2);
    const size = 6;

    const overlay = document.createElement('div');
    overlay.className = 'ov';
    const points = [
        [left, top], [middleX, top], [right, top],
        [left, middleY], [right, middleY],
        [left, bottom], [middleX, bottom], [right, bottom],
    ];
    for (const [px, py] of points) {
        const handle = document.createElement('div');
        handle.className = 'hh';
        handle.style.left = `${px - size / 2}px`;
        handle.style.top = `${py - size / 2}px`;
        overlay.append(handle);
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
        case 'tabgroup': {
            const strip = document.createElement('div');
            strip.className = 'strip';
            for (const tab of byName.values()) {
                if (tab.type !== 'uitab' || tab.parent !== control.name) continue;
                const title = document.createElement('div');
                title.className = 'tabtitle';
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
// The effective literal value of a property: the last assignment when it is a literal, or null.
function literalOf(control, name) {
    let value = null;
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) value = prop.literal;
    }
    return value;
}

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

// ===========================================================================
function numbersOf(literal) {
    if (!Array.isArray(literal)) return null;
    const flat = literal.length === 1 && Array.isArray(literal[0]) ? literal[0] : literal;
    return flat.every((value) => typeof value === 'number') ? flat : null;
}

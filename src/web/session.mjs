// The page's session (Task 12, extended by Task 13): one opened app, its bytes read by the
// pure reader, its model parsed by the pure parser, and the placement of every control on the
// canvas computed once per version by the pure core. The reads that need the DOM or gestures
// arrive in Task 14; this is the shape they grow from.
import { readAppSource } from '../core/readAppSource.mjs';
import { parseComponents } from '../core/parseComponents.mjs';
import { rectsOf, positionOf } from '../core/rectsOf.mjs';
import { controlRects } from '../core/controlRects.mjs';

/**
 * SESSION = createSession() answers the page's session:
 *
 *   opened          { id, name, sha256, bytes, source, model } of the open file, or null.
 *                   bytes is the Uint8Array the reader decoded; source is readAppSource's
 *                   Source; model is parseComponents' Model.
 *   version         a number that grows by one each time the session changes (now: each open)
 *   open(file)      reads file.bytes (a Uint8Array, or the server's base64 text) with
 *                   readAppSource under file.name, parses it with parseComponents, keeps the
 *                   result as opened, and answers it. The reader's and parser's errors are thrown
 *                   unchanged, and opened and version stay as they were.
 *   subscribe(fn)   calls fn(session) after every change; answers a function that stops it.
 *   state()         { id, name, version, dirty, selection, zoom, saveTime, root, controls,
 *                   diagnostics } - the part of the page's state the session alone knows.
 *                   root is the app root as [w, h], [] when the file has no uifigure.
 *                   controls is one entry per control of the model, in file order:
 *                     { name, type, parent, rect, onCanvas, placedByGrid, visible }.
 *                   rect is the control's absolute rectangle in file pixels ([x y w h], y up
 *                   from the app root's bottom), or null when the control cannot be placed:
 *                   it has no literal Position (a uitab and a uigridlayout are excepted - the
 *                   tab's and the grid's rectangles are computed), a uigridlayout places it,
 *                   or its parent chain leaves the figure (its parent is not a control the file
 *                   creates, or has no rectangle of its own). onCanvas says whether the page
 *                   draws it (a control on the tab that is not shown has a rectangle but is not
 *                   drawn); placedByGrid says that a uigridlayout places it, which this version
 *                   does not draw; visible says the file does not give it Visible 'off'.
 *                   diagnostics names, in file order, every control that cannot be placed -
 *                   a control without a Position line, a control a grid places, and a control
 *                   whose parent has no rectangle - and says when the app root fell back to
 *                   800 x 600. (Task 13 fills root, controls and diagnostics; Task 14 adds the
 *                   rest of the state.)
 *
 * Nothing is written anywhere, and nothing from the file is evaluated.
 */
export function createSession() {
    let opened = null;
    let version = 0;
    let layout = emptyLayout();
    const listeners = new Set();

    function notify() {
        for (const listener of listeners) listener(session);
    }

    const session = {
        get opened() {
            return opened;
        },
        get version() {
            return version;
        },

        open(file) {
            const bytes = bytesOf(file.bytes);
            const source = readAppSource(bytes, file.name ?? '');
            const model = parseComponents(source);
            opened = {
                id: file.id,
                name: file.name,
                sha256: file.sha256,
                bytes,
                source,
                model,
            };
            layout = layoutOf(model);
            version += 1;
            notify();
            return opened;
        },

        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },

        state() {
            return {
                id: opened === null ? null : opened.id,
                name: opened === null ? null : opened.name,
                version,
                dirty: false,
                selection: [],
                zoom: 1,
                saveTime: null,
                root: layout.root.slice(),
                controls: layout.controls.map((control) => ({
                    ...control,
                    rect: control.rect === null ? null : control.rect.slice(),
                })),
                diagnostics: layout.diagnostics.slice(),
            };
        },
    };

    return session;
}

// ===========================================================================
// The placement of the model on the canvas: the app root, one entry per control, and the
// diagnostics of what cannot be placed. Nothing here touches the DOM.
function layoutOf(model) {
    const figure = model.controls.find((control) => control.type === 'uifigure');
    if (figure === undefined) return emptyLayout();

    const relative = rectsOf(model);
    const rootRow = relative.find((row) => row.name === '$root');
    const rows = controlRects(relative);
    const rowByName = new Map(rows.map((row) => [row.name, row]));

    const diagnostics = [];
    if (positionOf(figure) === null) {
        diagnostics.push(`${figure.name}：没有 Position 行，应用根按 ${rootRow.w} × ${rootRow.h} 显示`);
    }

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
            visible: literalOf(control, 'Visible') !== 'off',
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
            diagnostics.push(`${control.name}：由网格布局放置，此版本不显示`);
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
        const row = rowByName.get(control.name);
        entries.get(control.name).rect = [row.x, row.y, row.w, row.h];
    }

    // --- the tab a group shows: its literal SelectedTab, else the first -----------
    const selected = new Map();
    for (const group of model.controls) {
        if (group.type !== 'uitabgroup') continue;
        const tabs = model.controls.filter((tab) => tab.type === 'uitab'
            && tab.parent === group.name);
        if (tabs.length === 0) continue;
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
// The effective literal value of a property: the last assignment when it is a literal, or null.
function literalOf(control, name) {
    let value = null;
    for (const prop of control.props) {
        if (prop.name === name && prop.isLiteral) value = prop.literal;
    }
    return value;
}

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

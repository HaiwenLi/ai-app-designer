/**
 * The kinds of the designer's palette (design 9.6), one spec per constructor:
 *
 *   KINDS[constructorName] = { container, draw }
 *
 * container says where the kind sits in a parent chain, and so what a parent does to a child:
 *   'figure'    the app root. It has no rectangle of its own: its Position's width and height
 *               are the root's (rectsOf).
 *   'panel'     a uipanel or a uibuttongroup: a bordered box with an optional title band, and
 *               a drawable area its children are placed from.
 *   'tabgroup'  a uitabgroup: a 24 px strip of tab titles at its top; it owns the tabs.
 *   'tab'       a uitab: a page its tab group sizes - the file holds no Position for it.
 *   'grid'      a uigridlayout: a padded area whose rows and columns are Task 34's.
 *   null        a leaf control: its children, if any, are not placed from it.
 *
 * draw is the name of the class of the inner element in controls.css that draws the kind, so
 * that the canvas, the tree and the palette can agree on a kind without their own switches.
 * A variant is not a kind: a uieditfield is one kind whether its text is text or numeric, and
 * a uibutton one whether it is push or state.
 *
 * The 26 kinds of the palette are all here: the 16 of the first slices (uilabel, uieditfield,
 * uidropdown, uibutton, uicheckbox, uiradiobutton, uibuttongroup, uislider, uitextarea,
 * uilistbox, uiaxes, uipanel, uitabgroup, uitab, uigridlayout and uifigure) and the ten of the
 * last slice (Task 33): uiimage, uihyperlink, uispinner, uiswitch, uidatepicker, uitable,
 * uitree, uilamp, uigauge and uiknob. The ten are leaves (container: null) and are drawn as an
 * exact frame with an approximate face (design 9.6); uiimage draws a placeholder frame - the
 * server does not serve the image file its ImageSource names. The ten also carry size, the
 * default size of a new control of the kind as [width, height] in file pixels: R2021b's default
 * Position where its doc names one (image 100x100, hyperlink 70x22, spinner 100x22, switch
 * 45x20 without its state labels, date picker 150x22, lamp 20x20), and the builder's choice
 * where it does not (table 300x200, tree 150x150 after the doc's example, gauge 100x100, knob
 * 60x60 after the knob doc's examples). The first 16 carry no size: placing a control is not
 * part of version 1, and G13 will record theirs when it needs them.
 *
 * Variants of the ten (R2021b): a uiknob is continuous (default) or discrete, a uigauge
 * circular (default), linear, ninetydegree or semicircular; propertyTable resolves those
 * defaults. A uiswitch has style variants on R2021b too, but the words the release takes were
 * not pinned, so its default variant alone is recorded and its table is the one table.
 *
 * Nothing from the file is evaluated: a type is looked up by name, and the answer is one of
 * this module's own objects.
 */
export const KINDS = Object.freeze({
    uifigure: Object.freeze({ container: 'figure', draw: 'figure' }),
    uipanel: Object.freeze({ container: 'panel', draw: 'panel' }),
    uibuttongroup: Object.freeze({ container: 'panel', draw: 'buttongroup' }),
    uitabgroup: Object.freeze({ container: 'tabgroup', draw: 'tabgroup' }),
    uitab: Object.freeze({ container: 'tab', draw: 'tab' }),
    uigridlayout: Object.freeze({ container: 'grid', draw: 'grid' }),
    uilabel: Object.freeze({ container: null, draw: 'label' }),
    uieditfield: Object.freeze({ container: null, draw: 'editfield' }),
    uidropdown: Object.freeze({ container: null, draw: 'dropdown' }),
    uibutton: Object.freeze({ container: null, draw: 'button' }),
    uicheckbox: Object.freeze({ container: null, draw: 'checkbox' }),
    uiradiobutton: Object.freeze({ container: null, draw: 'radiobutton' }),
    uislider: Object.freeze({ container: null, draw: 'slider' }),
    uitextarea: Object.freeze({ container: null, draw: 'textarea' }),
    uilistbox: Object.freeze({ container: null, draw: 'listbox' }),
    uiaxes: Object.freeze({ container: null, draw: 'axes' }),
    uiimage: Object.freeze({ container: null, draw: 'image', size: [100, 100] }),
    uihyperlink: Object.freeze({ container: null, draw: 'hyperlink', size: [70, 22] }),
    uispinner: Object.freeze({ container: null, draw: 'spinner', size: [100, 22] }),
    uiswitch: Object.freeze({ container: null, draw: 'switch', size: [45, 20] }),
    uidatepicker: Object.freeze({ container: null, draw: 'datepicker', size: [150, 22] }),
    uitable: Object.freeze({ container: null, draw: 'table', size: [300, 200] }),
    uitree: Object.freeze({ container: null, draw: 'tree', size: [150, 150] }),
    uilamp: Object.freeze({ container: null, draw: 'lamp', size: [20, 20] }),
    uigauge: Object.freeze({ container: null, draw: 'gauge', size: [100, 100] }),
    uiknob: Object.freeze({ container: null, draw: 'knob', size: [60, 60] }),
});

/**
 * KIND = kindOf(TYPE) answers the spec of the constructor TYPE - 'uilabel', 'uipanel', ... -
 * or null when the value is not one of the palette's kinds. A null is drawn as a frame with
 * the type's name; a type that is not a string also answers null.
 */
export function kindOf(type) {
    return typeof type === 'string' && Object.hasOwn(KINDS, type) ? KINDS[type] : null;
}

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
 * 60x60 after the knob doc's examples).
 *
 * Nine more kinds carry size since Task 37, because the drop that places a control starts at
 * the kind's default size. The R2021b doc's stated default Position where the doc names one
 * (checked on the release's own doc pages on 2026-11-28): uibutton 100x22, push and state
 * alike; uilabel 31x22, the label autosizing to its text; uieditfield 100x22, text and numeric
 * alike; uidropdown 100x22; uicheckbox 84x22; uitextarea 150x60; uiaxes 400x300. The builder's
 * choice where the doc names no default: uipanel 320x240 - chosen to fit the 640x480 blank
 * app with room around it; uitabgroup 200x200, after the tab group doc's own example. The
 * three of the owner's amendment (Task 41, 2026-11-29) are the builder's choice too, each
 * after its family sibling: uiradiobutton 84x22, the checkbox sibling's; uibuttongroup
 * 320x240, the panel sibling's; uislider 100x22, the spinner sibling's (a slider's 3 px
 * track height, spec 9.6, would sit under the 10x10 minimum the page enforces on a position
 * edit). uilistbox carries the builder's choice 100x100 since Task 42 (2026-11-29), when the
 * owner approved its class and the kind became placeable: the HTML UI component family's
 * documented default is [100 100 100 100] where the doc names one (image, html), the ListBox
 * page names none reachable to us, and the sibling controls' 100 px width is the family look.
 * The remaining kinds carry no size because a drop never creates them: the uifigure
 * is the root itself, a uitab is placed by its tab group, and a uigridlayout is never a
 * parent.
 *
 * Variants of the ten (R2021b): a uiknob is continuous (default) or discrete, a uigauge
 * circular (default), linear, ninetydegree or semicircular; propertyTable resolves those
 * defaults. What is pinned for the uiswitch is the one variant the module records - the
 * release's default, one table; whether R2021b's uiswitch carries a Style argument at all
 * was not measured (R2021b took the Style argument off the uibutton), so no words of
 * further variants are claimed here.
 *
 * Nothing from the file is evaluated: a type is looked up by name, and the answer is one of
 * this module's own objects.
 */
export const KINDS = Object.freeze({
    uifigure: Object.freeze({ container: 'figure', draw: 'figure' }),
    uipanel: Object.freeze({ container: 'panel', draw: 'panel', size: [320, 240] }),
    // the panel sibling's 320x240, the builder's choice - the R2021b doc names no default
    uibuttongroup: Object.freeze({ container: 'panel', draw: 'buttongroup', size: [320, 240] }),
    uitabgroup: Object.freeze({ container: 'tabgroup', draw: 'tabgroup', size: [200, 200] }),
    uitab: Object.freeze({ container: 'tab', draw: 'tab' }),
    uigridlayout: Object.freeze({ container: 'grid', draw: 'grid' }),
    uilabel: Object.freeze({ container: null, draw: 'label', size: [31, 22] }),
    uieditfield: Object.freeze({ container: null, draw: 'editfield', size: [100, 22] }),
    uidropdown: Object.freeze({ container: null, draw: 'dropdown', size: [100, 22] }),
    uibutton: Object.freeze({ container: null, draw: 'button', size: [100, 22] }),
    uicheckbox: Object.freeze({ container: null, draw: 'checkbox', size: [84, 22] }),
    // the checkbox sibling's 84x22, the builder's choice - the R2021b doc names no default
    uiradiobutton: Object.freeze({ container: null, draw: 'radiobutton', size: [84, 22] }),
    // the spinner sibling's 100x22, the builder's choice: a slider's 3 px track height
    // (spec 9.6) would sit under the 10x10 minimum the page enforces on a position edit
    uislider: Object.freeze({ container: null, draw: 'slider', size: [100, 22] }),
    uitextarea: Object.freeze({ container: null, draw: 'textarea', size: [150, 60] }),
    // the builder's choice 100x100: the HTML UI component family's documented default is
    // [100 100 100 100] where the doc names one (image, html), the ListBox page names none
    // reachable to us, and the sibling controls' 100 px width is the family look
    uilistbox: Object.freeze({ container: null, draw: 'listbox', size: [100, 100] }),
    uiaxes: Object.freeze({ container: null, draw: 'axes', size: [400, 300] }),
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

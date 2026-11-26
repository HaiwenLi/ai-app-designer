/**
 * The kinds of the first slices of the designer (design 9.6), one spec per constructor:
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
 * The 16 kinds are the first slice's: uilabel, uieditfield, uidropdown, uibutton, uicheckbox,
 * uiradiobutton, uibuttongroup, uislider, uitextarea, uilistbox, uiaxes, uipanel, uitabgroup,
 * uitab, uigridlayout and uifigure. The rest of the palette (hyperlink, spinner, switch, date
 * picker, image, table, tree, lamp, gauge, knob) arrives in the last slice; kindOf answers
 * null for them and the canvas draws such a control as a frame that carries its type's name
 * (design 9.6).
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
});

/**
 * KIND = kindOf(TYPE) answers the spec of the constructor TYPE - 'uilabel', 'uipanel', ... -
 * or null when the value is not one of the kinds of the first slices. A null is drawn as a
 * frame with the type's name; a type that is not a string also answers null.
 */
export function kindOf(type) {
    return typeof type === 'string' && Object.hasOwn(KINDS, type) ? KINDS[type] : null;
}

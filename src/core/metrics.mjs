/**
 * The pixel numbers of the design, in one place: every module that measures or draws a control
 * reads them here, so no rule hardcodes a number of its own (the plan's Global Constraints,
 * design 9.4 and 9.7).
 *
 *   controlHeight   22. The height MATLAB gives a control of one row.
 *   minSize          10. The smallest a control may be resized to, each way: v1's rule, not
 *                       MATLAB's.
 *   panelBorder      1. The border of a uipanel or uibuttongroup - and the inset a uitab's
 *                       frame keeps on each side inside its tab group.
 *   panelTitleBand  20. The title band of a titled uipanel, below the panel's top border.
 *   tabStrip        24. The strip of tab titles at the top of a uitabgroup.
 *   tabInset         1. A uitab's frame: 1 px inside the group's left and bottom edges.
 *   gridPadding     10. A uigridlayout's default Padding.
 *   gridSpacing     10. A uigridlayout's default RowSpacing and ColumnSpacing.
 *   defaultRoot     [800, 600]. The app root when the figure has no literal Position.
 *   snapTolerance    4. Edges and centres snap within this distance (design 9.7).
 *   nudge            1. An arrow key moves by this many pixels; Shift multiplies by nudgeFast.
 *   nudgeFast       10.
 *   gridStep        10. The optional grid.
 *
 * The units are file pixels: the canvas is drawn 1:1 at 100 % (design 9.4), and every number
 * the tool shows or writes is in file pixels. The object is frozen, because the page shares it.
 */
export const METRICS = Object.freeze({
    controlHeight: 22,
    minSize: 10,
    panelBorder: 1,
    panelTitleBand: 20,
    tabStrip: 24,
    tabInset: 1,
    gridPadding: 10,
    gridSpacing: 10,
    defaultRoot: Object.freeze([800, 600]),
    snapTolerance: 4,
    nudge: 1,
    nudgeFast: 10,
    gridStep: 10,
});

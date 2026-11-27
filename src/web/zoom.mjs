// The zoom of the canvas (Task 19): the fixed steps the wheel takes and the step a file opens
// at. Pure - no DOM and no session - so the page and the Node tests run the same module.

/**
 * ZOOM_STEPS = the zoom steps of the canvas, smallest to largest, 25 % to 400 % (design 9.4).
 * Frozen: the page and the tests read it, nobody writes it.
 */
export const ZOOM_STEPS = Object.freeze([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4]);

/**
 * STEP = stepFrom(ZOOM, DIRECTION) answers the step above ZOOM in ZOOM_STEPS (DIRECTION 1) or
 * the one below it (DIRECTION -1). At an end of the steps it answers ZOOM itself: the wheel of
 * the page calls setZoom with it and nothing is announced and nothing is redrawn. A ZOOM that
 * is not one of the steps lands on the nearest step in DIRECTION's way.
 */
export function stepFrom(zoom, direction) {
    if (direction >= 0) {
        return ZOOM_STEPS.find((step) => step > zoom) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    }
    return ZOOM_STEPS.findLast((step) => step < zoom) ?? ZOOM_STEPS[0];
}

/**
 * STEP = fittingStep(WIDTH, HEIGHT, VIEWWIDTH, VIEWHEIGHT) answers the step a file opens at:
 * 1 when the app root of WIDTH by HEIGHT fits the canvas at 1; else the largest step under 1
 * that fits; else the smallest step. WIDTH and HEIGHT are the app root's, VIEWWIDTH and
 * VIEWHEIGHT the canvas's client size less the margin the sizer keeps above the app root and to
 * its left - the margin is the stylesheet's, and this module never sees it.
 */
export function fittingStep(width, height, viewWidth, viewHeight) {
    if (width <= viewWidth && height <= viewHeight) return 1;
    let fitting = null;
    for (const step of ZOOM_STEPS) {
        if (step < 1 && width * step <= viewWidth && height * step <= viewHeight) fitting = step;
    }
    return fitting ?? ZOOM_STEPS[0];
}

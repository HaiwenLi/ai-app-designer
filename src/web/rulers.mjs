// The rulers of the canvas (Task 32): the number spans of the two strips, the offsets of the
// tick backgrounds, and the show/hide of strips and corner with the toolbar's 标尺 switch.
// The origin (0, 0) of both rulers is the app root's top-left corner (design 9.4). No node:
// import and no file access - the page loads this module, and the numbers go in as text.
import { marginOf } from './canvas.mjs';

/**
 * VIEW = bindRulers(ROOT, SESSION) keeps the ruler strips ROOT holds current with SESSION's
 * state. ROOT is the .cvwrap that carries .rcorner, .rx, .ry and the scroller #canvas.
 *
 *   - .rx and .ry hold one span per hundred file pixels of the app root's extent - k*100 for
 *     k = 0, 1, 2, ... as far as the extent reaches, the numbers the mock's own script wrote
 *     (mock lines 466-469). The extent comes from state().root, the zoom from state().zoom;
 *   - a number keeps the file position it names: the tick for k*100 sits at the margin plus
 *     k*100*zoom, less the scroller's scroll, so the ticks move with the canvas and scale
 *     with the zoom. The span sits 15 px to the left of / above the tick it names, where the
 *     mock's script sat it (19+k*100 against ticks at 34+k*100, 117+k*100 against 132+k*100);
 *     the stylesheet's own span offsets (top 3 px, left 2 px) stay untouched;
 *   - the tick background maps the same way: its tile stands for 100 file px, so the tile
 *     scales by the zoom and anchors at the edge its ticks hang from - the bottom of .rx,
 *     the right of .ry - and its origin sits on the margin less the scroll, so the tile's
 *     tall tick keeps file 0 on the corner;
 *   - strips and corner show and hide with #swRulers, by the hidden attribute (the mock's
 *     default: on); the redraw runs where the canvas redraws - a change of the file or of
 *     the zoom arrives through SESSION's announce, a change of the scroll through the
 *     scroller's scroll event, the switch through its change event.
 */
export function bindRulers(root, session) {
    const rx = root.querySelector('.rx');
    const ry = root.querySelector('.ry');
    const corner = root.querySelector('.rcorner');
    const canvas = root.querySelector('#canvas');
    const doc = root.ownerDocument ?? document;
    const swRulers = doc.getElementById('swRulers');

    // The mock's numbers sat 15 px to the left of / above the tick they name - it wrote
    // 19+k*100 against ticks at 34+k*100 and 117+k*100 against 132+k*100.
    const NUMBER_OFFSET = 15;
    // A hundred file pixels between two numbers, and between the ticks the tile repeats.
    const HUNDRED = 100;

    // The spans of one strip, the mock's loop: ACROSS fills .rx, whose spans stand at a left;
    // otherwise .ry, whose spans stand at a top.
    function fill(strip, extent, origin, scroll, zoom, across) {
        const spans = [];
        for (let k = 0; k * HUNDRED <= extent; k += 1) {
            const span = doc.createElement('span');
            span.textContent = String(k * HUNDRED);
            const at = origin + k * HUNDRED * zoom - scroll - NUMBER_OFFSET;
            if (across) span.style.left = `${at}px`;
            else span.style.top = `${at}px`;
            spans.push(span);
        }
        strip.replaceChildren(...spans);
    }

    function draw() {
        const on = swRulers === null || swRulers.checked;
        rx.hidden = ry.hidden = corner.hidden = !on;
        if (!on) return;

        const view = session.state();
        // One layout read per tick (ruling C5): the strip boxes and the sizer's margin are
        // all taken here, before any style is written - so the writes that follow force no
        // reflow of their own, and no read sits behind a write of the same tick.
        const margin = marginOf(canvas);
        const stripX = rx.getBoundingClientRect().height;
        const stripY = ry.getBoundingClientRect().width;
        const zoom = view.zoom;
        const across = canvas.scrollLeft;
        const down = canvas.scrollTop;
        // The ticks: the tile stands for 100 file px, so it scales by the zoom and anchors at
        // the edge its ticks hang from, and its origin sits on the margin less the scroll.
        rx.style.backgroundSize = `${HUNDRED * zoom}px ${stripX * zoom}px`;
        rx.style.backgroundPosition = `${margin.left - across}px ${stripX * (1 - zoom)}px`;
        ry.style.backgroundSize = `${stripY * zoom}px ${HUNDRED * zoom}px`;
        ry.style.backgroundPosition = `${stripY * (1 - zoom)}px ${margin.top - down}px`;

        if (view.root.length === 2) {
            fill(rx, view.root[0], margin.left, across, zoom, true);
            fill(ry, view.root[1], margin.top, down, zoom, false);
        } else {
            rx.replaceChildren();
            ry.replaceChildren();
        }
    }

    const unsubscribe = session.subscribe(draw);
    canvas.addEventListener('scroll', draw);
    if (swRulers !== null) swRulers.addEventListener('change', draw);
    draw();

    // The rulers' teardown (ruling C5): every listener the bind registered goes with it, so a
    // destroyed rulers draws nothing more.
    return {
        destroy() {
            unsubscribe();
            canvas.removeEventListener('scroll', draw);
            if (swRulers !== null) swRulers.removeEventListener('change', draw);
        },
    };
}

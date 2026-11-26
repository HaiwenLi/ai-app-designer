// The status bar of the page (Task 12): the file, whether it changed, the selection, X, Y, 宽,
// 高, the zoom and the snap distances, written into the mock's own markup. It only writes text
// and field values; it listens to nothing and decides nothing.

/**
 * BAR = createStatusBar(DOC = document) finds the status bar's elements in DOC and answers BAR:
 *
 *   update(view)  writes VIEW into the bar. Every field is optional:
 *                   name        the file's name, '' when none
 *                   dirty       true shows 已修改, false hides it
 *                   selection   string[] of control names; the field reads 已选：name、name,
 *                               and 已选：— when the array is empty
 *                   x, y, w, h  numbers or null, written into the four fields ('' for null)
 *                   zoom        1 is 100 %; the field shows the nearest whole percent
 *                   status      the text of the status line
 *                   snapText    the snap distance text; the default is 网格 10 px · 吸附 4 px
 *
 * The message's element is the bar's first spacer. Its width is fixed by the bar's layout, not by
 * its text: the spacer keeps a flex basis of 0 and a minimum width of 0, and a message longer than
 * the spacer is cut with an ellipsis. A message therefore never moves the fields after it, and the
 * bar looks the same whether there is one or not (the mock's spacer is empty).
 *
 * It creates nothing and leaves nothing behind: the elements are the page's.
 */
export function createStatusBar(doc = document) {
    const file = doc.getElementById('statusFile');
    const dirty = doc.getElementById('statusDirty');
    const message = doc.getElementById('statusMsg');
    const selection = doc.getElementById('statusSel');
    const x = doc.getElementById('statusX');
    const y = doc.getElementById('statusY');
    const w = doc.getElementById('statusW');
    const h = doc.getElementById('statusH');
    const zoom = doc.getElementById('statusZoom');
    const snap = doc.getElementById('statusSnap');

    // The first spacer holds the message; its width comes from the bar, never from the text.
    if (message !== null) {
        message.style.minWidth = '0';
        message.style.overflow = 'hidden';
        message.style.textOverflow = 'ellipsis';
        message.style.whiteSpace = 'nowrap';
    }

    function field(input, value) {
        input.value = value === null || value === undefined ? '' : String(value);
    }

    function update(view = {}) {
        file.textContent = view.name ?? '';
        dirty.style.display = view.dirty ? 'flex' : 'none';
        const names = Array.isArray(view.selection) ? view.selection : [];
        selection.textContent = `已选：${names.length === 0 ? '—' : names.join('、')}`;
        field(x, view.x);
        field(y, view.y);
        field(w, view.w);
        field(h, view.h);
        zoom.textContent = `${Math.round((view.zoom ?? 1) * 100)} %`;
        message.textContent = view.status ?? '';
        snap.textContent = view.snapText ?? '网格 10 px · 吸附 4 px';
    }

    return { update };
}

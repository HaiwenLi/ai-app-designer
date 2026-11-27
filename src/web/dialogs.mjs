// The page's shared dialogs (Task 15 save, Task 28 reload, Task 29 journal): confirmation layers
// only build DOM and answer a choice; nothing here reads a file or calls a server. Line text uses
// textContent, never HTML. At most one dialog is live at a time; Tab cycles within the open
// dialog.

/**
 * SAVED = await confirmSave(ROOT, PLAN) shows the confirmation of a save and answers whether the
 * owner confirmed it.
 *
 * PLAN is the Plan of Session.planSave: { ok, problems, changes, bytes }. Only the changes are
 * shown; a save reaches this dialog only when there is no problem.
 *
 * The dialog is one element, `#dlgSave`, appended to ROOT: a title, a sentence that counts the
 * changes, and one block per change:
 *
 *   `行 <line>`     the 1-based number of the line in the new file
 *   `.dlg-old`      the line as it is on disk now, prefixed with '-'; hidden for an added line
 *   `.dlg-new`      the line the file would get, prefixed with '+'
 *   `新增`          a badge on a change whose kind is 'added'
 *
 * 确定 is `#dlgSaveOk` and answers true; 取消 is `#dlgSaveCancel` and answers false; Esc is 取消.
 * Every way out removes the element and its listeners, so a later save opens a new one. The dialog
 * covers the window with a backdrop, so a click on the toolbar behind it reaches nothing.
 *
 * Each line's text is the line itself: textContent of `.dlg-old` and `.dlg-new` is exactly `old`
 * and `new`, and the '-' and '+' marks stand in elements of their own.
 *
 * The styles are the page's own and are added once, under the root's document, in `#dlgSaveStyle`.
 */
let liveDialog = null;

/** True while a save, a reload or a journal dialog is on screen (Task 28 guard). */
export function isDialogLive() {
    return liveDialog !== null;
}

/**
 * CHOICE = await confirmReload(ROOT) asks what to do when the file on disk changed while edits are
 * pending. CHOICE is 'reapply', 'discard' or 'cancel'. Esc is 取消. The dialog is `#dlgReload`
 * with 重新应用 `#dlgReloadReapply`, 放弃 `#dlgReloadDiscard`, 取消 `#dlgReloadCancel`.
 */
export function confirmReload(root) {
    const doc = root.ownerDocument ?? document;
    if (liveDialog !== null) return Promise.resolve('cancel');
    installStyles(doc);

    const layer = doc.createElement('div');
    layer.id = 'dlgReload';
    layer.className = 'dlg-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '重新加载文件');

    const box = doc.createElement('div');
    box.className = 'dlg-box dlg-reload-box';

    const head = doc.createElement('div');
    head.className = 'dlg-head';
    const title = doc.createElement('span');
    title.className = 'dlg-title';
    title.textContent = '文件已在磁盘上更改';
    head.append(title);

    const msgBox = doc.createElement('div');
    msgBox.className = 'dlg-reload-msg';
    msgBox.textContent = '磁盘上的文件已更新。重新应用会保留仍能匹配的未保存修改；放弃会丢弃未保存的修改并从磁盘重新加载。';

    const actions = doc.createElement('div');
    actions.className = 'dlg-actions';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.id = 'dlgReloadCancel';
    cancel.className = 'dlg-btn';
    cancel.textContent = '取消';
    const discard = doc.createElement('button');
    discard.type = 'button';
    discard.id = 'dlgReloadDiscard';
    discard.className = 'dlg-btn';
    discard.textContent = '放弃';
    const reapply = doc.createElement('button');
    reapply.type = 'button';
    reapply.id = 'dlgReloadReapply';
    reapply.className = 'dlg-btn dlg-primary';
    reapply.textContent = '重新应用';
    actions.append(reapply, discard, cancel);

    box.append(head, msgBox, actions);
    layer.append(box);
    root.append(layer);
    liveDialog = layer;

    const focusable = [reapply, discard, cancel];

    return new Promise((resolve) => {
        let done = false;

        function finish(answer) {
            if (done) return;
            done = true;
            doc.removeEventListener('keydown', onKeyDown, true);
            cancel.removeEventListener('click', onCancel);
            discard.removeEventListener('click', onDiscard);
            reapply.removeEventListener('click', onReapply);
            liveDialog = null;
            layer.remove();
            resolve(answer);
        }

        function onCancel() {
            finish('cancel');
        }

        function onDiscard() {
            finish('discard');
        }

        function onReapply() {
            finish('reapply');
        }

        function onKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                finish('cancel');
                return;
            }
            if (event.key !== 'Tab') return;
            const index = focusable.indexOf(doc.activeElement);
            if (index < 0) return;
            event.preventDefault();
            const next = event.shiftKey
                ? focusable[(index + focusable.length - 1) % focusable.length]
                : focusable[(index + 1) % focusable.length];
            next.focus();
        }

        cancel.addEventListener('click', onCancel);
        discard.addEventListener('click', onDiscard);
        reapply.addEventListener('click', onReapply);
        doc.addEventListener('keydown', onKeyDown, true);
        reapply.focus();
    });
}

/**
 * CHOICE = await confirmJournal(ROOT) offers the journal of a file that was just opened (Task 29,
 * design 9.10): the page found pending records of these exact bytes in the local storage, and the
 * owner says whether to replay them or to throw them away.
 *
 * CHOICE is 'replay', 'discard' or 'keep'. 恢复未保存的修改 is `#dlgJournalReplay` and answers
 * 'replay'; 丢弃 is `#dlgJournalDiscard` and answers 'discard' - the journal goes with the
 * records. Esc answers 'keep': the journal stays as it stands, nothing is applied, and the next
 * open of the same bytes offers it again. The dialog is `#dlgJournal`, in the shape of
 * confirmReload's, and covers the window with a backdrop.
 */
export function confirmJournal(root) {
    const doc = root.ownerDocument ?? document;
    if (liveDialog !== null) return Promise.resolve('keep');
    installStyles(doc);

    const layer = doc.createElement('div');
    layer.id = 'dlgJournal';
    layer.className = 'dlg-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '未保存的修改');

    const box = doc.createElement('div');
    box.className = 'dlg-box dlg-reload-box';

    const head = doc.createElement('div');
    head.className = 'dlg-head';
    const title = doc.createElement('span');
    title.className = 'dlg-title';
    title.textContent = '发现未保存的修改';
    head.append(title);

    const msgBox = doc.createElement('div');
    msgBox.className = 'dlg-reload-msg';
    msgBox.textContent = '这个文件在上一次打开时有未保存的修改。恢复未保存的修改会把它们重新应用到画布上；丢弃会把它们永远丢弃。';

    const actions = doc.createElement('div');
    actions.className = 'dlg-actions';
    const discard = doc.createElement('button');
    discard.type = 'button';
    discard.id = 'dlgJournalDiscard';
    discard.className = 'dlg-btn';
    discard.textContent = '丢弃';
    const replay = doc.createElement('button');
    replay.type = 'button';
    replay.id = 'dlgJournalReplay';
    replay.className = 'dlg-btn dlg-primary';
    replay.textContent = '恢复未保存的修改';
    actions.append(replay, discard);

    box.append(head, msgBox, actions);
    layer.append(box);
    root.append(layer);
    liveDialog = layer;

    const focusable = [replay, discard];

    return new Promise((resolve) => {
        let done = false;

        function finish(answer) {
            if (done) return;
            done = true;
            doc.removeEventListener('keydown', onKeyDown, true);
            discard.removeEventListener('click', onDiscard);
            replay.removeEventListener('click', onReplay);
            liveDialog = null;
            layer.remove();
            resolve(answer);
        }

        function onDiscard() {
            finish('discard');
        }

        function onReplay() {
            finish('replay');
        }

        function onKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                finish('keep');
                return;
            }
            if (event.key !== 'Tab') return;
            const index = focusable.indexOf(doc.activeElement);
            if (index < 0) return;
            event.preventDefault();
            const next = event.shiftKey
                ? focusable[(index + focusable.length - 1) % focusable.length]
                : focusable[(index + 1) % focusable.length];
            next.focus();
        }

        discard.addEventListener('click', onDiscard);
        replay.addEventListener('click', onReplay);
        doc.addEventListener('keydown', onKeyDown, true);
        replay.focus();
    });
}

export function confirmSave(root, plan) {
    const doc = root.ownerDocument ?? document;
    if (liveDialog !== null) return Promise.resolve(false);
    installStyles(doc);

    const changes = Array.isArray(plan.changes) ? plan.changes : [];

    const layer = doc.createElement('div');
    layer.id = 'dlgSave';
    layer.className = 'dlg-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '保存更改');

    const box = doc.createElement('div');
    box.className = 'dlg-box';

    const head = doc.createElement('div');
    head.className = 'dlg-head';
    const title = doc.createElement('span');
    title.className = 'dlg-title';
    title.textContent = '保存更改';
    const count = doc.createElement('span');
    count.className = 'dlg-count';
    count.textContent = `${changes.length} 行将写入文件`;
    head.append(title, count);

    const list = doc.createElement('div');
    list.className = 'dlg-list';
    for (const change of changes) {
        list.append(changeBlock(doc, change));
    }

    const actions = doc.createElement('div');
    actions.className = 'dlg-actions';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.id = 'dlgSaveCancel';
    cancel.className = 'dlg-btn';
    cancel.textContent = '取消';
    const ok = doc.createElement('button');
    ok.type = 'button';
    ok.id = 'dlgSaveOk';
    ok.className = 'dlg-btn dlg-primary';
    ok.textContent = '确定';
    actions.append(cancel, ok);

    box.append(head, list, actions);
    layer.append(box);
    root.append(layer);
    liveDialog = layer;

    const focusables = [ok, cancel];

    return new Promise((resolve) => {
        let done = false;

        function finish(answer) {
            if (done) return;
            done = true;
            doc.removeEventListener('keydown', onKeyDown, true);
            cancel.removeEventListener('click', onCancel);
            ok.removeEventListener('click', onOk);
            liveDialog = null;
            layer.remove();
            resolve(answer);
        }

        function onCancel() {
            finish(false);
        }

        function onOk() {
            finish(true);
        }

        function onKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                finish(false);
                return;
            }
            if (event.key !== 'Tab') return;
            const index = focusables.indexOf(doc.activeElement);
            if (index < 0) return;
            event.preventDefault();
            const next = event.shiftKey
                ? focusables[(index + focusables.length - 1) % focusables.length]
                : focusables[(index + 1) % focusables.length];
            next.focus();
        }

        cancel.addEventListener('click', onCancel);
        ok.addEventListener('click', onOk);
        doc.addEventListener('keydown', onKeyDown, true);
        cancel.focus();
    });
}

// ===========================================================================
// One change of the dialog: its line number, the old line and the new line.
function changeBlock(doc, change) {
    const row = doc.createElement('div');
    row.className = 'dlg-change';
    row.dataset.line = String(change.line);
    row.dataset.kind = String(change.kind);

    const label = doc.createElement('div');
    label.className = 'dlg-line';
    label.textContent = `行 ${change.line}`;
    if (change.kind === 'added') {
        const badge = doc.createElement('span');
        badge.className = 'dlg-badge';
        badge.textContent = '新增';
        label.append(badge);
    }
    row.append(label);

    const old = doc.createElement('div');
    old.className = 'dlg-row dlg-minus';
    const oldMark = doc.createElement('span');
    oldMark.className = 'dlg-mark';
    oldMark.textContent = '-';
    const oldText = doc.createElement('code');
    oldText.className = 'dlg-old';
    oldText.textContent = change.old;
    old.append(oldMark, oldText);
    if (change.kind === 'added') old.hidden = true;      // an added line has no old text
    row.append(old);

    const now = doc.createElement('div');
    now.className = 'dlg-row dlg-plus';
    const newMark = doc.createElement('span');
    newMark.className = 'dlg-mark';
    newMark.textContent = '+';
    const newText = doc.createElement('code');
    newText.className = 'dlg-new';
    newText.textContent = change.new;
    now.append(newMark, newText);
    row.append(now);

    return row;
}

// ===========================================================================
// The dialog's styles, added to the page once: the mock's ink, lines and button look, a box in
// the middle of the window and a backdrop over the rest of it.
function installStyles(doc) {
    if (doc.getElementById('dlgSaveStyle') !== null) return;
    const style = doc.createElement('style');
    style.id = 'dlgSaveStyle';
    style.textContent = `
.dlg-layer{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.28)}
.dlg-box{width:640px;max-width:calc(100vw - 80px);max-height:calc(100vh - 120px);display:flex;flex-direction:column;
  background:#fff;border:1px solid #999;color:#262626;font-family:"Segoe UI","Microsoft YaHei",sans-serif;font-size:13.333px}
.dlg-head{height:32px;flex:none;display:flex;align-items:center;gap:10px;padding:0 12px;background:#f0f0f0;border-bottom:1px solid #d9d9d9}
.dlg-title{font-weight:700}
.dlg-count{margin-left:auto;color:#666}
.dlg-list{flex:1;min-height:0;overflow:auto;padding:8px 12px}
.dlg-change{padding:6px 0;border-bottom:1px solid #e5e5e5}
.dlg-change:last-child{border-bottom:none}
.dlg-line{color:#595959;font-size:12px;margin-bottom:3px}
.dlg-badge{display:inline-block;margin-left:6px;padding:0 5px;border:1px solid #c77c02;color:#c77c02;font-size:11px}
.dlg-row{display:flex;gap:8px;align-items:baseline;white-space:pre;font-family:Consolas,"Courier New",monospace;font-size:12.5px;line-height:18px}
.dlg-mark{flex:none;width:10px;text-align:right;color:#999}
.dlg-row[hidden]{display:none}
.dlg-old{color:#8a1f11;background:#fbe9e7}
.dlg-new{color:#0b6b2f;background:#e8f5e9}
.dlg-minus .dlg-mark{color:#8a1f11}
.dlg-plus .dlg-mark{color:#0b6b2f}
.dlg-actions{flex:none;display:flex;justify-content:flex-end;gap:8px;padding:8px 12px;border-top:1px solid #d9d9d9;background:#f0f0f0}
.dlg-btn{height:22px;min-width:64px;padding:0 12px;border:1px solid #999;border-radius:3px;background:#f5f5f5;color:#262626;
  font:inherit;cursor:default}
.dlg-btn:hover{background:#e6e6e6}
.dlg-primary{border-color:#0072bd;background:#0072bd;color:#fff}
.dlg-primary:hover{background:#0063a4}
.dlg-reload-box{height:auto;max-height:calc(100vh - 120px)}
.dlg-reload-msg{padding:12px 16px;line-height:20px;color:#444}
`;
    doc.head.append(style);
}

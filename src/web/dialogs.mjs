// The page's shared dialogs (Task 15 save, Task 28 reload, Task 29 journal) and the page's
// empty state (Task 30): confirmation layers only build DOM and answer a choice; nothing here
// reads a file or calls a server. Line text uses textContent, never HTML. At most one dialog is
// live at a time; Tab cycles within the open dialog.

/**
 * SAVED = await confirmSave(ROOT, PLAN) shows the confirmation of a save and answers whether the
 * owner confirmed it.
 *
 * PLAN is the Plan of Session.planSave: { ok, problems, changes, bytes, notes }. The changes are
 * shown, one block each, and NOTES - the clauses the save report carries, such as the rename's
 * sentence of design 7.3 (the callback methods' names kept theirs) - stand between the head and
 * the list, one line each. A save reaches this dialog only when there is no problem.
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

/**
 * LAYER = dialogLive(doc) answers the page's one live dialog layer in DOC, or null when none
 * is: the save, the reload, the journal and the import report dialogs, and the empty state.
 * It is the page's one definition of "a dialog has the keys": the keyboard handlers of
 * app.mjs, gestures.mjs and palette.mjs read it, so no shortcut of theirs runs behind an
 * open dialog.
 */
export function dialogLive(doc) {
    return liveDialog !== null && liveDialog.ownerDocument === doc ? liveDialog : null;
}

/**
 * RELEASE = claimDialog(LAYER) marks LAYER the page's one live dialog and answers the call
 * that frees the guard again. A dialog this module does not build - the import report of
 * app.mjs - claims its layer here, so it takes part in the one-dialog rule and answers
 * dialogLive with the rest of the page's dialogs.
 */
export function claimDialog(layer) {
    liveDialog = layer;
    return () => {
        if (liveDialog === layer) liveDialog = null;
    };
}

/** True while a dialog of the page is on screen - a confirm dialog, the import report or
 * the empty state (Task 28 guard). */
export function isDialogLive() {
    return dialogLive(document) !== null;
}

/**
 * NEXT = focusTrapTarget(FOCUSABLE, ACTIVE, SHIFT) answers the button the Tab (or Shift+Tab)
 * goes to, out of the dialog's FOCUSABLE list. The wrap is the rule: from the last a Tab
 * returns to the first, from the first a Shift+Tab takes the last; and an ACTIVE element that
 * is not one of the list at all - a heading, the box, the body - is taken to the first (or the
 * last, for Shift+Tab), never let out to the page behind the dialog.
 */
export function focusTrapTarget(focusable, activeElement, shiftKey) {
    const count = focusable.length;
    if (count === 0) return null;
    const index = focusable.indexOf(activeElement);
    if (index < 0) return shiftKey ? focusable[count - 1] : focusable[0];
    return focusable[shiftKey ? (index + count - 1) % count : (index + 1) % count];
}

/**
 * A keydown handler's Tab branch, shared by every dialog site: the key never leaves the
 * dialog. Answers false when the key is not a Tab (or the dialog has no focusable), so the
 * caller can go on to its own keys; answers true - with the default prevented and the focus
 * moved - when the trap took the key.
 */
export function trapTab(event, doc, focusable) {
    if (event.key !== 'Tab') return false;
    const next = focusTrapTarget(focusable, doc.activeElement, event.shiftKey);
    if (next === null) return false;
    event.preventDefault();
    next.focus();
    return true;
}

/**
 * CHOICE = await confirmReload(ROOT) asks what to do when the file on disk changed while edits are
 * pending. CHOICE is 'reapply', 'discard' or 'cancel'. Esc is 取消. The dialog is `#dlgReload`
 * with 重新应用 `#dlgReloadReapply`, 放弃 `#dlgReloadDiscard`, 取消 `#dlgReloadCancel`.
 */
export function confirmReload(root) {
    return askThreeWay(root, {
        aria: '重新加载文件',
        title: '文件已在磁盘上更改',
        message: '磁盘上的文件已更新。重新应用会保留仍能匹配的未保存修改；放弃会丢弃未保存的修改并从磁盘重新加载。',
    });
}

/**
 * CHOICE = await confirmNew(ROOT) is the New flow's own ask (the G2C2 slice, ruling C2): the
 * file has edits pending and 新建 was pressed. The reload wording names the wrong cause, so
 * the guard wears its own copy - the title and the message name 新建 and the unsaved edits.
 * The three-way shape and the element ids are confirmReload's (the same buttons the page's
 * tests click): CHOICE is 'reapply' (keeps the records and cancels the flow), 'discard'
 * (the flow runs on) or 'cancel'. Esc is 取消. 放弃 here does not throw the records away:
 * the new file's open replaces the session, and a refusal from the save dialog later leaves
 * every pending edit intact.
 */
export function confirmNew(root) {
    return askThreeWay(root, {
        aria: '新建文件',
        title: '新建：当前文件有未保存的修改',
        message: '新建会打开一个新文件。重新应用会保留未保存的修改并留在当前文件；放弃会继续新建，未保存的修改不会写入文件；取消会留在当前文件。',
    });
}

// The three-way ask the reload guard and the New guard share: the same layer, the same
// buttons and the same answers, with the copy the caller names.
function askThreeWay(root, copy) {
    const doc = root.ownerDocument ?? document;
    if (liveDialog !== null) return Promise.resolve('cancel');
    installStyles(doc);

    const layer = doc.createElement('div');
    layer.id = 'dlgReload';
    layer.className = 'dlg-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', copy.aria);

    const box = doc.createElement('div');
    box.className = 'dlg-box dlg-reload-box';

    const head = doc.createElement('div');
    head.className = 'dlg-head';
    const title = doc.createElement('span');
    title.className = 'dlg-title';
    title.textContent = copy.title;
    head.append(title);

    const msgBox = doc.createElement('div');
    msgBox.className = 'dlg-reload-msg';
    msgBox.textContent = copy.message;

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
            trapTab(event, doc, focusable);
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
            trapTab(event, doc, focusable);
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

    // The save report's clauses (design 7.3): the rename's sentence stands beside the
    // changes, so the owner reads what kept its name before confirming.
    const notes = Array.isArray(plan.notes) ? plan.notes : [];
    let noteBox = null;
    if (notes.length > 0) {
        noteBox = doc.createElement('div');
        noteBox.className = 'dlg-notes';
        for (const note of notes) {
            const line = doc.createElement('div');
            line.className = 'dlg-note';
            line.textContent = String(note);
            noteBox.append(line);
        }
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

    if (noteBox !== null) box.append(head, noteBox, list, actions);
    else box.append(head, list, actions);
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
            trapTab(event, doc, focusables);
        }

        cancel.addEventListener('click', onCancel);
        ok.addEventListener('click', onOk);
        doc.addEventListener('keydown', onKeyDown, true);
        cancel.focus();
    });
}

/**
 * HANDLE = showEmptyState(ROOT, { onOpen, onRecent, recents = [] }) shows the page's empty state
 * (Task 30, design 9.1): the page opened with no file in the URL, and the layer stands until a
 * file opens. It is `#emptyState`, in the shape of the confirm dialogs - a box centred over a
 * backdrop that covers the window - with the title 没有打开的文件, one sentence, the 打开 button
 * `#emptyOpen`, and, when RECENTS carries entries, one button per entry under `#emptyRecents`:
 * the entry's name as its text and the entry's id in dataset.id, as the page's session storage
 * holds them. A click on 打开 calls ONOPEN; a click on a recent calls ONRECENT with the entry's
 * id. The empty state takes part in the one-dialog guard: while it is live no confirm dialog
 * opens beside it, and a second showEmptyState answers null. Tab cycles among the 打开 button
 * and the recents, and the 打开 button starts with the focus; Esc is not bound - there is no
 * answer to give while no file is open. HANDLE is `{ close() }`: it takes the listeners and the
 * layer away and frees the guard; app.mjs closes it when a file has opened.
 */
export function showEmptyState(root, { onOpen, onNew, onRecent, recents = [] } = {}) {
    const doc = root.ownerDocument ?? document;
    if (liveDialog !== null) return null;
    installStyles(doc);

    const entries = Array.isArray(recents)
        ? recents.filter((entry) => entry !== null && typeof entry === 'object'
            && typeof entry.id === 'string' && typeof entry.name === 'string')
        : [];

    const layer = doc.createElement('div');
    layer.id = 'emptyState';
    layer.className = 'dlg-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '没有打开的文件');

    const box = doc.createElement('div');
    box.className = 'dlg-box dlg-empty-box';

    const head = doc.createElement('div');
    head.className = 'dlg-head';
    const title = doc.createElement('span');
    title.className = 'dlg-title';
    title.textContent = '没有打开的文件';
    head.append(title);

    const msgBox = doc.createElement('div');
    msgBox.className = 'dlg-empty-msg';
    msgBox.textContent = '打开一个 app 的 .m 文件，或选择这个会话里打开过的文件。';

    const list = doc.createElement('div');
    list.id = 'emptyRecents';
    const recentButtons = [];
    for (const entry of entries) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'dlg-btn dlg-empty-recent';
        button.textContent = entry.name;
        button.dataset.id = entry.id;
        list.append(button);
        recentButtons.push(button);
    }

    const actions = doc.createElement('div');
    actions.className = 'dlg-actions';
    // 新建空白应用 stands at the left of 打开 (Task 38): a New file starts from the skeleton
    // template through the server's dialog save mode and POST /api/new.
    const fresh = doc.createElement('button');
    fresh.type = 'button';
    fresh.id = 'emptyNew';
    fresh.className = 'dlg-btn';
    fresh.textContent = '新建空白应用';
    actions.append(fresh);
    const open = doc.createElement('button');
    open.type = 'button';
    open.id = 'emptyOpen';
    open.className = 'dlg-btn dlg-primary';
    open.textContent = '打开';
    actions.append(open);

    box.append(head, msgBox);
    if (recentButtons.length > 0) box.append(list);
    box.append(actions);
    layer.append(box);
    root.append(layer);
    liveDialog = layer;

    const focusable = [fresh, open, ...recentButtons];

    function onKeyDown(event) {
        trapTab(event, doc, focusable);
    }

    const recentClicks = recentButtons.map((button) => () => {
        if (typeof onRecent === 'function') onRecent(button.dataset.id);
    });
    recentButtons.forEach((button, index) => button.addEventListener('click', recentClicks[index]));
    const onOpenClick = () => {
        if (typeof onOpen === 'function') onOpen();
    };
    open.addEventListener('click', onOpenClick);
    const onNewClick = () => {
        if (typeof onNew === 'function') onNew();
    };
    fresh.addEventListener('click', onNewClick);
    doc.addEventListener('keydown', onKeyDown, true);
    open.focus();

    return {
        close() {
            if (liveDialog === layer) liveDialog = null;
            doc.removeEventListener('keydown', onKeyDown, true);
            open.removeEventListener('click', onOpenClick);
            fresh.removeEventListener('click', onNewClick);
            recentButtons.forEach((button, index) => {
                button.removeEventListener('click', recentClicks[index]);
            });
            layer.remove();
        },
    };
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
.dlg-notes{flex:none;padding:8px 12px 0;border-bottom:1px solid #d9d9d9}
.dlg-note{padding:0 0 8px;color:#8a5a00;font-size:12px;line-height:18px}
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
.dlg-empty-box{width:420px;height:auto}
.dlg-empty-msg{padding:14px 16px;line-height:20px;color:#444;text-align:center}
#emptyRecents{display:flex;flex-direction:column;gap:6px;padding:2px 16px 10px;max-height:240px;overflow:auto}
.dlg-empty-recent{display:block;width:100%;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;
    doc.head.append(style);
}

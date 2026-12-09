// Polls the open file's hash and reloads when the disk changes (Task 28). Client poll every
// STAT_POLL_MS; the server does not push. One reload dialog at a time; 取消 remembers the disk
// hash so the same hash does not ask again until it changes once more.

import { STAT_POLL_MS } from './client.mjs';
import { isDialogLive } from './dialogs.mjs';

/**
 * RELOAD = bindReload({ root, client, session, viewOf, confirmReload, setReloadDiagnostics,
 *   setStatus, render, describe, openFile, pollMs = STAT_POLL_MS }) starts a poll while a file
 *   is open.
 *
 *   askReload()   the owner's F5 path: with pending edits, the same 重新应用 / 放弃 / 取消 dialog;
 *                 with nothing pending, reads the file again and shows the disk bytes.
 *   openFile()    the open every reload performs - session.open with the page's view by default.
 *                 A page hook wraps it (Task 29's journal holds its sync across the open, then
 *                 re-arms a keep of the same bytes and applies the missed mirror rule).
 *
 * Hash unchanged: nothing. Hash changed, no pending: session.open with the new bytes (selection
 * cleared). Hash changed, pending: dialog; 放弃 is revert then open; 重新应用 is reapplyReload;
 * 取消 leaves pending and remembers the disk hash.
 */
export function bindReload({
    root,
    client,
    session,
    viewOf,
    confirmReload,
    setReloadDiagnostics,
    setStatus,
    render,
    describe,
    openFile = (file) => session.open(file, viewOf()),
    pollMs = STAT_POLL_MS,
} = {}) {
    let dismissedHash = null;
    let timer = null;
    let busy = false;

    async function readOpenFile() {
        const opened = session.opened;
        if (opened === null) return null;
        return client.file(opened.id);
    }

    async function loadFromDisk(file, { clearDismissed = true } = {}) {
        if (clearDismissed) dismissedHash = null;
        openFile(file);
        setReloadDiagnostics([]);
        render();
    }

    async function finishChoice(choice, file) {
        const view = viewOf();
        if (choice === 'cancel') {
            dismissedHash = typeof file.sha256 === 'string' ? file.sha256 : dismissedHash;
            setStatus('已取消重新加载');
            render();
            return;
        }
        dismissedHash = null;
        if (choice === 'discard') {
            session.revert();
            // C3: the discard reloads through the page's openFile hook - the same path
            // loadFromDisk takes - so the page-level open side effects fire.
            await loadFromDisk(file);
            setStatus('已重新加载');
            render();
            return;
        }
        const { skipped } = session.reapplyReload(file, view);
        setReloadDiagnostics(skipped);
        const kept = session.pending.size;
        setStatus(`已重新加载并重新应用：保留 ${kept} 项，跳过 ${skipped.length} 项`);
        render();
    }

    function stillSameOpen(openedId, openedSha) {
        return session.opened !== null
            && session.opened.id === openedId
            && session.opened.sha256 === openedSha;
    }

    async function askPending(file, openedId, openedSha) {
        const choice = await confirmReload(root);
        if (!stillSameOpen(openedId, openedSha)) return;
        await finishChoice(choice, file);
    }

    async function onHashChanged(stat) {
        if (busy || isDialogLive() || session.opened === null) return;
        if (stat.sha256 === session.opened.sha256) return;
        if (dismissedHash === stat.sha256) return;

        const openedId = session.opened.id;
        const openedSha = session.opened.sha256;
        busy = true;
        try {
            const file = await readOpenFile();
            if (file === null || !stillSameOpen(openedId, openedSha)) return;
            if (session.pending.size === 0) {
                await loadFromDisk(file);
                return;
            }
            await askPending(file, openedId, openedSha);
        } catch (err) {
            // R13: the old file's failure must not sit over a newly opened file either -
            // the stale guard covers the late rejection as well as the late success.
            if (!stillSameOpen(openedId, openedSha)) return;
            setReloadDiagnostics([describe(err)]);
            setStatus(describe(err));
            render();
        } finally {
            busy = false;
        }
    }

    let statInFlight = false;

    async function pollOnce() {
        if (busy || statInFlight || isDialogLive() || session.opened === null
                || (typeof document !== 'undefined' && document.hidden)) {
            return;
        }
        const openedId = session.opened.id;
        const openedSha = session.opened.sha256;
        statInFlight = true;
        try {
            const stat = await client.stat(openedId);
            if (!stillSameOpen(openedId, openedSha)) return;
            await onHashChanged(stat);
        } catch (err) {
            // R13: a stat thrown for the old file's id says nothing about the file open now.
            if (!stillSameOpen(openedId, openedSha)) return;
            setReloadDiagnostics([describe(err)]);
            setStatus(describe(err));
            render();
        } finally {
            statInFlight = false;
        }
    }

    async function askReload() {
        if (busy || isDialogLive() || session.opened === null) return;
        const openedId = session.opened.id;
        const openedSha = session.opened.sha256;
        busy = true;
        try {
            const file = await readOpenFile();
            if (file === null || !stillSameOpen(openedId, openedSha)) return;
            if (session.pending.size === 0) {
                await loadFromDisk(file);
                setStatus('已重新加载');
                render();
                return;
            }
            await askPending(file, openedId, openedSha);
        } catch (err) {
            // R13: the stale guard covers the late failure of the old file's read too.
            if (!stillSameOpen(openedId, openedSha)) return;
            setReloadDiagnostics([describe(err)]);
            setStatus(describe(err));
            render();
        } finally {
            busy = false;
        }
    }

    function start() {
        stop();
        timer = setInterval(() => {
            void pollOnce();
        }, pollMs);
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', onVisible);
        }
    }

    function stop() {
        if (timer !== null) {
            clearInterval(timer);
            timer = null;
        }
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisible);
        }
    }

    function onVisible() {
        if (!document.hidden) void pollOnce();
    }

    start();
    return { askReload, stop, pollOnce };
}
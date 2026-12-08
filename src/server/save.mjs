// The safe save: the only code of the tool that writes a file. It takes the bytes the caller built
// with sourceBytes - the byte-order mark belongs to those bytes, so v1's writeTextFile is not
// ported - and follows v1's five steps. Nothing from the file is evaluated.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fingerprint } from '../core/fingerprint.mjs';

/**
 * RESULT = saveAppFile(SRC, NEWBYTES, OPTIONS) saves the new bytes over the opened file,
 * atomically, with a backup. SRC is `{ path, bytes }`: the absolute path as readAppSource was
 * given it, and the bytes the file held when it was opened. NEWBYTES is the exact bytes that must
 * be in the file afterwards; they are written as given, so the byte-order mark and every line's
 * terminator are the caller's, built by sourceBytes. The bytes in SRC are never changed.
 *
 * RESULT is a plain object with OK (boolean), CODE ('' on success), MESSAGE ('' on success), STEP
 * ('' on success), BACKUPPATH ('' when no backup is named: none was made, or the one made was
 * removed after a failed replace or after the re-read before the rename refused) and SHA256 (the
 * lowercase hex fingerprint of NEWBYTES on success, '' otherwise). A refusal is OK false with CODE:
 *
 *   FileChanged   one of the three checks of step 1 refused: the file on disk cannot be read or is
 *                 empty, its bytes are no longer SRC.BYTES, or it is not UTF-8 that decodes and
 *                 encodes back.
 *   SaveFailed    a step failed; STEP names it: 'writeTemp', 'readBack', 'backup' or 'replace'.
 *
 * The steps, in order, and every one of them leaves the original untouched when it fails:
 *
 *   1. The file is RE-READ from disk and refused unless its bytes are still identical to
 *      SRC.BYTES, the bytes the tool opened. Between Validate and Save the agent may have edited
 *      the file; saving then would make the backup capture content the new bytes do not replace,
 *      and the replace would silently destroy the agent's edit. The bytes must also be UTF-8 that
 *      round-trips, the rule readAppSource uses: a struct built by hand can carry bytes that match
 *      the disk and still are not text this tool could have read.
 *   2. NEWBYTES are written to a temporary file IN THE SAME FOLDER as the original - a move across
 *      folders can fail on a different volume or a locked folder, and then the original would
 *      already be gone.
 *   3. The temporary file is read back and its bytes compared with NEWBYTES.
 *   4. The original is copied to <name>.<yyyymmdd-HHMMSS>.ai-app-designer.bak in the same folder,
 *      next to the file, where the owner looks for it - <name> is the file's name without its
 *      extension, as v1's fileparts base. A name that is already taken gets -2, -3, ... before the
 *      suffix, so two saves inside one second do not destroy the first backup.
 *   5. The temporary file is moved over the original. The original is never deleted first:
 *      delete-then-move can lose the original, and an overwrite puts only a complete, verified file
 *      in its place. fs.rename replaces a file that exists. Immediately before the move the
 *      destination is read once more; if it no longer holds the opened bytes, the backup made in
 *      step 4 is removed and the save is refused as in step 1.
 *
 * The temporary file is removed on every way out of this function, including errors and refusals.
 * After a successful move it no longer exists, and the cleanup is a no-op. When the rename fails
 * the backup is removed too, because the original is still there and the folder must end as it
 * began; the result says STEP 'replace' and BACKUPPATH is '' then. BACKUPPATH names a backup only
 * when the backup exists, which is when its removal itself failed; the message names it too. A
 * removal that fails is named in MESSAGE, never hidden.
 *
 * Measured on v1's install (R2021b, Windows, 2026-11-24): a read-only attribute does NOT protect a
 * file from movefile 'f', and a replace FAILS while another handle holds the target open, even a
 * plain read-only one. The replace step is therefore guarded by its status and not by attributes.
 * The JS test holds the target open from Windows PowerShell for the same measured reason.
 *
 * OPTIONS:
 *   now()   a function answering the Date the backup's stamp is made from; the default is the
 *           clock. A test fixes it so a backup name is predictable. (v1 called datestr(now).)
 *   io      the file system as `{ readFile, writeFile, copyFile, rename, unlink }`, each a
 *           Promise; the default is node:fs/promises. A test makes one step fail with it. (v1
 *           called fopen, fwrite, copyfile, movefile and delete directly.)
 *
 * Deviations from v1 (uid.saveAppFile):
 *   - it takes bytes, not text: v1's uid.writeTextFile is not ported, because sourceBytes already
 *     built the exact bytes, byte-order mark included. Nothing here encodes text.
 *   - the backup's suffix is the spec's .ai-app-designer.bak, not .uidesigner.bak.
 *   - the stamp comes from OPTIONS.now(), so a test can name the backup; v1 read the clock.
 *   - after a failed replace the backup is removed as well, and the folder ends as it began; v1
 *     kept the backup and said so in its message.
 *   - the result carries CODE, STEP and SHA256 beside v1's OK, MESSAGE and BACKUPPATH.
 *   - the file system comes through OPTIONS.io, and the temporary file's name from randomBytes,
 *     instead of the file system being called directly and tempname making the name.
 *   - a struct became a plain object; the fingerprint is asynchronous here (Task 2), so the
 *     function is asynchronous too.
 *
 * Errors:
 *   SaveFailed   SRC is not `{ path, bytes }` or NEWBYTES is not a Uint8Array - a caller's error,
 *                thrown as v1 threw uid:SaveFailed for a text argument of the wrong class. Every
 *                refusal of the file itself is a result, never a throw.
 *
 * See also sourceBytes, fingerprint, validateSave.
 */
export async function saveAppFile(src, newBytes, options = {}) {
    const now = typeof options.now === 'function' ? options.now : () => new Date();
    const io = options.io ?? fs;

    const result = { ok: false, code: '', message: '', step: '', backupPath: '', sha256: '' };

    if (src === null || typeof src !== 'object' || typeof src.path !== 'string' || !isBytes(src.bytes)) {
        throw Object.assign(
            new Error('The source must carry path and bytes, the fields readAppSource names.'),
            { code: 'SaveFailed' });
    }
    if (!isBytes(newBytes)) {
        throw Object.assign(
            new Error(`The new bytes must be a Uint8Array, they are ${newBytes === null ? 'null' : typeof newBytes}.`),
            { code: 'SaveFailed' });
    }

    // --- 1: the file on disk must still be the file that was opened -------------
    const disk = await readBytes(io, src.path);
    if (disk === null || disk.length === 0) {
        result.code = 'FileChanged';
        result.message = `the file "${src.path}" on disk cannot be read or is empty, so nothing was written; reload it first`;
        return result;
    }
    if (!sameBytes(disk, src.bytes)) {
        result.code = 'FileChanged';
        result.message = 'the file changed on disk since it was opened, so nothing was written; reload it first';
        return result;
    }
    if (!utf8RoundTrips(disk)) {
        result.code = 'FileChanged';
        result.message = 'the file on disk is not valid UTF-8, so nothing was written; it was never opened by this tool';
        return result;
    }

    // --- 2: the new bytes go to a temporary file in the same folder ------------
    const folder = path.dirname(src.path);
    const name = path.basename(src.path);
    const base = name.slice(0, name.length - path.extname(name).length);
    const tempPath = path.join(folder,
        `.${base}.${crypto.randomBytes(8).toString('hex')}.ai-app-designer.tmp`);

    try {
        try {
            await io.writeFile(tempPath, newBytes);
        } catch (err) {
            return failed(result, 'writeTemp',
                `the new bytes could not be written to the temporary file "${tempPath}": `
                + `${messageOf(err)}; nothing was replaced`);
        }

        // --- 3: read the temporary file back and compare the bytes --------------
        let back;
        try {
            back = await io.readFile(tempPath);
        } catch (err) {
            return failed(result, 'readBack',
                `the temporary file "${tempPath}" could not be read back: `
                + `${messageOf(err)}; nothing was replaced`);
        }
        if (back === null || !sameBytes(back, newBytes)) {
            return failed(result, 'readBack',
                'the bytes read back from the temporary file differ from the bytes that were written, '
                + 'so nothing was replaced');
        }

        // Compute the new hash before creating any backup so a fingerprint error never
        // leaves an orphaned backup behind.
        const sha256 = await fingerprint(newBytes);

        // --- 4: the backup, next to the file ------------------------------------
        const stamp = stampOf(now());
        let backupPath = '';
        for (let suffix = 1; suffix <= 1000; suffix += 1) {
            const candidate = suffix === 1
                ? path.join(folder, `${base}.${stamp}.ai-app-designer.bak`)
                : path.join(folder, `${base}.${stamp}-${suffix}.ai-app-designer.bak`);
            try {
                await io.copyFile(src.path, candidate, fs.constants.COPYFILE_EXCL);
                backupPath = candidate;
                break;
            } catch (err) {
                if (err?.code === 'EEXIST') continue;
                return failed(result, 'backup',
                    `the backup "${candidate}" could not be written: ${messageOf(err)}; nothing was replaced`);
            }
        }
        if (backupPath === '') {
            return failed(result, 'backup',
                `no free backup name was found beside "${src.path}" for the stamp ${stamp}; `
                + 'nothing was replaced');
        }
        result.backupPath = backupPath;

        // --- 5: the verified file replaces the original, never deleted first ----
        // The destination is read once more, immediately before the rename (Cursor S4): an
        // external edit that landed after step 1's compare would otherwise be overwritten,
        // its bytes in neither the live file nor the backup. On a mismatch the backup just
        // made is removed too, and the refusal is the one step 1 speaks.
        const diskNow = await readBytes(io, src.path);
        if (diskNow === null || !sameBytes(diskNow, src.bytes)) {
            result.code = 'FileChanged';
            result.message = 'the file changed on disk since it was opened, so nothing was written; reload it first';
            const leftover = await deleteIfThere(io, backupPath);
            if (leftover === null) {
                result.backupPath = '';
            } else {
                result.message += `; the backup "${backupPath}" could not be removed: ${messageOf(leftover)}`;
            }
            return result;
        }
        try {
            await io.rename(tempPath, src.path);
        } catch (err) {
            result.code = 'SaveFailed';
            result.step = 'replace';
            result.message = `the original file could not be replaced: ${messageOf(err)}; `
                + 'the original is untouched';
            const leftover = await deleteIfThere(io, backupPath);
            if (leftover === null) {
                result.backupPath = '';
                result.message += ' and the backup was removed';
            } else {
                result.message += `; the backup "${backupPath}" could not be removed: ${messageOf(leftover)}`;
            }
            return result;
        }

        result.ok = true;
        result.code = '';
        result.message = '';
        result.step = '';
        result.sha256 = sha256;
        return result;
    } finally {
        const leftover = await deleteIfThere(io, tempPath);
        if (leftover !== null) {
            result.message = `${result.message === '' ? '' : `${result.message}; `}`
                + `the temporary file "${tempPath}" could not be removed: ${messageOf(leftover)}`;
        }
    }
}

// ===========================================================================
// The file at PATH as a Buffer, null when it cannot be read at all. (v1's readBytes answered [] on
// failure and the caller treated both the same way.)
async function readBytes(io, file) {
    try {
        return await io.readFile(file);
    } catch {
        return null;
    }
}

/**
 * True when BYTES are UTF-8 that decodes and encodes back.
 *
 * The same rule readAppSource uses: a decoder that substitutes U+FFFD on invalid bytes proves
 * nothing, so the decoded text is encoded back and compared with the bytes it came from. Bytes
 * that round-trip are UTF-8; bytes that do not, are not. A file that really holds U+FFFD
 * (EF BF BD) round-trips and is accepted. A leading byte-order mark is kept by the decoder
 * (ignoreBOM), so a file that has one round-trips with it.
 */
function utf8RoundTrips(bytes) {
    if (bytes.length === 0) return true;
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        return false;
    }
    return sameBytes(new TextEncoder().encode(text), bytes);
}

// ===========================================================================
// True when the file at FILE can be read, which is what v1's exist(file, 'file') asked: a name
// that reads is taken by something.
async function nameIsFree(io, file) {
    try {
        await io.readFile(file);
        return false;
    } catch (err) {
        return Boolean(err) && err.code === 'ENOENT';
    }
}

// ===========================================================================
// Delete the file at PATH when it still exists, and answer the error that stopped it, or null.
// The temporary file of a successful move no longer exists, and this cleanup must never throw on
// the way out - but a removal that really failed is the caller's to name.
async function deleteIfThere(io, file) {
    try {
        await io.unlink(file);
        return null;
    } catch (err) {
        if (err && err.code === 'ENOENT') return null;
        return err === undefined ? new Error('the removal failed') : err;
    }
}

// ===========================================================================
// True when the two byte arrays hold the same bytes - MATLAB's isequal on columns.
function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let k = 0; k < a.length; k += 1) {
        if (a[k] !== b[k]) return false;
    }
    return true;
}

// ===========================================================================
// True when VALUE is a Uint8Array (a Buffer is one).
function isBytes(value) {
    return value instanceof Uint8Array;
}

// ===========================================================================
// The message of an error, or the value itself when it is not an Error.
function messageOf(err) {
    if (err !== null && typeof err === 'object' && typeof err.message === 'string' && err.message !== '') {
        return err.message;
    }
    return String(err);
}

// ===========================================================================
// The yyyymmdd-HHMMSS stamp of a Date, in local time, as v1's datestr(now, 'yyyymmdd-HHMMSS').
function stampOf(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-`
        + `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

// ===========================================================================
// Record a step that failed: a SaveFailed with the step's name.
function failed(result, step, message) {
    result.ok = false;
    result.code = 'SaveFailed';
    result.step = step;
    result.message = message;
    return result;
}

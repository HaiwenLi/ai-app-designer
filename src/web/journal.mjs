// The journal of the pending records (Task 29, design 9.10): after every edit the records are
// kept in the browser's local storage, under a key made from the absolute path of the open file
// and the fingerprint of the file as opened. They are removed by the first successful save and
// by 丢弃. When a file is opened and a journal for it exists whose fingerprint still matches,
// the page offers to replay it or to throw it away; a replay applies the records through the
// same path as edits (session.applyEdits). Closing or reloading the page with pending edits
// asks through the browser's own prompt (app.mjs's beforeunload), and the journal is what
// brings the edits back after the page is gone.
//
// Nothing here touches the DOM: the storage is injected. The page passes window.localStorage;
// a test in Node passes an object with the same three methods - getItem(key) answering the
// text or null, setItem(key, value), removeItem(key). A storage of null keeps no journal:
// nothing is read and nothing is written, and the calls answer accordingly.

// The records of one file under one key. The key holds both the path and the fingerprint, so a
// journal can only ever be offered for the exact bytes it was made from: a file whose bytes
// changed opens under another key, and the old journal is simply not found (and left as it
// stands, so that it comes back if the bytes ever do).
/**
 * KEY = journalKey(FILEPATH, FINGERPRINT) answers the key the records of the file at the
 * absolute path FILEPATH with the fingerprint FINGERPRINT are kept under:
 * `journal:<filepath>:<fingerprint>`. The path and the fingerprint stand in the key as they
 * are; nothing is parsed out of a key again, so no form of the path needs escaping.
 */
export function journalKey(filePath, fingerprint) {
    return `journal:${filePath}:${fingerprint}`;
}

// The records stored under KEY, or null when there are none: no entry, a value that is not
// JSON, or JSON that is not a list. One record is { kind, control, prop, value } - an edit
// session.applyEdit takes as it is, which is what session.pendingEdits() answers.
export function readJournal(storage, key) {
    if (storage === null || typeof storage.getItem !== 'function') return null;
    let text = null;
    try {
        text = storage.getItem(key);
    } catch {
        return null;
    }
    if (typeof text !== 'string' || text === '') return null;
    try {
        const records = JSON.parse(text);
        return Array.isArray(records) ? records : null;
    } catch {
        return null;
    }
}

// The RECORDS stand under KEY from now on. False (and nothing written) when there is no
// storage or the storage refuses the write.
export function writeJournal(storage, key, records) {
    if (storage === null || typeof storage.setItem !== 'function') return false;
    try {
        storage.setItem(key, JSON.stringify(Array.isArray(records) ? records : []));
        return true;
    } catch {
        return false;
    }
}

// The journal under KEY is gone.
export function clearJournal(storage, key) {
    if (storage === null || typeof storage.removeItem !== 'function') return;
    try {
        storage.removeItem(key);
    } catch {
        // a storage that refuses the removal leaves the journal standing
    }
}

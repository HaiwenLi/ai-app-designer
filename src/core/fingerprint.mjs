// The pure fingerprint of an app file's bytes: no node: import, no file system, no DOM - the
// same module runs in Node, in the server and in the page, and crypto.subtle is a global in
// all of them.

/**
 * FP = fingerprint(BYTES) identifies file bytes as they were when the file was opened: it
 * answers the SHA-256 of the bytes, in lowercase hex. The same bytes always give the same
 * fingerprint, and two files whose bytes differ in length or in any byte get different ones.
 * The fingerprint is what lets the tool tell "the file has not changed since I opened it"
 * from "the agent edited it": the save (Task 9) compares the fingerprint of the bytes as
 * opened with the fingerprint of the bytes on disk.
 *
 * Deviation from v1 (uid.fingerprint): the plan replaces v1's rolling checksum - a struct
 * { length, checksum } kept in double arithmetic - with this digest. A hash comes from
 * crypto.subtle, so the function is asynchronous here, and the answer is the hex string
 * itself.
 *
 * Nothing is evaluated here: the bytes are numbers, never text.
 */
export async function fingerprint(bytes) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

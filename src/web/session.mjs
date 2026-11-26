// The page's session (Task 12): one opened app, its bytes read by the pure reader and its model
// parsed by the pure parser. The reads that need the DOM or gestures arrive in Task 14; this is
// the shape they grow from.
import { readAppSource } from '../core/readAppSource.mjs';
import { parseComponents } from '../core/parseComponents.mjs';

/**
 * SESSION = createSession() answers the page's session:
 *
 *   opened          { id, name, sha256, bytes, source, model } of the open file, or null.
 *                   bytes is the Uint8Array the reader decoded; source is readAppSource's
 *                   Source; model is parseComponents' Model.
 *   version         a number that grows by one each time the session changes (now: each open)
 *   open(file)      reads file.bytes (a Uint8Array, or the server's base64 text) with
 *                   readAppSource under file.name, parses it with parseComponents, keeps the
 *                   result as opened, and answers it. The reader's and parser's errors are thrown
 *                   unchanged, and opened and version stay as they were.
 *   subscribe(fn)   calls fn(session) after every change; answers a function that stops it.
 *   state()         { id, name, version, dirty, selection, zoom, saveTime } - the part of the
 *                   page's state the session alone knows. Task 14 adds the rest.
 *
 * Nothing is written anywhere, and nothing from the file is evaluated.
 */
export function createSession() {
    let opened = null;
    let version = 0;
    const listeners = new Set();

    function notify() {
        for (const listener of listeners) listener(session);
    }

    const session = {
        get opened() {
            return opened;
        },
        get version() {
            return version;
        },

        open(file) {
            const bytes = bytesOf(file.bytes);
            const source = readAppSource(bytes, file.name ?? '');
            const model = parseComponents(source);
            opened = {
                id: file.id,
                name: file.name,
                sha256: file.sha256,
                bytes,
                source,
                model,
            };
            version += 1;
            notify();
            return opened;
        },

        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },

        state() {
            return {
                id: opened === null ? null : opened.id,
                name: opened === null ? null : opened.name,
                version,
                dirty: false,
                selection: [],
                zoom: 1,
                saveTime: null,
            };
        },
    };

    return session;
}

// The bytes of the file the server answered: the Uint8Array itself, or its base64 text decoded.
function bytesOf(bytes) {
    if (bytes instanceof Uint8Array) return bytes;
    if (Array.isArray(bytes)) return Uint8Array.from(bytes);
    if (typeof bytes === 'string') {
        const binary = atob(bytes);
        const out = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
        return out;
    }
    throw Object.assign(new Error('open needs the file\'s bytes'), { code: 'OpenFailed' });
}

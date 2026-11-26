// A temporary folder for one test: its own folder under the system's temp folder, made fresh, and
// removed by the cleanup the caller runs. v1's makeTempFolder did both with tempname and rmdir.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * { folder, cleanup } = makeTempFolder(PREFIX) makes a fresh, empty folder under os.tmpdir() whose
 * name begins with PREFIX, and answers its path and an asynchronous cleanup that removes it with
 * everything in it. A test that saves a file must work in a folder of its own: the backup and the
 * temporary file of a save land beside the file. The caller runs cleanup on every way out; a
 * cleanup that runs twice is harmless.
 */
export async function makeTempFolder(prefix = '') {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), prefix || 'ai-app-designer-'));
    return {
        folder,
        cleanup: () => fs.rm(folder, { recursive: true, force: true }),
    };
}

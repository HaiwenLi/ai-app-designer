// Where Edge is on this machine (Task 12). The end-to-end harness spawns Edge headless; nothing
// here starts it. The environment is read, never written, and no file is created.
import fs from 'node:fs';
import path from 'node:path';

/**
 * EXE = findEdge(ENV = process.env) answers the full path of Edge's msedge.exe: the one under the
 * folder EDGE_PATH names when that variable is set (EDGE_PATH may also name the executable
 * itself: `.exe`, `.cmd`, `.bat` or `.com` on Windows, or an executable file on POSIX),
 * otherwise the one under the first of
 *
 *     %ProgramFiles(x86)%\Microsoft\Edge\Application
 *     %ProgramFiles%\Microsoft\Edge\Application
 *     %LOCALAPPDATA%\Microsoft\Edge\Application
 *
 * that holds it, in that order. It is a folder lookup made from the environment alone, so no path
 * of this machine is written in the code. A set EDGE_PATH is authoritative: a folder that holds no
 * msedge.exe is the error below, not a reason to look in the other folders - a test names a folder
 * that does not exist and must see the error.
 *
 * Errors:
 *   Edge was not found: set EDGE_PATH to its folder
 *
 * Nothing is created, changed or left behind: it answers a path or throws.
 */
export function findEdge(env = process.env) {
    const named = env.EDGE_PATH;
    if (typeof named === 'string' && named !== '') {
        const executable = isExecutable(named) ? named : path.join(named, 'msedge.exe');
        return isFile(executable) ? executable : notFound();
    }
    for (const variable of ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']) {
        const base = env[variable];
        if (typeof base === 'string' && base !== '') {
            const candidate = path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
            if (isFile(candidate)) return candidate;
        }
    }
    return notFound();
}

// True when CANDIDATE is a file the current platform can execute directly. A plain file is
// not enough: Windows recognizes these wrappers, while POSIX requires the execute bit.
function isExecutable(candidate) {
    if (!isFile(candidate)) return false;
    if (process.platform === 'win32') return /\.(?:exe|cmd|bat|com)$/i.test(candidate);
    try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

// True when CANDIDATE is a file that exists and is readable as such.
function isFile(candidate) {
    try {
        return fs.statSync(candidate).isFile();
    } catch {
        return false;
    }
}

// The error of a machine that has no Edge where it was looked for.
function notFound() {
    throw new Error('Edge was not found: set EDGE_PATH to its folder');
}

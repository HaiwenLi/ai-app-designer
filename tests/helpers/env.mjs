// The bridge between the tests and the owner's two apps: a test reaches the apps named by
// OTF_APP_FILE and IDT_APP_FILE only through this module, and only ever reads a copy in a
// temporary folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = findRoot();

// The variable for `which`, from the shell, or - only when the shell does not set the name - from
// the `NAME=value` lines of local.env at the root of the repository.
function appPath(which) {
    const variable = which === 'idt' ? 'IDT_APP_FILE' : 'OTF_APP_FILE';
    return process.env[variable] || localEnvValue(variable);
}

function localEnvValue(name) {
    let text;
    try {
        text = fs.readFileSync(path.join(root, 'local.env'), 'utf8');
    } catch {
        return null;
    }
    for (const line of text.split(/\r?\n/)) {
        const entry = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
        if (entry && entry[1] === name && entry[2] !== '') return entry[2];
    }
    return null;
}

/**
 * Copies the owner's app that the variable for `which` names ('otf' or 'idt') to a fresh folder
 * under the system's temp folder and reads the copy. Answers `{ path, bytes, cleanup }` - the
 * copy's path, its bytes as read, and a function that removes the temporary folder - and null
 * when the variable is not set.
 */
export async function corpusCopy(which) {
    const source = appPath(which);
    if (!source) return null;
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), `ai-app-designer-${which}-`));
    const copy = path.join(folder, path.basename(source));
    fs.copyFileSync(source, copy);
    return {
        path: copy,
        bytes: fs.readFileSync(copy),
        cleanup: () => fs.rmSync(folder, { recursive: true, force: true }),
    };
}

/**
 * Marks the test skipped with a reason that names the variable, and returns the reason.
 * `which` is 'otf' or 'idt'.
 */
export function skipWithout(t, which) {
    const variable = which === 'idt' ? 'IDT_APP_FILE' : 'OTF_APP_FILE';
    const reason = `${variable} is not set; set it in the shell or in local.env at the root of the repository`;
    t.skip(reason);
    return reason;
}

/**
 * The bytes of a committed fixture from tests/fixtures, read as they are on the disk.
 */
export async function fixtureBytes(name) {
    return fs.readFileSync(path.join(root, 'tests', 'fixtures', name));
}

/**
 * Runs `check(file)`, with `file = { name, bytes }`, as one subtest of `t` per file of the
 * corpus: the six committed fixtures by their names, then a copy of each owner's app by the
 * copy's basename, the copy removed before its check runs. `check` may be asynchronous. For an
 * owner's app whose variable is not set, its subtest is skipped with the reason of skipWithout,
 * so a run without the owner's apps says so, file by file. Uses corpusCopy and skipWithout;
 * Task 4 and Task 8 reuse it.
 */
export async function forEachCorpusFile(t, check) {
    const names = ['mini_app.m', 'mini_app_expected.m', 'tall_app.m', 'AApp.m', 'BApp.m', 'B.plan.json'];
    for (const name of names) {
        const file = { name, bytes: await fixtureBytes(name) };
        await t.test(name, () => check(file));
    }
    for (const which of ['otf', 'idt']) {
        const copy = await corpusCopy(which);
        if (!copy) {
            await t.test(which === 'idt' ? 'IDT_APP_FILE' : 'OTF_APP_FILE', (subt) => skipWithout(subt, which));
            continue;
        }
        const file = { name: path.basename(copy.path), bytes: copy.bytes };
        copy.cleanup();
        await t.test(file.name, () => check(file));
    }
}

/**
 * The SHA-256 of the bytes in uppercase hex, the form the spec writes its anchor in.
 */
export function sha256Hex(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function findRoot() {
    let folder = path.dirname(fileURLToPath(import.meta.url));
    while (!fs.existsSync(path.join(folder, '.git'))) {
        const parent = path.dirname(folder);
        if (parent === folder) throw new Error('tests/helpers is not inside a git repository');
        folder = parent;
    }
    return folder;
}

// The safe save of an app file (Task 9): v1's saveAppFile_test, ported, plus the three cases the
// plan adds. Every test works in a folder of its own under the system's temp folder; the fixture
// is a copy of tests/fixtures/mini_app.m, an all-LF file without a byte-order mark, and the
// BOM-and-CRLF test writes its own bytes. The replace is made to fail the way v1 made it fail -
// another handle holding the target open - with Windows PowerShell here, because MATLAB is never
// started.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import * as fs from 'node:fs/promises';
import { join, basename } from 'node:path';
import { spawn } from 'node:child_process';
import { saveAppFile } from '../../src/server/save.mjs';
import { readAppSource, sourceBytes } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { makeOp } from '../../src/core/makeOp.mjs';
import { applyOps } from '../../src/core/applyOps.mjs';
import { makeTempFolder } from '../helpers/tmp.mjs';
import { fixtureBytes } from '../helpers/env.mjs';

// The folders the tests made; each is removed after the file's last test, on every way out.
const made = [];
after(async () => {
    for (const cleanup of made) await cleanup();
});

// ===========================================================================
// A copy of the fixture app in a fresh folder of its own, under a folder name that begins with
// PREFIX. Answers the folder, the file's path, the bytes as read, and the folder's listing.
async function makeFile(prefix, name) {
    const { folder, cleanup } = await makeTempFolder(prefix);
    made.push(cleanup);
    const file = join(folder, name);
    await writeFile(file, await fixtureBytes('mini_app.m'));
    const original = await readFile(file);
    return { folder, path: file, original, names: await names(folder) };
}

// ===========================================================================
// The bytes of the fixture with one property operation applied: StartButton's font size 13
// becomes 14, one ASCII character of one line, so the answer is UTF-8 again. (v1's editedText.)
function withEdit(original) {
    const model = parseComponents(readAppSource(original, 'mini_app.m'));
    const [op] = makeOp(model, 'setProperty', 'StartButton', 'FontSize', '14');
    if (!op) throw new Error('the fixture operation could not be made');
    const edited = applyOps(model, op)[0];
    return Buffer.from(sourceBytes(edited.src));
}

// ===========================================================================
// node's fs/promises with the named method throwing once, then answering as usual.
function failingOnce(method) {
    let thrown = false;
    const io = {};
    for (const name of ['readFile', 'writeFile', 'copyFile', 'rename', 'unlink']) {
        io[name] = async (...args) => {
            if (name === method && !thrown) {
                thrown = true;
                throw Object.assign(new Error(`the test's ${name} failed once`), { code: 'ETEST' });
            }
            return fs[name](...args);
        };
    }
    return io;
}

// ===========================================================================
// The names of the plain files in FOLDER, sorted, so that two listings compare.
async function names(folder) {
    return (await fs.readdir(folder, { withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .sort();
}

// ===========================================================================
// Windows PowerShell, found through %SystemRoot%, opens FILE with FileShare.Read and keeps it
// open until a line reaches its stdin. While it holds the file, a rename over it fails with a
// sharing violation; the file itself stays readable. Answers { release }; the release waits until
// the process is gone, and kills it if the line did not reach it in five seconds.
async function holdOpen(file) {
    const systemRoot = process.env.SystemRoot || process.env.SYSTEMROOT;
    if (!systemRoot) throw new Error('SystemRoot is not set; Windows PowerShell cannot be located');
    const powershell = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const quoted = `'${file.replace(/'/g, "''")}'`;
    const script = [
        '$ErrorActionPreference = "Stop"',
        `$stream = [System.IO.File]::Open(${quoted}, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read)`,
        '[Console]::Out.WriteLine("open")',
        '[Console]::Out.Flush()',
        '[void][Console]::In.ReadLine()',
        '$stream.Dispose()',
    ].join('; ');
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });

    await new Promise((resolve, reject) => {
        let out = '';
        const onData = (chunk) => {
            out += chunk;
            if (out.includes('open')) {
                child.stdout.off('data', onData);
                resolve();
            }
        };
        child.stdout.on('data', onData);
        child.once('error', reject);
        child.once('exit', (code) => {
            if (!out.includes('open')) {
                reject(new Error(`Windows PowerShell exited with ${code} before holding the file open: ${stderr.trim()}`));
            }
        });
    });

    return {
        release: () => new Promise((resolve) => {
            if (child.exitCode !== null) {
                resolve();
                return;
            }
            const timer = setTimeout(() => child.kill(), 5000);
            child.once('exit', () => {
                clearTimeout(timer);
                resolve();
            });
            child.stdin.end('\n');
        }),
    };
}

// ===========================================================================
// v1's testBackupIsWrittenAndNewBytesAreIdentical
test('backup is written and new bytes are identical', async () => {
    const f = await makeFile('', 'mini_app.m');
    const expected = withEdit(f.original);

    const result = await saveAppFile({ path: f.path, bytes: f.original }, expected);
    assert.equal(result.ok, true);
    assert.equal(result.code, '');
    assert.equal(result.message, '');
    assert.equal(result.step, '');
    assert.equal(typeof result.backupPath, 'string');
    assert.ok(result.backupPath.length > 0, 'the backup exists');
    assert.match(result.backupPath, /\.ai-app-designer\.bak$/);
    assert.deepEqual(await readFile(result.backupPath), f.original);

    assert.deepEqual([...await readFile(f.path)], [...expected]);
    assert.deepEqual([...await readFile(result.backupPath)], [...f.original]);
    assert.equal(result.sha256, crypto.createHash('sha256').update(expected).digest('hex'));

    const listing = await names(f.folder);
    assert.equal(listing.length, 2, 'only the app file and the backup remain; the temporary file is gone');
    assert.ok(listing.includes('mini_app.m'));
});

// ===========================================================================
// v1's testRefusesWhenTheFileChangedBetweenValidateAndSave
test('refuses when the file changed between validate and save', async () => {
    const f = await makeFile('', 'mini_app.m');
    const src = readAppSource(f.original, f.path);

    // the agent edited the file after the tool opened it
    const changedBytes = Buffer.from(`${src.text}% the agent was here`, 'utf8');
    await writeFile(f.path, changedBytes);

    const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'FileChanged');
    assert.match(result.message, /changed on disk/);
    assert.equal(result.backupPath, '', 'no backup was made');
    assert.deepEqual([...await readFile(f.path)], [...changedBytes], 'the changed file is untouched');
    assert.deepEqual(await names(f.folder), f.names, 'no backup and no temporary file was left in the folder');
});

// ===========================================================================
// v1's testKeepsTheOriginalWhenTheReplaceFails. Changed: v1 kept the backup beside the original
// after the failed replace; the plan removes it with the temporary file, so the folder ends as it
// began, and the result names the step.
test('keeps the original when the replace fails', async () => {
    const f = await makeFile('', 'mini_app.m');
    const holder = await holdOpen(f.path);
    try {
        const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
        assert.equal(result.ok, false);
        assert.equal(result.code, 'SaveFailed');
        assert.equal(result.step, 'replace');
        assert.match(result.message, /could not be replaced/);
        assert.deepEqual([...await readFile(f.path)], [...f.original], 'the original file is untouched');
        assert.deepEqual(await names(f.folder), f.names,
            'the app file remains; the temporary file and the backup are gone');
    } finally {
        await holder.release();
    }
});

// ===========================================================================
// v1's testKeepsBomAndCrlfOnSave
test('keeps bom and crlf on save', async () => {
    const f = await makeFile('bom-', 'mini_app.m');
    const text = readAppSource(await readFile(f.path), f.path).text;
    const bytes = Buffer.from(`\uFEFF${text.replace(/\n/g, '\r\n')}`, 'utf8');
    await writeFile(f.path, bytes);

    const src = readAppSource(bytes, f.path);
    assert.equal(src.hadBom, true, 'the file was written with a byte-order mark');
    assert.ok(src.terminators.every((terminator) => terminator === '\r\n'));

    const expected = withEdit(bytes);
    const result = await saveAppFile({ path: f.path, bytes }, expected);
    assert.equal(result.ok, true);

    assert.deepEqual([...await readFile(f.path)], [...expected],
        'the byte-order mark and the CRLF endings survive the save');
    const after = readAppSource(await readFile(f.path), f.path);
    assert.equal(after.hadBom, true);
    assert.ok(after.terminators.every((terminator) => terminator === '\r\n'));
    assert.equal(after.terminators.length, src.terminators.length, 'the save changed no line count');
});

// ===========================================================================
// v1's testBackupNameMatchesThePattern. Changed: the name is the spec's, whose suffix is
// .ai-app-designer.bak.
test('backup name matches the pattern', async () => {
    const f = await makeFile('', 'mini_app.m');

    const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
    assert.equal(result.ok, true);

    assert.match(basename(result.backupPath), /^mini_app\.\d{8}-\d{6}\.ai-app-designer\.bak$/,
        `the backup is called <name>.<yyyymmdd-HHMMSS>.ai-app-designer.bak, got: ${result.backupPath}`);
});

// ===========================================================================
// v1's testTemporaryFileIsGoneOnSuccessAndOnFailure
test('temporary file is gone on success and on failure', async () => {
    const f = await makeFile('', 'mini_app.m');

    // a successful save leaves the app file and the backup, nothing else
    let result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
    assert.equal(result.ok, true);
    assert.equal((await names(f.folder)).length, 2);

    // a refused save (the file changed on disk) adds nothing
    await appendFile(f.path, Buffer.from('%'));
    const before = await names(f.folder);
    result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
    assert.equal(result.ok, false);
    assert.deepEqual(await names(f.folder), before, 'the failed save left no temporary file behind');
});

// ===========================================================================
// v1's testRefusesWhenTheFileOnDiskIsNotUtf8
test('refuses when the file on disk is not utf8', async () => {
    const f = await makeFile('', 'mini_app.m');
    const bad = Buffer.from([104, 105, 255, 254, 10]);          // 'hi', then two invalid bytes
    await writeFile(f.path, bad);

    const result = await saveAppFile({ path: f.path, bytes: bad }, Buffer.from('hello\n', 'utf8'));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'FileChanged');
    assert.match(result.message, /UTF-8/);
    assert.deepEqual([...await readFile(f.path)], [...bad],
        'the file that was never opened as text is untouched');
    assert.deepEqual(await names(f.folder), f.names, 'no backup and no temporary file');
});

// ===========================================================================
// v1's testAnExistingBackupNameIsNotOverwritten
test('an existing backup name is not overwritten', async () => {
    const f = await makeFile('', 'mini_app.m');
    const now = new Date(2026, 10, 26, 14, 30, 0);
    const claimed = join(f.folder, `mini_app.${stampOf(now)}.ai-app-designer.bak`);
    const keep = Buffer.from([1, 2, 3]);
    await writeFile(claimed, keep);

    const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original), {
        now: () => now,
    });
    assert.equal(result.ok, true);
    assert.notEqual(result.backupPath, claimed, 'the save picks a free name instead of the one already taken');
    assert.deepEqual([...await readFile(claimed)], [...keep], 'the file that already had that name is untouched');
    assert.deepEqual([...await readFile(result.backupPath)], [...f.original]);
});

// ===========================================================================
test('a failure at each step leaves the folder as it was', async () => {
    for (const [method, step] of [['writeFile', 'writeTemp'], ['copyFile', 'backup'], ['rename', 'replace']]) {
        const f = await makeFile('中文 目录', '我的 app.m');     // a folder under os.tmpdir(): the original, its bytes, the folder's listing
        const io = failingOnce(method);                         // node's fs/promises, the named method throwing once
        const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original), { io });
        assert.equal(result.ok, false, step);
        assert.equal(result.code, 'SaveFailed', step);
        assert.equal(result.step, step);
        assert.equal(result.backupPath, '', step);               // no backup remains to be named
        assert.deepEqual([...await readFile(f.path)], [...f.original], step);
        assert.deepEqual(await names(f.folder), f.names, step); // no temp file and no backup left
    }
});

// ===========================================================================
test('a target held open by another program is not lost', async () => {
    const f = await makeFile('', 'locked.m');
    const holder = await holdOpen(f.path);    // Windows PowerShell, found through %SystemRoot%, opens the file with FileShare.Read and keeps it open until a line reaches its stdin
    try {
        const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
        assert.equal(result.ok, false);
        assert.equal(result.step, 'replace');
        assert.equal(result.backupPath, '');
        assert.deepEqual([...await readFile(f.path)], [...f.original]);
        assert.deepEqual(await names(f.folder), f.names);
    } finally {
        await holder.release();
    }
});

// ===========================================================================
test('the fingerprint is taken before the original is replaced', async () => {
    const src = await readFile(new URL('../../src/server/save.mjs', import.meta.url), 'utf8');
    const hash = src.indexOf('await fingerprint(newBytes)');
    const rename = src.indexOf('io.rename(tempPath, src.path)');
    assert.notEqual(hash, -1);
    assert.notEqual(rename, -1);
    assert.ok(hash < rename, 'hash after rename: a throw would leave a save done and the call rejected');
});

test('a path with Chinese characters saves and backs up like any other', async () => {
    const f = await makeFile('中文 目录', '我的 app.m');
    const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original));
    assert.equal(result.ok, true);
    assert.deepEqual(await readFile(f.path), withEdit(f.original));
    const backup = (await names(f.folder)).find((name) => name.endsWith('.ai-app-designer.bak'));
    assert.match(backup, /^我的 app\.\d{8}-\d{6}\.ai-app-designer\.bak$/);
    assert.deepEqual(await readFile(join(f.folder, backup)), f.original);
});

// ===========================================================================
// node's fs/promises that rewrites the destination file with CHANGEDBYTES as soon as the
// backup copy has been made: an external edit landing in the gap between the backup and the
// rename. COPYTARGETS collects the path every copyFile named and UNLINKS the path every
// unlink named, so the test can count what the save cleaned up.
function externalEditAfterBackup(file, changedBytes, copyTargets, unlinks) {
    let edited = false;
    const io = {};
    for (const name of ['readFile', 'writeFile', 'copyFile', 'rename', 'unlink']) {
        io[name] = async (...args) => {
            const answer = await fs[name](...args);
            if (name === 'copyFile') {
                copyTargets.push(args[1]);
                if (!edited) {
                    edited = true;
                    await fs.writeFile(file, changedBytes);   // the real disk, not the io seam
                }
            }
            if (name === 'unlink') unlinks.push(args[0]);
            return answer;
        };
    }
    return io;
}

// ===========================================================================
// Cursor S4: the destination was read once at the start and the rename landed with no second
// read, so an external edit in the final gap was overwritten - its bytes in neither the live
// file nor the backup. The save must re-read the destination immediately before the rename,
// refuse the way the earlier compare refuses, and remove the backup it just made.
test('refuses when the file changes between the backup and the rename', async () => {
    const f = await makeFile('', 'mini_app.m');
    const externalBytes = Buffer.from(
        `${readAppSource(f.original, f.path).text}% the agent was here`, 'utf8');
    const copyTargets = [];
    const unlinks = [];
    const io = externalEditAfterBackup(f.path, externalBytes, copyTargets, unlinks);

    const result = await saveAppFile({ path: f.path, bytes: f.original }, withEdit(f.original), { io });

    assert.equal(result.ok, false);
    assert.equal(result.code, 'FileChanged');
    assert.match(result.message, /changed on disk/);
    const backupPath = copyTargets[0];
    assert.ok(backupPath, 'the backup was made before the refusal');
    assert.equal(result.backupPath, '', 'the backup the save just made is not named');
    assert.ok(unlinks.includes(backupPath), 'the backup the save just made was removed');
    assert.ok(unlinks.some((p) => p !== backupPath), 'the temporary file was removed too');
    assert.deepEqual([...await readFile(f.path)], [...externalBytes], 'the external edit is untouched');
    assert.deepEqual(await names(f.folder), ['mini_app.m'], 'the folder ends as the external edit left it');
});

// ===========================================================================
// The yyyymmdd-HHMMSS stamp of a Date, in local time, as v1's datestr(now, 'yyyymmdd-HHMMSS').
function stampOf(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-`
        + `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

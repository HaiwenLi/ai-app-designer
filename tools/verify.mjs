// The test runner (W12): runs the whole suite and fails when a MATLAB process appeared while it
// ran. Node 24 takes what follows --test as glob patterns: the glob goes to node as one argument,
// without a shell.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/**
 * The image name of each process that is in `after` and not in `before` and whose name is
 * MATLAB.exe or MATLABWindow.exe, without regard to case. A process is told by its image name and
 * its process id together (the first two fields of a tasklist line): a second MATLAB.exe started
 * while one already runs is a new process and is reported; the same process in both lists is not.
 * The two arguments are the output of `tasklist /FO CSV /NH`.
 */
export function newMatlabProcesses(before, after) {
    const seen = new Set(processes(before).map(identityOf));
    const reported = new Set();
    const names = [];
    for (const entry of processes(after)) {
        if (!/^(MATLAB|MATLABWindow)\.exe$/i.test(entry.name)) continue;
        const identity = identityOf(entry);
        if (seen.has(identity) || reported.has(identity)) continue;
        reported.add(identity);
        names.push(entry.name);
    }
    return names;
}

// The image name and the process id of every line of tasklist's CSV output.
function processes(output) {
    const entries = [];
    for (const line of output.split(/\r?\n/)) {
        const fields = /^"([^"]*)","([^"]*)"/.exec(line.trim());
        if (fields) entries.push({ name: fields[1], pid: fields[2] });
    }
    return entries;
}

// How a process in one snapshot is told from another, and from itself in the other snapshot.
function identityOf(entry) {
    return `${entry.name.toLowerCase()}:${entry.pid}`;
}

/**
 * The output of `tasklist /FO CSV /NH`, whose executable comes from %SystemRoot%\System32 through
 * the environment. Throws when tasklist fails, instead of answering an empty list.
 */
export function tasklistOutput() {
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
    if (!systemRoot) throw new Error('SystemRoot is not set; tasklist.exe cannot be located');
    const tasklist = path.join(systemRoot, 'System32', 'tasklist.exe');
    const out = spawnSync(tasklist, ['/FO', 'CSV', '/NH'], { windowsHide: true, encoding: 'utf8' });
    if (out.error) throw out.error;
    if (out.status !== 0) throw new Error(`tasklist failed with exit code ${out.status}: ${String(out.stderr).trim()}`);
    return out.stdout;
}

/**
 * Takes the first snapshot, runs the suite once through `run`, which answers its exit code, takes
 * the second snapshot, gives `report` each name that appeared, and answers with the suite's exit
 * code or with 1 when a MATLAB process appeared.
 */
export async function runSuite({ run, snapshot, report }) {
    const before = await snapshot();
    const exit = await run();
    const after = await snapshot();
    const appeared = newMatlabProcesses(before, after);
    for (const name of appeared) report(name);
    return appeared.length > 0 ? 1 : exit;
}

function spawnSuite(targets) {
    return spawnSync(process.execPath, ['--test', '--test-concurrency=1',
        ...(targets.length > 0 ? targets : ['tests/**/*.test.mjs'])], {
        cwd: root,
        stdio: 'inherit',
        windowsHide: true,
    });
}

async function main() {
    const targets = process.argv.slice(2);
    process.exitCode = await runSuite({
        snapshot: tasklistOutput,
        report: (name) => console.error(`a MATLAB process appeared while the suite ran: ${name}`),
        run: () => {
            const suite = spawnSuite(targets);
            if (suite.error) throw suite.error;
            return suite.status ?? 1;
        },
    });
}

// The suite runs only when verify.mjs is the script node was started with; a test file imports
// this module for its functions and must not start a nested run.
if (import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? '')).href) {
    main().catch((err) => {
        console.error(`verify failed: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
    });
}

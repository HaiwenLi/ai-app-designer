// The runner's contract (W12): only a MATLAB process that appeared while the suite ran is
// reported, told by image name and process id together, and a second one is a new process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newMatlabProcesses, runSuite } from '../../tools/verify.mjs';

const line = (name, pid) => `"${name}","${pid}","Console","1","10 K"\n`;

test('only a MATLAB process that appeared is reported, and a second one is a new process', () => {
    const before = line('chrome.exe', 100) + line('MATLAB.exe', 200);
    const after = before + line('MATLAB.exe', 201) + line('MATLABWindow.exe', 300) + line('node.exe', 400);
    assert.deepEqual(newMatlabProcesses(before, after), ['MATLAB.exe', 'MATLABWindow.exe']);
    assert.deepEqual(newMatlabProcesses(after, after), []);
    assert.deepEqual(newMatlabProcesses('', line('matlabwindow.exe', 7)), ['matlabwindow.exe']);   // without regard to case
    assert.deepEqual(newMatlabProcesses('', line('MATLABX.exe', 8)), []);                          // a name that merely starts alike
    assert.deepEqual(newMatlabProcesses('', ''), []);
});

test('the runner sees a MATLAB process that appeared during the suite', async () => {
    const suite = [];                                             // nothing is started: `run` only records that it ran
    let table = line('node.exe', 1);                              // what a snapshot answers; only `run` changes it
    const report = [];
    const exit = await runSuite({
        run: () => { suite.push(1); table += line('MATLAB.exe', 2); return 0; },
        snapshot: () => table,                                    // a snapshot taken after the suite holds the MATLAB process too
        report: (name) => report.push(name),
    });
    assert.deepEqual(suite, [1]);
    assert.equal(exit, 1);                                        // so a first snapshot taken after the suite fails here
    assert.deepEqual(report, ['MATLAB.exe']);
    const exit3 = await runSuite({ run: () => 3, snapshot: () => line('node.exe', 1), report: () => {} });
    assert.equal(exit3, 3);                                       // nothing appeared: the suite's own exit code
});

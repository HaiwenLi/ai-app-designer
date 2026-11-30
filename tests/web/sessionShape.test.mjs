// Task 2 (hygiene batch): the shape of the session.mjs split. session.mjs keeps the state,
// createSession and the session object - under 1100 lines, the number the next structural
// slice must respect - and the three new modules hold what moved: the placement cluster
// (sessionLayout.mjs), the edit and structural operations (sessionOps.mjs, each taking the
// one explicit ctx parameter) and the pure value helpers (sessionValues.mjs). The imports
// stay one direction: session.mjs -> the three modules -> the core, never the reverse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Every function the split moved out of session.mjs, by the module that holds it now.
const MOVED = [
    // the operations that left createSession (sessionOps.mjs)
    'applyOne', 'applyAddControl', 'applyRenameControl', 'applyDeleteControl',
    'applyReparentControl', 'applyReorderControl', 'applyStructural', 'draftOf',
    'foldIntoDraft', 'foldIntoReparent', 'foldReparentIntoDraft', 'buildReparentFoldRecord',
    'dropRecordsOfSet', 'cancelDraftOf', 'renamePendingRecords', 'modelForPlanning',
    'pendingKeyOf', 'pendingDeleteHolds', 'pendingRenameOf', 'pendingReparentOf',
    'pendingReorderOf', 'structuralHoldWhy', 'valueBefore', 'positionLinePattern',
    'originOfParent',
    // the placement cluster (sessionLayout.mjs)
    'layoutOf', 'emptyLayout', 'gridChildrenOf', 'gridIndexOf', 'gridParamsOf', 'cellIn',
    'spanBounds', 'isVisible',
    // the pure value helpers (sessionValues.mjs)
    'leavesPropertyAsOpened', 'openedValue', 'valueWritten', 'sameValue', 'renameAppTokens',
    'valueTextOf', 'callbackMethodOf', 'clockOf', 'skippedReloadMessage', 'reloadSkipReason',
];

test('session.mjs stays under 1100 lines', async () => {
    const src = await readFile(path.join(root, 'src/web/session.mjs'), 'utf8');
    const lines = src.split('\n').length - 1;    // the wc -l count
    assert.ok(lines < 1100, `session.mjs has grown to ${lines} lines (the cap is 1100)`);
});

test('session.mjs defines none of the functions that moved out of it', async () => {
    const src = await readFile(path.join(root, 'src/web/session.mjs'), 'utf8');
    for (const name of MOVED) {
        const defines = new RegExp(`\\b(?:function\\s+${name}\\s*\\(|const\\s+${name}\\s*=)`);
        assert.equal(defines.test(src), false, `session.mjs still defines ${name}`);
    }
});

test('the new session modules never import session.mjs', async () => {
    for (const rel of ['src/web/sessionLayout.mjs', 'src/web/sessionOps.mjs',
            'src/web/sessionValues.mjs']) {
        const src = await readFile(path.join(root, rel), 'utf8');
        for (const line of src.split(/\r?\n/)) {
            if (!/^\s*import\b/.test(line)) continue;    // import statements, not comments
            assert.equal(/session\.mjs/.test(line), false,
                `${rel} imports session.mjs: ${line.trim()}`);
        }
        assert.equal(/import\s*\(\s*['"][^'"]*session\.mjs/.test(src), false,
            `${rel} imports session.mjs dynamically`);
    }
});

test('createSession is still the only export of session.mjs', async () => {
    const src = await readFile(path.join(root, 'src/web/session.mjs'), 'utf8');
    const exports = src.split(/\r?\n/).filter((line) => /^export\b/.test(line));
    assert.equal(exports.length, 1, `session.mjs exports ${exports.length} symbols`);
    assert.match(exports[0], /^export function createSession\(/);
});

test('session.mjs imports the three modules the split made', async () => {
    const src = await readFile(path.join(root, 'src/web/session.mjs'), 'utf8');
    for (const name of ['sessionLayout.mjs', 'sessionOps.mjs', 'sessionValues.mjs']) {
        assert.match(src, new RegExp(`from\\s+'\\./${name}'`), `session.mjs does not import ${name}`);
    }
});

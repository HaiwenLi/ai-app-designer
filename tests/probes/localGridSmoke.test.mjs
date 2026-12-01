// The real-file probe's own pins (Task 8): the smoke module answers the grid-idiom fixture's
// counts, and the program form with no path prints one usage line to stderr and exits 2. The
// probe is not named *.test.mjs, so the suite never launches it; this file is the only thing
// that runs it, on the fixture alone. The paths here come from import.meta.url, so no drive
// letter is written down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { smoke } from './localGridSmoke.mjs';

const PROBE = fileURLToPath(new URL('./localGridSmoke.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/local_grid_app.m', import.meta.url));
const USAGE = 'node tests/probes/localGridSmoke.mjs <path-to-app.m>';

test("the fixture's counts", () => {
    const answer = smoke(FIXTURE);
    assert.equal(answer.controls, 16);
    assert.equal(answer.unassigned, 1);
    assert.equal(answer.unresolvedParents, 1);
    assert.ok(answer.onCanvas > 0, `onCanvas ${answer.onCanvas} is greater than 0`);
    assert.ok(answer.unowned < answer.controls,
        `unowned ${answer.unowned} is less than controls ${answer.controls}`);
});

test('no path exits with usage', () => {
    const out = spawnSync(process.execPath, [PROBE], { windowsHide: true, encoding: 'utf8' });
    assert.equal(out.status, 2);
    assert.equal(out.stderr.trim(), USAGE);
    assert.equal(out.stdout, '');
});

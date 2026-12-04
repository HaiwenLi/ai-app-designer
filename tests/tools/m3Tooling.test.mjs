// The M3 tooling pins: the launcher's two spawns report their errors instead of raising an
// unhandled 'error' event, the verify runner catches a throw out of main and exits non-zero,
// and the focus-log wrapper reads a negative number as a value, not a switch, and splats the
// command's arguments as one ordered array. These are structure pins on scripts that have no
// in-process seam, following the suite's existing source-reading pattern.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('both launcher spawns attach an error listener', async () => {
    const source = await fs.readFile(path.join(repo, 'src', 'launch.mjs'), 'utf8');
    const listeners = source.match(/child\.on\(\s*['"]error['"]/g) ?? [];
    assert.ok(
        listeners.length >= 2,
        `the detached server spawn and the browser spawn must each attach an 'error' listener; found ${listeners.length}`,
    );
});

test('the verify runner catches a throw out of main and exits non-zero', async () => {
    const source = await fs.readFile(path.join(repo, 'tools', 'verify.mjs'), 'utf8');
    assert.match(source, /main\(\)\s*\.catch\(/, 'main() must be called with a catch');
    assert.equal(
        /^\s*main\(\);?\s*$/m.test(source),
        false,
        'a bare main() call turns a throw inside main into an unhandled rejection',
    );
});

test('the focus log reads a negative number as a value and splats an ordered array', async () => {
    const source = await fs.readFile(path.join(repo, 'tools', 'with_focus_log.ps1'), 'utf8');
    // The command's arguments go out as one ordered array, not a hashtable whose numeric
    // keys fake positional order.
    assert.equal(
        /\$\w+\[\$\i+\]\s*=/.test(source),
        false,
        'positional arguments must not be keyed into a hashtable by index',
    );
    assert.match(source, /&\s*\$Command\s+@\w+/, 'the command must be invoked with an array splat');
    // A leading '-' starts a named parameter only when the token is not a negative number.
    assert.match(
        source,
        /-notmatch\s+['"]\^-\[?\\d/,
        'the switch scan must let a negative number through as a value',
    );
});

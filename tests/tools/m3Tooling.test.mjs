// The M3 tooling pins: the launcher's two spawns report their errors instead of raising an
// unhandled 'error' event, the verify runner catches a throw out of main and exits non-zero,
// and the focus-log wrapper reads a negative number as a value, not a switch, and splats the
// command's arguments as one ordered array. These are structure pins on scripts that have no
// in-process seam, following the suite's existing source-reading pattern.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempFolder } from '../helpers/tmp.mjs';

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
    // The command's arguments go out split in two: named parameters in a hashtable,
    // positional arguments in one ordered array - never position keyed into a hashtable.
    assert.equal(
        /\$\w+\[\$\i+\]\s*=/.test(source),
        false,
        'positional arguments must not be keyed into a hashtable by index',
    );
    assert.match(source, /&\s*\$Command\s+@\w+\s+@\w+/, 'the command must be invoked with the named and the positional splat');
    // A leading '-' starts a named parameter only when the token is not a negative number.
    assert.match(
        source,
        /-notmatch\s+['"]\^-\[?\\d/,
        'the switch scan must let a negative number through as a value',
    );
});

// ===========================================================================
// A behavioral pin, from the review: the structural pins above passed through a regression
// once, so the binder is proved by what a child script actually received. The wrapper runs
// the real script with an explicit -CmdArgs array - pwsh's own binder splits the command
// line, not the wrapper - and the child records how every parameter came out bound.
test('the wrapper binds named, negative-number, switch and positional arguments correctly', async (t) => {
    const { folder, cleanup } = await makeTempFolder('m3-bind-');
    t.after(cleanup);
    const child = path.join(folder, 'record.ps1');
    // The child covers every shape the wrapper must keep apart: a named string, a named
    // number given as a negative value, a switch, and positionals in a nontrivial order.
    await fs.writeFile(child, [
        'param(',
        '    [string]$Name,',
        '    [int]$Depth = 0,',
        '    [switch]$Flag,',
        '    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest = @()',
        ')',
        `Set-Content -LiteralPath $env:M3_BIND_TARGET -Value ("Name=$Name;Depth=$Depth;Flag=$($Flag.IsPresent);Rest=$($Rest -join '|')")`,
    ].join('\n'));
    const target = path.join(folder, 'record.txt');
    const log = path.join(folder, 'focus.csv');
    const wrapper = path.join(repo, 'tools', 'with_focus_log.ps1');
    const out = spawnSync('pwsh', ['-NoProfile', '-Command',
        `& '${wrapper}' -Log '${log}' -Command '${child}'`
        // The switch stands last, per the wrapper's convention: a switch-looking token
        // consumes a following value-looking token, so it cannot sit before positionals.
        + ` -CmdArgs @('-Name','abc','-Depth','-40','pos1','pos2','-Flag')`,
    ], { windowsHide: true, encoding: 'utf8', timeout: 90000,
        env: { ...process.env, M3_BIND_TARGET: target } });
    assert.equal(out.status, 0, `the wrapper must exit 0: ${String(out.stderr).trim()}`);
    const bound = (await fs.readFile(target, 'utf8')).trim();
    assert.equal(bound, 'Name=abc;Depth=-40;Flag=True;Rest=pos1|pos2', 'the child must receive the parameters as they were passed');
});

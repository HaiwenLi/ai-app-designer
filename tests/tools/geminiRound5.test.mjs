// Gemini Round 5: real PowerShell, Win32 and executable-path regressions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findEdge } from '../../tools/edge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const wrapper = path.join(root, 'tools', 'with_focus_log.ps1');
async function folderOf(t, prefix) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  return folder;
}

test('S3: bracketed log paths still remove stop and ready sentinels', async (t) => {
  const parent = await folderOf(t, 'round5-bracket-');
  const folder = path.join(parent, '[abc]');
  await fs.mkdir(folder);
  const child = path.join(folder, 'child.ps1');
  await fs.writeFile(child, 'exit 0');
  const out = spawnSync('pwsh', ['-NoProfile', '-File', wrapper,
    '-Log', path.join(folder, 'focus.csv'), '-Command', child],
    { windowsHide: true, encoding: 'utf8', timeout: 90000 });
  assert.equal(out.status, 0, String(out.stderr) + String(out.stdout));
  const leftovers = (await fs.readdir(folder)).filter((name) => /^(stop|ready)-/.test(name));
  assert.deepEqual(leftovers, []);
});

test('S5: colon-bound values and bare dash arguments reach the child intact', async (t) => {
  const folder = await folderOf(t, 'round5-bind-');
  const child = path.join(folder, 'record.ps1');
  const target = path.join(folder, 'bound.txt');
  await fs.writeFile(child, [
    'param([string]$Name, [bool]$Flag, [Parameter(ValueFromRemainingArguments=$true)][string[]]$Rest)',
    `Set-Content -LiteralPath '${target}' -Value ("Name=$Name;Flag=$Flag;Rest=$($Rest -join '|')")`,
  ].join('\n'));
  const out = spawnSync('pwsh', ['-NoProfile', '-Command',
    `& '${wrapper}' -Log '${path.join(folder, 'focus.csv')}' -Command '${child}'`
    + ` -CmdArgs @('-Name:abc','-Flag:$false','-','--')`],
    { windowsHide: true, encoding: 'utf8', timeout: 90000 });
  assert.equal(out.status, 0, String(out.stderr) + String(out.stdout));
  assert.equal((await fs.readFile(target, 'utf8')).trim(), 'Name=abc;Flag=False;Rest=-|--');
});

test('S6: the initial foreground handle is logged even when it is zero', async () => {
  const source = await fs.readFile(wrapper, 'utf8');
  assert.match(source, /if \(\$first -or \(\$h -ne \$prev\)\)/,
    'the first poll must bypass the change-only guard');
});

test('S7: direct executable files are accepted but plain text files are not', async (t) => {
  const folder = await folderOf(t, 'round5-edge-');
  const executable = path.join(folder, process.platform === 'win32' ? 'edge.cmd' : 'edge');
  await fs.writeFile(executable, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n');
  if (process.platform !== 'win32') await fs.chmod(executable, 0o755);
  assert.equal(findEdge({ EDGE_PATH: executable }), executable);
  const plain = path.join(folder, 'edge.txt');
  await fs.writeFile(plain, 'not an executable');
  assert.throws(() => findEdge({ EDGE_PATH: plain }), /Edge was not found/);
});

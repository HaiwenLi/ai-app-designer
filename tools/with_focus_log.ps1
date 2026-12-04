# Run one command while logging every change of the foreground window.
#
#   pwsh -NoProfile -File run\with_focus_log.ps1 -Log out\focus.csv -Command run\edge_all.ps1
#
# The poller is a thread job in THIS process: it calls GetForegroundWindow
# every $IntervalMs and writes one CSV line whenever the foreground window
# changes (time, hwnd, pid, process name, window title). It is read-only: it
# never calls SetForegroundWindow, ShowWindow or anything that draws. The
# first line is the foreground when polling starts, the last line says
# POLL_STOP.
#
# READINESS IS A CONTRACT. Measured 2026-11-25: a thread job takes seconds to
# start and to compile its P/Invoke type, so a poller that is merely started
# before the command sees nothing of it (its first run logged 0 lines in 7 s).
# The type is therefore compiled here, in the main runspace, BEFORE anything
# is measured, and the command is released only after the poller has written
# its first line and raised its ready flag.
#
# Why it exists (handoff section 5, rule 2): the owner lost focus during
# about twenty MATLAB runs on 2026-11-25 and WHICH step steals it is not
# known. A log of the foreground across one run is the measurement.

param(
    [Parameter(Mandatory = $true)][string]$Log,
    [Parameter(Mandatory = $true)][string]$Command,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$CmdArgs = @(),
    [int]$IntervalMs = 40,
    [int]$ReadyTimeoutSec = 60
)
$ErrorActionPreference = 'Stop'

$Log = [IO.Path]::GetFullPath($Log)
$Command = [IO.Path]::GetFullPath($Command)
$dir = Split-Path -Parent $Log
New-Item -ItemType Directory -Force $dir | Out-Null
$tag = [guid]::NewGuid().ToString('N')
$stop = Join-Path $dir "stop-$tag.flag"
$ready = Join-Path $dir "ready-$tag.flag"

$source = @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class H2mForeground {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
if (-not ('H2mForeground' -as [type])) {
    $tCompile = [Diagnostics.Stopwatch]::StartNew()
    Add-Type -TypeDefinition $source
    Write-Host ("poller: P/Invoke type compiled in {0:N1} s" -f $tCompile.Elapsed.TotalSeconds)
}

$job = Start-ThreadJob -ArgumentList $Log, $stop, $ready, $IntervalMs -ScriptBlock {
    param($Log, $Stop, $Ready, $IntervalMs)
    if (-not ('H2mForeground' -as [type])) {
        Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class H2mForeground {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
    }
    $prev = [IntPtr]::Zero
    $first = $true
    $w = [IO.StreamWriter]::new($Log, $false, [Text.UTF8Encoding]::new($false))
    try {
        while ($true) {
            $h = [H2mForeground]::GetForegroundWindow()
            if ($h -ne $prev) {
                $sb = [Text.StringBuilder]::new(1024)
                [void][H2mForeground]::GetWindowTextW($h, $sb, 1024)
                $procId = [uint32]0
                [void][H2mForeground]::GetWindowThreadProcessId($h, [ref]$procId)
                $pn = ''
                try { $pn = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { $pn = '?' }
                $title = $sb.ToString() -replace '"', '""'
                $w.WriteLine(('{0:HH:mm:ss.fff},{1},{2},{3},"{4}"' -f (Get-Date), $h, $procId, $pn, $title))
                $w.Flush()
                $prev = $h
            }
            if ($first) {
                $first = $false
                New-Item -ItemType File -Path $Ready | Out-Null
            }
            if (Test-Path -LiteralPath $Stop) { break }
            Start-Sleep -Milliseconds $IntervalMs
        }
        $w.WriteLine(('{0:HH:mm:ss.fff},POLL_STOP,,,' -f (Get-Date)))
    } finally {
        $w.Dispose()
    }
}

# the command is released only when the poller has logged its first line
$deadline = (Get-Date).AddSeconds($ReadyTimeoutSec)
while (-not (Test-Path -LiteralPath $ready)) {
    if ((Get-Date) -gt $deadline) {
        New-Item -ItemType File -Path $stop | Out-Null
        throw "the focus poller did not become ready within $ReadyTimeoutSec s; nothing was run"
    }
    Start-Sleep -Milliseconds 50
}
Start-Sleep -Milliseconds 300

$t0 = Get-Date
$rc = 0
try {
    # the remaining tokens ('-Mock', 'B') become the command's arguments, split in two by what
    # they are: a leading '-' starts a NAMED parameter (collected with its value, or $true
    # alone) unless the token is a negative number ('-40' is a value), and everything else is
    # POSITIONAL, kept in order in its own array. One hashtable of named parameters plus one
    # ordered positional array, splatted together - an array splat alone would hand '-Name'
    # to the child's first positional slot, and a hashtable keyed by position would lose the
    # named form; both splats together keep named parameters named and position in order.
    $named = @{}
    $positional = @()
    $tokens = @($CmdArgs)
    for ($i = 0; $i -lt $tokens.Count; $i++) {
        $isSwitch = $tokens[$i].StartsWith('-') -and ($tokens[$i] -notmatch '^-[\d.]')
        if ($isSwitch) {
            $key = $tokens[$i].TrimStart('-')
            if ($i + 1 -lt $tokens.Count -and -not ($tokens[$i + 1].StartsWith('-') -and ($tokens[$i + 1] -notmatch '^-[\d.]'))) {
                $named[$key] = $tokens[$i + 1]
                $i++
            } else {
                $named[$key] = $true
            }
        } else {
            $positional += $tokens[$i]
        }
    }
    & $Command @named @positional
    $rc = $LASTEXITCODE
} catch {
    Write-Host ("COMMAND FAILED: " + $_.Exception.Message)
    $rc = 1
} finally {
    New-Item -ItemType File -Path $stop | Out-Null
    Wait-Job $job -Timeout 30 | Out-Null
    Write-Host ("poller job state at the end: " + $job.State)
    Receive-Job $job
    Remove-Job $job -Force -ErrorAction SilentlyContinue
    Remove-Item $stop, $ready -ErrorAction SilentlyContinue
}

$lines = @(Get-Content -LiteralPath $Log -Encoding UTF8 | Where-Object { $_ -and $_ -notmatch 'POLL_STOP' })
$distinct = @($lines | ForEach-Object { ($_ -split ',', 3)[1] } | Select-Object -Unique)
Write-Host ("focus log {0}: {1} line(s), {2} distinct foreground window(s), command took {3:N1} s, rc={4}" -f `
    $Log, $lines.Count, $distinct.Count, ((Get-Date) - $t0).TotalSeconds, $rc)
$lines | ForEach-Object { Write-Host ("  " + $_) }
exit $rc

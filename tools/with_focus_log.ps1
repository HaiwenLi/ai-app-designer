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

$Log = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Log)
$Command = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Command)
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
            if ($first -or ($h -ne $prev)) {
                $sb = [Text.StringBuilder]::new(1024)
                [void][H2mForeground]::GetWindowTextW($h, $sb, 1024)
                $procId = [uint32]0
                [void][H2mForeground]::GetWindowThreadProcessId($h, [ref]$procId)
                $pn = ''
                try { $pn = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { $pn = '?' }
                # A title with a newline would start a second CSV row inside the quoted
                # field and tear the log apart; fold it into a space first.
                $title = ($sb.ToString() -replace '[\r\n]+', ' ') -replace '"', '""'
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

# The timing anchor exists from the start: a readiness failure reaches the post-finally
# summary too, and a summary on an unset $t0 is a second error nobody asked for. The
# post-readiness reset below re-anchors it so the measured duration is the command's own.
$t0 = Get-Date
$rc = 0
try {
    # the command is released only when the poller has logged its first line. The wait sits
    # INSIDE the try so a timeout still runs the finally - the poller job is stopped and
    # drained and the flag files are removed instead of leaking. A poller job that died or
    # finished without writing its ready flag fails fast: waiting out the whole budget for
    # a job that can never become ready serves nothing.
    $deadline = (Get-Date).AddSeconds($ReadyTimeoutSec)
    while (-not (Test-Path -LiteralPath $ready)) {
        if ($job.State -in 'Failed', 'Stopped', 'Completed') {
            throw "the focus poller stopped unexpectedly ($($job.State)); nothing was run"
        }
        if ((Get-Date) -gt $deadline) {
            New-Item -ItemType File -Path $stop | Out-Null
            throw "the focus poller did not become ready within $ReadyTimeoutSec s; nothing was run"
        }
        Start-Sleep -Milliseconds 50
    }
    Start-Sleep -Milliseconds 300
    $t0 = Get-Date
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
        if (($tokens[$i] -notmatch '^-[\d.]') -and ($tokens[$i] -match '^-([A-Za-z_][\w-]*)(?::(.*))?$')) {
            $key = $Matches[1]
            if ($null -ne $Matches[2]) {
                $rawVal = $Matches[2]
                if ($rawVal -ieq '$true' -or $rawVal -ieq 'true') { $named[$key] = $true }
                elseif ($rawVal -ieq '$false' -or $rawVal -ieq 'false') { $named[$key] = $false }
                else { $named[$key] = $rawVal }
            } elseif ($i + 1 -lt $tokens.Count -and ($tokens[$i + 1] -notmatch '^-[A-Za-z_][\w-]*(?::.*)?$')) {
                $named[$key] = $tokens[$i + 1]
                $i++
            } else {
                $named[$key] = $true
            }
        } else {
            $positional += $tokens[$i]
        }
    }
    # A native command answers through $LASTEXITCODE; a command that never ran one - a
    # cmdlet or script only - leaves it stale or null, and a stale code from an earlier
    # step must not pose as this command's exit code.
    $global:LASTEXITCODE = 0
    & $Command @named @positional
    $rc = if ($null -eq $LASTEXITCODE) { 0 } else { $LASTEXITCODE }
} catch {
    Write-Host ("COMMAND FAILED: " + $_.Exception.Message)
    $rc = 1
} finally {
    # -Force: the timeout path may already have raised the stop flag, and a second New-Item
    # must not throw its way out of this finally - the job below still needs stopping.
    New-Item -ItemType File -Path $stop -Force | Out-Null
    Wait-Job $job -Timeout 30 | Out-Null
    Write-Host ("poller job state at the end: " + $job.State)
    Receive-Job $job -ErrorAction Continue
    Remove-Job $job -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $stop, $ready -ErrorAction SilentlyContinue
}

$lines = if (Test-Path -LiteralPath $Log) { @(Get-Content -LiteralPath $Log -Encoding UTF8 | Where-Object { $_ -and $_ -notmatch 'POLL_STOP' }) } else { @() }
$distinct = @($lines | ForEach-Object { ($_ -split ',', 3)[1] } | Select-Object -Unique)
Write-Host ("focus log {0}: {1} line(s), {2} distinct foreground window(s), command took {3:N1} s, rc={4}" -f `
    $Log, $lines.Count, $distinct.Count, ((Get-Date) - $t0).TotalSeconds, $rc)
$lines | ForEach-Object { Write-Host ("  " + $_) }
exit $rc

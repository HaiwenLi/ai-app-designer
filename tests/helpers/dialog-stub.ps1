# A test stand-in for dialog.ps1 (Task 38's review round): the server starts it the way it
# starts the real script - Windows PowerShell, the console hidden, the mode as the first
# argument - and it writes the path the environment variable names to stdout, as the native
# dialog would answer one. It never shows anything; with the variable unset it writes nothing,
# the way a cancelled dialog does. The import mode (Task 10) answers the import variable alone.
param([string]$Mode = 'open')
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if ($Mode -eq 'import') {
    if ($env:DESIGNER_DIALOG_STUB_IMPORT_PATH) {
        [Console]::Out.Write($env:DESIGNER_DIALOG_STUB_IMPORT_PATH)
    }
} elseif ($env:DESIGNER_DIALOG_STUB_PATH) {
    [Console]::Out.Write($env:DESIGNER_DIALOG_STUB_PATH)
}

# Runs only when the page asks: a POST /api/dialog after the owner clicked 打开, or - with the
# argument 'save' (Task 38) - the save-mode ask the New flow takes after 新建空白应用. It shows
# the native dialog and writes the chosen path to stdout in UTF-8, nothing when cancelled. It is
# a window: a test never starts it; the server starts it through Windows PowerShell, found from
# %SystemRoot%, with the console window hidden.
param([string]$Mode = 'open')
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if ($Mode -eq 'save') {
    # New only ever creates a file: the overwrite prompt stays as the native first ask, and the
    # tool refuses an existing answer at the writer.
    $dialog = New-Object System.Windows.Forms.SaveFileDialog
    $dialog.Title = '新建空白应用'
    $dialog.Filter = 'MATLAB app (*.m)|*.m'
    $dialog.OverwritePrompt = $true
} else {
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = '打开 App'
    $dialog.Filter = 'MATLAB app (*.m)|*.m'
    $dialog.CheckFileExists = $true
    $dialog.Multiselect = $false
}

if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.Write($dialog.FileName)
}
$dialog.Dispose()

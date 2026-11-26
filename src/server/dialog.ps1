# Runs only when the page asks: a POST /api/dialog after the owner clicked 打开. It shows the
# native Open dialog and writes the chosen path to stdout in UTF-8, nothing when cancelled. It is a
# window: a test never starts it; the server starts it through Windows PowerShell, found from
# %SystemRoot%, with the console window hidden.
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = '打开 App'
$dialog.Filter = 'MATLAB app (*.m)|*.m'
$dialog.CheckFileExists = $true
$dialog.Multiselect = $false

if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.Write($dialog.FileName)
}
$dialog.Dispose()

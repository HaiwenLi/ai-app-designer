# AI App Designer

The owner writes MATLAB apps as code, in the shape App Designer exports - a `uifigure` and `ui*`
components in a plain `.m` file - and a model produces the first version of a UI, whose layout he
then adjusts by hand. This tool is that hand work: the owner opens an app `.m` file in a browser
tab, arranges its controls on a canvas, and saves the same plain `.m` file. MATLAB is not started
by the tool at all, so nothing ever steals the window focus.

## Running

`designer.cmd App.m` starts the local server and opens the designer page in a browser tab with that
app already loaded. Without a file, `designer.cmd` opens the page with no file; the 打开 button is
drawn and does nothing in this slice, so the file argument is the way to open one.

## What this slice does not do

打开 from the page (the button is drawn and does nothing yet); the controls a grid places are listed
in the component tree and not drawn on the canvas; a callback cannot be added; there is no undo or
redo, no inspector, no resize handles, no multi-select, no zoom and no arrow keys; there is no
reload after the file is edited outside the page; and the four fields of the position in the status
bar cannot be typed in.

## Tests

`test.cmd` runs the whole suite with the Node test runner and fails when a `MATLAB.exe` or
`MATLABWindow.exe` process appeared while the suite ran. Tests that need the owner's real apps
reach them only through `tests/helpers/env.mjs`, which reads one of two variables, `OTF_APP_FILE`
and `IDT_APP_FILE`: set them in the shell, or in a `local.env` file at the root of the repository,
one `NAME=value` line each. Such a test works on a copy of the app in a temporary folder and never
touches the original.

## Rules

- MATLAB is never started, and no window is ever opened: the browser-driven tests run a headless
  browser, and every process that a test or the runner spawns starts hidden.
- The guard test `tests/guard/noTrace.test.mjs` runs with the suite and fails when any file that
  git would take holds a path or a name of this machine.
- Nothing that names the machine goes into the repository: no absolute path, no account name, no
  host name - in code, in comments, in documents and in commit messages.

## Design and plan

The design spec and the delivery plan live under `docs/`, which git does not take.

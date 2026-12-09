# AI App Designer

The owner writes MATLAB apps as code, in the shape App Designer exports - a `uifigure` and `ui*`
components in a plain `.m` file - and a model produces the first version of a UI, whose layout he
then adjusts by hand. This tool is that hand work: the owner opens an app `.m` file in a browser
tab, arranges its controls on a canvas, and saves the same plain `.m` file. MATLAB is not started
by the tool at all, so nothing ever steals the window focus.

## Running

`designer.cmd App.m` starts the local server and opens the designer page in a browser tab with that
app already loaded. Without a file, `designer.cmd` opens the page with no file; the empty state's
打开 button asks the server for the native open dialog, and the files opened earlier in the session
stand in the same box, one click each. An app larger than the canvas opens at the largest zoom step
that fits it.

## Assumed versions

Node 24 or newer (the suite is `test.cmd` on the built-in node test runner; the repository takes
no dependencies and keeps no lockfile). Microsoft Edge for the browser-driven tests and for the
mock import's measurer, found by path lookup at run time on whatever machine runs it - the
measurer compensates the spawn chrome and throws loudly, with the asked and kept numbers, when
the layout viewport is not the one it compensated for; a foreign browser or a differently
chromed Edge refuses the import BY DESIGN (the loud failure is the specification).

## What this version does and does not do

Delivered: opening a file from the page (the empty state's 打开 and the recent files of the
session), the property inspector with typed X/Y/width/height, adding a callback, the diagnostics
list (aggregated, capped at five), reload with the edits reapplied, the journal across a page
reopen, undo and redo, zoom, rulers, all 26 kinds of the palette drawn on the canvas, grids
solved and their controls drawn, deleting, renaming, reparenting, and reordering a control, a
grid child's Layout rows and columns edited in place, the local containers createComponents
builds (their synthetic $ names, their grids' sizes, and their literal property edits), placing
a control - a click on the palette arms a placeable kind, a click or a drop on the
canvas places it, and the draft is one pending operation that every later edit folds into, until
the first save inserts its declaration and its creation block through the one save path -
starting a blank app with a figure only (from the empty state's 新建空白应用 or the toolbar's 新建),
importing annotated HTML mocks via headless Edge (导入 mock), anonymous controls and supported
factory-helper subtrees, and the golden-image look.

Not delivered: running the app, or showing what MATLAB really draws, for the canvas is the
tool's own drawing of the file; callback bodies, or any code; `.mlapp` files, menus, toolbars,
dialog figures, and apps that are plain `handle` classes; any MATLAB release other than R2021b;
and a way for a model to give layout commands.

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

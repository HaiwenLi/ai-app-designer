# Invariants — ai-app-designer

The registry form: rule -> all sites (SYMBOL NAMES, never line numbers - line numbers
drift, and a drifted citation once cost a full re-litigation round) -> pin. When
touching a listed site, re-read the whole rule's sites; when ADDING a new site of a
listed concept, grep all sibling sites and diff contracts before writing (the Nth-site
rule: drift enters exactly at that moment, historically even when every earlier site is
correct).

Landed 2026-12-01 from the review cycle (the cursor loop, the methodology re-review,
the fix round, the bounded review round). The loop is closed; re-enter on the triggers
at the bottom.

## 1. The pixel-container rule

A container that positions children by pixels is a uipanel, a tab, or the app root -
never a button group, a tab group, a grid. A walk that passes a group answers the
container around it.

- Sites: `parentUnderPointer` (src/core/place.mjs), `pixelAbove` (src/web/gestures.mjs),
  `makeReparentControl` (src/core/makeOp.mjs), `addControlParentProblem` and
  `reparentParentProblem` (src/core/place.mjs), and - since the G2C2 slice (2026-12-04) -
  `foldReparentIntoDraft` (src/web/sessionOps.mjs), whose parent re-expression refuses a
  drawable-less parent with the planner's sentence instead of a silent [0, 0] origin.
- Re-read 2026-12-01 for local containers. Those five sites are unchanged. A synthetic
  name is a pixel container only when its type is a uipanel or a uitab; a grid, a button
  group, and a tab group are still walked past. `addControlParentProblem` and
  `reparentParentProblem` still recognize only an `app.<Name>` creation, so a synthetic
  parent does not become legal there. The refusal lives in the Task 5 guards.
- Pins: tests/core/parentTabChain.test.mjs, tests/core/place.test.mjs,
  tests/e2e/dragReparent.test.mjs, tests/e2e/dragNoReparent.test.mjs,
  tests/e2e/dragSubtree.test.mjs.

## 2. The drag-release rule (design 7.8 and 9.7)

A release over the dragged control's own subtree of the rows the press caught is a
move within the parent it already has; a drop on a different pixel container is the
reparent; a drop anywhere else moves as today; a zero delta changes nothing.

- Sites: `endDrag` and `chainHolds` (src/web/gestures.mjs).
- Pins: tests/e2e/dragSubtree.test.mjs, tests/e2e/structure.test.mjs (the
  coordinator-adjudicated flip of the old cycle-refusal pin, disclosed in its comment),
  tests/e2e/move.test.mjs.

## 3. The parent-field vocabulary

`parseComponents` answers '' for the figure, the figure's name for a child of the figure,
and the container's name for anyone else. A container built from a local variable is
named `$` plus that variable, and `$2`, `$3`, and so on after the variable when that
variable is assigned again. A parent may be that synthetic name.
The parse never answers '$root'.

`autoPlaced` is a derived flag on a control, in the same family as the synthetic
parent name. `parseComponents` sets it true only when both file facts hold: the
control's parent is a `uigridlayout` that the model contains, a synthetic name
included, and the file assigns that control no `Layout.Row` line and no
`Layout.Column` line, literal or not. The model does not store the cell.
`autoCellsOf` computes the cell when a layout is built, and nothing writes it
back onto the control.

- Sites: `parseComponents` (src/core/parseComponents.mjs); the normalizers that rely on
  it: `endDrag` and `pixelAbove` (src/web/gestures.mjs), `parentUnderPointer`,
  `addControlLines`, and `rebasedPosition`'s isRoot (src/core/place.mjs), the reorder and
  reparent cases of `applyOps` (src/core/applyOps.mjs), `intendedModel`
  (src/core/validateSave.mjs), and `autoCellsOf` (src/web/sessionLayout.mjs).
- Pins: tests/core/parentVocabulary.test.mjs, tests/core/geminiRound5.test.mjs
  (replay root normalization and autoPlaced reparent projection),
  tests/core/geminiConvergence.test.mjs (`addControlLines` `$root` normalization).

## 4. The planning-model rule

Operations are planned on opened.model - except a control a pending rename renamed,
which plans on the renames-only replay (the new name on the opened file's line numbers)
- and every operation is replayed on opened.model, never on current().

- Sites: `modelForPlanning` (src/web/sessionOps.mjs), `current()` (src/web/session.mjs),
  `applyOne`, `applyRenameControl`, `valueBefore` (src/web/sessionOps.mjs).
- Pins: tests/web/planningCoordinates.test.mjs, tests/web/sessionRenameEdit.test.mjs,
  tests/web/geminiRound5.test.mjs (same-key replacement and rename-cycle ordering).
- Re-read 2026-12-01 for local containers. The five sites are unchanged. A synthetic
  name cannot be renamed, so the renames-only replay never has to plan one. A
  `setProperty` on a synthetic name is planned on opened.model, and `current()` replays
  it.
- Known boundary (recorded, the owner's call whether to change): the structural
  planners `applyDeleteControl`, `applyReparentControl`, `applyReorderControl` stay on
  opened.model, so after a pending rename a structural op on the new name refuses with
  the generic no-such-control word. The refusal is safe; the replay-check would skip the
  op anyway.

## 5. The literal round-trip rule

`stripQuotes` unwraps exactly one wrapping pair - of either quote kind, `'` or `"` -
then de-doubles per that kind; `quoteMatlab` doubles and wraps with the same delimiter
the value came wrapped in; the literals '''' (one quote character) and '''hello' (a quote
then hello) round-trip through the pair, and the double-quoted literals do too; `literalInfo` is strict (text after the string is not a
literal).

- Sites: `stripQuotes`, `quoteMatlab`, `matlabTextFor`, `displayValue` (and
  `enumEditor`, which hand-wraps - latent only while enum words are identifiers)
  (src/web/inspector.mjs), `literalInfo` (src/core/literalInfo.mjs), `generateApp`
  (src/core/mockImport.mjs), `serializeModel` (src/core/serializeModel.mjs).
- Pins: tests/web/inspectorQuoteRoundTrip.test.mjs, tests/e2e/inspectorQuotes.test.mjs,
  the corpus golden (tests/e2e/import.test.mjs against
  tests/fixtures/import-mock/expected.m).

## 6. The rename rewrite rule

A declaration line takes the name at the start of its code part alone; the class token
in the typed column and in a comment keeps its own identifier; a bare old name in a
trailing comment keeps the old name (D3, the binding comments' rule); the block's lines
take the app.New token; a rename moves no line.

- Sites: `spansInLines` (src/core/opsSpans.mjs), `codePartOf` and - since the G2C2 slice
  (2026-12-04, the string-aware scope) - `codeOutsideStrings` and `replaceInCode`
  (src/core/matlabLex.mjs), `declarationPattern` and `appPattern` (src/core/applyOps.mjs),
  `makeRenameControl` (src/core/makeOp.mjs), `renameAppTokens` (src/web/sessionValues.mjs).
- Pins: tests/core/opsRename.test.mjs, tests/core/opsRenameClassToken.test.mjs,
  tests/core/opsRenameStrings.test.mjs.

## 7. The one-announcement rule

One applyEdits call is one step of the history and one announcement; a structural op
clears the history (Revert is the undo).

- Sites: `applyEdits`, `pushStep`, `applyStep` (src/web/session.mjs and
  src/web/sessionOps.mjs), the structural clears: `applyRenameControl`,
  `applyDeleteControl`, `applyReparentControl`, `applyReorderControl`, `cancelDraftOf`,
  `foldReparentIntoDraft` (src/web/sessionOps.mjs).
- Pins: tests/web/session.test.mjs, tests/web/structural.test.mjs,
  tests/web/geminiRound5.test.mjs (journal structural records clear history).

## 8. The save serialization rule

The sha check, the replace and the entry update are one per-path critical section; the
loser of an overlapping save answers FileChanged; the GET route refreshes an entry
outside the section (pre-existing, backstopped by the disk compare inside every save).

- Sites: `register`, `refreshEntry`, `routeFileSave`, and `routeFileGet`
  (src/server/server.mjs), `saveAppFile` (src/server/save.mjs).
- Pins: tests/server/saveRace.test.mjs, tests/server/saveConcurrency.test.mjs,
  tests/server/saveAppFile.test.mjs, tests/e2e/geminiRound5.test.mjs
  (save/open generation cannot clear another file's journal).

## 9. The boot-token rule

The launcher hands the token in the fragment once; the page stores the pair in
sessionStorage and strips the fragment after the first load; the harness takes the pair
from its own launch record, never from the page's hash.

- Sites: the boot (src/web/app.mjs), `src/launch.mjs`, `tests/helpers/tool.mjs`, the reopen
  sites (tests/e2e/open, blank, look, speed, journal .test.mjs).
- Pins: the launcher-fragment pin in tests/e2e/open.test.mjs,
  tests/server/launch.test.mjs.

## 10. W15 - noTrace

No machine paths, no account names, in any file git would take.

- Site: the guard (tests/guard/noTrace.test.mjs).
- Pin: itself (it runs with the suite).

## Re-entry triggers (the loop is closed)

Suspicious behavior in real use; before a large refactor; when a new slice touches a
listed concept's sites. Not a standing loop - returns diminished to zero over two
rounds in the comparable cycle.

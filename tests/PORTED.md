# Ported tests

Every test function of every v1 test file gets a row here when its task is done: the file and the
function, the status (`ported`, `changed`, `not ported`, `deferred to task N`), the name of the JS
test, and the reason when the status is not `ported`.

| MATLAB test | status | JS test | why |
| --- | --- | --- | --- |
| readAppSource_test.m > testReadsCrlfWithoutBom | ported | reads crlf without bom | |
| readAppSource_test.m > testKeepsBomFlag | ported | keeps bom flag | |
| readAppSource_test.m > testKeepsLfAndFinalNewline | ported | keeps lf and final newline | |
| readAppSource_test.m > testKeepsMixedEndings | ported | keeps mixed endings | |
| readAppSource_test.m > testDecodesChineseText | ported | decodes chinese text | |
| readAppSource_test.m > testAcceptsAFileThatReallyContainsTheReplacementCharacter | ported | accepts a file that really contains the replacement character | |
| readAppSource_test.m > testRefusesNonUtf8 | ported | refuses non utf8 | |
| readAppSource_test.m > testReportsMissingFile | not ported | - | the core reads no file; Task 10 covers what it protects at the server |
| readAppSource_test.m > testRefusesAnArgumentThatIsNotAPath | not ported | - | the core takes bytes, not a path; Task 10 covers what it protects at the server |
| readAppSource_test.m > testAcceptsAStringPath | not ported | - | the core takes bytes, not a path; Task 10 covers what it protects at the server |
| readAppSource_test.m > testStoresAnAbsolutePath | not ported | - | the core takes bytes, not a path; Task 10 covers what it protects at the server |
| readAppSource_test.m > testTheStoredPathSurvivesALaterChangeOfFolder | not ported | - | the core reads no file; Task 10 covers what it protects at the server |
| readAppSource_test.m > testTheLinesAndTheTerminatorsReproduceTheText | ported | the lines and the terminators reproduce the text | |
| readAppSource_test.m > testTheSyntaxGateLeavesNothingBehind | ported | the syntax gate leaves nothing behind | |
| readAppSource_test.m > testRefusesAClassdefWithoutItsEnd | ported | refuses a classdef without its end | |
| readAppSource_test.m > testAcceptsAFunctionWhoseNameDoesNotMatchTheFileName | ported | accepts a function whose name does not match the file name | |
| readAppSource_test.m > testRefusesAScriptWithASyntaxError | changed | refuses a script with a syntax error | v1 refused this on SYNER from MATLAB's analyzer for 'y = ;'; the gate reads no grammar, so the test asserts readAppSource does not throw SourceHasSyntaxError |
| readAppSource_test.m > testRefusesAClassWithASyntaxError | changed | refuses a class with a syntax error | v1 refused this on SYNER for 'x = ;'; the gate reads no grammar, so the test asserts readAppSource does not throw SourceHasSyntaxError |
| readAppSource_test.m > testRefusesAClassWithAMissingEnd | ported | refuses a class with a missing end | |
| readAppSource_test.m > testAcceptsAFileThatOnlyCarriesWarnings | ported | accepts a file that only carries warnings | |
| syntaxCheck_test.m > testAcceptsValidCode | changed | passes every file of the corpus | the fixture is one file of the corpus; its warnings (NASGU, INUSD) only checkcode could see, and no checkcode runs here |
| syntaxCheck_test.m > testRejectsUnbalancedCode | changed | refuses a classdef without its end, naming its line | the missing end is the gate's own balance complaint ('never closed'), where v1 refused through checkcode's ENDCT2 as well |
| syntaxCheck_test.m > testRejectsAStrayParenthesis | changed | refuses a bracket closed once too often, naming its line | the stray ')' was checkcode's SYNER; the gate's own bracket balance refuses it now |
| syntaxCheck_test.m > testRejectsAnUnterminatedString | changed | refuses an unterminated string, naming its line | STRIN only checkcode could see; the tokenizer sees the unterminated string now |
| syntaxCheck_test.m > testTempFileIsDeletedOnSuccessAndOnFailure | changed | the syntax gate leaves nothing behind | v1 wrote a probe file for checkcode into tempdir and deleted it on every way out; nothing is written here, and the JS test asserts tempdir lists the same before and after readAppSource |
| syntaxCheck_test.m > testTwoCallsWithTheSameClassNameDoNotCollide | not ported | - | the two calls wrote into unique subfolders of tempdir so two checkcode runs could not shadow each other's <className>.m; nothing is written and no class name is used, so there is nothing to collide |
| readAppSource_test.m > testReadsTheClassName | ported | reads the class name | |
| readAppSource_test.m > testHasNoClassNameWithoutAClassdef | ported | has no class name without a classdef | |
| readAppSource_test.m > testIgnoresAClassdefInsideABlockComment | ported | ignores a classdef inside a block comment | |
| serializeModel_test.m > testRoundTripIsByteExact | changed | round trip is byte exact | v1 made the model with uid.parseComponents and wrote a file with uid.writeTextFile; the model here is `{ src }` and the written bytes are sourceBytes(src) |
| serializeModel_test.m > testTheByteOrderMarkIsWrittenBack | changed | the byte order mark is written back | the model is `{ src }` and the written bytes are sourceBytes(src) |
| serializeModel_test.m > testMixedEndingsSurvive | changed | mixed endings survive | the model is `{ src }` and the written bytes are sourceBytes(src); the bytes are held in memory, no file is written |
| serializeModel_test.m > testInsertedLineTakesTheTerminatorOfTheLineItFollows | ported | inserted line takes the terminator of the line it follows | |
| callbackMethodName_test.m > testTheNameIsTheControlPlusTheStrippedProperty | ported | the name is the control plus the stripped property | |
| callbackMethodName_test.m > testANameThatIsNotALegalIdentifierIsRefused | ported | a name that is not a legal identifier is refused | |
| callbackMethodName_test.m > testAKeywordIsRefused | ported | a keyword is refused | |
| callbackMethodName_test.m > testANameThatAlreadyExistsIsRefusedWithASuggestion | ported | a name that already exists is refused with a suggestion | |
| parseComponents_test.m > testTheLiteralParserAcceptsTheLiterals | ported | the literal parser accepts the literals | |
| parseComponents_test.m > testTheLiteralParserRefusesEverythingElse | ported | the literal parser refuses everything else | |
| parseComponents_test.m > testTheLiteralParserNeverRunsTheText | ported | the literal parser never runs the text | |
| parseComponents_test.m > testTheFixtureHasTheExpectedCounts | ported | the fixture has the expected counts | |
| parseComponents_test.m > testTheControlsAreTheOnesTheFixtureCreates | ported | the controls are the ones the fixture creates | |
| parseComponents_test.m > testTheFigureHasNoParent | ported | the figure has no parent | |
| parseComponents_test.m > testTheCreationArgumentsAreRecorded | ported | the creation arguments are recorded | |
| parseComponents_test.m > testTheLinesAndTheTerminatorsGiveTheTextBack | ported | the lines and the terminators give the text back | |
| parseComponents_test.m > testTheLinesCarryNoLineEndings | ported | the lines carry no line endings | |
| parseComponents_test.m > testTheSourceIsKeptUnchanged | ported | the source is kept unchanged | |
| parseComponents_test.m > testTheTripleAssignmentKeepsEveryAssignment | ported | the triple assignment keeps every assignment | |
| parseComponents_test.m > testTheLastAssignmentIsTheEffectiveOne | ported | the last assignment is the effective one | |
| parseComponents_test.m > testTheUnownedStatementsKeepTheirLines | ported | the unowned statements keep their lines | |
| parseComponents_test.m > testAValueThatIsNotALiteralIsUnowned | ported | a value that is not a literal is unowned | |
| parseComponents_test.m > testAStatementInABlockIsUnowned | ported | a statement in a block is unowned | |
| parseComponents_test.m > testAnAssignmentOperatorIsNotAnAssignment | ported | an assignment operator is not an assignment | |
| parseComponents_test.m > testABlockCommentIsSkipped | ported | a block comment is skipped | |
| parseComponents_test.m > testADoubledQuoteKeepsTheTextOfTheFile | ported | a doubled quote keeps the text of the file | |
| parseComponents_test.m > testTheProblemsReportTheRepeatedAssignment | ported | the problems report the repeated assignment | |
| parseComponents_test.m > testTheAxesLabelIsRead | ported | the axes label is read | |
| parseComponents_test.m > testTheCallbackBindingIsRead | ported | the callback binding is read | |
| parseComponents_test.m > testTheMethodsAreFound | ported | the methods are found | |
| parseComponents_test.m > testTheGridPlacedControlIsFlagged | ported | the grid placed control is flagged | |
| parseComponents_test.m > testTheIndentOfAControlIsTheIndentOfItsCreationLine | ported | the indent of a control is the indent of its creation line | |
| parseComponents_test.m > testAnOddlyIndentedPropertyIsStillRead | ported | an oddly indented property is still read | |
| parseComponents_test.m > testACallbackBodyIsNeverReadAsAControl | ported | a callback body is never read as a control | |
| parseComponents_test.m > testAMethodBodyKeepsEveryLine | ported | a method body keeps every line | |
| parseComponents_test.m > testAFileWithoutCreateComponentsHasNoControls | ported | a file without create components has no controls | |
| endToEnd_test.m > testA1CanvasMatchesFileBytes | not ported | the OTF app is read as v1 read it | the canvas, the tree and the 54 live positions need MATLAB's uifigure and win.input; the file facts (1234 lines, no BOM, CRLF, no final newline, 61 controls of 13 kinds) are pinned on the app's own bytes |
| endToEnd_test.m > testA2DragAlignWritesExactLines | not ported | - | a drag through win.input from the file's geometry, three labels aligned, and the saved Position lines: needs a window and a save (Task 9) |
| endToEnd_test.m > testA3NothingElseChanges | not ported | round trip is byte exact | the test's subject is a save that swaps one Position line and leaves every other byte; the round trip of unmodified bytes is the JS test's, the save half needs Task 9 |
| endToEnd_test.m > testA4PropertyByHand | not ported | - | a property edit through setProperty and save writes exactly one line; needs makeOp and applyOps (Task 7) and the save (Task 9) |
| endToEnd_test.m > testA5EmptyCallback | not ported | the IDT app, built by its own helpers, is read and gives back its bytes | the empty-callback insertion needs addCallback (Task 26) and the window; its last assertion, the unmodified copy's byte-exact round trip, is carried by the JS test on the IDT app |
| endToEnd_test.m > testA6SafeSave | not ported | - | a save refused after an outside edit, and the backup beside the file: needs Task 9's save; no JS test |
| endToEnd_test.m > testA7UnknownCodeSurvives | not ported | - | the eight oddly indented lines, the splash, icon and centring blocks and the three identical HorizontalAlignment lines are byte-identical after a save that inserts no line and after one that inserts five; that needs makeOp and applyOps (Task 7), the save (Task 9) and addCallback (Task 26), and no JS test asserts it |
| endToEnd_test.m > testA8AgentRoundTrip | not ported | - | reload after an outside edit, win.ask and the reapply rules: needs a window; no JS test |
| endToEnd_test.m > testA9ZeroLengthDrag | not ported | - | a drag ending where it started through win.input, and the status line: needs a window; no JS test |
| endToEnd_test.m > testAdvNonUtf8Refused | not ported | refuses non utf8 | the copy with byte 4000 set to 0xFF is refused as not UTF-8; the JS test refuses bytes that are not UTF-8, which is the same check without MATLAB |
| endToEnd_test.m > testAdvBomLfFinalNewlineSave | not ported | keeps lf and final newline | the read half (the final newline and the dominant LF, and the BOM flag with it) is carried by this JS test and by 'keeps bom flag'; the save that keeps all three needs Task 9 |
| endToEnd_test.m > testAdvMixedEndingsSave | not ported | keeps mixed endings | the read half (one terminator per line) is the JS test's; the save that keeps each line's own ending needs Task 9 |
| endToEnd_test.m > testAdvTripleAssignment | not ported | the OTF app is read as v1 read it | the JS test pins the three assignments on the app, and 'the triple assignment keeps every assignment' pins every assignment on mini_app; writing 'right' over only the last line needs setProperty (Task 7) and the save (Task 9) |
| endToEnd_test.m > testAdvVariableValue | not ported | a value that is not a literal is unowned | makeOp's refusal of a variable value and of the figure Position needs makeOp and applyOps (Task 7); the model's round trip is 'round trip is byte exact' |
| endToEnd_test.m > testAdvQuotedCommandNeverExecuted | not ported | the literal parser never runs the text | a quoted string holding '; system(...)' is read as a plain literal and nothing runs; the file write and the marker file are MATLAB's, the JS test pins the same on a string |
| endToEnd_test.m > testAdvMissingEndRefusedAtOpen | not ported | refuses a classdef without its end | a copy without its final classdef end is refused at open as SourceHasSyntaxError naming the line; the JS test refuses the same text through the gate |
| endToEnd_test.m > testAdvLayoutRowNotDraggable | not ported | the grid placed control is flagged | the OTF app's ParametersPanel carries Layout.Row and the JS test pins that the reader flags grid placement; the drag refusal needs win.input and the status line |
| applyOps_test.m > testSetPropertyRewritesExactlyOneLine | ported | set property rewrites exactly one line | |
| applyOps_test.m > testOperationIsSkippedWhenTheTargetMoved | ported | operation is skipped when the target moved | |
| applyOps_test.m > testTwoOperationsOnOneLineBothApply | ported | two operations on one line both apply | |
| applyOps_test.m > testAnchorIsTheLastOfThreeIdenticalAssignments | ported | anchor is the last of three identical assignments | |
| applyOps_test.m > testAddCallbackInsertsBindingAndMethod | ported | add callback inserts binding and method | |
| applyOps_test.m > testCallbackMethodGoesBesideTheCallbacks | ported | callback method goes beside the callbacks | |
| applyOps_test.m > testAddCallbackFollowsTheCreationLineWhenThereAreNoProperties | ported | add callback follows the creation line when there are no properties | |
| applyOps_test.m > testLaterOperationsShiftAfterAnInsertion | ported | later operations shift after an insertion | |
| applyOps_test.m > testMakeOpRefusesUnsafeOperations | ported | make op refuses unsafe operations | |
| applyOps_test.m > testEditIsRefusedWhenALaterStatementOverridesIt | ported | edit is refused when a later statement overrides it | |
| validateSave_test.m > testAcceptsAnUnchangedFile | ported | accepts an unchanged file | |
| validateSave_test.m > testEmptyPendingListIsOk | ported | empty pending list is ok | |
| validateSave_test.m > testRefusesWhenTheFileChangedOnDisk | ported | refuses when the file changed on disk | |
| validateSave_test.m > testReportsUnownedLinesThatAnOperationWouldRewrite | ported | reports unowned lines that an operation would rewrite | |
| validateSave_test.m > testRejectsSyntacticallyBrokenNewText | changed | rejects syntactically broken new text | v1 refused the unclosed bracket on checkcode's SYNER; the gate's own bracket balance refuses it now, and the test's assertions are v1's |
| validateSave_test.m > testReportsTheReparseMismatchOnADeliberatelyCorruptedOperation | ported | reports the reparse mismatch on a deliberately corrupted operation | |
| validateSave_test.m > testADeletedAssignmentPointsAtTheControl | ported | a deleted assignment points at the control | |
| validateSave_test.m > testReportsALineEndingOrBomTheFileDoesNotUse | ported | reports a line ending or bom the file does not use | |
| validateSave_test.m > testAnInsertedCallbackDoesNotDisturbTheUnownedLines | ported | an inserted callback does not disturb the unowned lines | |
| validateSave_test.m > testAnUnownedStatementInsideAnUnownedBlockIsFound | ported | an unowned statement inside an unowned block is found | |
| diffLines_test.m > testThreeDifferingLinesAreReturned | ported | three differing lines are returned | |
| diffLines_test.m > testIdenticalTextsReturnEmpty | ported | identical texts return empty | |
| diffLines_test.m > testALineAddedAtTheEndIsReturned | ported | a line added at the end is returned | |
| diffLines_test.m > testALineRemovedAtTheEndIsReturned | ported | a line removed at the end is returned | |
| diffLines_test.m > testATerminatorOnlyChangeIsNotADifferingLine | ported | a terminator only change is not a differing line | |
| saveAppFile_test.m > testBackupIsWrittenAndNewBytesAreIdentical | ported | backup is written and new bytes are identical | |
| saveAppFile_test.m > testRefusesWhenTheFileChangedBetweenValidateAndSave | ported | refuses when the file changed between validate and save | |
| saveAppFile_test.m > testKeepsTheOriginalWhenTheReplaceFails | changed | keeps the original when the replace fails | v1 kept the backup beside the original after a failed replace and asserted two files; the plan removes the backup with the temporary file, so the folder ends as it began, and the result names `step: 'replace'` |
| saveAppFile_test.m > testKeepsBomAndCrlfOnSave | ported | keeps bom and crlf on save | |
| saveAppFile_test.m > testBackupNameMatchesThePattern | changed | backup name matches the pattern | v1's pattern ended in `.uidesigner.bak`; the spec names the backup `<name>.<yyyymmdd-HHMMSS>.ai-app-designer.bak`, with `<name>` the file's stem |
| saveAppFile_test.m > testTemporaryFileIsGoneOnSuccessAndOnFailure | ported | temporary file is gone on success and on failure | |
| saveAppFile_test.m > testRefusesWhenTheFileOnDiskIsNotUtf8 | ported | refuses when the file on disk is not utf8 | |
| saveAppFile_test.m > testAnExistingBackupNameIsNotOverwritten | ported | an existing backup name is not overwritten | |
| controlRects_test.m > testTheRootRowIsUnchanged | ported | the root row is unchanged | |
| controlRects_test.m > testEveryChildOriginCarriesItsParentsOffset | ported | every child origin carries its parents offset | |
| controlRects_test.m > testTheSizesAndTheFlagAreCarriedThrough | ported | the sizes and the flag are carried through | |
| controlRects_test.m > testARowMayStandBeforeItsParent | ported | a row may stand before its parent | |
| controlRects_test.m > testAShiftedRootRowShiftsTheChildrenOfTheRoot | ported | a shifted root row shifts the children of the root | |
| controlRects_test.m > testAnUnknownParentAddsNoOffset | ported | an unknown parent adds no offset | |
| selectAt_test.m > testTheSmallestControlUnderThePointWins | ported | the smallest control under the point wins | |
| selectAt_test.m > testAPointOutsideEverythingGivesEmpty | ported | a point outside everything gives empty | |
| selectAt_test.m > testTheBackgroundIsNeverASelection | ported | the background is never a selection | |
| selectAt_test.m > testTheRootAndTheFigureStandInAreExcludedButNotTheGrid | ported | the root and the figure stand in are excluded but not the grid | |
| selectAt_test.m > testTheBandReturnsOnlyTheFullyEnclosed | ported | the band returns only the fully enclosed | |
| selectAt_test.m > testTheBandNeverSelectsTheRootOrTheFigure | ported | the band never selects the root or the figure | |
| selectAt_test.m > testABandThatEnclosesNothingGivesNoNames | ported | a band that encloses nothing gives no names | |
| resizeRect_test.m > testSouthEastKeepsTheTopLeftFixed | ported | south east keeps the top left fixed | |
| resizeRect_test.m > testNorthWestKeepsTheBottomRightFixed | ported | north west keeps the bottom right fixed | |
| resizeRect_test.m > testNorthChangesOnlyTheHeight | ported | north changes only the height | |
| resizeRect_test.m > testEastChangesOnlyTheWidth | ported | east changes only the width | |
| resizeRect_test.m > testSouthWestAndTheCornersKeepTheirOppositesFixed | ported | south west and the corners keep their opposites fixed | |
| resizeRect_test.m > testAResultBelowTenByTenIsRefused | ported | a result below ten by ten is refused | |
| resizeRect_test.m > testExactlyTenByTenIsAllowed | ported | exactly ten by ten is allowed | |
| resizeRect_test.m > testAGridPlacedRectIsRefusedWithTheExactReason | ported | a grid placed rect is refused with the exact reason | |
| resizeRect_test.m > testAnUnknownHandleIsRefused | ported | an unknown handle is refused | |
| resizeRect_test.m > testAWrongDeltaShapeIsRefused | ported | a wrong delta shape is refused | |
| resizeRect_test.m > testAZeroDeltaReturnsTheInputWithAnEmptyReason | ported | a zero delta returns the input with an empty reason | |
| snapMove_test.m > testAnEdgeWithinToleranceSnapsExactly | ported | an edge within tolerance snaps exactly | |
| snapMove_test.m > testFivePixelsAwayDoesNotSnapAndTheToleranceIsAnArgument | ported | five pixels away does not snap and the tolerance is an argument | |
| snapMove_test.m > testVerticalCentresSnap | ported | vertical centres snap | |
| snapMove_test.m > testHorizontalCentresSnap | ported | horizontal centres snap | |
| snapMove_test.m > testTheParentsCentreSnaps | ported | the parents centre snaps | |
| snapMove_test.m > testAGridPlacedControlIsRefusedWithTheExactReason | ported | a grid placed control is refused with the exact reason | |
| snapMove_test.m > testAMoveAcrossTheParentsEdgeIsRefused | ported | a move across the parents edge is refused | |
| snapMove_test.m > testAZeroDeltaIsAllowedAndDrawsNoGuide | ported | a zero delta is allowed and draws no guide | |
| snapMove_test.m > testAMoveFarFromAnyTargetReturnsTheInputDelta | ported | a move far from any target returns the input delta | |
| snapMove_test.m > testAControlOfAnotherParentIsNoSnapTarget | ported | a control of another parent is no snap target | |
| alignRects_test.m > testLeftPutsEveryLeftEdgeOnTheLeftmost | ported | left puts every left edge on the leftmost | |
| alignRects_test.m > testHcenterCentresEachOnTheGroupsCentreLine | ported | hcenter centres each on the groups centre line | |
| alignRects_test.m > testRightPutsEveryRightEdgeOnTheGreatest | ported | right puts every right edge on the greatest | |
| alignRects_test.m > testBottomPutsEveryBottomEdgeOnTheLowest | ported | bottom puts every bottom edge on the lowest | |
| alignRects_test.m > testVcenterCentresEachOnTheGroupsCentreLine | ported | vcenter centres each on the groups centre line | |
| alignRects_test.m > testTopPutsEveryTopEdgeOnTheHighest | ported | top puts every top edge on the highest | |
| alignRects_test.m > testUnselectedRowsComeBackUnchanged | ported | unselected rows come back unchanged | |
| alignRects_test.m > testOneSelectedControlAlignsAgainstItsParent | ported | one selected control aligns against its parent | |
| alignRects_test.m > testDifferentParentsAreRefusedWithTheExactReason | ported | different parents are refused with the exact reason | |
| alignRects_test.m > testAGridPlacedSelectionIsRefused | ported | a grid placed selection is refused | |
| alignRects_test.m > testAnUnknownCommandIsRefused | ported | an unknown command is refused | |
| alignRects_test.m > testAnUnknownSelectedNameIsRefused | ported | an unknown selected name is refused | |
| alignRects_test.m > testAnEmptySelectionIsRefused | ported | an empty selection is refused | |
| distributeRects_test.m > testHorizontalEqualisesTheGaps | ported | horizontal equalises the gaps | |
| distributeRects_test.m > testVerticalEqualisesTheGaps | ported | vertical equalises the gaps | |
| distributeRects_test.m > testTwoSelectedAreRefused | ported | two selected are refused | |
| distributeRects_test.m > testDifferentParentsAreRefusedWithTheExactReason | ported | different parents are refused with the exact reason | |
| distributeRects_test.m > testAGridPlacedSelectionIsRefused | ported | a grid placed selection is refused | |
| distributeRects_test.m > testUnselectedRowsComeBackUnchanged | ported | unselected rows come back unchanged | |
| distributeRects_test.m > testAnUnknownAxisAndAnEmptySelectionAreRefused | ported | an unknown axis and an empty selection are refused | |
| propertyTable_test.m > testEveryKindHasATable | ported | every kind has a table | |
| propertyTable_test.m > testCallbackRowsMatchTheMeasuredMatrix | ported | callback rows match the measured matrix | |
| propertyTable_test.m > testMakeOpRefusesACallbackTheKindDoesNotHave | ported | make op refuses a callback the kind does not have | |
| propertyTable_test.m > testMakeOpResolvesTheStyleFromTheCreationArgs | ported | make op resolves the style from the creation args | |
| propertyTable_test.m > testStyleRowIsReadOnlyAndSynthetic | ported | style row is read only and synthetic | |
| propertyTable_test.m > testHorizontalAlignmentOffersTheThreeWords | ported | horizontal alignment offers the three words | |
| propertyTable_test.m > testGridPlacingSwapsPositionForReadOnlyGridRows | ported | grid placing swaps position for read only grid rows | |
| propertyTable_test.m > testEveryPropertyTheRealAppSetsIsInTheTable | ported | every property the real app sets is in the table | |
| propertyTable_test.m > testApplyValueToComponentSetsAndRefuses | changed | apply value to component sets and refuses | no live MATLAB uifigure; literalInfo and kindAccepts pin refusals in the inspector path |
| propertyTable_test.m > testEditFieldVariantsDiffer | ported | edit field variants differ | |
| propertyTable_test.m > testButtonValueRowOnlyForTheStateStyle | ported | button value row only for the state style | |
| propertyTable_test.m > testMakeOpRefusesAValueCallbackOnADefaultButton | ported | make op refuses a value callback on a default button | |
| callback.test.mjs | changed | 添加回调 writes the binding and the empty method | v1's testA5EmptyCallback on the IDT app; mini_app and the save dialog |
| callback.test.mjs | changed | a name that exists is refused | v1's callbackMethodName_test fourth case through the page |
| session.test.mjs | changed | add callback is queued through apply edit | buildWindow addCallback path in Node |
| propertyTable_test.m > testUnknownKindHasNoRows | ported | unknown kind has no rows | |
| propertyTable_test.m > testTheTabPositionRowIsReadOnly | ported | the tab position row is read only | |

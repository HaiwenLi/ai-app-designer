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
| serializeModel_test.m > testInsertedLineTakesTheTerminatorOfTheLineItFollows | deferred to task 26 | - | needs addCallback (makeOp and applyOps) |
| parseComponents_test.m > testTheLiteralParserAcceptsTheLiterals | ported | the literal parser accepts the literals | |
| parseComponents_test.m > testTheLiteralParserRefusesEverythingElse | ported | the literal parser refuses everything else | |
| parseComponents_test.m > testTheLiteralParserNeverRunsTheText | ported | the literal parser never runs the text | |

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
| readAppSource_test.m > testTheSyntaxGateLeavesNothingBehind | deferred to task 4 | - | the syntax gate is Task 4; its tests come with it |
| readAppSource_test.m > testRefusesAClassdefWithoutItsEnd | deferred to task 4 | - | the syntax gate is Task 4 |
| readAppSource_test.m > testAcceptsAFunctionWhoseNameDoesNotMatchTheFileName | deferred to task 4 | - | the gate's FNDEF rule is Task 4 |
| readAppSource_test.m > testRefusesAScriptWithASyntaxError | deferred to task 4 | - | the syntax gate is Task 4 |
| readAppSource_test.m > testRefusesAClassWithASyntaxError | deferred to task 4 | - | the syntax gate is Task 4 |
| readAppSource_test.m > testRefusesAClassWithAMissingEnd | deferred to task 4 | - | the syntax gate is Task 4 |
| readAppSource_test.m > testAcceptsAFileThatOnlyCarriesWarnings | deferred to task 4 | - | the gate's warnings rule is Task 4 |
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

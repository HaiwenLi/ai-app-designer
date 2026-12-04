// Task L5: the code part of a line is matlabLex's commentStart cut, shared by opsSpans and
// place. The D4 alignment: the old copies opened a string at ANY quote, so `x = a'; % don't`
// kept the comment inside the "code". Pinned at the direct-call level because the survey found
// the change unreachable through the current callers (comments are tested on the trimmed start,
// declarations are prefix-tested), so the contract that moves is the function's own.
// Task L7 adds blockMarkerOf, the lone-line %{ %} rule classNameOf now reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codePartOf, splitCode, splitStatements, blockMarkerOf, blockStep } from '../../src/core/matlabLex.mjs';

test('the code part cuts a comment that follows a transpose quote', () => {
    // A quote after a name is a transpose and not a string opener, so the comment starts at
    // the % and the code keeps the transpose. The old copies answered the whole line.
    assert.equal(codePartOf("x = a'; % don't"), "x = a'; ",
        'the transpose keeps the code, the comment leaves it');
    // The shapes that do not move with the transpose rule.
    assert.equal(codePartOf('% a whole comment line'), '', 'a % at index 0 leaves no code');
    assert.equal(codePartOf("s = 'a % b';"), "s = 'a % b';",
        'a % inside a quoted string is not a comment');
    assert.equal(codePartOf('x = 1; % note'), 'x = 1; ', 'a plain comment cuts, the gap kept');
});

test('a block marker acts only when it stands alone on its line', () => {
    // The lone-line rule MATLAB reads: the lenient v1 rule treated any line that BEGAN with a
    // marker as one, so '%{ note' opened a block and '%} trailing' closed it.
    assert.equal(blockMarkerOf('%{'), 'open');
    assert.equal(blockMarkerOf('   %}   '), 'close', 'whitespace apart, the marker still counts');
    assert.equal(blockMarkerOf('%{ a note'), 'inside', 'the marker stands inside a longer line');
    assert.equal(blockMarkerOf('%} trailing'), 'inside', 'a crowded closer closes nothing');
    assert.equal(blockMarkerOf('classdef A'), 'none');
    assert.equal(blockMarkerOf('  % a comment'), 'none', 'an ordinary comment line is no marker');
    assert.equal(blockMarkerOf('x = 1; % %{'), 'none', 'a marker after code is a comment');
});

test('the stepper answers the depth after one line, and MATLAB block comments nest', () => {
    // The depth truth (the live probe on the machine's own MATLAB, x=0 y=0 z=1): a lone %{
    // inside an open block deepens it, a lone %} pops exactly one level, and a %} at depth 0
    // is an ordinary comment line, inert. A noted marker changes no state at any depth.
    assert.equal(blockStep(0, '%{'), 1, 'the lone opener deepens');
    assert.equal(blockStep(1, '%{'), 2, 'a lone %{ inside an open block deepens');
    assert.equal(blockStep(2, '%}'), 1, 'the lone closer pops one level');
    assert.equal(blockStep(1, '%}'), 0, 'the block ends at the matching outer %}');
    assert.equal(blockStep(0, '%}'), 0, 'a %} at depth 0 is inert');
    assert.equal(blockStep(1, '%{ a note'), 1, 'a noted marker changes no state inside');
    assert.equal(blockStep(0, '%{ a note'), 0, 'a noted marker opens nothing at depth 0');
    assert.equal(blockStep(2, 'x = 1;'), 2, 'an ordinary line leaves the depth alone');
});

test('the whitespace-sensitive transpose rule leaves the green shapes alone', () => {
    // The shapes that must not move under the D2 flip: a transpose quote immediately after a
    // name stays code, a % inside a quoted string stays content, and an ordinary comment cuts
    // as before.
    assert.equal(splitCode("x = a';").code, "x = a';",
        'a quote immediately after a name is a transpose, not a string opener');
    const percent = splitCode("s = '50% off'; % note");
    assert.equal(percent.code, "s = '       '; ", 'the string is still the blanked string');
    assert.equal(percent.comment, '% note', 'a % inside the string is not the comment');
    assert.equal(splitCode('x = 1; % note').comment, '% note', 'an ordinary comment still cuts');
});

// Task DQ1: the double-quoted string lands on the shared lexical layer. A " outside a string
// opens one, the doubling "" is one literal quote, the backslash is a literal character, and
// a " never tests transpose - a ' after a closing " is a transpose instead.
test('a double-quoted string opens and closes on the shared scan', () => {
    // D-a: the % inside the string is content, not a comment cut.
    assert.equal(codePartOf('app.Label.Text = "50% done";'), 'app.Label.Text = "50% done";');
    const split = splitCode('app.Label.Text = "50% done";');
    assert.equal(split.comment, '', 'the % inside the string is not a comment');
    assert.equal(split.unterminated, false, 'the string closes at the last quote');
    assert.equal(split.code, 'app.Label.Text = "        ";', 'the contents blank position-preserving');
    assert.equal(split.rawCode, 'app.Label.Text = "50% done";', 'rawCode keeps the contents');
});

test('a quote after a closing double quote is a transpose', () => {
    // D-b: the ' after the closing " is a transpose, not an opening quote.
    const split = splitCode('x = "abc"\';');
    assert.equal(split.unterminated, false, 'no phantom unterminated string');
    assert.equal(split.code, 'x = "   "\';', 'the transpose stays in the code');
    const sibling = splitCode('a = "b"\'; c = (1);');
    assert.equal(sibling.code, 'a = " "\'; c = (1);', 'the second statement survives');
});

test('the double-quote shapes that must stay inert', () => {
    // The real file's shapes: a " inside a '...' literal and inside a comment.
    const literal = splitCode('s = \'say "hi" now\';');
    assert.equal(literal.code, 's = \'            \';');
    assert.equal(literal.comment, '');
    const comment = splitCode('x = 1; % says "hi"');
    assert.equal(comment.code, 'x = 1; ');
    assert.equal(comment.comment, '% says "hi"');
});

test('the doubled double quote is one literal quote', () => {
    const split = splitCode('s = "he said ""hi""";');
    assert.equal(split.unterminated, false);
    assert.equal(split.comment, '');
    assert.equal(split.code, 's = "            ";', 'the doubled quote is one content character');
    assert.equal(split.rawCode, 's = "he said ""hi""";');
});

test('a double quote never tests transpose', () => {
    // The " after the name a opens a string all the same: only a ' consults the transpose set.
    const split = splitCode('x = a"b";');
    assert.equal(split.unterminated, false);
    assert.equal(split.code, 'x = a" ";', 'the string opens after the name and blanks its content');
    assert.equal(split.rawCode, 'x = a"b";');
});

test('splitStatements splits a line at its top-level semicolons', () => {
    // The multi-statement-lines slice: the one home of the top-level ';' split (ruling Q2).
    // A split stands at bracket depth zero, outside strings, with the comment cut honored,
    // and a line that continues with '...' is one statement the reader joins, never a split.
    assert.deepEqual(splitStatements('a = 1; b = 2;'), ['a = 1;', ' b = 2;']);
    assert.deepEqual(splitStatements('x = [1; 2]; y = 3;'), ['x = [1; 2];', ' y = 3;'],
        'a semicolon inside the brackets is not a split');
    assert.deepEqual(splitStatements("s = 'a;b'; t = 2;"), ["s = 'a;b';", ' t = 2;'],
        'a semicolon inside a string is not a split');
    assert.deepEqual(splitStatements('a = 1; b = 2; % note'), ['a = 1;', ' b = 2; % note'],
        'the comment stays with the line, never a part of its own');
    // The gemini round-2 core family (rulings C1+C3): '...' is a comment start, so the line
    // holds TWO statements - `b = 2 ...` is the continued one. The consumers that must see a
    // continuation whole (opsSpans' logicalStatements, parseComponents' statementsOf) join
    // the continued lines BEFORE this split, so a joined statement still comes back one part.
    assert.deepEqual(splitStatements('a = 1; b = 2 ...'), ['a = 1;', ' b = 2 ...'],
        'the dots comment the tail out; the statement before the last ; stands alone');
});

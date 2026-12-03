// Task L5: the code part of a line is matlabLex's commentStart cut, shared by opsSpans and
// place. The D4 alignment: the old copies opened a string at ANY quote, so `x = a'; % don't`
// kept the comment inside the "code". Pinned at the direct-call level because the survey found
// the change unreachable through the current callers (comments are tested on the trimmed start,
// declarations are prefix-tested), so the contract that moves is the function's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codePartOf, splitCode } from '../../src/core/matlabLex.mjs';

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

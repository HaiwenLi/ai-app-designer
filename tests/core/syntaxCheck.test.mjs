// The tool's own syntax gate: v1's own balance check of the blocks, plus the tokenizer that
// v1 left to MATLAB's checkcode - strings in single and double quotes, the transpose operator,
// the comments, the continuation and the balance of (), [] and {}. The gate never runs MATLAB
// and never sees the grammar: 'y = ;' is MATLAB's business, not the gate's. The corpus reaches
// the gate through readAppSource, which refuses a file that the gate refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntaxCheck } from '../../src/core/syntaxCheck.mjs';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { forEachCorpusFile } from '../helpers/env.mjs';

const refused = [
    ['a classdef without its end', 'classdef A < matlab.apps.AppBase\n    methods (Access = private)\n        function runIt(app)\n            disp(1);\n        end\n    end\n', 1],
    ['a block closed once too often', 'x = 1;\nend\n', 2],
    ['an unterminated string', "x = 'abc;\n", 1],
    ['an unterminated block comment', 'a = 1;\n%{\ntext\n', 2],
    ['a bracket that is not closed', 'f(1, [2, 3);\n', 1],
    ['a bracket closed once too often', 'f(1, 2));\n', 1],
    ['a brace that is not closed', "c = {'a';\n", 1],
    ['a properties block without its end', 'classdef A\n    properties\n        X = 1;\n    methods\n        function f(obj)\n        end\n    end\nend\n', 1],
    // The backslash of a double-quoted string is a literal character, as MATLAB reads it: the
    // string closes after the backslash, and the tail re-lexes as code (the JSON shape's tail
    // closes its second string before the semicolon, so the if it exposes is the first
    // complaint).
    ['a backslash inside a double-quoted string', 'x = "a\\"b";\n', 1, 'the string opened at this line is never closed'],
    ['a double-quoted string whose tail opens another', 'app.Label.Text = "Press \\"Start";\n', 1, 'the string opened at this line is never closed'],
    ['a double-quoted JSON shape with a backslash', 's = "{\\"if\\": 1}";\n', 1, 'the if block opened at this line is never closed'],
];
for (const [name, text, line, message] of refused) {
    test(`refuses ${name}, naming its line`, () => {
        const [ok, messages] = syntaxCheck(text);
        assert.equal(ok, false);
        assert.equal(messages[0].line, line);
        if (message !== undefined) assert.equal(messages[0].message, message);
    });
}

// MATLAB block comments NEST (live-probe-proven): a lone %{ inside an open block deepens it,
// a lone %} pops exactly one level. The gate rides the module's stepper (blockStep), so the
// inner %} does not end the block and an unbalanced nested open is reported at the OUTERMOST
// %{. At base (before the gate rode the stepper) the first was refused with a bracket
// complaint and the second was accepted.
test('an inner %} does not end the block: what is behind it is comment', () => {
    const [ok, messages] = syntaxCheck('a = 1;\n%{\n%{\n%}\n( ]\nb = 2;\n%}\n');
    assert.equal(ok, true);
    assert.deepEqual(messages, []);
});

test('a still-open nested block is reported at the OUTERMOST %{', () => {
    const [ok, messages] = syntaxCheck('a = 1;\n%{\n%{\n%}\nb = 2;\n');
    assert.equal(ok, false);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].line, 2);
    assert.equal(messages[0].message, 'the block comment opened at this line is never closed');
});

test('says nothing about what it cannot see', () => {
    for (const text of [
        "s = 'a(b}%''c'; t = \"x)y\"; u = [1 2]'; v = w.';",   // brackets inside strings, the transpose operator
        'x = [1, ...\n     2];\n',                              // a continuation
        'p = 100 % fifty (per cent\nq = 2;\n',                 // a comment to the end of its line
        'function y = f(x)\ny = x;\n',                          // a function file without a final end
        'y = ;\n',                                             // a grammar error: MATLAB's business, not the gate's
        'function y = someOtherName(x)\ny = x;\nend\n',
        'y = v(end);\nz = s{end};\n',                          // an end that closes an index
        "x = \"abc\"'",                                        // a transpose right after a closing double quote
        'classdef P < matlab.apps.AppBase\n    methods\n        function f(app)\n            p = properties(app);\n        end\n    end\nend\n',   // properties(app) in a method is a call, not a block
        'a = 1;\n%{ a note\nb = 2;\n',                          // %{ with a note after it is a line comment, not a block
        'a = 1;\n%{ a note\n%} a note\nb = 2;\n',               // the same, with a %} note line of its own
    ]) {
        assert.equal(syntaxCheck(text)[0], true, text);
    }
});

test('passes every file of the corpus', async (t) => {
    await forEachCorpusFile(t, ({ name, bytes }) => assert.equal(syntaxCheck(readAppSource(bytes, name).text)[0], true, name));
});

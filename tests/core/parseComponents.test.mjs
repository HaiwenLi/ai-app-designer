// The literal parser reads the value of a property line: what is a literal, what is not, and
// why. Nothing of the text is ever evaluated: no eval, no Function, the text is only read.
// Tasks 5 and 6 add the rest of this file's tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { literalInfo } from '../../src/core/literalInfo.mjs';

test('the literal parser accepts the literals', () => {
    const number = literalInfo('13');
    assert.ok(number.isLiteral);
    assert.equal(number.value, 13);
    assert.equal(literalInfo('-2.5').value, -2.5);
    assert.equal(literalInfo('1e3').value, 1000);

    assert.ok(literalInfo("'text'").isLiteral);
    assert.equal(literalInfo("'text'").value, 'text');
    assert.equal(literalInfo("'it''s'").value, "it's", 'a doubled quote is one quote');

    assert.ok(literalInfo("{'a','b'}").isLiteral);
    assert.deepEqual(literalInfo("{'a','b'}").value, ['a', 'b']);

    assert.ok(literalInfo('[1 2 3]').isLiteral);
    assert.deepEqual(literalInfo('[1 2 3]').value, [[1, 2, 3]]);
    assert.ok(literalInfo('[1 2; 3 4]').isLiteral);
    assert.deepEqual(literalInfo('[1 2; 3 4]').value, [[1, 2], [3, 4]]);

    assert.ok(literalInfo('true').isLiteral);
    assert.ok(literalInfo('true').value);
    assert.ok(literalInfo('false').isLiteral);
    assert.ok(!literalInfo('false').value);

    // Inf and NaN are numbers, not variables
    assert.ok(literalInfo('Inf').isLiteral);
    assert.equal(literalInfo('Inf').value, Infinity);
    assert.ok(literalInfo('-Inf').isLiteral);
    assert.equal(literalInfo('-Inf').value, -Infinity);
    assert.ok(literalInfo('NaN').isLiteral);
    assert.ok(Number.isNaN(literalInfo('NaN').value));
    assert.ok(literalInfo('[0,inf]').isLiteral);
    assert.deepEqual(literalInfo('[0,inf]').value, [[0, Infinity]]);

    assert.equal(literalInfo('13').reason, '', 'a literal has no reason');
});

test('the literal parser refuses everything else', () => {
    const info = literalInfo('someIconPath');
    assert.ok(!info.isLiteral);
    assert.notEqual(info.reason, '');
    assert.equal(info.reason, 'the value is a variable');
    assert.equal(info.value.length, 0, 'a value that is not a literal has no value');

    const call = literalInfo('createCallbackFcn(app, @M, true)');
    assert.ok(!call.isLiteral);
    assert.equal(call.reason, 'the value is a function call');

    const round = literalInfo('round([1 2])');
    assert.ok(!round.isLiteral);
    assert.notEqual(round.reason, '');

    const empty = literalInfo('');
    assert.ok(!empty.isLiteral);
    assert.notEqual(empty.reason, '');
});

test('the literal parser never runs the text', () => {
    // str2num('x; system(''whoami'')') would run a command. Nothing here may run anything: the
    // text is only read.
    const info = literalInfo("x; system('whoami')");
    assert.ok(!info.isLiteral);
    assert.notEqual(info.reason, '');

    const call = literalInfo("system('whoami')");
    assert.ok(!call.isLiteral);
    assert.equal(call.reason, 'the value is a function call');
});

// Bug 2 regression: the inspector must not destroy MATLAB string quotes. stripQuotes unwraps
// exactly ONE pair of wrapping quotes (only when the text starts AND ends with a quote and is
// at least two characters) and then turns doubled quotes into one; quoteMatlab wraps and
// doubles. The literals '''' (a single quote character) and '''hello' (a quote then hello)
// must round-trip back to the same literals, so a no-op Enter saves nothing damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripQuotes, quoteMatlab, matlabTextFor } from '../../src/web/inspector.mjs';

test('stripQuotes unwraps exactly one pair of wrapping quotes', () => {
    assert.equal(stripQuotes("'hello'"), 'hello');
    assert.equal(stripQuotes("''"), '');
    assert.equal(stripQuotes("'it''s'"), "it's");
    // not wrapped: no stripping
    assert.equal(stripQuotes("'hello"), "'hello");
    assert.equal(stripQuotes("hello'"), "hello'");
    assert.equal(stripQuotes('hello'), 'hello');
    // a lone quote is not a wrapping pair
    assert.equal(stripQuotes("'"), "'");
    // exactly one pair: an inner wrapped quote is not stripped again
    assert.equal(stripQuotes("''hello''"), "'hello'");
});

test("the literal '''' (one quote character) round-trips", () => {
    const literal = "''''";                    // MATLAB string holding one quote
    assert.equal(stripQuotes(literal), "'");
    assert.equal(quoteMatlab(stripQuotes(literal)), literal);
});

test("the literal '''hello' (a leading quote plus hello) round-trips", () => {
    const literal = "'''hello'";               // MATLAB string holding 'hello
    assert.equal(stripQuotes(literal), "'hello");
    assert.equal(quoteMatlab(stripQuotes(literal)), literal);
});

test('quoteMatlab wraps and doubles quotes', () => {
    assert.equal(quoteMatlab('hello'), "'hello'");
    assert.equal(quoteMatlab("it's"), "'it''s'");
    assert.equal(quoteMatlab("'"), "''''");
    assert.equal(quoteMatlab("'hello"), "'''hello'");
});

// P3 (the review-fixes slice): a text row commits the field text untrimmed. The field shows
// ' hello ' as " hello "; a no-op Enter must wrap the text exactly as typed, so the literal
// keeps its spaces (the round-trip rule, INVARIANTS 5) instead of quietly saving 'hello'.
test('a text row commits its field spaces: matlabTextFor wraps the text as typed', () => {
    assert.equal(matlabTextFor({ kind: 'text', name: 'Text' }, ' hello '), "' hello '");
});

// The other kinds keep their normalization: a number or a span still trims stray spaces.
test('the non-text kinds still normalize their field text', () => {
    assert.equal(matlabTextFor({ kind: 'number', name: 'FontSize' }, ' 12 '), '12');
    assert.equal(matlabTextFor({ kind: 'span', name: 'Row' }, ' 2 '), '2');
});

// ===========================================================================
// The cursor round-2 fix (ruling C3): the round-trip honors the delimiter. At base a
// double-quoted literal displayed raw ("50% done" stayed "50% done" in the field - nothing
// stripped), and the no-op Enter re-wrapped it in apostrophes: the corrupted write was
// '"50% done"' with the outer quotes doubled into the value. stripQuotes unwraps one pair
// of EITHER quote now, quoteMatlab doubles and wraps per the delimiter, and matlabTextFor
// takes the delimiter the value came wrapped in - a no-op Enter is a byte no-op.
test('stripQuotes unwraps one wrapping pair of the double quote and de-doubles it', () => {
    assert.equal(stripQuotes('"50% done"'), '50% done');
    assert.equal(stripQuotes('"it""s"'), 'it"s');
    assert.equal(stripQuotes('""'), '');
    // not wrapped, or a lone quote: no stripping, the apostrophe rule as before
    assert.equal(stripQuotes('"50% done'), '"50% done');
    assert.equal(stripQuotes('"'), '"');
    // the apostrophe rule is untouched
    assert.equal(stripQuotes("'hello'"), 'hello');
});

test('quoteMatlab doubles and wraps per the delimiter it is given', () => {
    assert.equal(quoteMatlab('hello', '"'), '"hello"');
    assert.equal(quoteMatlab('it"s', '"'), '"it""s"');
    // the default stays the apostrophe
    assert.equal(quoteMatlab("it's"), "'it''s'");
});

test('a no-op Enter on a double-quoted value is a byte no-op', () => {
    const value = '"50% done"';
    const fieldText = stripQuotes(value);
    assert.equal(fieldText, '50% done');
    assert.equal(matlabTextFor({ kind: 'text', name: 'Text' }, fieldText, value), value);
    // the delimiter follows the value, never the field's own quotes
    assert.equal(matlabTextFor({ kind: 'text', name: 'Text' }, fieldText, "'50% done'"), "'50% done'");
    assert.equal(matlabTextFor({ kind: 'text', name: 'Text' }, fieldText), "'50% done'");
});

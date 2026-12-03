// The MATLAB tokenizer the syntax gate and the reader share: no node: import,
// no DOM, and nothing of a file's text is evaluated. One list of block
// openers, so a keyword added in one place also opens a block in the other.
import { isSpaceChar, isIdentChar } from './matlabLex.mjs';

const BLOCK_OPENERS = Object.freeze([
    'classdef', 'properties', 'methods', 'events', 'enumeration',
    'function', 'if', 'for', 'parfor', 'while', 'switch', 'try', 'spmd', 'arguments',
]);

/**
 * True when TOK opens a block that an 'end' closes. properties, methods,
 * events and enumeration are included: the caller decides whether they open
 * a class block here (syntaxCheck) or count at any depth (parseComponents).
 *
 * See also tokensOf, syntaxCheck, parseComponents.
 */
export function isBlockOpener(tok) {
    return BLOCK_OPENERS.includes(tok);
}

/**
 * TOKENS = tokensOf(CODE) splits CODE into words and single characters.
 * Spaces and tabs are dropped. An identifier is letters, digits and '_'.
 *
 * See also isBlockOpener.
 */
export function tokensOf(code) {
    const tokens = [];
    let k = 0;
    const n = code.length;
    while (k < n) {
        const c = code[k];
        if (isSpaceChar(c)) {
            k += 1;
            continue;
        }
        if (isIdentChar(c)) {
            let j = k;
            while (j < n && isIdentChar(code[j])) j += 1;
            tokens.push(code.slice(k, j));
            k = j;
        } else {
            tokens.push(c);
            k += 1;
        }
    }
    return tokens;
}

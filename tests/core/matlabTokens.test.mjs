// Q2: one tokensOf / isBlockOpener, so a keyword added in the syntax gate
// also opens a block in the reader (spmd and arguments were the drift).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('spmd and arguments open a block, as the syntax gate already counted them', async () => {
    const { isBlockOpener, tokensOf } = await import('../../src/core/matlabTokens.mjs');
    assert.equal(isBlockOpener('spmd'), true);
    assert.equal(isBlockOpener('arguments'), true);
    assert.equal(isBlockOpener('if'), true);
    assert.equal(isBlockOpener('end'), false);
    assert.deepEqual(tokensOf('spmd, arguments; end'), ['spmd', ',', 'arguments', ';', 'end']);
});

test('parseComponents and syntaxCheck share the tokenizer', async () => {
    for (const rel of ['src/core/parseComponents.mjs', 'src/core/syntaxCheck.mjs']) {
        const src = await readFile(path.join(root, rel), 'utf8');
        assert.match(src, /matlabTokens\.mjs/, `${rel} does not import matlabTokens.mjs`);
        assert.equal(/function tokensOf\s*\(/.test(src), false, `${rel} still defines tokensOf`);
        assert.equal(/function isBlockOpener\s*\(/.test(src), false, `${rel} still defines isBlockOpener`);
    }
});

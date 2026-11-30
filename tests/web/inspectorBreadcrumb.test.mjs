// P3: the inspector breadcrumb must not assign innerHTML with model identifiers
// (stored XSS on the privileged origin). The pin is the source: a regression
// that puts bc.innerHTML back fails this file without the rest of the suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const srcPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..', '..', 'src', 'web', 'inspector.mjs',
);

test('the inspector breadcrumb does not assign innerHTML', async () => {
    const src = await readFile(srcPath, 'utf8');
    assert.equal(
        /bc\.innerHTML\s*=/.test(src),
        false,
        'breadcrumb still assigns innerHTML; use textContent / createElement',
    );
});

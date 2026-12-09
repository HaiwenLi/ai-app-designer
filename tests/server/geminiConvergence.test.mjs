import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { browserUrlIsLegal } from '../../src/launch.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('S1: statesOfMock handles commented script tags and quoted uitab attribute text', async () => {
    const src = await fs.readFile(path.join(repo, 'src', 'server', 'server.mjs'), 'utf8');
    const fnText = /function statesOfMock\(mockBytes\) \{[\s\S]*?\n\}/.exec(src)?.[0];
    assert.ok(fnText, 'statesOfMock helper must exist');
    const statesOfMock = new Function(`${fnText}\nreturn statesOfMock;`)();

    const html1 = '<!-- <script> -->\n<div data-m-type="uitab" data-m-name="Main"></div>\n<!-- </script> -->';
    assert.deepEqual(statesOfMock(Buffer.from(html1)), ['Main']);

    const html2 = '<div data-m-type="uibutton" data-m-note=\'example data-m-type="uitab" data-m-name="Spoofed"\'></div>'
        + '\n<div data-m-type="uitab" data-m-name="Real"></div>';
    assert.deepEqual(statesOfMock(Buffer.from(html2)), ['Real']);

    const html3 = '<script>const open = "<!--";</script><div data-m-type="uitab" data-m-name="Live"></div><!-- end -->';
    assert.deepEqual(statesOfMock(Buffer.from(html3)), ['Live']);
});

test('S2: browserUrlIsLegal rejects multiple percent triplets that could form cmd.exe %VAR% expansion', () => {
    assert.equal(browserUrlIsLegal('http://127.0.0.1:8080/#a=%20b'), true);
    assert.equal(browserUrlIsLegal('http://127.0.0.1:8080/#a=%CD%00'), false);
    assert.equal(browserUrlIsLegal('http://127.0.0.1:8080/#a=%DATE%00'), false);
});

// The reference build of the approved look (Task 31, W11) - run by hand, never by the suite.
// The suite never runs it: its output is committed once, the coordinator looks at every image
// before it is staged (rule 15.8), and the tests compare against the committed copies.
//
//   node tests/helpers/makereference.mjs --mock <out-dir>
//       Loads docs/mocks/2026-11-26-ui-designer-mock-v1.html in headless Edge at 1600x1000,
//       leaves the caption strip (.note) out, fits the mock's window to the tool's own 1600x1000
//       so no scrollbar is drawn, and captures the six chrome crops - the toolbar, the palette,
//       the two headers of the right pane, the diagnostics line and the status bar - through
//       Page.captureScreenshot's clip at each element's box, into <out-dir>.
//
//   node tests/helpers/makereference.mjs --window <app.m> <out-dir>
//       Opens <app.m> in the tool (startTool: the server in this process, one headless Edge),
//       screenshots the whole 1600x1000 window, and writes it as window.png in <out-dir> - the
//       copy the coordinator looks at becomes the committed golden (rule 15.8).
//
// Every path comes from import.meta.url or the command line: the committed file holds no path
// of the machine that ran it (W15).
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { startTool } from './tool.mjs';
import { launchEdge } from './edge.mjs';

// The six chrome crops, by their golden name and the selector that holds each element. The
// selectors match the mock and the page alike; the boxes are measured live.
const CROPS = [
    ['toolbar', '.toolbar'],
    ['palette', '.palette'],
    ['capTree', '.right > .cap'],
    ['capInspector', '.insp > .cap'],
    ['diag', '.diag'],
    ['status', '.status'],
];

// The mock fits the tool's window: the caption strip goes, the 14 px page padding goes, the body
// is laid out at exactly the window's 1600x1000 (the mock's own body is 2 px wider than its
// window, and those 2 px shift the rasterizer's phase - one arrowhead of 相同宽度 rendered 1/255
// differently until the body width matched the tool's document), and the overflow is clipped -
// so no scrollbar is drawn and the crops rasterize exactly as the tool's do.
const FIT = "document.querySelector('.note')?.remove();"
    + `const fit = document.createElement('style');
fit.textContent = 'body{padding:0;height:1000px;width:1600px;overflow:hidden}';
document.head.append(fit);`;

function outDirOf(mode) {
    const named = mode === '--window' ? process.argv[4] : process.argv[3];
    if (typeof named !== 'string' || named === '' || named.startsWith('--')) {
        throw new Error('usage: makereference.mjs --mock <out-dir> | --window <app.m> <out-dir>');
    }
    return path.resolve(named);
}

async function buildMock(outDir) {
    const mockPath = fileURLToPath(
        new URL('../../docs/mocks/2026-11-26-ui-designer-mock-v1.html', import.meta.url));
    const page = await launchEdge({ width: 1600, height: 1000 });
    try {
        await page.navigate(pathToFileURL(mockPath).href);
        await page.evaluate(FIT);
        for (const [name, selector] of CROPS) {
            const box = await page.box(selector);
            const png = await page.screenshot({ x: box.x, y: box.y, w: box.w, h: box.h });
            await fs.writeFile(path.join(outDir, `${name}.png`), png);
            console.log(`${name}.png  ${JSON.stringify(box)}`);
        }
    } finally {
        await page.close();
    }
}

async function buildWindow(appPath, outDir) {
    const tool = await startTool({ filePath: path.resolve(appPath) });
    try {
        const png = await tool.page.screenshot();
        await fs.writeFile(path.join(outDir, 'window.png'), png);
        console.log(`window.png  ${png.length} bytes`);
    } finally {
        await tool.close();
    }
}

const mode = process.argv[2] ?? '';
const outDir = outDirOf(mode);
await fs.mkdir(outDir, { recursive: true });
if (mode === '--mock') await buildMock(outDir);
else if (mode === '--window') await buildWindow(process.argv[3], outDir);
else throw new Error('usage: makereference.mjs --mock <out-dir> | --window <app.m> <out-dir>');

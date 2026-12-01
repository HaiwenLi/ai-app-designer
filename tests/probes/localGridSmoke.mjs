// The real-file smoke (Task 8): the coordinator's script for a copy of the owner's real app,
// which this suite runs on the grid-idiom fixture alone. It takes the app file's path as its
// only argument, reads and parses it the way the tool does, places it with the same solver
// the page uses, and prints the counts as JSON. Nothing of the file is evaluated and nothing
// is written; the file it reads is the caller's business, so this file names no machine path
// and no account name. It is not named *.test.mjs, so the suite never launches it.
//
//   node tests/probes/localGridSmoke.mjs <path-to-app.m>
//
// The answer:
//   controls           the number of controls the model holds
//   unowned            the number of statements the tool keeps but does not own
//   unresolvedParents  of those, the creations whose parent is not a tracked variable
//   unassigned         of those, the creations nothing is assigned to
//   onCanvas           the placements the page would draw
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readAppSource } from '../../src/core/readAppSource.mjs';
import { parseComponents } from '../../src/core/parseComponents.mjs';
import { solveGrid } from '../../src/core/grid.mjs';
import { layoutOf, gridParamsOf } from '../../src/web/sessionLayout.mjs';

// The usage line, printed alone on stderr when the path is missing.
const USAGE = 'node tests/probes/localGridSmoke.mjs <path-to-app.m>';

// The measure every 'fit' row and column is solved with, the stand-in the Node tests use:
// measuring a face is the browser's business, and the smoke counts placements, not pixels.
function measure() {
    return [80, 22];
}

/**
 * COUNTS = smoke(PATH) reads the app file at PATH the way the server reads one, parses it
 * into the model, places it once through layoutOf with the session's own grid solve, and
 * answers the counts as { controls, unowned, unresolvedParents, unassigned, onCanvas }.
 * Errors: any the file system or the reader raises - a path that does not name a readable
 * UTF-8 app file fails the call with that error.
 */
export function smoke(filePath) {
    const src = readAppSource(readFileSync(filePath), filePath);
    const model = parseComponents(src);
    const layout = layoutOf(model, new Map(), solveOf());
    return {
        controls: model.controls.length,
        unowned: model.unowned.length,
        unresolvedParents: countOf(model, 'unresolvedParent'),
        unassigned: countOf(model, 'unassignedCreation'),
        onCanvas: layout.controls.filter((entry) => entry.onCanvas === true).length,
    };
}

// ===========================================================================
// The unowned entries of one kind.
function countOf(model, kind) {
    return model.unowned.filter((entry) => entry.kind === kind).length;
}

// ===========================================================================
// The session's solveOf without its version cache: every uigridlayout of the model is solved
// once, from its own row of the first rectsOf run - the run whose placed rows are still
// placeholders but every grid's own row stands - with the sizes, padding and spacings read
// the way sessionLayout reads them, and its 'fit' children measured with measure().
function solveOf() {
    return (model, roughRows) => {
        const answers = new Map();
        const byName = new Map(model.controls.map((control) => [control.name, control]));
        for (const grid of model.controls) {
            if (grid.type !== 'uigridlayout') continue;
            const row = roughRows.find((entry) => entry.name === grid.name);
            if (row === undefined) continue;
            answers.set(grid.name, solveGrid(gridParamsOf(grid, row, model), (name) => {
                const control = byName.get(name);
                return control === undefined ? null : measure(control);
            }));
        }
        return answers;
    };
}

// ===========================================================================
// The probe runs only when this file is the script node was started with; an import runs
// nothing. With a path: the counts as JSON on stdout, exit 0. Without one: the usage line
// alone on stderr, exit 2. Anything the read or the parse raises: the message on stderr,
// exit 1.
function messageOf(err) {
    return err instanceof Error ? err.message : String(err);
}

function main() {
    const named = process.argv[2];
    if (typeof named !== 'string' || named === '') {
        console.error(USAGE);
        process.exitCode = 2;
        return;
    }
    try {
        console.log(JSON.stringify(smoke(named), null, 2));
    } catch (err) {
        console.error(`the smoke failed: ${messageOf(err)}`);
        process.exitCode = 1;
    }
}

if (import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? '')).href) main();

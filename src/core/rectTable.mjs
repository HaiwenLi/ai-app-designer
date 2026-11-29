// The small helpers of the rect table - the table controlRects answers, one row per control plus
// the '$root' row - each defined once here, where the ports kept one copy per file before. The
// owner's E-refactor (the plan's Changes entry of 2026-11-29) folded them: alignRects and
// distributeRects carried identical copies of all four, controlRects and snapMove each carried
// their own rowOf, and the page's commands carried their own parentKey. Pure functions on names,
// rows and indexes: no figure, no component, no file, no DOM, nothing evaluated.

// ===========================================================================
// The selected names as a list, without duplicates.
//
// One name is a string, a list of names is an array of strings. Anything else is a caller mistake,
// and an empty selection is its own refusal.
export function nameList(selectedNames) {
    if (selectedNames === '' || (Array.isArray(selectedNames) && selectedNames.length === 0)) {
        return [[], 'no control is selected'];
    }
    if (typeof selectedNames === 'string') {
        return [[selectedNames], ''];
    }
    if (Array.isArray(selectedNames)
            && selectedNames.every((name) => typeof name === 'string')) {
        const names = [];
        const seen = new Set();
        for (const name of selectedNames) {
            if (seen.has(name)) continue;
            seen.add(name);
            names.push(name);
        }
        return [names, ''];
    }
    return [[], 'the selection is not a list of names'];
}

// ===========================================================================
// The number of the row called NAME, -1 when there is none.
export function rowOf(rects, name) {
    for (let k = 0; k < rects.length; k += 1) {
        if (rects[k].name === name) return k;
    }
    return -1;
}

// ===========================================================================
// True when the selected rows all have the same parent.
//
// A parent of '' and a parent of '$root' name the same parent - the app root - exactly as
// controlRects resolves them.
export function oneParent(rects, idxs) {
    const first = parentKey(rects[idxs[0]].parent);
    return idxs.every((idx) => parentKey(rects[idx].parent) === first);
}

// ===========================================================================
// A parent name with the app root spelled one way.
export function parentKey(parentName) {
    if (parentName === '' || parentName === '$root') return '$root';
    return parentName;
}

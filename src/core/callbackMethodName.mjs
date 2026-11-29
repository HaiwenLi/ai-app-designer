// The App Designer style name of a callback method: no node: import, no DOM, nothing evaluated.

// The words MATLAB reserves: a candidate name that is one of these is not a name a file can
// hold. The rename's name rules read the same set (makeOp.makeRenameControl), so it is exported.
export const MATLAB_KEYWORDS = new Set([
    'break', 'case', 'catch', 'classdef', 'continue', 'else', 'elseif', 'end',
    'for', 'function', 'global', 'if', 'otherwise', 'parfor', 'persistent',
    'return', 'spmd', 'switch', 'try', 'while', 'enumeration', 'events',
    'methods', 'properties', 'arguments',
]);

/**
 * [NAME, REASON] = callbackMethodName(CONTROLNAME, PROPNAME) joins the control name and the
 * callback property into the method name App Designer exports, with the 'Fcn' suffix of the
 * property taken off.
 *
 * NAME is empty, with a REASON, when the joined result is not a name a MATLAB file can hold.
 *
 * See also makeOp, applyOps.
 */
export function callbackMethodName(controlName, propName) {
    let name = '';
    let reason = '';

    if (arguments.length < 2) {
        reason = 'the control name and the callback property must both be given';
        return [name, reason];
    }

    controlName = asChar(controlName);
    propName = asChar(propName);

    let stripped = propName;
    if (stripped.length >= 3 && stripped.slice(-3) === 'Fcn') {
        stripped = stripped.slice(0, -3);
    }

    const candidate = controlName + stripped;

    if (candidate === '') {
        reason = 'the method name is empty';
    } else if (MATLAB_KEYWORDS.has(candidate)) {
        reason = 'the method name is a MATLAB keyword';
    } else if (!isMatlabIdentifier(candidate)) {
        reason = 'the method name is not a legal MATLAB identifier';
    } else {
        name = candidate;
    }

    return [name, reason];
}

// ===========================================================================
function isMatlabIdentifier(text) {
    if (text.length === 0 || text.length > 63) return false;
    const first = text[0];
    if (!isLetter(first)) return false;
    for (let k = 1; k < text.length; k += 1) {
        const c = text[k];
        if (!isLetter(c) && !(c >= '0' && c <= '9') && c !== '_') return false;
    }
    return true;
}

function isLetter(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

function asChar(text) {
    if (typeof text !== 'string') return '';
    return text;
}
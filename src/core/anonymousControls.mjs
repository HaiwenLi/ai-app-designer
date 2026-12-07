// The reserved namespace of the anonymous controls (Task C, design Q2): a creation no
// statement assigns carries the name `$anonymous@<firstLine>`, and nothing else may carry
// it - the `@` makes a collision with every existing synthetic local impossible, and it
// keeps `fileTokenOf` answering empty, so no writer ever finds a variable head to rewrite.
// English comments, no machine paths.

// The reserved name of the anonymous control created at FIRSTLINE - one per source line.
export function anonymousNameOf(firstLine) {
    return `$anonymous@${firstLine}`;
}

// True when NAME is exactly a reserved anonymous name: `$anonymous@` plus a line number.
// Nothing else - not a synthetic local ('$gMain'), not a user name - matches.
export function isAnonymousName(name) {
    return typeof name === 'string' && /^\$anonymous@\d+$/.test(name);
}

// The reserved namespace of the factory expansions' internal controls (the factory-DISPLAY
// slice, ruling Q2): `$factory@<callLine>$<method>$<local>` - the call line, the factory
// method and the method's own local, all in the reserved `$` namespace no writer may
// spell. English comments, no machine paths.

// True when NAME carries the reserved factory-internal identity - a well-formed
// `$factory@<line>$` prefix. A malformed reserved-like word is not one, and follows the
// ordinary rules instead.
export function isFactoryInternalName(name) {
    return typeof name === 'string' && /^\$factory@\d+\$/.test(name);
}

// The call line a reserved factory-internal identity embeds (ruling Q2): the number after
// `$factory@`. 0 for anything that is not a well-formed identity - a caller that only
// asks after isFactoryInternalName answered true always gets a real line.
export function factoryCallLineOf(name) {
    const hit = /^\$factory@(\d+)/.exec(typeof name === 'string' ? name : '');
    return hit === null ? 0 : Number(hit[1]);
}

// The exact internal-control sentence of the factory-DISPLAY slice (ruling Q6): a
// standalone operation on a control the factory expansion projected refuses with the
// call line the reserved identity carries - never a rewrite of a line the factory call
// owns. NAME is the control's own name (a parent arm passes the parent's); LINE the call
// line its identity carries.
export function internalFactoryRefusal(name, line) {
    return `the control ${name} belongs to the factory call at line ${line}, `
        + 'so it cannot be edited as a standalone control';
}

// The internal-control refusal for NAME, CONTROL's provenance deciding first, or '' - the
// reserved identity alone decides when the records do not carry the control, the way the
// replay guards do.
export function internalRefusalOf(name, control) {
    if (control !== undefined && control.factory !== undefined
            && control.factory.internal === true) {
        return internalFactoryRefusal(control.name, control.factory.callLine);
    }
    if (isFactoryInternalName(name)) {
        return internalFactoryRefusal(name, factoryCallLineOf(name));
    }
    return '';
}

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

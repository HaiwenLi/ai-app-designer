// The conservative factory-template analyzer (the factory-DISPLAY slice, ruling Q1): ONE
// analyzer over the statement list and the method information that parseComponents already
// collected - no second class scan, no second locals map, no evaluation of anything. A
// template describes a method's supported subset exactly:
//
//   - direct assigned `ui*` creations of the output or of a local;
//   - parent/input substitution from a call's actual arguments (a method's leading `app`
//     input is the call's own receiver and never consumes an actual argument);
//   - literal property assignments on those created locals (a bare input name substitutes
//     the call's actual argument for the value);
//   - one simple `if nargin < N` block assigning a literal default to an omitted input;
//   - `numel` of a literal cell input where a grid size needs its length;
//   - literal `Layout.Row` / `Layout.Column` on internal controls.
//
// Every other shape rejects the WHOLE template: a non-literal value that affects parent,
// type, Position, Layout, grid size, RowHeight, ColumnWidth, Padding or spacing, any other
// block, any factory call inside a factory, multiple or alternate returns, a reassigned
// local, a property of something the template does not track, a creation whose parent is
// neither an input nor a tracked local, an unassigned non-literal statement, a parameterless
// call form and any positional argument besides the parent and a grid's size matrix. No
// partial template is ever presented as complete. The method's NAME is never consulted -
// only the shapes of its body.
//
// Nothing here imports parseComponents: the module rides the shared pure lexer and literal
// helpers, so no import cycle can form.
import { literalInfo } from './literalInfo.mjs';
import { sizeListLiteral } from './rectsOf.mjs';
import { lastSignificant, splitStatements, splitTopLevel, stringStep, withoutSemicolon } from './matlabLex.mjs';

/**
 * TEMPLATES = factoryTemplatesOf(STMTS, METHODINFO) answers the map from a supported method's
 * name to its FactoryTemplate. A method whose body is not fully in the supported subset is
 * absent from the map - the classifier then keeps the base behavior for its calls. STMTS is
 * the parsed statement list and METHODINFO the collected method information, both exactly
 * what parseComponents holds. Errors: none.
 */
export function factoryTemplatesOf(stmts, methodInfo) {
    const templates = new Map();
    for (const info of methodInfo) {
        if (info.name === 'createComponents') continue;
        const template = templateOf(stmts, info);
        if (template !== null) templates.set(info.name, template);
    }
    return templates;
}

/**
 * PROJECTIONS = instantiateFactory(TEMPLATE, ACTUALARGS, CONTEXT) projects one call into the
 * creation records the classifier flattens, or answers null when no safe complete projection
 * exists. ACTUALARGS is the call's raw argument texts. CONTEXT is
 * `{ line, resultName, resolveParent, internalName }`: RESULTNAME is the assigned model name
 * or null for an unassigned call, RESOLVEPARENT(ACTUALARG) answers the existing model parent
 * of an actual argument, INTERNALNAME(LOCALNAME) answers the reserved internal identity of a
 * factory local. An assigned call needs a template with exactly one output creation - a
 * template with extra internal children is accepted only for an unassigned call, so deleting
 * a named result can never orphan a projected subtree (ruling Q2). Errors: none.
 */
export function instantiateFactory(template, actualArgs, context) {
    const assigned = context.resultName !== null && context.resultName !== undefined;
    if (assigned && (template.output === '' || template.creations.length !== 1)) return null;
    // the effective text of each input: the receiver input never takes a value, an actual
    // argument wins over a default, and a PRESENT EMPTY argument is present, not omitted -
    // it can never fall through to the template's default
    const offset = template.offset;
    const values = [];
    for (let k = 0; k < template.inputs.length; k += 1) {
        const at = k - offset;
        if (at >= 0 && at < actualArgs.length) {
            values.push(actualArgs[at].trim());
        } else if (at >= 0 && template.defaults.has(k)) {
            values.push(template.defaults.get(k));
        } else {
            values.push(null);               // the receiver, or needed and missing: no use
        }
    }
    const names = new Map();                 // factory local -> projected model name
    const projections = [];
    for (const spec of template.creations) {
        // the parent: an input substitutes the call's actual, resolved by the classifier
        let parent = '';
        if (spec.parent.kind === 'input') {
            const text = values[spec.parent.index];
            if (text === null) return null;
            parent = context.resolveParent(text);
            if (parent === '') return null;
        } else {
            parent = names.get(spec.parent.name);
            if (parent === undefined) return null;
        }
        // the grid size: an integer, or the numel of a literal cell input
        let gridSize = null;
        if (spec.size !== null) {
            gridSize = [];
            for (const element of spec.size) {
                if (element.kind === 'int') {
                    gridSize.push(element.value);
                } else {
                    const index = template.inputs.indexOf(element.name);
                    if (index < 0) return null;
                    const text = values[index];
                    if (text === null) return null;
                    const count = cellCountOf(text);
                    if (count === null) return null;
                    gridSize.push(count);
                }
            }
        }
        // the derived creation arguments: literal body defaults and actual-argument values
        const args = [];
        for (const pair of spec.args) {
            let record;
            if (pair.kind === 'literal') {
                const literal = literalValueOf(pair.name, pair.valueText);
                if (literal === null) return null;
                record = {
                    name: pair.name,
                    valueText: pair.valueText,
                    isLiteral: true,
                    literal: literal.value,
                };
            } else if (pair.kind === 'input') {
                const text = values[pair.index];
                if (text === null) return null;
                const literal = literalValueOf(pair.name, text);
                if (literal === null) {
                    if (!isAffecting(pair.name)) continue;
                    return null;
                }
                record = {
                    name: pair.name,
                    valueText: text,
                    isLiteral: true,
                    literal: literal.value,
                };
            } else {
                // a cell of literals and inputs, each resolved per call: the measured
                // `RowHeight = {h}` form, answered as the cell the call actually passes
                const members = [];
                const texts = [];
                let nonLiteral = false;
                for (const member of pair.members) {
                    const text = member.kind === 'input' ? values[member.index] : member.text;
                    if (text === null) return null;
                    const trimmed = text.trim();
                    if (!literalInfo(trimmed).isLiteral) {
                        nonLiteral = true;
                        break;
                    }
                    members.push(literalInfo(trimmed).value);
                    texts.push(trimmed);
                }
                if (nonLiteral) {
                    if (!isAffecting(pair.name)) continue;
                    return null;
                }
                if (members.length === 0) return null;
                record = {
                    name: pair.name,
                    valueText: '{' + texts.join(', ') + '}',
                    isLiteral: true,
                    literal: members,
                };
            }
            args.push({
                ...record,
                paired: true,
                derived: true,
                factoryMethod: template.method,
                factoryLine: pair.line,
            });
        }
        const isOutput = spec.output && assigned;
        const name = isOutput ? context.resultName : context.internalName(spec.local);
        names.set(spec.local, name);
        projections.push({
            local: spec.local,
            output: isOutput,
            name,
            type: spec.type,
            parent,
            gridSize,
            args,
            factoryMethod: template.method,
            factoryLine: spec.line,
        });
    }
    return projections;
}

// ===========================================================================
// The template of the method INFO, or null when its body leaves the supported subset.
function templateOf(stmts, info) {
    const fn = stmts[info.stmtIndex];
    // the signature: one plain output at most, and plain identifier inputs
    const [output, inputs] = signatureOf(fn.code);
    if (inputs === null) return null;
    const bodyDepth = fn.depthAfter;
    const bodyEnd = fn.opens > 0 ? fn.blockEnd : fn.lastLine;
    const template = {
        method: info.name,
        output,
        inputs,
        // the receiver input: a method's leading `app` input is the call's own receiver, so
        // it never consumes an actual argument and its body use as a value is unsupported
        offset: inputs[0] === 'app' ? 1 : 0,
        defaults: new Map(),                 // input index -> default value text
        creations: [],
    };
    const vars = new Map();                  // name -> 'input' index, or the creation spec
    for (let k = 0; k < inputs.length; k += 1) vars.set(inputs[k], { input: k });
    if (output !== '') vars.set(output, { pendingOutput: true });
    let outputCreated = false;

    for (const stmt of stmts) {
        if (stmt.firstLine <= fn.firstLine) continue;
        if (stmt.lastLine === bodyEnd && stmt.code.trim() !== 'end') return null;
        if (stmt.lastLine >= bodyEnd) continue;
        if (stmt.depthBefore !== bodyDepth) continue;
        if (stmt.opens > 0) {
            // the ONE supported block: a simple nargin default with a single assignment
            if (!defaultBlockOf(stmts, stmt, bodyDepth, inputs, template.defaults)) return null;
            continue;
        }
        if (splitStatements(stmt.raw).length > 1) return null;
        const [lhs, rhs, has] = splitAssignmentOf(stmt.raw);
        if (!has) return null;               // an unassigned statement is never supported
        const bare = /^([A-Za-z][A-Za-z0-9_]*)$/.exec(lhs.trim());
        if (bare !== null) {
            const spec = creationOf(rhs, stmt.firstLine, bare[1], output, vars);
            if (spec === null) return null;
            if (spec.output) outputCreated = true;
            template.creations.push(spec);
            continue;
        }
        const prop = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)?)$/
            .exec(lhs.trim());
        if (prop === null) return null;
        if (!propertyOf(prop[1], prop[2], rhs, stmt.firstLine, vars)) return null;
    }
    if (output !== '' && !outputCreated) return null;
    if (template.creations.length === 0) return null;   // no template without a control
    return template;
}

// ===========================================================================
// The [output, inputs] of a function statement's code: one plain output name or '', and the
// plain identifier inputs. Any other form - several outputs, a tilde, a non-identifier
// input - answers null and rejects the template.
function signatureOf(code) {
    const match = /^function\s+(?:\[([^\]]*)\]\s*=|([A-Za-z][A-Za-z0-9_]*)\s*=)?\s*([A-Za-z][A-Za-z0-9_]*)\s*\(([^)]*)\)/
        .exec(code.trim());
    if (match === null) return ['', null];
    let output = '';
    if (match[1] !== undefined) {
        const listed = match[1].split(',').map((name) => name.trim()).filter((name) => name !== '');
        if (listed.length > 1 || (listed.length === 1 && listed[0] === '~')) return ['', null];
        output = listed.length === 1 ? listed[0] : '';
    } else if (match[2] !== undefined) {
        output = match[2];
    }
    const group = match[4].trim();
    const inputs = [];
    if (group !== '') {
        for (const raw of callArgumentsOf(`f(${group})`)) {
            const name = /^([A-Za-z][A-Za-z0-9_]*)$/.exec(raw.trim());
            if (name === null) return ['', null];
            inputs.push(name[1]);
        }
    }
    return [output, inputs];
}

// ===========================================================================
// The one assignment the simple `if nargin < N` block holds, recorded as the default of
// input N. Any other block shape, extra interior statements or a mismatched target rejects
// the whole template.
function defaultBlockOf(stmts, stmt, bodyDepth, inputs, defaults) {
    if (!/^if\s+nargin\s*<\s*(\d+)$/.test(stmt.code.trim())) return false;
    const n = Number(/^if\s+nargin\s*<\s*(\d+)$/.exec(stmt.code.trim())[1]);
    if (n < 1 || n > inputs.length) return false;
    const interior = [];
    for (const other of stmts) {
        if (other.firstLine <= stmt.lastLine) continue;
        if (other.lastLine > stmt.blockEnd) continue;
        if (other.depthBefore <= bodyDepth) continue;
        // the block's own `end` is a statement of the scan, not a statement of the block
        if (other.code.trim() === 'end') continue;
        interior.push(other);
    }
    if (interior.length !== 1 || interior[0].opens > 0) return false;
    const [lhs, rhs, has] = splitAssignmentOf(interior[0].raw);
    if (!has) return false;
    if (lhs.trim() !== inputs[n - 1]) return false;
    let valueText = rhs.trim();
    if (valueText !== '' && valueText.endsWith(';')) valueText = valueText.slice(0, -1).trim();
    if (valueText === '') return false;
    const literal = literalValueOf('', valueText);
    if (literal === null) return false;
    defaults.set(n - 1, valueText);
    return true;
}

// ===========================================================================
// The creation spec of a direct `ui*` assignment, or null when the shape is unsupported.
function creationOf(rhs, line, local, output, vars) {
    const call = /^([A-Za-z][A-Za-z0-9_]*)\s*\(/.exec(rhs.trim());
    if (call === null || !call[1].startsWith('ui') || call[1] === 'uifigure') return null;
    const type = call[1];
    const parts = callArgumentsOf(rhs, true);
    if (parts.length === 0) return null;
    const held = vars.get(local);
    if (held !== undefined && (held.input !== undefined || held.local !== undefined)) {
        return null;                     // an input name reused, or a reassigned local
    }
    // the parent: an input or an already created local, never anything else
    const parentText = parts[0].trim();
    const parentVar = vars.get(parentText);
    let parent;
    if (parentVar !== undefined && parentVar.input !== undefined) {
        parent = { kind: 'input', index: parentVar.input };
    } else if (parentVar !== undefined && parentVar.local !== undefined) {
        parent = { kind: 'local', name: parentText };
    } else {
        return null;
    }
    let rest = parts.slice(1);
    // the size matrix: integers, or the numel of a literal cell input
    let size = null;
    if (type === 'uigridlayout') {
        if (rest.length === 0) return null;
        size = sizeSpecOf(rest[0].trim());
        if (size === null) return null;
        rest = rest.slice(1);
    }
    // the paired arguments only: an unpaired positional argument is unsupported
    if (rest.length % 2 !== 0) return null;
    const args = [];
    for (let k = 0; k + 1 < rest.length; k += 2) {
        const nameMatch = /^'([^']*)'$/.exec(rest[k].trim()) || /^"([^"]*)"$/.exec(rest[k].trim());
        if (nameMatch === null) return null;
        const name = nameMatch[1];
        const pair = valuePairOf(rest[k + 1], name, vars, line);
        if (pair === 'omit') continue;       // a non-literal cosmetic value: omitted
        if (pair === null) return null;      // a non-literal value that affects the display
        args.push(pair);
    }
    const spec = {
        local,
        output: local === output,
        type,
        parent,
        size,
        args,
        line,
    };
    vars.set(local, spec);
    return spec;
}

// ===========================================================================
// A literal property assignment on a tracked creation, recorded as a derived pair, or null
// when the target is not tracked.
function propertyOf(varName, propName, rhs, line, vars) {
    const held = vars.get(varName);
    if (held === undefined || held.input !== undefined || held.local === undefined) return null;
    const pair = valuePairOf(rhs, propName, vars, line);
    if (pair === 'omit') return true;        // a non-literal cosmetic value: omitted
    if (pair === null) return null;          // a non-literal value that affects the display
    held.args.push(pair);
    return true;
}

// ===========================================================================
// The derived-pair spec of one creation-argument or property value, answered as
//   { name, kind: 'literal' | 'input' | 'cellOf', ... , line }
// or the markers 'omit' (a non-literal cosmetic value the renderer's default answers) and
// null (a non-literal value that affects the display: the template is unsupported). A cell
// whose members are all literals or bare input names is the one cell form a template may
// carry - the measured `RowHeight = {h}` - and resolves per call at instantiation.
function valuePairOf(rawValueText, name, vars, line) {
    const valueText = withoutSemicolonLocal(rawValueText);
    const valueVar = vars.get(valueText);
    if (valueVar !== undefined && valueVar.input !== undefined) {
        return { name, kind: 'input', index: valueVar.input, line };
    }
    if (literalValueOf(name, valueText) !== null) {
        return { name, kind: 'literal', valueText, line };
    }
    if (valueText !== '' && valueText[0] === '{' && valueText[valueText.length - 1] === '}') {
        const members = [];
        for (const part of splitTopLevel(valueText.slice(1, -1))) {
            const member = part.trim();
            if (member === '') continue;
            const memberVar = vars.get(member);
            if (memberVar !== undefined && memberVar.input !== undefined) {
                members.push({ kind: 'input', text: member, index: memberVar.input });
            } else if (literalInfo(member).isLiteral) {
                members.push({ kind: 'literal', text: member });
            } else {
                return isAffecting(name) ? null : 'omit';
            }
        }
        if (members.length > 0) return { name, kind: 'cellOf', members, line };
    }
    return isAffecting(name) ? null : 'omit';
}

// ===========================================================================
// True when the property affects parent, type, Position, Layout, grid size, RowHeight,
// ColumnWidth, Padding or spacing - the values a template may never guess (ruling Q1).
function isAffecting(name) {
    if (name === 'Position' || name === 'RowHeight' || name === 'ColumnWidth'
            || name === 'Padding' || name === 'RowSpacing' || name === 'ColumnSpacing') {
        return true;
    }
    return name.startsWith('Layout.');
}

// ===========================================================================
// The literal value of a creation pair or a body default: literalInfo's answer, with the
// grid size lists read through sizeListLiteral like parseComponents reads them. Answers
// null when the text is neither, so the caller can reject or omit.
function literalValueOf(name, valueText) {
    if (isSizeName(name)) {
        const sizes = sizeListLiteral(valueText);
        if (sizes !== null) return { value: sizes };
    }
    const info = literalInfo(valueText);
    return info.isLiteral ? { value: info.value } : null;
}

// ===========================================================================
// The text of a value without its trailing semicolon - the one strip the classifier's
// withoutSemicolon makes, imported here from the shared lexer.
function withoutSemicolonLocal(text) {
    return withoutSemicolon(text.trim());
}

// ===========================================================================
// The element count of a genuine literal cell's text, or null when the text is not one or
// any member is not a literal - a cell the template never read as a value is still a cell
// the count may only take when every member is one. The count rides the string-aware
// top-level split, so a comma inside a string never splits.
function cellCountOf(text) {
    const trimmed = text.trim();
    if (trimmed === '' || trimmed[0] !== '{' || trimmed[trimmed.length - 1] !== '}') return null;
    let depth = 0;
    let inString = false;
    let close = -1;
    for (let k = 0; k < trimmed.length; ) {
        const [next, inStringNow, quoted] = stringStep(trimmed, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        if (trimmed[k] === '{') depth += 1;
        else if (trimmed[k] === '}') {
            depth -= 1;
            if (depth === 0) {
                close = k;
                break;
            }
        }
        k += 1;
    }
    if (close !== trimmed.length - 1) return null;
    const parts = splitTopLevel(trimmed.slice(1, -1));
    let count = 0;
    for (let i = 0; i < parts.length; i += 1) {
        const member = parts[i].trim();
        if (member === '') {
            if (i < parts.length - 1) return null;
            continue;
        }
        if (!literalInfo(member).isLiteral) return null;
        count += 1;
    }
    return count > 0 ? count : null;
}

// ===========================================================================
// True when NAME is one of the grid's size lists - the names the size-list reader accepts.
function isSizeName(name) {
    return name === 'RowHeight' || name === 'ColumnWidth';
}

// ===========================================================================
// The size spec of a size matrix text: an array of elements, each an integer of 1 or more or
// the numel of a named input, or null when the text is neither. Nothing is evaluated.
function sizeSpecOf(text) {
    if (text === '' || text[0] !== '[' || text[text.length - 1] !== ']') return null;
    const inner = text.slice(1, -1);
    const elements = [];
    let k = 0;
    for (;;) {
        while (k < inner.length && /[\s,]/.test(inner[k])) k += 1;
        if (k >= inner.length) break;
        const rest = inner.slice(k);
        const integer = /^(\d+)(?![\d.])/.exec(rest);
        if (integer !== null) {
            const value = Number(integer[1]);
            if (value < 1) return null;
            elements.push({ kind: 'int', value });
            k += integer[0].length;
            continue;
        }
        const numel = /^numel\s*\(\s*([A-Za-z][A-Za-z0-9_]*)\s*\)/.exec(rest);
        if (numel === null) return null;
        elements.push({ kind: 'numel', name: numel[1] });
        k += numel[0].length;
    }
    return elements.length === 2 ? elements : null;   // a grid size is exactly [m, n]
}

// ===========================================================================
// The arguments of the call that TEXT holds, split at the commas that are not inside
// brackets and not inside a string. A pure copy of the classifier's own argument split:
// parseComponents keeps its reader private, and this module must never import it.
function callArgumentsOf(text, strict = false) {
    const open = text.indexOf('(');
    if (open < 0) return [];
    const n = text.length;
    let depth = 0;
    let inString = false;
    let close = -1;
    let k = open;
    while (k < n) {
        const [next, inStringNow, quoted] = stringStep(text, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        const c = text[k];
        if (c === '(' || c === '[' || c === '{') {
            depth += 1;
        } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
            if (depth === 0) {
                close = k;
                break;
            }
        }
        k += 1;
    }
    if (close <= open) return [];
    if (strict && withoutSemicolon(text.slice(close + 1).trim()) !== '') return [];
    return splitTopLevel(text.slice(open + 1, close));
}

// ===========================================================================
// The [lhs, rhs, has] of the first assignment in TEXT: split at the '=' that is not part of
// an operator and not inside brackets or a string. A pure copy of the classifier's own
// assignment split, kept here so no import cycle with parseComponents can form.
function splitAssignmentOf(text) {
    const n = text.length;
    let depth = 0;
    let inString = false;
    let k = 0;
    while (k < n) {
        const [next, inStringNow, quoted] = stringStep(text, k, inString);
        if (quoted) {
            k = next;
            inString = inStringNow;
            continue;
        }
        const c = text[k];
        if (c === '(' || c === '[' || c === '{') {
            depth += 1;
        } else if (c === ')' || c === ']' || c === '}') {
            depth -= 1;
        } else if (c === '=' && depth === 0) {
            const prev = lastSignificant(text.slice(0, k));
            const nextIsEqual = (k + 1 < n) && (text[k + 1] === '=');
            if (nextIsEqual || prev === '=' || prev === '<' || prev === '>' || prev === '~' || prev === '!') {
                k += 1;
                continue;
            }
            return [text.slice(0, k), text.slice(k + 1), true];
        }
        k += 1;
    }
    return ['', '', false];
}

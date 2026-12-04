// The rulers' lifecycle and the one layout read of a tick (the M2b slice, ruling C5), in Node:
// bindRulers needs a document, so it is exercised against a small fake - enough of one for the
// strips, the canvas and the session the bind reads - and the fakes observe what the real one
// only shows in a browser: that destroy() takes every listener down, and that a scroll tick
// takes its layout reads (the sizer's computed margin, the two strip boxes) before it writes
// any style - no read sitting behind a write of the same tick.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindRulers } from '../../src/web/rulers.mjs';

// A strip or the canvas: a style bag, a child list, and the listeners it was given.
function fakeElement(tag) {
    const listeners = {};
    const element = {
        tag,
        hidden: false,
        style: {},
        children: [],
        textContent: '',
        append(...kids) { element.children.push(...kids); },
        replaceChildren(...kids) { element.children = kids; },
        addEventListener(kind, fn) { (listeners[kind] ??= []).push(fn); },
        removeEventListener(kind, fn) {
            listeners[kind] = (listeners[kind] ?? []).filter((one) => one !== fn);
        },
        fire(kind) { for (const fn of listeners[kind] ?? []) fn(); },
        has(kind, fn) { return (listeners[kind] ?? []).includes(fn); },
    };
    return element;
}

// One bind over the fakes. The reads of getBoundingClientRect and the computed style are
// counted, and each is stamped with whether a style was already written in the running tick -
// a read after a write is the forced reflow ruling C5 forbids.
function bind() {
    const rx = fakeElement('.rx');
    const ry = fakeElement('.ry');
    const corner = fakeElement('.rcorner');
    const canvas = fakeElement('#canvas');
    canvas.scrollLeft = 0;
    canvas.scrollTop = 0;
    // marginOf reads the sizer's computed style through the scroller - the canvas here
    canvas.querySelector = () => fakeElement('#appSizer');
    const root = {
        ownerDocument: {
            createElement: () => fakeElement('span'),
            getElementById: () => null,               // no 标尺 switch: the rulers are always on
        },
        querySelector(selector) {
            return { '.rx': rx, '.ry': ry, '.rcorner': corner, '#canvas': canvas }[selector] ?? null;
        },
    };
    let reads = 0;
    let readsAfterWrite = 0;
    let writing = false;
    globalThis.getComputedStyle = (element) => {
        if (writing) readsAfterWrite += 1;
        reads += 1;
        element.tag;                                  // the sizer the way marginOf reads it
        return { marginLeft: '10', marginTop: '20' };
    };
    for (const element of [rx, ry, corner]) {
        Object.defineProperty(element, 'style', {
            value: new Proxy({}, {
                set(target, key, value) { writing = true; target[key] = value; return true; },
            }),
        });
    }
    for (const element of [rx, ry]) {
        element.getBoundingClientRect = () => {
            if (writing) readsAfterWrite += 1;
            reads += 1;
            return { height: 24, width: 24, left: 0, top: 0 };
        };
    }
    let draws = 0;
    const session = {
        // the tick's first call is the state: the flag of "a style was written" resets here
        state: () => { writing = false; return { zoom: 1, root: [1000, 800] }; },
        subscribe: (fn) => () => { draws = -1; },       // unsubscribe is observable
    };
    const original = globalThis.getComputedStyle;
    const handle = bindRulers(root, session);
    return {
        handle, rx, ry, canvas, session,
        counts: () => ({ reads, readsAfterWrite, draws }),
        announce() { draws += 1; },
        restore() { globalThis.getComputedStyle = original; },
    };
}

test('bindRulers answers a destroy() that removes its listeners', () => {
    const probe = bind();
    try {
        assert.equal(typeof probe.handle.destroy, 'function');

        probe.canvas.fire('scroll');
        assert.ok(probe.counts().reads > 3, 'a scroll draws while the bind stands');

        probe.handle.destroy();
        const before = probe.counts().reads;
        probe.canvas.fire('scroll');
        probe.announce();
        assert.equal(probe.counts().reads, before, 'a destroyed bind draws no more');
    } finally {
        probe.restore();
    }
});

test('a scroll tick takes its layout reads once, before any style is written', () => {
    const probe = bind();
    try {
        const after = probe.counts();
        // the strips' two boxes, plus the sizer's computed margin - one read of each per tick
        assert.equal(after.reads, 3);
        assert.equal(after.readsAfterWrite, 0, 'no layout read sits behind a write of the tick');

        probe.canvas.fire('scroll');
        const next = probe.counts();
        assert.equal(next.reads, 6, 'the next tick reads once more, not once per span');
        assert.equal(next.readsAfterWrite, 0);
    } finally {
        probe.restore();
    }
});

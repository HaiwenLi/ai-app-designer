// The guard test (W15): no file that git would take and no commit may hold a path or a name of
// this machine. The samples below are built at run time, because this file is committed too and
// the guard reads it like any other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = findRoot();
const rules = makeRules(os.userInfo().username, os.hostname());

function makeRules(account, host) {
    const wholeWord = (name) => new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`, 'i');
    return [
        ['drive', /(?<![A-Za-z])[A-Za-z]:[\\/]/],
        ['unc', /\\\\[A-Za-z0-9._-]+\\/],
        ['home', /\/home\//],
        ['users', /\/Users\//],
        ['account', wholeWord(account)],
        ['host', wholeWord(host)],
    ];
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Every rule match in the text, rule by rule, in the order the text holds them.
function scan(rulesToRun, text) {
    const hits = [];
    for (const [rule, pattern] of rulesToRun) {
        const regex = new RegExp(pattern.source, 'gi');
        let match;
        while ((match = regex.exec(text)) !== null) {
            hits.push({ rule, hit: match[0], line: 1 });
            if (match.index === regex.lastIndex) regex.lastIndex += 1;
        }
    }
    return hits;
}

// The working file, one scan per line so every hit carries its 1-based line. A file with a NUL
// byte among its first 8,000 bytes is binary and let alone.
function scanFile(file) {
    const bytes = fs.readFileSync(path.join(root, file));
    if (bytes.subarray(0, 8000).includes(0)) return [];
    const hits = [];
    const lines = bytes.toString('utf8').split(/\r\n|\n|\r/);
    for (let i = 0; i < lines.length; i += 1) {
        for (const hit of scan(rules, lines[i])) hits.push({ ...hit, line: i + 1 });
    }
    return hits;
}

function git(args) {
    const out = spawnSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' });
    if (out.error) throw out.error;
    return out;
}

function gitFiles() {
    const out = git(['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
    return out.stdout.split('\0').filter((file) => file !== '');
}

function gitCommitMessages() {
    const out = git(['log', '--format=%B%x00']);
    if (out.status !== 0) return []; // a repository without commits has no messages
    return out.stdout.split('\0').filter((message) => message.trim() !== '');
}

function gitCommitNames() {
    const out = git(['log', '--format=%an%x09%cn']);
    if (out.status !== 0) return []; // ... and no names either
    return commitNamesOf(out.stdout);
}

// The pure reader of the output of `git log --format=%an%x09%cn`: one pair of names per line, the
// author then the committer split at the tab, empty lines dropped.
function commitNamesOf(text) {
    return text.split(/\r?\n/)
        .filter((line) => line.trim() !== '')
        .map((line) => line.split('\t'));
}

function findRoot() {
    let folder = path.dirname(fileURLToPath(import.meta.url));
    while (!fs.existsSync(path.join(folder, '.git'))) {
        const parent = path.dirname(folder);
        if (parent === folder) throw new Error('the guard test is not inside a git repository');
        folder = parent;
    }
    return folder;
}

test('the rules hit what they are for and let the rest alone', () => {
    const hits = (text) => scan(rules, text).map((h) => h.rule);
    // The samples are built at run time: this file is committed, and the guard reads every committed file.
    const bs = String.fromCharCode(92), colon = ':', slash = '/';
    assert.deepEqual(hits(`see D${colon}${bs}a${bs}b and C${colon}${slash}x`), ['drive', 'drive']);
    assert.deepEqual(hits('http://127.0.0.1:3000/ and a C: drive'), []);
    assert.deepEqual(hits(`${bs}${bs}server${bs}share`), ['unc']);
    assert.deepEqual(hits(`/${'home'}/u and /${'Users'}/u`), ['home', 'users']);
    assert.deepEqual(hits(`signed ${os.userInfo().username} and ${os.hostname()} today`), ['account', 'host']);
});

test('a name holding a metacharacter is still refused', () => {
    // built at run time, as the samples above are: this file is committed, and the guard reads every committed file.
    const plus = String.fromCharCode(43), dot = String.fromCharCode(46);
    const rulesToRun = makeRules(`u${plus}v`, 'a-host');
    assert.deepEqual(scan(rulesToRun, `signed u${plus}v today`).map((h) => h.rule), ['account']);
    assert.deepEqual(scan(rulesToRun, 'signed uuuv today'), []);      // '+' is a literal, not a quantifier

    const dotted = makeRules(`u${dot}v`, 'a-host');
    assert.deepEqual(scan(dotted, `signed u${dot}v today`).map((h) => h.rule), ['account']);
    assert.deepEqual(scan(dotted, 'signed uXv today'), []);           // '.' is a literal, not any character
});

test('no file that git would take holds a path or a name of the machine', () => {
    const files = gitFiles();        // git ls-files --cached --others --exclude-standard -z, at the root of the repository
    assert.ok(files.includes('README.md'));
    const hits = files.flatMap((file) => scanFile(file).map((h) => `${file}:${h.line} ${h.rule} ${h.hit}`));
    assert.deepEqual(hits, [], hits.join('\n'));
});

test('commit messages are clean and no commit carries the account name', () => {
    const account = os.userInfo().username.toLowerCase();
    for (const message of gitCommitMessages()) assert.deepEqual(scan(rules, message), []);
    for (const [author, committer] of gitCommitNames()) {
        assert.notEqual(author.toLowerCase(), account);
        assert.notEqual(committer.toLowerCase(), account);
    }
});

test('the names of every commit are read from the log', () => {
    const log = ['Alice\tAlice', 'Bob\tBob', 'Carol\tDominic'].join('\n') + '\n';
    assert.deepEqual(commitNamesOf(log), [['Alice', 'Alice'], ['Bob', 'Bob'], ['Carol', 'Dominic']]);
    assert.deepEqual(commitNamesOf(''), []);
});

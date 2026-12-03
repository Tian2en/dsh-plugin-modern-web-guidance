'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { detectWebProject, webDependencyHit } = require('../dsh/index.js');

/**
 * Build an in-memory fs seam for detectWebProject.
 *
 * @param {Record<string, string>} entries absolute path -> file content ('' for
 *   a directory marker such as `.git`)
 */
function fakeFs(entries) {
  const files = new Map();
  for (const [file, content] of Object.entries(entries)) files.set(path.resolve(file), content);
  return {
    statSync(target) {
      const resolved = path.resolve(target);
      if (files.has(resolved)) {
        const content = files.get(resolved) || '';
        return {
          isFile: () => true,
          isDirectory: () => false,
          size: Buffer.byteLength(content),
        };
      }
      const err = new Error(`ENOENT: ${resolved}`);
      err.code = 'ENOENT';
      throw err;
    },
    existsSync(target) {
      return files.has(path.resolve(target));
    },
    readFileSync(target) {
      const resolved = path.resolve(target);
      if (!files.has(resolved)) {
        const err = new Error(`ENOENT: ${resolved}`);
        err.code = 'ENOENT';
        throw err;
      }
      return files.get(resolved);
    },
  };
}

function manifest(value) {
  return JSON.stringify(value, null, 2);
}

// Resolve the fixture roots so they match the plugin's own path.resolve call,
// including the drive letter on Windows.
const PROJECT = path.resolve(path.sep, 'proj', 'app');
const NESTED = path.join(PROJECT, 'src', 'components');

test('detects a web dependency in dependencies', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({ dependencies: { react: '^18.0.0' } }),
  });
  const hit = detectWebProject(PROJECT, { fs: seam });
  assert.ok(hit);
  assert.equal(hit.reason, 'react');
  assert.equal(hit.root, PROJECT);
});

test('detects a framework in devDependencies', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({ devDependencies: { vite: '^5.0.0' } }),
  });
  assert.equal(detectWebProject(PROJECT, { fs: seam }).reason, 'vite');
});

test('detects a bundler named only in a script', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({ scripts: { dev: 'vite --host' } }),
  });
  assert.equal(detectWebProject(PROJECT, { fs: seam }).reason, 'scripts.dev');
});

test('detects a browser entry point field', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({ browser: 'src/browser.js' }),
  });
  assert.equal(detectWebProject(PROJECT, { fs: seam }).reason, 'browser');
});

test('detects an index.html marker without a package.json', () => {
  const seam = fakeFs({ [path.join(PROJECT, 'index.html')]: '<!doctype html>' });
  const hit = detectWebProject(PROJECT, { fs: seam });
  assert.ok(hit);
  assert.equal(hit.reason, 'index.html');
});

test('detects a framework config file', () => {
  const seam = fakeFs({ [path.join(PROJECT, 'vite.config.ts')]: 'export default {}' });
  assert.equal(detectWebProject(PROJECT, { fs: seam }).reason, 'vite.config.ts');
});

test('walks up from a nested directory', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({ dependencies: { vue: '^3.0.0' } }),
    [path.join(NESTED, 'index.html')]: '<div></div>',
  });
  const hit = detectWebProject(NESTED, { fs: seam });
  assert.ok(hit);
  // The nearest evidence wins: index.html lives closer than the manifest.
  assert.equal(hit.root, NESTED);
  assert.equal(hit.reason, 'index.html');
});

test('ignores a backend-only package.json', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({
      dependencies: { express: '^4.0.0', pg: '^8.0.0' },
      scripts: { start: 'node server.js', test: 'node --test' },
    }),
  });
  assert.equal(detectWebProject(PROJECT, { fs: seam }), null);
});

test('stops at the repository boundary', () => {
  const seam = fakeFs({
    // A worktree marker file (not a directory) is still a boundary.
    [path.join(NESTED, '.git')]: 'gitdir: ../.git/worktrees/app',
    [path.join(PROJECT, 'package.json')]: manifest({ dependencies: { svelte: '^4.0.0' } }),
  });
  assert.equal(detectWebProject(NESTED, { fs: seam }), null);
  // Disabling the boundary lets the same walk find the ancestor manifest.
  assert.ok(detectWebProject(NESTED, { fs: seam, stopAtRepoBoundary: false }));
});

test('checks the boundary level before stopping', () => {
  const seam = fakeFs({
    [NESTED]: '',
    [path.join(NESTED, '.git')]: '',
    [path.join(NESTED, 'package.json')]: manifest({ dependencies: { lit: '^3.0.0' } }),
  });
  assert.equal(detectWebProject(NESTED, { fs: seam }).reason, 'lit');
});

test('respects maxDepth', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: manifest({ dependencies: { astro: '^4.0.0' } }),
  });
  assert.equal(detectWebProject(NESTED, { fs: seam, maxDepth: 1 }), null);
  assert.ok(detectWebProject(NESTED, { fs: seam, maxDepth: 3 }));
});

test('survives malformed JSON and still finds a quoted dependency', () => {
  const seam = fakeFs({
    [path.join(PROJECT, 'package.json')]: '{\n  // comment\n  "dependencies": { "preact": "^10.0.0" },\n}',
  });
  const hit = detectWebProject(PROJECT, { fs: seam });
  assert.ok(hit);
  assert.equal(hit.reason, 'preact');
});

test('returns null for unusable input', () => {
  const seam = fakeFs({});
  assert.equal(detectWebProject('', { fs: seam }), null);
  assert.equal(detectWebProject('   ', { fs: seam }), null);
  assert.equal(detectWebProject(undefined, { fs: seam }), null);
  assert.equal(detectWebProject(PROJECT, { fs: seam }), null);
});

test('a throwing or partial fs seam never propagates', () => {
  const seam = {
    statSync() {
      throw new Error('boom');
    },
  };
  assert.equal(detectWebProject(PROJECT, { fs: seam }), null);
});

test('webDependencyHit is independent of versions and lockfiles', () => {
  assert.equal(webDependencyHit({ dependencies: { react: 'file:../react' } }), 'react');
  assert.equal(webDependencyHit({ dependencies: { express: '^4.0.0' } }), null);
  assert.equal(webDependencyHit(null), null);
  assert.equal(webDependencyHit({}), null);
});

test('the real-fs result is memoized for repeated prompt assembly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-detect-'));
  const manifestFile = path.join(dir, 'package.json');
  try {
    fs.writeFileSync(manifestFile, manifest({ dependencies: { react: '^18.0.0' } }), 'utf8');
    detectWebProject.clearCache();
    assert.ok(detectWebProject(dir));

    // Within the TTL the cached answer survives the file disappearing, which is
    // exactly what keeps per-step prompt assembly cheap.
    fs.unlinkSync(manifestFile);
    assert.ok(detectWebProject(dir));

    detectWebProject.clearCache();
    assert.equal(detectWebProject(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { parseFrontmatterDescription, stripFrontmatter } = require('../dsh/index.js');

const ROOT = path.resolve(__dirname, '..');
const SKILLS = path.join(ROOT, 'skills');
const REFERENCES = path.join(SKILLS, 'modern-web-guidance', 'references');
const catalog = JSON.parse(fs.readFileSync(path.join(REFERENCES, 'catalog.json'), 'utf8'));

function walk(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

const guideFiles = walk(REFERENCES).filter((file) => file.endsWith('.md')
  && path.dirname(file) !== REFERENCES);

test('the catalog and the reference tree agree', () => {
  assert.ok(Array.isArray(catalog.guides));
  assert.equal(catalog.guides.length, guideFiles.length);
  assert.ok(catalog.guides.length >= 200, `expected the full corpus, found ${catalog.guides.length}`);
  assert.equal(catalog.generated.guides, catalog.guides.length);

  const categories = new Set(catalog.guides.map((guide) => guide.category));
  assert.equal(categories.size, 17);
  assert.equal(catalog.generated.categories, 17);

  for (const guide of catalog.guides) {
    assert.equal(typeof guide.id, 'string');
    assert.equal(typeof guide.summary, 'string');
    assert.ok(guide.summary.trim().length > 0, `${guide.id} has no summary`);
    assert.equal(guide.path, `${guide.category}/${guide.id}.md`);
    assert.ok(fs.existsSync(path.join(REFERENCES, guide.path)), `${guide.path} is missing`);
  }
});

test('every guide file is catalogued', () => {
  const ids = new Set(catalog.guides.map((guide) => guide.id));
  for (const file of guideFiles) {
    const id = path.basename(file, '.md');
    assert.ok(ids.has(id), `${path.relative(REFERENCES, file)} is not in catalog.json`);
  }
});

test('no guide invokes the upstream CLI any more', () => {
  const offenders = [];
  for (const file of walk(SKILLS)) {
    if (!file.endsWith('.md')) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (/npx\s+(?:-y\s+)?modern-web-guidance/.test(text)) offenders.push(path.relative(SKILLS, file));
  }
  assert.deepEqual(offenders, []);
});

test('rewritten cross-references point at local files', () => {
  const linkPattern = /\[[^\]]*\]\(([^)\s]+)\)/g;
  const broken = [];
  for (const file of guideFiles) {
    const text = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = linkPattern.exec(text)) !== null) {
      const target = match[1];
      if (/^(?:[a-z]+:|#)/i.test(target)) continue;
      const clean = target.split('#')[0];
      if (!clean || !clean.endsWith('.md')) continue;
      if (!fs.existsSync(path.resolve(path.dirname(file), clean))) {
        broken.push(`${path.relative(REFERENCES, file)} -> ${clean}`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('the localized corpus keeps upstream guidance text', () => {
  // Spot-check that bodies were copied rather than regenerated: the dialog
  // guide must still carry its upstream DO/DON'T markers and code fences.
  const dialog = fs.readFileSync(path.join(REFERENCES, 'ui-components', 'dialog.md'), 'utf8');
  assert.ok(dialog.length > 2000, 'dialog guide looks truncated');
  assert.match(dialog, /\*\*(?:DO|DON'T|DO NOT)/);
  assert.match(dialog, /```/);
});

test('CATALOG.md lists every guide exactly once', () => {
  const markdown = fs.readFileSync(path.join(REFERENCES, 'CATALOG.md'), 'utf8');
  // Count list entries only: a summary may legitimately mention another guide id.
  const listed = new Map();
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^-\s+`([^`]+)`\s+—/.exec(line);
    if (!match) continue;
    listed.set(match[1], (listed.get(match[1]) || 0) + 1);
  }

  for (const guide of catalog.guides) {
    const count = listed.get(guide.id) || 0;
    assert.equal(count, 1, `CATALOG.md has ${count} entries for ${guide.id}`);
  }
  assert.equal(listed.size, catalog.guides.length);
  assert.match(markdown, new RegExp(String(catalog.guides.length)));
});

test('the legacy audit reference is present and honest about its scope', () => {
  const file = path.join(REFERENCES, 'legacy-audit.md');
  assert.ok(fs.existsSync(file));
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /legacy-scan/i);
  // The adapted audit must not pretend to be the upstream deterministic scanner.
  assert.match(text, /not part of this package/i);
  assert.match(text, /no scanner/i);
  assert.match(text, /Pattern seeds/i);
});

test('legacy-audit guide paths resolve', () => {
  const text = fs.readFileSync(path.join(REFERENCES, 'legacy-audit.md'), 'utf8');
  const paths = [...text.matchAll(/references\/((?:[\w-]+\/)*[\w.-]+\.md)/g)].map((match) => match[1]);
  assert.ok(paths.length >= 10, `expected several cited guides, found ${paths.length}`);
  for (const rel of paths) {
    assert.ok(fs.existsSync(path.join(REFERENCES, rel)), `legacy-audit cites missing ${rel}`);
  }
});

test('each bundled skill has parseable frontmatter and a real body', () => {
  const dirs = fs.readdirSync(SKILLS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.deepEqual(dirs.sort(), ['chrome-extensions', 'modern-web-guidance']);

  for (const name of dirs) {
    const raw = fs.readFileSync(path.join(SKILLS, name, 'SKILL.md'), 'utf8');
    const description = parseFrontmatterDescription(raw);
    assert.ok(description, `${name}: description not parsed from frontmatter`);
    assert.ok(description.length > 80, `${name}: description is too short to route on`);
    const body = stripFrontmatter(raw);
    assert.ok(body.startsWith('#'), `${name}: body should start with a heading`);
    assert.doesNotMatch(body, /^name:/);
  }
});

test('the web guidance skill stays small enough for an L1 document', () => {
  const raw = fs.readFileSync(path.join(SKILLS, 'modern-web-guidance', 'SKILL.md'), 'utf8');
  const body = stripFrontmatter(raw);
  assert.ok(body.length < 16 * 1024, `SKILL.md body is ${body.length} bytes`);
  assert.ok(body.length > 1000, 'SKILL.md body is suspiciously small');
  // The workflow must stay actionable: catalog search, guide reading, verification.
  assert.match(body, /CATALOG\.md/);
  assert.match(body, /references\//);
  assert.match(body, /Baseline/);
});

test('the chrome extension skill ships its references', () => {
  const dir = path.join(SKILLS, 'chrome-extensions', 'references');
  const files = walk(dir).filter((file) => file.endsWith('.md'));
  assert.ok(files.length >= 20, `expected the extension references, found ${files.length}`);
  assert.ok(files.some((file) => file.includes(`${path.sep}extensions${path.sep}`)));
  assert.ok(files.some((file) => file.includes(`${path.sep}webstore${path.sep}`)));
});

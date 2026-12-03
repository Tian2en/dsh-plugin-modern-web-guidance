#!/usr/bin/env node
'use strict';

/**
 * Structural checks for @dsh/plugin-modern-web-guidance.
 *
 * Run with `node scripts/validate.js` (or `pnpm validate`). Exit code 0 means
 * every check passed; a non-zero exit prints each failure with the file that
 * caused it. No dependencies, no network, no writes.
 */

const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const SKILLS = path.join(ROOT, 'skills');
const REFERENCES = path.join(SKILLS, 'modern-web-guidance', 'references');
const MAX_ICON_BYTES = 256 * 1024;
const MAX_DETAIL_BYTES = 1024 * 1024;
// The L1 document is loaded on every trigger, so it is kept small on purpose.
const MAX_SKILL_BYTES = 16 * 1024;

const failures = [];
const warnings = [];

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function read(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function exists(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function walk(dir) {
  const found = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

// ---------------------------------------------------------------- manifest ---

function checkManifest() {
  const raw = read(path.join(ROOT, 'package.json'));
  if (raw === null) {
    fail('package.json: missing');
    return null;
  }

  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (err) {
    fail(`package.json: invalid JSON (${err.message})`);
    return null;
  }

  for (const field of ['name', 'version', 'description', 'license', 'main', 'icon']) {
    if (typeof manifest[field] !== 'string' || manifest[field].trim() === '') {
      fail(`package.json: missing required string field "${field}"`);
    }
  }

  const patch = manifest.dsh && manifest.dsh.bundle && manifest.dsh.bundle.patch;
  if (typeof patch !== 'string') fail('package.json: dsh.bundle.patch is not declared');
  else if (!exists(path.join(ROOT, patch))) fail(`package.json: patch file not found (${patch})`);

  const enginesDsh = manifest.engines && manifest.engines.dsh;
  if (typeof enginesDsh !== 'string' || !/^[\^~><=]|\d/.test(enginesDsh)) {
    fail('package.json: engines.dsh must be a SemVer range string');
  }

  const entry = manifest.main;
  if (typeof entry === 'string' && !exists(path.join(ROOT, entry))) {
    fail(`package.json: main file not found (${entry})`);
  }

  const exportsMap = manifest.exports || {};
  for (const [key, target] of Object.entries(exportsMap)) {
    if (typeof target !== 'string' || target.includes('*')) continue;
    if (!exists(path.join(ROOT, target))) fail(`package.json: exports["${key}"] target not found (${target})`);
  }

  for (const locale of ['locale/en.json', 'locale/zh.json']) {
    if (!exists(path.join(ROOT, locale))) fail(`package.json: locale not found (${locale})`);
  }

  for (const required of ['LICENSE', 'NOTICE', 'README.md']) {
    if (!exists(path.join(ROOT, required))) fail(`package.json: expected ${required} in the package root`);
  }

  const files = manifest.files || [];
  for (const required of ['package.json', 'cordis.patch.yml', 'dsh/index.js', 'skills', 'locale/*.json', 'icon.svg']) {
    if (!files.includes(required)) fail(`package.json: files[] omits "${required}"`);
  }

  return manifest;
}

function checkPatch(manifest) {
  const raw = read(path.join(ROOT, 'cordis.patch.yml'));
  if (raw === null) {
    fail('cordis.patch.yml: missing');
    return;
  }
  if (!/^\s*-\s*insert:/m.test(raw)) fail('cordis.patch.yml: no top-level "- insert:" entry');
  if (!/^\s*-\s*id:\s*\S+/m.test(raw)) fail('cordis.patch.yml: no plugin row id');
  if (manifest && typeof manifest.name === 'string' && !raw.includes(manifest.name)) {
    fail(`cordis.patch.yml: does not reference the package name (${manifest.name})`);
  }
  if (!/config:\s*(\{\}|$)/m.test(raw)) fail('cordis.patch.yml: plugin row has no config block');
}

function checkIcon() {
  const file = path.join(ROOT, 'icon.svg');
  const raw = read(file);
  if (raw === null) {
    fail('icon.svg: missing');
    return;
  }
  let size = 0;
  try {
    size = fs.statSync(file).size;
  } catch {
    size = 0;
  }
  if (size > MAX_ICON_BYTES) fail(`icon.svg: ${size} bytes exceeds ${MAX_ICON_BYTES}`);
  if (!/^\s*(<\?xml[^>]*>\s*)?<svg\b/.test(raw)) fail('icon.svg: does not start with an <svg> element');
  if (!/viewBox="/.test(raw)) warn('icon.svg: no viewBox (scaling may be inconsistent)');
}

// ------------------------------------------------------------------ locale ---

function checkLocale() {
  for (const name of ['en.json', 'zh.json']) {
    const file = path.join(ROOT, 'locale', name);
    const raw = read(file);
    if (raw === null) {
      fail(`locale/${name}: missing`);
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      fail(`locale/${name}: invalid JSON (${err.message})`);
      continue;
    }
    const meta = parsed && parsed.meta;
    if (!meta || typeof meta !== 'object') {
      fail(`locale/${name}: missing "meta" object`);
      continue;
    }
    for (const field of ['title', 'description']) {
      if (typeof meta[field] !== 'string' || meta[field].trim() === '') {
        fail(`locale/${name}: missing meta.${field}`);
      }
    }
    if (meta && meta.detail) {
      const detail = path.join(ROOT, meta.detail);
      if (!exists(detail)) fail(`locale/${name}: meta.detail not found (${meta.detail})`);
    }
  }

  const en = read(path.join(ROOT, 'locale', 'en.json'));
  if (en) {
    try {
      const title = JSON.parse(en).meta.title;
      // Sentence case: first letter upper, no Title Case words after the first.
      const words = String(title).split(/\s+/).slice(1);
      if (words.some((word) => /^[A-Z][a-z]+$/.test(word) && !['Guidance', 'Web'].includes(word))) {
        warn(`locale/en.json: meta.title "${title}" is not sentence case`);
      }
    } catch {
      /* reported above */
    }
  }
}

// ------------------------------------------------------------------ skills ---

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function skillDirectories() {
  let entries;
  try {
    entries = fs.readdirSync(SKILLS, { withFileTypes: true });
  } catch {
    fail('skills/: missing or unreadable');
    return [];
  }
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

function checkSkillDocuments() {
  const names = skillDirectories();
  if (names.length === 0) fail('skills/: no skill directories found');

  for (const name of names) {
    const dir = path.join(SKILLS, name);
    const file = path.join(dir, 'SKILL.md');
    const raw = read(file);
    if (raw === null) {
      fail(`skills/${name}: SKILL.md missing`);
      continue;
    }

    const block = FRONTMATTER.exec(raw.replace(/^\uFEFF/, ''));
    if (!block) {
      fail(`skills/${name}: SKILL.md has no YAML frontmatter block`);
      continue;
    }
    const front = block[1];
    if (!/^name:\s*\S+/m.test(front)) fail(`skills/${name}: frontmatter has no name`);
    if (!/^description:/m.test(front)) fail(`skills/${name}: frontmatter has no description`);
    const declared = /^name:\s*(.+)$/m.exec(front);
    if (declared && declared[1].trim().replace(/^['"]|['"]$/g, '') !== name) {
      fail(`skills/${name}: frontmatter name "${declared[1].trim()}" does not match its directory`);
    }

    const body = raw.slice(block[0].length).trim();
    if (body === '') fail(`skills/${name}: SKILL.md body is empty`);
    if (name === 'modern-web-guidance' && body.length > MAX_SKILL_BYTES) {
      fail(`skills/${name}: SKILL.md body is ${body.length} bytes, over the ${MAX_SKILL_BYTES} budget`);
    }
    if (!/^#\s+/m.test(body)) warn(`skills/${name}: SKILL.md body has no H1 heading`);
  }

  return names;
}

// ---------------------------------------------------------------- corpus -----

function checkCorpus() {
  const catalogFile = path.join(REFERENCES, 'catalog.json');
  const raw = read(catalogFile);
  if (raw === null) {
    fail('references/catalog.json: missing');
    return;
  }

  let catalog;
  try {
    catalog = JSON.parse(raw);
  } catch (err) {
    fail(`references/catalog.json: invalid JSON (${err.message})`);
    return;
  }

  const guides = Array.isArray(catalog.guides) ? catalog.guides : null;
  if (!guides || guides.length === 0) {
    fail('references/catalog.json: no guides array');
    return;
  }
  if (catalog.generated && catalog.generated.guides !== guides.length) {
    fail(`references/catalog.json: generated.guides (${catalog.generated.guides}) != guides length (${guides.length})`);
  }

  const missingFiles = [];
  const ids = new Set();
  const categories = new Map();
  for (const guide of guides) {
    if (!guide || typeof guide.id !== 'string' || typeof guide.path !== 'string') {
      fail('references/catalog.json: guide entry without id/path');
      continue;
    }
    if (ids.has(guide.id)) fail(`references/catalog.json: duplicate guide id "${guide.id}"`);
    ids.add(guide.id);
    if (!exists(path.join(REFERENCES, guide.path))) missingFiles.push(guide.path);
    categories.set(guide.category, (categories.get(guide.category) || 0) + 1);
    if (typeof guide.summary !== 'string' || guide.summary.trim() === '') {
      fail(`references/catalog.json: guide "${guide.id}" has no summary`);
    } else if (guide.summary.length > 220) {
      warn(`references/catalog.json: guide "${guide.id}" summary is ${guide.summary.length} chars`);
    }
  }
  if (missingFiles.length > 0) {
    fail(`references/catalog.json: ${missingFiles.length} catalog paths do not exist (first: ${missingFiles[0]})`);
  }

  const onDisk = walk(REFERENCES).filter((file) => file.endsWith('.md')
    && path.basename(path.dirname(file)) !== 'references'
    && !file.endsWith(`${path.sep}CATALOG.md`)
    && !file.endsWith(`${path.sep}legacy-audit.md`));
  if (onDisk.length !== guides.length) {
    fail(`references/: ${onDisk.length} guide files on disk but ${guides.length} catalog entries`);
  }

  for (const file of onDisk) {
    const id = path.basename(file, '.md');
    if (!ids.has(id)) fail(`references/${path.relative(REFERENCES, file).replace(/\\/g, '/')}: not listed in catalog.json`);
    const category = path.basename(path.dirname(file));
    if (!categories.has(category)) fail(`references/${category}/: category has no catalog entries`);
  }

  const markdown = read(path.join(REFERENCES, 'CATALOG.md'));
  if (markdown === null) fail('references/CATALOG.md: missing');
  else {
    for (const id of ids) {
      if (!markdown.includes(`\`${id}\``)) fail(`references/CATALOG.md: no line for guide "${id}"`);
    }
    if (!markdown.includes(String(guides.length))) {
      warn(`references/CATALOG.md: does not mention the total guide count (${guides.length})`);
    }
  }

  if (!exists(path.join(REFERENCES, 'legacy-audit.md'))) {
    fail('references/legacy-audit.md: missing');
  }

  // The CLI is not part of this package: any surviving invocation would make
  // the skill depend on network access and npm permissions.
  const withCli = [];
  for (const file of walk(SKILLS)) {
    if (!file.endsWith('.md')) continue;
    const text = read(file);
    if (text && /npx\s+(?:-y\s+)?modern-web-guidance/.test(text)) {
      withCli.push(path.relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
  if (withCli.length > 0) {
    fail(`skills/: ${withCli.length} files still invoke the npx CLI (first: ${withCli[0]})`);
  }

  return { guides, categories };
}

function checkMarkdownLinks() {
  const linkPattern = /\[[^\]]*\]\(([^)\s]+)\)/g;
  const broken = [];
  let checked = 0;
  for (const file of walk(SKILLS)) {
    if (!file.endsWith('.md')) continue;
    const text = read(file);
    if (!text) continue;
    let match;
    while ((match = linkPattern.exec(text)) !== null) {
      const target = match[1];
      if (/^(?:[a-z]+:|#|\/)/i.test(target)) continue; // absolute, anchor, or scheme
      const clean = target.split('#')[0];
      if (!clean || !/\.md$/.test(clean)) continue;
      checked += 1;
      const resolved = path.resolve(path.dirname(file), clean);
      if (!exists(resolved)) {
        broken.push(`${path.relative(ROOT, file).replace(/\\/g, '/')} -> ${clean}`);
      }
    }
  }
  if (broken.length > 0) {
    fail(`skills/: ${broken.length} broken relative links of ${checked} checked (first: ${broken[0]})`);
  }
  return { checked, broken: broken.length };
}

// ------------------------------------------------------------------- docs ---

function checkDocs() {
  const detail = path.join(ROOT, 'docs', 'DETAIL.md');
  const raw = read(detail);
  if (raw === null) {
    fail('docs/DETAIL.md: missing');
  } else {
    let size = 0;
    try {
      size = fs.statSync(detail).size;
    } catch {
      size = 0;
    }
    if (size > MAX_DETAIL_BYTES) fail(`docs/DETAIL.md: ${size} bytes exceeds ${MAX_DETAIL_BYTES}`);
    if (!/^#\s+/m.test(raw)) fail('docs/DETAIL.md: no H1 heading');
  }

  if (!exists(path.join(ROOT, 'docs', 'guide-matrix.md'))) fail('docs/guide-matrix.md: missing');
  if (!exists(path.join(ROOT, 'README.en.md'))) fail('README.en.md: missing');
  if (!exists(path.join(ROOT, 'scripts', 'build-corpus.mjs'))) fail('scripts/build-corpus.mjs: missing');
}

function checkStrayFiles() {
  // Anything executable or generated that belongs in scripts/ must not sit in
  // the reference tree, where the model reads files.
  for (const file of walk(REFERENCES)) {
    const base = path.basename(file);
    if (/\.(?:mjs|cjs|js|ts|json|sh|ps1|yml|yaml)$/.test(base) && base !== 'catalog.json') {
      fail(`references/${base}: unexpected non-Markdown file in the reference tree`);
    }
  }
  for (const file of walk(path.join(ROOT, 'tests'))) {
    if (!/\.test\.js$/.test(file)) warn(`tests/${path.basename(file)}: does not match *.test.js`);
  }
}

// ------------------------------------------------------------------- main ----

function main() {
  const manifest = checkManifest();
  checkPatch(manifest);
  checkIcon();
  checkLocale();
  checkSkillDocuments();
  const corpus = checkCorpus();
  const links = checkMarkdownLinks();
  checkDocs();
  checkStrayFiles();

  const guideCount = corpus && corpus.guides ? corpus.guides.length : 0;
  const categoryCount = corpus && corpus.categories ? corpus.categories.size : 0;

  for (const message of warnings) console.warn(`warn  ${message}`);
  if (failures.length > 0) {
    for (const message of failures) console.error(`fail  ${message}`);
    console.error(`\n${failures.length} check(s) failed, ${warnings.length} warning(s).`);
    process.exit(1);
  }

  console.log(`ok    ${guideCount} guides across ${categoryCount} categories`);
  console.log(`ok    ${Object.keys(manifest.exports || {}).length} exported entries, patch + locales + icon present`);
  console.log(`ok    0 lingering npx calls, ${links.broken} broken of ${links.checked} links, 0 stray files`);
  console.log(`done  ${warnings.length} warning(s)`);
}

main();

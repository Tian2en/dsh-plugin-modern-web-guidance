#!/usr/bin/env node
/**
 * build-corpus.mjs
 *
 * Rebuilds the Modern Web Guidance reference corpus for this DSH plugin:
 *   <out>/<category>/<id>.md   (217 guides, one directory per discipline)
 *   <out>/CATALOG.md           (grep-first index: id -> one-line summary)
 *   <out>/catalog.json         (machine readable index)
 *
 * Guide bodies are copied verbatim (UTF-8, original line endings) except for
 * cross references, which are rewritten from the CLI invocation form
 *
 *   `some-id` (via `npx -y modern-web-guidance@latest retrieve "some-id"`)
 *
 * into a relative Markdown link that resolves inside the corpus, so the corpus
 * is fully offline and self-contained.
 *
 * Zero dependencies, Node 18+.
 *
 * Usage:
 *   node scripts/build-corpus.mjs
 *   node scripts/build-corpus.mjs --source <upstream>/skills/modern-web-guidance --out <plugin>/skills/modern-web-guidance/references
 *   node scripts/build-corpus.mjs --dry-run
 *
 * Idempotent: <out>/<category>/ is deleted and rebuilt, CATALOG.md / catalog.json
 * are overwritten. Other files directly in <out> (e.g. legacy-audit.md) are left
 * untouched.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(HERE, '..');

const DEFAULT_SOURCE = path.resolve(
  PLUGIN_ROOT,
  '../temp/mwg-upstream-v1.0.5/modern-web-guidance-1.0.5/skills/modern-web-guidance'
);
const DEFAULT_OUT = path.join(PLUGIN_ROOT, 'skills/modern-web-guidance/references');

/** Used only if the upstream metadata files cannot be read. */
const FALLBACK_META = {
  name: 'modern-web-guidance',
  version: '1.0.5',
  skillVersion: '2026_12_03-43a3eefc',
  url: 'https://github.com/GoogleChrome/modern-web-guidance',
};

const CLI_MARKER = 'npx -y modern-web-guidance';

const LINK_RE = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

// ---------------------------------------------------------------- utilities

function log(...args) {
  console.log(...args);
}

function parseArgs(argv) {
  const opts = { source: DEFAULT_SOURCE, out: DEFAULT_OUT, dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--source') opts.source = path.resolve(argv[++i] ?? '');
    else if (a === '--out') opts.out = path.resolve(argv[++i] ?? '');
    else if (a === '--dry-run') opts.dryRun = true;
    else throw new Error(`Unknown argument: ${a} (use --help)`);
  }
  return opts;
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function readText(p) {
  return fs.readFileSync(p, 'utf8');
}

/**
 * Flattens inline Markdown to plain text. Angle brackets are kept on purpose:
 * in this corpus they are literal HTML element names (`<form>`, `<!DOCTYPE html>`),
 * not markup to drop.
 */
function stripMarkdown(src) {
  let s = String(src);
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/`([^`]*)`/g, '$1');
  s = s.replace(/(\*\*|__)([\s\S]*?)\1/g, '$2');
  s = s.replace(/\*([^*]+)\*/g, '$1');
  s = s.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm, '');
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  s = s.replace(/\s+/g, ' ');
  return s.trim();
}

/** Truncates to <= limit characters, preferring a word boundary. */
function clip(text, limit = 200) {
  const s = text.trim();
  if (s.length <= limit) return s;
  let cut = s.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  if (space > limit * 0.6) cut = cut.slice(0, space);
  cut = cut.replace(/[\s,;:.\-–—]+$/, '');
  return `${cut}…`;
}

function titleOf(markdown) {
  const m = /^#\s+(.+?)\s*$/m.exec(markdown);
  return m ? stripMarkdown(m[1]) : '';
}

/**
 * Earliest usable summary candidate from a guide body.
 *
 * Walks the document in order and returns whichever comes first:
 *   - the first real prose paragraph (front matter, HTML comments, fenced code,
 *     headings and table-of-contents blocks are skipped), or
 *   - the first list/table/quote line (used by index-style guides that have no
 *     intro prose at all), stripped of its marker.
 *
 * Returns '' when the body has no usable line.
 */
function firstParagraph(markdown) {
  const lines = String(markdown).replace(/^\uFEFF/, '').split(/\r?\n/);
  let inFence = false;
  let inComment = false;
  let inToc = false;
  let loose = '';
  let buf = [];

  const takeBuf = () => {
    const s = buf.join(' ').replace(/\s+/g, ' ').trim();
    buf = [];
    return s;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (i === 0 && line === '---') {
      for (let j = 1; j < lines.length; j++) {
        if (lines[j].trim() === '---') {
          i = j;
          break;
        }
      }
      continue;
    }
    if (inComment) {
      if (line.includes('-->')) inComment = false;
      continue;
    }
    if (line.startsWith('<!--')) {
      if (!line.includes('-->')) inComment = true;
      continue;
    }
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const heading = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (heading) {
      if (buf.length) return takeBuf();
      inToc = /^(?:table of contents|contents|toc)\.?$/i.test(heading[1]);
      continue;
    }

    if (!line) {
      if (buf.length) return takeBuf();
      continue;
    }

    const isList = /^(?:[-*+]|\d+[.)])\s+/.test(line);
    const isTable = /^\|/.test(line);
    const isQuote = /^>/.test(line);
    const isTask = /^\[[ xX]\]\s/.test(line);

    if (isList || isTable || isQuote || isTask) {
      if (inToc) continue;
      if (buf.length) return takeBuf();
      if (!loose) loose = line;
      continue;
    }

    // Prose: if an earlier list/table line exists, it wins (document order).
    if (!inToc && loose) return loose;
    inToc = false;
    buf.push(line);
  }

  const para = takeBuf();
  if (para) return loose || para;
  return loose;
}

function walkMarkdown(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMarkdown(full));
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

/** POSIX relative path from a directory to a file, both POSIX-style. */
function posixRel(fromDir, toFile) {
  const rel = path.posix.relative(fromDir, toFile);
  return rel === '' ? path.posix.basename(toFile) : rel;
}

// ---------------------------------------------------------------- discovery

function readSourceMeta(sourceDir) {
  const repoRoot = path.resolve(sourceDir, '../..');
  const meta = { ...FALLBACK_META };

  // Prefer the public plugin manifest; fall back to package.json.
  const manifest = ['plugin.json', 'package.json']
    .map((name) => path.join(repoRoot, name))
    .find(isFile);
  if (manifest) {
    try {
      const data = JSON.parse(readText(manifest));
      if (data.name) meta.name = data.name;
      if (data.version) meta.version = data.version;
      const repo = typeof data.repository === 'string' ? data.repository : data.repository?.url;
      if (repo) meta.url = String(repo).replace(/\.git$/, '');
    } catch {
      /* keep fallbacks */
    }
  }

  const skillPath = path.join(sourceDir, 'SKILL.md');
  if (isFile(skillPath)) {
    const m = /--skill-version\s+(\S+)/.exec(readText(skillPath));
    if (m) meta.skillVersion = m[1];
  }
  return meta;
}

function readReadmeSummaries(sourceDir) {
  const candidates = [
    path.resolve(sourceDir, '../..', 'README.md'),
    path.resolve(sourceDir, '..', 'README.md'),
    path.join(sourceDir, 'README.md'),
  ];
  const readme = candidates.find(isFile);
  const map = new Map();
  if (!readme) return { map, readme: null };

  const lineRe = /^\s*[-*]\s+\*\*\[([^\]]+)\]\(([^)]*)\)\*\*\s*[:\-–—]\s*(.+)$/;
  for (const line of readText(readme).split(/\r?\n/)) {
    const m = lineRe.exec(line);
    if (!m) continue;
    const id = m[1].trim();
    const url = m[2];
    const desc = m[3].trim();
    if (!id || !desc) continue;
    const cat = /\/guides\/([^/]+)\/[^/]+\.md/.exec(url)?.[1] ?? '';
    if (!map.has(id)) map.set(id, { id, category: cat, description: desc });
  }
  return { map, readme };
}

function discoverGuides(guidesDir) {
  assert(isDir(guidesDir), `Guides directory not found: ${guidesDir}`);
  const categories = fs
    .readdirSync(guidesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  const guides = [];
  for (const category of categories) {
    const catDir = path.join(guidesDir, category);
    const files = fs
      .readdirSync(catDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => e.name)
      .sort();
    for (const file of files) {
      const id = file.slice(0, -3);
      guides.push({
        id,
        category,
        file,
        abs: path.join(catDir, file),
        path: `${category}/${file}`,
      });
    }
  }

  const seen = new Map();
  for (const g of guides) {
    if (seen.has(g.id)) {
      throw new Error(`Duplicate guide id "${g.id}": ${seen.get(g.id)} and ${g.path}`);
    }
    seen.set(g.id, g.path);
  }
  return { categories, guides };
}

// ---------------------------------------------------------------- rewrite

function makeRewriter({ byId, relPathFor }) {
  const stats = { main: 0, residual: 0, raw: 0, unresolved: [] };

  function targetRel(fromCategory, id) {
    const guide = byId.get(id);
    if (!guide) return null;
    return relPathFor(fromCategory, guide);
  }

  return {
    stats,
    rewrite(text, fromCategory, relLabel) {
      // 1. Primary form: `id` (via `npx ... retrieve "id"`)
      text = text.replace(
        /`([^`]+)`\s*\(via `npx -y modern-web-guidance@latest retrieve "([^"]+)"`\)/g,
        (whole, token, id) => {
          const rel = targetRel(fromCategory, id);
          if (!rel) {
            stats.unresolved.push({ where: relLabel, id, form: 'main' });
            return `\`${token}\``;
          }
          stats.main += 1;
          return `[\`${token}\`](${rel})`;
        }
      );

      // 2. Fallback: bare (via `npx ... retrieve "id"`)
      text = text.replace(
        /\(via `npx -y modern-web-guidance@latest retrieve "([^"]+)"`\)/g,
        (whole, id) => {
          const rel = targetRel(fromCategory, id);
          if (!rel) {
            stats.unresolved.push({ where: relLabel, id, form: 'residual' });
            return `(see \`${id}\`)`;
          }
          stats.residual += 1;
          return `(see [\`${id}\`](${rel}))`;
        }
      );

      // 3. Any other CLI mention: replace the command with the local path.
      text = text.replace(
        /`?npx -y modern-web-guidance@latest retrieve "([^"]+)"`?/g,
        (whole, id) => {
          const rel = targetRel(fromCategory, id);
          if (!rel) {
            stats.unresolved.push({ where: relLabel, id, form: 'raw' });
            return `\`${id}\``;
          }
          stats.raw += 1;
          return `\`${rel}\``;
        }
      );

      return text;
    },
  };
}

// ---------------------------------------------------------------- main

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    log(
      [
        'build-corpus.mjs — rebuild the Modern Web Guidance corpus',
        '',
        'Options:',
        `  --source <dir>   upstream skills/modern-web-guidance dir`,
        `                   default: ${DEFAULT_SOURCE}`,
        `  --out <dir>      references output dir`,
        `                   default: ${DEFAULT_OUT}`,
        '  --dry-run        analyse and validate, write nothing',
        '  --help           this message',
      ].join('\n')
    );
    return;
  }

  const sourceDir = opts.source;
  const outDir = opts.out;
  const guidesDir = path.join(sourceDir, 'guides');
  const started = Date.now();

  log('Modern Web Guidance — corpus build');
  log(`  source: ${sourceDir}`);
  log(`  out:    ${outDir}`);
  if (opts.dryRun) log('  mode:   dry-run (nothing written)');

  const meta = readSourceMeta(sourceDir);
  const { map: readmeSummaries, readme } = readReadmeSummaries(sourceDir);
  const { categories, guides } = discoverGuides(guidesDir);
  const byId = new Map(guides.map((g) => [g.id, g]));

  log(`  upstream: ${guides.length} guides / ${categories.length} categories`);
  log(`  README: ${readme ? path.basename(readme) : 'not found'} (${readmeSummaries.size} use-case descriptions)`);
  log(`  version: ${meta.name} ${meta.version} (skill ${meta.skillVersion})`);

  // Link target for a guide, relative to the referring guide's directory.
  const relPathFor = (fromCategory, targetGuide) =>
    posixRel(fromCategory, `${targetGuide.category}/${targetGuide.file}`);

  const rewriter = makeRewriter({ byId, relPathFor });

  // ------------------------------------------------------------- write phase
  if (!opts.dryRun) {
    fs.mkdirSync(outDir, { recursive: true });

    // Which subdirectories may we replace? Current source categories plus any
    // category recorded by the previous catalog.json (so renames are cleaned).
    const prune = new Set(categories);
    const prevCatalog = path.join(outDir, 'catalog.json');
    if (isFile(prevCatalog)) {
      try {
        const prev = JSON.parse(readText(prevCatalog));
        if (Array.isArray(prev.generated?.categories)) {
          for (const c of prev.generated.categories) if (typeof c === 'string') prune.add(c);
        }
        if (Array.isArray(prev.guides)) {
          for (const g of prev.guides) if (g?.category) prune.add(g.category);
        }
      } catch {
        /* ignore corrupt catalog */
      }
    }

    for (const entry of fs.readdirSync(outDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (!prune.has(entry.name)) continue;
      fs.rmSync(path.join(outDir, entry.name), { recursive: true, force: true });
    }
    for (const category of categories) {
      fs.mkdirSync(path.join(outDir, category), { recursive: true });
    }
  } else {
    log('  (dry-run: no directories created or pruned)');
  }

  const written = [];
  const leftoverFiles = [];

  for (const guide of guides) {
    const rawText = readText(guide.abs);
    const body = rewriter.rewrite(rawText, guide.category, guide.path);
    if (body.includes(CLI_MARKER)) leftoverFiles.push(guide.path);
    const dest = path.join(outDir, guide.category, guide.file);
    if (!opts.dryRun) fs.writeFileSync(dest, body, 'utf8');
    written.push({
      id: guide.id,
      category: guide.category,
      path: guide.path,
      title: titleOf(body) || guide.id,
      summary: '',
      dest,
      body,
    });
  }

  // ------------------------------------------------------------- summaries
  const fallbackIds = [];
  for (const g of written) {
    const fromReadme = readmeSummaries.get(g.id);
    let summarySource = '';
    if (fromReadme?.description) summarySource = fromReadme.description;
    else {
      fallbackIds.push(g.id);
      summarySource = firstParagraph(g.body);
      if (!summarySource) summarySource = g.title || g.id;
    }
    g.summary = clip(stripMarkdown(summarySource), 200);
  }

  // ------------------------------------------------------------- catalog.json
  const guidesIndex = written.map((g) => ({
    id: g.id,
    category: g.category,
    path: g.path,
    title: g.title,
    summary: g.summary,
  }));

  const catalogJson = {
    source: {
      name: meta.name,
      version: meta.version,
      skillVersion: meta.skillVersion,
      url: meta.url,
    },
    generated: {
      guides: guidesIndex.length,
      categories: categories.length,
    },
    guides: guidesIndex,
  };

  // ------------------------------------------------------------- CATALOG.md
  const counts = categories.map((category) => ({
    category,
    count: written.filter((g) => g.category === category).length,
  }));

  const header = [];
  header.push('# Modern Web Guidance — Reference Catalog');
  header.push('');
  header.push(
    '**Read this file first:** grep it for the capability you need (e.g. `grep -i "dialog" CATALOG.md`), then read only the guide(s) it points to at `references/<category>/<id>.md`. Do not load the whole corpus.'
  );
  header.push('');
  header.push(
    `Source: GoogleChrome/modern-web-guidance \`${meta.version}\` (skill \`${meta.skillVersion}\`) — ${meta.url}`
  );
  header.push(
    `Corpus: ${guidesIndex.length} guides across ${categories.length} categories. Regenerate with \`node scripts/build-corpus.mjs\`.`
  );
  header.push('');
  header.push('| Category | Guides | Category | Guides | Category | Guides |');
  header.push('| --- | --: | --- | --: | --- | --: |');
  const perRow = 3;
  const rows = Math.ceil(counts.length / perRow);
  for (let r = 0; r < rows; r++) {
    const cells = [];
    for (let c = 0; c < perRow; c++) {
      const item = counts[r + c * rows];
      cells.push(item ? `\`${item.category}\`` : '', item ? String(item.count) : '');
    }
    header.push(`| ${cells.join(' | ')} |`);
  }
  header.push('');
  header.push('---');
  header.push('');

  const catalogLines = [...header];
  for (const category of categories) {
    catalogLines.push(`## ${category}`);
    catalogLines.push('');
    for (const g of written.filter((x) => x.category === category).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      catalogLines.push(`- \`${g.id}\` — ${g.summary}`);
    }
    catalogLines.push('');
  }
  const catalogMd = `${catalogLines.join('\n').trimEnd()}\n`;

  // ------------------------------------------------------------- validation
  const linkProblems = [];
  const expectedPaths = new Set(guides.map((g) => g.path));
  let localLinks = 0;
  for (const g of written) {
    const fileDir = path.dirname(g.dest);
    for (const m of g.body.matchAll(LINK_RE)) {
      const target = m[1].trim();
      if (!target) continue;
      if (/^(?:https?:|mailto:|tel:|#)/i.test(target)) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // other schemes
      if (target.includes('{') || target.includes('<')) continue; // templates
      localLinks += 1;
      const clean = target.split('#')[0].split('?')[0];
      if (!clean) continue;
      if (opts.dryRun) {
        const relFromOut = path.posix.normalize(path.posix.join(g.category, clean));
        if (!expectedPaths.has(relFromOut)) linkProblems.push({ where: g.path, target });
      } else {
        const resolved = path.resolve(fileDir, decodeURIComponent(clean));
        if (!isFile(resolved)) linkProblems.push({ where: g.path, target });
      }
    }
  }

  const cliRemaining = written.filter((g) => g.body.includes(CLI_MARKER));
  const catalogEntries = (catalogMd.match(/^- `[^`]+` — /gm) ?? []).length;

  // Hard checks — the build must be self-consistent.
  assert(guidesIndex.length === guides.length, 'guide count mismatch');
  assert(new Set(guidesIndex.map((g) => g.id)).size === guidesIndex.length, 'duplicate ids in catalog');
  assert(cliRemaining.length === 0, `CLI references remain in: ${cliRemaining.map((g) => g.path).join(', ')}`);
  assert(linkProblems.length === 0, `broken links: ${JSON.stringify(linkProblems.slice(0, 5))}`);
  assert(catalogEntries === guidesIndex.length, `CATALOG.md entries ${catalogEntries} != ${guidesIndex.length}`);

  if (!opts.dryRun) {
    fs.writeFileSync(path.join(outDir, 'CATALOG.md'), catalogMd, 'utf8');
    fs.writeFileSync(path.join(outDir, 'catalog.json'), `${JSON.stringify(catalogJson, null, 2)}\n`, 'utf8');
  }

  // ------------------------------------------------------------- report
  const cats = counts.map((c) => `${c.category} ${c.count}`).join(', ');
  log('');
  log('Categories (guides per discipline):');
  log(`  ${cats}`);
  log('');
  log('Cross references:');
  log(`  primary rewrites      : ${rewriter.stats.main}`);
  log(`  fallback rewrites     : ${rewriter.stats.residual}`);
  log(`  raw CLI rewrites      : ${rewriter.stats.raw}`);
  log(`  unresolved ids        : ${rewriter.stats.unresolved.length}`);
  for (const u of rewriter.stats.unresolved.slice(0, 10)) {
    log(`    - ${u.id} (${u.form}) in ${u.where}`);
  }
  log('');
  log('Verification:');
  log(`  guides copied         : ${guidesIndex.length}/${guides.length}`);
  log(`  categories            : ${categories.length}`);
  log(`  CLI refs remaining    : ${cliRemaining.length}`);
  log(`  local links checked   : ${localLinks}`);
  log(`  broken links          : ${linkProblems.length}`);
  log(`  CATALOG.md entries    : ${catalogEntries}`);
  log(`  summaries from README : ${guidesIndex.length - fallbackIds.length}`);
  log(`  summaries from body   : ${fallbackIds.length}${fallbackIds.length ? ` (${fallbackIds.join(', ')})` : ''}`);
  log(`  catalog.json guides   : ${catalogJson.guides.length}`);
  log(`  elapsed               : ${Date.now() - started} ms`);
  log('');
  log(`OK — corpus written to ${outDir}`);
}

try {
  main();
} catch (err) {
  console.error(`build-corpus: FAILED — ${err.message}`);
  process.exitCode = 1;
}

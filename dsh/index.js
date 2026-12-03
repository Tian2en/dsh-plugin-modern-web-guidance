'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');

const MAX_SEARCH_DEPTH = 64;
// A `.git` entry (directory, or worktree/submodule file) marks a repository
// boundary; the upward walk stops at that level so an unrelated ancestor
// manifest cannot label a plain directory as a web project.
const REPO_MARKER = '.git';
const WEB_SKILL_NAME = 'modern-web-guidance';
const CHROME_SKILL_NAME = 'chrome-extensions';
const SKILL_SOURCE = '@dsh/plugin-modern-web-guidance';
const DEFAULT_PROMPT_ORDER = 220;

// The hint has two independently controllable parts: whether to inject at all,
// and whether to append the search-first clause. Keep them as constants so the
// Config descriptions and tests reason about the exact trigger text.
const SKILL_HINT = 'Modern web skill: load modern-web-guidance before writing HTML, CSS, or client-side JS, and choose guides from its catalog first.';
const SEARCH_FIRST_CLAUSE = ' Web platform APIs move fast and model training data skews legacy: search references/CATALOG.md, read the matching guide, then check the result against it.';

const FALLBACK_DESCRIPTION = 'Modern web platform guidance for HTML, CSS, and client-side JavaScript: 214 curated guides with DO/DON\'T rules, Baseline browser-support notes, and fallback strategy. Load before writing, changing, reviewing, or modernizing web UI code.';
const CHROME_FALLBACK_DESCRIPTION = 'Build and publish Manifest V3 Chrome extensions: architecture, permissions, content scripts, service workers, messaging, and Chrome Web Store review readiness.';

// Detection state. Prompt assembly calls detectWebProject on every model step
// and refresh, so repeated assemblies are memoized for a short, bounded window.
const DETECT_CACHE_TTL_MS = 5000;
const DETECT_CACHE_MAX = 128;
const detectCache = new Map();

// A package.json is small; anything far above this is not a manifest worth
// parsing for a routing hint.
const MANIFEST_READ_LIMIT = 512 * 1024;

// Dependencies that make a package.json a client-side web project. Kept as a
// set of exact package names (no version parsing, no network, no lockfile).
const WEB_DEPENDENCIES = new Set([
  'react', 'react-dom', 'next', 'vue', 'nuxt', '@angular/core', '@angular/platform-browser',
  'svelte', '@sveltejs/kit', 'astro', 'solid-js', 'preact', 'lit', 'lit-element',
  'ember-source', 'glimmer', '@builder.io/qwik', 'alpinejs', 'htmx.org', 'jquery',
  'tailwindcss', 'bootstrap', 'bulma', '@mui/material', '@emotion/react', 'styled-components',
  'sass', 'less', 'postcss', 'autoprefixer', 'vite', 'webpack', 'parcel', 'rollup', 'esbuild',
  '@vitejs/plugin-react', '@vitejs/plugin-vue', 'vite-plugin-pwa', 'workbox-build',
  'storybook', '@storybook/react', 'vitepress', 'vuepress', 'gatsby', 'docusaurus',
  'playwright', '@playwright/test', 'cypress',
]);

// A dev script that runs a web dev server or bundler is a second, independent
// signal: many small projects list the bundler only in scripts.
const WEB_SCRIPT = /\b(?:vite|webpack|parcel|next|nuxt|astro|remix|svelte-kit|rollup|esbuild|snowpack|gatsby|docusaurus|storybook|vitepress|vuepress|ng serve|expo start)\b/;

// Fixed filenames that identify a web project without walking a directory.
// Each is one statSync call, never a readdir.
const WEB_MARKERS = [
  'index.html',
  'vite.config.js', 'vite.config.ts', 'vite.config.mjs', 'vite.config.cjs',
  'next.config.js', 'next.config.mjs', 'next.config.ts',
  'nuxt.config.ts', 'nuxt.config.js',
  'astro.config.mjs', 'astro.config.js', 'astro.config.ts',
  'svelte.config.js', 'gatsby-config.js', 'angular.json',
  'tailwind.config.js', 'tailwind.config.ts', 'tailwind.config.cjs', 'tailwind.config.mjs',
];

/** Read a file as UTF-8 text, or null when it cannot be read. */
function readText(file, fsApi) {
  try {
    if (typeof fsApi.readFileSync === 'function') return fsApi.readFileSync(file, 'utf8');
  } catch {
    // unreadable: treat as absent
  }
  return null;
}

/**
 * Decide whether a parsed package.json describes a client-side web project.
 *
 * Only dependency *names* matter, plus a bundler in a script; no version
 * ranges, no lockfiles, no module contents.
 *
 * @param {object} manifest parsed package.json
 * @returns {string|null} the matching dependency or `scripts` marker, or null
 */
function webDependencyHit(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
  for (const field of fields) {
    const deps = manifest[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps)) {
      if (WEB_DEPENDENCIES.has(name)) return name;
    }
  }
  // Some frameworks expose the entry point through `browser` instead of a dep.
  if (typeof manifest.browser === 'string' || (manifest.browser && typeof manifest.browser === 'object')) {
    return 'browser';
  }
  const scripts = manifest.scripts;
  if (scripts && typeof scripts === 'object') {
    for (const name of Object.keys(scripts)) {
      const command = scripts[name];
      if (typeof command === 'string' && WEB_SCRIPT.test(command)) return `scripts.${name}`;
    }
  }
  return null;
}

/**
 * Detect a client-side web project at or above `cwd`.
 *
 * Pure-ish helper: stats a fixed list of filenames per directory and reads at
 * most the nearest package.json; it never walks directory contents, never
 * resolves modules, and never throws.
 *
 * Results are memoized for 5s (max 128 entries) when the real fs is used. The
 * cache key carries the resolved directory AND both walk options, so a
 * boundary-disabled or depth-capped result can never answer a default call.
 * Passing `opts.fs` bypasses the cache entirely so tests stay deterministic.
 *
 * @param {string} cwd starting directory (absolute or relative)
 * @param {{fs?: object, maxDepth?: number, stopAtRepoBoundary?: boolean}} [options]
 *   test seams; maxDepth is capped at 64. stopAtRepoBoundary defaults to true:
 *   a level containing `.git` is checked, then the walk stops there.
 * @returns {{root: string, manifest: string, reason: string}|null} the nearest
 *   web-project evidence, or null when none is found
 */
function detectWebProject(cwd, options = {}) {
  if (typeof cwd !== 'string' || cwd.trim() === '') return null;

  const opts = options && typeof options === 'object' ? options : {};
  // An injected fs seam must always exercise the real walk; only the real fs is
  // safe to memoize (a caller may swap a fake between assertions).
  const useCache = !opts.fs;
  const fsApi = opts.fs && typeof opts.fs.statSync === 'function' ? opts.fs : fs;
  const statSync = fsApi.statSync.bind(fsApi);
  // A fake fs seam without existsSync keeps the legacy (no-boundary) walk.
  const existsSync = typeof fsApi.existsSync === 'function' ? fsApi.existsSync.bind(fsApi) : null;
  const stopAtRepoBoundary = opts.stopAtRepoBoundary !== false;

  let maxDepth = MAX_SEARCH_DEPTH;
  if (Number.isInteger(opts.maxDepth) && opts.maxDepth > 0) {
    maxDepth = Math.min(opts.maxDepth, MAX_SEARCH_DEPTH);
  }

  let current;
  try {
    current = path.resolve(cwd);
  } catch {
    return null;
  }

  const cacheKey = current + '\u0000' + (stopAtRepoBoundary ? 'boundary' : 'no-boundary')
    + '\u0000' + maxDepth;
  if (useCache) {
    const cached = detectCache.get(cacheKey);
    if (cached && Date.now() - cached.at < DETECT_CACHE_TTL_MS) return cached.value;
  }

  const visited = new Set();
  let result = null;

  // The label keeps the cache write on every exit path (found, cycle, root, marker).
  walk: for (let depth = 0; depth < maxDepth; depth += 1) {
    if (visited.has(current)) break walk;
    visited.add(current);

    const manifest = path.join(current, 'package.json');
    let isManifest = false;
    try {
      isManifest = statSync(manifest).isFile();
    } catch {
      isManifest = false; // missing or unreadable here: keep walking upward
    }

    if (isManifest) {
      let size = 0;
      try {
        size = statSync(manifest).size;
      } catch {
        size = 0;
      }
      if (size > 0 && size <= MANIFEST_READ_LIMIT) {
        const source = readText(manifest, fsApi);
        if (typeof source === 'string') {
          let hit = null;
          try {
            hit = webDependencyHit(JSON.parse(source));
          } catch {
            // A manifest with comments/trailing commas still carries dependency
            // keys; match a quoted key instead of failing the whole detection.
            const quoted = /"(react|react-dom|vue|svelte|@angular\/core|astro|solid-js|preact|lit|vite|next|nuxt|@sveltejs\/kit|tailwindcss)"\s*:/.exec(source);
            hit = quoted ? quoted[1] : null;
          }
          if (hit) {
            result = { root: current, manifest, reason: hit };
            break walk;
          }
        }
      }
    }

    // Fixed-name markers: a static page or a framework config file.
    for (const marker of WEB_MARKERS) {
      try {
        if (statSync(path.join(current, marker)).isFile()) {
          result = { root: current, manifest: path.join(current, marker), reason: marker };
          break walk;
        }
      } catch {
        // absent marker: try the next one
      }
    }

    // Repo boundary: this level was already checked, so stop here when it
    // contains a `.git` entry (directory or worktree/submodule file).
    if (stopAtRepoBoundary && existsSync) {
      let atBoundary = false;
      try {
        atBoundary = existsSync(path.join(current, REPO_MARKER));
      } catch {
        atBoundary = false; // unreadable marker: keep walking, no throw
      }
      if (atBoundary) break walk;
    }

    const parent = path.dirname(current);
    if (!parent || parent === current) break walk; // filesystem root (also UNC share root)
    current = parent;
  }

  if (useCache) {
    // Delete before set so the newest result is last; evicting from the front
    // drops the oldest insertion and keeps the bounded Map ordered by use.
    detectCache.delete(cacheKey);
    detectCache.set(cacheKey, { value: result, at: Date.now() });
    while (detectCache.size > DETECT_CACHE_MAX) {
      detectCache.delete(detectCache.keys().next().value);
    }
  }

  return result;
}

/** Drop all memoized detection results (for tests and diagnostics). */
detectWebProject.clearCache = () => {
  detectCache.clear();
};

/** A logger facade that never throws, even when ctx.logger is absent or broken. */
function makeLogger(ctx) {
  function emit(method, args) {
    try {
      if (ctx && typeof ctx.logger === 'function') {
        const logger = ctx.logger('modern-web-guidance');
        if (logger && typeof logger[method] === 'function') {
          logger[method](...args);
          return;
        }
      }
    } catch {
      // logging must never break plugin startup
    }
    try {
      if (typeof console[method] === 'function') console[method](...args);
    } catch {
      /* ignore */
    }
  }

  return {
    info(...args) { emit('info', args); },
    warn(...args) { emit('warn', args); },
  };
}

// One definition of "what a SKILL.md frontmatter block is": the description
// parser and the body stripper must agree, or the registered content could keep
// a delimiter the parser already consumed.
const FRONTMATTER_BLOCK = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * Read the `description` field out of a SKILL.md frontmatter block.
 * Supports single-line values and folded/literal block scalars (`>` / `|`,
 * including indentation and chomping indicators such as `|2` and `>-`).
 *
 * @param {string} markdown full SKILL.md source
 * @returns {string|null} the collapsed description, or null when unavailable
 */
function parseFrontmatterDescription(markdown) {
  if (typeof markdown !== 'string') return null;
  // A UTF-8 BOM is legal in Markdown but would otherwise hide the opening
  // delimiter from the anchored pattern below.
  const source = markdown.replace(/^\uFEFF/, '');
  const block = FRONTMATTER_BLOCK.exec(source);
  if (!block) return null;

  const body = block[1];
  const key = /^description:[ \t]*(.*)$/m.exec(body);
  if (!key) return null;

  const inline = key[1].trim();
  // YAML block scalar heads may carry an indentation digit and/or a chomping
  // indicator in either order (`|2`, `|-2`, `|+`, `>2-`, ...). Treat all of
  // them as block scalars instead of returning the indicator as the value.
  if (inline && !/^[>|](?:[+-]?\d*|\d*[+-]?)$/.test(inline)) {
    return inline.replace(/^['"]|['"]$/g, '').trim() || null;
  }

  // Folded/literal block scalar: collect the indented lines that follow.
  const collected = [];
  for (const line of body.slice(key.index + key[0].length).split(/\r?\n/)) {
    if (line.trim() === '') {
      collected.push('');
      continue;
    }
    if (!/^\s/.test(line)) break; // the next top-level key ends the block
    collected.push(line.trim());
  }
  const folded = collected.join(' ').replace(/\s+/g, ' ').trim();
  return folded || null;
}

/**
 * Remove the leading YAML frontmatter block, delimiters included.
 *
 * DSH's file-based skill providers strip frontmatter before handing a body to
 * the model; handing over the raw file would render `name:`/`description:` as
 * prose on every load and duplicate the metadata registered alongside it.
 *
 * @param {string} markdown full SKILL.md source
 * @returns {string} the body without frontmatter; the input unchanged when no
 *   frontmatter block is present, or when the body is empty
 */
function stripFrontmatter(markdown) {
  if (typeof markdown !== 'string') return markdown;
  const source = markdown.replace(/^\uFEFF/, '');
  const block = FRONTMATTER_BLOCK.exec(source);
  if (!block) return markdown;
  const body = source.slice(block[0].length).trim();
  return body === '' ? markdown : body;
}

/**
 * Best-effort natural version comparison, descending, for profile directory
 * names: numeric chunks compare as numbers so `1.10.0` outranks `1.9.0`.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number} negative when a sorts before b, positive when after
 */
function compareVersionsDescending(a, b) {
  const left = String(a).split(/(\d+)/);
  const right = String(b).split(/(\d+)/);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const x = left[i];
    const y = right[i];
    if (x === undefined) return 1;
    if (y === undefined) return -1;
    if (x === y) continue;
    const xNumeric = /^\d+$/.test(x);
    const yNumeric = /^\d+$/.test(y);
    if (xNumeric && yNumeric) {
      const byValue = Number(y) - Number(x);
      if (byValue !== 0) return byValue;
      return y.length - x.length;
    }
    return x < y ? 1 : -1; // descending lexicographic for non-numeric chunks
  }
  return 0;
}

/**
 * Resolve the schema library the host validates plugin config with.
 *
 * A normally installed plugin sits inside the profile's node_modules, so the
 * bare specifier resolves to the same hoisted copy the loader uses. A linked
 * install has no node_modules of its own, so fall back to the profile the host
 * reports via DSH_PROFILE_DIR. Returning null keeps the plugin fully working
 * without a Config schema.
 *
 * @returns {object|null} schemastery-style schema factory, or null
 */
function loadSchemaLibrary() {
  const candidates = ['@deepseek-ai/schemastery'];
  const modules = (dir) => path.join(dir, 'node_modules', '@deepseek-ai', 'schemastery');

  if (process.env.DSH_PROFILE_DIR) candidates.push(modules(process.env.DSH_PROFILE_DIR));

  try {
    const profilesRoot = path.join(os.homedir(), '.dsh', 'profiles');
    const preferred = process.env.DSH_PROFILE;
    if (preferred) candidates.push(modules(path.join(profilesRoot, preferred)));
    // readdirSync is lexicographic, which puts `1.9.0` ahead of `1.10.0`.
    const names = fs.readdirSync(profilesRoot).slice();
    names.sort(compareVersionsDescending);
    for (const name of names) {
      candidates.push(modules(path.join(profilesRoot, name)));
    }
  } catch {
    // No profiles tree (e.g. a CI checkout): keep the existing candidates.
  }

  const seen = new Set();
  for (const spec of candidates) {
    if (seen.has(spec)) continue;
    seen.add(spec);
    try {
      const loaded = require(spec);
      const schema = loaded && loaded.default ? loaded.default : loaded;
      // Building Config needs both builders. A copy exposing only `object`
      // would crash at construction time, so reject it at resolution time.
      if (schema && typeof schema.object === 'function' && typeof schema.boolean === 'function') {
        return schema;
      }
    } catch {
      // Not reachable for this install mode; try the next candidate.
    }
  }
  return null;
}

/**
 * Compose the injected hint from the two independent config switches.
 *
 * @param {{autoInjectOnWebProject?: boolean, enforceSearchFirst?: boolean}} [config]
 * @returns {string} the hint text, or an empty string when injection is off
 */
function buildHint(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  if (cfg.autoInjectOnWebProject === false) return '';
  return cfg.enforceSearchFirst === false ? SKILL_HINT : SKILL_HINT + SEARCH_FIRST_CLAUSE;
}

exports.name = 'modern-web-guidance';

// Cordis `inject` entries are hard dependencies: only `skills` is required.
// `systemPrompt` is optional and is accessed through ctx.get below.
exports.inject = ['skills'];

// Exposed for node:test; extra exports are ignored by the Cordis plugin loader.
exports.detectWebProject = detectWebProject;
exports.webDependencyHit = webDependencyHit;
exports.parseFrontmatterDescription = parseFrontmatterDescription;
exports.stripFrontmatter = stripFrontmatter;
exports.buildHint = buildHint;
exports.loadSchemaLibrary = loadSchemaLibrary;

// The loader validates a row's `config` against this schema and Plugin Manager
// renders its form from it. Declared only when a schema library resolves and
// builds cleanly: losing the form is a safe degradation; failing to require the
// plugin is not.
const schemaLibrary = loadSchemaLibrary();
if (schemaLibrary) {
  try {
    const configSchema = schemaLibrary.object({
      autoInjectOnWebProject: schemaLibrary.boolean().default(true)
        .description('Inject the short modern-web hint only when a web project is found at or above the session cwd (a package.json with web dependencies, or an index.html/framework config); turn this off to suppress the hint entirely.'),
      enforceSearchFirst: schemaLibrary.boolean().default(true)
        .description('Append the search-first clause to the injected hint, which tells the agent to consult references/CATALOG.md before writing web code; turn this off to keep a shorter hint (no effect when autoInjectOnWebProject is off).'),
      includeChromeExtensionsSkill: schemaLibrary.boolean().default(true)
        .description('Also register the bundled chrome-extensions skill for Manifest V3 extension work; turn this off to keep only the modern web guidance skill.'),
    });
    if (typeof configSchema === 'function') exports.Config = configSchema;
  } catch {
    // Some library builds expose the builders but fail while assembling the
    // schema; keep the plugin loadable, just without a Config form.
    delete exports.Config;
  }
}

/**
 * Register one bundled skill when its SKILL.md is readable.
 *
 * @param {object} ctx plugin context
 * @param {object} logger makeLogger() facade
 * @param {{name: string, dir: string, fallbackDescription: string}} spec
 * @returns {boolean} whether the skill was registered
 */
function registerBundledSkill(ctx, logger, spec) {
  if (!ctx || !ctx.skills || typeof ctx.skills.register !== 'function') return false;

  const skillDir = path.resolve(__dirname, '..', 'skills', spec.name);
  const skillFile = path.join(skillDir, 'SKILL.md');

  let rawContent;
  try {
    rawContent = fs.readFileSync(skillFile, 'utf8');
  } catch (err) {
    logger.warn(`SKILL.md unreadable for ${spec.name}; skipping registration (code:`, err && err.code, ')');
    return false;
  }
  if (typeof rawContent !== 'string' || rawContent.trim() === '') return false;

  // DSH surfaces this `description` as the skill's trigger metadata, so it must
  // come from SKILL.md frontmatter (single source of truth) rather than a short
  // hardcoded string that shrinks the trigger surface.
  const description = parseFrontmatterDescription(rawContent) || spec.fallbackDescription;
  // The registered body is the prose only; the frontmatter above is the
  // metadata channel and must not be echoed into the model's context.
  const content = stripFrontmatter(rawContent);

  try {
    ctx.skills.register({
      name: spec.name,
      description,
      // Without a directory resource base the Agent cannot discover the guide
      // files under references/.
      resourceBase: { kind: 'directory', path: skillDir },
      path: skillDir,
      source: SKILL_SOURCE,
      content,
    });
    return true;
  } catch (err) {
    logger.warn(`Skill registration failed for ${spec.name}; continuing (code:`, err && err.code, ')');
    return false;
  }
}

/**
 * @param {import('cordis').Context} ctx
 * @param {{ autoInjectOnWebProject?: boolean, enforceSearchFirst?: boolean, includeChromeExtensionsSkill?: boolean }} config
 */
exports.apply = function apply(ctx, config = {}) {
  const logger = makeLogger(ctx);
  const cfg = config && typeof config === 'object' ? config : {};

  // 1. Register the progressive-disclosure web guidance skill. Tolerate a
  //    missing service and an unreadable SKILL.md (log + skip instead of
  //    throwing).
  const registeredWeb = registerBundledSkill(ctx, logger, {
    name: WEB_SKILL_NAME,
    fallbackDescription: FALLBACK_DESCRIPTION,
  });
  if (registeredWeb) {
    logger.info('Registered Modern Web Guidance skill at:', path.resolve(__dirname, '..', 'skills', WEB_SKILL_NAME));
  }

  // 2. The bundled Chrome extension skill rides along by default: same corpus
  //    family, one more catalog entry that only triggers on extension work.
  if (cfg.includeChromeExtensionsSkill !== false) {
    registerBundledSkill(ctx, logger, {
      name: CHROME_SKILL_NAME,
      fallbackDescription: CHROME_FALLBACK_DESCRIPTION,
    });
  }

  // 3. Optional, silent system-prompt hint. `autoInjectOnWebProject` gates the
  //    whole hint; `enforceSearchFirst` only appends the search-first clause.
  const hint = buildHint(cfg);
  if (!hint) return;

  let systemPrompt;
  try {
    systemPrompt = ctx && typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined;
  } catch {
    systemPrompt = undefined;
  }
  if (!systemPrompt || typeof systemPrompt.context !== 'function') return;

  // context() throws a TypeError on a non-finite order; guard it explicitly.
  let order = DEFAULT_PROMPT_ORDER;
  try {
    if (typeof systemPrompt.getContextOrder === 'function') {
      const candidate = systemPrompt.getContextOrder('PLUGIN_CLIS');
      if (Number.isFinite(candidate)) order = candidate;
    }
  } catch {
    // keep the known-valid fallback order
  }
  if (!Number.isFinite(order)) return;

  try {
    systemPrompt.context({
      name: 'modern-web-guardrail',
      order,
      interpolate: false,
      text: (promptContext) => {
        try {
          const cwd = promptContext && promptContext.session &&
            promptContext.session.header && promptContext.session.header.cwd;
          if (typeof cwd !== 'string' || cwd.trim() === '') return '';
          return detectWebProject(cwd) ? hint : '';
        } catch {
          return '';
        }
      },
    });
  } catch (err) {
    logger.warn('System prompt context registration skipped (code:', err && err.code, ')');
  }
};

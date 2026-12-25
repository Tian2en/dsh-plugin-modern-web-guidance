'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const plugin = require('../dsh/index.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

/** Build a context that records what the plugin registers. */
function mockContext(options = {}) {
  const skills = [];
  const contexts = [];
  const ctx = {
    logger: () => ({ info() {}, warn() {} }),
    get(name) {
      if (name !== 'systemPrompt') return undefined;
      if (options.systemPrompt === false) return undefined;
      return {
        context(spec) {
          contexts.push(spec);
        },
        getContextOrder() {
          return options.order === undefined ? 230 : options.order;
        },
      };
    },
  };
  if (options.skills !== false) {
    ctx.skills = {
      register(spec) {
        skills.push(spec);
      },
    };
  }
  if (options.throwOnRegister) {
    ctx.skills = {
      register() {
        throw new Error('registration refused');
      },
    };
  }
  return { ctx, skills, contexts };
}

function withWebProject(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-plugin-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { react: '^18.0.0' } }));
  plugin.detectWebProject.clearCache();
  try {
    return run(dir);
  } finally {
    plugin.detectWebProject.clearCache();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('exposes the Cordis plugin surface', () => {
  assert.equal(plugin.name, 'modern-web-guidance');
  assert.deepEqual(plugin.inject, ['skills']);
  assert.equal(typeof plugin.apply, 'function');
  assert.equal(typeof plugin.detectWebProject, 'function');
  // A Config schema is optional: it disappears when no schema library resolves.
  assert.ok(plugin.Config === undefined || typeof plugin.Config === 'function');
});

test('manifest targets DSH 0.4.0-alpha.1 without runtime dependencies', () => {
  assert.equal(manifest.engines.dsh, '^0.4.0-alpha.1');
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.peerDependencies, undefined);
});

test('registers both bundled skills with metadata from SKILL.md', () => {
  const { ctx, skills } = mockContext();
  plugin.apply(ctx, {});

  assert.equal(skills.length, 2);
  const byName = new Map(skills.map((spec) => [spec.name, spec]));
  for (const name of ['modern-web-guidance', 'chrome-extensions']) {
    const spec = byName.get(name);
    assert.ok(spec, `${name} was not registered`);
    assert.equal(spec.source, '@dsh/plugin-modern-web-guidance');
    assert.equal(spec.resourceBase.kind, 'directory');
    assert.ok(fs.existsSync(spec.resourceBase.path), `${name}: resource base does not exist`);
    assert.ok(spec.description.length > 80, `${name}: description too short to route on`);
    assert.doesNotMatch(spec.content, /^---\n/, `${name}: frontmatter leaked into content`);
    assert.ok(spec.content.startsWith('#'), `${name}: content has no heading`);
  }
});

test('the Chrome extension skill can be turned off', () => {
  const { ctx, skills } = mockContext();
  plugin.apply(ctx, { includeChromeExtensionsSkill: false });
  assert.deepEqual(skills.map((spec) => spec.name), ['modern-web-guidance']);
});

test('registers a guardrail context with a stable order', () => {
  const { ctx, contexts } = mockContext({ order: 230 });
  plugin.apply(ctx, {});
  assert.equal(contexts.length, 1);
  assert.equal(contexts[0].name, 'modern-web-guardrail');
  assert.equal(contexts[0].order, 230);
  assert.equal(contexts[0].interpolate, false);
  assert.equal(typeof contexts[0].text, 'function');
});

test('an unknown prompt order falls back instead of throwing', () => {
  const { ctx, contexts } = mockContext({ order: Number.NaN });
  plugin.apply(ctx, {});
  assert.equal(contexts.length, 1);
  assert.equal(contexts[0].order, 220);
});

test('the guardrail text is gated on the session cwd being a web project', () => {
  const { ctx, contexts } = mockContext();
  plugin.apply(ctx, {});
  const text = contexts[0].text;

  assert.equal(text({}), '');
  assert.equal(text({ session: {} }), '');
  assert.equal(text({ session: { header: { cwd: '' } } }), '');

  withWebProject((dir) => {
    const rendered = text({ session: { header: { cwd: dir } } });
    assert.match(rendered, /load modern-web-guidance/);
    assert.match(rendered, /CATALOG\.md/);
  });

  // A non-web directory yields nothing, so non-Web sessions stay untouched.
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-plain-'));
  try {
    plugin.detectWebProject.clearCache();
    assert.equal(text({ session: { header: { cwd: plain } } }), '');
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
  }
});

test('the hint can be shortened or suppressed by configuration', () => {
  const short = mockContext();
  plugin.apply(short.ctx, { enforceSearchFirst: false });
  withWebProject((dir) => {
    const rendered = short.contexts[0].text({ session: { header: { cwd: dir } } });
    assert.match(rendered, /load modern-web-guidance/);
    assert.doesNotMatch(rendered, /CATALOG\.md/);
  });

  const off = mockContext();
  plugin.apply(off.ctx, { autoInjectOnWebProject: false });
  assert.equal(off.contexts.length, 0);
  // Skills are independent of the hint.
  assert.equal(off.skills.length, 2);
});

test('a missing skills service or system prompt is tolerated', () => {
  const noSkills = mockContext({ skills: false });
  assert.doesNotThrow(() => plugin.apply(noSkills.ctx, {}));
  assert.equal(noSkills.skills.length, 0);
  assert.equal(noSkills.contexts.length, 1);

  const noPrompt = mockContext({ systemPrompt: false });
  assert.doesNotThrow(() => plugin.apply(noPrompt.ctx, {}));
  assert.equal(noPrompt.skills.length, 2);
  assert.equal(noPrompt.contexts.length, 0);
});

test('a refusing skills service does not break activation', () => {
  const { ctx } = mockContext({ throwOnRegister: true });
  assert.doesNotThrow(() => plugin.apply(ctx, {}));
});

test('apply survives a bare or malformed config', () => {
  for (const config of [undefined, null, 'text', 42]) {
    const { ctx, skills } = mockContext();
    assert.doesNotThrow(() => plugin.apply(ctx, config));
    assert.equal(skills.length, 2);
  }
});

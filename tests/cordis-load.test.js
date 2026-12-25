'use strict';

// Real Cordis runtime verification against the packages shipped with DSH.
// The DSH_REQUIRE_REAL_CORDIS=1 guard prevents CI from silently skipping when
// @deepseek-ai/cordis is unavailable. Plain Node runs skip these cases.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function loadCordis() {
  try {
    return require('@deepseek-ai/cordis');
  } catch (first) {
    const base = path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules');
    try {
      return require(path.join(base, '@deepseek-ai', 'cordis'));
    } catch (second) {
      const err = new Error('cannot load real @deepseek-ai/cordis: '
        + String(first && first.message) + ' | ' + String(second && second.message));
      err.code = 'CORDIS_UNAVAILABLE';
      throw err;
    }
  }
}

function cordisPackageJsonPath() {
  try {
    return require.resolve('@deepseek-ai/cordis/package.json');
  } catch {
    const base = path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules');
    return path.join(base, '@deepseek-ai', 'cordis', 'package.json');
  }
}

let cordis = null;
try {
  cordis = loadCordis();
} catch {
  cordis = null;
}
if (!cordis && process.env.DSH_REQUIRE_REAL_CORDIS === '1') {
  throw new Error('DSH_REQUIRE_REAL_CORDIS=1 but @deepseek-ai/cordis did not resolve');
}

const CORDIS_SKIP = cordis ? false : 'real @deepseek-ai/cordis is unavailable; run with ELECTRON_RUN_AS_NODE=1 and NODE_PATH=<dsh>/node_modules or install the pinned host packages';
const Context = cordis ? cordis.Context : class {};
const Service = cordis ? cordis.Service : class {};
const plugin = require('../dsh/index.js');

// FiberState is a const enum and not exported at runtime.
const STATE = { PENDING: 0, LOADING: 1, ACTIVE: 2, FAILED: 3, DISPOSED: 4, UNLOADING: 5 };

class SkillsService extends Service {
  constructor(ctx) {
    super(ctx, 'skills');
    this.registrations = [];
  }
  register(skill) {
    this.registrations.push(skill);
    return { dispose() {} };
  }
}

function withApplyCounter() {
  const original = plugin.apply;
  const counter = { calls: 0, ctx: null, config: null };
  plugin.apply = function (ctx, config) {
    counter.calls += 1;
    counter.ctx = ctx;
    counter.config = config;
    return original.call(this, ctx, config);
  };
  return { counter, restore() { plugin.apply = original; } };
}

async function disposeAll(root) {
  try {
    for (const runtime of [...root.registry.values()]) {
      for (const fiber of [...runtime.fibers]) await fiber.dispose();
    }
  } catch {
    // cleanup must never mask a test failure
  }
}

test('real Cordis runtime is loadable and exposes Context / Service', { skip: CORDIS_SKIP }, () => {
  assert.equal(typeof Context, 'function');
  assert.equal(typeof Service, 'function');
  const pkg = JSON.parse(fs.readFileSync(cordisPackageJsonPath(), 'utf8'));
  assert.equal(pkg.name, '@deepseek-ai/cordis');
  assert.equal(pkg.version, '4.2.2-alpha.3', 'host contract must match the DSH 0.4.0-alpha.1 runtime');
});

test('real Cordis: skills is a hard inject; apply runs once with a real SkillsService', { skip: CORDIS_SKIP }, async () => {
  const root = new Context();
  const probe = withApplyCounter();
  try {
    const pending = root.plugin(plugin, {});
    await pending;
    assert.equal(pending.state, STATE.PENDING);
    assert.equal(probe.counter.calls, 0);
    await pending.dispose();

    const skillsFiber = root.plugin(SkillsService);
    await skillsFiber;
    assert.equal(skillsFiber.state, STATE.ACTIVE);
    assert.ok(root.get('skills'));
    assert.equal(root.get('systemPrompt'), undefined);

    const fiber = root.plugin(plugin, {});
    await fiber;
    assert.equal(fiber.state, STATE.ACTIVE);
    assert.equal(probe.counter.calls, 1);
    assert.ok(Context.is(probe.counter.ctx));
    assert.ok(plugin.Config, 'Config schema must resolve in the real DSH host runtime');

    const registrations = root.get('skills').registrations;
    assert.deepEqual(registrations.map((entry) => entry.name), ['modern-web-guidance', 'chrome-extensions']);
    for (const entry of registrations) {
      const skillDir = path.resolve(__dirname, '..', 'skills', entry.name);
      const raw = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
      assert.equal(entry.source, '@dsh/plugin-modern-web-guidance');
      assert.equal(entry.path, skillDir);
      assert.deepEqual(entry.resourceBase, { kind: 'directory', path: skillDir });
      assert.equal(entry.description, plugin.parseFrontmatterDescription(raw));
      assert.ok(entry.description.length > 80);
      assert.doesNotMatch(entry.content, /^---\r?\n/);
      assert.ok(entry.content.startsWith('#'));
    }

    await fiber.dispose();
    assert.equal(fiber.state, STATE.DISPOSED);
  } finally {
    probe.restore();
    await disposeAll(root);
  }
});

test('real Cordis: systemPrompt.context is registered at order 220 and text follows the cwd', { skip: CORDIS_SKIP }, async () => {
  const root = new Context();
  await root.plugin(SkillsService);
  const contexts = [];
  const orderArgs = [];
  root.provide('systemPrompt', {
    getContextOrder(name) {
      orderArgs.push(name);
      return undefined;
    },
    context(entry) {
      contexts.push(entry);
    },
  });

  const fiber = root.plugin(plugin, {});
  await fiber;
  assert.equal(fiber.state, STATE.ACTIVE);
  assert.equal(contexts.length, 1);
  assert.deepEqual(orderArgs, ['PLUGIN_CLIS']);
  assert.equal(contexts[0].name, 'modern-web-guardrail');
  assert.equal(contexts[0].order, 220);
  assert.equal(contexts[0].interpolate, false);
  assert.equal(contexts[0].text(undefined), '');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-modern-web-'));
  try {
    plugin.detectWebProject.clearCache();
    assert.equal(contexts[0].text({ session: { header: { cwd: tmp } } }), '');
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ dependencies: { react: '^19.0.0' } }));
    plugin.detectWebProject.clearCache();
    const text = contexts[0].text({ session: { header: { cwd: tmp } } });
    assert.match(text, /load modern-web-guidance/);
    assert.match(text, /CATALOG\.md/);
  } finally {
    plugin.detectWebProject.clearCache();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  await fiber.dispose();
  assert.equal(fiber.state, STATE.DISPOSED);
  await disposeAll(root);
});

test('real Cordis: config switches can disable the hint and Chrome extensions skill', { skip: CORDIS_SKIP }, async () => {
  const root = new Context();
  await root.plugin(SkillsService);
  const contexts = [];
  root.provide('systemPrompt', { getContextOrder: () => 220, context: (entry) => contexts.push(entry) });
  try {
    const fiber = root.plugin(plugin, { autoInjectOnWebProject: false, includeChromeExtensionsSkill: false });
    await fiber;
    assert.equal(fiber.state, STATE.ACTIVE);
    assert.deepEqual(root.get('skills').registrations.map((entry) => entry.name), ['modern-web-guidance']);
    assert.equal(contexts.length, 0);
    await fiber.dispose();
  } finally {
    await disposeAll(root);
  }
});


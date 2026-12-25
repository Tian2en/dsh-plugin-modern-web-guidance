# Modern web guidance

`@dsh/plugin-modern-web-guidance` — the GoogleChrome/modern-web-guidance corpus as a DeepSeek Harness plugin, so the agent checks local guides before writing HTML, CSS, and client-side JavaScript instead of defaulting to patterns from stale training data.

## At a glance

| Item | Value |
| --- | --- |
| Package / version | `@dsh/plugin-modern-web-guidance` / `1.3.0` |
| Skills | 2: `modern-web-guidance`, `chrome-extensions` |
| Guides | 217 across 17 disciplines |
| Retrieval | keyword grep over `skills/modern-web-guidance/references/CATALOG.md`, then read one or two guides |
| Network / dependencies | fully offline; no runtime dependencies, no `npx` calls |
| Engines | `dsh: ^0.4.0-alpha.1`, `node: >=18` |
| License | Apache-2.0 (`LICENSE`, `NOTICE`) |

## Problem it addresses

Web platform APIs move faster than model training data, so the default answer tends to be legacy: JavaScript reimplementing something the browser now does natively (`<dialog>`, `popover`, customizable `<select>`, view transitions), a dependency for a CSS declaration, unnecessary fallbacks or missing required ones, and guesses about Baseline availability. The plugin makes the agent search a catalog by capability, read the matching guide, implement, then verify against that guide.

## What's inside

| Path | Content |
| --- | --- |
| `skills/modern-web-guidance/SKILL.md` | Workflow: search catalog → read one use-case guide plus one discipline guide → verify; browser-support policy and framework/SSR notes |
| `skills/modern-web-guidance/references/` | 217 guides in 17 discipline directories |
| `skills/modern-web-guidance/references/CATALOG.md` | Grep-first index, one `id — summary` line per guide, plus per-discipline counts |
| `skills/modern-web-guidance/references/catalog.json` | Machine-readable index: `source`, `generated` counts, `guides[]` with `id` / `category` / `path` / `title` / `summary` |
| `skills/modern-web-guidance/references/legacy-audit.md` | Legacy-pattern audit: grep seeds, per-hit verification, report, modernize, re-scan |
| `skills/chrome-extensions/` | Manifest V3 extension work and Chrome Web Store publishing: `SKILL.md` plus 23 references under `skills/chrome-extensions/references/` |

212 summaries come from upstream's README use-case descriptions; 5 come from a guide's opening paragraph (`accessibility`, `prompt-api`, `forms`, `html`, `performance`).

Upstream v1.0.5 adds `forms/rating` (star ratings) and `visual-design/element-shape` (non-rectangular element shapes), and updates 14 existing guides across security, performance, accessibility, UI behaviors, and components.

## Install

The package is already a bundle: `dsh.bundle.patch` in `package.json` points at `cordis.patch.yml`, which inserts the plugin row `modern-web-guidance` with `config: {}` (all defaults). It is not published on the public npm registry, so install it from this local directory; no separate build step is needed.

1. In Plugin Manager, install a bundle with this repository root as the target.
2. Alternatively let the agent run `plugin_manager` action `install_bundle` against the same path.
3. Once enabled, both skills are registered; `chrome-extensions` can be turned off.
4. Reinstalling after a source change means installing the same directory again — no separate build step.

Panel wording differs between DSH versions; follow the Plugin Manager of your installation.

## Configuration

| Switch | Default | Effect |
| --- | --- | --- |
| `autoInjectOnWebProject` | `true` | Inject a short hint into the system prompt only when the session cwd is detected as a web project; off suppresses the hint entirely |
| `enforceSearchFirst` | `true` | Append the "search `skills/modern-web-guidance/references/CATALOG.md` first, read the guide, verify against it" clause; off keeps only the short hint (no effect when auto-injection is off) |
| `includeChromeExtensionsSkill` | `true` | Also register `chrome-extensions`; off keeps only the web guidance skill |

Detection is a fixed-filename stat plus one `package.json` read per directory level, never a directory walk, memoized for 5 seconds. It walks up to 64 levels and stops after checking a directory that contains `.git`. The inspected project qualifies through a known web dependency (or `browser` field, or a `vite`/`webpack`/`next`/`astro`-style dev script) in its `package.json`, or through markers in its own directory such as `index.html`, `vite.config.*`, `next.config.*`, `astro.config.*`, `svelte.config.js`, `angular.json`, `tailwind.config.*`.

## Usage

| Scenario | How |
| --- | --- |
| Normal conversation | Just ask, e.g. "add an undoable delete confirmation dialog to the settings page", "turn this table into cards on narrow screens" |
| Explicit retrieval | "Check the modern web guidance for X first" |
| Repo-wide legacy audit | "Scan this project for legacy web patterns"; the agent follows `skills/modern-web-guidance/references/legacy-audit.md` |

When a guide shaped the code, the agent mentions Modern Web Guidance in one line of its summary.

## Differences from upstream

| Upstream | Here | Why |
| --- | --- | --- |
| `npx modern-web-guidance search` / `retrieve` CLI | local `skills/modern-web-guidance/references/CATALOG.md` search plus on-demand file reads | works offline, no registry access, no `npx` permission |
| 234 `(via npx … retrieve "<id>")` cross references | rewritten to relative links into the local corpus, zero CLI calls left | links resolve without the CLI |
| 212 upstream README use-case descriptions plus 5 guide opening paragraphs | merged into one-line catalog summaries | a grep hit is enough to decide whether to read |
| `legacy-scan` deterministic scanner | adapted, explicitly non-exhaustive audit reference | the scanner ships only in the unopened source repo |
| no prompt hint | one-line hint gated by web-project detection | the skill is recalled at the right moment |

## Layout

```
package.json / cordis.patch.yml / icon.svg / LICENSE / NOTICE
docs/          DETAIL.md (Plugin Manager detail page), guide-matrix.md
dsh/index.js   skill registration, web-project detection, hint injection
locale/        en.json, zh.json
scripts/       build-corpus.mjs, validate.js
skills/        modern-web-guidance/ (SKILL.md + references/), chrome-extensions/
tests/         four node:test files
```

## Development

| Command | Purpose |
| --- | --- |
| `pnpm test` (= `node --test tests/`) | 4 test files, 48 cases |
| `node scripts/validate.js` (`pnpm validate`) | structural checks: manifest, patch, icon, locale, skill frontmatter, corpus/`CATALOG.md` agreement, no `npx`, no broken links, required docs |
| `node scripts/build-corpus.mjs --source <upstream skills/modern-web-guidance>` | rebuild `skills/modern-web-guidance/references/`; `--dry-run` reports without writing, `--out` changes the destination |
| `pnpm build:corpus` | rebuild with the script's default `--source` |

Tests use Node's built-in runner; the validator writes nothing and touches no network. After rebuilding the corpus, re-run both and re-check the counts in `docs/guide-matrix.md`.

## Source and license

The corpus comes from [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance) (Apache-2.0, version `1.0.5`, skill version `2026_12_03-43a3eefc`, recorded under `source` in `skills/modern-web-guidance/references/catalog.json`). This plugin only relocates and adapts it for DSH; attribution lives in `NOTICE` and the full license in `LICENSE`. Content fixes belong upstream in `GoogleChrome/modern-web-guidance-src`.

## Known limits

- Catalog search is keyword matching, not semantic search; after two rephrasings the skill says the topic is not covered rather than stretching a guide.
- A monorepo root does not trigger detection when the web package sits in a subdirectory; start the session in that subdirectory.
- The legacy audit is a non-exhaustive seed list and not a security scanner; a clean scan means the seeds did not match, not that the code is modern.
- The guides are vanilla HTML / CSS / JS; framework and SSR adaptation notes are included, but no framework-level refactor is performed.
- The corpus tracks upstream; rebuild and re-verify when upstream changes.

See also [`docs/DETAIL.md`](docs/DETAIL.md) and [`docs/guide-matrix.md`](docs/guide-matrix.md).

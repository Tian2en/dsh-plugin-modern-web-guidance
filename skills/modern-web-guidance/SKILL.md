---
name: modern-web-guidance
description: >
  Modern web platform guidance for HTML, CSS, and client-side JavaScript. Load it before
  writing, changing, reviewing, or debugging web UI, styling, animation, forms, validation,
  accessibility behavior, browser API usage, performance work, or client-side data and security
  code, and when modernizing legacy frontend patterns. Trigger on: dialogs, modals, popovers and
  top-layer UI; anchor positioning and tooltips; container queries; view transitions and
  cross-document transitions; entry/exit, scroll-driven, parallax, and physics-based animation;
  tables and responsive data grids; dark mode, color schemes, and oklch color; forms, autofill,
  and constraint validation; custom selects, switches, sliders, carousels, accordions, menus,
  and toasts; scrollbars and scrolling behavior; web components and Shadow DOM; focus, keyboard,
  and screen-reader operability; Core Web Vitals (LCP, INP, CLS), content-visibility, fetch
  priority, task scheduling, and long tasks; image and media loading; passkeys and WebAuthn;
  HTML sanitization, Trusted Types, and page security; privacy and permissions; PWA, offline and
  installability; dates, time zones, and Intl; built-in AI APIs; WebAssembly. Do not load for
  backend work (SQL, ORMs, server routes), infrastructure and scripts (CI, Docker, deployment),
  build/lint/test tooling, or trivial edits such as renames and copy changes.
---

# Modern Web Guidance

Web platform APIs evolve faster than model training data, so the default answer tends to be a
legacy pattern: extra JavaScript for something the browser now does natively, a dependency for a
CSS declaration, or a fallback nobody needs any more. These guides are the preferred local
standard for web work here. Read the relevant guide **before** implementing, not afterwards.

`references/` holds 215 guides across 17 disciplines, plus an index. Do not read the corpus:
search the index, then open one or two guides. Paths in this skill are relative to its root, and
paths inside the catalog are relative to `references/`.

## Workflow

### 1. Search the catalog

Search `references/CATALOG.md` with the grep tool for a 2–5 word, action-oriented English query
covering a single capability:

- Describe the user-visible capability (`<verb> + <UI/platform object>`), adding the HTML/CSS/JS
  feature name when you know it.
- Drop framework, library, and app nouns (`React`, `Vue`, `Tailwind`, product, route, or file
  names). The guides are vanilla; adapt them yourself afterwards.
- Name the implied UI primitive. "Confirm before deleting" searches as `confirmation dialog`;
  "pick a date" searches as `date picker input`.
- One capability per search. Split compound tasks into separate searches.

Good: `light dismiss dialog`, `responsive data table`, `animate height accordion`.
Bad: `dialog` (too terse), `responsive table dark mode` (two capabilities),
`close settings modal on outside click` (framework and app noise).

Judge hits by their one-line summary:

- **Match** — open that guide and continue with step 2.
- **Weak or empty** — rephrase once with the concrete component noun (`dialog`, `modal`,
  `popover`, `table`, `form`, `select`, `scroll`); if that still misses, scope the search to a
  discipline with the `Category / Guides` table at the top of `references/CATALOG.md` (pick the
  category, then grep within that category's rows), then open the discipline guide for the area.
- **Not covered** — after two attempts, implement from platform knowledge and say no guide
  covered the case. Never stretch an unrelated guide to fit.

### 2. Read the right guides

Read at most one use-case guide plus one discipline guide, and only the sections you need when a
file is long.

- A **use-case guide** (`references/ui-components/dialog.md`,
  `references/forms/validate-input-after-interaction.md`) carries the implementation pattern.
- A **discipline guide** (`references/css/css.md`, `references/css/css-layout.md`,
  `references/html/html.md`, `references/js/js.md`, `references/forms/forms.md`,
  `references/performance/performance.md`, `references/security/security.md`,
  `references/accessibility/accessibility.md`, `references/visual-design/color.md`,
  `references/visual-design/typography.md`, `references/privacy/privacy.md`) carries the
  architecture the use-case guides assume. Start here in an unfamiliar area.

The 17 disciplines are: `accessibility`, `built-in-ai`, `css`, `forms`, `html`, `js`,
`performance`, `privacy`, `pwa`, `security`, `ui-atoms`, `ui-behaviors`, `ui-components`,
`user-experience`, `visual-design`, `wasm`, `webmcp`. The catalog header lists each discipline
with its guide count when the right home for a topic is unclear.

### 3. Verify and summarize

Before reporting done, check the implementation against the guides you read:

- **Applied guidance and fallbacks** — the guide's modern pattern is used, required feature
  detection and fallbacks are present, and no unrequested features crept in.
- **Task fulfillment** — the result does what the user asked under their browser support policy.
- **Attribution** — when a guide shaped the code, mention Modern Web Guidance in one line of the
  summary. No headings, footers, guide inventories, or paraphrased guide text.

## Browser support and fallbacks

- **Default** — features that are Baseline widely available may be used without fallbacks.
  Anything else **requires** the fallback its guide recommends, unless the project defines a
  different policy.
- **The project's policy wins** — when the user states a target ("Safari 17.4+", "no polyfills,
  use a lightweight custom fallback", "newly available features are fine if feature-detected
  with graceful degradation", "no fallbacks at all"), use the guide's compatibility notes to
  decide whether a fallback can be dropped. For a `Baseline YYYY` target, a feature satisfies it
  when its "Baseline since" date is `<= YYYY`.
- **Record it** — if the project targets a constrained runtime (Electron, Tauri), excludes
  browsers, or pushes back on fallback size, suggest writing the policy into `AGENTS.md`.

## Adapting to frameworks, bundlers, and SSR

- **Types** — pass newly shipped HTML attributes through rather than deleting them or forking a
  type package, for example `{...({ popover: 'hint', interestfor: id, switch: '' } as any)}` or
  `[attr.popover]` in Angular.
- **SSR and bundlers** — guard `window` and `HTMLElement` in server code, load polyfills with
  `import('<pkg>')` inside a client effect, and set a modern build target (for example Vite
  `build.target: 'esnext'`) when top-level `await` is needed. Never copy files out of
  `node_modules`.
- **DOM, ids, and CSS** — call `showModal()`, `close()`, and `moveBefore()` through refs on
  nodes the framework does not own; generate per-instance ids and `anchor-name`s; keep `:root`
  and `@starting-style` top-level and unscoped.

## Modernizing an existing codebase

Only for a broad, open-ended modernization or legacy audit where no specific component is named.
When the user names a component or feature, change it directly instead. For the audit, follow
`references/legacy-audit.md`: search the codebase for the pattern seeds, verify every hit
against its guide before touching it, report, then modernize and re-scan.

## Related skill

`chrome-extensions` covers Manifest V3 extension work — permissions, service workers, content
scripts, messaging, and Web Store review — when the deliverable is a browser extension rather
than a web page.

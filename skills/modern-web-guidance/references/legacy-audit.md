# Legacy pattern audit

Use this audit when the request is a broad, open-ended modernization of an existing frontend — "modernize this codebase", "find the legacy patterns", "audit for outdated web APIs" — rather than a change to one named component or feature. When the user names a component, open its guide and edit directly; a scan adds cost without adding information. When the codebase turns out to be a browser extension rather than a web page, switch to the `chrome-extensions` skill.

The upstream `legacy-scan` tool applies a deterministic rule set (`keepWhen` / `dropWhen` scoring) to a codebase and emits machine-checked findings. That tool lives in the `modern-web-guidance-src` repository, which is **not part of this package**: only the guidance corpus ships here. Two consequences follow, and both are load-bearing:

- **This file is an adapted, non-exhaustive substitute.** There is no scanner, no rule engine, and no scoring. The table below is a set of grep seeds mined from the shipped guides, not a reproduction of upstream rules.
- **Upstream's deterministic rules cover roughly 20% of the corpus.** The remaining guides state their guidance in prose and DO/DON'T bullets that no rule engine reads. A clean result here therefore means "nothing matched these seeds", never "this codebase is modern".

Treat every hit as a question to answer against the guide it cites, never as a verdict.

## Workflow

### 1. Scan

Search the codebase for the seeds in [Pattern seeds](#pattern-seeds) with the grep tool. Scope each run:

- Restrict to source files (`*.js`, `*.jsx`, `*.ts`, `*.tsx`, `*.html`, `*.css`, and the project's template extensions).
- Exclude `node_modules/`, `vendor/`, `dist/`, `build/`, generated bundles, and `*.min.*`.
- Run one seed at a time. A combined pattern loses the file:line context you need in step 2.
- Record every hit as `path:line` before deciding anything. Re-scanning to rebuild the list costs more than storing it.

### 2. Verify each hit

Open the guide the seed cites and compare the hit with that guide's DO / DON'T / MANDATORY lines. The seed matched *syntax*; the guide decides whether the syntax is wrong *here*. Discard, explicitly and in writing, every hit that falls into one of these classes:

- **Fallback and degradation code.** Code that the guide itself requires as a fallback for browsers below the project's Baseline target is correct by definition. `@supports not (scrollbar-color: auto)` blocks around `::-webkit-scrollbar` styling, and `document.execCommand('copy')` behind a missing or rejecting `navigator.clipboard`, are the guide's prescribed paths, not leftovers.
- **Cross-file helpers.** A legacy-looking call inside a shared utility serves many call sites with different support requirements. Rewriting it changes behavior for callers you were not asked to touch.
- **Third-party and vendor code.** Upstream library internals are not yours to modernize; report them at most as a note about the dependency.
- **Lookalike-but-correct usage.** The same syntax is often mandatory elsewhere. `references/js/js.md` states three directly: `[...arr].sort()` is required when the receiver is a `string`, `Set`, `Map.keys()`, generator, `NodeList`, `HTMLCollection`, or `arguments` (copying methods throw on those); `slice().reverse().findIndex()` must not be converted without auditing multi-argument callbacks and the `-1` miss math; and `[...typedArray].sort()` must stay when numeric ordering and a `TypedArray` return type are intended. A seed hit that is one of these is a false positive — keep the code.
- **Non-web contexts.** Node scripts, SSR server code, build tooling, CLI utilities, and tests do not run against the browser feature set these guides describe. Skip them, or flag them for a plain JavaScript review instead.

A hit you cannot tie to a specific line in its guide is a false positive until proven otherwise. Do not invent a justification to keep the finding.

### 3. Report

Group verified findings by guide id, one line per finding:

```
references/js/js.md — 4 findings
  src/state/clone.ts:12   JSON.parse(JSON.stringify(state)) → structuredClone
  src/list/sort.ts:44     [...rows].sort(cmp) → toSorted (rows is a plain Array)
```

Keep the discarded false positives in a separate list with the reason each was kept. That list is the part reviewers actually check, and it documents the support policy the codebase follows.

### 4. Modernize

Read the cited guide in full before editing, then change one pattern class at a time. Two rules constrain the rewrite:

- **Keep the fallbacks the guide requires.** Modernizing a supported pattern does not license deleting its below-Baseline path. If the project's support policy allows dropping a fallback, that is a separate, stated decision.
- **Do not rewrite beyond the verified finding.** A scan justifies the specific change it proved; adjacent "while I'm here" edits re-open the verification problem.

### 5. Re-scan the same paths

Run the same seeds against the same paths. Expect two kinds of remaining hits:

- Hits that were always false positives (step 2 list) — unchanged.
- Fallbacks the guide requires, which still match the seed by design.

A non-empty result after a successful audit is normal. Never delete a required fallback, or barbarize a correct lookalike, to make the scan come back clean; instead record in the report which remaining hits are intentional and why.

## Pattern seeds

Each seed is a grep pattern for the legacy form, the modern replacement the cited guide prescribes, and the reason the replacement is better. Verify against the guide before changing anything.

| Legacy pattern (grep) | Modern replacement | Guide |
|---|---|---|
| `JSON\.parse\(JSON\.stringify\(` | `structuredClone(value)` — clones structured data without the JSON round-trip that silently turns dates into strings and throws on cycles. | references/js/js.md |
| `\[\.\.\.[^\]]*\]\.sort\(` | `.toSorted(compareFn)` — sorts without allocating a clone and without mutating a caller's array. | references/js/js.md |
| `\[\.\.\.[^\]]*\]\.reverse\(` | `.toReversed()` — same non-mutating argument as `toSorted()`; only valid when the receiver is already an `Array`. | references/js/js.md |
| `\.reduce\(\(acc` | `Object.groupBy(items, fn)` — groups without a hand-rolled accumulator that collides with `Object.prototype` keys such as `constructor`. | references/js/js.md |
| `let resolve, reject` | `Promise.withResolvers()` — returns the promise and both settlements instead of declaring mutable outer bindings. | references/js/js.md |
| `new AbortController\(\)` | `AbortSignal.timeout(ms)` — passes the signal directly to `fetch()` or `addEventListener()` instead of wiring a one-off controller to `setTimeout()`. | references/js/js.md |
| `\.split\('&'\)` | `new URLSearchParams(input)` — parses, mutates, and serializes query strings instead of manual split loops over `&` and `=`. | references/js/js.md |
| `decodeURIComponent\(escape\(` | `new TextDecoder().decode(bytes)` — decodes UTF-8 bytes without the `escape` round-trip that corrupts multi-byte characters. | references/js/js.md |
| `innerHTML = ''` | `el.replaceChildren()` — clears children without invoking the HTML parser, and works under Trusted Types. | references/js/js.md |
| `document\.createEvent\(` | `new Event()`, `new CustomEvent()`, specialized constructors like `new MouseEvent()` — replaces the deprecated creation and `init*` methods. | references/js/js.md |
| `new Error\('[^']*' \+` | `new Error(message, { cause: err })` — chains errors through the non-enumerable spec property instead of concatenating messages. | references/js/js.md |
| `new Date\(` for calendar values | `Temporal.PlainDate` — a calendar date carries no instant and no zone, so a birthday or billing date cannot shift a day for users west of UTC. | references/js/capture-location-agnostic-data.md |
| `Date\.parse\(` | `Temporal.Instant.from(iso)` — preserves sub-millisecond digits that `Date` truncates, so same-millisecond events sort deterministically. | references/js/sort-high-precision-timestamps.md |
| `\.innerHTML\s*=` | `textContent`, or `setHTML()` for HTML — stops strings from reaching a DOM XSS sink; `innerHTML` is only for trusted, sanitized markup. | references/security/security.md |
| `document\.write\(` | `DOMParser` or `document.createElement()` — `document.write` is a dangerous string sink that rewrites the document, and building nodes avoids it. | references/security/security.md |
| `X-Frame-Options` | `Content-Security-Policy: frame-ancestors` — the header cannot express cross-origin allowlists and its `ALLOW-FROM` form is obsolete. | references/security/security.md |
| `Access-Control-Request-Private-Network` | Plain CORS with the Local Network Access permission — the old Private Network Access preflight was never enforced as a blocking requirement. | references/security/local-network-access.md |
| `name:\s*['"]local-network-access['"]` | The granular `local-network` / `loopback-network` permission names — the combined name is a legacy alias that crashed older Chrome renderers. | references/security/local-network-access.md |
| `document\.execCommand\(['"]copy` | `navigator.clipboard.writeText()` — the async Clipboard API is the supported path; `execCommand` is a last resort only when `navigator.clipboard` is absent or rejects. | references/ui-components/copy-button.md |
| `@import` | `<link rel="stylesheet" integrity="…" crossorigin="anonymous">` — only `<link>` carries SRI and referrer policy in every browser. | references/security/secure-external-subresources.md |
| `navigator\.userAgent` | Feature detection, e.g. `'method' in object` — detects the capability instead of guessing it from a spoofable string. | references/privacy/privacy.md |
| `importance=` | `fetchpriority=` — `importance` was renamed before shipping and is supported by no browser. | references/performance/optimize-image-priority.md |
| `loading="auto"` | Omit the attribute, or use `loading="lazy"` — the `auto` value was removed and is unsupported. | references/performance/optimize-image-priority.md |
| `importance:` in fetch options | `priority:` — the fetch option was renamed; `importance` is deprecated. | references/performance/deprioritize-background-fetches.md |
| `role="dialog"` | Remove it (and `aria-modal`) from a native `<dialog>` — the element already exposes the role and modal semantics. | references/ui-components/dialog.md |
| `[Dd]ialog\w*\.show\(\)` | `showModal()`, or declaratively `command="show-modal"` — on a `<dialog>` element only, the non-modal `show()` skips inertness, focus containment, and Esc dismissal. | references/ui-components/dialog.md |
| `(?:html\|body)[^{}]*\{[^}]*overflow:\s*hidden` | `dialog::backdrop { overscroll-behavior: contain; }` — this is the page-scroll-lock behind a modal `<dialog>`; locking with `overflow: hidden` or `position: fixed` on `body`/`html` loses scroll position. | references/ui-components/dialog.md |
| `aria-activedescendant` | `focusgroup` — supplies the roving-focus and `tablist` behavior instead of a hand-written roving `tabindex`. | references/ui-components/tabs.md |
| `overscroll-behavior:` (carousel and scroll-snap containers only) | `overscroll-behavior-x` / `-y` — on a carousel or scroll-snap container the shorthand contains both axes and can stop the page from scrolling next to it. | references/ui-components/carousel.md |
| `tabindex="[1-9]` | `tabindex="0"` plus DOM order — positive values impose an order unrelated to the expected sequence. | references/accessibility/accessibility.md |
| `<div role="button"` | `<button>` — the native element brings role, keyboard activation, and focus for free. | references/accessibility/accessibility.md |
| `outline:\s*none` | `:focus-visible { outline: … }` — a suppressed native indicator needs a replacement meeting 3:1 contrast. | references/accessibility/accessibility.md |
| `onclick="` | `addEventListener` — inline handlers cannot satisfy a strict CSP and mix behavior into markup. | references/forms/forms.md |
| `-sUSE_PTHREADS` | `-pthread` — the Emscripten alias is superseded; `-sMEMORY64` maps to `-m64` for the same reason. | references/wasm/cpp-on-the-web.md |
| `navigator\.modelContext` | `document.modelContext` behind feature detection — `navigator.modelContext` was deprecated in Chromium 150. | references/webmcp/agentic-javascript-tools.md |

### Review-only rules (not grep seeds)

These five rules cannot be expressed as a grep seed: each one matches ubiquitous, usually legitimate syntax, so a scan would flag normal code and invite edits nobody asked for. Check them only while reading the cited guide for a component you are already working on — do not change code merely because one of these is present.

- **Heading line spacing** — space heading lines with Flexbox or Grid `gap`, not `line-height`, so gaps stay uniform across lines of different font-size: `references/visual-design/equal-width-text-lines.md`.
- **Fixed height on text containers** — use `min-block-size` instead of a fixed `height` on anything containing text, so wrapped and zoomed content is not clipped: `references/user-experience/form-factor-adaptation.md`.
- **Non-rectangular shadows** — use `filter: drop-shadow()` instead of `box-shadow` when the shadow must follow a non-rectangular shape or a transparent PNG: `references/visual-design/visual-effects.md`.
- **Faked text decoration** — use the native `text-decoration` properties instead of faking underlines with `border-bottom`, background gradients, or pseudo-elements: `references/visual-design/custom-text-decorations.md`.
- **Component layout breakpoints** — use `@container` queries instead of viewport-width `@media (min-width: …)` rules for component layout, so a component adapts to the space it is placed in: `references/user-experience/form-factor-adaptation.md`.

## Limits

- **Deterministic subset only.** The seeds reproduce the patterns that carry an explicit rule in a guide. Prose-only guidance, architectural advice, and Baseline policy are not audited by this file.
- **Not a security scanner.** `document.write`, `innerHTML`, and `eval` appear here because a guide forbids them for untrusted input; this audit proves nothing about injection reachability, CSP coverage, or dependency risk. Use dedicated tooling for that.
- **Precision depends on grep.** A seed matches syntax anywhere it appears, including comments, strings, documentation, and minified bundles that the exclusions miss.
- **Verification is manual by design.** Every hit needs the cited guide read against it, and a false-positive decision needs its reason recorded.
- **Re-scan is expected to stay non-empty.** Required fallbacks match their own seeds; a clean scan is not a success criterion, and a suppressed fallback is a defect.
- **Review still stands between the audit and a merge.** Behavior must be re-verified with the project's tests and, for interaction and layout changes, by hand.

# 学科覆盖矩阵

17 个学科下共 217 篇指南。下表篇数按目录逐个统计，数据源是 `skills/modern-web-guidance/references/catalog.json` 的 `guides` 数组（`generated.guides` 同样记为 217）；表中路径均相对 `skills/modern-web-guidance/references/`。

「学科级指南」列给出覆盖该学科整体的总纲式文档，`—` 表示该学科只有具体用例篇。代表指南是按常用程度挑的 2–3 个示例，不是权威排序。

| 学科 | 篇数 | 学科级指南 | 代表指南（id） |
| --- | --: | --- | --- |
| `accessibility` | 4 | `accessibility/accessibility.md` | `accessibility`、`accessible-error-announcement`、`respect-os-text-scale` |
| `built-in-ai` | 5 | — | `prompt-api`、`translator`、`summarizer` |
| `css` | 18 | `css/css.md`、`css/css-layout.md` | `css`、`css-layout`、`style-parent-with-has` |
| `forms` | 20 | `forms/forms.md` | `forms`、`autofill-sign-in-form`、`validate-input-after-interaction` |
| `html` | 8 | `html/html.md` | `html`、`web-components`、`form-associated-custom-elements` |
| `js` | 6 | `js/js.md` | `js`、`capture-location-agnostic-data`、`sort-high-precision-timestamps` |
| `performance` | 29 | `performance/performance.md` | `performance`、`identify-inp-causes`、`optimize-image-priority` |
| `privacy` | 1 | `privacy/privacy.md`（该学科唯一一篇） | `privacy` |
| `pwa` | 2 | — | `install-web-app`、`migrate-web-app-origin` |
| `security` | 17 | `security/security.md` | `security`、`passkeys`、`trusted-types` |
| `ui-atoms` | 13 | — | `responsive-table`、`icons`、`viewport-aware-dropdowns` |
| `ui-behaviors` | 39 | `ui-behaviors/motion.md`（动效总纲） | `motion`、`light-dismiss-a-dialog`、`same-document-transitions` |
| `ui-components` | 25 | — | `dialog`、`accordion`、`menu` |
| `user-experience` | 3 | — | `form-factor-adaptation`、`natural-interactions`、`content-first-noise-reduction` |
| `visual-design` | 23 | `visual-design/color.md`、`visual-design/typography.md`、`visual-design/visual-effects.md` | `color`、`typography`、`dark-mode` |
| `wasm` | 1 | `wasm/cpp-on-the-web.md`（该学科唯一一篇） | `cpp-on-the-web` |
| `webmcp` | 3 | `webmcp/webmcp.md` | `webmcp`、`agentic-forms`、`agentic-javascript-tools` |
| **合计** | **217** | 9 个学科有同名总纲；另有 5 篇横向总纲 | — |

篇数最多的三个学科是 `ui-behaviors`（39）、`performance`（29）、`ui-components`（25）；`privacy` 与 `wasm` 各只有 1 篇。

上游 v1.0.5 新增 `rating`（`forms`，该学科增至 20 篇）与 `element-shape`（`visual-design`，该学科增至 23 篇），两篇都是具体用例篇，因此学科级指南的 9 篇同名总纲与 5 篇横向总纲不变。

## 统计口径与复核

- 篇数 = `skills/modern-web-guidance/references/<学科>/` 下的 `*.md` 文件数 = `skills/modern-web-guidance/references/catalog.json` 中该 `category` 的条目数。
- 合计 217 与 `catalog.json` 的 `guides.length` 一致，也与 `skills/modern-web-guidance/references/CATALOG.md` 顶部「Category / Guides」表之和一致。
- 复核命令（在仓库根执行）：

```
node -e "const c=require('./skills/modern-web-guidance/references/catalog.json');const m={};for(const g of c.guides)m[g.category]=(m[g.category]||0)+1;console.log(c.guides.length, Object.keys(m).length)"
```

输出应为 `217 17`。`node scripts/validate.js` 也会核对磁盘上的 217 篇与 `catalog.json`、`CATALOG.md` 是否一一对应。

## 学科级指南列表

同名总纲（9 个学科，文件名与学科目录同名）：

| 学科 | 文件 | 标题 |
| --- | --- | --- |
| `accessibility` | `accessibility/accessibility.md` | Accessibility Coding Guidelines |
| `css` | `css/css.md` | CSS: Modern Architecture |
| `forms` | `forms/forms.md` | Forms |
| `html` | `html/html.md` | HTML |
| `js` | `js/js.md` | JavaScript |
| `performance` | `performance/performance.md` | Performance |
| `privacy` | `privacy/privacy.md` | Web Privacy Guidelines for Developers |
| `security` | `security/security.md` | Web Security |
| `webmcp` | `webmcp/webmcp.md` | WebMCP |

横向总纲（覆盖同学科多个用例，非同名文件）：

| 文件 | 标题 | 归属学科 |
| --- | --- | --- |
| `css/css-layout.md` | CSS Layouts and Responsive Design | `css` |
| `visual-design/color.md` | Color | `visual-design` |
| `visual-design/typography.md` | Typography | `visual-design` |
| `visual-design/visual-effects.md` | Visual effects | `visual-design` |
| `ui-behaviors/motion.md` | Motion | `ui-behaviors` |

`skills/modern-web-guidance/SKILL.md` 的工作流把 `css/css.md`、`css/css-layout.md`、`html/html.md`、`js/js.md`、`forms/forms.md`、`performance/performance.md`、`security/security.md`、`accessibility/accessibility.md`、`visual-design/color.md`、`visual-design/typography.md`、`privacy/privacy.md` 明确列为学科级指南；上表其余条目按文件自身内容判定。

没有总纲、只有用例篇的学科（5 个）：`built-in-ai`、`pwa`、`ui-atoms`、`ui-components`、`user-experience`。这些学科按组件或 API 分篇，检索时直接命中用例指南即可。

## 维护

语料重建后本表会变，流程是：`node scripts/build-corpus.mjs --source <上游 skills/modern-web-guidance>` 重建 `skills/modern-web-guidance/references/`，再按上面的复核命令确认 `217 17`，最后按目录逐一核对本表篇数。

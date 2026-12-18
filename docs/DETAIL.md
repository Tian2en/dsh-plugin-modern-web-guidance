# 现代 Web 实践指南

把 GoogleChrome/modern-web-guidance 的技能语料搬到 DeepSeek Harness 里，让 Agent 在写 HTML、CSS、客户端 JavaScript 之前先查指南，而不是凭训练数据里的旧写法作答。

## 它做什么

装上后，技能目录里会多出两项：

| 技能 | 用途 |
| --- | --- |
| `modern-web-guidance` | 217 篇按 17 个学科组织的现代 Web 指南，配一份可检索目录 |
| `chrome-extensions` | Manifest V3 扩展开发与 Chrome Web Store 上架，含 23 篇参考 |

会话工作目录被识别为网页项目时，插件还会往系统提示里加一句短提示，让 Agent 先去查目录。查指南用的是本地的 `references/CATALOG.md`（grep 一到两个关键词命中条目），不联网、不跑 npx、不装任何依赖。

## 保留了什么

上游这套东西的价值不在目录结构，而在三件事，本次改造原样保留：

1. **语料本身**：217 篇指南逐篇搬运，DO/DON'T 规则、代码示例、Baseline 兼容性说明与回退建议一句未删。
2. **先检索后实现的工作流**：先按“能力”而不是“组件名”检索、一次只查一个能力、命中后只读一到两篇（用例篇 + 学科篇）、实现完再回头对照指南核验。
3. **精度**：触发面写得很具体（对话框、锚点定位、容器查询、视图过渡、表单校验、自填充、无障碍、Core Web Vitals、passkey、可信类型……），同时明确排除后端、基础设施、构建工具与琐碎改动，避免技能被无谓加载。

浏览器支持策略（Baseline 默认可直接用、非 widely available 必须按指南给回退、用户自定义策略优先、建议写进 `AGENTS.md`）以及 React/Vue/SSR/打包器的适配要点也一并保留。

## 改了什么

| 上游做法 | 本插件做法 | 原因 |
| --- | --- | --- |
| `npx modern-web-guidance search/retrieve` 调 CLI | 本地 `references/CATALOG.md` + 按需读文件 | 离线可用、不依赖 npm 网络、不需要放行 `npx` 权限 |
| 234 处 `(via npx ... retrieve "<id>")` 交叉引用（分布在 78 篇指南里） | 改写为指向本地指南文件的相对链接 | 链接可直接打开，不会因为 CLI 不可用而断掉 |
| 上游 README 里的 212 条用例描述、5 篇指南首段 | 合并生成 `CATALOG.md` / `catalog.json` | 检索目录每行一句摘要，grep 命中后就能判断该不该读 |
| `legacy-scan` CLI（确定性扫描器，只在未开源的 src 仓库） | `references/legacy-audit.md` 的适配版审计流程 | 上游扫描器没有随包发布；这里给出以指南 DON'T 条目为依据的可 grep 起点表，并说明它是非穷尽的 |
| 无系统提示注入 | 识别网页项目后注入一句提示，可用配置关掉 | 让技能在正确时机被想起，同时不打扰非 Web 会话 |

## 用法

正常对话即可，例如“给设置页加个可撤销的删除确认弹窗”“把这个表格在窄屏下改成卡片”“表单校验只在该字段失焦后提示”。Agent 会在动手前查目录、读对应指南，实现后对照指南核验，并在总结里用一句话点出参考了 Modern Web Guidance。

要主动触发检索，可以直接说“先查一下现代 Web 指南里的 XX 怎么写”；要做整体代码现代化审计，说“扫一遍这个项目的遗留 Web 写法”，Agent 会走 `legacy-audit` 流程。

## 配置

插件行里三个开关：

| 开关 | 默认 | 作用 |
| --- | --- | --- |
| `autoInjectOnWebProject` | 开 | 仅在识别出网页项目时注入提示。识别依据：工作目录或其祖先目录里的 `package.json`（含 React/Vue/Svelte/Vite 等 Web 依赖或开发脚本）、`index.html`、或框架配置文件。向上查找止于 `.git` 所在的仓库边界 |
| `enforceSearchFirst` | 开 | 在提示里追加“先查目录再写”的说明。关掉只留一句短提示 |
| `includeChromeExtensionsSkill` | 开 | 同时注册 `chrome-extensions` 技能。关掉只留 Web 指南 |

识别只做文件名探测和一次 `package.json` 读取，5 秒缓存，不遍历目录、不解析锁文件。工作目录是 monorepo 根（Web 子包在子目录里）时不会命中——这种情况直接从子包目录开会话即可。

## 覆盖范围

17 个学科：`accessibility`、`built-in-ai`、`css`、`forms`、`html`、`js`、`performance`、`privacy`、`pwa`、`security`、`ui-atoms`、`ui-behaviors`、`ui-components`、`user-experience`、`visual-design`、`wasm`、`webmcp`。

学科下共 217 篇指南。上游自述覆盖 284 个现代 Web 特性与 212 个真实用例；本插件可核对的数字是 217 篇指南、17 个学科、234 处已本地化的交叉引用。各学科篇数见 `docs/guide-matrix.md`，完整条目见 `skills/modern-web-guidance/references/CATALOG.md`。

上游 v1.0.5 新增 `forms/rating`（星级评分）与 `visual-design/element-shape`（非矩形元素形状）两篇用例指南，并更新 14 篇已有指南；其中 `forms` 增至 20 篇、`visual-design` 增至 23 篇。

## 来源与许可

指南语料来自 GoogleChrome/modern-web-guidance（Apache-2.0，版本 1.0.5，skill 版本 2026_12_03-43a3eefc），整理与托管归属上游团队与社区。本插件只做搬运与 DSH 适配，声明见 `NOTICE`，许可全文见 `LICENSE`。上游仓库是发布目标仓库，内容的增补与勘误请提交到 `GoogleChrome/modern-web-guidance-src`。

## 限制

- 指南是 vanilla HTML/CSS/JS 写法，框架适配要点在技能开头，但不会替你做框架层面的重构。
- 目录检索是关键词匹配，不是语义搜索；两次改写仍未命中时，技能会明确说明没有覆盖该主题，而不是硬套不相关的指南。
- 遗留审计是非穷尽的起点表，不是上游那个确定性扫描器，也不做安全检查。
- 语料随上游更新，需要时用 `scripts/build-corpus.mjs --source <上游 skills 目录>` 重新生成，并重跑 `pnpm test` 与 `node scripts/validate.js`。

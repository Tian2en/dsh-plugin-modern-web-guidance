# 现代 Web 实践指南

`@dsh/plugin-modern-web-guidance`：把 GoogleChrome/modern-web-guidance 的指南语料装进 DeepSeek Harness，让 Agent 在写 HTML、CSS 与客户端 JavaScript 之前先查本地指南，而不是按训练数据里的旧写法作答。

## 关键事实

| 项 | 值 |
| --- | --- |
| 包名 / 版本 | `@dsh/plugin-modern-web-guidance` / `1.3.0` |
| 技能 | 2 个：`modern-web-guidance`、`chrome-extensions` |
| 指南 | 217 篇，17 个学科 |
| 检索方式 | 本地 `skills/modern-web-guidance/references/CATALOG.md` 关键词检索，按需读 1–2 篇 |
| 联网与依赖 | 完全离线；无运行时依赖，无 `npx` 调用 |
| 引擎要求 | `engines.dsh: ^0.4.0-alpha.1`、`engines.node: >=18` |
| 许可 | Apache-2.0（见 `LICENSE` 与 `NOTICE`） |

## 它解决什么问题

Web 平台 API 的演进速度快过模型训练数据，默认答案容易落在过时写法上：

- 用 JavaScript 重实现浏览器已原生支持的能力（`<dialog>`、`popover`、可定制 `<select>`、视图过渡）。
- 为一条 CSS 声明引入依赖或运行时，而平台已有对应特性。
- 保留已无必要的回退与前缀，或反过来在非 Baseline 特性上不给回退。
- 不知道新 API 的可用状态、DO / DON'T 细节和推荐回退策略。

插件给出的做法是：先按“能力”检索指南目录，读命中条目，再动手实现，最后对照指南核验。

## 包含内容

| 位置 | 内容 |
| --- | --- |
| `skills/modern-web-guidance/SKILL.md` | 工作流：检索目录 → 读 1 篇用例指南 + 1 篇学科级指南 → 实现后核验；浏览器支持策略与框架/SSR 适配要点 |
| `skills/modern-web-guidance/references/` | 217 篇指南，按 17 个学科分目录；另有下方三个索引/参考文件 |
| `skills/modern-web-guidance/references/CATALOG.md` | 检索目录：每条一行 `id — 摘要`，顶部是按学科的篇数表 |
| `skills/modern-web-guidance/references/catalog.json` | 同一份目录的机器可读版本：`source` 元数据、`generated` 计数、`guides[]`（`id` / `category` / `path` / `title` / `summary`） |
| `skills/modern-web-guidance/references/legacy-audit.md` | 遗留写法审计流程与可 grep 的起点表（扫描 → 逐条对照指南核验 → 报告 → 改造 → 复扫） |
| `skills/chrome-extensions/` | Manifest V3 扩展开发与 Chrome Web Store 上架：`skills/chrome-extensions/SKILL.md` 加 23 篇参考 |

`CATALOG.md` 与 `catalog.json` 的 217 条摘要中，212 条取自上游 README 的用例描述，5 条取自指南首段（`accessibility`、`prompt-api`、`forms`、`html`、`performance`）。

上游 v1.0.5 新增 `forms/rating`（星级评分）与 `visual-design/element-shape`（非矩形元素形状）两篇指南，并更新 14 篇已有指南（覆盖安全、性能、无障碍、UI 行为与组件等）。

## 安装与启用

本包本身就是 bundle：`package.json` 里 `dsh.bundle.patch` 指向 `cordis.patch.yml`，patch 只做一件事——插入插件行 `modern-web-guidance`，`config: {}` 表示三个开关全部取默认值。包未在公共 npm registry 上发布，按本地目录安装即可，不需要额外打包步骤。

1. 打开 Plugin Manager，选择安装 bundle，目标填本仓库根目录（含 `package.json` 与 `cordis.patch.yml` 的目录）。
2. 也可以让 Agent 用 `plugin_manager` 的 `install_bundle` 装同一路径。
3. 启用后技能目录里出现 `modern-web-guidance`；`chrome-extensions` 默认一并注册，可用配置关掉。
4. 改完源码重装：同一路径再装一次即可，不需要重新打包或发布。

面板文案随 DSH 版本变化，具体措辞以当前版本的 Plugin Manager 为准。

## 配置

插件行有三个布尔开关，默认全开：

| 开关 | 默认 | 作用 |
| --- | --- | --- |
| `autoInjectOnWebProject` | `true` | 仅当会话工作目录被识别为网页项目时，向系统提示注入一段短提示；关掉则完全不注入 |
| `enforceSearchFirst` | `true` | 在短提示后追加“先查 `skills/modern-web-guidance/references/CATALOG.md`、读命中指南、再对照核验”的说明；关掉只留短提示（`autoInjectOnWebProject` 关掉时本项无效） |
| `includeChromeExtensionsSkill` | `true` | 同时注册 `chrome-extensions` 技能；关掉只留 `modern-web-guidance` |

网页项目探测（`dsh/index.js`）只做文件名探测和一次 `package.json` 读取，不遍历目录、不解析锁文件，结果缓存 5 秒：

- 从会话工作目录向上查找，最多 64 层，遇到含 `.git` 的仓库边界时检查完该层即停。
- 命中依据一：`package.json` 的 `dependencies` / `devDependencies` / `peerDependencies` / `optionalDependencies` 里出现已知 Web 依赖（`react`、`vue`、`svelte`、`vite`、`next`、`tailwindcss` 等），或用 `browser` 字段声明入口，或 `scripts` 里运行 `vite` / `webpack` / `next` / `astro` 等开发服务器。
- 命中依据二：被探测项目目录里的固定文件名（每次只做一次 `statSync`，不读目录），如 `index.html`、`vite.config.*`、`next.config.*`、`nuxt.config.*`、`astro.config.*`、`svelte.config.js`、`gatsby-config.js`、`angular.json`、`tailwind.config.*`。

## 使用方式

| 场景 | 做法 |
| --- | --- |
| 正常对话 | 直接提需求即可，例如“给设置页加一个可撤销的删除确认弹窗”“把这个表格在窄屏下改成卡片”“表单校验只在该字段失焦后提示” |
| 主动检索 | 说“先查一下现代 Web 指南里的 XX 怎么写”，或直接点名要读哪篇指南 |
| 整体遗留审计 | 说“扫一遍这个项目的遗留 Web 写法”，Agent 走 `skills/modern-web-guidance/references/legacy-audit.md` 的流程 |

技能要求 Agent 在实现后对照所读指南核验，并在总结里用一句话点出参考了 Modern Web Guidance；不写标题、页脚或指南清单。

## 与上游的差异

| 上游做法 | 本插件做法 | 原因 |
| --- | --- | --- |
| `npx modern-web-guidance search` / `retrieve` 调 CLI | 本地 `skills/modern-web-guidance/references/CATALOG.md` 检索 + 按需读文件 | 离线可用、不依赖 npm 网络、不需要放行 `npx` 权限 |
| 234 处 `(via npx -y modern-web-guidance@latest retrieve "<id>")` 交叉引用 | 全部改写为指向本地指南文件的相对链接（`scripts/build-corpus.mjs` 完成，0 处残留 CLI 调用） | 链接可直接打开，不会因为 CLI 不可用而断掉 |
| 上游 README 的 212 条用例描述与 5 篇指南首段 | 合并生成 `skills/modern-web-guidance/references/CATALOG.md` 与 `catalog.json`，每行一句摘要 | grep 命中后就能判断该不该读 |
| `legacy-scan` CLI（确定性扫描器，只在未开源的 src 仓库） | `skills/modern-web-guidance/references/legacy-audit.md` 的适配版审计流程 | 上游扫描器没有随包发布；这里给出以指南 DON'T 条目为依据的 grep 起点表，并声明其非穷尽 |
| 无系统提示注入 | 识别网页项目后注入一句提示，可用配置关掉 | 让技能在正确时机被想起，同时不打扰非 Web 会话 |

指南正文除交叉引用按上表改写外，内容与上游一致；DO / DON'T 规则、代码示例、Baseline 说明与回退建议均保留。

## 目录结构

```
dsh-plugin-modern-web-guidance/
├── package.json            # bundle 声明（dsh.bundle.patch）、scripts、files
├── cordis.patch.yml        # 插入插件行 modern-web-guidance
├── icon.svg
├── LICENSE
├── NOTICE
├── README.md
├── README.en.md
├── docs/
│   ├── DETAIL.md           # Plugin Manager 详情页（locale/*.json 的 meta.detail）
│   └── guide-matrix.md     # 学科覆盖矩阵
├── dsh/
│   └── index.js            # 注册技能 + 网页项目探测 + 提示注入
├── locale/
│   ├── en.json
│   └── zh.json
├── scripts/
│   ├── build-corpus.mjs    # 从上游重建 references/
│   └── validate.js         # 结构校验
├── skills/
│   ├── chrome-extensions/
│   │   ├── SKILL.md
│   │   └── references/     # 23 篇（extensions/ + webstore/）
│   └── modern-web-guidance/
│       ├── SKILL.md
│       └── references/
│           ├── CATALOG.md
│           ├── catalog.json
│           ├── legacy-audit.md
│           └── <17 个学科目录>/   # 217 篇指南
└── tests/                  # 4 个测试文件
```

## 开发

| 命令 | 作用 |
| --- | --- |
| `pnpm test`（等价 `node --test tests/`） | 运行 `tests/` 下的 4 个测试文件，共 48 个用例 |
| `node scripts/validate.js`（`pnpm validate`） | 结构校验：manifest / patch / icon / locale、SKILL frontmatter、语料与 CATALOG 一致性（217 篇、无重复 id、无 `npx`、无断链）、文档存在性 |
| `node scripts/build-corpus.mjs --source <上游 skills/modern-web-guidance>` | 从上游重建 `skills/modern-web-guidance/references/`；`--dry-run` 只统计不写入，`--out` 改输出目录 |
| `pnpm build:corpus` | 用脚本内置的默认 `--source` 重建，便于本地固定流程 |

测试只依赖 Node 内置的 `node:test`，校验脚本不写文件、不联网。重建语料后建议依次跑测试与 `node scripts/validate.js`，并核对 `docs/guide-matrix.md` 的篇数。

## 来源与许可

指南语料来自 [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance)（Apache-2.0，版本 `1.0.5`，skill 版本 `2026_12_03-43a3eefc`，记录在 `skills/modern-web-guidance/references/catalog.json` 的 `source` 字段）。本插件只做搬运与 DSH 适配，归属声明见 `NOTICE`，许可全文见 `LICENSE`。内容的增补与勘误请提交到上游发布仓库 `GoogleChrome/modern-web-guidance-src`。

## 已知限制

- 目录检索是关键词匹配，不是语义搜索。两次改写仍未命中时，技能会明确说明没有覆盖该主题，而不是硬套不相关的指南。
- 工作目录是 monorepo 根（Web 子包在子目录里）时不会命中探测；这种情况直接从子包目录开会话。
- 遗留审计是非穷尽的起点表，不是上游那个确定性扫描器，也不是安全扫描器；扫描结果干净只代表“没有命中这些种子”，不代表代码已经现代化。
- 指南是 vanilla HTML / CSS / JS 写法；框架、SSR 与打包器的适配要点写在技能里，但不会替你做框架层面的重构。
- 语料随上游更新，需要按上文命令重建并复核。

相关文档：[`docs/DETAIL.md`](docs/DETAIL.md)、[`docs/guide-matrix.md`](docs/guide-matrix.md)。

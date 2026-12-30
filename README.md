# 生成式软件工程 · DSH 智能阅读器插件

[![CI](https://github.com/jonas857/dsh-videobook-reader/actions/workflows/ci.yml/badge.svg)](https://github.com/jonas857/dsh-videobook-reader/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Content: CC BY-NC 4.0](https://img.shields.io/badge/content-CC%20BY--NC%204.0-lightgrey.svg)](NOTICE.md)

把 <https://linbol.top/videobook/> 这门课的**正书页面**（`book.html`）做成 DeepSeek Harness 里的整页阅读器：
章节目录、小节大纲、全文检索、划词高亮、书签、笔记，以及**直接在阅读器里向当前会话的 Agent 提问**。

> 内容源是每章的 `book.html`（作者整理过的正文：简体、带标题层级、**661 张上课截图**、代码块，
> 每张截图还带「回到原视频 (hh:mm:ss)」的 B 站时间戳链接），不是字幕稿。

## 安装（给同学）

1. 从 [Releases](https://github.com/jonas857/dsh-videobook-reader/releases/latest) 下载最新的
   `dsh-videobook-reader-1.4.0.zip`（本地构建时也可以用 `dist/` 里的同名文件），解压到任意目录
2. 在 DSH 里执行（路径换成你的解压目录）：
   ```
   plugin_manager install_bundle target=<解压目录>\plugin
   ```
3. 刷新页面（Ctrl+R），左侧栏出现书本图标

详细步骤与常见问题见 [INSTALL.md](INSTALL.md)。卸载：

```
plugin_manager remove_bundle target=@local/videobook-reader
```

## 分发

本项目以**目录 / zip** 方式分发（不依赖 npm registry）。每个版本的 zip 与 SHA256 会发布在
[GitHub Releases](https://github.com/jonas857/dsh-videobook-reader/releases)，CI 的
`Package distributable` 作业也会产出同样的包：

```powershell
powershell -ExecutionPolicy Bypass -File tools/package-release.ps1
# → dist/dsh-videobook-reader-1.4.0.zip
# → dist/dsh-videobook-reader-1.4.0.zip.sha256
```

脚本按顺序做这几件事：

1. `node tools/build-client.mjs` 用 `content/` 重新生成 `plugin/client.js`（防止把旧构建发出去）；
2. 跑质量门：切片校验、77 张 mermaid 图检查、两个 JS 语法检查、渲染冒烟（防白屏）；
3. 拷 `plugin/` + 四份文档到 `dist/dsh-videobook-reader-<版本>/`，剔除 node_modules 等开发文件；
4. 包内生成 `SHA256SUMS.txt` 与 `BUILD-INFO.json`（收包人可核对文件指纹与构建时间）；
5. 打 zip 并逐项校验：单个顶层目录、7 个必需文件齐全、条目里没有 `\` 路径；最后写 zip 的 `.sha256`。

**版本号只有一处**：`plugin/package.json` 的 `version`。发新包前先改它再跑脚本；
用 `-Version` 临时覆盖但和 package.json 不一致时脚本会直接报错，避免版本对不上。
赶时间可加 `-SkipChecks`（或 `-SkipBuild`），只建议本地迭代时用；要保留 `dist/` 下的 staging 目录加 `-KeepStage`。

改完代码后重跑这一条即可产出新包。

> 将来若要发 npm / 插件市场，还需要：改包名（去掉 `@local/` 换成自己的 scope）、
> 删除 `private: true`、补 `peerDependencies`，并把内嵌正文改为运行时抓取（见下）。

## 版权与署名

- 插件**代码**：MIT（[LICENSE](LICENSE)）
- **课程正文**：来自 <https://linbol.top/videobook/>，© 蒋炎岩 作品，依 **CC BY-NC 4.0** 发布；
  本插件仅用于**非商业学习**，内嵌正文供课程学习者本地阅读，**不得用于商业用途**。
- **课堂截图**不随包分发，运行时按课程站点原链接加载。

再次分发请保留 [NOTICE.md](NOTICE.md) 与 `LICENSE`。完整说明见 NOTICE。

## 它长什么样

侧栏多了一个书本图标（在「插件」「自动化任务」下面）；点开是一个占满主列的阅读器：

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ SE  生成式软件工程          搜索全书…    A-  A+  ▯  ⋯                        │
│     课程电子书 · 18 章                                                       │
├──────────┬───────────────────────────────────────────────┬──────────────────┤
│ 目录     │ 第 01 章  19529 字  约 49 分钟  25 张截图      │  笔记 书签 提问   │
│ 01 ●     │ ───────────────────────────────────────       │ ──────────────── │
│ ├ 1. 开场│ 欢迎来到未来：生成式软件工程第一讲             │ 让 Agent 梳理     │
│ ├ 2. 焦虑│ 课程官方资料 · 本讲讲义 · 本讲幻灯片（引用块）  │ 还没有笔记。      │
│ ├ 3. 怎么│ ───────────────────────────────────────       │                   │
│ └ …      │ 1. 开场：站在历史的交叉路口                    │                   │
│ 02       │ 课程的开场颇具仪式感：主讲人按下 F5…           │                   │
│ 03       │ ┌─────────────────────────┐                   │                   │
│ …        │ │  [上课截图]              │ ← 点开可放大       │                   │
│ 11       │ │ 📷 1975 年的第一台 PC    │                   │                   │
│          │ │ 回到原视频 (00:00:32)    │ ← 跳到视频那一刻   │                   │
│          │ └─────────────────────────┘                   │                   │
├──────────┴───────────────────────────────────────────────┴──────────────────┤
│ 导出笔记 | 导入笔记                   阅读进度条 ───────────────             │
└──────────────────────────────────────────────────────────────────────────────┘
```

![阅读器界面：左侧目录、中间正文、右侧笔记与提问面板](artifacts/book-final.png)

## 功能

| 功能 | 用法 |
|---|---|
| 章节目录 | 左栏 18 章（**312px 宽，章名 14px**），带阅读进度条；当前章展开**小节大纲**（h2/h3，13px，点击跳转） |
| 学习切片 | 全书切成 **107 片**（每片 6–16 分钟，在 h2/h3 叙事边界切分，附一句话导读与本片术语表）；目录栏「切片/小节」切换，每片带完成状态（·/▶/✓），章顶部显示「本章 N 片 · 已完成 x」和「继续学习」直达第一片未完成 |
| 切片自测 | 每片末尾 3 道题：**辨析选择**（干扰项=典型误解，即时判分+解析出处）→ **应用迁移**（把概念用到新场景）→ **开放大题**（写下答案，对照参考思路与 3–5 条评分要点自评，或一键「让助教批改」发到读书问答会话）；答完全部解锁「完成本切片」，进度与答案草稿存本地并随导出备份 |
| 术语表 | 每片片头可展开「本片术语」，正文里出现的专业词汇配大白话解释 |
| 文内目录 | 正文里的「目录」列表与所有 `#锚点` 链接都可点，直接跳到那一节 |
| 全文检索 | 顶栏搜索框跨 18 章检索（7240 个块），点结果跳到该段并闪烁定位 |
| 上课截图 | 661 张截图逐节嵌入，带图注；点击放大（灯箱），图注里的「回到原视频」直链 B 站时间点 |
| 架构图 | 书里 **101 个 mermaid 流程图**（TD/LR/BT、菱形判断、虚线、带标签的边、subgraph、自定义配色）由内置轻量渲染器画成 SVG，不再显示代码 |
| 划词高亮 | 选中正文 → 浮条选颜色（黄/绿/蓝/粉） |
| 写笔记 | 选中正文 → 「写笔记」，笔记挂在原文范围上；也可点段落右侧圆点为整段写笔记 |
| 书签 | 书签页签「加书签」（记住当前段落），或点段落圆点 |
| 阅读进度 | 按章记录滚动位置与进度，下次打开回到上次那一行、上次那一章 |
| 排版调节 | **正文默认撑满整列**；顶栏 ⟩⟨ / ⟨⟩ 收窄/加宽（档位 撑满→1440→1320→…→520px），A- / A+ 调字号，▯ 收起/展开右侧栏，目录按钮折叠左栏 |
| 侧栏可拖拽 | 正文与侧栏之间的分隔条可以拖动改宽度（**300–920px**，双击复位 480），宽度会被记住；侧栏页签右侧的 ⟷ 按钮可在**左侧/右侧停靠**之间切换；切到「提问」时若窄于 600px 会自动放宽到 **680px** |
| 提问更好读 | 切到「提问」页签时，若侧栏窄于 440px 会自动放宽到 470px |
| 提问 Agent | 「提问」页签写问题（自动带上章节标题 + 选中原文）发给你在 DSH 里的 Agent |
| 问答隔离 | **每个话题在「生成式软件工程」工作区里新建一个「读书问答 · 第 NN 章 …」对话**，回答渲染在面板内；当前工作对话完全不受影响。后续追问留在同一对话，点「新对话」换下一个话题 |
| 回答呈现 | 问题右对齐气泡、回答左侧正文；回答按 **Markdown** 渲染（标题 / 粗斜体 / 列表 / 代码块带复制 / 引用块 / 表格 / 链接 / 分隔线），字号与间距对齐 DSH 对话；底部「存为笔记」一键把回答连同引用范围写进笔记 |
| 让 Agent 梳理 | 笔记页签一键把本章笔记发给 Agent，要概念梳理 + 3 个自测题 |
| 导出 / 导入 | 笔记与书签导出 JSON，可备份或换机迁移 |
| 看视频 | 每章顶部「看视频」打开原站该章页面 |

## 数据存在哪

笔记、书签、高亮、阅读进度存在**浏览器 localStorage**（key `dsh.videobook.reader.v5`，与 127.0.0.1 页面同源）。
不上传任何东西；换浏览器或清缓存会丢，用「导出笔记」备份即可。

> 为什么不做 Host 侧持久化：手写的 DSH bundle 客户端半边**不支持自定义 RPC**（`ctx.remote` 的命名空间只能由
> typert 构建期代码生成），所以插件 UI 无法直连自己的 Host 半边。证据见 [research/api-findings.md](research/api-findings.md) Q5/Q9。

截图**不内嵌**（单张 300–400 KB，661 张约 220 MB）：正文里存绝对 URL，页面按需加载；
Host 半边另外注册了一个同源代理 `/videobook-assets?u=…`（带 96 MB LRU 缓存、只放行 `linbol.top/videobook/`），
**重启 DSH 后生效**；未生效时客户端自动回退到直连原图，再失败则显示「在原站打开」链接。

## 仓库结构

```
.github/
  workflows/ci.yml          CI：构建一致性 + 语法 + 切片 + mermaid + 渲染冒烟；Windows 作业打 zip
.gitignore / .gitattributes 忽略构建产物与本地临时文件；统一行尾
plugin/                     ← 安装进 DSH 的 bundle 包
  package.json              dsh.bundle.patch + dsh.client（web）
  cordis.patch.yml          insert videobook-reader 行
  index.js                  Host 半边：截图同源代理（客户端可无它工作）
  client.js                 ← 由 tools 生成，勿手改（内嵌 18 章正文结构）
  locale/en.json zh.json    Plugin Manager 里显示的标题与描述
  icon.svg                  侧栏图标（原创 SVG）
tools/
  fetch-course.mjs          抓 18 个 book.html → 解析成结构化 blocks → content/book.json
  client.template.js        客户端 UI 源码（手写，含正文数据占位）
  build-client.mjs          把 content/book.json + content/slices + src/mermaid.mjs 内嵌进 plugin/client.js
  build-info.mjs            给分发包生成 BUILD-INFO.json（章节/块/图/切片计数、构建时间与来源）
  analyze-sections.mjs      按 h2/h3 分析章节结构 → slice-analysis.json + content/export/chNN.md
  validate-slices.mjs       切片质量门：anchor 真实性/顺序、题数题型、字数区间
  recalc-slices.mjs         用正文块范围重算每片字数与分钟数
  quiz-prompt.md            出题提示词模板（规范依据 research/question-quality.md）
  qa-shots.mjs              无头 Chromium + CDP 截图（视觉验收，零依赖）
  qa-smoke/render-smoke.cjs Node 端 renderToString 冒烟测试（防白屏回归）
  mermaid-test.mjs          对全书 101 个图跑解析/布局不变量检查（`--sketch N` 可打印几何）
  mermaid-scan.mjs          统计书里用到的 mermaid 语法子集
  ui-drive.ps1 / ui-shot.ps1 桌面端点击/滚轮/截图助手（视觉验收用）
  package-release.ps1       打 dist/*.zip 分发包（重建 client、质量门、校验和、校验 zip 条目）
src/
  mermaid.mjs               mermaid 子集渲染器：解析 → 分层布局 → 几何（被内联进 client.js）
content/
  book.json                 18 章结构化正文：7240 块（含 661 图）/ 438,551 字
  slices/chNN.json          107 个学习切片：边界 anchor、导读、术语表、每片 3 道自测题
  slice-analysis.json       章节 h2/h3 结构与字数分析（切片设计底稿）
  export/chNN.md            带 anchor 标记的逐章可读导出（切片/出题工作底稿）
  course.json, index.json   上一版（字幕稿）数据，保留供对照
  raw/chNN.txt              原始 transcript 字节（溯源）
research/
  api-findings.md           DSH 插件 API 侦察报告（9 个问题的结论与证据）
  question-quality.md       出题质量调研：开源/教育学最佳实践与本项目出题规范
artifacts/
  book-final.png 等          验收与预览截图（README 里引用了主界面那张）
```

`dist/`、`tools/qa-smoke/node_modules/` 以及本地临时目录（`codex-image*`、`_research/`）
**不入库**；可分发 zip 见 [Releases](https://github.com/jonas857/dsh-videobook-reader/releases)。

## 内容更新 / 重新构建

```powershell
node tools/fetch-course.mjs    # 1) 重新抓 book.html，解析成 content/book.json（约 18 次请求）
node tools/mermaid-test.mjs    # 2) 校验 src/mermaid.mjs（改过渲染器才需要）
node tools/build-client.mjs    # 3) 内嵌正文 + mermaid 渲染器进 plugin/client.js
node --check plugin/client.js  # 4) 语法校验
npm ci --prefix tools/qa-smoke # 5) 首次跑冒烟前安装 react / react-dom
node tools/qa-smoke/render-smoke.cjs  # 6) 渲染冒烟，防白屏
```

`plugin/client.js` 是生成物，**不要直接改**；改 UI 请改 `tools/client.template.js`。
插件以本地目录方式安装（profile 里是链接），rebuild 后客户端会热重载（面板会退回「对话」，再点一次侧栏书本图标即可）。
**改 `plugin/index.js`（Host 半边）需要重启 DSH 才生效。**

CI（[.github/workflows/ci.yml](.github/workflows/ci.yml)）会在每次 push / PR 时重跑构建并校验
`plugin/client.js` 与 `content/` 一致，再跑语法、切片、mermaid 与渲染冒烟；Windows 作业会打一次分发包。

## 安装 / 卸载

```
plugin_manager install_bundle  target=<本目录>/plugin
plugin_manager remove_bundle   target=@local/videobook-reader
```

## 参与贡献

- 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)：
  `feat:` / `fix:` / `docs:` / `chore:` / `ci:` …
- 改 `tools/client.template.js` 后必须运行 `node tools/build-client.mjs`，并把生成的
  `plugin/client.js` 一起提交；CI 会校验生成物与内容一致。
- PR 会跑 CI 的构建一致性、JS 语法、切片校验、mermaid 与渲染冒烟，并在 Windows 上打一次分发包。
- 课程正文的版权与再分发限制见 [NOTICE.md](NOTICE.md)；请勿把本项目用于商业用途。

## 更新记录

完整版本历史见 [CHANGELOG.md](CHANGELOG.md)，当前版本 **1.4.0**（2026-12-30）。

1.3.0 → 1.4.0 新增第 16–18 章正文与 18 个学习切片（全书 107 片），前 15 章正文未变。

1.0.0 → 1.4.0 共用 localStorage 键 `dsh.videobook.reader.v5`，覆盖安装不会丢笔记、书签和阅读进度。
笔记/高亮/书签按「章 + 块序号」定位，本次正文更新（块序号不变）不会让已有笔记错位。

## 已知限制

- mermaid 图由内置的轻量渲染器绘制，只覆盖书里实际用到的子集（`graph TD/LR/BT`、方框/圆角/菱形/圆形/
  stadium、实线/虚线、带标签的边、`subgraph`、`style fill/stroke/color`）。更复杂的图（嵌套子图、
  `classDef`、时序图/甘特图等）会回退成原始代码块。
- 截图走外链：离线时正文可读，图片显示为「在原站打开」链接。
- 跨章内容改动（作者更新站点）需要重新跑 fetch + build。
- 「提问 Agent」需要当前会话已绑定（先在对话里待过一次即可）；提问会占用该会话的一轮对话。
- 正文页脚/页眉的作者信息与版权声明属于原文，保留在开头的引用块里。

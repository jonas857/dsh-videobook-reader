# 阅读器插件优化建议（基线 v1.1.0）

日期：2026-11-30 · 基线：`plugin/client.js` 1,833,702 B / 11 章 / 5,123 块 / 455 图 / 77 mermaid / 68 片 / 204 题
方法：读 `plugin/index.js`、`tools/build-client.mjs`、`tools/client.template.js`、`research/api-findings.md` + DSH 官方规范，并在本机做了体积/内存/编译实测（无网络依赖，可复现）。

---

## 0. 先说结论：现状比"需要优化"这个前提要好

实测结果（`node` 直接对构建产物测量）：

| 指标 | 数值 | 判断 |
|---|---|---|
| `client.js` 总字节 | **1,833,702 B** | 偏大，但主要是内容 |
| ├ 正文 `COURSE` 字面量 | **1,336,307 B（73%）** | ← 症结在这 |
| ├ 切片 `SLICES` 字面量 | **326,770 B（18%）** | |
| └ UI + mermaid 渲染器 | **169,851 B（9%）** | 真正的"代码"只有这些 |
| V8 编译耗时 | **10.2 ms** | 不是瓶颈 |
| `COURSE` 对象堆占用 | **+5.0 MB** | 不是瓶颈 |
| 单章图片数 | 25–69 张（ch06 最多 69） | 靠 lazy 兜住了 |

**已经做对、不该动的地方**：`loading: 'lazy'`（`client.template.js:1447`）、搜索索引 `useMemo`（`:2277`）、持久化 350/900ms 双重 debounce（`:2048`）、图片三级降级（代理→直连→原站链接）、切片质量门、zip 条目校验。

所以真正的结论是：**不是"性能要优化"，而是"内容与代码耦合"这一个架构问题，连带限制了持久化、Agent 效果和迭代速度。** 下面按收益排序。

---

## 1. P1（最大杠杆）：把内容从 bundle 里拿出来

### 问题

91% 的 bundle 是内容，导致：
- 改一个错别字 → 重建 `client.js` → 重新打包 → 重新安装 → 刷新；
- 学生装的是"内容快照"，作者更新站点后没有任何更新通道；
- 每次启动都要加载全部 11 章，而读者一次只读一章。

### 改法

Host 半边已经证明**同源 HTTP 可用**（`/videobook-assets` 就是这么工作的）。把内容改成 Host 路由提供：

```
plugin/
  index.js     Host: /videobook-assets（已有）+ /videobook-data/*（新）
  client.js    UI only（~170 KB）
  data/
    toc.json            章节目录 + 各章字数/图数/切片标题（~20 KB）
    ch01.json …         每章完整块（~120 KB/章）
    slices/ch01.json …  切片与题目（~30 KB/章）
```

```js
// index.js —— 与图片代理同一种注册方式，加白名单读包内文件
const DATA_ROOT = '/videobook-data';
web.register({
  kind: 'prefix',
  path: DATA_ROOT,
  resource: async request => {
    const name = new URL(request.url).pathname.slice(DATA_ROOT.length + 1);
    if (!/^(toc|ch\d{2}|slices\/ch\d{2})\.json$/.test(name)) {
      return new Response('not found', { status: 404 });
    }
    const buf = await fs.readFile(path.join(pkgDir, 'data', name));
    return new Response(buf, { headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-cache',        // 走 ETag，内容可热更新
      etag: '"' + createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"',
    }});
  },
});
```

客户端：先取 `toc.json` 渲染目录 → 打开某章时 `fetch('/videobook-data/ch01.json')` → **内存缓存 + localStorage/IndexedDB 二级缓存**（第二次打开离线可读）。

### 收益 / 成本

| | |
|---|---|
| 首屏 | 1.83 MB → **约 190 KB**（UI 170 + toc 20），打开单章再加 ~120 KB |
| 内容更新 | 改 JSON → 刷页面即可，**不用重打包重装**（目录安装时直接生效） |
| 离线 | 保持（本地文件读取；二次访问走缓存） |
| 成本 | Host 半边多一个路由（~30 行）；`build-client.mjs` 改为产出 `data/`；`package.json` 的 `files` 要加 `data` |
| 风险 | Host 改动**需要重启 DSH** 才生效（README 已声明）→ 必须保留"路由 404 时回落到内嵌内容"的降级路径，否则老版本学生端白屏 |

> 建议做法：`build-client.mjs` 同时产出 `data/`（新路径）**和**一份精简内嵌兜底（只含 toc + 首章），平滑迁移。

---

## 2. P1：把状态从 localStorage 上移（正确性）

### 问题

`STORE_KEY = 'dsh.videobook.reader.v5'`（`:32`）存着笔记、高亮、书签、进度、68 片答案草稿、提问记录。localStorage 的 5 MB 是**同源共享**配额（DSH 自己也用），且有三个硬伤：

1. 清缓存/换浏览器即丢（README 已列为已知限制）；
2. Agent 看不见（`让 Agent 梳理`/`批改` 只能靠人把文本贴过去）；
3. 无法跨设备。

### 关键发现

`research/api-findings.md` 的 Q9 只列了三条路（localStorage / Agent 当代理 / typert RPC），**漏掉了第四条：复用你已经注册的 `webServer` 路由做自己的 REST 接口**。这条路不需要 typert、不需要模型参与、确定性、且和图片代理是同一个机制。

### 改法

```js
// index.js：状态接口（原子写 + 版本 + 备份）
const STATE_DIR = process.env.DSH_VIDEOBOOK_STATE || path.join(os.homedir(), '.dsh-videobook');
// 落地目录要可配：目录安装时包目录可写，zip 安装时可能只读 —— 默认写用户目录最稳

web.register({ kind: 'prefix', path: '/videobook-state', resource: async request => {
  if (request.method === 'GET')  return json(await readState());
  if (request.method === 'PUT') {
    const body = await request.json();          // 大小上限校验（如 8 MB）
    await atomicWrite(path.join(STATE_DIR, 'state.json'), body); // tmp + rename
    return json({ ok: true });
  }
  return new Response('method not allowed', { status: 405 });
}});
```

客户端策略（**localStorage 不能删**）：

- 写入：localStorage 立刻写（同步、快、离线可用）→ 3 s 后异步 `PUT` 镜像到磁盘；
- 读取：启动时两边都读，按 `updatedAt` 取新的；
- 失败：静默降级为纯本地（就是现在的行为）。

### 收益

- 清缓存不丢笔记；换机拷一个 json 即可（导出/导入功能从"手动"升级为"自动"）；
- **Agent 可直接 `read` 这个 json** 做批改、章节梳理、学习计划 —— 不需要任何 RPC；
- 后续要做"多设备""工作区同步"时，数据已经在正确的位置。

### 需要验证（5 分钟）

1. 页面里 `fetch('/videobook-assets?u=…')` 是否 200（确认同源 fetch 不被 CSP 拦，`research/api-findings.md` Q8 只给到 medium 置信度）；
2. `webServer.register` 的 handler 是否收到非 GET 请求（若只路由 GET，退路是用 `POST` 换成 `GET ?op=save` 不可行时，改走 `kind:'exact'` 的另一条路径或回落到 Agent 代理）。

---

## 3. P1：让 Agent 能"检索这本书"，而不是只看到选中段落

### 现状

「提问」把 `问题 + 章标题 + 选中原文` 发给会话。Agent 拿不到书的结构，回答无法给精确出处，也容易泛泛而谈。

### 改法（两层，可分开做）

**(a) 面板侧预检索**（纯客户端，零后端）：复用已有的 `buildSearchIndex`（`:1960`），把问题关键词在本地搜 top-5 片段，作为「引用材料」随问题一起发出。成本几乎为零，立刻提升回答质量。

**(b) Host 注册工具**（推荐，标准做法）：Host 半边 `export const inject = ['tools']`（`host-plugin.md:62` 明确支持），注册两个只读工具：

| 工具 | 入参 | 返回 |
|---|---|---|
| `videobook_search` | `query`, `chapter?`, `limit?` | `[{ch, bi, anchor:'ch05#p42', snippet, score}]` |
| `videobook_slice` | `chapter`, `index` | 切片原文 + 术语表 + 该片已有笔记摘要 |

> 具体注册签名请以 `references/tool-design.md` + 官方工具的 Host 实现为准（我未在本安装内确证 `ctx.tools` 的方法名，不要照抄上面的伪代码）。

收益：回答带**可点击锚点**（点一下跳回原文对应段），token 消耗下降，且"让 Agent 梳理本章笔记"可以变成"先检索再综合"。

**(c) 开放题批改结构化**：现在「让助教批改」是一次性自然语言回复。改为把 `题目 + 学生答案 + 3–5 条评分要点 + 书中相关段落` 发给 Agent，要求输出固定 JSON：

```json
{ "points": [{ "id": 1, "hit": "full|partial|miss", "comment": "…" }],
  "total": 7, "next": "建议回看 3.2 节" }
```

渲染成评分卡并写回 state → 才能做下面的掌握度统计。

---

## 4. P2（产品价值最高）：把 204 道题变成学习系统

现在每片 3 题、答完解锁"完成"，但**数据被浪费了**：做完就结束，没有复习。

### 4.1 间隔重复（FSRS-lite，约 150 行）

- 题目标识：`ch04:2:1`（章:片:题号）；
- 评分 4 档：`again(1) / hard(2) / good(3) / easy(4)`，选择题按对错自动映射（对=good，错=again），开放题用自评；
- 状态：`{ due, stability, difficulty, reps, lapses, last }`；简化版可用 `interval = f(上次间隔, ease, 评分)`，`ease` 在 1.3–2.5 间调整；
- 每日队列：`due <= today` 的题目，最多 10–15 题；面板顶部一行「今天该复习 8 题 · 预计 6 分钟」。

### 4.2 弱点画像

每片题目已绑术语表 → 错题把对应术语的 `wrong/seen` 累加；笔记页签加一个"我的弱项"列表（术语 + 错误率 + 一键回看该段）。

### 4.3 掌握度替代二值完成

```
sliceMastery = 0.4*选择题正确率 + 0.2*开放题自评 + 0.4*复习通过率
chapterMastery = 按字数加权
```

目录栏的 `·/▶/✓` 升级成 `0–100` 环形或进度条；「继续学习」改为"选掌握度最低的未完成片"。

> Store 需要 `v5 → v6` 迁移：新增顶层 `reviews` / `terms` / `mastery`。`normalizeStore`（`:340` 起）已经是容错式解析，补三个字段即可，不影响 1.0/1.1 的用户数据。

---

## 5. P0：半天能做完的三处（真 bug + 真缺口）

### 5.1 `MermaidFigure` 缺 memo（`:454–460`）

```js
function MermaidFigure(props) {
  const layout = useMemo(() => {            // ← 现在每次渲染都重算布局
    try { return renderMermaid(props.text); } catch { return null; }
  }, [props.text]);
```
77 张图、正文里每张图在**滚动/写笔记/切换页签**引发的重渲染中都会重跑分层布局。这是当前最实在的性能问题（不是 bundle 体积）。

### 5.2 搜索缺键盘导航

`:1781` 的 `SearchResults` 只有点击。补：`↑/↓` 选结果、`Enter` 跳转、`Esc` 收起、结果按章聚合显示"第 05 章 · 3 处"。中文子串匹配本身是对的（无需分词），但可以加"多关键词 AND"。

### 5.3 图片无尺寸占位 → 布局跳动

`<img>`（`:1444`）只给了 `loading:'lazy'`，没有宽高。455 张图加载完成后会把正文顶下去，**破坏"回到上次阅读位置"的精度**。最小改法：构建期给每张图记录 `w/h`（抓取时解码一次），渲染时写 `style={{aspectRatio: w+'/'+h}}`。这是 `fetch-course.mjs` 的一次性工作 + 模板 5 行。

---

## 6. P3：中文阅读体验与可访问性

| 项 | 具体做法 |
|---|---|
| CJK 排版 | `text-spacing-trim: space-all`（标点挤压）、`text-autospace: normal`（中英混排间距）；首行缩进做成开关（默认关，代码阅读友好）；`hanging-punctuation: allow-end` 可选 |
| 全局快捷键 | `j/k` 段落滚动、`Space` 翻页、`[`/`]` 上下章、`/` 聚焦搜索、`Esc` 关灯箱；`?` 打开快捷键面板 |
| 灯箱 a11y | `role="dialog"` + `aria-modal` + focus trap + 打开时锁滚动；现在 `:3186` 只是渲染了个 img |
| 动效 | 搜索定位闪烁走 `prefers-reduced-motion` 判定 |
| 暗色审计 | mermaid 的 `MMD_*` 用 CSS 变量（`:449–452`，做得好），但书中 `style fill/stroke` 是硬编码颜色 → 构建期统计有多少图带自定义色，必要时把深色映射成细边框/加底色兜底 |
| 进度精度 | 目前按章存滚动位置；可加"章内剩余时间"（已有字数与分钟数），并在目录里显示未读时长 |

---

## 7. P4：工程质量（你们已经有很强的门，补四道）

1. **体积预算门**：`package-release.ps1` 里加 `client.js` 字节上限（例如 200 KB / gzip 70 KB），超了直接失败 —— 防止有人再把内容塞回来。
2. **内容漂移检测**：`fetch-course.mjs` 记录每章 `book.html` 的 sha256 到 `content/lock.json`，重抓时只重建变化章，并打印"ch03、ch07 有更新"。
3. **图片链路抽检**：构建时随机 10 张 HEAD 一次，失败只警告（离线环境跳过），避免发布后大面积 404。
4. **store 迁移测试**：`tools/qa-smoke` 里加一条：喂 v5 的样本 state，断言 v6 迁移后笔记/书签/进度数量不变。

另外：npm 发布准备（README 已列）可以顺手做，但建议先把内容外置做完 —— 否则每次内容更新都要发版。

---

## 8. 不建议做的三件事

| 想法 | 为什么不做 |
|---|---|
| 继续把内容塞进 `client.js` | 已经 91%，每加一章都在惩罚所有读者 |
| 为持久化引入 typert 代码生成 | 要接 DSH 私有构建链，成本远大于收益；`webServer` 路由已够用 |
| 用 Agent 当持久化代理（提问→工具→写盘） | 非确定性、要花 token、还会污染会话；只适合偶尔的"导出"，不适合每次记笔记 |

---

## 9. 落地顺序建议

```
第 1 天   P0 三项（memo / 搜索键盘 / 图片尺寸）+ 验证同源 fetch 与 POST 路由
第 2–3 天 内容外置（data/ + Host 路由 + 兜底降级）→ 出 1.2.0
第 4 天   状态上移（/videobook-state + 迁移 + 双写镜像）
第 5–6 天 面板预检索 → Host 工具 → 锚点引用
第 7 天+  FSRS + 弱点画像 + 掌握度 → 2.0.0（这是"课程阅读器"变成"学习系统"的分界线）
```

如果只能做三件事：**内容外置**、**Mermaid memo**、**图片尺寸占位**。前者解决架构债，后两者是两小时内的实际体验提升。

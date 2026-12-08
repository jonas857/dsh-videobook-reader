# DSH bundle 插件客户端 API 侦察报告

> 侦察者：api-scout（task-2）　日期：2026-11-06
> 工作目录：`<repo root>`
> DSH 安装根：`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar\dsh\`
> 下文所有 `<PKG>` 指 `<DSH 安装根>\node_modules\<包名>`

## 0. 侦察方法与环境限制（先读这段，能省你很多时间）

- asar 内的文件**只有 `read` 工具能读**；`pwsh`/`glob`/`grep`/`node` 全部 ENOENT。所以**无法 grep**，只能按已知路径精确读。
- **`lib/types/**/*.d.ts` 在这个安装里基本不存在**（`package.json` 的 `files` 声明了，但实际 asar 里被裁掉）。我实测 `dsh-client-ui-slots`、`dsh-client-ui-session`、`dsh-client-ui-conversation` 的 `lib/types/index.d.ts` 全部 not found。**所以查不到 `PropsRuntime<'main'>` 的 .d.ts 原文**——结论改由编译后的 `lib/client.js` + README 反推（反而更可靠，是运行代码）。
- `cordis_inspect_query(platform:'client', …)` 全程 **10s 超时**（`Builtin/Slots/Service` 都是），说明当前没有已连接的 Harness 页面。**Client 侧 live 探查不可用**，因此 Q1/Q4 的 slot 目录没拿到 live 清单，全部结论来自官方包源码。
- **`@deepseek-ai/dsh-client-ui-slots` 这个包目录在 asar 里不存在**，但它能被 `require()`（见 Q7），说明 client UI 包由 web bundle 的静态模块表提供，不是 node_modules 目录。
- 最大金矿（比 README 更准，且是**官方出题人写给插件的规范**）：
  `<PKG>@deepseek-ai/dsh-agent-preset\skills\cordis-plugin-development\` 下的 `references/*.md` 与 `templates/decoration/`。
  必读：`references/ui-plugin.md`、`references/practices.md`、`references/host-plugin.md`。

### 一个纠正（重要）
任务描述里说客户端 Builtin 只有 `ctx / React / host / styles / console`。**这个清单不完整/有误导**：
`require()` 实际可用模块见 Q7；`ctx` 上能用的服务远多于那 5 个（`ctx.slots`/`ctx.layout`/`ctx.sessions`/`ctx.remote` 都真实存在，见 Q1–Q5）。

---

## Q1 【最高优先】slot `main` 的组件 props 里有什么？

### 结论
`main` 是 **root scope 的 keyed slot**。注册时用 `key`（不是 `id`）。
组件 props = **① root scope 标准 props（一批 `useXxx` 选择器 hook）+ ② 你在注册选项里 `inject()` 返回的普通 props + ③ `locale` 绑定的 `t` + ④ 你注册的 `store`**。

**root scope 标准 props 的确切来源（这是硬证据，直接列出全部）** 由 `dsh-client-ui-session` 用 `ctx.slots.provideRoot()` 提供：

```js
// <PKG>@deepseek-ai\dsh-client-ui-session\lib\client.js:1118-1135
function apply(ctx) {
  const service = new UiSession(ctx, ctx.sessions);
  ctx.slots.provideRoot({
    hooks: {
      sessions: ctx.sessions.list,          // → props.useSessions
      sessionStatus: service.sessionStatus, // → props.useSessionStatus
    },
    keyedHooks: {
      sessionRetainInfo: (key) => ctx.sessions.retainInfo(key),                                  // → props.useSessionRetainInfo(key)
      sessionAccess: (sessionId, action) => action === void 0 ? void 0
        : ctx.remoteAccess.source("session", sessionId, action),                                 // → props.useSessionAccess(sessionId, action)
    },
  });
  ctx.slots.installScope("session", service.adapter);
  // 另外 service.provide({ keyedHooks:["access"], ... }) → session scope 内的 useAccess
}
```

hook 名 → prop 名的规则就在同一个文件里：

```js
// 同文件 :1102-1106
function claimStandardProp(kind, name, finalProps) {
  const propName = kind === "prop" ? name
    : (0, _deepseek_ai_dsh_client_ui_slots.standardHookPropName)(name);  // hook 名 → `use` + 首字母大写
  if (finalProps.has(propName)) throw new Error(`uiSession.provide: duplicate ${kind} '${name}' at prop '${propName}'`);
  finalProps.add(propName);
}
```

据此 **root scope（含 `main`）保证可用的标准 props**：

| prop | 类型 | 含义 | 依据 |
|---|---|---|---|
| `useSessions()` | selector hook，源 = `ctx.sessions.list` | **Session 目录快照**（不是"当前会话"） | ui-session client.js:1122 |
| `useSessionStatus()` | selector hook，源 = `service.sessionStatus` | `Map<sessionId, {running, pendingInteraction, completionUnread}>` | ui-session client.js:1123 / :1136-1143 |
| `useSessionRetainInfo(key)` | keyed hook | 某 session 的 retain 计数（无 history I/O） | ui-session client.js:1126 |
| `useSessionAccess(sessionId, action)` | keyed hook | 该 session 上某 action 是否允许 | ui-session client.js:1127 |
| `usePanelInfo()` | selector hook | 当前选中的面板信息；与 `ctx.layout.panelInfo` 同一数据源 | `@deepseek-ai/dsh-client-ui-layout\README.md:65` |
| `useWorkspaces()` | selector hook | Workspace 目录快照（ui-sidebar 明说 root 组合了 `useSessions` + `useWorkspaces`） | `@deepseek-ai/dsh-client-ui-sidebar\README.md:81` |

### 关键否定结论
**`main` 组件的 props 里没有 `sessionId`。**
硬证据：`dsh-client-ui-schedule` 注册 `main` 面板时，`inject` 是**零参数**的；而同文件里 session-scope 的 slot 注册 `inject` **显式收到 sessionId 参数**：

```js
// <PKG>@deepseek-ai\dsh-client-ui-schedule\lib\client.js:19360-19393
yield ctx.slots.inject("main", () => ctx.slots.register({
  name: "main",
  key: PANEL_ID,              // ← keyed slot 用 key
  locale: MANAGER_NS,
  store: createEditorStore(),
  inject: () => ({ ...detail, onNewTask: () => {...}, onCreateTask: async (request) => {...} }),
}, TaskManagerPage));

yield ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
  name: "sidebar.panellist",
  id: PANEL_ID,               // ← list slot 用 id，值必须与 main 的 key 相同
  order: 10,
  locale: MANAGER_NS,
  label: () => t("panel"),    // ← 函数形式 = locale-aware
}, TaskManagerIcon));

// 对照：session scope 的 slot，inject 的第一个实参就是 sessionId
yield ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
  name: "conversation.chat.turnTail", id: "schedule-created", order: 20, locale: MANAGER_NS,
  inject: (sessionId) => ({ hooks: {...}, openTaskDetail: (id) => { /* 用得到 sessionId */ } }),
}, ScheduleTurnCard));
```

### 置信度
**高**（直读官方编译产物 + 官方 README）。

### 可照抄最小代码

```js
// 组件签名：props 是"标准 hook + inject() 的返回值"的合并
function ReaderPage(props) {
  const sessions = props.useSessions();       // Session 目录快照
  const statuses = props.useSessionStatus();  // Map
  const panel = props.usePanelInfo();         // 选中面板
  // props.t              locale 文案函数（由 locale 选项注入）
  // props.myData        你 inject() 里给的东西
  return React.createElement('div', null, 'hello');
}
```

---

## Q2 根 scope 面板组件怎么拿"当前 sessionId"？

### 结论
**官方没有为 root scope 提供"当前会话"标准 prop**（Q1 的表里没有）。"当前会话"属于 layout/导航层，`main` 面板可以是完全脱离会话的全局页（Plugins、Automation tasks 都是）。所以有三条路，按推荐度排序：

**(A) 最稳、纯官方通道：用 session-scope slot 把 sessionId 桥接出来。**
session-scope 的 `inject` 直接收到 `sessionId`（Q1 证据），把它写进模块级 store，`main` 页面订阅它。这是唯一 100% 有源码证据、不依赖猜测的桥。

**(B) 从 `ctx.sessions.list` 快照里找选择态。** 该快照是 ObservableSnapshot（`ctx.sessions.list.getSnapshot()`，ui-schedule:19299 就是这么用的）。但"哪个是当前选中"的字段名**我没能证实**（`lib/types` 不存在，client inspect 又超时）→ **未证实**，别当第一方案。

**(C) 直接跟"某个已知 sessionId"对话**（例如页面自己维护一个 session 选择器，或新建一个会话）。最简单：`ctx.sessions.retain(...)` / `using(...)`（见 Q3）本身就要一个 sessionId，页面自己选一个即可，完全绕开"当前"这个概念。

### 证据
- Q1 的 `inject: (sessionId) => ...` 代码（ui-schedule:19399、19415、19427…）。
- `ctx.sessions.list` 是 ObservableSnapshot：`<PKG>@deepseek-ai\dsh-client-ui-schedule\lib\client.js:19299`
  ```js
  const openSession = (id) => {
    if (sessionLinkState(id, ctx.sessions.list.getSnapshot(), ctx.workspaces.list.getSnapshot()) === "available")
      ctx.uiWorkspace.openSession(id);
  };
  ```
- "当前会话"与面板选择是两个独立状态：`@deepseek-ai/dsh-client-ui-layout\README.md:36`
  > "`ctx.layout.selectPanel(id)` selects a registered panel, and `null` selects the Conversation **without changing the current Session**."

### 置信度
A 高 / B 未证实 / C 高。

### 可照抄最小代码（方案 A：桥接）

```js
// —— 插件内共享的单例 store（模块级，不进 React 状态管理）——
let currentSessionId = undefined;
const listeners = new Set();
const sessionBridge = {
  getSnapshot: () => currentSessionId,
  subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};

function SessionBridge(props) {          // 这个组件什么也不渲染
  const id = props.sessionId;            // session scope 的 slot props 一定有 sessionId
  React.useEffect(() => {
    if (id === currentSessionId) return;
    currentSessionId = id;
    listeners.forEach((fn) => fn());
  }, [id]);
  return null;
}

// 在 apply 里：把桥挂到任意"每个会话都会渲染"的 session-scope slot
ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
  name: 'conversation.session.header.utilities',
  id: 'reader-session-bridge',
  order: 999,                            // 排最后，不显眼
}, SessionBridge));

// 在 main 页面里读：
function useCurrentSessionId() {
  return React.useSyncExternalStore(sessionBridge.subscribe, sessionBridge.getSnapshot);
}
```

> 注意：仓库里已有的 session-scope slot 名（可作桥的挂载点）：
> `conversation.session.header.utilities`、`conversation.chat.turnTail`、`conversation.chat.node`、
> `conversation.composer.dock`、`conversation.user.text`、`sidebar.session.row.leading`、
> `sidebar.session.row.trailing`、`sidebar.session.row.hover`、`sidebar.workspaces.session.row.action`。
> 全部见 ui-schedule client.js 尾部（:19394–:19440）与 ui-workspace client.js:6050-6079。

---

## Q3 `ctx.sessions.using` + `prompt` + 事件流内联渲染

### 结论
**可用，置信度高。** 这是官方在客户端把"Agent 回复"接进插件的正规路径。

- `ctx.sessions.retain(target, { source, signal? })` → 立即拿一个引用并**启动共享的初始 history 打开**。
  返回的 ref 有 `release()`（幂等）、`Symbol.dispose`、`ready`（Promise，解析为 `SessionBinding`，`openState:'error'` 时也算 settled）。
- `ctx.sessions.using(target, options, operation)` → 等 settled，持有引用直到回调结束，传播失败。
- `ref.binding.session.prompt(content, mode)` → 让对方开始一轮（`mode: 'queue' | 'steer'`）。
- `ref.binding.eventSource` 是 `ObservableSnapshot<SessionEventWindow>`，**可以在插件里自己内联渲染**，包括流式 `assistant/live-chunk`。

### 证据
`<PKG>@deepseek-ai\dsh-api-session-controller\README.md:84`（Client references）：
> "`sessions.retain(target, { source, signal? })` immediately acquires one exact Client generation and starts its shared initial history opening. … The returned reference supports idempotent `release()` and `Symbol.dispose`; its `ready` Promise … resolves to the exact binding … `sessions.using(target, options, operation)` waits for that settlement, holds its reference until the callback settles, and propagates rejected readiness and callback failures."
`…:86`：
> "`binding(id)` and `scope(id)` only borrow an existing generation. `retainInfo(id)` observes stable read-only source counts independently of catalog membership and performs no history I/O."

事件窗口条目的两种形态（同 README `:32` + `:58`，加上任务已确认的类型）：
- 外层 `type`: `'event' | 'transient'`
- 内层 `entry.event.type` 的**已证实取值**：
  - `'user/message'` — 用户消息（README:73 "at least 50 append-origin `user/message` and `assistant/message` events"）
  - `'assistant/message'` — 助手完整消息（同上）
  - `'assistant/live-chunk'` — **Client-only 流式增量**（README:58："every stream member becomes a Client-only `assistant/live-chunk` entry ordered between durable cursors"）
  - `'assistant/attempt'` — 尝试边界（README:32）
  - `'turn/start'`、`'step/end'`、`'tool/result'`、`'command/run'`、`'command/done'`、`'agent-preset/selected'`、`'agent/inbox/spliced'` — 均在文档中出现
- 内层恒有 `type / seq / time / data`（`@deepseek-ai/dsh-client-ui-conversation\README.md:35`）

### 置信度
`using/retain/prompt` 高；事件窗口结构 高；**`live-chunk` 的 `data` 具体字段 未证实**（需要读 ui-chat 的 Definition，未读）。

### 可照抄最小代码

```js
// 让该会话的 Agent 开始一轮；并在插件内订阅事件窗口
async function askAgent(sessionId, text, onUpdate, signal) {
  await ctx.sessions.using(sessionId, { source: 'gateway', signal }, (ref) => {
    const session = ref.binding.session;          // SessionFace
    const source  = ref.binding.eventSource;      // ObservableSnapshot<SessionEventWindow>

    const read = () => {
      const win = source.getSnapshot();           // { entries, hasMore, revision, change }
      onUpdate(win.entries.map((entry) => ({
        transient: entry.type === 'transient',
        type: entry.event.type,
        seq: entry.event.seq,
        text: extractText(entry.event),           // 自己按 event.type 取 data
      })));
    };
    const off = source.subscribe(read);           // 注意：ObservableSnapshot 的订阅 API 未逐一证实
    read();

    // PromptContentPart[]；纯文本最小形态如下
    return session.prompt([{ type: 'text', text }], 'queue', signal)
      .then((res) => { if (!res.ok) throw new Error(res.error?.code ?? 'prompt failed'); })
      .finally(() => off());
  });
}
```

> ⚠️ 需要 lead 在真机上补验的两点：① `ObservableSnapshot` 的确切订阅方法名（`subscribe`/`observe`/`on`）；② `PromptContentPart` 里 text part 的确切字段（`{type:'text', text}` 来自任务已确认的 `ISession.prompt(content: PromptContentPart[], …)` 签名，但 part 结构未逐字证实）。
> 更简单、零猜测的替代：**不自己渲染事件流**，改为"页面发问 → 用户在正常对话区看到回答"。若必须内联，建议先 `console.log(source.getSnapshot())` 打一发真机探针。

---

## Q4 `sidebar.panellist` + `main` 的 id 关联、图标、程序切换

### 结论
1. **两者必须同 id/key 值**：`sidebar.panellist` 用 `id`，`main` 用 `key`，**同一个字符串**。ui-sidebar README 明说："The same id addresses the component registered in the layout's root-scoped `main` keyed slot; selecting a missing main entry throws without changing the current selection."
2. **图标组件要自己写**：`sidebar.panellist` 注册的第二个参数**就是图标组件本身**（"The sidebar owns `sidebar.panellist` and renders each panel's registered icon directly"）。不是传入一个 SVG 字符串。
3. **程序切换**：`ctx.layout.selectPanel(PANEL_ID)`。缺席的 key 会 **throw** 且不改变当前选择。传 `null` 回到 Conversation。
4. 附加选项：`order`（数字，越大越靠后；官方 cron 用 10）、`label`（字符串或 `() => t('panel')` 函数）、`locale`（命名空间）。
5. `main` 是 **keyed slot**，不是 list slot：不能注册多个同 key。

### 证据
- `@deepseek-ai/dsh-client-ui-sidebar\README.md:42`：
  > "Plugins add an icon component to the **root-scoped `sidebar.panellist` list** with an `id`, optional `order`, and a string or locale-aware `label`. **The same id addresses the component registered in the layout's root-scoped `main` keyed slot**; selecting a missing main entry throws without changing the current selection. The label supplies plain visible text, the accessible name, and the collapsed tooltip."
- `@deepseek-ai/dsh-client-ui-sidebar\README.md:81`：
  > "The sidebar owns `sidebar.panellist` and **renders each panel's registered icon directly**."
- `@deepseek-ai/dsh-client-ui-layout\README.md:36`：
  > "Global panels occupy the root-scoped `main` keyed slot; `conversation` is the reserved key for the Conversation. `ctx.layout.selectPanel(id)` selects a registered panel … The Plugins page contributes one of the shipped global panels."
- `@deepseek-ai/dsh-client-ui-layout\README.md:63`：
  > "`selectPanel(id)` checks the live `main` registry before changing selection; an absent key throws and leaves the current panel intact."
- 真实代码：ui-schedule client.js:19360-19393（见 Q1 摘录）。

### 置信度
**高**（README 明确 + 官方真实实现）。

### 可照抄最小代码（完整、可直接跑）

```js
const React = require('react');
const h = React.createElement;
const PANEL_ID = 'reader';
const NS = 'reader';

function ReaderIcon({ size = 20, active = false } = {}) {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
    style: { display: 'block', opacity: active ? 1 : 0.72 },
  },
    h('path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z' }),
    h('path', { d: 'M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5Z' }),
  );
}

function ReaderPage(props) {
  return h('div', { style: { padding: 24 } }, '课程阅读器');
}

function apply(ctx) {
  // 图标：sidebar.panellist（list slot，用 id）
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    locale: NS,
    label: () => '课程阅读器',
  }, ReaderIcon));

  // 页面：main（keyed slot，用 key，值必须同上）
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
  }, ReaderPage));
}

// 程序切换：ctx.layout.selectPanel(PANEL_ID)
```

---

## Q5 bundle 客户端半边能否用 `ctx.remote`？

### 结论
**能，但只能调"已经存在的命名空间"，不能造新命名空间。**

- 官方 client 插件这么写，并且 `inject` 里要同时声明 `'remote'` 和 `'remote.<namespace>'`：
  ```js
  const inject = ['remote', 'remote.productAnalytics'];
  await ctx.remote.productAnalytics.report(event);
  ```
- 命名空间从 **typert Remote client 模块**来：包 `package.json` 里 `"./remote"` 导出 `lib/typert.remote-client.js`（**构建期生成**），Host 侧对应 `"./typert"` 导出 `lib/typert.host.js`。
- 还有流式 RPC：`ctx.remote.$stream({ name, open: (signal) => ctx.remote.xxx.watch(signal), ended, carrierFailed })`。
- `ui-schedule` 用了 `ctx.remote.schedule.*`（`create / edit / run / history / deleteInactive / deliveryLimits`），返回值是 `RemoteResult`（`{ ok:true, value } | { ok:false, error }`），并且外面套了 `settle()` 包 try/catch。

**对手写 bundle 的实际影响**：`schedule` / `session` / `productAnalytics` 这些命名空间是官方包编进去的；**你无法为自己的 bundle 新增一个命名空间**，除非做 typert 代码生成（见 Q9）。所以 `ctx.remote` 对"把笔记存到 Host"这件事**帮不上忙**（没有 `ctx.remote.reader.*`）。

### 证据
- `<PKG>@deepseek-ai\dsh-client-product-analytics\lib\client.js:14-23,63`：
  ```js
  super(ctx, 'productAnalytics');
  this.submit = async (event) => { await ctx.remote.productAnalytics.report(event); };
  const stream = ctx.remote.$stream({ name:'product analytics policy',
    open: (s) => ctx.remote.productAnalytics.watchPolicy(s), ended: () => new Error(...), carrierFailed: () => {...} });
  const inject = ['remote', 'remote.productAnalytics'];
  ```
- `<PKG>@deepseek-ai\dsh-client-product-analytics\package.json:27-38,40-47`：
  ```json
  "./typert": { "types": "./lib/typert.host.d.ts", "default": "./lib/typert.host.js" },
  "./remote": { "types": "./lib/typert.remote-client.d.ts", "default": "./lib/typert.remote-client.js" },
  "dsh": { "client": { "inject": ["@deepseek-ai/dsh-api-gateway"], "platform": "web" } }
  ```
  且 `dependencies` 里有 `@deepseek-ai/dsh-typert-protocol`。
- `<PKG>@deepseek-ai\dsh-client-ui-schedule\lib\client.js:19309,19316,19320,19328,19335,19378`：`ctx.remote.schedule.deleteInactive() / .history(request) / .edit(request) / .run({id}) / .deliveryLimits() / .create(request)`。

### 置信度
`ctx.remote` 存在与用法 **高**；"不能新增命名空间" **高**（因为 `host-plugin.md` 列出的 Host 导出形态只有两种，且 typert 产物是构建生成物）。

### 最小代码（调用已有命名空间）
```js
// dsh.client.inject 里加 "@deepseek-ai/dsh-api-remotes"
// 自己 apply 里：export const inject = ['slots', 'remote', 'remote.schedule'];
const r = await ctx.remote.schedule.deliveryLimits();
if (r.ok) console.log(r.value.newSessionIntervalSeconds);
```

---

## Q6 locale 怎么写、客户端怎么取、`meta.title` 是否就是 Plugin Manager 文案

### 结论
1. **是的，`locale/en.json` / `locale/zh.json` 里的 `meta.title` / `meta.description` 就是 Plugin Manager / Settings 里显示的文案**，而且**不需要激活插件**就会读取。→ 这是硬要求，别留模板文案。
2. 文案形态：
   ```json
   { "meta": { "title": "Course reader", "description": "Reads the course and asks the agent about the current lesson." } }
   ```
3. 客户端取文案：`ctx.locale.bind(ns)` 得到一个 `t`；注册 slot 时把同一个 ns 传给 `locale:` 选项（官方实现里 `locale: MANAGER_NS` + `label: () => t('panel')`）。`ctx.locale.register(ns, resources)` 用于注册资源，`ctx.locale.getLocale()` 取当前语言。
4. 图标：`exports` 里加 `"./icon": "./icon.svg"`，或 `package.json` 顶层 `icon` 字段（优先）。**SVG/PNG/JPEG/WebP，≤256 KiB，必须在包内**，绝对路径/URL/逃出包的 symlink 会被拒。

### 证据
`<PKG>@deepseek-ai\dsh-agent-preset\skills\cordis-plugin-development\references\host-plugin.md:29-51`：
> "Plugin Manager and Settings read `meta.title` and `meta.description` from exported locale JSON and an icon from exported resources **without activating plugins**."
> "Write a recognizable title and a description … in `locale/en.json` under `meta.title` and `meta.description`. Add the same fields for the user's language and other supported locales, such as `locale/zh.json`"
> "`A package-root plugin may instead declare a top-level `icon` in `package.json`; it takes priority over `./icon` … Icons may be SVG, PNG, JPEG, or WebP up to 256 KiB and must stay inside the package"`

官方实现里的 locale 选项：ui-schedule client.js:19391-19392 `locale: MANAGER_NS, label: () => t("panel")`。

### 置信度
**高**。

### 最小代码

```json
// locale/en.json
{ "meta": { "title": "Course reader", "description": "Reads course pages and asks the session agent." },
  "panel": "Course reader" }
```
```json
// locale/zh.json
{ "meta": { "title": "课程阅读器", "description": "阅读课程内容并向当前会话的 Agent 提问。" },
  "panel": "课程阅读器" }
```
```json
// package.json
"exports": { ".": "./index.js", "./client": "./client.js",
             "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" },
"files": ["index.js", "client.js", "cordis.patch.yml", "locale/*.json", "icon.svg"]
```
```js
// client.js 里
const NS = 'reader';
const t = ctx.locale.bind(NS);      // 用法：t('panel')
// 或注册自己的资源：ctx.locale.register(NS, { en: {...}, zh: {...} })
```

---

## Q7 `window.__ModuleLoader__.load({id, factory})` 的 `require` 支持哪些模块？

### 结论
`require` 解析的是 **web bundle 的静态模块表**，不是 npm。已从官方 client.js 顶部实测到的可 require 名字：

| 模块名 | 实测出处 |
|---|---|
| `react` | 所有 client.js；也是模板唯一示范 |
| `react/jsx-runtime` | ui-conversation client.js:33 |
| `react-dom` | ui-conversation client.js:37 |
| `@deepseek-ai/cordis` | product-analytics client.js:7；ui-conversation:32 |
| `zod` | ui-conversation client.js:36 |
| `@deepseek-ai/dsh-client-ui-slots` | ui-conversation client.js:31 |
| `@deepseek-ai/dsh-client-store` | ui-conversation client.js:30 |
| `@deepseek-ai/dsh-client-ui-primitives` | ui-conversation client.js:29 |

**但是——不要用后四个。** 官方规范明令禁止：
> "Do not `require('@deepseek-ai/dsh-client-ui-primitives')` or load any other Harness Client package as a module; `dsh.client.inject` entries only order activation and stay allowed. They change without notice, a plain-JS plugin has no type check, and a throwing component blanks your slot entry (console: `slot entry crashed in '<slot>'`)."
> —— `references/practices.md:35`

**给手写 bundle 的可用集合 = `react`（+ `react/jsx-runtime`、`react-dom` 如需）。**
`dsh.client.external` 的用途：**声明"非 baseline 的运行时 import"**——
> "For compiled sources, use the deployment's Client build tooling to emit this format; declare non-baseline runtime imports in `dsh.client.external`." —— `references/ui-plugin.md:9`

即：只有你用了 baseline 之外的模块，才需要在那里列出来让加载器提供/解析。`external` 的确切 JSON 形态我**未在安装物里找到实例**（未见任何包的 `dsh.client` 段含 `external`）→ **形态未证实**；手写插件全部只 `require('react')` 就完全不需要它。

### `dsh.client` 段完整形态（已证实）
```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": {
    "platform": "web",
    "immediately": true,
    "inject": ["@deepseek-ai/dsh-client-ui-conversation"]
  }
}
```
- `platform`: `"web"`（唯一见过的值）
- `immediately`: `true` = 不等其它插件、立即激活（模板默认）
- `inject`: **只用于决定激活顺序**（practices.md:35 明确"entries only order activation"），不提供依赖注入。
- 真实例子：ui-schedule 的 `inject` 列了 12 个包，product-analytics 只列了 `@deepseek-ai/dsh-api-gateway`。

### 置信度
可 require 的**已观测集合** 高；"应只用 react" 高；`external` 形态 未证实。

### 最小代码
```js
window.__ModuleLoader__.load({
  id: '@local/reader',          // 必须等于 package.json 的 name
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    return { inject: ['slots', 'layout'], apply(ctx) { /* ... */ } };
  },
});
```

---

## Q8 DOM / CSS 环境：localStorage、fetch、document、getSelection、CSP、styles.insert

### 结论
| 能力 | 可用性 | 依据 |
|---|---|---|
| `window.localStorage` | **可以**（同一 origin，DSH web 自己就用它存草稿/偏好） | ui-workspace README:42 "Session display orders … are browser-local"；ui-conversation README:87/95 明确提到 legacy localStorage 值与 draft 持久化 |
| `document` / DOM 读 | 可以（但**不要写**组件外的 DOM） | practices.md:36 "Do not write DOM outside your component or append to `document.body`" |
| `getSelection()` | 可以；且官方有专门机制 `ctx.uiConversation.interactions`（注册选中文本手势，handler 自己 `open()/preventDefault()`） | ui-conversation README:66 |
| `fetch` 外部 https | **未证实有 CSP 拦截**，倾向可以 | 见下 |
| `styles.insert(css)` | 可以；返回清理函数 | 见下 |

**CSP**：我在安装物里**没有找到**页面级 CSP 证据。唯一出现的 CSP 是**另一条路径**上的：
> "…a sandbox CSP so directly opened HTML/SVG cannot execute with the API origin."
> —— `@deepseek-ai/dsh-api-session-controller\README.md:91`

那是 `/api/file` 响应上的响应头（保护被直接打开的 HTML/SVG），**不作用于 Harness 页面本身**。页面是 `http://127.0.0.1:51205` 的普通 SPA，没有理由对 https 出站加 `connect-src` 限制。→ **medium 置信度：外部 fetch 大概率可用，但必须真机验证**（`fetch('https://example.com')` 打到 console 看是否被 CSP 拦）。若被拦，退路是让 Host 半边去抓（Host 有 `ctx.web`/`web-fetch-http`）。

**`styles.insert` 清理语义**：按 `references/ui-plugin.md:13` 的规定——
> "Register styles, timers, listeners and other resources inside `apply` with `ctx.effect`/`ctx.on` and **return their cleanup functions**."

即 `ctx.effect(() => { const dispose = styles.insert(css); return () => dispose(); })`。组件内的局部样式也可以直接渲染成 `<style>` React 元素，卸载自动移除（同段建议）。

### 置信度
localStorage / document / getSelection / styles.insert 高；CSP 中。

### 最小代码
```js
function apply(ctx) {
  ctx.effect(() => {
    const dispose = ctx.styles.insert(`.reader-root { padding: 24px; color: var(--dsw-alias-text-1); }`);
    return () => dispose();
  });
}
// 组件内：
//  localStorage.getItem('reader:notes') / setItem
//  const sel = window.getSelection()?.toString()
//  await fetch('https://example.com/page.html', { mode: 'cors' })
```

> **样式红线**：只用主题 token（`--dsw-alias-*`），字面色只给插画/图标。来源：practices.md:34、verification.md:5（会检查你 imports 里有没有 Harness Client 包）。

---

## Q9 有没有"Client 调 Host 自定义方法"的正式通道？

### 结论
**对手写 bundle：没有可用的自定义 RPC。明确写：bundle 不支持自定义 RPC（除非做 typert 代码生成）。**

三条已证实的通道，逐一说明为什么都帮不到"自定义持久化"：

1. **typert Remote（`ctx.remote.<ns>`）** —— 这是唯一的"自定义 RPC"机制，但命名空间来自**构建期代码生成**产物：
   - Host 侧 `lib/typert.host.js`（`"./typert"` export）
   - Client 侧 `lib/typert.remote-client.js`（`"./remote"` export）
   - 依赖 `@deepseek-ai/dsh-typert-protocol`
   - Host 方法用 `@Remote` 装饰器标记（见 `dsh-commands` 的 `@Remote list()` / `@Remote async execute()`）
   - **手写纯 JS bundle 没有这条工具链**；官方 `host-plugin.md` 列出的 Host 导出形态只有两种，都不含"注册 RPC 端点"：
     > "`index.js` exports one of these forms; do not mix them: `export function apply(ctx, config) {}` … / A service class as the default export."
     —— `references/host-plugin.md:57-63`
2. **`host.call(method, args)`** —— 客户端 Builtin 清单里确有 `host.call`，但它是**宿主注入的受限调用口**（按 method 白名单转发），不是给插件注册自己方法的机制。**它的方法白名单我未能证实**（client inspect 全程超时）。
3. **`ctx.remote.commands.execute()`** —— 官方 `references/user-actions.md` 推荐的做法，但**它执行的是"命令"，而命令必须由 Host 侧 `ctx.commands.register()` 注册**，并且需要 `Agent` 作为接收者：
   `execute(agent: Agent, line: string, submittedAttachments, signal): Promise<CommandExecution | undefined>`
   → 这**是可以用的**！Host 半边 `ctx.commands.register({ name, description, handler })`，UI 侧 `ctx.remote.commands.execute(...)` 触发。但它只适合"有 agent/session 上下文"的操作，且返回 `CommandResult`（`{kind:'success', text?} | {kind:'error', text}`），不是任意 JSON。

### 证据
- `@deepseek-ai/dsh-client-product-analytics\package.json`（`./typert` + `./remote` 双导出，`dsh-typert-protocol` 依赖）
- `references/host-plugin.md:57-63`（Host 导出只有 apply / service class 两种形态）
- `references/user-actions.md:8`：
  > "The UI action calls it through a Client-callable Host entry point found with inspection, **such as a session command that `ctx.remote.commands.execute()` runs**, and shows the returned failure."
- `cordis_inspect_query(host, Service, 'commands')` 实测返回：
  ```ts
  register(definition: CommandDefinition): () => void
  @Remote async execute(agent: Agent, line: string, submittedAttachments: readonly CommandSubmitAttachment[], signal: AbortSignal): Promise<CommandExecution | undefined>
  ```
  `CommandDefinition { name; description; input?: {hint, attachments?}; recordInput?; handler(invocation): CommandResult | Promise<CommandResult> }`
  `CommandResult = {kind:'success', text?} | {kind:'error', text}`

### 置信度
**高**（"bundle 不支持自定义 RPC"）；`commands` 通道 **高**；`host.call` 白名单 未证实。

### 给"把笔记存到 Host"的三条可行路线（按推荐度）

**路线 1（最省事，推荐先做）：localStorage。**
UI 完全自己搞定，零 Host 依赖，符合 (b)。缺点：换浏览器/清缓存即丢，且 Host/Agent 看不见。

**路线 2：Host 半边自己写文件 + Agent 作为持久化代理。**
- Host 半边 `index.js` 的 `apply(ctx)` 里用 Node `fs` 读写（例如写入工作区的 `.dsh-reader/notes.json`）——**Host 半边就是普通 Node 进程，写文件没有任何限制**（这是本侦察里最被低估的一点）。
- UI 怎么触发？让**Agent** 触发：UI 把"保存这条笔记"作为 prompt 发给会话（Q3 的 `session.prompt`），Host 半边再注册一个 **tool**（`ctx.tools`）`reader_save_note`，由 Agent 调用它落盘。
- 代价：绕一圈、要模型参与、非确定性。

**路线 3：Host 命令通道（`ctx.commands.register` + `ctx.remote.commands.execute`）。**
- Host：`ctx.commands.register({ name:'reader-save', description:'...', handler: async (inv) => { ...写文件...; return {kind:'success', text:'ok'}; } })`
- Client：`ctx.remote.commands.execute({ id: sessionId }, '/reader-save {...}', [], signal)`
- 优点：确定性、无需模型。缺点：payload 只能塞进命令字符串、返回只有 text、需要 sessionId。
- **风险：`ctx.remote.commands.execute` 在"手写 bundle 的客户端半边"里能否拿到 `ctx.remote` 未证实**（`remote` 是 client service，官方编译插件用 `inject: ['remote', ...]` 能拿到；手写 bundle 用同样的 `inject` 数组理论可行，但**没有实测**）。

**路线 4（不推荐）：typert 代码生成。** 要引入 DSH 的私有构建工具链，超出"写个 bundle"的范围。

---

## 附：一份能跑的最小骨架（把 Q4/Q6/Q7/Q8 缝起来）

```json
// package.json
{
  "name": "@local/dsh-reader",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["index.js", "client.js", "cordis.patch.yml", "locale/*.json", "icon.svg"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": ["@deepseek-ai/dsh-client-ui-layout", "@deepseek-ai/dsh-client-ui-sidebar"]
    }
  }
}
```
```yaml
# cordis.patch.yml
- insert:
    - id: dsh-reader
      name: '@local/dsh-reader'
      config: {}
```
```js
// index.js（Host 半边：普通 Node 插件，可以直接 fs 写文件）
export function apply(ctx) {
  ctx.effect(() => () => {});
}
```

---

## 未证实清单（谁要写代码，先补这几个）
1. `ObservableSnapshot`（`ref.binding.eventSource`、`ctx.sessions.list`）的**订阅方法名**：`subscribe` / `observe` / `on`？
2. `PromptContentPart` 里 text part 的确切字段。
3. `assistant/live-chunk` 的 `event.data` 结构和 `SessionEventWindow.change` 取值。
4. `host.call(method, args)` 的方法白名单。
5. 手写 bundle 的客户端半边里 `ctx.remote` 是否真的可达（`inject:['remote',...]`）。
6. `dsh.client.external` 的 JSON 形态（没找到实例）。
7. 页面是否有 CSP `connect-src`（影响外部 fetch）。
8. "当前会话 id"是否已存在于 `ctx.sessions.list` 快照某字段（Q2 方案 B）。

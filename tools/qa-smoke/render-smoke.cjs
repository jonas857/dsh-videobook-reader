// ReaderPanel 渲染冒烟测试：在 Node 里用 react-dom/server 渲染整个阅读器，
// 验证切片卡片 / 术语表 / 自测题卡真实出现在输出里，且不抛错（防白屏）。
// 运行: node tools/qa-smoke/render-smoke.cjs
// 也可指定任意 client.js（例如解压后的分发包）: node tools/qa-smoke/render-smoke.cjs <path-to-client.js>
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..', '..');
const clientPath = path.resolve(process.argv[2] || path.join(root, 'plugin', 'client.js'));
const React = require(path.join(__dirname, 'node_modules', 'react'));
const { renderToString } = require(path.join(__dirname, 'node_modules', 'react-dom', 'server'));

/* ---- browser stubs ---- */
const storage = new Map();
// Pre-seed a written answer so the conditional "让助教批改" button renders.
storage.set('dsh.videobook.reader.v5', JSON.stringify({
  v: 1,
  slices: { '01-1': { quiz: { picked: {}, correct: 0, draft: { '2': '这是我的开放题答案草稿。' } } } },
}));
global.window = {
  localStorage: {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
  },
  setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval, clearInterval,
  requestAnimationFrame: fn => setTimeout(fn, 0),
  addEventListener() {}, removeEventListener() {},
};

/* ---- capture the plugin factory ---- */
let captured = null;
global.window.__ModuleLoader__ = { load(def) { captured = def; } };

const code = fs.readFileSync(clientPath, 'utf8');
eval(code);
if (!captured) throw new Error('plugin factory was not registered');

const fakeRequire = name => {
  if (name === 'react') return React;
  throw new Error('unexpected require: ' + name);
};
const plugin = captured.factory(fakeRequire);

/* ---- minimal cordis ctx: capture the main-slot component ---- */
let mainComponent = null;
const ctx = {
  effect(fn) { if (typeof fn === 'function') fn(); },
  on() { return () => {}; },
  slots: {
    inject(name, fn) { if (typeof fn === 'function') fn.call(ctx.slots); },
    register(descriptor, component) {
      if (descriptor && (descriptor.key === 'videobook' || descriptor.name === 'main')) mainComponent = component;
      return descriptor;
    },
  },
  locale: null,
};
plugin.apply(ctx);
if (!mainComponent) throw new Error('main slot component was not registered');

/* ---- render ---- */
const html = renderToString(React.createElement(mainComponent, {}));
fs.writeFileSync(path.join(root, 'artifacts', 'smoke-render.html'), html, 'utf8');

/* ---- assertions ---- */
const slicesData = JSON.parse(fs.readFileSync(path.join(root, 'content/slices/ch01.json'), 'utf8'));
const first = slicesData.slices[0];
const checks = [
  ['slice banner title', html.includes(first.title)],
  ['slice intro', html.includes(first.intro.slice(0, 12))],
  ['slice tag 第 1 /', html.includes('第') && html.includes('片')],
  ['terms block', html.includes('本片术语')],
  ['quiz card', html.includes('读完这片，自测一下')],
  ['quiz question text', html.includes(first.quiz[0].q.slice(0, 12))],
  ['quiz option', first.quiz[0].options ? html.includes(first.quiz[0].options[0].slice(0, 10)) : true],
  ['nav slices mode', html.includes('切片')],
  ['slice stats chip', html.includes('本章') && html.includes('已完成')],
  ['open question textarea', html.includes('vbk-quiz-ta')],
  ['seeded draft rendered', html.includes('这是我的开放题答案草稿')],
  ['grade-by-tutor button', html.includes('让助教批改') || html.includes('Ask tutor to grade')],
  ['open type tag', html.includes('开放题') || html.includes('Open')],
  ['reveal reference button', html.includes('对照参考答案') || html.includes('Show reference')],
];
let failed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name);
  if (!ok) failed += 1;
}
console.log(failed ? `\n${failed} 项失败` : '\n渲染冒烟测试全部通过');
console.log('html bytes=' + Buffer.byteLength(html, 'utf8'));
process.exit(failed ? 1 : 0);

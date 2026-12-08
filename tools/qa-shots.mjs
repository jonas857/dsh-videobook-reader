// 无头验收：用本机 Playwright 缓存里的 Chromium + CDP（零依赖，裸 WebSocket）
// 打开 Web GUI → 点击侧栏书本图标进入阅读器 → 截图。
// 用法: node tools/qa-shots.mjs <outPrefix> [evalJsFile]
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outPrefix = process.argv[2] || 'artifacts/qa';
const GUI = process.env.GUI_URL || 'http://127.0.0.1:60307';

const pwDir = join(os.localdir || (process.env.LOCALAPPDATA), 'ms-playwright');
function findChrome() {
  const base = join(process.env.LOCALAPPDATA, 'ms-playwright');
  // headless shell 是专用无头构建，在当前进程策略下比完整 chrome 稳定
  const shells = readdirSync(base).filter(d => /^chromium_headless_shell-\d+$/.test(d)).sort().reverse();
  for (const d of shells) {
    const exe = join(base, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
    try { readFileSync(exe, { flag: 'r' }).length; return exe; } catch { /* keep looking */ }
  }
  const dirs = readdirSync(base).filter(d => /^chromium-\d+$/.test(d)).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const exe = join(base, d, sub, 'chrome.exe');
      try { readFileSync(exe, { flag: 'r' }).length; return exe; } catch { /* keep looking */ }
    }
  }
  throw new Error('no chromium found under ' + base);
}

/* ---- minimal WebSocket client (text frames, masked client side) ---- */
function wsConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const u = new URL(wsUrl);
    const key = crypto.randomBytes(16).toString('base64');
    const sock = net.connect(Number(u.port), u.hostname, () => {
      sock.write(
        `GET ${u.pathname} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    let handshook = false;
    let buf = Buffer.alloc(0);
    const handlers = new Map();
    let nextId = 1;
    const api = {
      send(method, params) {
        const id = nextId++;
        return new Promise((res, rej) => {
          handlers.set(id, { res, rej });
          const payload = Buffer.from(JSON.stringify({ id, method, params: params || {} }));
          const mask = crypto.randomBytes(4);
          let header;
          const len = payload.length;
          if (len < 126) header = Buffer.from([0x81, 0x80 | len]);
          else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 0xFE; header.writeUInt16BE(len, 2); }
          else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 0xFF; header.writeBigUInt64BE(BigInt(len), 2); }
          for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
          sock.write(Buffer.concat([header, mask, payload]));
        });
      },
      close() { try { sock.destroy(); } catch { /* ignore */ } },
    };
    let frags = [];
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (!handshook) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx < 0) return;
        handshook = true;
        buf = buf.slice(idx + 4);
        resolve(api);
      }
      for (;;) {
        if (buf.length < 2) return;
        const fin = (buf[0] & 0x80) !== 0;
        const op = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const payload = buf.slice(off, off + len);
        buf = buf.slice(off + len);
        if (op === 9) { /* ping: send pong */ const pong = Buffer.from([0x8A, 0x80]); sock.write(pong); continue; }
        if (op !== 1 && op !== 0) continue;
        frags.push(payload);
        if (!fin) continue;
        const msg = Buffer.concat(frags).toString('utf8');
        frags = [];
        let data;
        try { data = JSON.parse(msg); } catch { continue; }
        if (data.id && handlers.has(data.id)) {
          const h = handlers.get(data.id);
          handlers.delete(data.id);
          if (data.error) h.rej(new Error(data.error.message || 'cdp error'));
          else h.res(data.result);
        }
      }
    });
    sock.on('error', reject);
  });
}

function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

const chrome = findChrome();
const port = 9333;
const profile = join(os.tmpdir(), 'vbk-qa-profile');
const proc = spawn(chrome, [
  '--remote-debugging-port=' + port,
  '--user-data-dir=' + profile, '--window-size=1680,1000',
  '--no-first-run',
  GUI,
], { stdio: ['ignore', 'ignore', 'pipe'] });
proc.stderr.on('data', d => { const s = String(d); if (!/crashpad|OpenProcess|usagestats|network_sandbox/.test(s)) process.stderr.write(s); });

try {
  let targets = null;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    try { targets = await httpJson(`http://127.0.0.1:${port}/json/list`); break; } catch { /* retry */ }
  }
  if (!targets) throw new Error('CDP endpoint never came up');
  const page = targets.find(t => t.type === 'page' && t.url.startsWith(GUI));
  if (!page) throw new Error('GUI page target not found: ' + targets.map(t => t.url).join(', '));
  const ws = await wsConnect(page.webSocketDebuggerUrl);
  await ws.send('Runtime.enable');
  await ws.send('Page.enable');

  // 等应用引导完成
  await sleep(6000);

  const clickBook = `
    (() => {
      const els = [...document.querySelectorAll('button, [role=button], a, div, span')];
      const hit = els.find(el => {
        const t = (el.textContent || '').trim();
        const label = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || '');
        return (t === '生成式软件工程' || label.includes('生成式软件工程')) && el.offsetParent !== null;
      });
      if (!hit) return 'NOT_FOUND';
      let node = hit;
      while (node && node.tagName !== 'BUTTON' && node.getAttribute && node.getAttribute('role') !== 'button' && node.parentElement) node = node.parentElement;
      (node || hit).click();
      return 'CLICKED ' + (node ? node.tagName : '?');
    })()`;
  const r1 = await ws.send('Runtime.evaluate', { expression: clickBook, returnByValue: true });
  console.log('click book:', JSON.stringify(r1.result.value));
  await sleep(3500);
  mkdirSync(dirname(join(root, outPrefix)), { recursive: true });
  const shot1 = await ws.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(root, outPrefix + '-reader.png'), Buffer.from(shot1.data, 'base64'));
  console.log('saved', outPrefix + '-reader.png');

  // 可选：调用方给一段 JS 做进一步操作（如滚动、答题），再截一张
  const evalFile = process.argv[3];
  if (evalFile) {
    const js = readFileSync(evalFile, 'utf8');
    const r2 = await ws.send('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true });
    console.log('eval:', JSON.stringify(r2.result && r2.result.value).slice(0, 400));
    await sleep(1500);
    const shot2 = await ws.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(root, outPrefix + '-step2.png'), Buffer.from(shot2.data, 'base64'));
    console.log('saved', outPrefix + '-step2.png');
  }
  ws.close();
} finally {
  proc.kill();
}

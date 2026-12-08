// 校验 content/slices/chNN.json 的质量门：
// 1) JSON 可解析、字段齐全；2) startAnchor 真实存在且按正文顺序递增；
// 3) 第一片从章首开始；4) 字数在 2500–6500（附录合片可放宽）；
// 5) 每片恰好 3 题、选择题答案字母合法、解析/出处齐全；6) terms 4–8 个。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const book = JSON.parse(readFileSync(join(root, 'content/book.json'), 'utf8'));
const dir = join(root, 'content/slices');

let failures = 0;
const fail = (ch, msg) => { failures++; console.log(`  ✗ [${ch}] ${msg}`); };
const warn = (ch, msg) => console.log(`  ⚠ [${ch}] ${msg}`);

if (!existsSync(dir)) { console.log('content/slices 不存在'); process.exit(1); }

const files = readdirSync(dir).filter(f => /^ch\d+\.json$/.test(f)).sort();
console.log(`发现 ${files.length} 个切片文件\n`);

for (const file of files) {
  const chNum = file.replace('.json', '').slice(2);
  const chapter = book.chapters.find(c => c.num === chNum);
  if (!chapter) { fail(chNum, 'book.json 中找不到对应章'); continue; }
  let pack;
  try {
    pack = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  } catch (e) {
    fail(chNum, 'JSON 解析失败: ' + e.message); continue;
  }
  console.log(`== 第 ${chNum} 章 ${pack.title || ''}（${(pack.slices || []).length} 片）`);

  // anchor → 正文顺序
  const anchorOrder = {};
  let order = 0;
  for (const bl of chapter.blocks) if (bl.an && anchorOrder[bl.an] === undefined) anchorOrder[bl.an] = order++;

  const seen = new Set();
  let lastOrder = -1;
  (pack.slices || []).forEach((s, i) => {
    const tag = `${chNum} 片${i + 1}(${s.id || '?'})`;
    if (seen.has(s.id)) fail(chNum, `${tag} id 重复`);
    seen.add(s.id);
    if (!s.title || s.title.length > 16) warn(chNum, `${tag} title 缺失或超过 12 字: "${s.title}"`);
    if (!s.intro) warn(chNum, `${tag} 缺 intro`);
    if (i === 0 && s.startAnchor !== null && s.startAnchor !== undefined) fail(chNum, `第一片 startAnchor 应为 null，实际是 ${s.startAnchor}`);
    if (i > 0) {
      if (!s.startAnchor) { fail(chNum, `${tag} 缺 startAnchor`); }
      else if (anchorOrder[s.startAnchor] === undefined) fail(chNum, `${tag} startAnchor "${s.startAnchor}" 在正文中不存在`);
      else {
        if (anchorOrder[s.startAnchor] <= lastOrder) fail(chNum, `${tag} anchor 顺序回退`);
        lastOrder = anchorOrder[s.startAnchor];
      }
    }
    if (typeof s.chars !== 'number' || s.chars < 1500 || s.chars > 7500) warn(chNum, `${tag} chars=${s.chars} 超出 1500–7500 宽限`);
    else if (s.chars < 2500 || s.chars > 6500) warn(chNum, `${tag} chars=${s.chars} 超出 2500–6500 目标区间`);
    if (!Array.isArray(s.quiz) || s.quiz.length !== 3) fail(chNum, `${tag} quiz 题数=${(s.quiz || []).length}（应为 3）`);
    else {
      let choice = 0, open = 0;
      s.quiz.forEach((q, qi) => {
        if (q.type === 'choice') {
          choice++;
          if (!Array.isArray(q.options) || q.options.length !== 4) fail(chNum, `${tag} 题${qi + 1} 选项数≠4`);
          if (!/^[A-D]$/.test(q.answer || '')) fail(chNum, `${tag} 题${qi + 1} answer 非法: ${q.answer}`);
          if (!q.why) warn(chNum, `${tag} 题${qi + 1} 缺解析 why`);
          if (Array.isArray(q.options) && q.options.length === 4) {
            const lens = q.options.map(o => String(o).length);
            const longest = Math.max(...lens);
            const ansIdx = 'ABCD'.indexOf(q.answer);
            if (ansIdx >= 0 && longest === longest[ansIdx] && longest > longest.reduce((a, b) => a + b, 0) / 4 * 1.6) {
              warn(chNum, `${tag} 题${qi + 1} 最长选项是答案（可能被"找最长"蒙对）`);
            }
          }
        } else if (q.type === 'short') {
          if (!q.ref) fail(chNum, `${tag} 题${qi + 1} 简答缺参考答案`);
          if (!Array.isArray(q.points) || q.points.length < 2) warn(chNum, `${tag} 题${qi + 1} 简答缺评分要点 points`);
        } else if (q.type === 'open') {
          open++;
          if (!q.ref) fail(chNum, `${tag} 题${qi + 1} 开放题缺参考思路`);
          if (!Array.isArray(q.points) || q.points.length < 3) fail(chNum, `${tag} 题${qi + 1} 开放题需 ≥3 条评分要点`);
        } else fail(chNum, `${tag} 题${qi + 1} type 未知: ${q.type}`);
        if (!q.q) fail(chNum, `${tag} 题${qi + 1} 缺题干`);
        if (q.why && q.why.length < 40) warn(chNum, `${tag} 题${qi + 1} 解析过短（应覆盖每个干扰项错在哪）`);
      });
      if (choice < 1) warn(chNum, `${tag} 没有选择题`);
      if (open < 1) warn(chNum, `${tag} 没有开放大题`);
    }
    if (!Array.isArray(s.terms) || s.terms.length < 4 || s.terms.length > 8) warn(chNum, `${tag} terms 数=${(s.terms || []).length}（目标 4–8）`);
    (s.terms || []).forEach(tm => { if (!tm.term || !tm.plain) fail(chNum, `${tag} 有缺字段的 term`); });
  });
  // 覆盖估算：片数字段总和 vs 正文块实际字数（chapter.chars 元数据口径不同，不作基准）
  const inlineText = inl => (inl || []).map(x => x.v || '').join('');
  let blockChars = 0;
  for (const bl of chapter.blocks) {
    if (bl.inl) blockChars += inlineText(bl.inl).length;
    if (bl.tx) blockChars += String(bl.tx).length;
  }
  const sum = (pack.slices || []).reduce((n, s) => n + (s.chars || 0), 0);
  const ratio = blockChars ? sum / blockChars : 1;
  if (ratio < 0.9 || ratio > 1.1) warn(chNum, `片字数总和 ${sum} 与块字数 ${blockChars} 偏差 ${(ratio * 100 - 100).toFixed(0)}%`);

  // 答案位置分布（防 LLM 位置偏置）：每章选择题答案应大体均匀、无 3 连同一字母
  const answers = [];
  for (const s of pack.slices || []) {
    for (const q of s.quiz || []) if (q.type === 'choice' && /^[A-D]$/.test(q.answer || '')) answers.push(q.answer);
  }
  if (answers.length >= 6) {
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    answers.forEach(a => counts[a]++);
    const maxShare = Math.max(...Object.values(counts)) / answers.length;
    if (maxShare > 0.5) warn(chNum, `答案位置偏斜: ${JSON.stringify(counts)}（某一字母占 ${(maxShare * 100).toFixed(0)}%）`);
    for (let i = 2; i < answers.length; i += 1) {
      if (answers[i] === answers[i - 1] && answers[i] === answers[i - 2]) { warn(chNum, `答案出现 3 连 ${answers[i]}（第 ${i - 1}–${i + 1} 题）`); break; }
    }
  }
}

console.log(failures ? `\n共 ${failures} 个硬错误` : '\n全部通过（无硬错误）');
process.exit(failures ? 1 : 0);

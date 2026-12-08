// 分析 book.json 的小节结构：按 h2 切段，统计每段字数/图数，
// 并按目标时长（3500–6000 字）给出初步切片分组建议（只在 h2 边界切）。
// 输出 content/slice-analysis.json 与 content/export/chNN.md（供人工/子代理审读）。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const book = JSON.parse(readFileSync(join(root, 'content/book.json'), 'utf8'));

const inlineText = (inl) => (inl || []).map(s => s.v || '').join('');

mkdirSync(join(root, 'content/export'), { recursive: true });

const analysis = [];
for (const ch of book.chapters) {
  // 1) 以 h2 为边界切段（段首可能先有 h1/quote 等前置块）
  const segs = [];
  let cur = { title: '(章首)', anchor: null, blocks: [] };
  for (const bl of ch.blocks) {
    if (bl.k === 'h2') {
      if (cur.blocks.length) segs.push(cur);
      cur = { title: inlineText(bl.inl), anchor: bl.an || null, blocks: [bl] };
    } else {
      cur.blocks.push(bl);
    }
  }
  if (cur.blocks.length) segs.push(cur);

  // 2) 统计（含 h3 子结构，供超长段二次切分）
  const segStats = segs.map(seg => {
    let chars = 0, imgs = 0;
    const h3 = [];
    let h3cur = null;
    for (const bl of seg.blocks) {
      const n = (bl.inl ? inlineText(bl.inl).length : 0) + (bl.tx ? String(bl.tx).length : 0);
      chars += n;
      if (bl.k === 'img') imgs++;
      if (bl.k === 'h3') {
        h3cur = { title: inlineText(bl.inl), anchor: bl.an || null, chars: n };
        h3.push(h3cur);
      } else if (h3cur) h3cur.chars += n;
    }
    return { title: seg.title, anchor: seg.anchor, chars, imgs, h3 };
  });

  // 3) 初步分组：贪心合并相邻段，目标 3500–6000 字，段超大则独立成片
  const MIN = 3500, MAX = 6000;
  const groups = [];
  let g = { segs: [], chars: 0 };
  for (const s of segStats) {
    if (g.chars > 0 && (g.chars + s.chars > MAX && g.chars >= MIN)) {
      groups.push(g); g = { segs: [], chars: 0 };
    }
    g.segs.push(s.title); g.chars += s.chars;
  }
  if (g.segs.length) groups.push(g);

  analysis.push({ num: ch.num, title: ch.title, totalChars: ch.chars, segs: segStats, draftSlices: groups });

  // 4) 导出可读 markdown（h2 边界 + 字数标注，方便审读与出题）
  const lines = [`# 第 ${ch.num} 章 ${ch.title}（全书 ${ch.chars} 字）`, ''];
  for (const s of segStats) {
    lines.push(`\n===== [H2 anchor=${s.anchor || '-'}] ${s.title}  （${s.chars} 字${s.imgs ? `，${s.imgs} 图` : ''}） =====\n`);
    const seg = segs.find(x => x.title === s.title);
    for (const bl of seg.blocks) {
      const t = bl.k === 'img' ? `[图] ${bl.cap || bl.alt || ''}`
        : bl.inl ? inlineText(bl.inl)
        : bl.tx ? String(bl.tx) : '';
      if (!t.trim()) continue;
      if (bl.k === 'h3') lines.push(`\n### [anchor=${bl.an || '-'}] ${t}\n`);
      else lines.push(t);
    }
  }
  writeFileSync(join(root, `content/export/ch${ch.num}.md`), lines.join('\n'), 'utf8');
}

writeFileSync(join(root, 'content/slice-analysis.json'), JSON.stringify(analysis, null, 2), 'utf8');

// 控制台汇总
for (const a of analysis) {
  console.log(`\n== 第 ${a.num} 章 ${a.title} (${a.totalChars} 字, ${a.segs.length} 个 h2, 初步 ${a.draftSlices.length} 片)`);
  for (const g of a.draftSlices) console.log(`   片 [${g.chars} 字 ≈${Math.round(g.chars / 400)}min]: ${g.segs.join(' / ')}`);
}

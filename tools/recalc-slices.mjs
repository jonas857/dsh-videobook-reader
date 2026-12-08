// 用 book.json 的真实块范围重算每片 chars / minutes，回写切片文件。
// 片范围 = [本片 startAnchor 块, 下一片 startAnchor 块)，最后一片到章末。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const book = JSON.parse(readFileSync(join(root, 'content/book.json'), 'utf8'));
const inlineText = inl => (inl || []).map(s => s.v || '').join('');

for (const file of readdirSync(join(root, 'content/slices')).filter(f => /^ch\d+\.json$/.test(f))) {
  const chNum = file.replace('.json', '').slice(2);
  const chapter = book.chapters.find(c => c.num === chNum);
  if (!chapter) continue;
  const path = join(root, 'content/slices', file);
  const pack = JSON.parse(readFileSync(path, 'utf8'));
  const anchorPi = {};
  chapter.blocks.forEach((bl, i) => { if (bl.an && anchorPi[bl.an] === undefined) anchorPi[bl.an] = i; });
  const pis = pack.slices.map(s => (s.startAnchor ? anchorPi[s.startAnchor] : 0));
  let changed = 0;
  pack.slices.forEach((s, i) => {
    const from = pis[i];
    const to = i + 1 < pis.length ? pis[i + 1] : chapter.blocks.length;
    if (typeof from !== 'number' || typeof to !== 'number') return;
    let chars = 0;
    for (let b = from; b < to; b += 1) {
      const bl = chapter.blocks[b];
      if (bl.inl) chars += inlineText(bl.inl).length;
      if (bl.tx) chars += String(bl.tx).length;
    }
    const minutes = Math.max(3, Math.round(chars / 400));
    if (chars !== s.chars || minutes !== s.minutes) { changed++; }
    s.chars = chars;
    s.minutes = minutes;
  });
  writeFileSync(path, JSON.stringify(pack, null, 2), 'utf8');
  console.log(`${file}: ${pack.slices.length} 片, ${changed} 片字数已校正`);
}

/**
 * Re-points learning-slice anchors after the book content was re-fetched.
 *
 * Why this is needed: a block's anchor id (`an`) is derived from its heading
 * text, so the chapter that got its headings renumbered lost every anchor.
 * Block order did not change, so the exact mapping is: old anchor -> old block
 * index -> new anchor of that same index.
 *
 * Also refreshes `slice.sections` titles (they are plain heading text).
 *
 * Run: node tools/remap-slice-anchors.mjs [oldJson] [newJson] [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const dryRun = process.argv.includes('--dry');
const oldPath = path.resolve(root, args[0] || 'content/book.prev-2026-11.json');
const newPath = path.resolve(root, args[1] || 'content/book.json');
const slicesDir = path.join(root, 'content/slices');

const oldBook = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
const newBook = JSON.parse(fs.readFileSync(newPath, 'utf8'));

const plain = block => (block.inl || []).map(node => node.v).join('');

function indexMaps(chapter) {
  const anchorToPi = {};
  const headingToPi = {};
  chapter.blocks.forEach((block, pi) => {
    if (block.an && anchorToPi[block.an] === undefined) anchorToPi[block.an] = pi;
    if ((block.k === 'h2' || block.k === 'h3')) {
      const title = plain(block).trim();
      if (title && headingToPi[title] === undefined) headingToPi[title] = pi;
    }
  });
  return { anchorToPi, headingToPi };
}

const oldByNum = new Map(oldBook.chapters.map(chapter => [chapter.num, chapter]));
const newByNum = new Map(newBook.chapters.map(chapter => [chapter.num, chapter]));

let filesTouched = 0;
let anchorsMoved = 0;
let titlesUpdated = 0;
const problems = [];

for (const file of fs.readdirSync(slicesDir).filter(name => /^ch\d+\.json$/.test(name)).sort()) {
  const num = file.replace('.json', '').slice(2);
  const oldChapter = oldByNum.get(num);
  const newChapter = newByNum.get(num);
  if (!oldChapter || !newChapter) { problems.push('ch' + num + ': missing chapter'); continue; }

  const oldMaps = indexMaps(oldChapter);
  const newMaps = indexMaps(newChapter);
  const fullPath = path.join(slicesDir, file);
  const pack = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  let touched = false;

  for (const slice of pack.slices || []) {
    if (slice.startAnchor) {
      const pi = oldMaps.anchorToPi[slice.startAnchor];
      if (pi === undefined) {
        // already-migrated or hand-written anchor: accept it if the new book knows it
        if (newMaps.anchorToPi[slice.startAnchor] === undefined) {
          problems.push('ch' + num + ' slice ' + slice.id + ': anchor "' + slice.startAnchor + '" not found in either book');
        }
      } else {
        const next = newChapter.blocks[pi] && newChapter.blocks[pi].an;
        if (next && next !== slice.startAnchor) {
          if (!dryRun) slice.startAnchor = next;
          anchorsMoved += 1;
          touched = true;
        }
      }
    }
    if (Array.isArray(slice.sections)) {
      const mapped = slice.sections.map(title => {
        const trimmed = String(title).trim();
        if (newMaps.headingToPi[trimmed] !== undefined) return trimmed;
        const pi = oldMaps.headingToPi[trimmed];
        if (pi === undefined) return trimmed;
        const block = newChapter.blocks[pi];
        if (!block || (block.k !== 'h2' && block.k !== 'h3')) return trimmed;
        const next = plain(block).trim();
        if (next && next !== trimmed) titlesUpdated += 1;
        return next || trimmed;
      });
      const changed = mapped.some((title, index) => title !== slice.sections[index]);
      if (changed) { if (!dryRun) slice.sections = mapped; touched = true; }
    }
  }

  if (touched) {
    filesTouched += 1;
    if (!dryRun) fs.writeFileSync(fullPath, JSON.stringify(pack, null, 2), 'utf8');
  }
}

console.log((dryRun ? '[dry run] ' : '') + 'slice files updated: ' + filesTouched);
console.log('anchors re-pointed: ' + anchorsMoved + '   section titles refreshed: ' + titlesUpdated);
if (problems.length) {
  console.log('problems: ' + problems.length);
  problems.slice(0, 10).forEach(line => console.log('  ! ' + line));
} else {
  console.log('problems: 0');
}

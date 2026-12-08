/**
 * Diff two book.json snapshots (content/book.json vs a freshly fetched one).
 * Reports per chapter: block/char/image deltas and how much text actually changed.
 *
 * Run: node tools/diff-book.mjs [old] [new]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const positional = [];
const flags = {};
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index];
  if (arg === '--samples') { flags.samples = argv[index + 1]; flags.sampleLimit = argv[index + 2]; index += 2; continue; }
  if (arg.startsWith('--')) continue;
  positional.push(arg);
}
const oldPath = path.resolve(root, positional[0] || 'content/book.json');
const newPath = path.resolve(root, positional[1] || 'content/book.next.json');

const load = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const oldBook = load(oldPath);
const newBook = load(newPath);

function dirOf(chapter) {
  try {
    const segments = new URL(chapter.bookUrl).pathname.split('/').filter(Boolean);
    return decodeURIComponent(segments[segments.length - 2] || '');
  } catch (error) {
    return chapter.bookUrl || '';
  }
}

function blockText(block) {
  if (block.tx) return block.tx;
  if (block.inl) return block.inl.map(node => node.v).join('');
  if (block.k === 'img') return block.src || '';
  return '';
}

function fingerprint(block) {
  const text = blockText(block).replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha1').update(block.k + '|' + text).digest('hex').slice(0, 12);
}

function bagOf(chapter) {
  const bag = new Map();
  for (const block of chapter.blocks) {
    const key = fingerprint(block);
    bag.set(key, (bag.get(key) || 0) + 1);
  }
  return bag;
}

function diffBags(oldBag, newBag) {
  let added = 0;
  let removed = 0;
  for (const [key, count] of newBag) {
    const before = oldBag.get(key) || 0;
    if (count > before) added += count - before;
  }
  for (const [key, count] of oldBag) {
    const after = newBag.get(key) || 0;
    if (count > after) removed += count - after;
  }
  return { added, removed };
}

const kindCount = chapter => {
  const counts = {};
  for (const block of chapter.blocks) counts[block.k] = (counts[block.k] || 0) + 1;
  return counts;
};

/** Anchor ids are what highlights, notes and learning slices point at. */
function anchorsOf(chapter) {
  const set = new Set();
  for (const block of chapter.blocks) if (block.an) set.add(block.an);
  return set;
}

function anchorDelta(before, after) {
  const oldAnchors = anchorsOf(before);
  const newAnchors = anchorsOf(after);
  const removed = [];
  for (const anchor of oldAnchors) if (!newAnchors.has(anchor)) removed.push(anchor);
  let added = 0;
  for (const anchor of newAnchors) if (!oldAnchors.has(anchor)) added += 1;
  return { added: added, removed: removed };
}

const oldByDir = new Map(oldBook.chapters.map(chapter => [dirOf(chapter), chapter]));

console.log('old: ' + oldBook.fetchedAt + '  chapters=' + oldBook.chapters.length);
console.log('new: ' + newBook.fetchedAt + '  chapters=' + newBook.chapters.length);
console.log('');
console.log('num  blocks        chars            images   text-changed        title');
console.log('---  ------------  ---------------  -------  ------------------  -----');

let totalAdded = 0;
let totalRemoved = 0;
let changedChapters = 0;

for (const chapter of newBook.chapters) {
  const dir = dirOf(chapter);
  const before = oldByDir.get(dir);
  if (!before) {
    console.log(chapter.num + '  NEW ' + String(chapter.blocks.length).padStart(6) + '  ' + String(chapter.chars).padStart(15)
      + '  ' + String(kindCount(chapter).img || 0).padStart(7) + '  ' + '—'.padStart(18) + '  ' + chapter.title.slice(0, 34));
    continue;
  }
  const delta = diffBags(bagOf(before), bagOf(chapter));
  const anchors = anchorDelta(before, chapter);
  totalAdded += delta.added;
  totalRemoved += delta.removed;
  const blocksChanged = before.blocks.length !== chapter.blocks.length;
  const textChanged = delta.added > 0 || delta.removed > 0;
  if (textChanged || blocksChanged) changedChapters += 1;
  const anchorNote = (anchors.added || anchors.removed.length)
    ? ' anchors +' + anchors.added + '/-' + anchors.removed.length
    : '';
  const marker = (textChanged ? ('+' + delta.added + '/-' + delta.removed) : (blocksChanged ? 'length only' : 'identical')) + anchorNote;
  console.log(
    chapter.num + '  ' +
    String(before.blocks.length).padStart(5) + '→' + String(chapter.blocks.length).padEnd(6) + ' ' +
    String(before.chars).padStart(7) + '→' + String(chapter.chars).padEnd(8) + ' ' +
    String(kindCount(before).img || 0).padStart(3) + '→' + String(kindCount(chapter).img || 0).padEnd(4) + ' ' +
    marker.slice(0, 34).padEnd(36) + '  ' + chapter.title.slice(0, 30),
  );
  if (anchors.removed.length) {
    console.log('       lost anchors: ' + anchors.removed.slice(0, 8).join(', ') + (anchors.removed.length > 8 ? ' …' : ''));
  }
}

console.log('');
console.log('changed existing chapters: ' + changedChapters);
console.log('blocks added=' + totalAdded + ' removed=' + totalRemoved);

const totals = book => ({
  chapters: book.chapters.length,
  blocks: book.chapters.reduce((sum, chapter) => sum + chapter.blocks.length, 0),
  chars: book.chapters.reduce((sum, chapter) => sum + chapter.chars, 0),
  images: book.chapters.reduce((sum, chapter) => sum + chapter.blocks.filter(block => block.k === 'img').length, 0),
});
const a = totals(oldBook);
const b = totals(newBook);
console.log('');
console.log('totals  chapters ' + a.chapters + '→' + b.chapters + '   blocks ' + a.blocks + '→' + b.blocks
  + '   images ' + a.images + '→' + b.images + '   chars ' + a.chars + '→' + b.chars);

/* optional: node tools/diff-book.mjs --samples 11 [count] */
if (flags.samples) {
  const wanted = flags.samples;
  const limit = Number(flags.sampleLimit || 6);
  const chapter = newBook.chapters.find(item => item.num === wanted);
  const before = chapter ? oldByDir.get(dirOf(chapter)) : null;
  if (chapter && before) {
    console.log('');
    console.log('--- changed blocks in chapter ' + wanted + ' (first ' + limit + ') ---');
    let shown = 0;
    const length = Math.min(before.blocks.length, chapter.blocks.length);
    for (let index = 0; index < length && shown < limit; index += 1) {
      const oldBlock = before.blocks[index];
      const newBlock = chapter.blocks[index];
      if (fingerprint(oldBlock) === fingerprint(newBlock)) continue;
      shown += 1;
      const trim = text => {
        const flat = String(text || '').replace(/\s+/g, ' ').trim();
        return flat.length > 110 ? flat.slice(0, 110) + '…' : flat;
      };
      console.log('  #' + index + ' [' + oldBlock.k + ']');
      console.log('    old: ' + trim(blockText(oldBlock)));
      console.log('    new: ' + trim(blockText(newBlock)));
    }
  }
}


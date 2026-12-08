/**
 * Compares the live course bookshelf with the local snapshot.
 *
 * Step 1 (this script): chapter list — count, dir names, titles, badges, meta.
 * No writes; it only reads the site and content/book.json + content/course.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://linbol.top/videobook/';

function decodeDir(href) {
  try {
    const url = new URL(href, SITE);
    const segments = url.pathname.split('/').filter(Boolean);
    return decodeURIComponent(segments[segments.length - 2] || '');
  } catch (error) {
    return href;
  }
}

function cardNumber(dir) {
  const match = /\[(\d+)-Raw/.exec(dir);
  return match ? match[1] : '??';
}

function cardTitle(dir) {
  return dir.replace(/\s*\[\d+-Raw.*$/, '').trim();
}

const response = await fetch(SITE, { headers: { 'user-agent': 'dsh-videobook-reader/1.1' } });
if (!response.ok) throw new Error('index fetch failed: HTTP ' + response.status);
const html = await response.text();

const chapters = [];
const anchorRe = /<a\s[^>]*href="([^"]*book\.html)"[^>]*>([\s\S]*?)<\/a>/g;
let match = null;
while ((match = anchorRe.exec(html))) {
  const href = match[1];
  const body = match[2];
  const dir = decodeDir(href);
  const heading = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(body);
  const meta = /class="meta"[^>]*>([\s\S]*?)</.exec(body);
  chapters.push({
    num: cardNumber(dir),
    dir: dir,
    title: (heading ? heading[1] : cardTitle(dir)).replace(/<[^>]+>/g, '').trim(),
    meta: (meta ? meta[1] : '').replace(/<[^>]+>/g, '').trim(),
  });
}

const dedup = new Map();
for (const chapter of chapters) dedup.set(chapter.dir, chapter);
const live = Array.from(dedup.values()).sort((a, b) => a.num.localeCompare(b.num));

const book = JSON.parse(fs.readFileSync(path.join(root, 'content/book.json'), 'utf8'));
const local = book.chapters.map(chapter => {
  const dir = decodeDir(chapter.bookUrl);
  return { num: chapter.num, dir: dir, title: chapter.title, blocks: chapter.blocks.length, chars: chapter.chars };
});

console.log('live chapters:  ' + live.length);
console.log('local chapters: ' + local.length + '  (fetchedAt=' + book.fetchedAt + ')');
console.log('');

const localByDir = new Map(local.map(item => [item.dir, item]));
const liveByDir = new Map(live.map(item => [item.dir, item]));

console.log('num  live-title'.padEnd(46) + 'status');
for (const chapter of live) {
  const mine = localByDir.get(chapter.dir);
  let status = 'MATCH';
  if (!mine) status = 'NEW (not in snapshot)';
  else if (mine.title !== chapter.title) status = 'TITLE CHANGED: ' + mine.title;
  console.log(chapter.num + '  ' + chapter.title.slice(0, 40).padEnd(44) + status);
}

const removed = local.filter(item => !liveByDir.has(item.dir));
if (removed.length) {
  console.log('');
  console.log('removed locally:');
  for (const chapter of removed) console.log('  ' + chapter.num + '  ' + chapter.title);
}

const added = live.filter(item => !localByDir.has(item.dir));
console.log('');
console.log(added.length ? '=> site has ' + added.length + ' new chapter(s)' : '=> chapter list unchanged (same dirs)');

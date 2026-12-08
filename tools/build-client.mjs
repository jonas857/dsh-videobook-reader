/**
 * Builds plugin/client.js from tools/client.template.js + content/book.json.
 *
 * The book content is embedded in the Client half so the reader renders instantly
 * and full-text search stays local. Article screenshots stay remote (absolute
 * URLs from the course site) because each one is several hundred kilobytes.
 *
 * Run: node tools/build-client.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bookPath = path.join(root, 'content', 'book.json');
const mermaidPath = path.join(root, 'src', 'mermaid.mjs');
const templatePath = path.join(here, 'client.template.js');
const outPath = path.join(root, 'plugin', 'client.js');
const PLACEHOLDER = '/*__COURSE_JSON__*/ { chapters: [] }';
const MERMAID_PLACEHOLDER = '/*__MERMAID_LITE__*/';
const SLICES_PLACEHOLDER = '/*__SLICES_JSON__*/ {}';

const raw = JSON.parse(fs.readFileSync(bookPath, 'utf8'));

const chapters = (raw.chapters || [])
  .slice()
  .sort((a, b) => a.order - b.order)
  .map(chapter => ({
    id: chapter.id,
    order: chapter.order,
    num: chapter.num,
    title: chapter.title,
    meta: chapter.meta || '',
    badge: chapter.badge || 'b0',
    bookUrl: chapter.bookUrl,
    heading: chapter.heading || chapter.title,
    chars: chapter.chars || 0,
    sections: chapter.sections || [],
    blocks: chapter.blocks || [],
  }))
  .filter(chapter => chapter.blocks.length > 0);

if (chapters.length === 0) {
  throw new Error('content/book.json has no usable chapters');
}

const course = {
  source: raw.source || 'https://linbol.top/videobook/',
  fetchedAt: raw.fetchedAt || '',
  chapters: chapters,
};

let json = JSON.stringify(course);
json = json.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
// Escape "</" so the payload can never terminate a surrounding script tag.
json = json.replace(/<\//g, '<\\/');

// Reading slices + quizzes (content/slices/chNN.json), keyed by chapter id.
const slices = {};
const slicesDir = path.join(root, 'content', 'slices');
const numToId = {};
for (const chapter of chapters) numToId[chapter.num] = chapter.id;
if (fs.existsSync(slicesDir)) {
  for (const file of fs.readdirSync(slicesDir)) {
    if (!/^ch\d+\.json$/.test(file)) continue;
    try {
      const pack = JSON.parse(fs.readFileSync(path.join(slicesDir, file), 'utf8'));
      const id = numToId[pack.chapter];
      if (!id || !Array.isArray(pack.slices) || !pack.slices.length) continue;
      slices[id] = { title: pack.title || '', slices: pack.slices };
    } catch (error) {
      console.warn('skip invalid slice file ' + file + ': ' + error.message);
    }
  }
}
let slicesJson = JSON.stringify(slices);
slicesJson = slicesJson.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029').replace(/<\//g, '<\\/');

const template = fs.readFileSync(templatePath, 'utf8');
if (template.indexOf(PLACEHOLDER) < 0) {
  throw new Error('template placeholder not found');
}
if (template.indexOf(MERMAID_PLACEHOLDER) < 0) {
  throw new Error('mermaid placeholder not found');
}

// Inline src/mermaid.mjs as plain factory-scope functions.
let mermaidSource = fs.readFileSync(mermaidPath, 'utf8');
mermaidSource = mermaidSource.replace(/^export\s+(function|const|let|class)\s/gm, '$1 ');
if (/^export\s/m.test(mermaidSource)) {
  throw new Error('src/mermaid.mjs still has module syntax the inliner does not handle');
}
mermaidSource = mermaidSource
  .split('\n')
  .map(line => (line.trim() ? '    ' + line : line))
  .join('\n');

if (template.indexOf(SLICES_PLACEHOLDER) < 0) {
  throw new Error('slices placeholder not found');
}

const built = template
  .replace(PLACEHOLDER, json)
  .replace(MERMAID_PLACEHOLDER, mermaidSource)
  .replace(SLICES_PLACEHOLDER, slicesJson);

fs.writeFileSync(outPath, built, 'utf8');

const blocks = chapters.reduce((total, chapter) => total + chapter.blocks.length, 0);
const images = chapters.reduce((total, chapter) => total + chapter.blocks.filter(block => block.k === 'img').length, 0);
const chars = chapters.reduce((total, chapter) => total + chapter.chars, 0);
console.log('built ' + outPath);
console.log('chapters=' + chapters.length + ' blocks=' + blocks + ' images=' + images + ' chars=' + chars);
console.log('client.js bytes=' + Buffer.byteLength(built, 'utf8') + ' course json bytes=' + Buffer.byteLength(json, 'utf8'));
console.log('slice packs=' + Object.keys(slices).length + ' slices=' + Object.values(slices).reduce((n, p) => n + p.slices.length, 0));

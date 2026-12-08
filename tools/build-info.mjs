/**
 * Writes BUILD-INFO.json into a staged distribution directory.
 *
 * Counts come from content/book.json + content/slices, i.e. from the same data
 * the client build embeds, so a classmate (or future us) can tell which course
 * snapshot a zip was built from. Kept as Node code instead of PowerShell
 * because Windows PowerShell 5.1's ConvertFrom-Json chokes on book.json.
 *
 * Usage: node tools/build-info.mjs <staged-package-dir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const stage = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (!stage) throw new Error('usage: node tools/build-info.mjs <staged-package-dir>');

const stageManifest = JSON.parse(fs.readFileSync(path.join(stage, 'plugin', 'package.json'), 'utf8'));
const book = JSON.parse(fs.readFileSync(path.join(root, 'content', 'book.json'), 'utf8'));

let chapters = 0;
let blocks = 0;
let images = 0;
let mermaidDiagrams = 0;
for (const chapter of book.chapters || []) {
  chapters += 1;
  for (const block of chapter.blocks || []) {
    blocks += 1;
    if (block.k === 'img') images += 1;
    // Same detection rule as tools/mermaid-test.mjs.
    if (block.k === 'pre' && /^(graph|flowchart)\s/.test(String(block.tx || '').trim())) mermaidDiagrams += 1;
  }
}

let slices = 0;
const slicesDir = path.join(root, 'content', 'slices');
if (fs.existsSync(slicesDir)) {
  for (const file of fs.readdirSync(slicesDir)) {
    if (!/^ch\d+\.json$/.test(file)) continue;
    try {
      const pack = JSON.parse(fs.readFileSync(path.join(slicesDir, file), 'utf8'));
      slices += (pack.slices || []).length;
    } catch (error) {
      console.warn('skip invalid slice file ' + file + ': ' + error.message);
    }
  }
}

const info = {
  name: stageManifest.name,
  version: stageManifest.version,
  builtAt: new Date().toISOString(),
  source: book.source || '',
  contentFetchedAt: book.fetchedAt || '',
  chapters,
  blocks,
  images,
  mermaidDiagrams,
  slices,
  clientJsBytes: fs.statSync(path.join(stage, 'plugin', 'client.js')).size,
};

fs.writeFileSync(path.join(stage, 'BUILD-INFO.json'), JSON.stringify(info, null, 2) + '\n', 'utf8');
console.log('BUILD-INFO ' + JSON.stringify(info));

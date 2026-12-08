/**
 * Exercises the mermaid-lite renderer against every diagram in the book:
 * parsing, layout invariants, and a rough ASCII sketch for eyeballing.
 *
 * Run: node tools/mermaid-test.mjs [--sketch N]
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderMermaid, parseMermaid } from '../src/mermaid.mjs';

const args = process.argv.slice(2);
const sketchFlag = args.indexOf('--sketch');
const sketchValue = sketchFlag >= 0 ? args[sketchFlag + 1] : null;
const bookArg = args.find(arg => !arg.startsWith('--') && arg !== sketchValue);
const bookFile = bookArg || path.join('content', 'book.json');
const book = JSON.parse(fs.readFileSync(new URL('../' + bookFile.replace(/\\/g, '/'), import.meta.url), 'utf8'));
console.log('book: ' + bookFile + '  chapters=' + book.chapters.length);
const diagrams = [];
for (const chapter of book.chapters) {
  for (const block of chapter.blocks) {
    if (block.k !== 'pre') continue;
    const text = String(block.tx || '').trim();
    if (/^(graph|flowchart)\s/.test(text)) diagrams.push({ chapter: chapter.num, text });
  }
}

const problems = [];
let index = 0;
const sizes = [];
for (const diagram of diagrams) {
  index += 1;
  const label = '#' + index + ' (ch' + diagram.chapter + ')';
  let graph = null;
  let layout = null;
  try {
    graph = parseMermaid(diagram.text);
    layout = graph ? renderMermaid(diagram.text) : null;
  } catch (error) {
    problems.push(label + ' threw: ' + (error && error.message));
    continue;
  }
  if (!graph) { problems.push(label + ' parsed to null'); continue; }
  if (!layout) { problems.push(label + ' laid out to null'); continue; }

  const parsedNodes = graph.nodes.size;
  const parsedEdges = graph.edges.length;
  if (parsedNodes === 0) problems.push(label + ' has no nodes');
  if (layout.nodes.length !== parsedNodes) problems.push(label + ' node count mismatch ' + layout.nodes.length + '/' + parsedNodes);
  if (layout.edges.length !== parsedEdges) problems.push(label + ' edge count mismatch ' + layout.edges.length + '/' + parsedEdges);

  const finite = value => typeof value === 'number' && Number.isFinite(value);
  if (!finite(layout.width) || layout.width <= 0 || layout.width > 5000) problems.push(label + ' bad width ' + layout.width);
  if (!finite(layout.height) || layout.height <= 0 || layout.height > 5000) problems.push(label + ' bad height ' + layout.height);

  for (const node of layout.nodes) {
    if (![node.x, node.y, node.w, node.h].every(finite)) problems.push(label + ' node ' + node.id + ' has non-finite geometry');
    if (node.w <= 0 || node.h <= 0) problems.push(label + ' node ' + node.id + ' has empty size');
    if (node.x < -1 || node.y < -1 || node.x + node.w > layout.width + 1 || node.y + node.h > layout.height + 1) {
      problems.push(label + ' node ' + node.id + ' outside canvas');
    }
    if (!node.lines.length || !node.lines.join('').trim()) problems.push(label + ' node ' + node.id + ' has no text');
  }
  for (const edge of layout.edges) {
    if (typeof edge.d !== 'string' || edge.d.indexOf('M ') !== 0) problems.push(label + ' edge path malformed');
    if (/NaN|Infinity/.test(edge.d)) problems.push(label + ' edge path has NaN');
    if (!finite(edge.lx) || !finite(edge.ly)) problems.push(label + ' edge label position bad');
  }

  // overlapping nodes inside the same rank would mean a layout bug
  for (let a = 0; a < layout.nodes.length; a += 1) {
    for (let b = a + 1; b < layout.nodes.length; b += 1) {
      const first = layout.nodes[a];
      const second = layout.nodes[b];
      const overlapX = Math.min(first.x + first.w, second.x + second.w) - Math.max(first.x, second.x);
      const overlapY = Math.min(first.y + first.h, second.y + second.h) - Math.max(first.y, second.y);
      if (overlapX > 2 && overlapY > 2) problems.push(label + ' nodes overlap: ' + first.id + ' / ' + second.id);
    }
  }

  sizes.push({ label: label, dir: layout.dir, nodes: parsedNodes, edges: parsedEdges, w: layout.width, h: layout.height });
}

console.log('diagrams: ' + diagrams.length);
console.log('problems: ' + problems.length);
problems.slice(0, 25).forEach(line => console.log('  ✗ ' + line));

const byDir = {};
for (const size of sizes) byDir[size.dir] = (byDir[size.dir] || 0) + 1;
console.log('by dir: ' + JSON.stringify(byDir));
const widest = sizes.slice().sort((a, b) => b.h - a.h).slice(0, 5);
console.log('tallest: ' + widest.map(s => s.label + ' ' + s.w + 'x' + s.h + ' (' + s.nodes + 'n/' + s.edges + 'e)').join(', '));

const sketchIndex = process.argv.indexOf('--sketch');
if (sketchIndex >= 0) {
  const wanted = Number(process.argv[sketchIndex + 1] || 1);
  const target = diagrams[wanted - 1];
  if (target) {
    const layout = renderMermaid(target.text);
    console.log('--- sketch #' + wanted + ' (' + layout.width + 'x' + layout.height + ') ---');
    for (const node of layout.nodes) {
      console.log('  ' + node.id.padEnd(4) + ' ' + node.shape.padEnd(9) + ' x=' + String(node.x).padStart(4) + ' y=' + String(node.y).padStart(4)
        + ' ' + node.w + 'x' + node.h + '  ' + node.lines.join(' / '));
    }
    for (const edge of layout.edges) {
      console.log('  edge ' + (edge.dotted ? 'dotted ' : '') + (edge.arrow ? 'arrow' : 'open  ') + ' ' + (edge.label || ''));
    }
  }
}

process.exit(problems.length ? 1 : 0);

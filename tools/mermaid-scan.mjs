/** Inventory the Mermaid syntax actually used by the course book. */
import fs from 'node:fs';

const book = JSON.parse(fs.readFileSync(new URL('../content/book.json', import.meta.url), 'utf8'));
const blocks = [];
for (const chapter of book.chapters) {
  for (const block of chapter.blocks) {
    if (block.k === 'pre' && /^(graph|flowchart)\s/.test(String(block.tx || '').trim())) {
      blocks.push(String(block.tx).trim());
    }
  }
}

const features = {
  total: blocks.length,
  subgraph: 0,
  end: 0,
  dottedEdge: 0,
  thickEdge: 0,
  labelPipe: 0,
  labelDash: 0,
  amp: 0,
  classDef: 0,
  styleLine: 0,
  circleShape: 0,
  hexagonShape: 0,
  stadiumShape: 0,
  diamondShape: 0,
  parenShape: 0,
  bareNode: 0,
  dir: {},
};

for (const text of blocks) {
  const count = re => (text.match(re) || []).length;
  features.subgraph += count(/^subgraph\b/gm);
  features.end += count(/^end\s*$/gm);
  features.dottedEdge += count(/-\.->|-\.[^\n]*\.->/g) > 0 ? 1 : 0;
  features.thickEdge += count(/==>/g) > 0 ? 1 : 0;
  features.labelPipe += count(/-->\|/g) > 0 ? 1 : 0;
  features.labelDash += count(/--\s+[^-\n][^\n]*?\s+-->/g) > 0 ? 1 : 0;
  features.amp += count(/\s&\s/g) > 0 ? 1 : 0;
  features.classDef += count(/classDef/g) > 0 ? 1 : 0;
  features.styleLine += count(/^\s*style\s/gm) > 0 ? 1 : 0;
  features.circleShape += count(/\(\("/g) > 0 ? 1 : 0;
  features.hexagonShape += count(/\{\{/g) > 0 ? 1 : 0;
  features.stadiumShape += count(/\[\(/g) > 0 ? 1 : 0;
  features.diamondShape += count(/\{"/g) > 0 ? 1 : 0;
  features.parenShape += count(/\([^()\n]*\)/g) > 0 ? 1 : 0;
  features.bareNode += count(/^\s*[A-Za-z0-9_]+\s*-->/gm) > 0 ? 1 : 0;
  const dirMatch = /^(?:graph|flowchart)\s+(\w+)/m.exec(text);
  if (dirMatch) features.dir[dirMatch[1]] = (features.dir[dirMatch[1]] || 0) + 1;
}

console.log(JSON.stringify(features, null, 2));
console.log('max lines in one diagram:', Math.max(...blocks.map(text => text.split('\n').length)));

const longest = blocks.slice().sort((a, b) => b.length - a.length)[0];
console.log('--- longest diagram (first 1400 chars) ---');
console.log(longest.slice(0, 1400));

const withSubgraph = blocks.filter(text => /^subgraph\b/m.test(text));
console.log('--- one subgraph sample ---');
console.log(withSubgraph.length ? withSubgraph[0].slice(0, 900) : '(none)');

const oddShapes = blocks.filter(text => /\(\(|\{\{|\[\(/.test(text));
console.log('--- shapes beyond rect/diamond:', oddShapes.length);
if (oddShapes.length) console.log(oddShapes[0].slice(0, 700));

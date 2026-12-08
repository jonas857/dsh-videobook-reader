/**
 * mermaid-lite — a small subset renderer for the `graph TD/LR/BT` flowcharts the
 * course book embeds. It parses, lays out and returns plain geometry so the
 * Client half can draw SVG elements with React.
 *
 * Supported subset (measured against the book: 77 diagrams):
 *   graph/flowchart TD|TB|BT|LR|RL
 *   nodes:  A[text]  A["text"]  A(text)  A((text))  A{text}  A[(text)]
 *   edges:  A --> B   A -->|label| B   A -- label --> B   A -.-> B   A -. label .-> B   A --- B
 *   subgraph NAME["title"] ... end
 *   style ID fill:#rrggbb,stroke:#rrggbb,color:#rrggbb
 *
 * Everything else is ignored rather than thrown, and callers fall back to the
 * source code block when this module returns null.
 */

const FONT_SIZE = 12.5;
const LINE_HEIGHT = 18;
const MAX_TEXT_WIDTH = 232;
const PAD_X = 18;
const PAD_Y = 17;
const MIN_W = 96;
const MIN_H = 46;
const RANK_GAP_Y = 58;
const RANK_GAP_X = 66;
const NODE_GAP = 26;

export function isMermaid(text) {
  return /^\s*(graph|flowchart)\s+(TD|TB|BT|LR|RL)\b/i.test(String(text || ''));
}

/* ------------------------------------------------------------------ parse */

function charWidth(ch, fontSize) {
  const code = ch.codePointAt(0);
  if (code >= 0x2e80) return fontSize; // CJK and CJK punctuation
  if (code >= 0x1100 && code <= 0x11ff) return fontSize;
  if (code === 0x20) return fontSize * 0.32;
  if (/[A-Z0-9]/.test(ch)) return fontSize * 0.62;
  return fontSize * 0.55;
}

function textWidth(text, fontSize) {
  let width = 0;
  for (const ch of text) width += charWidth(ch, fontSize);
  return width;
}

function wrapLabel(label, fontSize, maxWidth) {
  const segments = String(label == null ? '' : label).split(/<br\s*\/?>/i);
  const lines = [];
  for (const segment of segments) {
    const text = segment.replace(/\s+/g, ' ').trim();
    if (!text) { lines.push(''); continue; }
    let line = '';
    let width = 0;
    for (const ch of text) {
      const w = charWidth(ch, fontSize);
      if (width + w > maxWidth && line) {
        lines.push(line);
        line = ch;
        width = w;
      } else {
        line += ch;
        width += w;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

function stripQuotes(text) {
  const value = String(text || '').trim();
  if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
    return value.slice(1, -1).replace(/&quot;/g, '"');
  }
  return value;
}

const SHAPES = [
  { re: /^\[\((.*)\)\]$/, shape: 'stadium' },
  { re: /^\(\((.*)\)\)$/, shape: 'circle' },
  { re: /^\[\[(.*)\]\]$/, shape: 'subroutine' },
  { re: /^\[(.*)\]$/, shape: 'rect' },
  { re: /^\((.*)\)$/, shape: 'round' },
  { re: /^\{(.*)\}$/, shape: 'diamond' },
];

function parseNodeExpr(expr) {
  const text = String(expr || '').trim();
  if (!text) return null;
  const match = /^([A-Za-z0-9_]+)\s*([\s\S]*)$/.exec(text);
  if (!match) return null;
  const id = match[1];
  const rest = match[2].trim();
  if (!rest) return { id: id, shape: 'rect', label: id };
  for (const candidate of SHAPES) {
    const shaped = candidate.re.exec(rest);
    if (shaped) {
      return { id: id, shape: candidate.shape, label: stripQuotes(shaped[1]) };
    }
  }
  /* a bare `A some words` is not standard mermaid; keep the id only */
  return { id: id, shape: 'rect', label: id };
}

function parseStyle(value) {
  const style = {};
  const parts = String(value || '').split(',');
  for (const part of parts) {
    const pair = /^\s*(fill|stroke|color)\s*:\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))\s*$/.exec(part);
    if (pair) style[pair[1]] = pair[2];
  }
  return Object.keys(style).length ? style : null;
}

function normalizeEdges(line) {
  let text = line;
  text = text.replace(/-->\s*\|([^|]*)\|/g, (whole, label) => ' -->[L:' + label.trim() + '] ');
  text = text.replace(/--\s+([^->][^\n]*?)\s+-->/g, (whole, label) => ' -->[L:' + label.trim() + '] ');
  text = text.replace(/-\.\s*([^\n]*?)\s*\.->/g, (whole, label) => ' -.->[L:' + label.trim() + '] ');
  text = text.replace(/==>\s*\|([^|]*)\|/g, (whole, label) => ' ==> [L:' + label.trim() + '] ');
  return text;
}

const ARROW_RE = /\s*(-->\[L:([\s\S]*?)\]|==>\[L:([\s\S]*?)\]|-\.->\[L:([\s\S]*?)\]|-->|==>|-\.->|---|===)\s*/g;

export function parseMermaid(source) {
  const graph = {
    dir: 'TD',
    nodes: new Map(),
    nodeOrder: [],
    edges: [],
    subgraphs: new Map(),
    subgraphOrder: [],
  };
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  let currentSubgraph = null;

  const ensureNode = parsed => {
    if (!parsed) return null;
    let node = graph.nodes.get(parsed.id);
    if (!node) {
      node = { id: parsed.id, label: parsed.label, shape: parsed.shape, style: null, subgraph: currentSubgraph };
      graph.nodes.set(parsed.id, node);
      graph.nodeOrder.push(parsed.id);
    } else {
      if (parsed.label && parsed.label !== parsed.id) node.label = parsed.label;
      if (parsed.shape && parsed.shape !== 'rect') node.shape = parsed.shape;
      if (!node.subgraph && currentSubgraph) node.subgraph = currentSubgraph;
    }
    if (currentSubgraph) {
      const group = graph.subgraphs.get(currentSubgraph);
      if (group && group.members.indexOf(parsed.id) < 0) group.members.push(parsed.id);
    }
    return node;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line || line.startsWith('%%')) continue;

    const header = /^(graph|flowchart)\s+(\w+)/i.exec(line);
    if (header) {
      graph.dir = header[2].toUpperCase();
      continue;
    }

    const sub = /^subgraph\s+([A-Za-z0-9_]+)?\s*(?:\[\s*(?:"([^"]*)"|([^\]]*))\s*\])?\s*$/.exec(line);
    if (sub) {
      const id = sub[1] || 'sg' + graph.subgraphOrder.length;
      const title = stripQuotes(sub[2] !== undefined ? sub[2] : (sub[3] || id));
      graph.subgraphs.set(id, { id: id, title: title, members: [] });
      graph.subgraphOrder.push(id);
      currentSubgraph = id;
      continue;
    }
    if (/^end\s*$/.test(line)) { currentSubgraph = null; continue; }

    const style = /^style\s+([A-Za-z0-9_]+)\s+(.+)$/.exec(line);
    if (style) {
      const node = ensureNode({ id: style[1], shape: 'rect', label: style[1] });
      if (node) node.style = parseStyle(style[2]);
      continue;
    }
    if (/^(classDef|class|click|linkStyle|direction)\b/.test(line)) continue;

    const normalized = normalizeEdges(line);
    const parts = [];
    const arrows = [];
    let cursor = 0;
    ARROW_RE.lastIndex = 0;
    let match = ARROW_RE.exec(normalized);
    while (match) {
      const segment = normalized.slice(cursor, match.index);
      if (segment) parts.push(segment);
      const token = match[0].trim();
      let label = '';
      let dotted = false;
      let arrow = true;
      if (match[2] !== undefined) { label = match[2]; arrow = true; }
      else if (match[3] !== undefined) { label = match[3]; arrow = true; }
      else if (match[4] !== undefined) { label = match[4]; dotted = true; arrow = true; }
      else if (token === '-.->' || token.startsWith('-.->')) { dotted = true; arrow = true; }
      else if (token === '---' || token === '===') { arrow = false; }
      arrows.push({ label: label, dotted: dotted, arrow: arrow });
      cursor = match.index + match[0].length;
      match = ARROW_RE.exec(normalized);
    }
    const tail = normalized.slice(cursor);
    if (tail) parts.push(tail);

    const exprs = parts.map(parseNodeExpr).filter(Boolean);
    if (exprs.length === 0) continue;
    exprs.forEach(ensureNode);
    for (let k = 0; k < exprs.length - 1; k += 1) {
      const arrow = arrows[k] || { label: '', dotted: false, arrow: true };
      graph.edges.push({
        from: exprs[k].id,
        to: exprs[k + 1].id,
        label: arrow.label,
        dotted: arrow.dotted,
        arrow: arrow.arrow,
      });
    }
  }

  if (graph.nodes.size === 0) return null;
  return graph;
}

/* ----------------------------------------------------------------- layout */

/**
 * Ranking on a cyclic graph keeps growing every relaxation pass, which turns a
 * six-node agent loop into an 1800px tall diagram. Break the cycle first: mark
 * the DFS back edges, rank the remaining DAG, and let the back edges be drawn
 * as detours.
 */
function findBackEdges(graph) {
  const state = new Map();
  const back = new Set();
  const visit = id => {
    state.set(id, 1);
    for (const edge of graph.edges) {
      if (edge.from !== id) continue;
      if (edge.from === edge.to) { back.add(edge); continue; }
      const target = state.get(edge.to) || 0;
      if (target === 1) back.add(edge);
      else if (target === 0) visit(edge.to);
    }
    state.set(id, 2);
  };
  for (const id of graph.nodeOrder) {
    if (!state.get(id)) visit(id);
  }
  return back;
}

function assignRanks(graph) {
  const skip = findBackEdges(graph);
  const rank = new Map(graph.nodeOrder.map(id => [id, 0]));
  const passes = Math.min(graph.nodeOrder.length + 1, 32);
  for (let pass = 0; pass < passes; pass += 1) {
    let changed = false;
    for (const edge of graph.edges) {
      if (skip.has(edge)) continue;
      const next = rank.get(edge.from) + 1;
      if (next > rank.get(edge.to)) {
        rank.set(edge.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  let min = Infinity;
  rank.forEach(value => { if (value < min) min = value; });
  if (!Number.isFinite(min)) min = 0;
  rank.forEach((value, id) => rank.set(id, value - min));
  return rank;
}

function sizeNodes(graph) {
  const size = new Map();
  for (const id of graph.nodeOrder) {
    const node = graph.nodes.get(id);
    const lines = wrapLabel(node.label, FONT_SIZE, MAX_TEXT_WIDTH);
    let textW = 0;
    for (const line of lines) textW = Math.max(textW, textWidth(line, FONT_SIZE));
    let w = Math.max(MIN_W, textW + PAD_X * 2);
    let h = Math.max(MIN_H, lines.length * LINE_HEIGHT + PAD_Y * 2);
    if (node.shape === 'diamond') { w = Math.max(w * 1.3, MIN_W + 30); h = Math.max(h * 1.45, MIN_H + 26); }
    if (node.shape === 'circle') { const d = Math.max(w, h) + 6; w = d; h = d; }
    size.set(id, { w: Math.round(w), h: Math.round(h), lines: lines });
  }
  return size;
}

function orderWithinRanks(graph, rank, ranks) {
  const rows = new Map();
  for (const id of graph.nodeOrder) {
    const r = rank.get(id);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push(id);
  }
  const index = new Map();
  const reindex = () => {
    for (const [r, list] of rows) list.forEach((id, i) => index.set(id, i));
  };
  reindex();
  const predecessors = new Map(graph.nodeOrder.map(id => [id, []]));
  for (const edge of graph.edges) {
    if (edge.from !== edge.to && predecessors.has(edge.to)) predecessors.get(edge.to).push(edge.from);
  }
  for (let pass = 0; pass < 3; pass += 1) {
    for (let r = 1; r < ranks; r += 1) {
      const list = rows.get(r);
      if (!list || list.length < 2) continue;
      list.sort((a, b) => {
        const bary = id => {
          const preds = predecessors.get(id) || [];
          if (!preds.length) return index.get(id);
          let sum = 0;
          let count = 0;
          for (const p of preds) {
            const value = index.get(p);
            if (value === undefined) continue;
            sum += value;
            count += 1;
          }
          return count ? sum / count : index.get(id);
        };
        return bary(a) - bary(b);
      });
      reindex();
    }
  }
  return rows;
}

export function layoutMermaid(graph, options) {
  const opts = options || {};
  const fontSize = opts.fontSize || FONT_SIZE;
  const vertical = graph.dir === 'TD' || graph.dir === 'TB' || graph.dir === 'BT';
  const reversed = graph.dir === 'BT' || graph.dir === 'RL';

  let rank = assignRanks(graph);
  let maxRank = 0;
  rank.forEach(value => { if (value > maxRank) maxRank = value; });
  if (reversed) {
    const flipped = new Map();
    rank.forEach((value, id) => flipped.set(id, maxRank - value));
    rank = flipped;
  }
  const ranks = maxRank + 1;
  const size = sizeNodes(graph, fontSize);
  const rows = orderWithinRanks(graph, rank, ranks);

  const placed = new Map();
  const rankAxis = new Array(ranks).fill(0);
  const crossAxis = new Array(ranks).fill(0);

  for (let r = 0; r < ranks; r += 1) {
    const list = rows.get(r) || [];
    let cross = 0;
    let axis = 0;
    for (const id of list) {
      const box = size.get(id);
      cross += vertical ? box.w : box.h;
      axis = Math.max(axis, vertical ? box.h : box.w);
    }
    cross += NODE_GAP * Math.max(0, list.length - 1);
    crossAxis[r] = cross;
    rankAxis[r] = axis;
  }

  const maxCross = Math.max.apply(null, crossAxis.concat([0]));
  const rankOffset = new Array(ranks).fill(0);
  let acc = 0;
  for (let r = 0; r < ranks; r += 1) {
    rankOffset[r] = acc;
    acc += rankAxis[r] + (vertical ? RANK_GAP_Y : RANK_GAP_X);
  }

  for (let r = 0; r < ranks; r += 1) {
    const list = rows.get(r) || [];
    let cross = -crossAxis[r] / 2;
    for (const id of list) {
      const box = size.get(id);
      const x = vertical ? cross : rankOffset[r] + (rankAxis[r] - box.w) / 2;
      const y = vertical ? rankOffset[r] + (rankAxis[r] - box.h) / 2 : cross;
      placed.set(id, { id: id, x: x, y: y, w: box.w, h: box.h, lines: box.lines });
      cross += (vertical ? box.w : box.h) + NODE_GAP;
    }
  }

  /* edges */
  const edges = [];
  for (const edge of graph.edges) {
    const a = placed.get(edge.from);
    const b = placed.get(edge.to);
    if (!a || !b) continue;
    let d;
    let lx;
    let ly;
    if (vertical) {
      const sx = a.x + a.w / 2;
      const sy = a.y + a.h;
      const dx = b.x + b.w / 2;
      const dy = b.y;
      const forward = dy > sy + 6;
      if (forward) {
        const bend = Math.max(16, (dy - sy) * 0.42);
        d = 'M ' + sx + ' ' + sy + ' C ' + sx + ' ' + (sy + bend) + ', ' + dx + ' ' + (dy - bend) + ', ' + dx + ' ' + dy;
      } else {
        const side = Math.max(a.x + a.w, b.x + b.w) + 34;
        d = 'M ' + sx + ' ' + sy + ' C ' + side + ' ' + (sy + 26) + ', ' + side + ' ' + (dy - 26) + ', ' + dx + ' ' + dy;
      }
      lx = (sx + dx) / 2;
      ly = (sy + dy) / 2;
    } else {
      const sx = a.x + a.w;
      const sy = a.y + a.h / 2;
      const dx = b.x;
      const dy = b.y + b.h / 2;
      const forward = dx > sx + 6;
      if (forward) {
        const bend = Math.max(16, (dx - sx) * 0.42);
        d = 'M ' + sx + ' ' + sy + ' C ' + (sx + bend) + ' ' + sy + ', ' + (dx - bend) + ' ' + dy + ', ' + dx + ' ' + dy;
      } else {
        const side = Math.max(a.y + a.h, b.y + b.h) + 34;
        d = 'M ' + sx + ' ' + sy + ' C ' + (sx + 26) + ' ' + side + ', ' + (dx - 26) + ' ' + side + ', ' + dx + ' ' + dy;
      }
      lx = (sx + dx) / 2;
      ly = (sy + dy) / 2;
    }
    edges.push({
      d: d,
      dotted: edge.dotted,
      arrow: edge.arrow,
      label: edge.label,
      labelLines: edge.label ? wrapLabel(edge.label, fontSize - 0.5, 170) : [],
      lx: lx,
      ly: ly,
    });
  }

  /* subgraph frames */
  const groups = [];
  for (const id of graph.subgraphOrder) {
    const group = graph.subgraphs.get(id);
    const boxes = group.members.map(member => placed.get(member)).filter(Boolean);
    if (boxes.length === 0) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const box of boxes) {
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.w);
      maxY = Math.max(maxY, box.y + box.h);
    }
    groups.push({
      x: minX - 12,
      y: minY - 26,
      w: maxX - minX + 24,
      h: maxY - minY + 38,
      title: group.title,
    });
  }

  /* normalize to a positive canvas */
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const consider = (x, y, w, h) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  placed.forEach(box => consider(box.x, box.y, box.w, box.h));
  groups.forEach(group => consider(group.x, group.y, group.w, group.h));
  edges.forEach(edge => {
    if (!Number.isFinite(edge.lx) || !Number.isFinite(edge.ly)) return;
    consider(edge.lx - 40, edge.ly - 10, 80, 20);
  });
  if (!Number.isFinite(minX)) return null;

  const MARGIN = 10;
  const dx = MARGIN - minX;
  const dy = MARGIN - minY;
  placed.forEach(box => { box.x += dx; box.y += dy; });
  groups.forEach(group => { group.x += dx; group.y += dy; });
  edges.forEach(edge => { edge.lx += dx; edge.ly += dy; });

  /* rewrite the paths with the same translation */
  for (const edge of edges) {
    edge.d = edge.d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (whole, x, y) => {
      return (Number(x) + dx) + ' ' + (Number(y) + dy);
    });
  }

  return {
    width: Math.round(maxX - minX + MARGIN * 2),
    height: Math.round(maxY - minY + MARGIN * 2),
    dir: graph.dir,
    nodes: graph.nodeOrder.map(id => placed.get(id)).filter(Boolean).map(box => {
      const node = graph.nodes.get(box.id);
      return {
        id: box.id,
        shape: node.shape,
        style: node.style,
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: Math.round(box.w),
        h: Math.round(box.h),
        lines: box.lines,
      };
    }),
    edges: edges,
    groups: groups,
  };
}

export function renderMermaid(source) {
  const graph = parseMermaid(source);
  if (!graph) return null;
  return layoutMermaid(graph);
}

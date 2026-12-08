/**
 * Fetches every chapter's book.html from https://linbol.top/videobook/ and turns
 * the rendered article into structured blocks for the reader.
 *
 * Output: content/book.json
 *   { source, fetchedAt, chapters: [ { id, order, num, title, meta, badge, bookUrl,
 *                                      heading, chars, sections, blocks } ] }
 *
 * Block kinds: h1 h2 h3 p quote li pre img hr
 *   text blocks: { k, inl: Inline[], tx: string, an?: string }
 *   inline:      { s: 't'|'b'|'i'|'c'|'a', v: string, h?: string }
 *   pre :        { k:'pre', tx }
 *   img :        { k:'img', src, alt, cap?: Inline[] }
 *
 * Images stay remote (about 400 KB each); only their absolute URLs are stored.
 *
 * Run: node tools/fetch-course.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const coursePath = path.join(root, 'content', 'course.json');
const outPath = path.join(root, 'content', 'book.json');

const VOID = new Set(['img', 'br', 'hr', 'meta', 'link', 'input', 'source', 'area', 'base', 'col', 'embed', 'param', 'track', 'wbr', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon']);

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026',
  ldquo: '\u201c', rdquo: '\u201d', lsquo: '\u2018', rsquo: '\u2019',
  middot: '\u00b7', times: '\u00d7', copy: '\u00a9', reg: '\u00ae',
  deg: '\u00b0', plusmn: '\u00b1', laquo: '\u00ab', raquo: '\u00bb',
  bull: '\u2022', dagger: '\u2020', prime: '\u2032', Prime: '\u2033',
  rarr: '\u2192', larr: '\u2190', uarr: '\u2191', darr: '\u2193',
  harr: '\u2194', ne: '\u2260', le: '\u2264', ge: '\u2265', asymp: '\u2248',
};

function decodeEntities(input) {
  return String(input).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (Number.isFinite(code) && code > 0) {
        try { return String.fromCodePoint(code); } catch (error) { return whole; }
      }
      return whole;
    }
    const named = NAMED[body];
    return named === undefined ? whole : named;
  });
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function tokenize(html) {
  const tokens = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g;
  let last = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m.index > last) tokens.push({ t: 'text', v: html.slice(last, m.index) });
    if (m[0].startsWith('<!--')) {
      last = re.lastIndex;
      continue;
    }
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    let rawAttrs = m[3] || '';
    let self = false;
    if (rawAttrs.replace(/\s+$/, '').endsWith('/')) {
      self = true;
      rawAttrs = rawAttrs.replace(/\/\s*$/, '');
    }
    tokens.push({ t: closing ? 'close' : 'open', name, attrs: closing ? {} : parseAttrs(rawAttrs), self });
    last = re.lastIndex;
  }
  if (last < html.length) tokens.push({ t: 'text', v: html.slice(last) });
  return tokens;
}

function parseTree(html) {
  const rootNode = { name: '#root', attrs: {}, children: [] };
  const stack = [rootNode];
  const tokens = tokenize(html);
  for (const token of tokens) {
    const top = stack[stack.length - 1];
    if (token.t === 'text') {
      top.children.push({ name: '#text', text: token.v });
      continue;
    }
    if (token.t === 'open') {
      const node = { name: token.name, attrs: token.attrs, children: [] };
      top.children.push(node);
      if (!token.self && !VOID.has(token.name)) stack.push(node);
      continue;
    }
    // close: pop to the matching open tag when it is on the stack
    for (let i = stack.length - 1; i > 0; i -= 1) {
      if (stack[i].name === token.name) {
        stack.length = i;
        break;
      }
    }
  }
  return rootNode;
}

function collapse(text) {
  return text.replace(/\s+/g, ' ');
}

function inlineOf(node, style, out, href) {
  for (const child of node.children) {
    if (child.name === '#text') {
      const text = collapse(decodeEntities(child.text));
      if (!text) continue;
      const last = out[out.length - 1];
      if (last && last.s === style && (last.h || null) === (href || null)) last.v += text;
      else out.push(href ? { s: style, v: text, h: href } : { s: style, v: text });
      continue;
    }
    const name = child.name;
    if (name === 'br') {
      out.push({ s: 't', v: '\n' });
      continue;
    }
    if (name === 'img') continue;
    if (name === 'script' || name === 'style') continue;
    if (name === 'strong' || name === 'b') { inlineOf(child, 'b', out, href); continue; }
    if (name === 'em' || name === 'i') { inlineOf(child, 'i', out, href); continue; }
    if (name === 'code' || name === 'tt') { inlineOf(child, 'c', out, href); continue; }
    if (name === 'a') { inlineOf(child, 'a', out, child.attrs.href || ''); continue; }
    inlineOf(child, style, out, href);
  }
  return out;
}

function trimInline(inl) {
  const out = inl.slice();
  while (out.length && out[0].s === 't' && !out[0].v.trim()) out.shift();
  if (out.length && out[0].s !== 't') {
    /* keep */
  } else if (out.length) {
    out[0] = Object.assign({}, out[0], { v: out[0].v.replace(/^\s+/, '') });
  }
  while (out.length && out[out.length - 1].s === 't' && !out[out.length - 1].v.trim()) out.pop();
  if (out.length && out[out.length - 1].s === 't') {
    const lastIndex = out.length - 1;
    out[lastIndex] = Object.assign({}, out[lastIndex], { v: out[lastIndex].v.replace(/\s+$/, '') });
  }
  return out.filter(node => node.v !== '');
}

function plainOf(inl) {
  let text = '';
  for (const node of inl) text += node.v;
  return text;
}

function textOf(node) {
  let text = '';
  for (const child of node.children) {
    if (child.name === '#text') text += decodeEntities(child.text);
    else if (child.name === 'br') text += '\n';
    else text += textOf(child);
  }
  return text;
}

function collectBlocks(children, out, pageUrl) {
  for (let i = 0; i < children.length; i += 1) {
    const node = children[i];
    if (node.name === '#text') {
      const text = collapse(decodeEntities(node.text)).trim();
      if (text) out.push(makeText('p', [{ s: 't', v: text }]));
      continue;
    }
    const name = node.name;
    if (name === 'script' || name === 'style' || name === 'nav' || name === 'footer') continue;
    if (name === 'h1' || name === 'h2' || name === 'h3') {
      const inl = trimInline(inlineOf(node, 't', []));
      const block = makeText(name, inl);
      if (node.attrs.id) block.an = node.attrs.id;
      out.push(block);
      continue;
    }
    if (name === 'p') {
      const className = node.attrs.class || '';
      const inl = trimInline(inlineOf(node, 't', []));
      if (!plainOf(inl).trim()) continue;
      out.push(makeText(/video-caption/.test(className) ? 'cap' : 'p', inl));
      continue;
    }
    if (name === 'blockquote') {
      for (const child of node.children) {
        if (child.name === '#text') {
          const text = collapse(decodeEntities(child.text)).trim();
          if (text) out.push(makeText('quote', [{ s: 't', v: text }]));
        } else if (child.name === 'p') {
          const inl = trimInline(inlineOf(child, 't', []));
          if (plainOf(inl).trim()) out.push(makeText('quote', inl));
        } else {
          collectBlocks([child], out, pageUrl);
        }
      }
      continue;
    }
    if (name === 'ul' || name === 'ol') {
      const items = node.children.filter(child => child.name === 'li');
      items.forEach((li, index) => {
        const inl = trimInline(inlineOf(li, 't', []));
        if (!plainOf(inl).trim()) return;
        const block = makeText('li', inl);
        block.list = name === 'ul' ? 'u' : 'o';
        block.ord = index + 1;
        out.push(block);
      });
      continue;
    }
    if (name === 'pre') {
      const raw = textOf(node).replace(/\u00a0/g, ' ');
      const text = raw.replace(/^\n+/, '').replace(/\s+$/, '');
      if (text.trim()) out.push({ k: 'pre', tx: text });
      continue;
    }
    if (name === 'hr') {
      out.push({ k: 'hr' });
      continue;
    }
    if (name === 'img') {
      const src = node.attrs.src;
      if (!src) continue;
      let absolute;
      try { absolute = new URL(src, pageUrl).toString(); } catch (error) { absolute = src; }
      out.push({ k: 'img', src: absolute, alt: node.attrs.alt || '' });
      continue;
    }
    if (name === 'table') {
      continue; // the book uses no tables; skip defensively
    }
    collectBlocks(node.children || [], out, pageUrl);
  }
}

function makeText(kind, inl) {
  return { k: kind, inl: inl };
}

/** Fold a caption paragraph that follows an image into that image block. */
function mergeCaptions(blocks) {
  const out = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const next = blocks[i + 1];
    if (block.k === 'img' && next && next.k === 'cap') {
      block.cap = next.inl;
      i += 1;
    }
    out.push(block);
  }
  return out.filter(block => {
    if (block.k === 'hr') return true;
    if (block.k === 'img') return true;
    if (block.k === 'pre') return Boolean(block.tx && block.tx.trim());
    return Boolean(block.inl && plainOf(block.inl).trim());
  });
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'dsh-videobook-reader/1.0' } });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
  return response.text();
}

function extractArticle(html) {
  const match = /<article[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  if (!match) throw new Error('article not found');
  return match[1];
}

const SITE = 'https://linbol.top/videobook/';
const outArgIndex = process.argv.indexOf('--out');
const requestedOut = outArgIndex > 0 && process.argv[outArgIndex + 1]
  ? path.resolve(process.argv[outArgIndex + 1])
  : outPath;

/** "NN 标题 [NN-Raw/26生成式软件工程/NJU]" -> parts used by the reader. */
function decodeDir(href) {
  try {
    const url = new URL(href, SITE);
    const segments = url.pathname.split('/').filter(Boolean);
    return decodeURIComponent(segments[segments.length - 2] || '');
  } catch (error) {
    return href;
  }
}

function parseIndexCards(html) {
  const cards = [];
  const seen = new Set();
  const anchorRe = /<a\s([^>]*href="[^"]*book\.html"[^>]*)>([\s\S]*?)<\/a>/g;
  let match = null;
  while ((match = anchorRe.exec(html))) {
    const attrs = match[1];
    const body = match[2];
    const hrefMatch = /href="([^"]+)"/.exec(attrs);
    if (!hrefMatch) continue;
    const dir = decodeDir(hrefMatch[1]);
    if (seen.has(dir)) continue;
    seen.add(dir);
    const numMatch = /\[(\d+)-Raw/.exec(dir);
    const num = numMatch ? numMatch[1] : String(cards.length + 1).padStart(2, '0');
    const heading = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(body);
    const meta = /class="meta"[^>]*>([\s\S]*?)</.exec(body);
    const badgeMatch = /\b(b[0-3])\b/.exec(attrs);
    cards.push({
      id: 'ch' + num,
      order: Number(num),
      num: num,
      title: (heading ? heading[1] : dir.replace(/\s*\[\d+-Raw.*$/, '')).replace(/<[^>]+>/g, '').trim(),
      meta: (meta ? meta[1] : '').replace(/<[^>]+>/g, '').trim(),
      badge: badgeMatch ? badgeMatch[1] : 'b0',
      dir: dir,
      bookUrl: new URL(hrefMatch[1], SITE).toString(),
    });
  }
  cards.sort((a, b) => a.order - b.order);
  return cards;
}

/**
 * The bookshelf is the authority on which chapters exist. content/course.json
 * is only a fallback for when the site cannot be reached.
 */
async function loadChapterList() {
  try {
    const html = await fetchText(SITE);
    const cards = parseIndexCards(html);
    if (cards.length) return { source: SITE, chapters: cards, from: 'live index' };
    throw new Error('no cards parsed');
  } catch (error) {
    console.warn('index fetch failed (' + (error && error.message) + '), falling back to content/course.json');
    const local = JSON.parse(fs.readFileSync(coursePath, 'utf8'));
    return {
      source: local.source || SITE,
      from: 'content/course.json',
      chapters: local.chapters.map(chapter => ({
        id: chapter.id,
        order: chapter.order,
        num: chapter.num,
        title: chapter.title,
        meta: chapter.meta || '',
        badge: chapter.badge || 'b0',
        dir: chapter.dir || decodeDir(chapter.bookUrl),
        bookUrl: chapter.bookUrl,
      })),
    };
  }
}

const listed = await loadChapterList();
const chapters = [];
console.log('chapters from ' + listed.from + ': ' + listed.chapters.length);

for (const previous of listed.chapters) {
  const url = previous.bookUrl;
  process.stdout.write('fetch ' + previous.num + ' … ');
  const html = await fetchText(url);
  const article = extractArticle(html);
  const tree = parseTree(article);
  const blocks = [];
  collectBlocks(tree.children, blocks, url);
  const merged = mergeCaptions(blocks);

  const h1Block = merged.find(block => block.k === 'h1');
  const sections = [];
  let chars = 0;
  merged.forEach((block, index) => {
    if (block.k === 'h2' || block.k === 'h3') {
      sections.push({ level: block.k === 'h2' ? 2 : 3, tx: plainOf(block.inl), bi: index });
    }
    if (block.inl) chars += plainOf(block.inl).length;
  });

  const images = merged.filter(block => block.k === 'img').length;
  console.log('blocks=' + merged.length + ' sections=' + sections.length + ' images=' + images + ' chars=' + chars);

  chapters.push({
    id: previous.id,
    order: previous.order,
    num: previous.num,
    title: previous.title,
    meta: previous.meta || '',
    badge: previous.badge || 'b0',
    bookUrl: url,
    heading: h1Block ? plainOf(h1Block.inl) : previous.title,
    chars: chars,
    sections: sections,
    blocks: merged,
  });
}

const payload = {
  source: listed.source || 'https://linbol.top/videobook/',
  fetchedAt: new Date().toISOString(),
  chapters: chapters,
};

fs.writeFileSync(requestedOut, JSON.stringify(payload), 'utf8');

const totalBlocks = chapters.reduce((sum, chapter) => sum + chapter.blocks.length, 0);
const totalImages = chapters.reduce((sum, chapter) => sum + chapter.blocks.filter(block => block.k === 'img').length, 0);
const totalChars = chapters.reduce((sum, chapter) => sum + chapter.chars, 0);
console.log('---');
console.log('chapters=' + chapters.length + ' blocks=' + totalBlocks + ' images=' + totalImages + ' chars=' + totalChars);
console.log('wrote ' + requestedOut + ' (' + Buffer.byteLength(JSON.stringify(payload), 'utf8') + ' bytes)');
for (const chapter of chapters) {
  console.log(chapter.num + ' ' + chapter.heading + ' | blocks=' + chapter.blocks.length + ' sections=' + chapter.sections.length + ' chars=' + chapter.chars);
}


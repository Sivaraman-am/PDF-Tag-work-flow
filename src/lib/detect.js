import pdfjsLib from './pdfjs.js';
import { mul } from './pdfContent.js';

const { OPS } = pdfjsLib;
const GAP = 1.2; // gap (in font sizes) that starts a new table column
const LIST_RE = /^([•●▪◦‣\-–]|\d+[.)]|[a-zA-Z][.)])\s/;

export const TAG_TYPES = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'List', 'Table', 'Figure', 'TOCI', 'Artifact'];

/** Text -> headings, paragraphs, lists, tables. */
async function detectText(pg, p) {
  const tc = await pg.getTextContent();
  const items = tc.items
    .filter((i) => i.str && i.str.trim())
    .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, z: Math.hypot(i.transform[0], i.transform[1]) || i.height }));
  items.sort((a, b) => b.y - a.y || a.x - b.x);

  const rows = [];
  for (const it of items) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(r.y - it.y) < Math.max(it.z, r.z) * 0.4) { r.it.push(it); r.z = Math.max(r.z, it.z); }
    else rows.push({ y: it.y, z: it.z, it: [it] });
  }

  const lines = rows.map((r) => {
    r.it.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const it of r.it) {
      const c = cells[cells.length - 1];
      if (c && it.x - c.x1 <= r.z * GAP) {
        c.text += (it.x - c.x1 > r.z * 0.15 ? ' ' : '') + it.s;
        c.x1 = Math.max(c.x1, it.x + it.w);
      } else cells.push({ x0: it.x, x1: it.x + it.w, text: it.s });
    }
    cells.forEach((c) => { c.text = c.text.replace(/\s+/g, ' ').trim(); });
    return {
      text: cells.map((c) => c.text).join(' ').trim(), z: r.z, y: r.y, cells,
      x0: cells[0].x0, x1: Math.max(...cells.map((c) => c.x1)), y0: r.y - r.z * 0.25, y1: r.y + r.z * 0.9,
    };
  });

  const sizes = [];
  lines.forEach((l) => { for (let i = 0; i < Math.min(l.text.length, 200); i++) sizes.push(l.z); });
  sizes.sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] || 10;
  const big = [...new Set(lines.filter((l) => l.z > median * 1.15 && l.text.length < 120).map((l) => Math.round(l.z)))].sort((a, b) => b - a);

  for (const l of lines) {
    if (l.z > median * 1.15 && l.text.length < 120) l.type = 'H' + Math.min(big.indexOf(Math.round(l.z)) + 1, 3);
    else if (LIST_RE.test(l.text)) l.type = 'List';
    else if (l.cells.length >= 3) l.type = 'Table';
    else l.type = 'P';
  }

  // Identify a genuine TOC region conservatively: a contents heading followed by
  // lines ending in a page number, often with dot leaders. Limit the scan to the
  // opening pages to reduce false positives in ordinary prose and references.
  const tocHeading = lines.findIndex((l, i) => i < lines.length &&
    /^(table\s+of\s+contents|contents|目次)$/i.test(l.text.replace(/\s+/g, ' ').trim()));
  if (tocHeading >= 0 && p <= 10) {
    let matched = 0;
    for (let i = tocHeading + 1; i < lines.length; i++) {
      const l = lines[i];
      if (matched > 0 && l.z > lines[tocHeading].z * 1.35 && l.text.length < 100) break;
      const text = l.text.trim();
      const hasPage = /(?:\.{2,}|…{1,}|\s{2,})\s*(?:[ivxlcdm]+|\d{1,4})\s*$/i.test(text) ||
        /\S.{2,}\s+(?:[ivxlcdm]+|\d{1,4})\s*$/i.test(text);
      const looksLikeEntry = hasPage && text.length >= 3 && text.length <= 220 &&
        !/^(table\s+of\s+contents|contents)$/i.test(text);
      if (looksLikeEntry) { l.type = 'TOCI'; matched++; }
      else if (matched > 0 && text.length && !/^(continued|contents)$/i.test(text)) {
        // Permit small gaps, but stop when the contents sequence clearly ends.
        if (i - tocHeading > matched + 4) break;
      }
    }
    // Require at least two plausible entries; otherwise leave the page untouched.
    if (matched < 2) lines.forEach((l) => { if (l.type === 'TOCI') l.type = undefined; });
  }

  const tags = [];
  let cur = null;
  for (const l of lines) {
    const mergeable = ['P', 'List', 'Table'].includes(l.type);
    const close = cur && cur.last - l.y < Math.max(l.z, cur.z) * (l.type === 'P' ? 1.8 : 2.4);
    if (cur && cur.tag === l.type && mergeable && close && Math.abs(cur.z - l.z) < 1.5) {
      cur.lines.push(l);
      cur.text += (l.type === 'P' ? ' ' : '\n') + l.text;
      cur.x0 = Math.min(cur.x0, l.x0); cur.x1 = Math.max(cur.x1, l.x1); cur.y0 = l.y0; cur.last = l.y;
    } else {
      cur = { page: p, tag: l.type, text: l.text, x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, z: l.z, last: l.y, lines: [l], status: 'pending' };
      tags.push(cur);
    }
  }
  return tags;
}

/** Images -> Figure tags (position from the graphics state when the image is painted). */
async function detectImages(pg, p) {
  const list = await pg.getOperatorList();
  const imgOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const out = [], stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  list.fnArray.forEach((fn, i) => {
    const a = list.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = mul(a, ctm);
    else if (imgOps.has(fn)) {
      const xs = [], ys = [];
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        xs.push(ctm[0] * u + ctm[2] * v + ctm[4]);
        ys.push(ctm[1] * u + ctm[3] * v + ctm[5]);
      }
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (x1 - x0 < 10 || y1 - y0 < 10) return;
      out.push({ page: p, tag: 'Figure', text: 'Image', alt: '', x0, x1, y0, y1, z: 10, lines: [], status: 'pending' });
    }
  });
  return out;
}

export async function detectDocument(pdf, onProgress) {
  const all = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(p, pdf.numPages);
    const pg = await pdf.getPage(p);
    const tags = [...(await detectText(pg, p)), ...(await detectImages(pg, p))];
    // Capture PDF link annotation rectangles so export can create OBJR references.
    try {
      const annotations = await pg.getAnnotations({ intent: 'display' });
      for (const a of annotations) {
        if (a.subtype !== 'Link' || !Array.isArray(a.rect) || a.rect.length !== 4) continue;
        const [x0, y0, x1, y1] = a.rect;
        const link = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), url: a.url || null, dest: a.dest || null };
        const target = tags.find((t) => t.tag !== 'Figure' && link.x0 <= t.x1 + 4 && link.x1 >= t.x0 - 4 && link.y0 <= t.y1 + 4 && link.y1 >= t.y0 - 4);
        if (target) (target.linkRects ||= []).push(link);
      }
    } catch (e) { /* Annotation data is optional; text TOC tagging remains available. */ }
    tags.sort((a, b) => b.y1 - a.y1); // top of page first (single-column reading order)
    all.push(...tags);
  }
  all.forEach((t, i) => { t.id = i + 1; });
  return all;
}

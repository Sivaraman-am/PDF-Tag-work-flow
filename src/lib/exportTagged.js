import { PDFDocument, PDFName, PDFNumber, PDFString, PDFHexString, PDFArray, PDFNull, decodePDFRawStream } from 'pdf-lib';
import { retag, bytesToStr, strToBytes } from './pdfContent.js';

const inside = (t, x, y) => y >= t.y0 - 0.5 && y <= t.y1 + 0.5 && x >= t.x0 - 3 && x <= t.x1 + 3;

function rowAt(t, y) {
  const ls = t.lines || [];
  let i = ls.findIndex((l) => y >= l.y0 - 0.5 && y <= l.y1 + 0.5);
  if (i < 0) {
    i = 0;
    let best = Infinity;
    ls.forEach((l, j) => { const d = Math.abs(y - (l.y0 + l.y1) / 2); if (d < best) { best = d; i = j; } });
  }
  return i;
}

/** Which "slot" (list item / table cell) of a tag does this point belong to? */
function slotKey(t, x, y) {
  if (t.tag === 'List') return `${rowAt(t, y)},0`;
  if (t.tag === 'Table') {
    const r = rowAt(t, y);
    let c = 0;
    (t.lines[r]?.cells || []).forEach((cell, i) => { if (cell.x0 - 3 <= x) c = i; });
    return `${r},${c}`;
  }
  return '0,0';
}

const slotSort = (a, b) => { const [ar, ac] = a.split(',').map(Number), [br, bc] = b.split(',').map(Number); return ar - br || ac - bc; };

const rectsOverlap = (a, b) => {
  if (!Array.isArray(a) || a.length !== 4) return false;
  const ax0 = Math.min(a[0], a[2]), ax1 = Math.max(a[0], a[2]);
  const ay0 = Math.min(a[1], a[3]), ay1 = Math.max(a[1], a[3]);
  return Math.min(ax1, b.x1) >= Math.max(ax0, b.x0) - 4 &&
    Math.min(ay1, b.y1) >= Math.max(ay0, b.y0) - 4;
};

/**
 * opts: { lang, title, onlyAccepted }
 * Returns { bytes, stats }.
 */
export async function exportTaggedPdf(srcBytes, tags, opts = {}) {
  const doc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const ctx = doc.context, pages = doc.getPages();
  const active = tags.filter((t) => t.status !== 'skipped' && t.tag !== 'Artifact' && (!opts.onlyAccepted || t.status === 'accepted'));
  active.forEach((t) => { t._m = {}; });
  let mcidTotal = 0, artifacts = 0;

  // 1. Rewrite every page's content stream with marked-content operators.
  for (let p = 0; p < pages.length; p++) {
    const pg = pages[p], contents = pg.node.Contents();
    if (!contents) continue;
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => ctx.lookup(r)) : [contents];
    const src = streams.map((s) => bytesToStr(decodePDFRawStream(s).decode())).join('\n');
    const pt = active.filter((t) => t.page === p + 1);
    let n = 0;
    const res = retag(src, {
      findText: (x, y) => { const t = pt.find((q) => q.tag !== 'Figure' && inside(q, x, y)); return t && { t, key: slotKey(t, x, y) }; },
      findFigure: (x, y) => { const t = pt.find((q) => q.tag === 'Figure' && inside(q, x, y)); return t && { t, key: '0,0' }; },
      mcid: () => n++,
      record: (hit, id) => { (hit.t._m[hit.key] ||= []).push(id); },
      role: (hit) => {
        const { t, key } = hit;
        if (t.tag === 'List') return 'LBody';
        if (t.tag === 'Table') return key.startsWith('0,') && t.header !== false ? 'TH' : 'TD';
        return t.tag;
      },
    });
    mcidTotal += n; artifacts += res.artifacts;
    pg.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(strToBytes(res.text))));
    pg.node.set(PDFName.of('StructParents'), PDFNumber.of(p));
  }

  // Associate detected TOCI entries with existing PDF Link annotations.
  // Each annotation receives a unique StructParent key and an OBJR child in TOCI.
  const annotationParentEntries = [];
  let nextStructParent = pages.length;
  for (const t of active.filter((x) => x.tag === 'TOCI' && x.linkRects?.length)) {
    const pg = pages[t.page - 1];
    const annots = pg.node.Annots?.();
    if (!annots) continue;
    for (const annotRef of annots.asArray()) {
      const annot = ctx.lookup(annotRef);
      if (!annot || annot.get(PDFName.of('Subtype'))?.decodeText?.() !== 'Link') continue;
      const rect = annot.lookup(PDFName.of('Rect'));
      if (!rect || !rect.asArray) continue;
      const values = rect.asArray().map((v) => v.asNumber?.());
      if (values.length !== 4 || values.some((v) => !Number.isFinite(v))) continue;
      if (!t.linkRects.some((r) => rectsOverlap(values, r))) continue;
      const key = nextStructParent++;
      annot.set(PDFName.of('StructParent'), PDFNumber.of(key));
      (t._objrs ||= []).push(ctx.obj({ Type: 'OBJR', Obj: annotRef, Pg: pg.ref }));
      annotationParentEntries.push([key, null, t]);
    }
  }

  // 2. Build the structure tree.
  const docRef = ctx.nextRef(), rootRef = ctx.nextRef();
  const parentTree = pages.map(() => []);
  const build = (S, parent, make) => {
    const ref = ctx.nextRef();
    ctx.assign(ref, ctx.obj({ Type: 'StructElem', S, P: parent, ...make(ref) }));
    return ref;
  };
  const leaf = (S, parent, t, ids, extra = {}) => build(S, parent, (ref) => {
    ids.forEach((id) => { parentTree[t.page - 1][id] = ref; });
    if (t._objrs?.length) {
      const entry = annotationParentEntries.find((x) => x[2] === t);
      if (entry) entry[1] = ref;
    }
    return { Pg: pages[t.page - 1].ref, K: [...ids, ...(t._objrs || [])], ...extra };
  });

  const top = [];
  const tocItems = [];
  let tocRef = null;
  for (const t of active) {
    const keys = Object.keys(t._m).sort(slotSort);
    if (!keys.length) continue;
    if (t.tag === 'List') {
      top.push(build('L', docRef, (l) => ({ K: keys.map((k) => build('LI', l, (li) => ({ K: [leaf('LBody', li, t, t._m[k])] }))) })));
    } else if (t.tag === 'Table') {
      const rows = [...new Set(keys.map((k) => k.split(',')[0]))];
      const firstRow = rows[0];
      top.push(build('Table', docRef, (tb) => ({
        K: rows.map((r) => build('TR', tb, (tr) => ({
          K: keys.filter((k) => k.split(',')[0] === r).map((k) => {
            const th = r === firstRow && t.header !== false;
            return leaf(th ? 'TH' : 'TD', tr, t, t._m[k], th ? { A: ctx.obj({ O: 'Table', Scope: 'Column' }) } : {});
          }),
        }))),
      })));
    } else if (t.tag === 'Figure') {
      top.push(leaf('Figure', docRef, t, t._m['0,0'], { Alt: PDFString.of(t.alt || 'Image') }));
    } else if (t.tag === 'TOCI') {
      if (!tocRef) { tocRef = ctx.nextRef(); top.push(tocRef); }
      tocItems.push(leaf('TOCI', tocRef, t, t._m['0,0']));
    } else {
      top.push(leaf(t.tag, docRef, t, t._m['0,0']));
    }
  }
  // TOCI entries are individual structure elements grouped automatically under one TOC parent.
  if (tocRef) ctx.assign(tocRef, ctx.obj({ Type: 'StructElem', S: 'TOC', P: docRef, K: tocItems }));

  ctx.assign(docRef, ctx.obj({ Type: 'StructElem', S: 'Document', P: rootRef, K: top }));
  const nums = [];
  parentTree.forEach((arr, i) => {
    if (!arr.length) return;
    nums.push(i, Array.from({ length: arr.length }, (_, j) => arr[j] || PDFNull));
  });
  for (const [key, structRef] of annotationParentEntries) {
    if (structRef) nums.push(key, structRef);
  }
  ctx.assign(rootRef, ctx.obj({
    Type: 'StructTreeRoot', K: [docRef],
    ParentTree: ctx.register(ctx.obj({ Nums: nums })), ParentTreeNextKey: nextStructParent,
  }));

  // 3. Document-level accessibility settings.
  const cat = doc.catalog;
  cat.set(PDFName.of('StructTreeRoot'), rootRef);
  cat.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }));
  cat.set(PDFName.of('Lang'), PDFString.of(opts.lang || 'en-US'));
  cat.set(PDFName.of('ViewerPreferences'), ctx.obj({ DisplayDocTitle: true }));
  if (opts.title) doc.setTitle(opts.title);

  // Embed Lazer SIVA tag state as a compressed stream in the PDF catalog so re-uploading restores all edited tags.
  const serializable = tags.map(({ _m, ...rest }) => rest);
  const tagStream = ctx.flateStream(new TextEncoder().encode(JSON.stringify(serializable)));
  cat.set(PDFName.of('LazerSivaTags'), ctx.register(tagStream));

  const bytes = await doc.save();
  active.forEach((t) => { delete t._m; delete t._objrs; });
  return { bytes, stats: { tags: top.length, contentLinks: mcidTotal, artifacts } };
}

export async function extractSavedTags(srcBytes) {
  try {
    const doc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const raw = doc.catalog.lookup(PDFName.of('LazerSivaTags'));
    if (!raw) return null;
    let jsonStr = '';
    if (typeof raw.decodeText === 'function') {
      jsonStr = raw.decodeText();
    } else if (typeof raw.getContents === 'function') {
      jsonStr = new TextDecoder().decode(decodePDFRawStream(raw).decode());
    } else {
      return null;
    }
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch (e) {
    console.error('extractSavedTags failed:', e);
    return null;
  }
}

export function tagsToJson(tags) {
  return JSON.stringify(tags.map(({ page, tag, text, alt, status, header, x0, y0, x1, y1 }) =>
    ({ page, tag, text, ...(tag === 'Figure' ? { alt } : {}), ...(tag === 'Table' ? { headerRow: header !== false } : {}), status, bbox: [x0, y0, x1, y1].map((n) => Math.round(n * 10) / 10) })), null, 2);
}

export function tagsToCsv(tags) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""').replace(/\n/g, ' ')}"`;
  return ['page,tag,status,text,alt', ...tags.map((t) => [t.page, t.tag, t.status, q(t.text), q(t.alt)].join(','))].join('\n');
}

export function downloadBlob(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

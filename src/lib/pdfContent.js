/**
 * Minimal PDF content-stream tokenizer + re-tagger.
 * Works on a latin1 string (one char per byte) so binary data survives a round trip.
 */
export const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];

export const bytesToStr = (u) => {
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
  return s;
};
export const strToBytes = (s) => {
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255;
  return u;
};

function skipString(s, i) {
  let d = 0;
  do {
    if (s[i] === '\\') i++;
    else if (s[i] === '(') d++;
    else if (s[i] === ')') d--;
    i++;
  } while (d > 0 && i < s.length);
  return i;
}

export function tokenize(s) {
  const T = [], n = s.length;
  const ws = /[\s\0]/, delim = /[\s\0()<>[\]{}/%]/;
  let i = 0;
  while (i < n) {
    const c = s[i];
    if (ws.test(c)) { i++; continue; }
    if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    const st = i;
    if (c === '(') { i = skipString(s, i); T.push({ k: 'x', st, en: i }); continue; }
    if (c === '[') {
      let d = 0;
      do {
        if (s[i] === '(') i = skipString(s, i);
        else { if (s[i] === '[') d++; else if (s[i] === ']') d--; i++; }
      } while (d > 0 && i < n);
      T.push({ k: 'x', st, en: i }); continue;
    }
    if (c === '<' && s[i + 1] === '<') {
      let d = 0;
      do {
        if (s[i] === '<' && s[i + 1] === '<') { d++; i += 2; }
        else if (s[i] === '>' && s[i + 1] === '>') { d--; i += 2; }
        else i++;
      } while (d > 0 && i < n);
      T.push({ k: 'x', st, en: i }); continue;
    }
    if (c === '<') { i = s.indexOf('>', i) + 1 || n; T.push({ k: 'x', st, en: i }); continue; }
    if (c === '/') { i++; while (i < n && !delim.test(s[i])) i++; T.push({ k: 'name', st, en: i }); continue; }
    while (i < n && (i === st || !delim.test(s[i]))) i++;
    const w = s.slice(st, i);
    if (/^[-+]?[\d.]+$/.test(w)) { T.push({ k: 'n', st, en: i, v: parseFloat(w) }); continue; }
    if (w === 'BI') { // inline image: skip to EI
      const id = s.slice(i).search(/\sID\s/);
      let e = n;
      if (id >= 0) {
        const r = s.slice(i + id + 4).search(/\sEI(\s|$)/);
        if (r >= 0) e = i + id + 4 + r + 3;
      }
      i = Math.min(e, n);
      T.push({ k: 'o', v: 'BI', st, en: i }); continue;
    }
    T.push({ k: 'o', v: w, st, en: i });
  }
  return T;
}

const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'sh', 'Do', 'BI']);

/**
 * h = {
 *   findText(x, y)   -> hit | null       (hit is opaque, handed back to the other callbacks)
 *   findFigure(x, y) -> hit | null
 *   mcid()           -> next MCID number for this page
 *   record(hit, id)  -> remember that `id` belongs to `hit`
 *   role(hit)        -> structure type used in the BDC operator (P, H1, TD, ...)
 * }
 * Returns { text, artifacts } where text is the rewritten content stream.
 */
export function retag(src, h) {
  const T = tokenize(src), E = [], mcStack = [];
  let ctm = [1, 0, 0, 1, 0, 0], tm = [1, 0, 0, 1, 0, 0], tlm = tm, lead = 0;
  const gstack = [];
  let ops = [], first = -1, artifacts = 0;

  const wrap = (st, en, hit) => {
    if (hit) {
      const id = h.mcid();
      h.record(hit, id);
      E.push({ st, en, pre: `/${h.role(hit)} <</MCID ${id}>> BDC\n`, post: '\nEMC' });
    } else {
      artifacts++;
      E.push({ st, en, pre: '/Artifact BMC\n', post: '\nEMC' });
    }
  };
  const nextLine = () => { tlm = mul([1, 0, 0, 1, 0, -lead], tlm); tm = tlm; };

  for (const t of T) {
    if (t.k !== 'o') { if (first < 0) first = t.st; ops.push(t); continue; }
    const v = t.v;
    const nums = ops.filter((o) => o.k === 'n').map((o) => o.v);
    const start = first < 0 ? t.st : first;

    if (v === 'q') gstack.push(ctm.slice());
    else if (v === 'Q') ctm = gstack.pop() || ctm;
    else if (v === 'cm' && nums.length >= 6) ctm = mul(nums.slice(-6), ctm);
    else if (v === 'BT') { tm = tlm = [1, 0, 0, 1, 0, 0]; }
    else if (v === 'Tm' && nums.length >= 6) { tm = tlm = nums.slice(-6); }
    else if ((v === 'Td' || v === 'TD') && nums.length >= 2) {
      if (v === 'TD') lead = -nums[nums.length - 1];
      tlm = mul([1, 0, 0, 1, nums[nums.length - 2], nums[nums.length - 1]], tlm); tm = tlm;
    }
    else if (v === 'TL' && nums.length) lead = nums[0];
    else if (v === 'T*') nextLine();
    else if (v === 'Tj' || v === 'TJ' || v === "'" || v === '"') {
      if (v === "'" || v === '"') nextLine();
      const p = mul(tm, ctm);
      wrap(start, t.en, h.findText(p[4], p[5]));
    }
    else if (PAINT.has(v)) {
      let hit = null;
      if (v === 'Do' || v === 'BI') {
        const cx = ctm[0] * 0.5 + ctm[2] * 0.5 + ctm[4];
        const cy = ctm[1] * 0.5 + ctm[3] * 0.5 + ctm[5];
        hit = h.findFigure(cx, cy);
      }
      wrap(start, t.en, hit);
    }
    else if (v === 'BDC' || v === 'BMC') { // drop old marked content, keep optional-content groups
      const keep = v === 'BDC' && src.slice(ops[0].st, ops[0].en) === '/OC';
      mcStack.push(keep);
      if (!keep) E.push({ st: start, en: t.en, rm: true });
    }
    else if (v === 'EMC') { if (mcStack.pop() === false) E.push({ st: t.st, en: t.en, rm: true }); }
    ops = []; first = -1;
  }

  E.sort((a, b) => a.st - b.st);
  let out = '', last = 0;
  for (const e of E) {
    out += src.slice(last, e.st);
    if (!e.rm) out += e.pre + src.slice(e.st, e.en) + e.post;
    last = e.en;
  }
  return { text: out + src.slice(last), artifacts };
}

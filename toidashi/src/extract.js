// PDFから「企画名・番号・問題文・解答」を取り出す。画面には依存しない。
export const REVIEW = '[REVIEW_NEEDED]';
export const DEFAULTS = {
  mode: 'auto',                       // auto | table | marker
  rubyQ: 'drop', rubyA: 'paren',      // drop | paren
  numberRe: '^(?:問題?|Q|第)?\\s*([0-9０-９]{1,4})\\s*(?:問|[.．、:：)）]|\\s)\\s*',
  answerRe: '^(?:A|Ａ|答え?|解答|正解)\\s*[.．:：】)）]\\s*',
  excludeRe: [
    '【[^】]{0,20}[◯○〇×✕✖][^】]{0,12}】',
    '【スルー】',
    '→\\s*(?:\\d+(?:st|nd|rd|th)|優勝)\\s*[!！]*',
  ].join('\n'),
};
const JP = '\\u3040-\\u30ff\\u3400-\\u9fff々〆ヶ';
const toHalf = s => s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
const mode = a => { const m = new Map(); let b = null, n = 0; for (const x of a) { const c = (m.get(x) || 0) + 1; m.set(x, c); if (c > n) { n = c; b = x; } } return b; };
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export const norm = s => s.replace(/[\s\u3000]/g, '').replace(/[/／]/g, '');

/* ---------- ページの読み取り ---------- */
// PDFの作り方によって、見た目が同じ「部首」の文字(⼭など)に化けることがあるので、ふつうの漢字に戻す
const RAD = Object.fromEntries([...'⺟母⺠民⺩王⻁虎⻄西⻅見⻆角⻉貝⻋車⻑長⻘青⻛風⻜飛⻝食⻣骨⻤鬼⻨麦⻩黄⻫斉⻭歯⻯竜⻲亀⼾戸'].reduce((a, c, i, s) => (i % 2 ? a : [...a, [c, s[i + 1]]]), []));
const fixChars = s => s.replace(/[\u2e80-\u2fdf]/g, c => RAD[c] || c.normalize('NFKC'));
async function readPage(pdf, n, OPS) {
  const page = await pdf.getPage(n);
  const [x0, y0, x1, y1] = page.view;
  const tc = await page.getTextContent();
  const items = [];
  for (const i of tc.items) {
    if (i.str === undefined || i.str === '') continue;
    items.push({ s: fixChars(i.str), x: i.transform[4] - x0, y: i.transform[5] - y0, w: i.width, h: Math.hypot(i.transform[2], i.transform[3]) || i.height });
  }
  const { colors, images } = await readOps(page, OPS, x0, y0);
  const slashes = items.flatMap(i => [...i.s].filter(c => c === '/' || c === '／').map(() => i));
  if (slashes.length === colors.length) {
    let k = 0;
    for (const i of items) { const c = []; for (const ch of i.s) if (ch === '/' || ch === '／') c.push(colors[k++]); if (c.length) i.sc = c; }
  }
  page.cleanup();
  return { n, W: x1 - x0, H: y1 - y0, items, images };
}
// 「/」の文字色と、画像の位置を調べる
async function readOps(page, OPS, x0, y0) {
  const colors = [], images = [];
  let ops; try { ops = await page.getOperatorList(); } catch { return { colors, images }; }
  const mul = (m, t) => [m[0]*t[0]+m[2]*t[1], m[1]*t[0]+m[3]*t[1], m[0]*t[2]+m[2]*t[3], m[1]*t[2]+m[3]*t[3], m[0]*t[4]+m[2]*t[5]+m[4], m[1]*t[4]+m[3]*t[5]+m[5]];
  let col = '0,0,0', m = [1,0,0,1,0,0]; const st = [];
  ops.fnArray.forEach((f, i) => {
    const a = ops.argsArray[i];
    if (f === OPS.save) st.push([col, m]);
    else if (f === OPS.restore) { const p = st.pop(); if (p) [col, m] = p; }
    else if (f === OPS.transform) m = mul(m, a);
    else if (f === OPS.setFillRGBColor) col = Array.from(a).join(',');
    else if (f === OPS.showText) { for (const g of a[0]) if (g && g.unicode) for (const c of g.unicode) if (c === '/' || c === '／') colors.push(col); }
    else if (f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintJpegXObject) {
      const w = Math.hypot(m[0], m[1]), h = Math.hypot(m[2], m[3]);
      images.push({ x: m[4] - x0, y: m[5] - y0 + Math.min(0, m[3]), w, h });
    }
  });
  return { colors, images };
}

/* ---------- 行・ルビ ---------- */
function toLines(items, tol = 2) {
  const out = [];
  for (const i of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = out.length && out[out.length - 1];
    if (l && Math.abs(l.y - i.y) <= tol) l.items.push(i); else out.push({ y: i.y, items: [i] });
  }
  for (const l of out) { l.items.sort((a, b) => a.x - b.x); const f = l.items.find(i => i.s.trim()); l.x = f ? f.x : l.items[0].x; l.h = median(l.items.map(i => i.h)); }
  return out.filter(l => l.items.some(i => i.s.trim()));
}
function splitRuby(items) {
  const hs = items.filter(i => i.s.trim()).flatMap(i => Array(Math.min(i.s.length, 40)).fill(Math.round(i.h * 2) / 2));
  const body = mode(hs) || 10;
  const base = [], ruby = [];
  for (const i of items) {
    if (i.s.trim() && i.h <= body * 0.68 && /^[\u3040-\u30ffー・\s]+$/.test(i.s)) ruby.push(i); else base.push(i);
  }
  const real = base.filter(i => i.s.trim()), rest = [];
  for (const r of ruby) {
    const c = r.x + r.w / 2;
    const b = real.filter(i => r.y - i.y > 2 && r.y - i.y < body * 1.5 && i.x - 1 <= c && i.x + i.w + 1 >= c).sort((p, q) => q.y - p.y)[0]
      || real.filter(i => r.y - i.y > 2 && r.y - i.y < body * 1.5 && i.x < r.x + r.w && i.x + i.w > r.x).sort((p, q) => Math.abs(p.x + p.w / 2 - c) - Math.abs(q.x + q.w / 2 - c))[0];
    if (!b) { rest.push(r); continue; }
    // 読みが隣の断片の文字にもかかっているとき(1語が2つの断片に分かれている場合)は、その文字を移す
    const nx = real.filter(i => i !== b && Math.abs(i.y - b.y) < 1 && i.x >= b.x + b.w - 1).sort((p, q) => p.x - q.x)[0];
    if (nx && !nx.ruby && nx.x - b.x - b.w < 1) {
      const ch = [...nx.s], cw = nx.w / ch.length, k = Math.min(ch.length, Math.round((r.x + r.w - nx.x) / cw));
      if (k > 0 && /^[々一-龥]+$/.test(ch.slice(0, k).join('')) && r.w <= b.w + k * cw + 1) {
        b.s += ch.slice(0, k).join(''); b.w += k * cw; nx.s = ch.slice(k).join(''); nx.x += k * cw; nx.w -= k * cw;
      }
    }
    (b.ruby ||= []).push(r);
  }
  return { base: base.concat(rest), body, hasRuby: ruby.length > rest.length };
}
// 1行の文字列を断片の列にする。断片 = {t, r(読み), sl(区切りの色)}
function lineParts(line) {
  const its = line.items, parts = [];
  its.forEach((i, k) => {
    if (!i.s.trim()) {
      const p = its.slice(0, k).reverse().find(j => j.s.trim()), n = its.slice(k + 1).find(j => j.s.trim());
      if (p && n && n.x - p.x - p.w < n.h * 0.12) return;       // 実際にはすき間がない
      if (p?.ruby && Math.max(...p.ruby.map(r => r.x + r.w)) > p.x + p.w + 0.8) return;
      if (n?.ruby && Math.min(...n.ruby.map(r => r.x)) < n.x - 0.8) return;
      parts.push({ t: ' ' }); return;
    }
    let s = i.s;
    if (new RegExp(`^\\s*[${JP}／/](?:\\s+[${JP}／/])+\\s*$`).test(s)) s = s.replace(/\s/g, '');
    if (!i.ruby) { parts.push({ t: s, sc: i.sc }); return; }
    s = s.replace(new RegExp(`([${JP}])\\s+(?=[${JP}])`, 'g'), '$1');
    const rs = [...i.ruby].sort((a, b) => a.x - b.x), cw = i.w / [...s].length, ch = [...s];
    if (rs.length === 1 && i.w > rs[0].w * 1.7 && ch.length > 2) {
      const a = Math.max(0, Math.round((rs[0].x - i.x) / cw)), b = Math.min(ch.length, Math.max(a + 1, Math.round((rs[0].x + rs[0].w - i.x) / cw)));
      if (a) parts.push({ t: ch.slice(0, a).join('') });
      parts.push({ t: ch.slice(a, b).join(''), r: rs[0].s.replace(/\s/g, '') });
      if (b < ch.length) parts.push({ t: ch.slice(b).join('') });
    } else parts.push({ t: s.trim(), r: rs.map(r => r.s.replace(/\s/g, '')).join('') });
  });
  // 1文字ずつ均等に割り付けられた行の空白を詰める
  const plain = parts.map(p => p.t).join('').trim();
  if (new RegExp(`^(?:[${JP}]\\s+){3,}[${JP}／/]$`).test(plain)) for (const p of parts) p.t = p.t.replace(/\s/g, '');
  return parts;
}
function joinLines(lines) {
  let out = [];
  for (const l of lines) {
    const p = lineParts(l); if (!p.length) continue;
    p[0] = { ...p[0], t: p[0].t.replace(/^\s+/, '') };
    const last = out[out.length - 1];
    if (last) {
      last.t = last.t.replace(/\s+$/, '');
      const first = p.find(q => q.t);
      if (first && /[A-Za-z0-9,.]$/.test(last.t) && /^[A-Za-z0-9]/.test(first.t)) out.push({ t: ' ' });
    }
    out = out.concat(p);
  }
  return out.filter(p => p.t);
}

/* ---------- 断片 → 文字列 ---------- */
function render(parts, ruby, opt) {
  const ch = [], flags = []; let cut = 0;
  parts.forEach((p, k) => {
    let c = 0;
    for (const t of p.t) ch.push({ t, sc: (t === '/' || t === '／') ? (p.sc?.[c++] ?? null) : undefined });
    if (p.r && ruby === 'paren') {
      const n = parts[k + 1]; p._acc = (parts[k - 1]?.r ? parts[k - 1]._acc || '' : '') + p.r;
      if (!(n && n.r)) ch.push({ t: '(' + p._acc + ')' });
    }
  });
  let s = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (c.sc === undefined || !opt.slash) { s += c.t; continue; }
    const pv = ch.slice(0, i).reverse().find(x => x.t.trim())?.t || '', nx = ch.slice(i + 1).find(x => x.t.trim())?.t || '';
    let del;
    if (opt.marker) { del = c.sc === opt.marker; if (!del && c.t === '/') flags.push('「/」を残しました'); }
    else { del = !(/[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]$/.test(pv) && /^[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]/.test(nx)); if (!del) flags.push('「/」を残しました'); }
    if (del) { cut++; s = s.replace(/[ \u3000]+$/, ''); while (ch[i + 1] && !ch[i + 1].t.trim()) i++; } else s += c.t;
  }
  if (opt.marker && cut > 1) flags.push(`「/」を${cut}か所消しました`);
  return { s: s.replace(/[ \t]{2,}/g, ' ').replace(/ *／ */g, '／').trim(), flags };
}

/* ---------- 表形式 ---------- */
const isNum = i => /^\s*[0-9０-９]{1,4}\s*$/.test(i.s);
const firstReal = l => l.items.find(i => i.s.trim());
const numHead = l => {                    // 行の先頭が、独立した問題番号か(「1R」や「19世紀」のように文字が続くものは除く)
  const f = firstReal(l); if (!isNum(f)) return false;
  const k = l.items.indexOf(f), n = l.items.slice(k + 1).find(i => i.s.trim());
  return !n || n.x - f.x - f.w > 2;
};

function partition(lines, nums) {         // 上下中央ぞろえの表:各組の中心が番号の高さに近くなるように分ける
  const L = lines.length, N = nums.length;
  if (L < N) { const g = nums.map(() => []); for (const l of lines) { let b = 0; nums.forEach((n, i) => { if (Math.abs(n.y - l.y) < Math.abs(nums[b].y - l.y)) b = i; }); g[b].push(l); } return g; }
  const D = Array.from({ length: N + 1 }, () => Array(L + 1).fill(Infinity)), P = Array.from({ length: N + 1 }, () => Array(L + 1).fill(0));
  D[0][0] = 0;
  for (let i = 1; i <= N; i++) for (let j = i; j <= L; j++) for (let k = i - 1; k < j; k++) {
    if (D[i - 1][k] === Infinity) continue;
    const c = D[i - 1][k] + Math.abs((lines[k].y + lines[j - 1].y) / 2 - nums[i - 1].y);
    if (c < D[i][j]) { D[i][j] = c; P[i][j] = k; }
  }
  const g = []; let j = L; for (let i = N; i > 0; i--) { const k = P[i][j]; g.unshift(lines.slice(k, j)); j = k; } return g;
}
function gutter(items, qx) {              // 問題文と解答の間の、文字がない縦の帯を探す
  const xs = items.filter(i => i.s.trim() && i.x >= qx - 2); if (!xs.length) return null;
  const max = Math.ceil(Math.max(...xs.map(i => i.x + i.w))), cov = new Float32Array(max + 2);
  for (const i of xs) for (let x = Math.floor(i.x + 0.8); x < i.x + i.w - 0.8; x++) cov[x]++;
  const lim = Math.max(0, Math.floor(xs.length * 0.002)); let best = null, s = -1;
  for (let x = Math.ceil(qx + (max - qx) * 0.3); x <= max; x++) {
    if (cov[x] <= lim) { if (s < 0) s = x; } else { if (s >= 0 && x - s >= 3 && (!best || x - s > best[1] - best[0])) best = [s, x]; s = -1; }
  }
  return best && (best[0] + best[1]) / 2;
}

function extractTable(pages, log) {
  const votes = [];
  for (const p of pages) {
    const { base, body } = splitRuby(p.items); p.base = base; p.body = body; p.lines = toLines(base);
    p.lines = p.lines.filter(l => {
      const edge = l.y < p.H * 0.065 || l.y > p.H * 0.945;
      if (edge && /^[\s\-–—]*\d+[\s\-–—/]*\d*\s*$/.test(l.items.map(i => i.s).join(''))) { log.push({ page: p.n, text: l.items.map(i => i.s).join('').trim(), why: 'ページ番号' }); return false; }
      return true;
    });
    p.v = [];
    p.lines.forEach(l => {
      const f = firstReal(l); if (!numHead(l) || f.x > p.W * 0.25) return;
      // 番号の近くの行のうち、番号より右でいちばん左から始まるものを問題文の列とみなす
      const near = p.lines.filter(q => Math.abs(q.y - l.y) < body * 1.6).map(q => q === l ? q.items.find(i => i !== f && i.s.trim()) : firstReal(q)).filter(i => i && i.x - f.x - f.w > 3);
      const x = near.length ? Math.min(...near.map(i => i.x)) : null;
      if (x !== null) { p.v.push(Math.round(x)); votes.push(Math.round(x)); }
    });
  }
  const total = new Map(); for (const v of votes) total.set(v, (total.get(v) || 0) + 1);
  const groups = new Map();
  for (const p of pages) {
    const v = mode(p.v.filter(x => total.get(x) >= 3)); if (v === null) continue;
    const key = [...groups.keys()].find(k => Math.abs(k - v) <= 1) ?? v;
    const numsAll = p.lines.filter(l => { const f = firstReal(l); return numHead(l) && f.x + f.w < key - 2; });
    if (!numsAll.length) continue;
    p.qx = key; p.nums = numsAll.map(l => ({ y: l.y, v: +toHalf(firstReal(l).s.trim()), it: firstReal(l) }));
    p.other = p.lines.filter(l => firstReal(l).x < key - 3 && !numsAll.includes(l));
    const ng = new Set([...p.other.flatMap(l => l.items), ...p.nums.map(n => n.it)]);
    p.cells = p.base.filter(i => !ng.has(i) && i.x >= key - 3 && p.lines.some(l => l.items.includes(i)));
    if (!groups.has(key)) groups.set(key, []); groups.get(key).push(p);
  }
  for (const [qx, ps] of groups) {
    const gx = gutter(ps.flatMap(p => p.cells), qx); let near = 0, all = 0;
    for (const p of ps) {
      p.gx = gx; p.ql = toLines(p.cells.filter(i => gx === null || i.x < gx)); p.al = gx === null ? [] : toLines(p.cells.filter(i => i.x >= gx));
      for (const n of p.nums) { all++; if (p.ql.some(l => Math.abs(l.y - n.y) < 2.5)) near++; }
    }
    const top = near / all >= 0.9; for (const p of ps) p.top = top;
  }
  const rows = []; let heads = [];
  for (const p of pages) {
    const other = p.nums ? p.other : p.lines;
    const ev = [];
    for (const l of other) {
      const t = l.items.map(i => i.s).join('').replace(/\s+/g, ' ').trim();
      const big = l.h >= p.body * 1.15, mark = /^[■◆●▼□＜<]/.test(t);
      if ((big || mark) && t.length < 50) ev.push({ y: l.y, head: t.replace(/^[■◆●▼□]\s*/, ''), h: l.h });
      else log.push({ page: p.n, text: t, why: '表の外の文' });
    }
    if (p.nums) {
      let qg, ag;
      if (p.top) {
        const put = ls => { const g = p.nums.map(() => []); g.pre = []; for (const l of ls) { let k = -1; p.nums.forEach((n, i) => { if (n.y >= l.y - 2.5) k = i; }); (k < 0 ? g.pre : g[k]).push(l); } return g; };
        qg = put(p.ql); ag = put(p.al);
        const last = rows[rows.length - 1];
        if (last && !ev.some(e => e.y > p.nums[0].y)) { if (qg.pre.length) { last.qp.push(...qg.pre); last.span = true; } if (ag.pre.length) last.ap.push(...ag.pre); }
      } else {
        // 画像も行の中身として数えると、図のある問題でも上下の区切りがずれない
        const pic = p.images.filter(im => im.w * im.h > 1500 && im.w < p.W * 0.95 && im.x >= p.qx - 6 && im.y > p.H * 0.06).map(im => ({ y: im.y, items: [], pic: true }));
        qg = partition([...p.ql, ...pic].sort((a, b) => b.y - a.y), p.nums).map(g => g.filter(l => !l.pic)); ag = p.al.length ? partition(p.al, p.nums) : p.nums.map(() => []); }
      p.nums.forEach((n, i) => {
        const ys = [...qg[i], ...ag[i], n].map(l => l.y);
        ev.push({ y: Math.max(...ys), row: { no: String(n.v), qp: qg[i], ap: ag[i], page: p.n, y1: Math.max(...ys) + p.body * 1.3, y0: Math.min(...ys) - p.body * 0.5, H: p.H, img: false, numY: n.y } });
      });
      const rs = ev.filter(e => e.row).map(e => e.row);
      for (const im of p.images) if (im.w * im.h > 1500 && im.w < p.W * 0.95 && im.x >= p.qx - 6) { const c = im.y + im.h / 2; const r = rs.reduce((a, b) => Math.abs(a.numY - c) < Math.abs(b.numY - c) ? a : b); r.img = true; r.y0 = Math.min(r.y0, im.y); r.y1 = Math.max(r.y1, im.y + im.h); }
    }
    for (const e of ev.sort((a, b) => b.y - a.y)) {
      if (e.head) { heads = heads.filter(h => h.h > e.h + 0.5); heads.push({ h: e.h, t: e.head }); }
      else { e.row.sec = heads.map(h => h.t).join(' '); rows.push(e.row); }
    }
  }
  return rows;
}

/* ---------- 「答え.」などの目印がある形式 ---------- */
function extractMarker(pages, opt, log) {
  const nre = new RegExp(opt.numberRe), are = new RegExp(opt.answerRe), rows = []; let sec = '', cur = null, inA = false;
  for (const p of pages) {
    if (!p.base) { const r = splitRuby(p.items); p.base = r.base; p.body = r.body; }
    for (const l of toLines(p.base)) {
      const t = l.items.map(i => i.s).join('').trim(), edge = l.y < p.H * 0.065 || l.y > p.H * 0.945;
      if (edge && /^[\s\-–—]*\d+[\s\-–—/]*\d*$/.test(t)) { log.push({ page: p.n, text: t, why: 'ページ番号' }); continue; }
      if ((l.h >= p.body * 1.15 || /^[■◆●▼□＜<]/.test(t)) && t.length < 50) { sec = t.replace(/^[■◆●▼□]\s*/, ''); cur = null; continue; }
      const cut = n => { let k = n; const it = []; for (const i of l.items) { if (k >= i.s.length) { k -= i.s.length; continue; } it.push(k ? { ...i, s: i.s.slice(k) } : i); k = 0; } return { ...l, items: it }; };
      const raw = l.items.map(i => i.s).join(''), lead = raw.length - raw.trimStart().length;
      const a = t.match(are), n = t.match(nre);
      if (a && cur) { inA = true; cur.ap.push(cut(lead + a[0].length)); }
      else if (n && (!cur || inA || +toHalf(n[1]) === +cur.no + 1)) { cur = { no: String(+toHalf(n[1])), qp: [cut(lead + n[0].length)], ap: [], page: p.n, y1: l.y + p.body * 1.3, H: p.H, sec }; inA = false; rows.push(cur); }
      else if (cur) { (inA ? cur.ap : cur.qp).push(l); }
      else { log.push({ page: p.n, text: t, why: '問題の外の文' }); continue; }
      if (cur && cur.page === p.n) cur.y0 = l.y - p.body * 0.5;
    }
  }
  return rows;
}

/* ---------- まとめ ---------- */
export async function extract(pdf, OPS, options = {}, onProgress = () => {}) {
  const opt = { ...DEFAULTS, ...options }, pages = [], log = [];
  const cache = pdf.__pages;
  for (let n = 1; n <= pdf.numPages; n++) { pages.push(cache ? structuredClone(cache[n - 1]) : await readPage(pdf, n, OPS)); onProgress(n, pdf.numPages); }
  if (!cache) pdf.__pages = structuredClone(pages);
  const chars = pages.reduce((a, p) => a + p.items.reduce((b, i) => b + i.s.trim().length, 0), 0);
  if (chars < pdf.numPages * 5) return { rows: [], log, pages: pdf.numPages, scanned: true, notes: [] };
  const textless = pages.filter(p => !p.items.some(i => i.s.trim())).map(p => p.n);
  let rows = [], used = opt.mode;
  if (opt.mode !== 'marker') { rows = extractTable(pages, log); used = 'table'; }
  if (opt.mode === 'marker' || (opt.mode === 'auto' && (rows.length < 3 || rows.every(r => !r.ap.length)))) {
    const l2 = [], m = extractMarker(pages, opt, l2);
    if (opt.mode === 'marker' || m.filter(r => r.ap.length).length > rows.filter(r => r.ap.length).length) { rows = m; used = 'marker'; log.length = 0; log.push(...l2); }
  }
  // 区切りの「/」だけ色が違う場合は、その色で見分ける
  const cnt = new Map(); let sl = 0;
  for (const r of rows) for (const l of r.qp) for (const i of l.items) for (const c of i.sc || []) { cnt.set(c, (cnt.get(c) || 0) + 1); sl++; }
  const body = mode(['0,0,0', ...pages.flatMap(() => [])]);
  const top = [...cnt].sort((a, b) => b[1] - a[1])[0];
  const marker = top && top[0] !== body && top[1] >= 5 && top[1] / sl > 0.8 ? top[0] : null;
  const ex = opt.excludeRe.split('\n').map(s => s.trim()).filter(Boolean).map(s => new RegExp(s, 'g'));
  let out = rows.map((r, k) => {
    const qp = joinLines(r.qp), ap = joinLines(r.ap);
    const q = render(qp, opt.rubyQ, { slash: true, marker });
    const a = render(ap, opt.rubyA, { slash: false });
    let ans = a.s; const removed = [];
    for (const re of ex) ans = ans.replace(re, m => { removed.push(m); return ''; });
    for (const m of removed) log.push({ page: r.page, no: r.no, text: m, why: '解答欄の記録' });
    return {
      id: k + 1, sec: r.sec || '', no: r.no, q: q.s || REVIEW, a: ans.trim() || REVIEW, page: r.page, y0: r.y0, y1: r.y1, H: r.H,
      flags: [...new Set([...q.flags, ...(r.img ? ['画像がある問題'] : [])])],
      src: { q: norm(render(qp, 'drop', { slash: false }).s), a: norm(render(ap, 'drop', { slash: false }).s), a2: norm(render(ap, 'paren', { slash: false }).s) },
    };
  });
  const notes = [];
  if (textless.length) notes.push(`文字データのないページ:${textless.join('、')}`);
  if (marker) notes.push('区切りの「/」を文字色で見分けました');
  // 問題だけのページと、後ろの解答つきページが重なっているときは、解答つきの方に寄せる
  const secs = [...new Set(out.map(r => r.sec))];
  for (const s of secs) {
    const A = out.filter(r => r.sec === s); if (!A.length || A.some(r => r.a !== REVIEW)) continue;
    const key = r => r.no + '|' + norm(r.q).slice(0, 15);
    for (const t of secs) {
      if (t === s) continue; const B = out.filter(r => r.sec === t && r.a !== REVIEW), m = new Set(B.map(key));
      if (A.filter(r => m.has(key(r))).length / A.length < 0.9) continue;
      out = out.filter(r => r.sec !== s); for (const r of B) r.sec = s;
      notes.push(`「${s}」は問題だけのページと解答つきのページがあるため、解答つきの${B.length}問にまとめました`); break;
    }
  }
  for (const r of out) {
    if (r.q !== REVIEW && !/[？?。．]|ください|答えよ/.test(r.q)) r.flags.push('文の途中で切れている可能性');
  }
  return { rows: out, log, pages: pdf.numPages, used, notes, corpus: out.map(r => r.src) };
}

/* ---------- 照合・点検 ---------- */
export function selfCheck(rows) {
  const by = new Map(); for (const r of rows) { if (!by.has(r.sec)) by.set(r.sec, []); by.get(r.sec).push(r); }
  return [...by].map(([sec, rs]) => {
    const n = rs.map(r => +r.no).filter(Number.isFinite), seen = new Set(), dup = new Set();
    for (const x of n) seen.has(x) ? dup.add(x) : seen.add(x);
    const miss = [], u = [...seen].sort((a, b) => a - b);
    for (let i = 1; i < u.length; i++) { const g = u[i] - u[i - 1]; if (g === 2) miss.push(String(u[i] - 1)); else if (g > 2) miss.push(`${u[i - 1] + 1}〜${u[i] - 1}`); }
    return { sec, count: rs.length, miss, dup: [...dup], min: n.length ? Math.min(...n) : null };
  });
}
export function verify(rows, corpus) {     // PDFの原文と一致しない行を返す
  const qs = corpus.map(c => c.q), bad = new Map();
  for (const r of rows) {
    if (r.q === REVIEW) continue;
    const q = norm(r.q); let k = qs.indexOf(q);
    if (k < 0) k = qs.findIndex(s => s.includes(q) && q.length > s.length * 0.97);
    if (k < 0) { bad.set(r.id, '問題文が原文と違います'); continue; }
    if (r.a === REVIEW) continue;
    const a = norm(r.a), c = corpus.filter((_, i) => qs[i] === qs[k]);
    if (!c.some(x => x.a.startsWith(a) || x.a2.startsWith(a))) bad.set(r.id, '解答が原文と違います');
  }
  return bad;
}
export const dupKey = r => norm(r.q);
export function parseTSV(text) {
  const rows = []; let id = 1;
  for (const l of text.replace(/\r/g, '').split('\n')) {
    if (!l.trim()) continue; const c = l.split('\t').map(s => s.trim());
    if (c.length < 4 || (c[0] === '企画名' && c[2] === '問題文')) continue;
    rows.push({ id: id++, sec: c[0], no: c[1], q: c[2] || REVIEW, a: c[3] || REVIEW, flags: [] });
  }
  return rows;
}

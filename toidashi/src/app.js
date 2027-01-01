import { extract, selfCheck, verify, parseTSV, norm, dupKey, DEFAULTS, REVIEW } from './extract.js';
import { findTypos } from './typos.js';
import { ankiCSV, toTSV } from './output.js';

const $ = id => document.getElementById(id);
const el = (t, p = {}, ...c) => { const e = document.createElement(t); for (const k in p) k in e && k !== 'role' ? e[k] = p[k] : e.setAttribute(k, p[k]); e.append(...c.filter(x => x !== null && x !== undefined)); return e; };
const S = { pdf: null, pdfRows: [], corpus: null, rows: [], log: [], notes: [], off: new Set(), tab: 'all', sel: null, page: 1, undo: [], kept: new Set(), next: 1e6, pasted: false, busy: false };
let opt = { ...DEFAULTS }; try { opt = { ...opt, ...JSON.parse(localStorage.getItem('quiz-anki-opt') || '{}') }; } catch {}

/* PDF.js は同じファイルに圧縮して入れてあり、外部から読み込まない */
async function unzip(id) {
  const b = Uint8Array.from(atob($(id).textContent), c => c.charCodeAt(0));
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
let lib; async function pdfjs() {
  return lib ||= (async () => {
    const url = async id => URL.createObjectURL(new Blob([await unzip(id)], { type: 'text/javascript' }));
    const m = { ...await import(await url("z-pdf")) }; m.GlobalWorkerOptions.workerSrc = await url('z-worker');
    const maps = JSON.parse(new TextDecoder().decode(await unzip('z-cmap')));
    m.Maps = class { async fetch({ name }) { if (!maps[name]) throw Error('CMap ' + name); return { cMapData: Uint8Array.from(atob(maps[name]), c => c.charCodeAt(0)), isCompressed: true }; } };
    return m;
  })();
}
const say = t => { $('msg').hidden = !t; $('msg').textContent = t || ''; };

async function open(file) {
  if (!file || S.busy) return; S.busy = true; say('PDFを読み込んでいます…');
  try {
    const m = await pdfjs();
    S.pdf = await m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), CMapReaderFactory: m.Maps, cMapUrl: 'x/', cMapPacked: true, useWorkerFetch: false, isEvalSupported: false, verbosity: 0 }).promise;
    S.name = file.name; if (!$('book').value || !S.bookEdited) { $('book').value = file.name.replace(/\.pdf$/i, ''); S.bookEdited = false; }
    const keep = S.pasted && S.rows.length ? S.rows : null;
    await run(keep);
  } catch (e) { S.pdf = null; console.error(e); say(e?.name === 'PasswordException' ? 'このPDFはパスワードで保護されています。保護を外してから開いてください。' : 'PDFが認識できていません'); }
  S.busy = false;
}
async function run(keep) {
  const m = await pdfjs();
  const r = await extract(S.pdf, m.OPS, opt, (n, t) => say(`読み取り中 ${n} / ${t} ページ`));
  S.log = r.log; S.notes = r.notes; S.corpus = r.corpus || null; S.pdfRows = r.rows; S.missing = null;
  if (!r.rows.length) { S.corpus = null; if (!keep) { say(r.scanned ? 'PDFが認識できていません\n文字データがないPDF(スキャン画像)です。AIなどで表にしてから「表を貼り付ける」を使ってください。' : '問題を見つけられませんでした。「抽出の設定」で問題集の形を変えてみてください。'); $('btnSet').disabled = !!r.scanned; return; } }
  if (keep) match(keep); else { S.rows = r.rows.map(x => ({ ...x, oq: x.q, oa: x.a })); S.pasted = false; }
  S.undo = []; S.kept.clear(); S.off.clear(); S.page = S.rows[0]?.page || 1; S.sel = null; S.tab = 'all'; say(''); show();
}
function match(rows) {                     // 貼り付けた表の各行を、PDFの同じ問題に結びつける
  const used = new Set();
  for (const r of rows) {
    const q = norm(r.q), c = S.pdfRows.filter(p => !used.has(p.id));
    const score = p => { const b = norm(p.q); let s = 0; const n = Math.min(b.length, q.length); for (let i = 0; i < n; i++) if (b[i] === q[i]) s++; else break; let e = 0; while (e < n - s && b[b.length - 1 - e] === q[q.length - 1 - e]) e++; return (s + e) / Math.max(b.length, q.length, 1) + (p.no === r.no ? .15 : 0) + (p.sec === r.sec ? .1 : 0); };
    let best = null, bs = .45; for (const p of c) { const s = score(p); if (s > bs) { bs = s; best = p; } }
    if (best) { used.add(best.id); Object.assign(r, { page: best.page, y0: best.y0, y1: best.y1, H: best.H, pq: best.q, pa: best.a }); }
  }
  S.missing = S.pdfRows.filter(p => !used.has(p.id));
}
function paste(text) {
  const rows = parseTSV(text); if (!rows.length) { say('4列のタブ区切りの表が見つかりませんでした。'); return; }
  for (const r of rows) { r.oq = r.q; r.oa = r.a; }
  S.missing = null; if (S.corpus) match(rows);
  S.rows = rows; S.pasted = true; S.undo = []; S.off.clear(); S.kept.clear(); S.sel = null; S.tab = 'all'; say(''); show();
}

/* ---------- 編集 ---------- */
const snap = () => { S.undo.push(JSON.stringify([S.rows, [...S.kept], [...S.off]])); if (S.undo.length > 60) S.undo.shift(); };
function edit(fn) { snap(); fn(); show(); }
$('undo').onclick = () => { const u = S.undo.pop(); if (!u) return; const [r, k, o] = JSON.parse(u); S.rows = r; S.kept = new Set(k); S.off = new Set(o); show(); };
const byId = id => S.rows.find(r => r.id === id);

function status() {
  const bad = S.corpus && S.pasted ? verify(S.rows, S.corpus) : new Map(), need = new Map();
  for (const r of S.rows) {
    const f = r.ok ? [] : [...(r.flags || [])];
    if (bad.has(r.id) && !r.ok && r.q === r.oq && r.a === r.oa) f.push(bad.get(r.id));
    if (r.q.includes(REVIEW)) f.push('問題文がありません'); if (r.a.includes(REVIEW)) f.push('解答がありません');
    if (f.length) need.set(r.id, f);
  }
  const typos = findTypos(S.rows).filter(t => !S.kept.has(t.key));
  const cnt = new Map(); for (const r of S.rows) { const k = dupKey(r); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const dup = new Set(S.rows.filter(r => !r.q.includes(REVIEW) && cnt.get(dupKey(r)) > 1).map(r => r.id));
  return { need, typos, dup };
}
/* ---------- 表示 ---------- */
function show() {
  const st = S.st = status(), top = $('list').scrollTop;
  $('start').hidden = true; $('work').hidden = $('out').hidden = false; $('undo').disabled = !S.undo.length; $('btnSet').disabled = !S.pdf;
  $('file').textContent = [S.pdf ? `${S.name} 全${S.pdf.numPages}ページ` : '貼り付けた表', `${S.rows.length}問`, ...S.notes, S.missing?.length ? `表にない問題が${S.missing.length}問あります` : ''].filter(Boolean).join(' ・ '); $('file').title = $('file').textContent;
  const tabs = [['all', 'すべて', S.rows.length], ['need', '要確認', st.need.size], ['typo', '誤植候補', st.typos.length], ['dup', '重複', st.dup.size], ['log', '除いた文', S.log.length]];
  if (S.missing?.length) tabs.push(['miss', '表にない問題', S.missing.length]);
  $('tabs').replaceChildren(...tabs.map(([k, t, n]) => el('button', { role: 'tab', 'aria-selected': S.tab === k, onclick() { S.tab = k; show(); $('list').scrollTop = 0; } }, t, el('b', {}, String(n)))));
  const L = $('list');
  if (S.tab === 'typo') L.replaceChildren(...(st.typos.length ? st.typos.map(typoCard) : [el('p', { className: 'empty' }, '誤植の候補はありません。変換ミスや事実の誤りは検出しません。')]));
  else if (S.tab === 'log' || S.tab === 'miss') L.replaceChildren(logTable(S.tab === 'log' ? S.log : S.missing.map(r => ({ page: r.page, no: r.no, why: r.sec || '問題', text: r.q }))));
  else {
    const rs = S.rows.filter(r => S.tab === 'all' || (S.tab === 'need' ? st.need.has(r.id) : st.dup.has(r.id))), chk = new Map(selfCheck(S.rows).map(c => [c.sec, c])), out = []; let sec;
    for (const r of rs) { if (r.sec !== sec) { sec = r.sec; out.push(secHead(chk.get(sec))); } out.push(rowEl(r, st.need.get(r.id))); }
    L.replaceChildren(...(out.length ? out : [el('p', { className: 'empty' }, S.tab === 'need' ? '確認が必要な問題はありません。' : '同じ問題はありません。')]));
  }
  L.scrollTop = top; summary(); draw();
}
function secHead(c) {
  const bad = c.miss.length || c.dup.length, t = `${c.count}問` + (c.miss.length ? ` ・ 欠番 ${c.miss.join('、')}` : '') + (c.dup.length ? ` ・ 番号の重複 ${c.dup.join('、')}` : '') + (bad ? '' : ' ・ 欠番なし');
  return el('div', { className: 'sec' }, el('input', { type: 'checkbox', checked: !S.off.has(c.sec), title: '書き出す', 'aria-label': 'この企画を書き出す', onchange() { edit(() => this.checked ? S.off.delete(c.sec) : S.off.add(c.sec)); } }),
    el('input', { type: 'text', value: c.sec, placeholder: '企画名なし', 'aria-label': '企画名', onchange() { const v = this.value.trim(); edit(() => { S.rows.forEach(r => { if (r.sec === c.sec) r.sec = v; }); if (S.off.delete(c.sec)) S.off.add(v); }); } }), el('small', { className: bad ? 'bad' : '' }, t));
}
function field(r, k, cls) {
  const d = el('div', { className: cls + (r[k].includes(REVIEW) ? ' rv' : ''), role: 'textbox', 'aria-label': { no: '番号', q: '問題文', a: '解答' }[k], spellcheck: false }); d.textContent = r[k];
  d.setAttribute('contenteditable', 'plaintext-only'); if (d.contentEditable !== 'plaintext-only') d.setAttribute('contenteditable', 'true');
  d.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); d.blur(); } };
  d.onblur = () => { const v = d.textContent.replace(/\s*\n\s*/g, '').trim() || (k === 'no' ? '' : REVIEW); if (v !== r[k]) { const id = r.id; edit(() => { byId(id)[k] = v; }); } };
  return d;
}
function rowEl(r, need) {
  const changed = r.oq !== undefined && (r.q !== r.oq || r.a !== r.oa), e = el('div', { className: 'row' + (S.sel === r.id ? ' sel' : '') });
  e.dataset.id = r.id; e.append(field(r, 'no', 'n'), field(r, 'q', 'q'), field(r, 'a', 'a'));
  e.addEventListener('focusin', () => select(r.id)); e.addEventListener('click', () => select(r.id));
  const bar = el('div', { className: 'f' }); (need || []).forEach(t => bar.append(el('span', { className: 'flag' }, t)));
  const b = (t, f) => bar.append(el('button', { onmousedown: ev => ev.preventDefault(), onclick: f }, t));
  if (need && !r.q.includes(REVIEW) && !r.a.includes(REVIEW)) b('確認済みにする', () => edit(() => { byId(r.id).ok = true; }));
  if (r.pq && (norm(r.pq) !== norm(r.q) || (need || []).includes('解答が原文と違います'))) b('PDFの文に置き換える', () => edit(() => { const x = byId(r.id); x.q = x.pq; x.a = x.pa; }));
  if (changed) { bar.append(el('span', { className: 'flag' }, '修正済み')); b('元の文に戻す', () => edit(() => { const x = byId(r.id); x.q = x.oq; x.a = x.oa; })); }
  if (S.sel === r.id) { bar.append(el('span', { className: 'sp' })); ops(b, r); }
  if (bar.childNodes.length) e.append(bar); return e;
}
function ops(b, r) {
  const at = () => S.rows.findIndex(x => x.id === r.id);
  b('カーソルの位置で分ける', () => {
    const s = getSelection(), box = s.anchorNode?.parentElement?.closest?.('.q'), i = s.anchorOffset;
    if (!box || +box.parentElement.dataset.id !== r.id || i < 1 || i >= r.q.length) { say('問題文の、分けたい位置にカーソルを置いてから押してください。'); return; }
    say(''); edit(() => { const x = byId(r.id); S.rows.splice(at() + 1, 0, { ...x, id: S.next++, no: '', q: x.q.slice(i).trim(), a: REVIEW, flags: [], oq: undefined, pq: undefined }); x.q = x.q.slice(0, i).trim(); });
  });
  b('次の行とつなぐ', () => { const n = S.rows[at() + 1]; if (!n) return; edit(() => { const x = byId(r.id), j = (a, c) => a.includes(REVIEW) ? c : c.includes(REVIEW) ? a : a + c; x.q = j(x.q, n.q); x.a = j(x.a, n.a); S.rows.splice(at() + 1, 1); }); });
  b('下に追加', () => edit(() => S.rows.splice(at() + 1, 0, { id: S.next++, sec: r.sec, no: '', q: REVIEW, a: REVIEW, flags: [], page: r.page })));
  b('削除', () => edit(() => S.rows.splice(at(), 1)));
}
function select(id) {
  if (S.sel === id) return; const old = document.querySelector('.row.sel'), or = byId(S.sel); S.sel = id;
  const swap = (e, r) => { if (!e || !r) return; const f = e.querySelector('.f'); f?.remove(); const n = rowEl(r, S.st.need.get(r.id)).querySelector('.f'); if (n) e.append(n); };
  if (old) { old.classList.remove('sel'); swap(old, or); }
  const r = byId(id), e = document.querySelector(`.row[data-id="${id}"]`); e?.classList.add('sel'); swap(e, r); if (r?.page) S.page = r.page; draw();
}
function typoCard(t) {
  const r = byId(t.id), a = Math.max(0, t.i - 24), fixed = t.to === null ? t.text : t.text.slice(0, t.i) + t.to + t.text.slice(t.i + t.from.length);
  const box = el('input', { value: fixed, 'aria-label': '修正案', oninput() { ok.disabled = this.value === t.text; } });
  const ok = el('button', { className: 'pri', disabled: fixed === t.text, onclick() { edit(() => { byId(t.id)[t.field] = box.value.trim() || REVIEW; }); } }, '直す');
  const c = el('div', { className: 'ty', tabIndex: -1 }, el('p', { className: 'k' }, `${r.sec ? r.sec + ' ' : ''}${r.no}番の${t.field === 'q' ? '問題文' : '解答'} ・ ${t.why}${t.to === null ? '(文を書き換えると直せます)' : ''}`),
    el('p', {}, (a ? '…' : '') + t.text.slice(a, t.i), el('mark', {}, t.from.trim() ? t.from : '空白'), t.to === null ? '' : ` → `, t.to === null ? '' : el('mark', {}, t.to === '' ? '削除' : t.to), t.text.slice(t.i + t.from.length, t.i + t.from.length + 24) + '…'),
    el('div', {}, box, ok, el('button', { onclick() { edit(() => S.kept.add(t.key)); } }, 'そのまま')));
  c.addEventListener('focusin', () => { S.sel = t.id; if (r.page) { S.page = r.page; draw(); } }); c.addEventListener('mouseenter', () => { S.sel = t.id; if (r.page) { S.page = r.page; draw(); } }); return c;
}
const logTable = rows => rows.length ? el('table', { className: 'lg' }, el('tbody', {}, ...rows.map(l => el('tr', {}, el('td', {}, l.page ? `p.${l.page}` : ''), el('td', {}, l.why + (l.no ? ` ${l.no}番` : '')), el('td', {}, l.text))))) : el('p', { className: 'empty' }, '除いた文はありません。');

/* ---------- 原文のページ ---------- */
let drawing = 0, drawn = '', task = null;
async function draw() {
  $('pg').hidden = $('sheet').hidden = !S.pdf; $('nopdf').hidden = !!S.pdf; if (!S.pdf) return;
  $('pn').textContent = `${S.page} / ${S.pdf.numPages}`; $('pv').disabled = S.page <= 1; $('nx').disabled = S.page >= S.pdf.numPages;
  const r = byId(S.sel), k = S.name + '|' + S.pdf.fingerprints[0] + S.page, me = ++drawing;
  if (k !== drawn) {
    task?.cancel(); const page = await S.pdf.getPage(S.page); if (me !== drawing) return;
    const w = Math.max(300, $('right').clientWidth - 22) * Math.min(devicePixelRatio || 1, 2), v = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width }), c = $('cv');
    c.width = v.width; c.height = v.height; drawn = ''; task = page.render({ canvasContext: c.getContext('2d'), viewport: v });
    try { await task.promise; drawn = k; } catch { return; } if (me !== drawing) return;
  }
  const mk = $('mark'); mk.hidden = !(r && r.page === S.page && r.H && r.y1);
  if (!mk.hidden) { mk.style.top = (1 - r.y1 / r.H) * 100 + '%'; mk.style.height = (r.y1 - r.y0) / r.H * 100 + '%'; const R = $('right'), y = (1 - r.y1 / r.H) * $('sheet').clientHeight; if (y < R.scrollTop || y > R.scrollTop + R.clientHeight - 120) R.scrollTop = Math.max(0, y - 80); }
}
$('pv').onclick = () => { S.page--; draw(); }; $('nx').onclick = () => { S.page++; draw(); };

/* ---------- 書き出し ---------- */
const picked = () => S.rows.filter(r => !S.off.has(r.sec));
const o = () => ({ book: $('book').value, merge: $('merge').checked });
function summary() {
  const r = ankiCSV(picked(), o()), n = r.skipped.map(x => (x.sec ? x.sec + ' ' : '') + (x.no || '番号なし'));
  $('sum').textContent = `Anki用 ${r.out.length}枚` + (r.merged ? ` ・ 重複${r.merged}問をまとめました` : '') + (!$('merge').checked && S.st.dup.size ? ' ・ Ankiは同じ問題文を1枚として扱います' : '') + (n.length ? ` ・ 未確定の${n.length}問を除きます(${n.slice(0, 5).join('、')}${n.length > 5 ? ' ほか' : ''})` : '');
  $('csv').disabled = !r.out.length;
}
function save(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
const fname = () => ($('book').value.trim() || '問題集').replace(/[\\/:*?"<>|]/g, '_');
$('csv').onclick = () => save(fname() + '.csv', ankiCSV(picked(), o()).text);
$('tsv').onclick = () => save(fname() + '_表.tsv', toTSV(picked()));
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(toTSV(picked())); $('copy').textContent = 'コピーしました'; } catch { $('copy').textContent = 'コピーできません'; } setTimeout(() => $('copy').textContent = '表をコピー', 1800); };
$('book').oninput = () => { S.bookEdited = true; summary(); }; $('merge').onchange = summary;

/* ---------- 入力 ---------- */
for (const i of ['pick', 'pick2']) $(i).onchange = e => { open(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('over'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('over'); open([...e.dataTransfer.files].find(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')); });
$('btnPaste').onclick = () => { $('ta').value = ''; $('dPaste').returnValue = 'x'; $('dPaste').showModal(); }; $('dPaste').onclose = () => { if ($('dPaste').returnValue === 'ok') paste($('ta').value); };
const SET = { sMode: 'mode', sRubyQ: 'rubyQ', sRubyA: 'rubyA', sEx: 'excludeRe', sNum: 'numberRe', sAns: 'answerRe' };
$('btnSet').onclick = () => { for (const k in SET) $(k).value = opt[SET[k]]; $('dSet').returnValue = 'x'; $('dSet').showModal(); };
$('dSet').onclose = async () => {
  const v = $('dSet').returnValue; if (v !== 'ok' && v !== 'reset') return;
  const n = { ...DEFAULTS }; if (v === 'ok') for (const k in SET) n[SET[k]] = $(k).value;
  try { [n.numberRe, n.answerRe, ...n.excludeRe.split('\n')].forEach(s => new RegExp(s)); } catch { say('正規表現の書き方に誤りがあります。設定は変えていません。'); return; }
  opt = n; try { localStorage.setItem('quiz-anki-opt', JSON.stringify(opt)); } catch {}
  await run(null);
};
addEventListener('beforeunload', e => { if (S.undo.length) e.preventDefault(); });

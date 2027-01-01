import { REVIEW, dupKey } from './extract.js';
const cell = s => '"' + String(s).replace(/\r?\n/g, ' ').replace(/"/g, '""') + '"';
const tag = s => String(s).trim().replace(/[\s\u3000]+/g, '_');
export function ankiRows(rows, { book = '', merge = true } = {}) {
  const out = [], seen = new Map(), skipped = []; let merged = 0;
  for (const r of rows) {
    if (r.q.includes(REVIEW) || r.a.includes(REVIEW)) { skipped.push(r); continue; }
    const s = tag(r.sec || ''), tags = [];
    if (tag(book)) tags.push(tag(book));
    if (s) tags.push(s);
    if (r.no) tags.push((s || tag(book) || '問題') + '_' + String(r.no).padStart(3, '0'));
    const k = dupKey(r);
    if (merge && seen.has(k)) { const o = seen.get(k); for (const t of tags) if (!o.tags.includes(t)) o.tags.push(t); merged++; continue; }
    const o = { q: r.q, a: r.a, tags }; seen.set(k, o); out.push(o);
  }
  return { out, skipped, merged };
}
export function ankiCSV(rows, opt) {
  const r = ankiRows(rows, opt);
  return { ...r, text: '#separator:Comma\n#html:false\n#tags column:3\n' + r.out.map(o => [o.q, o.a, o.tags.join(' ')].map(cell).join(',')).join('\n') + '\n' };
}
export const toTSV = rows => '企画名\t数字\t問題文\t解答\n' + rows.map(r => [r.sec, r.no, r.q, r.a].map(s => String(s).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n') + '\n';

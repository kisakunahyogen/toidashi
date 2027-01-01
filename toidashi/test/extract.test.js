// 架空の問題で作ったPDFを使うテスト
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extract, selfCheck, verify, parseTSV, REVIEW } from '../src/extract.js'; import { ankiCSV, toTSV } from '../src/output.js'; import { findTypos } from '../src/typos.js';
const load = f => getDocument({ data: new Uint8Array(fs.readFileSync(new URL(f, import.meta.url))), verbosity: 0 }).promise;
test('表の形の問題集', async () => {
  const r = await extract(await load('table.pdf'), OPS);
  assert.deepEqual(selfCheck(r.rows).map(c => [c.sec, c.count, c.miss.length, c.dup.length]), [['1R 架空の企画', 14, 0, 0], ['2R 架空の企画', 14, 0, 0]]);
  const x = r.rows[2]; assert.equal(x.q, '架空の音楽家 星見がAC/DCを聴いて作ったという、架空の曲は何でしょう？'); assert.equal(x.a, '『月光(げっこう)の庭』');
  for (const y of r.rows) { assert.ok(y.q.endsWith('何でしょう？')); assert.ok(!/【/.test(y.a) && y.a !== REVIEW); }
});
test('目印の形の問題集', async () => {
  const r = await extract(await load('marker.pdf'), OPS);
  assert.equal(r.used, 'marker'); assert.equal(r.rows.length, 25); assert.equal(r.rows[0].sec, '架空の問題集');
  r.rows.forEach((y, i) => { assert.equal(y.a, `まくら山${i + 1}（まくらやま）`); assert.ok(y.q.startsWith('架空の国') && y.q.endsWith('といわれる山は何でしょう？'), y.q); });
});
test('貼り付けた表の照合と欠番', async () => {
  const r = await extract(await load('table.pdf'), OPS), rows = parseTSV(toTSV(r.rows));
  assert.equal(verify(rows, r.corpus).size, 0);
  rows[4].q = rows[4].q.replace('住民', '市民'); rows.splice(7, 1);
  assert.deepEqual([...verify(rows, r.corpus).keys()], [5]); assert.deepEqual(selfCheck(rows)[0].miss, ['8']);
});
test('Anki用CSV', () => {
  const rows = [{ sec: '1R 早押し', no: '1', q: '「"A"」とは？', a: '甲' }, { sec: '決勝', no: '2', q: '「"A"」 とは？', a: '甲' }, { sec: '決勝', no: '3', q: '乙？', a: REVIEW }];
  const c = ankiCSV(rows, { book: '架空 問題集' }); assert.equal(c.merged, 1); assert.equal(c.skipped.length, 1);
  assert.equal(c.text.split('\n')[3], '"「""A""」とは？","甲","架空_問題集 1R_早押し 1R_早押し_001 決勝 決勝_002"');
});
test('誤植候補', () => {
  const t = findTypos([{ id: 1, q: '活躍したた人をを表すカ一ドは「何でしょう？', a: '東(ののか)' }]); assert.deepEqual(t.map(x => x.from).sort(), ['したた', 'をを', '一', '「'].sort());
});

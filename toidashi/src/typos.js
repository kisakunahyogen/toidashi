// 形だけで判断できる誤植の候補。{field, from, to, why} を返す(直すかどうかは利用者が決める)
const RULES = [
  [/をを/g, 'を', '「を」の重複'], [/がが(?=[^っん])/g, 'が', '「が」の重複'], [/にに(?=[^ゃゅょ])/g, 'に', '「に」の重複'],
  [/(?<![そこあもど])のの(?=[^しち])/g, 'の', '「の」の重複'], [/でで(?=[^きん])/g, 'で', '「で」の重複'],
  [/したた(?![かめりるれまえっいび])/g, 'した', '「た」の重複'],
  [/。。+/g, '。', '句点の重複'], [/、、+/g, '、', '読点の重複'], [/、。|。、/g, '。', '句読点の連続'], [/？？+/g, '？', '「？」の重複'],
  [/(?<=[ァ-ヶ])一(?=[ァ-ヶ])/g, 'ー', '漢字の「一」と長音'],
  [/(?<=[ァ-ヶー])口(?=[ァ-ヶー])/g, 'ロ', '漢字の「口」とカタカナ'], [/(?<=[ァ-ヶー])力(?=[ァ-ヶー])/g, 'カ', '漢字の「力」とカタカナ'],
  [/(?<=[ァ-ヶー])工(?=[ァ-ヶー])/g, 'エ', '漢字の「工」とカタカナ'], [/(?<=[ァ-ヶー])夕(?=[ァ-ヶー])/g, 'タ', '漢字の「夕」とカタカナ'],
  [/(?<=[ァ-ヶー])べ(?=[ァ-ヶー])/g, 'ベ', 'ひらがなの「べ」'], [/(?<=[ァ-ヶー])ぺ(?=[ァ-ヶー])/g, 'ペ', 'ひらがなの「ぺ」'],
  [/(?<=[ぁ-ん一-龥])ヘ(?=[ぁ-ん一-龥、])/g, 'へ', 'カタカナの「ヘ」'],
  [/[ \u3000]+(?=[、。・？」』）])/g, '', '記号の前の空白'], [/(?<=[「『（])[ \u3000]+/g, '', '記号の後の空白'],
  [/[\u2e80-\u2fdf]/g, c => c.normalize('NFKC'), 'PDFの文字化け(部首の文字)'],
];
const PAIRS = { '」': '「', '』': '『', '）': '（', ')': '(', '】': '【', '〉': '〈', '》': '《', '〕': '〔' };
const OPEN = new Set(Object.values(PAIRS));
export function findTypos(rows) {
  const all = rows.flatMap(r => [r.q, r.a]), out = [];
  const jpGap = /(?<=[ぁ-んァ-ヶー一-龥」』])[ \u3000](?=[ぁ-んァ-ヶー一-龥「『])/g;
  const spaced = rows.filter(r => r.q.search(jpGap) >= 0).length > rows.length * 0.08;   // 空白を「間」として使う問題集では指摘しない
  const half = all.join('').match(/[0-9]/g)?.length || 0, full = all.join('').match(/[０-９]/g)?.length || 0;
  for (const r of rows) for (const field of ['q', 'a']) {
    const s = r[field]; if (!s || s === '[REVIEW_NEEDED]') continue;
    const add = (i, n, to, why) => out.push({ id: r.id, field, i, from: s.slice(i, i + n), to, why, text: s, key: `${r.id}|${field}|${why}|${i}|${s}` });
    const yomi = [...s.matchAll(/[（(][ぁ-んー・\s]+[）)]/g)].map(m => [m.index, m.index + m[0].length]);   // 読み仮名の中は重複を調べない
    for (const [re, to, why] of RULES) for (const m of s.matchAll(re)) if (!(why.includes('の重複') && yomi.some(([b, e]) => m.index >= b && m.index < e))) add(m.index, m[0].length, typeof to === 'function' ? to(m[0]) : to, why);
    if (!spaced) for (const m of s.matchAll(jpGap)) add(m.index, m[0].length, '', '文の途中の空白');
    if (half > full * 5) for (const m of s.matchAll(/[０-９]+/g)) add(m.index, m[0].length, m[0].normalize('NFKC'), '全角の数字');
    const st = [];
    [...s.matchAll(/[「」『』（）()【】〈〉《》〔〕]/g)].forEach(m => {
      const c = m[0];
      if (OPEN.has(c)) st.push(m); else if (st.length && st[st.length - 1][0] === PAIRS[c]) st.pop();
      else add(m.index, 1, null, 'カッコの対応がない');
    });
    for (const m of st) add(m.index, 1, null, 'カッコの対応がない');
  }
  return out;
}

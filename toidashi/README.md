# トイダシ

「問い」を「取り出す」サイト。クイズの問題集PDFから問題文と解答を取り出し、確認・修正してAnki用CSVに保存するサイトです。PDFはブラウザの中だけで処理し、外部には送信しません。

## 公開のしかた(GitHub Pages)

1. `toidashi` という名前の新しいリポジトリに、このフォルダの中身をすべて置く
2. Settings → Pages → Source を「Deploy from a branch」、Branch を `main` / `(root)` にして保存する
3. `https://(GitHubのユーザー名).github.io/toidashi/` で開けるようになる

`index.html` だけで動くので、ダブルクリックで開いて手元で使うこともできます。

## 使いかた

1. PDFを画面に置く
2. 「要確認」と「誤植候補」を見て、必要なら直す
3. 問題集名(タグ)を確かめて「Anki用CSVを保存」
4. Ankiの「ファイル」→「読み込む」でCSVを選ぶ。1列目が表面、2列目が裏面、3列目がタグになる

AIなどで作った「企画名・数字・問題文・解答」のタブ区切りの表は「表を貼り付ける」で取り込めます。PDFも開くと、原文と違う行や抜けている問題がわかります。

## 対応していないもの

文字データのないPDF(スキャン画像)、縦書き、2段組み。変換ミスや事実の誤りは検出しません。

## リポジトリに置かないもの

問題集のPDF、書き出したCSV・TSV、参加者の名前。`.gitignore` でPDFとCSV・TSVを除いてあります(`test/` のPDFは架空の問題です)。

## 開発

    npm install
    npm run build   # src/ から index.html を作る
    npm test

PDFの読み取りには [PDF.js](https://mozilla.github.io/pdf.js/)(Apache License 2.0)を同梱しています。

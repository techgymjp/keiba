# ストア用スクリーンショット（15 言語）

ゲームを自動で操作して各言語の画面を撮り、上に説明文（`docs/store/play/captions.json` の `cap`）を入れて
`docs/store/play/<ストアの言語>/screenshots/1-fanfare.png 〜 5-season.png`（1920×1080）を作ります。

```sh
cd tools/store-shots
node serve.js ../.. 8099 &          # リポジトリを http://localhost:8099 で配信
./run.sh ja                         # out/ja/ に撮影（ダービーに勝つまでやり直す。?speed= を使うので Web 版のコードで撮る）
for l in en es pt-BR de fr it ko zh-TW id ru vi tr th ar; do ./run.sh $l; done
node compose.js                     # 説明文の帯を付けて docs/store/play に書き出す
```

- 撮影では見栄えのために自馬の能力を上げています（`AB=1.18`。勝てないときは自動でやり直し）。
- Noto フォント（`fonts-noto-core` `fonts-noto-cjk`）が必要です。
- `out/` には確認用に乗り方・戦績ノートの画面も保存されます（はみ出しの確認用）。

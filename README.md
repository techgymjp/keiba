# ダービージョッキー 🏇

騎手目線で JRA の平地G1全24戦を駆け抜けるブラウザゲーム。

ファンファーレが鳴り、ゲートが開いたら、あなたは相棒の背中の上。
進路どり・追う／抑える（体重移動）・ムチを駆使して頂点を目指します。

## G1 全24戦（週1回）

JRA の平地G1全24戦を、G1のある週ごとに1戦ずつ戦います（日付は2025年の開催日程）。

| # | 日付 | レース | コース |
| --- | --- | --- | --- |
| 1 | 2/23 | フェブラリーステークス | 東京 ダ1600m |
| 2 | 3/30 | 高松宮記念 | 中京 芝1200m |
| 3 | 4/6 | 大阪杯 | 阪神 芝（内）2000m |
| 4 | 4/13 | 桜花賞 | 阪神 芝（外）1600m |
| 5 | 4/20 | 皐月賞 | 中山 芝2000m |
| 6 | 5/4 | 天皇賞（春） | 京都 芝（外）3200m |
| 7 | 5/11 | NHKマイルカップ | 東京 芝1600m |
| 8 | 5/18 | ヴィクトリアマイル | 東京 芝1600m |
| 9 | 5/25 | オークス | 東京 芝2400m |
| 10 | 6/1 | 日本ダービー | 東京 芝2400m |
| 11 | 6/8 | 安田記念 | 東京 芝1600m |
| 12 | 6/15 | 宝塚記念 | 阪神 芝（内）2200m |
| 13 | 9/28 | スプリンターズステークス | 中山 芝1200m |
| 14 | 10/19 | 秋華賞 | 京都 芝（内）2000m |
| 15 | 10/26 | 菊花賞 | 京都 芝（外）3000m |
| 16 | 11/2 | 天皇賞（秋） | 東京 芝2000m |
| 17 | 11/16 | エリザベス女王杯 | 京都 芝（外）2200m |
| 18 | 11/23 | マイルチャンピオンシップ | 京都 芝（外）1600m |
| 19 | 11/30 | ジャパンカップ | 東京 芝2400m |
| 20 | 12/7 | チャンピオンズカップ | 中京 ダ1800m |
| 21 | 12/14 | 阪神ジュベナイルフィリーズ | 阪神 芝（外）1600m |
| 22 | 12/21 | 朝日杯フューチュリティステークス | 阪神 芝（外）1600m |
| 23 | 12/27 | ホープフルステークス | 中山 芝2000m |
| 24 | 12/28 | 有馬記念 | 中山 芝2500m |

夏（7〜8月）や G1 のない週は飛ばして次の G1 へ進みます。年齢・性別の出走条件はゲームでは気にせず、相棒はすべての G1 に出走できます。
各コースは直線の長さ・コーナー半径・回り・芝/ダートを実際の競馬場に近づけて再現（直線の短い中山は前が有利、東京は末脚が生きる）。
24戦を終えるとシーズン総括。同じ相棒で翌年へ続きます（脚質は変わりません）。

## 遊び方

`index.html` をブラウザで開くだけ（ビルド不要・外部ライブラリなし）。

```sh
# ローカルサーバーで開く場合
python3 -m http.server 8000
# → http://localhost:8000/
```

| 操作 | キー | スマホ |
| --- | --- | --- |
| 進路（内へ／外へ） | ← / → | ◀ ▶ |
| 追う（前傾） | ↑ | 追う |
| 抑える（手綱を引く） | ↓ | 抑える |
| ムチ・スタート | Space | ムチ |
| 消音 / 一時停止 | M / Esc | ♪ |

## ゲームの核心：相棒の脚質を見抜く

相棒の脚質（**逃げ・先行・差し・追込**）は最初に決まり、乗り替わらない限り変わりません。
脚質は画面に表示されません。

- 合わない位置で走らせると、馬は **力んで** スタミナを浪費したり、**やる気をなくして** 末脚が鈍ったりします
- 合う位置ではリラックスしてスタミナを温存し、直線で持ち味の末脚を発揮します
- 手がかり：レース中の馬の様子、レース後の騎手コメント、戦績ノートの通過順と上がり3F
- **どこかのレースを勝つと脚質が判明** します

レース結果画面の「シェアする」で結果を共有できます（スマホはOSの共有シート、PCはXの投稿画面。最終戦の有馬記念はシーズン総括）。「結果をコピー」で文章をコピーすることもできます。共有文には Web 版のURL（https://techgymjp.github.io/keiba/ 。`js/game.js` の `SHARE_URL`）とハッシュタグ（各言語の `share.tag`。どの言語にも `#techgym`）が付きます。

データはブラウザ（localStorage）に保存されます。「新しい馬に乗り替わる」で脚質ごとリセット。

## 表示言語（15 言語）

日本語・英語・スペイン語・ポルトガル語（ブラジル）・ドイツ語・フランス語・イタリア語・韓国語・中国語（繁体字）・インドネシア語・ロシア語・ベトナム語・トルコ語・タイ語・アラビア語に対応しています。
端末の言語で自動で選び（対応していない言語は英語）、トップ画面の 🌐 メニューでいつでも切り替えられます（選んだ言語は保存）。Web 版だけは URL の `?lang=de` などでも指定できます（アプリには入れない）。
アラビア語は右から左に表示します（操作ボタンと計器の左右の並びはそのまま）。

- 画面の文言は **すべて `lang/<言語>.js`** にあります（レース名・競馬場・脚質・騎手コメント・馬名も）。コードには書かず、`I18N.t('キー')` で引きます。
- 言語を足すときは `lang/<言語>.js` を作り、`js/i18n.js` の `LANGS` と `index.html` の `<script>` に加えます。ある言語に無いキーは英語 → 日本語の順に使われます。
- 馬名（`names.a` / `names.b`）は日本語はカタカナ、ほかの言語は英語のつづりです。
- Android のアプリ名は `android/app/src/main/res/values-<言語>/strings.xml`（Google Play の登録名に合わせて、日本語「ダービージョッキー」、韓国語「더비 자키」、中国語「德比騎師」、それ以外は「Derby Jockey」）。

## Web 版の公開（GitHub Pages）

Web 版は **https://techgymjp.github.io/keiba/** で公開しています。既定ブランチに push すると、`.github/workflows/pages.yml` が `npm run build` で `www/` を作り、GitHub Pages に公開します（リポジトリの Settings → Pages → Source が「GitHub Actions」になっている必要があります）。
アプリ（Android / iOS）には `npm run build:app` で、Web 版だけの部分（Google Play へのリンクなど）を取り除いたものを入れます（`docs/IOS_BUILD.md` の「Web 版だけの部分をアプリに入れない」）。

以前の公開先の Vercel（`vercel.json`）は、Google Play・AdMob に登録した URL が指している場合に備えて、プロジェクトを残しています。

## Android 版（Google Play 配布用）

[Capacitor](https://capacitorjs.com/) でゲームのファイルをアプリ内に同梱しているため、ネットにつながっていなくても遊べます。

- 横画面固定・全画面表示（ステータスバー／ナビゲーションバーを隠す）
- プレイ中は画面が暗くならない
- 起動するとトップ画面（ロゴ・「はじめる」・言語の切り替え（🌐）・プライバシーポリシー）。「はじめる」で相棒と次走の画面へ
- 相棒の画面の「← トップへ戻る」、結果画面の「トップへ」、一時停止の「レースをやめる」でトップ画面に戻る
- Android の戻るボタン：レース中は一時停止、乗り方・戦績ノート → 相棒の画面 → トップ画面 → アプリを終了。結果画面ではトップ画面へ
- 別のアプリに切り替えると自動で一時停止し、音も止まる
- 「シェアする」は Android の共有メニューから LINE や X などを選べる
- 乗り方の説明はタッチ操作のボタン名で表示
- タイトル画面にバージョン（`v1.0.0 (build 12)` など）とプライバシーポリシーへのリンクを表示

アプリ ID は `jp.techgym.keiba` です（Google Play に一度公開すると変更できません）。

### 広告（Google AdMob）

Android アプリでのみ広告を表示します（Web 版には広告は出ません）。

| 広告 | タイミング |
| --- | --- |
| バナー | トップ画面・相棒の画面・一時停止画面・結果画面の下（レース中は出さない） |
| インタースティシャル（全画面） | 新しいレースへ進むとき（出走する・次走）、タイトルへ戻るとき、一時停止から再開するとき。ただし前回から 60 秒以内は出さない（`js/ads.js` の `INTERSTITIAL_GAP_MS`） |
| リワード | 勝てなかったレースの結果画面で「広告を見て、このレースをやり直す」を選ぶと、結果を取り消して同じレースにもう一度挑戦（1 レース 1 回まで） |

- AdMob のアプリ ID は `android/app/src/main/res/values/strings.xml` の `admob_app_id`、広告ユニット ID（バナー・インタースティシャル・リワード）は `js/ads.js` の `UNITS.production` にあります。
- EU・英国など同意が必要な地域では、初回起動時に Google の同意確認画面が出ます。その地域では、タイトル画面の「広告の設定」から同意内容をいつでも変更できます。
- 動作確認用 APK（Release の `derby-jockey.apk`）は常に **Google のテスト広告** を表示します。自分でタップしても問題ありません。
- Google Play 用の .aab をビルドするときだけ、CI が `ADMOB_MODE=production` で本番の広告に切り替えます（`scripts/build-web.js` が `js/ads-config.js` を書き換えます）。
- 本番の広告を自分でタップするとアカウント停止の対象になるので注意してください。

### ビルド方法

**GitHub Actions（自動）**: Web 版や `android/` を変更して push すると、`.github/workflows/android.yml` が動作確認用の APK を作ります。
既定ブランチのビルドは GitHub の Release（`android-latest`）に自動で載るので、Android 端末で次の URL を開くか QR コードを読み取るだけで最新版をダウンロードできます。

https://github.com/techgymjp/keiba/releases/latest/download/derby-jockey.apk

<img src="docs/apk-qr.png" alt="APK ダウンロード用 QR コード" width="180">

ダウンロードした `derby-jockey.apk` を開き、「提供元不明のアプリ」のインストールを許可するとインストールできます。
動作確認用の署名鍵（`android/app/debug.keystore`）はリポジトリで固定しているので、新しいビルドもアンインストールせずに上書きインストールできます。
（Release に載る APK はデバッグ版です。Google Play には下の手順で作る署名済み .aab を使います）

**手元の PC（Android Studio）**:

```bash
npm ci
npm run android:sync   # Web ファイルを www/ にまとめて Android プロジェクトへコピー
npm run android:open   # Android Studio で開く
```

アイコンと起動画面は `assets/` の元画像から `npx @capacitor/assets generate --android` で生成しています。

### Google Play へ公開する手順

1. アップロード鍵（`upload.jks`）は他のアプリと同じものを使えます。GitHub のリポジトリの Settings → Secrets and variables → Actions に次の 4 つを登録する
   | 名前 | 内容 |
   | --- | --- |
   | `ANDROID_KEYSTORE_BASE64` | `base64 -i upload.jks \| tr -d '\n' \| pbcopy` でコピーした文字列 |
   | `ANDROID_KEYSTORE_PASSWORD` | キーストアのパスワード |
   | `ANDROID_KEY_ALIAS` | `upload` |
   | `ANDROID_KEY_PASSWORD` | 鍵のパスワード |
2. Actions の「Android build」を実行すると、署名済みの `derby-jockey-release-aab`（.aab）ができる
3. [Google Play Console](https://play.google.com/console) でアプリを作成し、.aab をアップロードする
   （ストア掲載情報・スクリーンショット・プライバシーポリシー・コンテンツのレーティングなどの入力が必要です。
   広告を入れているので「広告を含む」の申告と、データセーフティでの広告 ID の申告が必要です）

バージョン番号（versionCode）は Actions の実行回数が自動で使われます。表示用のバージョン名は `package.json` の `version` です。

## iOS 版（App Store 配布用）

Android 版と同じ Capacitor のプロジェクトに `ios/` を足しています（JET STRIKE と同じ構成）。Bundle ID は `jp.techgym.keiba`、iPhone 専用・横画面固定です。
ビルドと App Store への提出は Mac で行います。手順は `docs/IOS_BUILD.md` にあります。

- 広告は Android と同じ配置（バナー・インタースティシャル・リワード）。iOS 用の広告ユニットは `js/ads.js` の `UNITS.ios`、アプリ ID は `ios/App/App/Info.plist` の `GADApplicationIdentifier`
- 起動時に App Tracking Transparency の確認を出す（断られても広告は出る）
- ノッチ / Dynamic Island と角の丸みに HUD や操作ボタンがかからないよう、セーフエリアの内側に置く
- `npm run ios:sync`（テスト広告）／ `npm run ios:release`（本番広告。App Store 用）／ `npm run ios:open`
- `.github/workflows/ios.yml` が push のたびに、署名なしでシミュレーター向けにビルドできるかを確認する
- App Store 用の画像と掲載文は `docs/store/ios/`

## ライセンス

All rights reserved. 著作権はテックジム株式会社に帰属します。無断での複製・改変・再配布、Web サイトやアプリとしての公開を禁止します。ただし、テックジムの受講生が学習目的で複製・改変することは許可します（商用利用は不可。詳しくは `LICENSE`）。

## 構成

| ファイル | 役割 |
| --- | --- |
| `js/sim.js` | 競馬場・年間カレンダー・レースシミュレーション（脚質・スタミナ・位置取り・進路妨害・コーナーロス）。DOM非依存 |
| `js/view3d.js` | レースの 3D 描画（three.js / WebGL）。コース・スタンド・木・馬群を 3D で描く。WebGL が使えない端末や重すぎる端末では、`render.js` の 2D の描画に戻る |
| `js/horse3d.js` | 馬と騎手の 3D モデル（基本図形の組み合わせ）とギャロップの動き |
| `js/lib/three.module.min.js` | three.js 0.170.0（MIT。`js/lib/three.LICENSE.txt`） |
| `js/lib/addons/` | three.js のカメラ効果の部品（光のにじみ・仕上げ。MIT） |
| `textures/` | 3D の空・芝・ダートの写真素材（CC0。出どころは `textures/CREDITS.txt`） |
| `js/render.js` | 2D の描画（WebGL が使えないとき）、手元の手綱・手・ムチ、ミニマップ |
| `js/audio.js` | WebAudio による合成音（オリジナルのファンファーレ、蹄音、歓声、ムチ、ゲート） |
| `js/game.js` | 進行管理、入力、実況、HUD、セーブ |
| `js/i18n.js` | 表示言語のしくみ（端末の言語から選ぶ・切り替え・日付や順位の書き方） |
| `lang/*.js` | 各言語の文言（15 言語） |
| `js/ads.js` / `js/ads-config.js` | AdMob 広告（Android アプリのみ） |
| `js/build-info.js` | タイトル画面に出すバージョン（ビルド時に生成） |
| `scripts/build-web.js` | Android 同梱・Vercel 公開用に `www/` を作る |
| `android/` | Android プロジェクト（Capacitor） |
| `tools/balance.js` | 脚質バランス検証（`node tools/balance.js [レース数] [fps] [レースid]`） |

`?speed=4` を URL に付けると早送り（動作確認用）。

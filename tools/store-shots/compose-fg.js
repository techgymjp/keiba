// フィーチャーグラフィック（1024×500）を 15 言語で作る: node compose-fg.js <背景の画像>
// 背景は 3D のレース画面（fg-bg.js で撮る）。左に（アラビア語は右に）タイトルとひとこと、反対側の下にアイコン
// アイコンは docs/store/play/icon-512.png（2026-12-23 に刷新した新しい絵）を使う
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');

const REPO = path.join(__dirname, '../..');
const bg = process.argv[2];
const listings = JSON.parse(fs.readFileSync(REPO + '/docs/store/listings/listings.json', 'utf8'));
const NAME = { 'ja-JP': 'ダービージョッキー', 'ko-KR': '더비 자키', 'zh-TW': '德比騎師' };
const FONT = { 'ja-JP': '"Noto Sans CJK JP"', 'ko-KR': '"Noto Sans CJK KR"', 'zh-TW': '"Noto Sans CJK TC"', th: '"Noto Sans Thai"', ar: '"Noto Sans Arabic"' };
const b64 = (f) => fs.readFileSync(f).toString('base64');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
  const img = 'data:image/png;base64,' + b64(bg);
  const icon = 'data:image/png;base64,' + b64(REPO + '/docs/store/play/icon-512.png');
  for (const [loc, l] of Object.entries(listings)) {
    const name = NAME[loc] || 'Derby Jockey';
    // ストアのタイトルから、ゲーム名でない方をひとことにする
    const sub = l.title.split(/\s*[:：]\s*/).find((s) => s && s !== name && !/Derby Jockey|ダービージョッキー|더비 자키|德比騎師/.test(s)) || '';
    const rtl = loc === 'ar';
    const subtitle = sub.charAt(0).toUpperCase() + sub.slice(1);
    await page.setContent(`<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><style>
      body{margin:0;width:1024px;height:500px;overflow:hidden;position:relative;font-family:${FONT[loc] || '"Noto Sans"'},"Noto Sans","Noto Sans CJK JP",sans-serif}
      .bg{position:absolute;inset:0;background:url(${img}) center/cover}
      .shade{position:absolute;inset:0;background:linear-gradient(${rtl ? 'to left' : 'to right'},rgba(6,22,12,.88) 0%,rgba(6,22,12,.66) 38%,rgba(6,22,12,0) 66%)}
      .txt{position:absolute;top:0;bottom:0;${rtl ? 'right' : 'left'}:56px;width:560px;display:flex;flex-direction:column;justify-content:center}
      h1{margin:0;color:#f3dc8e;font-weight:800;font-size:76px;line-height:1.1;text-shadow:0 3px 12px rgba(0,0,0,.6);white-space:nowrap}
      p{margin:14px 0 0;color:#fff;font-weight:700;font-size:38px;text-shadow:0 2px 8px rgba(0,0,0,.7);white-space:nowrap}
      img{position:absolute;bottom:34px;${rtl ? 'left' : 'right'}:40px;width:120px;height:120px;border-radius:26px;box-shadow:0 6px 20px rgba(0,0,0,.5)}
    </style><div class="bg"></div><div class="shade"></div><div class="txt"><h1 id="h"></h1><p id="p"></p></div><img src="${icon}">`);
    await page.evaluate(([n, s]) => { document.getElementById('h').textContent = n; document.getElementById('p').textContent = s; }, [name, subtitle]);
    await page.evaluate(() => document.fonts.ready);
    // はみ出さない大きさに
    await page.evaluate(() => {
      for (const [id, min] of [['h', 40], ['p', 22]]) {
        const e = document.getElementById(id);
        let s = parseFloat(getComputedStyle(e).fontSize);
        while (e.scrollWidth > 600 && s > min) { s -= 1; e.style.fontSize = s + 'px'; }
      }
    });
    const out = path.join(REPO, 'docs/store/play', loc, 'feature-graphic.png');
    await page.screenshot({ path: out });
    console.log(loc, name, '/', subtitle);
  }
  await b.close();
})();

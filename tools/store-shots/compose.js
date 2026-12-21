// ストア用スクリーンショット（上に説明文の帯、下にゲーム画面）: node compose.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');

const REPO = path.join(__dirname, '../..');
const caps = JSON.parse(fs.readFileSync(REPO + '/docs/store/play/captions.json', 'utf8'));
// ストアの言語 → ゲームの言語
const GAME = { 'ja-JP': 'ja', 'en-US': 'en', 'es-419': 'es', 'pt-BR': 'pt-BR', 'de-DE': 'de', 'fr-FR': 'fr', 'it-IT': 'it', 'ko-KR': 'ko', 'zh-TW': 'zh-TW', id: 'id', 'ru-RU': 'ru', vi: 'vi', 'tr-TR': 'tr', th: 'th', ar: 'ar' };
const SHOTS = ['1-fanfare', '2-gate', '3-stretch', '4-result', '5-season'];
const FONT = { 'ja-JP': '"Noto Sans CJK JP"', 'ko-KR': '"Noto Sans CJK KR"', 'zh-TW': '"Noto Sans CJK TC"', th: '"Noto Sans Thai"', ar: '"Noto Sans Arabic"' };
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  for (const [loc, c] of Object.entries(caps)) {
    const g = GAME[loc];
    const dir = path.join(REPO, 'docs/store/play', loc, 'screenshots');
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < SHOTS.length; i++) {
      const img = 'data:image/png;base64,' + fs.readFileSync(path.join(process.env.SHOTS_DIR || path.join(__dirname, 'out'), g, SHOTS[i] + '.png')).toString('base64');
      await page.setContent(`<!doctype html><html lang="${g}" dir="${loc === 'ar' ? 'rtl' : 'ltr'}"><style>
        body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#0b1a10;position:relative;font-family:${FONT[loc] || '"Noto Sans"'},"Noto Sans","Noto Sans CJK JP",sans-serif}
        .bg{position:absolute;left:-60px;top:120px;width:2040px;height:1100px;background:url(${img}) center/cover;filter:blur(28px) brightness(.45)}
        .band{position:absolute;left:0;top:0;width:1920px;height:176px;background:linear-gradient(#0d2b17,#11391f);display:flex;align-items:center;justify-content:center}
        .line{position:absolute;left:0;top:176px;width:1920px;height:4px;background:linear-gradient(90deg,#c9a94e,#bfa04a,#c9a94e)}
        h1{margin:0;color:#f3dc8e;font-weight:700;font-size:72px;white-space:nowrap;letter-spacing:.01em}
        img{position:absolute;left:189px;top:196px;width:1542px;height:868px;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
      </style><div class="bg"></div><div class="band"><h1 id="t"></h1></div><div class="line"></div><img src="${img}">`);
      await page.evaluate((txt) => { document.getElementById('t').textContent = txt; }, c.cap[i]);
      await page.evaluate(() => document.fonts.ready);
      // 1 行に収まるまで小さく
      const w = await page.evaluate(() => {
        const h = document.getElementById('t'); let s = 72;
        while (h.scrollWidth > 1800 && s > 44) { s -= 1; h.style.fontSize = s + 'px'; }
        return h.scrollWidth;
      });
      if (w > 1800) throw new Error(`${loc} ${i}: caption too wide`);
      await page.screenshot({ path: path.join(dir, SHOTS[i] + '.png') });
    }
    console.log(loc, 'ok');
  }
  await b.close();
})();

// 各言語のゲーム画面を 3D の描画で撮る: node capture3d.js <lang> <outdir>
// ソフトウェア描画（SwiftShader）では遅いので、ゲートが開いた後と直線の後はレースを早送りする
const { chromium } = require('playwright');
const lang = process.argv[2], out = process.argv[3];
const fs = require('fs'); fs.mkdirSync(out, { recursive: true });
const NAME = { ja: 'ゴールドペガサス' }[lang] || 'Gold Pegasus';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(lang, 'pageerror', e.message));
  await ctx.addInitScript(([lang, name]) => {
    const places = [2, 1, 4, 3, 1, 5, 2, 6, 3];
    const ids = ['february','takamatsunomiya','osaka','oka','satsuki','tennoSpring','nhkMile','victoriaMile','oaks'];
    const dates = [[2,23],[3,30],[4,6],[4,13],[4,20],[5,4],[5,11],[5,18],[5,25]];
    const memos = ['fwdSmall','comfort','backSmall','fastFinish','comfort','backBig','fastFinish','slowFinish','comfort'];
    const races = places.map((p, i) => ({ year: 1, raceId: ids[i], month: dates[i][0], day: dates[i][1], raceName: '', place: p, passing: '5-5-4-3', last3f: 34.2 + i * 0.1, last3fRank: (i % 5) + 1, time: 95 + i, memo: { k: memos[i], r: 2 } }));
    const save = { horse: { name, style: 'sashi', ability: 1.018 }, races, wins: 2, titles: [], season: { year: 1, idx: 9, results: places.map((p) => ({ place: p })) }, calVer: 2, lastSeason: null, revealed: false };
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('derby-jockey-save-v2', JSON.stringify(save));
        localStorage.setItem('derby-jockey-lang', lang);
        sessionStorage.setItem('seeded', '1');
      }
    } catch (e) {}
  }, [lang, NAME]);
  await page.goto(`http://localhost:8099/index.html?speed=3&lang=${lang}`);
  await page.waitForFunction(() => window.View3D, null, { timeout: 30000 });
  await page.evaluate(() => View3D.ready());
  // 撮影用：ソフトウェア描画で遅くても 2D に戻らないように
  await page.evaluate(() => { const v = window.View3D; window.View3D = Object.assign({}, v, { setLowQuality() {}, lowQuality: false }); });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/0-top.png` });
  await page.click('#btn-enter');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/5-season.png` });
  // 勝たせる（撮影用）
  await page.evaluate((ab) => { const o = Sim.createRace; Sim.createRace = (h, s, d) => (window.__race = o(Object.assign({}, h, { ability: ab }), s, d)); }, +(process.env.AB || 1.1));
  await page.click('#btn-start');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${out}/1-fanfare.png` });
  await page.mouse.click(480, 270);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${out}/2-gate-in.png` });
  // ゲートが開いたらムチ
  const startMsg = await page.evaluate(() => I18N.t('msg.start'));
  for (let i = 0; i < 2000; i++) {
    const ph = await page.evaluate(() => document.getElementById('center-msg').textContent);
    if (ph === startMsg) break; await page.waitForTimeout(30);
  }
  await page.keyboard.press('Space');
  // ゲートを出た直後（馬群の中）を 2 枚目にする
  await page.waitForTimeout(7000);
  await page.screenshot({ path: `${out}/2-gate.png` });
  // 直線の手前（残り 560m）まで早送り
  await page.evaluate(() => {
    const r = window.__race;
    for (let i = 0; i < 60 * 400 && r.course.length - r.player.s > 560; i++) Sim.step(r, { effort: 0.5, steer: 0, whip: false }, 1 / 60);
  });
  // 最後の直線（残り 450m を切ったら）
  let shot = false;
  for (let i = 0; i < 3000; i++) {
    const rem = await page.evaluate(() => +document.querySelector('#hud-dist .big').textContent);
    if (rem < 520) await page.keyboard.down('ArrowUp');
    if (!shot && rem > 0 && rem < 430) {
      await page.waitForTimeout(50);
      await page.screenshot({ path: `${out}/3-stretch.png` });
      shot = true;
      // ゴールまで早送り
      await page.evaluate(() => {
        const r = window.__race;
        for (let i = 0; i < 60 * 120 && !r.player.finished; i++) Sim.step(r, { effort: 1, steer: 0, whip: i % 90 === 0 }, 1 / 60);
      });
    }
    if (await page.evaluate(() => !document.getElementById('result').classList.contains('hidden'))) break;
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/4-result.png` });
  const won = await page.evaluate(() => document.querySelector('#res-headline .place').classList.contains('win'));
  // 乗り方・戦績ノート（はみ出し確認用）
  await page.evaluate(() => document.getElementById('btn-totitle').click());
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/6-title-after.png` });
  await page.evaluate(() => document.getElementById('btn-help').click()); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/7-help.png`, fullPage: true });
  await page.evaluate(() => { const p = document.querySelector('#help .panel'); p.style.maxHeight = 'none'; document.querySelector('#help').style.alignItems = 'flex-start'; });
  await page.setViewportSize({ width: 960, height: 1400 });
  await page.screenshot({ path: `${out}/7-help-full.png` });
  await page.setViewportSize({ width: 960, height: 540 });
  await page.evaluate(() => { document.querySelector('#help .back').click(); document.getElementById('btn-history').click(); }); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/8-history.png` });
  console.log(lang, 'won', won, 'stretch', shot);
  if (!won) process.exitCode = 2;
  await browser.close();
})();

// フィーチャーグラフィックの背景（3D のレース画面、ボタンなし）を撮る: node fg-bg.js → fgbg-0.png
// その後 node compose-fg.js fgbg-0.png
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:8099/index.html?lang=ja');
  await p.waitForFunction(() => window.View3D);
  await p.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await p.waitForTimeout(100);
  await p.evaluate(async () => { View3D.init(document.getElementById('view3d')); await View3D.ready(); });
  const V = [['arima', 150, 1, -6, 0, 2.6]];
  for (let k = 0; k < V.length; k++) {
    await p.evaluate(([id, t, pk, ds, dx, hh]) => {
      document.querySelectorAll('.screen, #hud').forEach((e) => e.classList.add('hidden')); document.querySelectorAll('button').forEach((e) => (e.style.visibility = 'hidden'));
      const cv = document.getElementById('view3d'); cv.style.visibility = 'visible';
      document.getElementById('view').getContext('2d').clearRect(0, 0, 9999, 9999);
      const def = Sim.CALENDAR.find((d) => d.id === id);
      const race = Sim.createRace({ name: 'x', style: 'senko', ability: 1.0 }, 4242, def);
      for (let i = 0; i < t * 60; i++) Sim.step(race, { effort: 0, steer: 0, whip: false }, 1 / 60);
      const ref = race.horses.slice().sort((a, b) => b.s - a.s)[pk];
      race.horses.forEach((h) => (h.isPlayer = false));
      View3D.setRace(race, def);
      for (let i = 0; i < 12; i++) {
        if (i) Sim.step(race, { effort: 0, steer: 0, whip: false }, 1 / 60);
        View3D.render({ W: innerWidth, H: innerHeight, dpr: 1, time: t + i / 60, cam: { s: ref.s + ds, x: ref.x + dx, h: hh }, pov: true, labels: false, speed: ref.v });
      }
    }, V[k]);
    await p.waitForTimeout(200);
    await p.screenshot({ path: `fgbg-${k}.png`, timeout: 180000 });
  }
  console.log(errs.length ? errs : 'ok');
  await b.close();
})();

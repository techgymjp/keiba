// 騎手目線の疑似3D描画
(function () {
  'use strict';
  const OFF = 120; // 負の距離（ゲート後方）用オフセット
  let C = null; // 現在のコース
  let TX, TY, TH;

  // ---- コースの世界座標（内ラチ基準, 1m 刻み） ----
  // 左回りは左へ、右回りは右へ曲がる。w（内ラチからの距離）は常にコースの外側へ。
  function setCourse(course) {
    if (C === course) return;
    C = course;
    const n = Math.ceil(course.length) + OFF + 420;
    TX = new Float64Array(n);
    TY = new Float64Array(n);
    TH = new Float64Array(n);
    let x = 0, y = 0, th = 0;
    for (let i = 0; i < n; i++) {
      const s = i - OFF;
      TX[i] = x; TY[i] = y; TH[i] = th;
      const k = (Sim.curveOverlap(course, s, s + 1) * course.dir) / course.radius;
      const mid = th + k / 2;
      x += Math.cos(mid);
      y += Math.sin(mid);
      th += k;
    }
    mapBounds = null;
    homeTh = trackAt(course.length - 150).th;
  }
  let homeTh = 0;

  function trackAt(s) {
    let p = s + OFF;
    if (p < 0) p = 0;
    if (p > TX.length - 2) p = TX.length - 2;
    const i = Math.floor(p), f = p - i;
    return {
      x: TX[i] + (TX[i + 1] - TX[i]) * f,
      y: TY[i] + (TY[i + 1] - TY[i]) * f,
      th: TH[i] + (TH[i + 1] - TH[i]) * f,
    };
  }
  // s, w(内ラチから外への距離) → 世界座標
  function worldAt(s, w) {
    const t = trackAt(s);
    const d = C.dir;
    return { x: t.x + d * w * Math.sin(t.th), y: t.y - d * w * Math.cos(t.th), th: t.th };
  }

  // 枠の色（帽子）
  const FRAME_COLORS = ['#ffffff', '#ffffff', '#222222', '#e0262b', '#1f5fd1', '#f2d22e', '#2c9a48', '#f08a1c', '#f59ac0'];
  const COATS = ['#7a4524', '#55301a', '#a5532a', '#2a1c14', '#9e8f84', '#8a4b22'];
  const SILK_COLORS = ['#c8102e', '#0033a0', '#ffd100', '#00843d', '#7f3f98', '#ff6a13', '#ffffff', '#111111', '#e10098', '#00a3e0', '#8b5a2b', '#a4d65e'];

  function hash(n) {
    n = (n ^ 61) ^ (n >>> 16);
    n = n + (n << 3);
    n = n ^ (n >>> 4);
    n = Math.imul(n, 0x27d4eb2d);
    return (n ^ (n >>> 15)) >>> 0;
  }
  function horseLook(h, seed) {
    const r = hash(h.num * 7919 + seed);
    return {
      coat: COATS[r % COATS.length],
      silk1: h.isPlayer ? '#0b3d91' : SILK_COLORS[(r >>> 4) % SILK_COLORS.length],
      silk2: h.isPlayer ? '#ffd23f' : SILK_COLORS[(r >>> 9) % SILK_COLORS.length],
      pattern: h.isPlayer ? 1 : (r >>> 14) % 4,
      cap: FRAME_COLORS[h.frame],
      phase: ((r >>> 18) % 100) / 100,
      socks: (r >>> 25) % 16 < 5 ? (r >>> 21) & 15 : 0, // 白い脚（ビット＝脚）
    };
  }

  // ---- 色の小道具 ----
  const _rgb = {}, _col = {};
  function rgbOf(c) {
    let v = _rgb[c];
    if (!v) {
      const n = parseInt(c.slice(1), 16);
      v = _rgb[c] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    return v;
  }
  // f < 0 で暗く、f > 0 で明るく
  function shade(c, f) {
    const key = c + f;
    let v = _col[key];
    if (!v) {
      const [r, g, b] = rgbOf(c), t = f < 0 ? 0 : 255, a = Math.abs(f);
      v = _col[key] = `rgb(${Math.round(r + (t - r) * a)},${Math.round(g + (t - g) * a)},${Math.round(b + (t - b) * a)})`;
    }
    return v;
  }
  // 遠くの色をかすみの色へ寄せる（t は 0.04 刻みにまとめて使い回す）
  function hazeCol(c, hz, t) {
    const q = Math.round(t * 25);
    if (!q) return c;
    const key = c + '|' + hz + '|' + q;
    let v = _col[key];
    if (!v) {
      const [r, g, b] = rgbOf(c), a = q / 25;
      v = _col[key] = `rgb(${Math.round(r + (hz[0] - r) * a)},${Math.round(g + (hz[1] - g) * a)},${Math.round(b + (hz[2] - b) * a)})`;
    }
    return v;
  }
  // 毛色に合うたてがみ・尾の色
  function maneOf(coat) {
    return coat === '#9e8f84' ? '#d8d2c8' : shade(coat, -0.62);
  }

  // 背景（遠景）を一度だけ生成
  let bgCanvas = null, bgKey = '';
  function buildBackground(period, hgt) {
    const key = period + 'x' + hgt;
    if (bgKey === key) return;
    bgKey = key;
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = period;
    bgCanvas.height = hgt;
    const g = bgCanvas.getContext('2d');
    const rnd = Sim.mulberry32(42);
    // 山並み（遠い山ほど空の色に近く、淡い）
    const ridge = (col, base, amp, rough) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, hgt);
      let y = hgt * base, v = 0;
      for (let x = 0; x <= period; x += 6) {
        v = v * 0.86 + (rnd() - 0.5) * rough;
        y += v * hgt;
        y = Math.min(hgt * (base + amp), Math.max(hgt * (base - amp), y));
        const wrapFix = x > period - 240 ? (hgt * base - y) * ((x - (period - 240)) / 240) : 0;
        g.lineTo(x, y + wrapFix);
      }
      g.lineTo(period, hgt);
      g.fill();
    };
    ridge('#b6c6d4', 0.3, 0.16, 0.05);
    ridge('#99adbf', 0.48, 0.14, 0.04);
    // 街並み（窓の並びと、日の当たる面・陰の面）
    for (let i = 0; i < 90; i++) {
      const bx = rnd() * period, bw = 8 + rnd() * 28, bh = hgt * (0.1 + rnd() * 0.32);
      const tone = 168 + Math.floor(rnd() * 34);
      g.fillStyle = `rgb(${tone},${tone + 8},${tone + 15})`;
      g.fillRect(bx, hgt - bh, bw, bh);
      g.fillStyle = 'rgba(60,70,90,0.18)';
      g.fillRect(bx + bw * 0.62, hgt - bh, bw * 0.38, bh);
      g.fillStyle = 'rgba(70,85,110,0.22)';
      for (let wy = hgt - bh + 3; wy < hgt - 4; wy += 4) g.fillRect(bx + 2, wy, bw - 4, 1);
    }
    // 木立（丸い茂みを重ね、上は明るく下は暗く）
    const tg = g.createLinearGradient(0, hgt * 0.55, 0, hgt);
    tg.addColorStop(0, '#4f7d45');
    tg.addColorStop(1, '#2c5229');
    for (let x = 0; x < period; x += 4) {
      const th = hgt * (0.1 + 0.12 * Math.abs(Math.sin(x * 0.013) + Math.sin(x * 0.047) * 0.5) + rnd() * 0.06);
      const r = th * (0.45 + rnd() * 0.25);
      g.fillStyle = tg;
      g.beginPath();
      g.arc(x, hgt - th * 0.5, r, 0, Math.PI * 2);
      g.fill();
      if (rnd() < 0.5) {
        g.fillStyle = 'rgba(150,190,120,0.22)';
        g.beginPath();
        g.arc(x - r * 0.3, hgt - th * 0.5 - r * 0.35, r * 0.45, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = '#2b4f29';
    g.fillRect(0, hgt - hgt * 0.08, period, hgt * 0.08);
  }

  // 雲（ふくらみのある積雲。空ごとに一度だけ作る）
  let cloudKey = '', cloudSprites = [];
  function buildClouds(SK) {
    if (cloudKey === SK.cloud) return;
    cloudKey = SK.cloud;
    cloudSprites = [];
    const rnd = Sim.mulberry32(7);
    for (let n = 0; n < 5; n++) {
      const cw = 360, ch = 140;
      const cv = document.createElement('canvas');
      cv.width = cw;
      cv.height = ch;
      const g = cv.getContext('2d');
      const puffs = [];
      const cnt = 12 + Math.floor(rnd() * 6);
      const span = 0.55 + rnd() * 0.4;
      for (let i = 0; i < cnt; i++) {
        const t = rnd();
        const hump = Math.sin(Math.PI * t);
        const r = 14 + (10 + rnd() * 26) * hump;
        const x = cw / 2 + (t - 0.5) * (cw - 90) * span;
        puffs.push([x, ch - 32 - r * (0.35 + rnd() * 0.5) - hump * 18 * rnd(), r]);
      }
      // 平らな底
      puffs.push([cw / 2, ch - 30, 0, (cw - 90) * span * 0.5]);
      const grad = g.createLinearGradient(0, 20, 0, ch - 30);
      grad.addColorStop(0, SK.cloud);
      grad.addColorStop(1, SK.cloudShade);
      g.save();
      g.beginPath();
      g.rect(0, 0, cw, ch - 30);
      g.clip();
      g.fillStyle = grad;
      g.beginPath();
      for (const [x, y, r, ew] of puffs) {
        if (ew) {
          g.moveTo(x + ew, y);
          g.ellipse(x, y, ew, 16, 0, 0, Math.PI * 2);
          continue;
        }
        g.moveTo(x + r, y);
        g.arc(x, y, r, 0, Math.PI * 2);
      }
      g.fill();
      // 日の当たる縁
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.beginPath();
      for (const [x, y, r] of puffs) {
        if (!r) continue;
        g.moveTo(x - r * 0.15 + r * 0.6, y - r * 0.25);
        g.arc(x - r * 0.15, y - r * 0.25, r * 0.6, 0, Math.PI * 2);
      }
      g.fill();
      g.restore();
      cloudSprites.push(cv);
    }
  }

  function inHome(s) {
    return Sim.inHome(C, s);
  }

  // 空の色（昼・夕暮れ・ナイター）
  // sun: 太陽の向き（ホームストレッチの向きからの角度）と高さ、影の長さ（物の高さに対する比）
  const SKIES = {
    day: { top: '#2f78d0', mid: '#79afe6', bottom: '#d8ebf8', cloud: '#ffffff', cloudShade: '#c3cfdf', haze: [206, 222, 236], hazeMax: 0.32,
      sun: { rel: 2.4, alt: 0.75, glow: '255,250,230', ga: 0.25, disc: null }, shadowLen: 0.45, shadowA: 0.3, tint: null },
    dusk: { top: '#3e4f8f', mid: '#b98a9a', bottom: '#f8c88c', cloud: '#ffe0bc', cloudShade: '#a98190', haze: [240, 192, 150], hazeMax: 0.42,
      sun: { rel: -0.5, alt: 0.035, glow: '255,175,95', ga: 0.75, disc: '#fff3d0' }, shadowLen: 2.6, shadowA: 0.32, tint: 'rgba(255,140,60,0.08)' },
    night: { top: '#050a1f', mid: '#0e1636', bottom: '#1f2b52', cloud: '#3a4266', cloudShade: '#1c2240', haze: [40, 50, 80], hazeMax: 0.5,
      sun: null, shadowLen: 0.3, shadowA: 0.35, tint: 'rgba(5,10,40,0.38)' },
  };
  let sunAz = 0; // 太陽の方位（世界座標）
  let P = null, SKY = null, ctx0 = null;
  let LQ = false; // 軽量表示（影・芝の粒・近い馬の細部・太陽の光を省く）
  function setLowQuality(v) {
    LQ = !!v;
    window.Render.lowQuality = LQ;
  }
  let glowCanvas = null, glowKey = ''; // 描画中の投影関数と空

  // ---- メイン描画 ----
  // st: { race, cam:{s,x,h,yaw,roll}, rider:{...}, gate, time }
  function draw(ctx, W, H, st) {
    const cam = st.cam;
    const F = Math.max(W * 0.62, H * 0.62);
    const horizon = H * (W < H ? 0.4 : 0.44) + (cam.pitch || 0) * H;
    const cx = W / 2;
    const ct = worldAt(cam.s, cam.x);
    const thc = ct.th - (cam.yaw || 0);
    const cos = Math.cos(thc), sin = Math.sin(thc);
    const camH = cam.h;

    function project(px, py, h) {
      const dx = px - ct.x, dy = py - ct.y;
      const fwd = dx * cos + dy * sin;
      const lat = dx * sin - dy * cos;
      return { fwd, sx: cx + (lat / fwd) * F, sy: horizon + ((camH - h) / fwd) * F, k: F / fwd };
    }
    function projSW(s, w, h) {
      const p = worldAt(s, w);
      return project(p.x, p.y, h || 0);
    }

    ctx0 = ctx;
    ctx.save();
    if (cam.roll) {
      ctx.translate(cx, H * 0.7);
      ctx.rotate(cam.roll);
      ctx.translate(-cx, -H * 0.7);
    }

    // 空
    const SK = SKIES[st.sky] || SKIES.day;
    SKY = SK;
    P = project;
    const sky = ctx.createLinearGradient(0, horizon - H * 0.7, 0, horizon);
    sky.addColorStop(0, SK.top);
    sky.addColorStop(0.6, SK.mid);
    sky.addColorStop(1, SK.bottom);
    ctx.fillStyle = sky;
    ctx.fillRect(-W, -H, W * 3, horizon + H + 2);
    const period = Math.round(Math.PI * 2 * F);
    const scroll = ((-thc * F) % period + period) % period;
    // 太陽（光のにじみ）
    let sunX = null, sunY = 0;
    if (SK.sun && !LQ) {
      sunAz = homeTh + SK.sun.rel * (C ? C.dir : 1);
      let da = thc - sunAz;
      da = ((da + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      if (Math.abs(da) < 1.3) {
        sunX = cx + Math.tan(da) * F;
        sunY = horizon - Math.tan(SK.sun.alt) * F;
        const R = H * 0.75;
        if (glowKey !== SK.sun.glow) {
          glowKey = SK.sun.glow;
          glowCanvas = document.createElement('canvas');
          glowCanvas.width = glowCanvas.height = 128;
          const g = glowCanvas.getContext('2d');
          const gl = g.createRadialGradient(64, 64, 0, 64, 64, 64);
          gl.addColorStop(0, `rgba(${SK.sun.glow},${SK.sun.ga})`);
          gl.addColorStop(0.25, `rgba(${SK.sun.glow},${SK.sun.ga * 0.4})`);
          gl.addColorStop(1, `rgba(${SK.sun.glow},0)`);
          g.fillStyle = gl;
          g.fillRect(0, 0, 128, 128);
        }
        // 地平線より下は地面で隠れるので、見える部分だけ貼る
        const x0 = Math.max(-W * 0.1, sunX - R), x1 = Math.min(W * 1.1, sunX + R);
        const y0 = sunY - R, y1 = Math.min(horizon + 2, sunY + R);
        if (x1 > x0 && y1 > y0) {
          const s2 = 128 / (R * 2);
          ctx.drawImage(glowCanvas, (x0 - sunX + R) * s2, (y0 - sunY + R) * s2, (x1 - x0) * s2, (y1 - y0) * s2, x0, y0, x1 - x0, y1 - y0);
        }
        if (SK.sun.disc) {
          ctx.fillStyle = SK.sun.disc;
          ctx.beginPath();
          ctx.arc(sunX, sunY, H * 0.035, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // 雲
    buildClouds(SK);
    for (let i = 0; i < 9; i++) {
      const bx = ((i * period) / 9 + scroll * 0.98) % period - period / 2 + cx;
      const spr = cloudSprites[i % cloudSprites.length];
      const sc = (0.75 + (i % 4) * 0.22) * (H / 540);
      const cw = spr.width * sc, chh = spr.height * sc;
      for (const k of [0, period, -period]) {
        const x = bx + k;
        if (x < -cw || x > W + cw) continue;
        const y = horizon - H * (0.2 + (i % 3) * 0.085);
        ctx.drawImage(spr, x - cw / 2, y - chh * 0.75, cw, chh);
      }
    }
    // 遠景
    const bgH = Math.round(H * 0.16);
    buildBackground(period, bgH);
    for (let x = scroll - period; x < W + period; x += period) {
      ctx.drawImage(bgCanvas, x - period / 2 + cx - Math.floor((cx) / period) * period, horizon - bgH + 1);
    }
    // 地平線のかすみ
    const hz = SK.haze;
    const hg = ctx.createLinearGradient(0, horizon - bgH * 1.3, 0, horizon + 2);
    hg.addColorStop(0, `rgba(${hz[0]},${hz[1]},${hz[2]},0)`);
    hg.addColorStop(1, `rgba(${hz[0]},${hz[1]},${hz[2]},${SK.hazeMax * 0.8})`);
    ctx.fillStyle = hg;
    ctx.fillRect(-W, horizon - bgH * 1.3, W * 3, bgH * 1.3 + 2);
    // 地面の基本色
    ctx.fillStyle = hazeCol('#4f8a3c', hz, SK.hazeMax);
    ctx.fillRect(-W, horizon, W * 3, H * 2);

    // セグメント（遠い順に描くため、全要素を奥行きで並べ替える）
    const DRAW = 260;
    const back = Math.abs(cam.yaw || 0) > 0.2 ? 140 : 0;
    const segs = [];
    // 区切りは世界座標の格子に固定（カメラが動いても模様がちらつかない）
    let s = Math.ceil((cam.s + 0.6 - back) / 1.5) * 1.5;
    while (s < cam.s + DRAW) {
      segs.push(s);
      const d = Math.abs(s - cam.s);
      const step = d < 30 ? 1.5 : d < 100 ? 3 : 6;
      s = (Math.floor(s / step + 1e-6) + 1) * step;
    }
    const WS = [-70, -26, -9, -0.8, C.width + 1.5, 40];
    const rows = segs.map((sv) => WS.map((w) => projSW(sv, w, 0)));
    const ops = [], groundOps = [], shadowOps = [];
    const fogOf = (d) => Math.min(1, Math.max(0, (d - 25) / 230)) ** 0.8 * SK.hazeMax;
    const NEAR = 0.3;
    const ok4 = (a, b, c, d) => a.fwd > NEAR && b.fwd > NEAR && c.fwd > NEAR && d.fwd > NEAR;
    for (let i = segs.length - 1; i > 0; i--) {
      const sFar = segs[i], sNear = segs[i - 1];
      const far = rows[i], near = rows[i - 1];
      const band = Math.floor((sFar + sNear) / 12) % 2 === 0;
      const depth = Math.max(projSW(sFar, 10, 0).fwd, projSW(sNear, 10, 0).fwd);
      if (depth > NEAR) {
        const fog = fogOf(depth);
        groundOps.push({ d: depth, f: () => {
          // ダートのレースは本馬場が砂、外側が芝コース。芝のレースは内側にダートコース
          const cols = C.surface === 'dirt'
            ? [band ? '#4c8a3a' : '#478437', band ? '#4c8a3a' : '#478437', band ? '#5b9a42' : '#55943e', band ? '#b08a5e' : '#a88257', band ? '#3f9b3a' : '#378f33']
            : [band ? '#4c8a3a' : '#478437', band ? '#9b7650' : '#94704a', band ? '#5b9a42' : '#55943e', band ? '#3f9b3a' : '#378f33', band ? '#4d8d3e' : '#48873a'];
          for (let j = 0; j < 5; j++) {
            if (ok4(far[j], far[j + 1], near[j + 1], near[j])) quad(ctx, far[j], far[j + 1], near[j + 1], near[j], hazeCol(cols[j], hz, fog));
          }
          // 近くの地面に、芝の色むら・砂の粒
          if (depth < 22 && !LQ) {
            for (let j = 1; j < 5; j++) {
              const a = far[j], b = far[j + 1], c = near[j + 1], d = near[j];
              if (!ok4(a, b, c, d)) continue;
              const sand = C.surface === 'dirt' ? j === 3 : j === 1;
              const sz = Math.max(1, Math.min(6, d.k * 0.035));
              let hh = hash(Math.round(sFar * 4) * 31 + j);
              for (let i = 0; i < 7; i++) {
                hh = hash(hh + i);
                const u = (hh & 1023) / 1023, v = ((hh >>> 10) & 1023) / 1023;
                const top = lerpP(a, b, u), bot = lerpP(d, c, u);
                const q = lerpP(top, bot, v);
                ctx.fillStyle = sand ? ((hh >>> 20) & 1 ? 'rgba(90,60,35,0.35)' : 'rgba(230,205,160,0.3)') : ((hh >>> 20) & 1 ? 'rgba(20,60,15,0.28)' : 'rgba(170,220,120,0.18)');
                ctx.fillRect(q.sx, q.sy, sz * (sand ? 1 : 2.4), sand ? sz : sz * 0.45);
              }
            }
          }
          // 決勝線
          if (sFar >= C.length && sNear < C.length) {
            const a = projSW(C.length, -0.8, 0), b = projSW(C.length, C.width + 1.5, 0);
            const a2 = projSW(C.length + 0.4, -0.8, 0), b2 = projSW(C.length + 0.4, C.width + 1.5, 0);
            if (ok4(a, b, a2, b2)) quad(ctx, a2, b2, b, a, 'rgba(255,255,255,0.85)');
          }
        } });
      }
      for (const w of [-0.8, C.width + 1.5]) {
        const dd = projSW((sFar + sNear) / 2, w, 0).fwd;
        if (dd > NEAR) ops.push({ d: dd - 0.01, f: () => rail(ctx, projSW, sFar, sNear, w) });
      }
      // ハロン棒・ゴール板
      for (let m = 200; m < C.length; m += 200) {
        const ps = C.length - m;
        if (ps < sFar && ps >= sNear) ops.push({ d: projSW(ps, -1.6, 0).fwd, f: () => furlongPost(ctx, projSW, ps, m) });
      }
      if (C.length < sFar && C.length >= sNear) ops.push({ d: projSW(C.length, -2.2, 0).fwd, f: () => goalPost(ctx, projSW, C.length) });
      // スタンド・木
      if (inHome(sNear) && inHome(sFar)) {
        // スタンドは 6m 格子で別に描く
      } else if (Math.floor(sNear / 25) !== Math.floor(sFar / 25)) {
        const ts = Math.floor(sFar / 25) * 25, tw = 55 + (hash(Math.floor(sFar / 25)) % 30);
        const td = projSW(ts, tw, 0).fwd;
        ops.push({ d: td, f: () => tree(ctx, projSW, ts, tw) });
        if (td > NEAR) shadowOps.push(() => groundShadow(ts, tw, 9, 2.4));
      }
      if (Math.floor(sNear / 40) !== Math.floor(sFar / 40)) {
        const ts = Math.floor(sFar / 40) * 40 + 13, tw = -40 - (hash(Math.floor(sFar / 40) + 9) % 20);
        const td = projSW(ts, tw, 0).fwd;
        ops.push({ d: td, f: () => tree(ctx, projSW, ts, tw) });
        if (td > NEAR) shadowOps.push(() => groundShadow(ts, tw, 9, 2.4));
      }
      if (st.gateWorld && 0.5 < sFar && 0.5 >= sNear) ops.push({ d: projSW(0.5, 10, 0).fwd, f: () => gateWorld(ctx, projSW, st.race ? st.race.N : 18) });
    }
    // スタンド（6m 格子）
    for (let g = Math.floor((cam.s - back) / 6) * 6; g < cam.s + DRAW; g += 6) {
      const g0 = g, g1 = g + 6;
      if (!inHome(g0) || !inHome(g1)) continue;
      const dd = projSW(g + 3, 50, 0).fwd;
      if (dd > NEAR) ops.push({ d: dd, f: () => stands(ctx, projSW, g1, g0) });
    }
    // 馬
    if (st.race) {
      for (const h of st.race.horses) {
        if (h.isPlayer && !st.showPlayer) continue;
        const hs = h.s - 1.2;
        if (hs < cam.s - back || hs > cam.s + DRAW) continue;
        const d = projSW(hs, h.x, 0).fwd;
        if (d > 1.2) {
          ops.push({ d: d - 0.02, f: () => drawHorse(ctx, projSW, h, hs, st) });
          shadowOps.push(() => groundShadow(hs, h.x, 2.4, 0.5));
        }
      }
    }
    // 地面 → 影 → 立っている物（遠い順）
    groundOps.sort((a, b) => b.d - a.d);
    for (const op of groundOps) op.f();
    ctx.fillStyle = `rgba(20,30,20,${SK.shadowA})`;
    if (!LQ) for (const f of shadowOps) f();
    ops.sort((a, b) => b.d - a.d);
    for (const op of ops) op.f();
    if (SK.tint) {
      ctx.fillStyle = SK.tint;
      ctx.fillRect(-W, -H, W * 3, H * 3);
    }
    ctx.restore();
  }


  // 地面に落ちる影（高さ ht の物、幅 wd）。太陽と反対の向きへ伸ばす
  function groundShadow(s, w, ht, wd) {
    const b = worldAt(s, w);
    const L = ht * SKY.shadowLen;
    const dx = -Math.cos(sunAz), dy = -Math.sin(sunAz);
    const nx = -dy, ny = dx;
    const hw = wd / 2;
    const pts = [
      [b.x + nx * hw - dx * hw * 0.6, b.y + ny * hw - dy * hw * 0.6],
      [b.x + nx * hw * 0.8 + dx * L, b.y + ny * hw * 0.8 + dy * L],
      [b.x + dx * (L + hw * 0.6), b.y + dy * (L + hw * 0.6)],
      [b.x - nx * hw * 0.8 + dx * L, b.y - ny * hw * 0.8 + dy * L],
      [b.x - nx * hw - dx * hw * 0.6, b.y - ny * hw - dy * hw * 0.6],
    ];
    ctx0.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const q = P(pts[i][0], pts[i][1], 0);
      if (q.fwd < 0.5) return;
      if (i) ctx0.lineTo(q.sx, q.sy);
      else ctx0.moveTo(q.sx, q.sy);
    }
    ctx0.closePath();
    ctx0.fill();
  }

  function quad(ctx, a, b, c, d, color, seam) {
    ctx.fillStyle = color;
    if (seam) {
      // 隣の面との間に髪の毛ほどの隙間（斜めの線）が出ないよう、同色で縁取る
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
    }
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.lineTo(c.sx, c.sy);
    ctx.lineTo(d.sx, d.sy);
    ctx.closePath();
    ctx.fill();
    if (seam) ctx.stroke();
  }

  function rail(ctx, projSW, sFar, sNear, w) {
    const a = projSW(sFar, w, 1.0), b = projSW(sNear, w, 1.0);
    const a2 = projSW(sFar, w, 0.88), b2 = projSW(sNear, w, 0.88);
    if (a.fwd <= 0.3 || b.fwd <= 0.3) return;
    quad(ctx, a, b, b2, a2, '#ffffff');
    // 支柱
    const p0 = Math.ceil(sNear / 4) * 4;
    if (p0 < sFar) {
      const top = projSW(p0, w, 1), bot = projSW(p0, w, 0);
      if (top.fwd > 0.3) {
        ctx.strokeStyle = '#e8e8e8';
        ctx.lineWidth = Math.max(1, top.k * 0.08);
        ctx.beginPath();
        ctx.moveTo(top.sx, top.sy);
        ctx.lineTo(bot.sx, bot.sy);
        ctx.stroke();
      }
    }
  }

  function furlongPost(ctx, projSW, s, m) {
    const top = projSW(s, -1.6, 3.2), bot = projSW(s, -1.6, 0);
    if (top.fwd <= 0.5) return;
    const w = Math.max(2, top.k * 0.18);
    const segN = 6;
    for (let i = 0; i < segN; i++) {
      ctx.fillStyle = i % 2 ? '#ffffff' : '#d42a2a';
      const y0 = bot.sy + (top.sy - bot.sy) * (i / segN);
      const y1 = bot.sy + (top.sy - bot.sy) * ((i + 1) / segN);
      ctx.fillRect(top.sx - w / 2, y1, w, y0 - y1);
    }
    // 表示板
    const bw = top.k * 0.9, bh = top.k * 0.55;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(top.sx - bw / 2, top.sy - bh, bw, bh);
    ctx.fillStyle = '#c21d1d';
    ctx.font = `bold ${Math.max(6, bh * 0.75)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(m / 100), top.sx, top.sy - bh / 2);
  }

  function goalPost(ctx, projSW, s) {
    const top = projSW(s, -2.2, 6), bot = projSW(s, -2.2, 0);
    if (top.fwd <= 0.5) return;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, top.k * 0.2);
    ctx.beginPath();
    ctx.moveTo(bot.sx, bot.sy);
    ctx.lineTo(top.sx, top.sy);
    ctx.stroke();
    // 円盤
    ctx.fillStyle = '#e8262b';
    ctx.beginPath();
    ctx.arc(top.sx, top.sy, top.k * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(top.sx, top.sy, top.k * 0.55, 0, Math.PI * 2);
    ctx.fill();
    // 反対側のポール
    const t2 = projSW(s, C.width + 2.5, 5), b2 = projSW(s, C.width + 2.5, 0);
    ctx.beginPath();
    ctx.moveTo(b2.sx, b2.sy);
    ctx.lineTo(t2.sx, t2.sy);
    ctx.stroke();
  }

  const CROWD_BASE = ['#5d6476', '#6a655e', '#727786', '#565b68'];
  const CROWD_DOTS = ['#ffffff', '#e8d9b8', '#d0453f', '#f2c94c', '#3d6fb6', '#222222', '#f4a3a8'];
  function stands(ctx, projSW, sFar, sNear) {
    const W0 = 44;
    const f0 = projSW(sFar, W0, 0), n0 = projSW(sNear, W0, 0);
    const f1 = projSW(sFar, W0, 4), n1 = projSW(sNear, W0, 4);
    const f2 = projSW(sFar, W0 + 34, 22), n2 = projSW(sNear, W0 + 34, 22);
    const f3 = projSW(sFar, W0 - 2, 27), n3 = projSW(sNear, W0 - 2, 27);
    const f4 = projSW(sFar, W0 + 40, 30), n4 = projSW(sNear, W0 + 40, 30);
    // カメラ面に近い部分は巨大な斜めの板になるので描かない
    for (const p of [f0, n0, f1, n1, f2, n2, f3, n3, f4, n4]) if (p.fwd <= 4) return;
    quad(ctx, f0, n0, n1, f1, '#c9c4bb', true);
    // 観客席：落ち着いた地色 + 色とりどりの観客
    const rowsN = 4;
    for (let r = 0; r < rowsN; r++) {
      const a = lerpP(f1, f2, r / rowsN), b = lerpP(n1, n2, r / rowsN);
      const c = lerpP(n1, n2, (r + 1) / rowsN), d = lerpP(f1, f2, (r + 1) / rowsN);
      quad(ctx, a, b, c, d, CROWD_BASE[(r + Math.floor(sNear / 30)) % CROWD_BASE.length], true);
    }
    const area = Math.abs((n2.sx - f1.sx) * (n1.sy - f2.sy));
    const nDots = Math.min(60, Math.max(3, Math.floor(area / 180)));
    const sz = Math.max(1, Math.min(6, Math.min(n1.k, f1.k) * 0.3));
    let hh = hash(Math.round(sNear) * 7 + 1);
    for (let i = 0; i < nDots; i++) {
      hh = hash(hh + i);
      // 端から離して置く（隣の面に半分隠れて斜めに欠けないように）
      const u = 0.1 + 0.8 * ((hh & 1023) / 1023), v = 0.05 + 0.85 * (((hh >>> 10) & 1023) / 1023);
      const top = lerpP(f1, n1, u), bot = lerpP(f2, n2, u);
      const p = lerpP(top, bot, v);
      ctx.fillStyle = CROWD_DOTS[(hh >>> 20) % CROWD_DOTS.length];
      ctx.fillRect(p.sx, p.sy, sz, sz * 1.3);
    }
    // 屋根
    quad(ctx, f3, n3, n4, f4, '#d5dade', true);
    // 柱（12mおき）
    const pz = Math.ceil(sNear / 12) * 12;
    if (pz < sFar) {
      const pt = projSW(pz, W0 - 2, 27), pb = projSW(pz, W0, 4);
      if (pt.fwd > 0.3) {
        ctx.strokeStyle = '#8d9399';
        ctx.lineWidth = Math.max(1, pb.k * 0.25);
        ctx.beginPath();
        ctx.moveTo(pt.sx, pt.sy);
        ctx.lineTo(pb.sx, pb.sy);
        ctx.stroke();
      }
    }
  }
  function lerpP(a, b, t) {
    return { sx: a.sx + (b.sx - a.sx) * t, sy: a.sy + (b.sy - a.sy) * t };
  }

  // 木（形の違う数本をあらかじめ絵にしておき、拡大縮小して貼る）
  const treeSprites = [];
  function treeSprite(n) {
    if (treeSprites[n]) return treeSprites[n];
    const TW = 200, TH = 220, k = 18; // 1m = 18px、木の高さ 9m を 162px に
    const cv = document.createElement('canvas');
    cv.width = TW;
    cv.height = TH;
    const g = cv.getContext('2d');
    const bx = TW / 2, by = TH - 4, hgt = 9 * k, top = by - hgt;
    g.fillStyle = '#4a3220';
    g.beginPath();
    g.moveTo(bx - k * 0.32, by);
    g.lineTo(bx - k * 0.16, by - hgt * 0.5);
    g.lineTo(bx + k * 0.16, by - hgt * 0.5);
    g.lineTo(bx + k * 0.32, by);
    g.fill();
    const hs = hash(n * 977 + 13);
    const lobes = [[0, 0.55, 1], [-0.55, 0.45, 0.75], [0.55, 0.47, 0.78], [-0.25, 0.25, 0.7], [0.3, 0.22, 0.68], [0.05, 0.08, 0.6]];
    const tones = ['#25521f', '#2f6528', '#3d7a32', '#5a9446'];
    for (let t = 0; t < tones.length; t++) {
      g.fillStyle = tones[t];
      g.beginPath();
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lr] = lobes[i];
        const jit = (((hs >>> (i * 3)) & 7) - 3.5) * 0.04;
        const r = k * 2.1 * lr * (1 - t * 0.2);
        const x = bx + k * 2.3 * (lx + jit) - t * k * 0.35;
        const y = top + hgt * (ly + jit + 0.1) - t * k * 0.45;
        g.moveTo(x + r, y);
        g.arc(x, y, r, 0, Math.PI * 2);
      }
      g.fill();
    }
    return (treeSprites[n] = { cv, k, bx, by });
  }
  function tree(ctx, projSW, s, w) {
    const base = projSW(s, w, 0);
    if (base.fwd <= 1) return;
    const sp = treeSprite(hash(Math.round(s * 13 + w * 7)) % 4);
    const sc = base.k / sp.k;
    ctx.drawImage(sp.cv, base.sx - sp.bx * sc, base.sy - sp.by * sc, sp.cv.width * sc, sp.cv.height * sc);
  }

  function gateWorld(ctx, projSW, n) {
    const wEnd = 0.1 + n * 1.15;
    const a = projSW(0.5, -0.2, 2.8), b = projSW(0.5, wEnd, 2.8);
    const a0 = projSW(0.5, -0.2, 0);
    if (a.fwd < 0.5) return;
    ctx.fillStyle = '#2f7d4a';
    ctx.fillRect(a.sx, a.sy, b.sx - a.sx, (a0.sy - a.sy) * 0.18);
    for (let i = 0; i <= n; i++) {
      const w = 0.1 + i * 1.15;
      const t = projSW(0.5, w, 2.8), bt = projSW(0.5, w, 0);
      ctx.fillStyle = '#e8e8e8';
      ctx.fillRect(t.sx - t.k * 0.06, t.sy, t.k * 0.12, bt.sy - t.sy);
      if (i < n) {
        const m = projSW(0.5, w + 0.575, 2.6);
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.max(5, m.k * 0.35)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), m.sx, m.sy + m.k * 0.2);
      }
    }
  }

  // ---- 他馬（後ろ姿） ----
  // 寸法はメートル（地面から上へ）。m() で画面の大きさに
  const HIND = [[-1, 0], [1, 0.45]], FORE = [[-1, 1.6], [1, 2.1]];
  function drawHorse(ctx, projSW, h, s, st) {
    const p = projSW(s, h.x, 0);
    if (p.fwd < 1.2) return;
    const k = p.k;
    if (k < 0.6) return;
    const look = h._look || (h._look = horseLook(h, st.race.seed));
    const run = Math.min(1, h.v / 10);
    const gal = (st.time * (h.v / 7) + look.phase) * Math.PI * 2;
    const bob = Math.sin(gal * 2) * 0.06 * run;
    const X = p.sx, Y = p.sy;
    const m = (v) => v * k;
    const px = (dx) => X + dx * k;
    const py = (hh) => Y - hh * k;
    const coat = look.coat, mane = maneOf(coat);
    const fog = Math.min(1, Math.max(0, (p.fwd - 25) / 230)) ** 0.8 * SKY.hazeMax;

    // 遠い馬は簡単な形で
    if (k < 6) {
      ctx.fillStyle = hazeCol(coat, SKY.haze, fog);
      ctx.fillRect(px(-0.26), py(1.05), m(0.16), m(1.05));
      ctx.fillRect(px(0.1), py(1.05), m(0.16), m(1.05));
      ctx.beginPath();
      ctx.ellipse(X, py(1.38 + bob), m(0.42), m(0.4), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4f4f0';
      ctx.fillRect(px(-0.34), py(1.98 + bob), m(0.68), m(0.22));
      ctx.fillStyle = look.silk1;
      ctx.beginPath();
      ctx.ellipse(X, py(2.22 + bob), m(0.27), m(0.2), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.cap;
      ctx.beginPath();
      ctx.arc(X, py(2.5 + bob), m(0.13), 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const hi = k >= 26 && !LQ; // 近い馬だけ細部まで
    // 脚（gallop の位相で、持ち上がった脚は先が上へ折れて裏が見える）
    const leg = (side, off, isFore) => {
      const lift = Math.max(0, Math.sin(gal + off)) * run;
      const sx = side * (isFore ? 0.13 : 0.2);
      const top = isFore ? 1.0 : 1.15;
      const hock = (isFore ? 0.52 : 0.58) + lift * 0.22;
      const fet = 0.13 + lift * (isFore ? 0.62 : 0.5);
      const xin = -side * lift * 0.04;
      const base = isFore ? shade(coat, -0.3) : coat;
      const sock = look.socks & (1 << ((isFore ? 2 : 0) + (side > 0 ? 1 : 0)));
      ctx.fillStyle = hazeCol(base, SKY.haze, fog);
      ctx.beginPath();
      ctx.moveTo(px(sx - 0.1), py(top));
      ctx.lineTo(px(sx + 0.1), py(top));
      ctx.lineTo(px(sx + 0.055 + xin), py(hock));
      ctx.lineTo(px(sx + 0.04 + xin), py(fet));
      ctx.lineTo(px(sx - 0.04 + xin), py(fet));
      ctx.lineTo(px(sx - 0.06 + xin), py(hock));
      ctx.closePath();
      ctx.fill();
      if (sock && hi) {
        ctx.fillStyle = '#ecebe6';
        ctx.fillRect(px(sx - 0.045 + xin), py(fet + 0.22), m(0.09), m(0.22));
      }
      // 蹄（持ち上がると裏が見える）
      if (!hi) return;
      ctx.fillStyle = lift > 0.35 ? '#7d7468' : '#2a2420';
      ctx.beginPath();
      ctx.ellipse(px(sx + xin), py(fet - 0.03), m(0.06), m(lift > 0.35 ? 0.05 : 0.04), 0, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const [sd, off] of FORE) leg(sd, off, true);
    for (const [sd, off] of HIND) leg(sd, off, false);

    // 走るときに飛ぶ芝・砂
    if (run > 0.8 && hi) {
      const dirt = C.surface === 'dirt';
      if (dirt) {
        ctx.fillStyle = 'rgba(205,175,135,0.28)';
        ctx.beginPath();
        ctx.ellipse(X, py(0.25), m(0.7), m(0.28), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = dirt ? '#a07d55' : '#5c4a30';
      for (let i = 0; i < 5; i++) {
        const f = (st.time * 2.1 + look.phase + i * 0.21) % 1;
        const hh = hash(h.num * 31 + i);
        const dx = ((hh & 255) / 255 - 0.5) * 0.7;
        const up = f * (1 - f) * 4 * (0.35 + ((hh >>> 8) & 3) * 0.1);
        const sz = m(0.035 + f * 0.03);
        ctx.fillRect(px(dx * (1 + f)), py(up), sz, sz);
      }
    }

    // トモ（左右のふくらみ。左上から光が当たる）
    const rb = bob;
    const shapeRump = () => {
      ctx.beginPath();
      ctx.moveTo(px(0), py(1.71 + rb));
      ctx.bezierCurveTo(px(-0.12), py(1.81 + rb), px(-0.37), py(1.79 + rb), px(-0.43), py(1.55 + rb));
      ctx.bezierCurveTo(px(-0.48), py(1.32 + rb), px(-0.4), py(1.08 + rb), px(-0.25), py(0.97 + rb));
      ctx.lineTo(px(-0.04), py(1.04 + rb));
      ctx.lineTo(px(0.04), py(1.04 + rb));
      ctx.lineTo(px(0.25), py(0.97 + rb));
      ctx.bezierCurveTo(px(0.4), py(1.08 + rb), px(0.48), py(1.32 + rb), px(0.43), py(1.55 + rb));
      ctx.bezierCurveTo(px(0.37), py(1.79 + rb), px(0.12), py(1.81 + rb), px(0), py(1.71 + rb));
      ctx.closePath();
    };
    shapeRump();
    if (!hi) {
      ctx.fillStyle = hazeCol(coat, SKY.haze, fog);
      ctx.fill();
    } else {
    const rg = ctx.createRadialGradient(px(-0.16), py(1.58 + rb), m(0.03), px(-0.05), py(1.45 + rb), m(0.62));
    rg.addColorStop(0, hazeCol(shade(coat, 0.3), SKY.haze, fog));
    rg.addColorStop(0.6, hazeCol(coat, SKY.haze, fog));
    rg.addColorStop(1, hazeCol(shade(coat, -0.3), SKY.haze, fog));
    ctx.fillStyle = rg;
    ctx.fill();
    }
    // 真ん中の溝
    if (hi) {
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = Math.max(1, m(0.025));
    ctx.beginPath();
    ctx.moveTo(px(0), py(1.7 + rb));
    ctx.lineTo(px(0), py(1.08 + rb));
    ctx.stroke();
    }

    // 尻尾（付け根は細く、毛先へ広がる。走ると左右に揺れる）
    const sw = Math.sin(gal) * 0.12 * (0.4 + run);
    const tc = hazeCol(mane, SKY.haze, fog);
    ctx.fillStyle = tc;
    ctx.beginPath();
    ctx.moveTo(px(-0.045), py(1.7 + rb));
    ctx.bezierCurveTo(px(-0.06), py(1.45 + rb), px(-0.13 + sw * 0.4), py(1.2 + rb), px(-0.15 + sw), py(0.9 + rb));
    // 毛先のぎざぎざ
    for (let i = 0; i <= 6; i++) {
      const x = -0.15 + (0.3 * i) / 6 + sw;
      ctx.lineTo(px(x), py((i % 2 ? 0.86 : 0.93) + rb - Math.abs(i - 3) * 0.012));
    }
    ctx.bezierCurveTo(px(0.13 + sw * 0.4), py(1.2 + rb), px(0.06), py(1.45 + rb), px(0.045), py(1.7 + rb));
    ctx.closePath();
    ctx.fill();
    if (hi) {
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = Math.max(1, m(0.012));
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(px(i * 0.012), py(1.66 + rb));
        ctx.quadraticCurveTo(px(i * 0.03 + sw * 0.4), py(1.25 + rb), px(i * 0.05 + sw), py(0.92 + rb));
        ctx.stroke();
      }
    }

    // 鞍の下のゼッケン（トモの上に見える白い布）
    ctx.fillStyle = '#f4f4f0';
    ctx.beginPath();
    ctx.moveTo(px(-0.4), py(1.78 + rb));
    ctx.lineTo(px(0.4), py(1.78 + rb));
    ctx.lineTo(px(0.35), py(2.02 + rb));
    ctx.lineTo(px(-0.35), py(2.02 + rb));
    ctx.closePath();
    ctx.fill();
    if (k > 8) {
      ctx.fillStyle = '#111';
      ctx.font = `bold ${m(0.17)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(h.num), X, py(1.9 + rb));
    }

    // 騎手（前かがみ。追うと上体が上下する）
    const pump = h.effort > 0 ? Math.sin(gal * 2) * 0.05 : 0;
    const jb = rb * 0.3 + pump;
    // ブーツ（短いあぶみで膝が高い）
    for (const sd of [-1, 1]) {
      ctx.fillStyle = '#1c1c1c';
      ctx.beginPath();
      ctx.moveTo(px(sd * 0.36), py(1.72 + rb));
      ctx.lineTo(px(sd * 0.45), py(1.75 + rb));
      ctx.lineTo(px(sd * 0.42), py(2.04 + jb));
      ctx.lineTo(px(sd * 0.32), py(2.02 + jb));
      ctx.closePath();
      ctx.fill();
      if (hi) {
        ctx.fillStyle = '#b8935e';
        ctx.fillRect(px(sd * 0.375 - 0.05), py(2.04 + jb), m(0.1), m(0.04));
      }
      // 白いズボン（膝から尻）
      ctx.fillStyle = '#efeee8';
      ctx.beginPath();
      ctx.moveTo(px(sd * 0.32), py(2.02 + jb));
      ctx.lineTo(px(sd * 0.43), py(2.05 + jb));
      ctx.lineTo(px(sd * 0.34), py(2.18 + jb));
      ctx.lineTo(px(sd * 0.1), py(2.16 + jb));
      ctx.lineTo(px(sd * 0.1), py(2.06 + jb));
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#e2e0d8';
    ctx.beginPath();
    ctx.ellipse(X, py(2.12 + jb), m(0.2), m(0.08), 0, 0, Math.PI * 2);
    ctx.fill();
    // 背中（勝負服）
    const torso = () => {
      ctx.beginPath();
      ctx.moveTo(px(-0.17), py(2.12 + jb));
      ctx.bezierCurveTo(px(-0.26), py(2.2 + jb), px(-0.3), py(2.34 + jb), px(-0.26), py(2.42 + jb));
      ctx.quadraticCurveTo(px(0), py(2.5 + jb), px(0.26), py(2.42 + jb));
      ctx.bezierCurveTo(px(0.3), py(2.34 + jb), px(0.26), py(2.2 + jb), px(0.17), py(2.12 + jb));
      ctx.closePath();
    };
    torso();
    ctx.fillStyle = look.silk1;
    ctx.fill();
    if (hi) {
      ctx.save();
      torso();
      ctx.clip();
    }
    ctx.fillStyle = look.silk2;
    if (look.pattern === 1) {
      // 横じま
      for (const hy of [2.2, 2.34]) ctx.fillRect(px(-0.32), py(hy + 0.04 + jb), m(0.64), m(0.06));
    } else if (look.pattern === 2) {
      // 縦じま
      ctx.fillRect(px(-0.05), py(2.5 + jb), m(0.1), m(0.4));
    } else if (look.pattern === 3) {
      // たすき
      ctx.beginPath();
      ctx.moveTo(px(-0.3), py(2.4 + jb));
      ctx.lineTo(px(-0.16), py(2.46 + jb));
      ctx.lineTo(px(0.3), py(2.18 + jb));
      ctx.lineTo(px(0.16), py(2.12 + jb));
      ctx.closePath();
      ctx.fill();
    }
    // 服のしわと陰（右下を暗く）
    if (hi) {
    const tg = ctx.createLinearGradient(px(-0.3), py(2.45 + jb), px(0.3), py(2.12 + jb));
    tg.addColorStop(0, 'rgba(255,255,255,0.2)');
    tg.addColorStop(0.5, 'rgba(255,255,255,0)');
    tg.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = tg;
    ctx.fillRect(px(-0.32), py(2.52 + jb), m(0.64), m(0.42));
    ctx.restore();
    }
    // 肩と袖（腕は前へ伸びている）
    const sleeve = look.pattern === 1 || look.pattern === 2 ? look.silk2 : look.silk1;
    const arm = h.effort > 0 ? Math.sin(gal * 2 + 0.6) * 0.03 : 0;
    for (const sd of [-1, 1]) {
      ctx.fillStyle = sleeve;
      ctx.beginPath();
      ctx.ellipse(px(sd * 0.27), py(2.37 + jb + arm), m(0.085), m(0.075), 0, 0, Math.PI * 2);
      ctx.fill();
      if (!hi) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(px(sd * 0.29), py(2.34 + jb + arm), m(0.06), m(0.04), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 首と帽子（ヘルメットに枠の色のカバー）
    ctx.fillStyle = '#c99a78';
    ctx.fillRect(px(-0.05), py(2.53 + jb), m(0.1), m(0.06));
    ctx.fillStyle = look.cap;
    ctx.beginPath();
    ctx.ellipse(X, py(2.58 + jb), m(0.135), m(0.12), 0, 0, Math.PI * 2);
    ctx.fill();
    if (h.frame === 1 || h.frame === 2) {
      ctx.strokeStyle = '#999';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (hi) {
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath();
      ctx.ellipse(px(-0.04), py(2.63 + jb), m(0.06), m(0.04), -0.3, 0, Math.PI * 2);
      ctx.fill();
      // ゴーグルのゴム
      ctx.fillStyle = '#222';
      ctx.fillRect(px(-0.13), py(2.56 + jb), m(0.26), m(0.025));
    }
    // ムチ
    if (h.whipTimer > 0.4) {
      ctx.strokeStyle = '#222';
      ctx.lineWidth = Math.max(1, m(0.03));
      ctx.beginPath();
      ctx.moveTo(px(0.3), py(2.3 + jb));
      ctx.lineTo(px(0.62), py(1.75 + jb));
      ctx.stroke();
    }
    // 近い馬には馬名
    if (st.labels && k > 22 && k < 400) {
      const jy = py(2.75 + jb);
      ctx.font = `bold ${Math.min(16, 6 + k * 0.08)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      const label = h.num + ' ' + h.name;
      const tw = ctx.measureText(label).width;
      ctx.fillRect(X - tw / 2 - 4, jy - 16, tw + 8, 16);
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, X, jy - 8);
    }
  }

  // ---- 自分の馬（首・耳・手綱・手・ムチ） ----
  // rd: { gal, effort, steer, whipAnim(0..1), stamina, lean, coat }
  function drawRider(ctx, W, H, rd) {
    const u = (W < H ? H * 0.68 : Math.min(W, H * 1.4)) / 100;
    const cx = W / 2 + rd.steer * u * 3;
    const bob = Math.sin(rd.gal * 2) * u * 1.4;
    const headUp = rd.effort < 0 ? -u * 3 : rd.effort > 0 ? u * 2.5 : 0;
    const pump = rd.effort > 0 ? Math.sin(rd.gal * 2 + 0.6) * u * 3 : 0;
    const topY = H - u * 33 + bob + headUp + pump * 0.4;
    const coat = rd.coat || '#6b3c1e';
    const mane = maneOf(coat);
    const dark = shade(coat, -0.45), lite = shade(coat, 0.2);

    // 3D の描画のときは、首と頭は 3D で描くので、手綱と手だけ
    if (!rd.handsOnly) {
    // 首（付け根が太く、頭へ向かって細くなる）
    const neck = () => {
      ctx.beginPath();
      ctx.moveTo(cx - u * 26, H + 2);
      ctx.bezierCurveTo(cx - u * 20, H - u * 14, cx - u * 9, topY + u * 8, cx - u * 6.5, topY + u * 2);
      ctx.lineTo(cx + u * 6.5, topY + u * 2);
      ctx.bezierCurveTo(cx + u * 9, topY + u * 8, cx + u * 20, H - u * 14, cx + u * 26, H + 2);
      ctx.closePath();
    };
    neck();
    const ng = ctx.createLinearGradient(cx - u * 26, 0, cx + u * 26, 0);
    ng.addColorStop(0, dark);
    ng.addColorStop(0.3, coat);
    ng.addColorStop(0.42, lite);
    ng.addColorStop(0.6, coat);
    ng.addColorStop(1, dark);
    ctx.fillStyle = ng;
    ctx.fill();
    // 首の筋肉のふくらみと毛づや（上から光が当たる）
    ctx.save();
    neck();
    ctx.clip();
    for (const sd of [-1, 1]) {
      const mx = cx + sd * u * 11, my = H - u * 12;
      const mg = ctx.createRadialGradient(mx - sd * u * 2, my - u * 4, u * 1, mx, my, u * 14);
      mg.addColorStop(0, 'rgba(255,255,255,0.16)');
      mg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(mx - u * 16, my - u * 16, u * 32, u * 32);
    }
    // 頭に近いほど少し暗い（首の付け根に日が当たる）
    const vg = ctx.createLinearGradient(0, topY, 0, H);
    vg.addColorStop(0, 'rgba(0,0,0,0.25)');
    vg.addColorStop(0.35, 'rgba(0,0,0,0)');
    ctx.fillStyle = vg;
    ctx.fillRect(cx - u * 27, topY, u * 54, H - topY);
    // 汗（スタミナが減ると、手綱の当たるあたりがうっすら白く泡立つ）
    if (rd.stamina != null && rd.stamina < 35) {
      const a = Math.min(0.32, ((35 - rd.stamina) / 35) * 0.32);
      ctx.fillStyle = `rgba(248,246,238,${a})`;
      for (const sd of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i < 7; i++) {
          const t = i / 6;
          const x = cx + sd * u * (8.4 + t * 4.5) + Math.sin(i * 2.3) * u * 0.4;
          const y = topY + u * (8 + t * 13);
          ctx.moveTo(x + u * 1.1, y);
          ctx.ellipse(x, y, u * (0.7 + (i % 3) * 0.25), u * 0.35, sd * 0.9, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }
    ctx.restore();

    // 頭頂部と額
    const hg = ctx.createRadialGradient(cx - u * 1.5, topY + u * 0.5, u * 0.5, cx, topY + u * 1.5, u * 7);
    hg.addColorStop(0, lite);
    hg.addColorStop(1, coat);
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.ellipse(cx, topY + u * 1.5, u * 6.8, u * 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // 耳（外側は毛色、内側は暗く毛が生えている）
    const earT = rd.effort < 0 ? -0.15 : rd.stamina < 20 ? 0.5 : 0.05;
    for (const sd of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + sd * u * 3.6, topY);
      ctx.rotate(sd * (0.25 + earT) + Math.sin(rd.gal) * 0.05);
      const eg = ctx.createLinearGradient(-u * 1.4, 0, u * 1.4, 0);
      eg.addColorStop(0, sd < 0 ? lite : coat);
      eg.addColorStop(1, sd < 0 ? coat : dark);
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.moveTo(-u * 1.5, 0);
      ctx.bezierCurveTo(-u * 1.6, -u * 3, -u * 0.6, -u * 6.2, 0, -u * 7.2);
      ctx.bezierCurveTo(u * 0.6, -u * 6.2, u * 1.6, -u * 3, u * 1.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(25,15,10,0.55)';
      ctx.beginPath();
      ctx.moveTo(-u * 0.8, -u * 0.4);
      ctx.quadraticCurveTo(-u * 0.5, -u * 4.4, 0, -u * 5.8);
      ctx.quadraticCurveTo(u * 0.5, -u * 4.4, u * 0.8, -u * 0.4);
      ctx.fill();
      // 耳の中の毛
      ctx.strokeStyle = 'rgba(230,220,205,0.35)';
      ctx.lineWidth = Math.max(1, u * 0.18);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * u * 0.3, -u * 0.6);
        ctx.quadraticCurveTo(i * u * 0.5, -u * 2.2, i * u * 0.15, -u * 3.6);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 頭絡（革の額革。白いふちどり）
    ctx.strokeStyle = '#2a1a10';
    ctx.lineWidth = u * 1.1;
    ctx.beginPath();
    ctx.moveTo(cx - u * 6.4, topY + u * 2.2);
    ctx.quadraticCurveTo(cx, topY + u * 0.2, cx + u * 6.4, topY + u * 2.2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = u * 0.3;
    ctx.stroke();
    // 頬革（額革から下へ）
    ctx.strokeStyle = '#2a1a10';
    ctx.lineWidth = u * 0.9;
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + sd * u * 6.2, topY + u * 2.2);
      ctx.quadraticCurveTo(cx + sd * u * 7.6, topY + u * 4.5, cx + sd * u * 7.5, topY + u * 6.5);
      ctx.stroke();
    }
    // 前髪（額革の下へ垂れる）
    ctx.strokeStyle = mane;
    ctx.lineWidth = u * 0.45;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(cx - u * 1.2 + i * u * 0.4, topY + u * 0.4);
      ctx.quadraticCurveTo(cx + Math.sin(rd.gal + i) * u * 0.8, topY + u * 2.8, cx - u * 1 + i * u * 0.45 + Math.sin(rd.gal * 2 + i) * u * 0.4, topY + u * 4.6);
      ctx.stroke();
    }
    // たてがみ（首の右側へ流れる。束ごとに揺れる）
    ctx.fillStyle = mane;
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.9, topY + u * 3.5);
    ctx.lineTo(cx + u * 0.9, topY + u * 3.5);
    ctx.lineTo(cx + u * 1.6, H + 2);
    ctx.lineTo(cx - u * 1.4, H + 2);
    ctx.closePath();
    ctx.fill();
    const locks = 30;
    for (let i = 0; i < locks; i++) {
      const t = i / (locks - 1);
      const y = topY + u * 4 + t * (H - topY - u * 3);
      const len = u * (2.2 + t * 4.5);
      const wave = Math.sin(rd.gal * 2 + i * 0.9) * u * (0.4 + t * 1.2);
      const x0 = cx + u * (0.3 - t * 0.4);
      ctx.fillStyle = i % 3 === 1 ? shade(mane, 0.1) : i % 3 === 2 ? shade(mane, -0.2) : mane;
      ctx.beginPath();
      ctx.moveTo(x0 - u * 0.5, y - u * 0.8);
      ctx.quadraticCurveTo(x0 + len * 0.5, y - u * 0.6 + wave * 0.3, x0 + len + wave, y + u * (1.8 + t * 1.8));
      ctx.quadraticCurveTo(x0 + len * 0.5, y + u * (1.9 + t), x0 - u * 0.5, y + u * 1.4);
      ctx.closePath();
      ctx.fill();
    }
    // 首のつけ根を通る胸がい（革のストラップ）
    ctx.strokeStyle = '#3b2414';
    ctx.lineWidth = u * 1.3;
    ctx.beginPath();
    ctx.moveTo(cx - u * 21, H - u * 2);
    ctx.quadraticCurveTo(cx, H - u * 10, cx + u * 21, H - u * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = u * 0.3;
    ctx.stroke();

    }

    // 手綱と手
    let bitL = rd.bits ? rd.bits[0] : { x: cx - u * 7.5, y: topY + u * 6 };
    let bitR = rd.bits ? rd.bits[1] : { x: cx + u * 7.5, y: topY + u * 6 };
    if (rd.bits && bitL.x > bitR.x) { const t = bitL; bitL = bitR; bitR = t; }
    const handBack = rd.effort < 0 ? u * 6 : 0;
    const hy = H - u * 7 + handBack - pump + bob * 0.5;
    const hL = { x: cx - u * 14, y: hy };
    const hR = { x: cx + u * 14, y: hy };
    const slack = rd.effort < 0 ? 0 : u * 3;
    for (const [b, hnd] of [[bitL, hL], [bitR, hR]]) {
      const mx = (b.x + hnd.x) / 2, my = (b.y + hnd.y) / 2 + slack;
      // 革の部分
      ctx.strokeStyle = '#3a2412';
      ctx.lineWidth = u * 1.0;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.quadraticCurveTo(mx, my, hnd.x, hnd.y);
      ctx.stroke();
      // 手で持つところのゴム（滑り止めの凹凸）
      const q = (t) => ({
        x: (1 - t) * (1 - t) * b.x + 2 * (1 - t) * t * mx + t * t * hnd.x,
        y: (1 - t) * (1 - t) * b.y + 2 * (1 - t) * t * my + t * t * hnd.y,
      });
      ctx.strokeStyle = '#1f3a24';
      ctx.lineWidth = u * 1.25;
      ctx.beginPath();
      const g0 = q(0.62);
      ctx.moveTo(g0.x, g0.y);
      for (let t = 0.66; t <= 1.001; t += 0.04) {
        const pt = q(t);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = u * 0.25;
      for (let t = 0.64; t < 0.98; t += 0.05) {
        const a = q(t), c = q(t + 0.01);
        const nx = -(c.y - a.y), ny = c.x - a.x, nl = Math.hypot(nx, ny) || 1;
        ctx.beginPath();
        ctx.moveTo(a.x - (nx / nl) * u * 0.6, a.y - (ny / nl) * u * 0.6);
        ctx.lineTo(a.x + (nx / nl) * u * 0.6, a.y + (ny / nl) * u * 0.6);
        ctx.stroke();
      }
    }
    // ムチ（右手）
    const wa = rd.whipAnim;
    let ang;
    if (wa > 0) {
      const t = 1 - wa; // 0→1
      ang = t < 0.35 ? -0.9 - t * 3 : -1.95 + (t - 0.35) * 6;
    } else ang = -0.35;
    ctx.save();
    ctx.translate(hR.x + u * 1.5, hR.y);
    ctx.rotate(ang);
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = u * 0.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -u * 22);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = u * 0.2;
    ctx.beginPath();
    ctx.moveTo(-u * 0.2, -u * 1);
    ctx.lineTo(-u * 0.2, -u * 21);
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.fillRect(-u * 0.9, -u * 23.5, u * 1.8, u * 2.5);
    ctx.restore();
    if (wa > 0.3 && wa < 0.8) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `bold ${u * 6}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(window.I18N ? I18N.t('fx.whip') : '!', cx + u * 30, H - u * 22);
    }
    // 袖（勝負服。しわの陰）と手袋
    for (const hnd of [hL, hR]) {
      const sd = hnd.x < cx ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(hnd.x - u * 3, hnd.y + u * 1);
      ctx.lineTo(hnd.x + (sd < 0 ? -u * 10 : u * 10), H + 2);
      ctx.lineTo(hnd.x + (sd < 0 ? -u * 2 : u * 18), H + 2);
      ctx.lineTo(hnd.x + u * 3, hnd.y + u * 1);
      ctx.closePath();
      const sg = ctx.createLinearGradient(hnd.x - u * 8, 0, hnd.x + u * 10, 0);
      sg.addColorStop(0, '#0a2f72');
      sg.addColorStop(0.45, '#1450b4');
      sg.addColorStop(1, '#082866');
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = u * 0.35;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(hnd.x + sd * u * (i * 1.5 - 4), hnd.y + u * (2 + i * 2.5));
        ctx.quadraticCurveTo(hnd.x + sd * u * (i * 1.5 - 1), hnd.y + u * (3 + i * 2.5), hnd.x + sd * u * (i * 1.5 + 2), hnd.y + u * (2.2 + i * 2.5));
        ctx.stroke();
      }
      // 袖口（黄色）
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(hnd.x - u * 3, hnd.y + u * 1.2, u * 6, u * 1.2);
      // 手袋（握りこぶし。指の境目）
      const gg = ctx.createRadialGradient(hnd.x - u * 0.8, hnd.y - u * 0.8, u * 0.3, hnd.x, hnd.y, u * 3.2);
      gg.addColorStop(0, '#ffffff');
      gg.addColorStop(1, '#cfcfcf');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.ellipse(hnd.x, hnd.y, u * 3, u * 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = u * 0.22;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(hnd.x + i * u * 0.9, hnd.y - u * 1.9);
        ctx.lineTo(hnd.x + i * u * 0.9, hnd.y - u * 0.6);
        ctx.stroke();
      }
    }
  }

  // ---- ゲートの中（前扉が開く） ----
  function drawGateOverlay(ctx, W, H, open) {
    const u = Math.min(W, H * 1.4) / 100;
    // 横の仕切り
    ctx.fillStyle = '#2f7d4a';
    ctx.fillRect(0, 0, u * 12, H);
    ctx.fillRect(W - u * 12, 0, u * 12, H);
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(u * 12, 0, u * 2, H);
    ctx.fillRect(W - u * 14, 0, u * 2, H);
    // 上の梁
    ctx.fillStyle = '#2f7d4a';
    ctx.fillRect(0, 0, W, u * 8);
    // 前扉（左右に開く）
    const dw = (W / 2 - u * 14) * (1 - open);
    if (dw > 1) {
      for (const sd of [-1, 1]) {
        const x0 = sd < 0 ? u * 14 : W - u * 14 - dw;
        ctx.fillStyle = '#3a8d57';
        ctx.fillRect(x0, H * 0.32, dw, H * 0.4);
        ctx.strokeStyle = '#e6e6e6';
        ctx.lineWidth = u * 0.8;
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(x0, H * 0.32 + (i + 0.5) * H * 0.1);
          ctx.lineTo(x0 + dw, H * 0.32 + (i + 0.5) * H * 0.1);
          ctx.stroke();
        }
      }
    }
  }

  // ---- ミニマップ ----
  let mapBounds = null;
  let lapPts = null;
  // 周回コース全体（4角出口から1周）とスタート地点の引き込み線
  function buildLap() {
    const v = C.venue;
    const t0 = trackAt(C.homeStretch);
    let x = t0.x, y = t0.y, th = t0.th;
    const pts = [];
    const segs = [[v.S + v.P, 0], [Math.PI * v.R, C.dir / v.R], [v.S + v.P, 0], [Math.PI * v.R, C.dir / v.R]];
    for (const [len, k] of segs) {
      for (let i = 0; i < len; i += 5) {
        pts.push([x + C.dir * 9 * Math.sin(th), y - C.dir * 9 * Math.cos(th)]);
        const d = Math.min(5, len - i);
        const mid = th + (k * d) / 2;
        x += Math.cos(mid) * d;
        y += Math.sin(mid) * d;
        th += k * d;
      }
    }
    pts.push(pts[0]);
    const chute = C.sections[0].chute ? C.sections[0].len : 0;
    if (chute > 0) {
      pts.push(null);
      for (let s = 0; s <= chute + 5; s += 5) {
        const p = worldAt(s, 9);
        pts.push([p.x, p.y]);
      }
    }
    return pts;
  }
  function drawMinimap(ctx, w, h, race) {
    if (!mapBounds) {
      lapPts = buildLap();
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (const p of lapPts) {
        if (!p) continue;
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      }
      mapBounds = { minX, maxX, minY, maxY };
    }
    const b = mapBounds;
    const pad = 10;
    const sc = Math.min((w - pad * 2) / (b.maxX - b.minX + 60), (h - pad * 2) / (b.maxY - b.minY + 60));
    const ox = (w - (b.maxX - b.minX) * sc) / 2 - b.minX * sc;
    const oy = (h + (b.maxY - b.minY) * sc) / 2 + b.minY * sc;
    const tp = (s, wv) => {
      const p = worldAt(s, wv);
      return [ox + p.x * sc, oy - p.y * sc];
    };
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8,28,14,0.88)';
    ctx.fillRect(0, 0, w, h);
    // 周回路
    ctx.strokeStyle = C.surface === 'dirt' ? '#c79a62' : '#6fc56a';
    ctx.lineWidth = Math.max(3, 18 * sc);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false;
    for (const p of lapPts) {
      if (!p) { pen = false; continue; }
      const X = ox + p[0] * sc, Y = oy - p[1] * sc;
      if (pen) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
      pen = true;
    }
    ctx.stroke();
    // ゴール
    const [gx, gy] = tp(C.length, -6), [gx2, gy2] = tp(C.length, C.width + 4);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx2, gy2);
    ctx.stroke();
    // 馬
    for (const hs of race.horses) {
      const [x, y] = tp(Math.min(hs.s, C.length + C.postFinish), hs.x);
      ctx.fillStyle = hs.isPlayer ? '#ffd23f' : FRAME_COLORS[hs.frame];
      ctx.beginPath();
      ctx.arc(x, y, hs.isPlayer ? 4.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (hs.isPlayer) {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  setCourse(Sim.buildCourse(Sim.CALENDAR.find((d) => d.id === 'derby')));

  window.Render = { lowQuality: false, setLowQuality, setCourse, draw, drawRider, drawGateOverlay, drawMinimap, horseLook, worldAt, trackAt };
})();

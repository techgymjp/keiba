// レースの 3D 描画（three.js / WebGL）。コースの形とレースの計算は 2D と同じ Sim・Render.worldAt を使う。
// WebGL が使えない端末では読み込みに失敗し、game.js は 2D の描画（render.js）のまま動く。
import * as THREE from './lib/three.module.min.js';
import { makeHorse, poseHorse } from './horse3d.js';

const SILKS = ['#c8102e', '#0033a0', '#ffd100', '#00843d', '#7f3f98', '#ff6a13', '#ffffff', '#111111', '#e10098', '#00a3e0', '#8b5a2b', '#a4d65e'];
const FRAME = ['#ffffff', '#ffffff', '#222222', '#e0262b', '#1f5fd1', '#f2d22e', '#2c9a48', '#f08a1c', '#f59ac0'];
const COAT3D = { '#9e8f84': '#a39a92' };
function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; }

// 決まった乱数（同じコースは毎回同じ見た目）
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function grassFill(g, w, h, base, n) {
  const r = rng(11);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (r() - 0.5) * 0.24;
    g.fillStyle = v > 0 ? `rgba(255,255,220,${v})` : `rgba(0,20,0,${-v})`;
    g.fillRect(r() * w, r() * h, 1 + r(), 2 + r() * 4);
  }
}

const SKIES = {
  day: { top: '#2f78d0', bot: '#d8ebf8', fog: '#c9dcec', hemiSky: '#d6e8ff', hemi: 1.0, sun: '#fff4e2', sunI: 2.8, rel: 2.4, alt: 0.75, sunA: 0.35, exp: 1.05 },
  dusk: { top: '#3e4f8f', bot: '#f8c88c', fog: '#e9b98f', hemiSky: '#ffd2a8', hemi: 1.8, sun: '#ffb27a', sunI: 2.4, rel: -0.5, alt: 0.09, sunA: 1.0, exp: 1.15 },
  night: { top: '#050a1f', bot: '#1f2b52', fog: '#1a2240', hemiSky: '#8090c0', hemi: 0.6, sun: '#d0d8ff', sunI: 1.2, rel: 1.0, alt: 0.6, sunA: 0.0, exp: 1.0 },
};

let renderer = null, scene = null, camera = null, sun = null, hemi = null, sky = null, skyMat = null;
let world = null; // コースごとの物（作り直すときに捨てる）
let horses = [], race = null, def = null, sunDir = new THREE.Vector3(), low = false;
let gateMesh = null;
const tmp = new THREE.Vector3();

function W2(s, w) {
  const p = Render.worldAt(s, w);
  return { x: p.x, z: -p.y, th: p.th };
}

function init(canvas) {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    return false;
  }
  if (!renderer.getContext()) return false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.15, 2600);
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color() }, sunA: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunA;
      void main(){ float h = clamp(vP.y*1.6+0.05,0.0,1.0); vec3 c = mix(bot, top, pow(h,0.7));
        float d = max(dot(normalize(vP), sunDir),0.0); c += sunCol * (pow(d, 8.0)*0.35 + pow(d, 400.0)*2.0) * sunA;
        gl_FragColor = vec4(c,1.0); }`,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);
  hemi = new THREE.HemisphereLight('#ffffff', '#4f6b3a', 1);
  sun = new THREE.DirectionalLight('#ffffff', 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 320 });
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);
  return true;
}

function setLowQuality(v) {
  low = !!v;
  if (!renderer) return;
  renderer.shadowMap.enabled = !low;
  sun.castShadow = !low;
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
}

// ---- コース（帯・ラチ・ハロン棒・ゴール板・スタンド・木・山） ----
function buildWorld(C, skyKey) {
  if (world) {
    scene.remove(world);
    world.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    });
  }
  world = new THREE.Group();
  scene.add(world);
  const S = SKIES[skyKey] || SKIES.day;
  skyMat.uniforms.top.value.set(S.top);
  skyMat.uniforms.bot.value.set(S.bot);
  skyMat.uniforms.sunCol.value.set(S.sun);
  skyMat.uniforms.sunA.value = S.sunA;
  scene.fog = new THREE.Fog(S.fog, 120, 950);
  hemi.color.set(S.hemiSky);
  hemi.intensity = S.hemi;
  sun.color.set(S.sun);
  sun.intensity = S.sunI;
  renderer.toneMappingExposure = S.exp;
  const homeTh = Render.trackAt(C.length - 150).th;
  const az = homeTh + S.rel * C.dir;
  sunDir.set(Math.cos(az) * Math.cos(S.alt), Math.sin(S.alt), -Math.sin(az) * Math.cos(S.alt));
  skyMat.uniforms.sunDir.value.copy(sunDir);

  // 地面
  const grassTex = canvasTex(512, 512, (g, w, h) => grassFill(g, w, h, '#4b8a39', 9000));
  grassTex.repeat.set(160, 160);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, color: '#b7c99a' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  ground.receiveShadow = true;
  const c0 = W2(C.length / 2, 0);
  ground.position.x = c0.x;
  ground.position.z = c0.z;
  world.add(ground);

  // コースの表（Render.trackAt）がある範囲だけを使う（範囲の外は同じ点になり、ラチの管が作れない）
  const same = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 0.5;
  let sMin = -130, sMax = C.length + 400;
  while (sMin < 0 && same(W2(sMin, 0), W2(sMin + 2, 0))) sMin += 2;
  while (sMax > C.length && same(W2(sMax, 0), W2(sMax - 2, 0))) sMax -= 2;
  const ribbon = (w0, w1, y, mat, texLen) => {
    const pos = [], uv = [], idx = [];
    let n = 0;
    for (let s = sMin; s <= sMax; s += 2) {
      const a = W2(s, w0), b = W2(s, w1);
      pos.push(a.x, y, a.z, b.x, y, b.z);
      uv.push(0, s / texLen, 1, s / texLen);
      if (n) { const i = n * 2; idx.push(i - 2, i, i - 1, i - 1, i, i + 1); }
      n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    world.add(m);
  };
  const turfTex = canvasTex(256, 512, (g, w, h) => {
    grassFill(g, w, h, '#4f9a3c', 6000);
    g.fillStyle = 'rgba(255,255,230,0.11)'; // 刈り込みのしま
    g.fillRect(0, 0, w, h / 2);
  });
  const dirtTex = canvasTex(256, 256, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = '#a5805a';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,235,200,0.25)' : 'rgba(70,45,25,0.3)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  });
  const turfMat = new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.95, color: '#c8d8b0', side: THREE.DoubleSide });
  const dirtMat = new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1, side: THREE.DoubleSide });
  if (C.surface === 'dirt') {
    ribbon(-0.8, C.width + 1.5, 0.0, dirtMat, 12);
    ribbon(C.width + 1.5, C.width + 28, 0.0, turfMat, 12);
  } else {
    ribbon(-0.8, C.width + 1.5, 0.0, turfMat, 12);
    ribbon(-24, -9, 0.0, dirtMat, 12);
  }

  // ラチ
  const railMat = new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.5 });
  const railLine = (w, h) => {
    const pts = [];
    for (let s = sMin; s <= sMax; s += 3) { const a = W2(s, w); pts.push(new THREE.Vector3(a.x, h, a.z)); }
    const curve = new THREE.CatmullRomCurve3(pts);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 2, 0.06, 6, false), railMat);
    m.castShadow = true;
    world.add(m);
    const cnt = Math.ceil((sMax - sMin) / 4) + 1;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, h, 0.08), railMat, cnt);
    const mtx = new THREE.Matrix4();
    let i = 0;
    for (let s = sMin; s <= sMax && i < cnt; s += 4) { const a = W2(s, w); mtx.makeTranslation(a.x, h / 2, a.z); posts.setMatrixAt(i++, mtx); }
    posts.count = i;
    posts.castShadow = true;
    world.add(posts);
  };
  railLine(-0.8, 1.0);
  railLine(C.width + 1.5, 1.0);

  // ハロン棒（200m ごと。赤白）とゴール板
  const redMat = new THREE.MeshStandardMaterial({ color: '#d42a2a', roughness: 0.6 });
  const boardTex = (m) => canvasTex(64, 64, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#c21d1d'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(m / 100), 32, 36); });
  for (let m = 200; m < C.length; m += 200) {
    const a = W2(C.length - m, -1.6);
    const pole = new THREE.Group();
    pole.position.set(a.x, 0, a.z);
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.54, 10), i % 2 ? railMat : redMat);
      seg.position.y = 0.27 + i * 0.54;
      pole.add(seg);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.9), [railMat, railMat, railMat, railMat, new THREE.MeshStandardMaterial({ map: boardTex(m) }), new THREE.MeshStandardMaterial({ map: boardTex(m) })]);
    board.position.y = 3.5;
    board.rotation.y = a.th + Math.PI / 2;
    pole.add(board);
    pole.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    world.add(pole);
  }
  const gp = W2(C.length, -2.2);
  const goal = new THREE.Group();
  goal.position.set(gp.x, 0, gp.z);
  goal.rotation.y = gp.th;
  const gpole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 10), railMat);
  gpole.position.y = 3;
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 32), redMat);
  disc.rotation.x = Math.PI / 2;
  disc.position.y = 6;
  const disc2 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 32), railMat);
  disc2.rotation.x = Math.PI / 2;
  disc2.position.y = 6;
  goal.add(gpole, disc, disc2);
  world.add(goal);

  // スタンド（ホームストレッチの外側。12m ずつ）
  const crowdTex = canvasTex(512, 256, (g, w, h) => {
    const r = rng(3);
    g.fillStyle = '#5d6476';
    g.fillRect(0, 0, w, h);
    const cols = ['#ffffff', '#e8d9b8', '#d0453f', '#f2c94c', '#3d6fb6', '#222222', '#f4a3a8', '#8a7f74'];
    for (let i = 0; i < 9000; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(r() * w, r() * h, 2, 3); }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 2);
  });
  const stMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.9, side: THREE.DoubleSide });
  const concrete = new THREE.MeshStandardMaterial({ color: '#cbc6bd', roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#dfe3e6', roughness: 0.6, side: THREE.DoubleSide });
  const inHome = (s) => Sim.inHome(C, s);
  const D = C.dir;
  for (let s = sMin; s < sMax; s += 12) {
    if (!inHome(s) || !inHome(s + 12)) continue;
    const a = W2(s + 6, 44);
    const grp = new THREE.Group();
    grp.position.set(a.x, 0, a.z);
    grp.rotation.y = a.th;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 4, 1), concrete);
    wall.position.set(0, 2, D * 0.5);
    const seats = new THREE.Mesh(new THREE.PlaneGeometry(12.2, 34), stMat);
    seats.rotation.x = D > 0 ? -2.21 : -0.93;
    seats.position.set(0, 14, D * 14.6);
    const back = new THREE.Mesh(new THREE.BoxGeometry(12.2, 26, 1), concrete);
    back.position.set(0, 13, D * 29);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.5, 30), roofMat);
    roof.position.set(0, 27, D * 15);
    roof.rotation.x = D * 0.08;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 26, 0.4), concrete);
    pillar.position.set(-6, 13, D * 28);
    grp.add(wall, seats, back, roof, pillar);
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    world.add(grp);
  }

  // 木（2D と同じ並び：外側 25m ごと、内側 40m ごと）
  const spots = [];
  for (let s = Math.floor(sMin / 25) * 25; s < sMax; s += 25) {
    if (inHome(s)) continue;
    spots.push([s, 55 + (hash(Math.floor(s / 25)) % 30)]);
  }
  for (let s = Math.floor(sMin / 40) * 40; s < sMax; s += 40) spots.push([s + 13, -40 - (hash(Math.floor(s / 40) + 9) % 20)]);
  const leafMat = new THREE.MeshStandardMaterial({ color: '#2f6528', roughness: 0.95, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 1 });
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.4, 1), leafMat, spots.length * 4);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.35, 5, 8), trunkMat, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), eu = new THREE.Euler();
  let li = 0;
  spots.forEach(([s, w], i) => {
    const a = W2(s, w);
    m4.makeTranslation(a.x, 2.5, a.z);
    trunks.setMatrixAt(i, m4);
    const hh = hash(i * 7 + 3);
    for (let k = 0; k < 4; k++) {
      const ox = ((hh >>> (k * 4)) & 15) / 15 - 0.5, oz = ((hh >>> (k * 4 + 2)) & 15) / 15 - 0.5;
      pv.set(a.x + ox * 3, 6.5 + k * 0.9, a.z + oz * 3);
      const r = 1 - k * 0.12;
      sc.set(r, r * 0.9, r);
      q.setFromEuler(eu.set(0, hh * 0.001 + k, 0));
      m4.compose(pv, q, sc);
      leaves.setMatrixAt(li++, m4);
    }
  });
  leaves.castShadow = trunks.castShadow = true;
  world.add(leaves, trunks);

  // 遠くの山並み（ぎざぎざの稜線の帯を二重に）
  for (const [R, hMax, col] of [[1400, 120, '#9fb2c4'], [1100, 75, '#7f97ad']]) {
    const N = 240, pos = [], idx = [];
    let h = hMax * 0.5;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      h = Math.max(hMax * 0.15, Math.min(hMax, h + (((hash(i * 31 + R) & 1023) / 1023) - 0.5) * hMax * 0.25));
      const hh = i === N ? pos[1] : h;
      pos.push(c0.x + Math.cos(a) * R, hh, c0.z + Math.sin(a) * R, c0.x + Math.cos(a) * R, -5, c0.z + Math.sin(a) * R);
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const tint = new THREE.Color(col).lerp(new THREE.Color(S.fog), skyKey === 'day' ? 0.15 : 0.45);
    world.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: tint, side: THREE.DoubleSide, fog: false })));
  }

  // ゲート（ファンファーレのときだけ見せる）
  gateMesh = new THREE.Group();
  const gMat = new THREE.MeshStandardMaterial({ color: '#2f7d4a', roughness: 0.7 });
  const N = race ? race.N : 18;
  const g0 = W2(0.5, -0.2), g1 = W2(0.5, 0.1 + N * 1.15);
  const span = Math.hypot(g1.x - g0.x, g1.z - g0.z);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.5, span), gMat);
  beam.position.set((g0.x + g1.x) / 2, 2.6, (g0.z + g1.z) / 2);
  beam.rotation.y = g0.th;
  gateMesh.add(beam);
  for (let i = 0; i <= N; i++) {
    const a = W2(0.5, 0.1 + i * 1.15);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.6, 0.1), i % 1 ? gMat : railMat);
    post.position.set(a.x, 1.3, a.z);
    post.rotation.y = a.th;
    gateMesh.add(post);
  }
  gateMesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  world.add(gateMesh);
}

function setRace(r, d) {
  race = r;
  def = d;
  for (const h of horses) scene.remove(h);
  horses = [];
  Render.setCourse(r.course);
  buildWorld(r.course, d.sky);
  for (const h of r.horses) {
    const look = Render.horseLook(h, r.seed);
    const rr = hash(h.num * 7919 + r.seed);
    const coat = COAT3D[look.coat] || look.coat;
    const m = makeHorse({
      coat, mane: coat === '#a39a92' ? '#ddd6cc' : null, num: h.num,
      silk1: look.silk1, silk2: look.silk2, pattern: look.pattern, cap: look.cap, socks: look.socks || 0,
    });
    m.userData.phase = look.phase;
    m.userData.h = h;
    scene.add(m);
    horses.push(m);
  }
}

// 2D のカメラ（s, x, h, yaw, roll, pitch）と同じ決め方で 3D のカメラを置く
// pov: 騎手の目線（自分の馬の首が見える）
function render(o) {
  if (!race) return null;
  const { W, H, dpr, time, cam, pov } = o;
  const px = Math.round(W * dpr), py = Math.round(H * dpr);
  const cv = renderer.domElement;
  if (cv.width !== px || cv.height !== py) renderer.setSize(W, H, false);
  renderer.setPixelRatio(low ? Math.min(dpr, 1) : Math.min(dpr, 1.5));
  if (cv.width !== Math.round(W * renderer.getPixelRatio())) renderer.setSize(W, H, false);

  // 馬
  for (const m of horses) {
    const h = m.userData.h;
    const a = W2(h.s - 0.4, h.x);
    m.position.set(a.x, 0, a.z);
    m.rotation.y = a.th;
    const ph = (((time * (h.v / 6.5) + m.userData.phase) % 1) + 1) % 1;
    poseHorse(m, ph, Math.min(1, h.v / 10));
    m.visible = !(h.isPlayer && !pov && !o.showPlayer);
    m.userData.jockey.visible = !(h.isPlayer && pov);
  }
  gateMesh.visible = !!o.gateWorld;

  // カメラ
  const F = Math.max(W * 0.62, H * 0.62);
  let fov = (2 * Math.atan(H / 2 / F) * 180) / Math.PI;
  let pitch = Math.atan((H / 2 - H * (W < H ? 0.4 : 0.44) - (cam.pitch || 0) * H) / F); // 下向きが +
  let s = cam.s, h = cam.h;
  if (pov) {
    // 騎手の目の位置（鞍の上・前かがみ）。首と耳が画面の下に入るよう、少し下を向き、広めに写す
    s = cam.s + 1.6 - 0.4;
    h = cam.h - 0.05;
    fov = W < H ? 78 : 70;
    pitch += 0.26;
  }
  const c = W2(s, cam.x);
  const th = c.th - (cam.yaw || 0);
  camera.position.set(c.x, h, c.z);
  if (pov) {
    const pm = horses.find((m) => m.userData.h.isPlayer);
    if (pm) camera.position.y += pm.userData.body.position.y * 0.6;
  }
  tmp.set(Math.cos(th) * Math.cos(pitch), -Math.sin(pitch), -Math.sin(th) * Math.cos(pitch));
  camera.up.set(0, 1, 0);
  camera.lookAt(camera.position.x + tmp.x, camera.position.y + tmp.y, camera.position.z + tmp.z);
  if (cam.roll) camera.rotateZ(-cam.roll);
  camera.fov = fov;
  camera.aspect = W / H;
  camera.updateProjectionMatrix();

  // 太陽と影（カメラの少し前を中心に）
  const fx = c.x + Math.cos(th) * 25, fz = c.z - Math.sin(th) * 25;
  sun.position.set(fx + sunDir.x * 150, sunDir.y * 150 + 5, fz + sunDir.z * 150);
  sun.target.position.set(fx, 0, fz);
  sky.position.copy(camera.position);
  renderer.render(scene, camera);

  // 2D で重ねる物の位置：近い馬の名前、自分の馬のハミ（手綱の先）
  const out = { labels: [], bits: null };
  if (o.labels) {
    for (const m of horses) {
      const hh = m.userData.h;
      if (hh.isPlayer) continue;
      tmp.set(0.1, 3.0, 0).applyMatrix4(m.matrixWorld);
      const d = tmp.distanceTo(camera.position);
      if (d > 45 || d < 2) continue;
      tmp.project(camera);
      if (tmp.z > 1 || Math.abs(tmp.x) > 1.1 || tmp.y > 1.1) continue;
      out.labels.push({ x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H, text: hh.num + ' ' + hh.name, d });
    }
  }
  if (pov) {
    const pm = horses.find((m) => m.userData.h.isPlayer);
    if (pm) {
      pm.updateMatrixWorld(true);
      out.bits = [-1, 1].map((z) => {
        tmp.set(1.42, 1.72, z * 0.1).applyMatrix4(pm.userData.body.matrixWorld);
        tmp.project(camera);
        return { x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H };
      });
    }
  }
  return out;
}

window.View3D = { init, setRace, render, setLowQuality, get lowQuality() { return low; } };
window.dispatchEvent(new Event('view3d-ready'));

// レースの 3D 描画（three.js / WebGL）。コースの形とレースの計算は 2D と同じ Sim・Render.worldAt を使う。
// WebGL が使えない端末では読み込みに失敗し、game.js は 2D の描画（render.js）のまま動く。
import * as THREE from './lib/three.module.min.js';
import { makeHorse, poseHorse } from './horse3d.js';
import { EffectComposer } from './lib/addons/EffectComposer.js';
import { RenderPass } from './lib/addons/RenderPass.js';
import { ShaderPass } from './lib/addons/ShaderPass.js';
import { UnrealBloomPass } from './lib/addons/UnrealBloomPass.js';
import { OutputPass } from './lib/addons/OutputPass.js';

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
const SKIES = {
  day: { top: '#2f78d0', bot: '#d8ebf8', fog: '#b9c4d2', hemiSky: '#d6e8ff', hemi: 0.35, env: 0.9, sun: '#fff4e2', sunI: 2.6, rel: 2.4, alt: 0.83, sunA: 0.6, exp: 1.0, tex: 'textures/sky-day.jpg', u: 0.594, gain: [1, 1, 1], sat: 1.08 },
  dusk: { top: '#3e4f8f', bot: '#f8c88c', fog: '#b9a493', hemiSky: '#ffd2a8', hemi: 0.9, env: 1.7, sun: '#ffb27a', sunI: 2.6, rel: -0.5, alt: 0.06, sunA: 1.0, exp: 1.1, tex: 'textures/sky-dusk.jpg', u: 0.62, gain: [1.15, 0.86, 0.68], sat: 0.92 },
  night: { top: '#050a1f', bot: '#1f2b52', fog: '#1a2240', hemiSky: '#8090c0', hemi: 0.6, sun: '#d0d8ff', sunI: 1.2, rel: 1.0, alt: 0.6, sunA: 0.0, exp: 1.0 },
};

let renderer = null, scene = null, camera = null, sun = null, hemi = null, sky = null, skyMat = null;
let world = null; // コースごとの物（作り直すときに捨てる）
let horses = [], race = null, def = null, sunDir = new THREE.Vector3(), low = false;
let gateMesh = null;
let composer = null, bloom = null, finish = null, pmrem = null, maxAniso = 4;
const texCache = {}, envCache = {};
let lastSize = '';

// 写真の素材（読み込みは非同期。読み込み終わると自動で絵に反映される）
function photoTex(url, repeat) {
  if (texCache[url]) return texCache[url];
  let done;
  const ready = new Promise((r) => (done = r));
  const t = new THREE.TextureLoader().load(url, () => done(t), undefined, () => done(null));
  t.userData.ready = ready;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
  } else {
    t.generateMipmaps = false; // 空：横のつなぎ目に線が出ないように
    t.minFilter = THREE.LinearFilter;
  }
  texCache[url] = t;
  return t;
}

// 地面の材質：写真の素材を世界の座標で貼る。大きさの違う 2 枚を重ねて、繰り返しの模様を目立たなくする。
// stripe: 芝の刈り込みのしま（コースに沿って 12m ごと）
function groundMat(tex, scale, opt = {}) {
  const m = new THREE.MeshStandardMaterial({ color: opt.tint || '#ffffff', roughness: opt.rough ?? 0.95, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.gTex = { value: tex };
    sh.uniforms.gScale = { value: scale };
    sh.uniforms.gStripe = { value: opt.stripe || 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sCoord;\nvarying vec3 vGW;\nvarying float vS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGW = (modelMatrix * vec4(position, 1.0)).xyz;\nvS = sCoord;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D gTex;\nuniform float gScale;\nuniform float gStripe;\nvarying vec3 vGW;\nvarying float vS;')
      .replace(
        '#include <map_fragment>',
        `vec2 gp = vGW.xz;
        vec3 g1 = texture2D(gTex, gp / gScale).rgb;
        vec3 g2 = texture2D(gTex, mat2(0.8, -0.6, 0.6, 0.8) * gp / (gScale * 4.37)).rgb;
        vec3 gc = mix(g1, g2, 0.45);
        float big = texture2D(gTex, gp / (gScale * 41.0)).g;
        gc *= 0.8 + 0.6 * big;
        gc *= 1.0 - gStripe * 0.13 * step(0.5, fract(vS / 24.0));
        diffuseColor.rgb *= gc;`
      );
  };
  m.customProgramCacheKey = () => 'ground' + (opt.stripe ? 's' : '');
  return m;
}

// 仕上げ：スピードの放射ぼかし、色の調子（コントラスト・彩度）
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.56) }, uSat: { value: 1.08 }, uCon: { value: 1.06 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uBlur; uniform vec2 uCenter; uniform float uSat; uniform float uCon; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uBlur > 0.001) {
        vec2 d = vUv - uCenter;
        float k = uBlur * 0.06 * smoothstep(0.1, 0.7, length(d));
        vec3 acc = c;
        for (int i = 1; i < 8; i++) acc += texture2D(tDiffuse, vUv - d * k * float(i) / 7.0).rgb;
        c = acc / 8.0;
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = max(vec3(0.0), (c - 0.18) * uCon + 0.18);
      gl_FragColor = vec4(c, 1.0);
    }`,
};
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
    uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color() }, sunA: { value: 0 },
      skyTex: { value: null }, useTex: { value: 0 }, uOff: { value: 0 }, gain: { value: new THREE.Vector3(1, 1, 1) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunA;
      uniform sampler2D skyTex; uniform float useTex; uniform float uOff; uniform vec3 gain;
      void main(){ vec3 n = normalize(vP);
        float h = clamp(n.y*1.6+0.05,0.0,1.0); vec3 c = mix(bot, top, pow(h,0.7));
        if (useTex > 0.5) {
          float lon = atan(-n.z, n.x);
          float lat = asin(clamp(n.y, -1.0, 1.0));
          float u = fract(lon / 6.2831853 + uOff);
          float v = clamp((1.5707963 - lat) / 3.14159265 / 0.625, 0.0, 0.998);
          c = texture2D(skyTex, vec2(u, 1.0 - v)).rgb * gain;
        }
        float d = max(dot(n, sunDir),0.0); c += sunCol * (pow(d, 8.0)*0.25*(1.0-useTex) + pow(d, 900.0)*6.0) * sunA;
        gl_FragColor = vec4(c,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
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
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);
  maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  // 写真の素材は先に読み込んでおく（タイトル画面のあいだに終わる）
  for (const u of ['textures/turf.jpg', 'textures/grass.jpg', 'textures/dirt.jpg', 'textures/concrete.jpg']) photoTex(u, true);
  makeTreeKit();
  photoTex('textures/tuft.jpg', true);
  photoTex('textures/tuft-a.jpg', true).colorSpace = THREE.NoColorSpace;
  for (const k of Object.keys(SKIES)) if (SKIES[k].tex) photoTex(SKIES[k].tex, false);
  pmrem = new THREE.PMREMGenerator(renderer);
  // カメラ効果（光のにじみ・スピードのぼかし・色の調子）。重い端末では使わない
  try {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.55, 0.92);
    composer.addPass(bloom);
    finish = new ShaderPass(FinishShader);
    composer.addPass(finish);
    composer.addPass(new OutputPass());
  } catch (e) {
    composer = null;
  }
  return true;
}

// 空の写真から、まわりの光（映り込み・やわらかい光）を作る
function skyEnv(key, S) {
  if (envCache[key]) return envCache[key];
  const sc = new THREE.Scene();
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat.clone());
  m.material.uniforms = THREE.UniformsUtils.clone(skyMat.uniforms);
  m.material.uniforms.skyTex.value = skyMat.uniforms.skyTex.value;
  m.material.uniforms.sunA.value = 0;
  sc.add(m);
  const rt = pmrem.fromScene(sc, 0, 0.1, 100);
  envCache[key] = rt.texture;
  return rt.texture;
}

function setLowQuality(v) {
  low = !!v;
  if (!renderer) return;
  renderer.shadowMap.enabled = !low;
  sun.castShadow = !low;
  scene.traverse((o) => { for (const m of [].concat(o.material || [])) m.needsUpdate = true; });
  lastSize = '';
}

// ---- 木 ----
let treeKit = null;
function makeTreeKit() {
  if (treeKit) return treeKit;
  const leafTex = photoTex('textures/leaves.jpg', true);
  const leafA = photoTex('textures/leaves-a.jpg', true);
  leafA.colorSpace = THREE.NoColorSpace;
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaMap: leafA, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, alphaToCoverage: true });
  const barkMat = new THREE.MeshStandardMaterial({ map: photoTex('textures/bark.jpg', true), roughness: 1, color: '#bfb2a4' });
  const kinds = [];
  for (let v = 0; v < 3; v++) {
    const r = rng(101 + v * 17);
    const H = 5 + v * 1.2; // 幹の高さ
    const crownR = 3.0 + v * 0.5, crownH = 2.6 + v * 0.4, cy = H + crownH * 0.55;
    // 幹と枝
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.2, 0.34, H + 1.5, 9, 1, true);
    trunk.translate(0, (H + 1.5) / 2, 0);
    parts.push(trunk);
    for (let k = 0; k < 6; k++) {
      const len = 2 + r() * 1.6;
      const br = new THREE.CylinderGeometry(0.06, 0.13, len, 6, 1, true);
      br.translate(0, len / 2, 0);
      br.rotateZ(0.7 + r() * 0.5);
      br.rotateY((k / 6) * Math.PI * 2 + r() * 0.5);
      br.translate(0, H - 0.6 + r() * 1.4, 0);
      parts.push(br);
    }
    const trunkGeo = mergeSimple(parts);
    // 葉の房（板）。法線は樹冠の中心から外向き（丸くふくらんだ陰がつく）
    const pos = [], nor = [], uv = [], idx = [];
    const N = 80 + v * 14;
    const c0 = new THREE.Vector3(0, cy, 0), p = new THREE.Vector3(), n = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
    // 樹冠は、いくつかの房のかたまり（丸い球にならないように）
    const subs = [];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + r();
      subs.push(new THREE.Vector3(Math.cos(a) * crownR * 0.45, (r() - 0.35) * crownH * 0.6, Math.sin(a) * crownR * 0.45).add(c0));
    }
    subs.push(c0.clone().add(new THREE.Vector3(0, crownH * 0.45, 0)));
    for (let i = 0; i < N; i++) {
      const c = subs[i % subs.length];
      // 樹冠のだ円体の中（外側ほど多く）
      const u = r() * 2 - 1, th = r() * Math.PI * 2, rr = Math.pow(r(), 0.35);
      const sq = Math.sqrt(1 - u * u);
      p.set(Math.cos(th) * sq * crownR * 0.62 * rr, u * crownH * 0.62 * rr, Math.sin(th) * sq * crownR * 0.62 * rr).add(c);
      n.copy(p).sub(c).normalize();
      // 板の向き：外向きに、少し回す
      t1.set(0, 1, 0).cross(n);
      if (t1.lengthSq() < 0.01) t1.set(1, 0, 0);
      t1.normalize().applyAxisAngle(n, r() * Math.PI);
      t2.copy(n).cross(t1).normalize();
      const sz = 2.0 + r() * 1.4;
      const base = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = p.clone().addScaledVector(t1, a * sz * 0.5).addScaledVector(t2, b * sz * 0.5);
        pos.push(q.x, q.y, q.z);
        const qn = q.clone().sub(c0).normalize().lerp(n, 0.5).normalize();
        nor.push(qn.x, qn.y, qn.z);
        uv.push((a + 1) / 2, (b + 1) / 2);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const leafGeo = new THREE.BufferGeometry();
    leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    leafGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    leafGeo.setIndex(idx);
    kinds.push({ trunkGeo, leafGeo });
  }
  treeKit = { kinds, leafMat, barkMat };
  return treeKit;
}
function mergeSimple(geos) {
  const out = { position: [], normal: [], uv: [] }, idx = [];
  let off = 0;
  for (let g of geos) {
    for (const k of Object.keys(out)) out[k].push(...g.attributes[k].array);
    const ix = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()];
    for (const i of ix) idx.push(i + off);
    off += g.attributes.position.count;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
  m.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  m.setIndex(idx);
  return m;
}
function buildTrees(spots) {
  const kit = makeTreeKit();
  const by = kit.kinds.map(() => []);
  spots.forEach(([s, w], i) => by[hash(i * 13 + 5) % kit.kinds.length].push([s, w, i]));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), ax = new THREE.Vector3(0, 1, 0);
  by.forEach((list, k) => {
    if (!list.length) return;
    const tr = new THREE.InstancedMesh(kit.kinds[k].trunkGeo, kit.barkMat, list.length);
    const lf = new THREE.InstancedMesh(kit.kinds[k].leafGeo, kit.leafMat, list.length);
    list.forEach(([s, w, i], j) => {
      const a = W2(s, w), hh = hash(i * 31 + 7);
      const z = 0.8 + ((hh & 255) / 255) * 0.5;
      pv.set(a.x, 0, a.z);
      q.setFromAxisAngle(ax, ((hh >>> 8) & 255) / 40);
      sc.set(z, z * (0.9 + ((hh >>> 16) & 63) / 300), z);
      m4.compose(pv, q, sc);
      tr.setMatrixAt(j, m4);
      lf.setMatrixAt(j, m4);
    });
    tr.castShadow = lf.castShadow = true;
    tr.receiveShadow = lf.receiveShadow = true;
    // 木はインスタンスごとに離れているので、まとめた範囲で見えるかを決める
    tr.computeBoundingSphere();
    lf.computeBoundingSphere();
    world.add(tr, lf);
  });
}

// ---- スタンド ----
let crowdTime = { value: 0 };
function crowdTexture() {
  // 観客：1 段 32px（約 0.8m）に、頭と上半身を並べる。段ごとに座席の段差の影
  return canvasTex(1024, 512, (g, w, h) => {
    const r = rng(3);
    const shirts = ['#f2f2f2', '#e8e2d0', '#2b2f3a', '#3d5f9e', '#b33a3a', '#d8c17a', '#6d7f5a', '#9aa3ad', '#f0b8b0', '#41464f', '#c7c9cc', '#7a5c48'];
    const hair = ['#1c1612', '#2a211b', '#3b2e24', '#55463a', '#8a8580'];
    const skin = ['#e9c7a6', '#d9b08c', '#f0d3b8', '#c99a76'];
    const rowH = 32;
    for (let y = 0; y < h; y += rowH) {
      g.fillStyle = '#6b6e75';
      g.fillRect(0, y, w, rowH);
      g.fillStyle = '#4a4d54';
      g.fillRect(0, y + rowH - 5, w, 5);
      for (let x = 0; x < w; ) {
        const pw = 30 + r() * 14;
        if (r() < 0.9) {
          const cx = x + pw / 2 + (r() - 0.5) * 6, top = y + 3 + r() * 4;
          g.fillStyle = shirts[Math.floor(r() * shirts.length)];
          g.beginPath();
          g.ellipse(cx, top + 21, pw * 0.42, 13, 0, Math.PI, 0);
          g.lineTo(cx + pw * 0.42, y + rowH - 5);
          g.lineTo(cx - pw * 0.42, y + rowH - 5);
          g.fill();
          g.fillStyle = skin[Math.floor(r() * skin.length)];
          g.beginPath();
          g.ellipse(cx, top + 8, 6.5, 8, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = r() < 0.15 ? ['#f5f5f5', '#1d3b6b', '#c23b2f'][Math.floor(r() * 3)] : hair[Math.floor(r() * hair.length)];
          g.beginPath();
          g.ellipse(cx, top + 4, 7, 5, 0, Math.PI, 0);
          g.fill();
        }
        x += pw;
      }
    }
  });
}
function glassTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3a4a5c';
    g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#c9ced3';
    g.fillRect(0, 0, w, 10);
    g.fillRect(0, 0, 6, h);
    g.fillRect(w / 2 - 2, 0, 4, h);
  });
}
function buildStands(C, s0, s1) {
  const w0 = C.width + 16;
  const conc = new THREE.MeshStandardMaterial({ map: photoTex('textures/concrete.jpg', true), color: '#e4e0d8', roughness: 0.92, side: THREE.DoubleSide });
  const crowdTex = crowdTexture();
  const crowd = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.95, side: THREE.DoubleSide });
  crowd.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = crowdTime;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <map_fragment>',
        `vec2 cuv = vMapUv;
        float row = floor(cuv.y * 16.0), col = floor(cuv.x * 28.0);
        cuv.y += sin(uTime * 2.6 + row * 1.9 + col * 2.7) * 0.0035 * step(0.6, fract(sin(row * 12.9 + col * 78.2) * 43758.5));
        vec4 sampledDiffuseColor = texture2D(map, cuv);
        diffuseColor *= sampledDiffuseColor;`
      );
  };
  crowd.customProgramCacheKey = () => 'crowd';
  const glass = new THREE.MeshStandardMaterial({ map: glassTexture(), metalness: 0.7, roughness: 0.12, side: THREE.DoubleSide });
  const roof = new THREE.MeshStandardMaterial({ color: '#e9ecee', metalness: 0.3, roughness: 0.45, side: THREE.DoubleSide });
  // 断面（前から後ろへ）。[dw, h] の点の列と材質、u の 1 枚の幅[m]
  const SEG = [
    { m: conc, pts: [[0, 0.03], [7, 0.03]], tu: 6 }, // 前の広場
    { m: conc, pts: [[7, 0], [7, 1.3]], tu: 6 }, // 前の壁
    { m: crowd, pts: [[7, 1.3], [24, 10.5]], tu: 12, rows: 1 }, // 下の段の客席
    { m: conc, pts: [[24, 10.5], [24.6, 10.5]], tu: 6 },
    { m: glass, pts: [[24.6, 10.5], [24.6, 16.5]], tu: 4, tv: 6 }, // ガラス張りの階
    { m: conc, pts: [[24.6, 16.5], [23.4, 16.5], [23.4, 17.8]], tu: 6 },
    { m: crowd, pts: [[23.4, 17.8], [38, 27.2]], tu: 12, rows: 1 }, // 上の段の客席
    { m: conc, pts: [[38, 27.2], [38, 33.4], [42, 33.4], [42, 0]], tu: 6 }, // 後ろの壁
    { m: roof, pts: [[39, 34.2], [5, 30.6], [5, 29.7]], tu: 8 }, // 屋根とふち
  ];
  const byMat = new Map();
  for (const seg of SEG) {
    const arr = byMat.get(seg.m) || { pos: [], uv: [], idx: [] };
    byMat.set(seg.m, arr);
    // 断面の長さ（v）
    let acc = 0;
    const vs = [0];
    for (let i = 1; i < seg.pts.length; i++) {
      acc += Math.hypot(seg.pts[i][0] - seg.pts[i - 1][0], seg.pts[i][1] - seg.pts[i - 1][1]);
      vs.push(acc);
    }
    const tv = seg.rows ? 0.8 * 16 : seg.tv || seg.tu;
    const nP = seg.pts.length;
    let ring = 0;
    const base0 = arr.pos.length / 3;
    for (let s = s0; s <= s1 + 0.01; s += 4, ring++) {
      for (let i = 0; i < nP; i++) {
        const a = W2(Math.min(s, s1), w0 + seg.pts[i][0]);
        arr.pos.push(a.x, seg.pts[i][1], a.z);
        arr.uv.push(Math.min(s, s1) / seg.tu, vs[i] / tv);
      }
      if (ring) {
        const b = base0 + ring * nP, p0 = b - nP;
        for (let i = 0; i < nP - 1; i++) arr.idx.push(p0 + i, b + i, p0 + i + 1, p0 + i + 1, b + i, b + i + 1);
      }
    }
  }
  for (const [m, arr] of byMat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(arr.uv, 2));
    g.setIndex(arr.idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    world.add(mesh);
  }
  // 両端のふた（断面の形の板）
  const outline = [[7, 0], [7, 1.3], [24, 10.5], [24.6, 10.5], [24.6, 16.5], [23.4, 17.8], [38, 27.2], [38, 33.4], [42, 33.4], [42, 0]];
  const tri = THREE.ShapeUtils.triangulateShape(outline.map(([x, y]) => new THREE.Vector2(x, y)), []);
  for (const s of [s0, s1]) {
    const pos = [];
    for (const [x, y] of outline) { const a = W2(s, w0 + x); pos.push(a.x, y, a.z); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(outline.flatMap(([x, y]) => [x / 6, y / 6]), 2));
    g.setIndex(tri.flat());
    g.computeVertexNormals();
    const cap = new THREE.Mesh(g, conc);
    cap.castShadow = true;
    world.add(cap);
  }
  // 屋根の下の梁と、ガラスの階の柱（10m ごと）
  const n = Math.floor((s1 - s0) / 10) + 1;
  const beamGeo = new THREE.BoxGeometry(0.35, 0.9, 1);
  const colGeo = new THREE.CylinderGeometry(0.22, 0.22, 1, 8);
  const steel = new THREE.MeshStandardMaterial({ color: '#d7dadd', metalness: 0.5, roughness: 0.4 });
  const beams = new THREE.InstancedMesh(beamGeo, steel, n), cols = new THREE.InstancedMesh(colGeo, steel, n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const s = s0 + i * 10;
    const f = W2(s, w0 + 5.5), b = W2(s, w0 + 38.5);
    const dx = b.x - f.x, dz = b.z - f.z, len = Math.hypot(dx, dz);
    pv.set((f.x + b.x) / 2, (30.2 + 33.6) / 2 - 1.3, (f.z + b.z) / 2);
    q.setFromAxisAngle(up, Math.atan2(-dx, -dz));
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.atan2(33.6 - 30.2, len) * -1);
    q.multiply(tilt);
    sc.set(1, 1, len);
    m4.compose(pv, q, sc);
    beams.setMatrixAt(i, m4);
    const c = W2(s, w0 + 24.3);
    m4.compose(pv.set(c.x, 13.5, c.z), q.identity(), sc.set(1, 6, 1));
    cols.setMatrixAt(i, m4);
  }
  beams.castShadow = cols.castShadow = true;
  world.add(beams, cols);
}

// ---- 大型ビジョン ----
let screenInfo = null;
function buildScreen(C) {
  const s = Math.max(200, C.length - 230);
  const a = W2(s, -62);
  const grp = new THREE.Group();
  grp.position.set(a.x, 0, a.z);
  grp.rotation.y = a.th + (C.dir > 0 ? 0 : Math.PI);
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 220;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  const frame = new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.6, metalness: 0.4 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(52, 12, 1.2), frame);
  body.position.set(0, 13, -0.7);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(50, 10.7), new THREE.MeshBasicMaterial({ map: tex, color: '#d8d8d8' }));
  scr.position.set(0, 13, 0.01);
  const legGeo = new THREE.BoxGeometry(1.2, 7, 1.2);
  grp.add(body, scr);
  for (const x of [-18, 0, 18]) {
    const leg = new THREE.Mesh(legGeo, frame);
    leg.position.set(x, 3.5, -0.7);
    grp.add(leg);
  }
  grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  world.add(grp);
  screenInfo = { cv, tex, last: -1 };
}
function drawScreen(time) {
  if (!screenInfo || !race || time - screenInfo.last < 0.5) return;
  screenInfo.last = time;
  const g = screenInfo.cv.getContext('2d'), w = 1024, h = 220;
  g.fillStyle = '#05070c';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.font = 'bold 40px sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(def && def.name ? String(def.name) : '', 24, 44);
  const lead = race.horses.reduce((m, h) => Math.max(m, h.s), 0);
  const rem = Math.max(0, Math.round(race.course.length - lead));
  g.textAlign = 'right';
  g.fillStyle = '#ffd34d';
  g.fillText(rem + 'm', w - 24, 44);
  const order = race.horses.slice().sort((a, b) => b.s - a.s).slice(0, 8);
  g.textAlign = 'center';
  order.forEach((hh, i) => {
    const x = 24 + i * 124;
    g.fillStyle = FRAME[hh.frame] || '#ffffff';
    g.fillRect(x, 100, 112, 96);
    g.font = 'bold 64px sans-serif';
    g.fillStyle = hh.frame === 1 || hh.frame === 5 ? '#111111' : '#ffffff';
    g.fillText(String(hh.num), x + 56, 150);
  });
  screenInfo.tex.needsUpdate = true;
}

// ---- ラチ沿いの伸びた草（十字に組んだ 2 枚の板） ----
function buildTufts(C, sMin, sMax) {
  const ta = photoTex('textures/tuft-a.jpg', true);
  ta.colorSpace = THREE.NoColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: photoTex('textures/tuft.jpg', true), alphaMap: ta, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, alphaToCoverage: true, color: '#d6e0b8' });
  const g1 = new THREE.PlaneGeometry(0.9, 0.45);
  g1.translate(0, 0.2, 0);
  const g2 = g1.clone().rotateY(Math.PI / 2);
  const geo = mergeSimple([g1, g2]);
  // 法線は上向き（板の向きで明るさが変わらないように）
  const nr = geo.attributes.normal;
  for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
  const list = [];
  const r = rng(29);
  // 外ラチの外側と、内ラチの内側
  for (let s = sMin; s < sMax; s += 1.3) {
    list.push([s + r(), C.width + 1.7 + r() * 1.2]);
    list.push([s + r(), -1.0 - r() * 1.2]);
  }
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  list.forEach(([ss, w], i) => {
    const a = W2(ss, w);
    pv.set(a.x, 0, a.z);
    q.setFromAxisAngle(up, r() * Math.PI);
    const z = 0.6 + r() * 0.8;
    sc.set(z, z * (0.7 + r() * 0.6), z);
    m4.compose(pv, q, sc);
    im.setMatrixAt(i, m4);
  });
  im.receiveShadow = true;
  world.add(im);
}

// ---- 蹴り上げる芝・土 ----
const MAXP = 700;
let parts = null, lastT = -1;
function makeParts() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const mesh = new THREE.InstancedMesh(geo, mat, MAXP);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < MAXP; i++) mesh.setColorAt(i, col.set('#000'));
  scene.add(mesh);
  parts = { mesh, p: new Float32Array(MAXP * 3), v: new Float32Array(MAXP * 3), life: new Float32Array(MAXP), size: new Float32Array(MAXP), next: 0, acc: new Map() };
}
const PCOL = { turf: ['#3f6b2c', '#5a7d3a', '#6b5137', '#4b3a2a'], dirt: ['#b89a76', '#a48563', '#c9ad88', '#8f7253'] };
function stepParts(time) {
  if (!parts) makeParts();
  let dt = lastT < 0 ? 0 : time - lastT;
  lastT = time;
  if (dt > 0.05 || dt < 0) dt = 0.016;
  const P = parts, col = new THREE.Color(), cols = PCOL[race.course.surface === 'dirt' ? 'dirt' : 'turf'];
  // 近くの馬の後ろ脚から、走る速さに応じて飛ばす
  for (const m of horses) {
    const h = m.userData.h;
    if (!m.visible || h.v < 7) continue;
    const dx = m.position.x - camera.position.x, dz = m.position.z - camera.position.z;
    if (dx * dx + dz * dz > 55 * 55) continue;
    let acc = (P.acc.get(h.num) || 0) + dt * (h.v - 6) * 4.5;
    const fx = Math.cos(m.rotation.y), fz = -Math.sin(m.rotation.y);
    while (acc >= 1) {
      acc -= 1;
      const i = P.next;
      P.next = (P.next + 1) % MAXP;
      const lat = (Math.random() - 0.5) * 0.5;
      P.p[i * 3] = m.position.x - fx * 0.9 + fz * lat;
      P.p[i * 3 + 1] = 0.06;
      P.p[i * 3 + 2] = m.position.z - fz * 0.9 - fx * lat;
      const back = 2 + Math.random() * 3.5, upv = 1.5 + Math.random() * 3;
      P.v[i * 3] = -fx * back + (Math.random() - 0.5) * 1.2;
      P.v[i * 3 + 1] = upv;
      P.v[i * 3 + 2] = -fz * back + (Math.random() - 0.5) * 1.2;
      P.life[i] = 0.5 + Math.random() * 0.4;
      P.size[i] = 0.035 + Math.random() * 0.06;
      P.mesh.setColorAt(i, col.set(cols[(Math.random() * cols.length) | 0]));
      P.mesh.instanceColor.needsUpdate = true;
    }
    P.acc.set(h.num, acc);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < MAXP; i++) {
    if (P.life[i] > 0) {
      P.life[i] -= dt;
      P.v[i * 3 + 1] -= 9.8 * dt;
      for (let k = 0; k < 3; k++) P.p[i * 3 + k] += P.v[i * 3 + k] * dt;
      if (P.p[i * 3 + 1] < 0.02) { P.p[i * 3 + 1] = 0.02; P.v[i * 3] *= 0.3; P.v[i * 3 + 2] *= 0.3; P.v[i * 3 + 1] = 0; }
    }
    const z = P.life[i] > 0 ? P.size[i] : 0;
    pv.set(P.p[i * 3], P.p[i * 3 + 1], P.p[i * 3 + 2]);
    q.setFromEuler(e.set(i, i * 1.7, 0));
    m4.compose(pv, q, sc.set(z, z * 0.6, z));
    P.mesh.setMatrixAt(i, m4);
  }
  P.mesh.instanceMatrix.needsUpdate = true;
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
  scene.fog = new THREE.Fog(S.fog, 160, 1300);
  hemi.color.set(S.hemiSky);
  hemi.intensity = S.hemi;
  scene.environment = null;
  if (finish) finish.uniforms.uSat.value = S.sat || 1.0;
  sun.color.set(S.sun);
  sun.intensity = S.sunI;
  renderer.toneMappingExposure = S.exp;
  const homeTh = Render.trackAt(C.length - 150).th;
  const az = homeTh + S.rel * C.dir;
  sunDir.set(Math.cos(az) * Math.cos(S.alt), Math.sin(S.alt), -Math.sin(az) * Math.cos(S.alt));
  skyMat.uniforms.sunDir.value.copy(sunDir);
  skyMat.uniforms.useTex.value = 0;
  if (S.tex) {
    // 写真の中の太陽が、ゲームの太陽の向きに来るように回す
    skyMat.uniforms.uOff.value = S.u - az / (Math.PI * 2);
    skyMat.uniforms.gain.value.fromArray(S.gain);
    const key = skyKey;
    const t = photoTex(S.tex, false);
    const apply = () => {
      if (!world || world.userData.sky !== key) return;
      skyMat.uniforms.skyTex.value = t;
      skyMat.uniforms.useTex.value = 1;
      scene.environment = skyEnv(key + ':' + skyMat.uniforms.uOff.value.toFixed(3), S);
      scene.environmentIntensity = S.env;
    };
    world.userData.sky = key;
    if (t.image && t.image.width) apply();
    else t.userData.ready.then((ok) => ok && apply());
  }

  // 地面
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200), groundMat(photoTex('textures/grass.jpg', true), 3.2, { tint: '#c4d0a8' }));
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
      uv.push(s, s);
      if (n) { const i = n * 2; idx.push(i - 2, i, i - 1, i - 1, i, i + 1); }
      n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('sCoord', new THREE.Float32BufferAttribute(uv, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    world.add(m);
  };
  const turfMat = groundMat(photoTex('textures/turf.jpg', true), 2.4, { stripe: 1, tint: '#d8e6c4', rough: 0.9 });
  const dirtMat = groundMat(photoTex('textures/dirt.jpg', true), 2.0, { tint: '#c9a888', rough: 1 });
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
  buildTufts(C, sMin, sMax);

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

  // ---- スタンド：断面の形を、ホームストレッチに沿って伸ばして作る ----
  // dw: スタンドの前の端からの距離[m]（外側が +）、h: 高さ[m]
  const inHome = (s) => Sim.inHome(C, s);
  let run = null, best = null;
  for (let s = sMin; s <= sMax; s += 2) {
    if (inHome(s)) {
      if (!run) run = [s, s];
      run[1] = s;
      if (!best || run[1] - run[0] > best[1] - best[0]) best = run.slice();
    } else run = null;
  }
  if (best && best[1] - best[0] > 120) buildStands(C, best[0] + 25, best[1] - 25);

  // ---- 大型ビジョン（内馬場、ゴールの手前の向かい側） ----
  buildScreen(C);

  // ---- 木：葉の房の写真を幹と枝のまわりに重ねた木（3 種類を、向きと大きさを変えて並べる） ----
  const spots = [];
  for (let s = Math.floor(sMin / 25) * 25; s < sMax; s += 25) {
    if (inHome(s)) continue;
    spots.push([s, 55 + (hash(Math.floor(s / 25)) % 30)]);
    if (hash(Math.floor(s / 25) + 77) % 3 !== 0) spots.push([s + 11, 95 + (hash(Math.floor(s / 25) + 5) % 40)]);
  }
  for (let s = Math.floor(sMin / 40) * 40; s < sMax; s += 40) spots.push([s + 13, -40 - (hash(Math.floor(s / 40) + 9) % 20)]);
  buildTrees(spots);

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
    const tint = new THREE.Color(col).lerp(new THREE.Color(S.fog), skyKey === 'day' ? 0.4 : 0.55);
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
  if (parts) parts.life.fill(0);
  lastT = -1;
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
  const pr = low ? Math.min(dpr, 1) : Math.min(dpr, 1.5);
  const sizeKey = W + 'x' + H + '@' + pr;
  if (sizeKey !== lastSize) {
    lastSize = sizeKey;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    if (composer) {
      composer.setPixelRatio(pr);
      composer.setSize(W, H);
    }
  }

  // 馬
  for (const m of horses) {
    const h = m.userData.h;
    const a = W2(h.s - 0.4, h.x);
    m.position.set(a.x, 0, a.z);
    m.rotation.y = a.th;
    const ph = (((time * (h.v / 6.5) + m.userData.phase) % 1) + 1) % 1;
    poseHorse(m, ph, Math.min(1, h.v / 10));
    m.visible = !(h.isPlayer && !pov && !o.showPlayer);
    m.userData.setJockeyVisible(!(h.isPlayer && pov));
  }
  gateMesh.visible = !!o.gateWorld;
  crowdTime.value = time;
  drawScreen(time);
  stepParts(time);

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
  if (composer && !low) {
    // スピードが出るほど、画面の外側を放射状にぼかす（地平線の消える点を中心に）
    finish.uniforms.uBlur.value = Math.max(0, Math.min(1, ((o.speed || 0) - 15.5) / 3.5));
    tmp.set(c.x + Math.cos(th) * 500, 0, c.z - Math.sin(th) * 500).project(camera);
    finish.uniforms.uCenter.value.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5);
    composer.render();
  } else {
    renderer.render(scene, camera);
  }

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
        pm.userData.bits[z < 0 ? 0 : 1].getWorldPosition(tmp);
        tmp.project(camera);
        return { x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H };
      });
    }
  }
  return out;
}

// 写真の素材がすべて読み込み終わったら解決する
function ready() {
  return Promise.all(Object.values(texCache).map((t) => t.userData.ready));
}

window.View3D = { init, setRace, render, setLowQuality, ready, get lowQuality() { return low; } };
window.dispatchEvent(new Event('view3d-ready'));

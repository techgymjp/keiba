// 馬と騎手の 3D モデル（three.js の基本図形だけで作る。外部の素材は使わない）
// 向き：+x が前、+y が上、z が横。単位はメートル
import * as THREE from './lib/three.module.min.js';

// 断面を楕円にして、曲線に沿ってつなぐ（胴・首・頭をひと続きに）
function sweep(points, radii, segs = 90, ring = 28) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const rcurve = new THREE.CatmullRomCurve3(radii.map((r) => new THREE.Vector3(r[0], r[1], r[2] || 0)), false, 'catmullrom', 0.5);
  const pos = [], idx = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const r = rcurve.getPoint(t);
    const side = new THREE.Vector3().crossVectors(tan, up).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, tan).normalize();
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      // 下側を少しふくらませる（腹）。r.z は下へのふくらみ
      const yy = s < 0 ? s * (1 + r.z) : s;
      // 角の丸い四角に近い断面（superellipse）
      const e = 0.8;
      const cx = Math.sign(c) * Math.abs(c) ** e, sy = Math.sign(yy) * Math.abs(yy) ** e;
      pos.push(p.x + side.x * cx * r.x + nrm.x * sy * r.y, p.y + side.y * cx * r.x + nrm.y * sy * r.y, p.z + side.z * cx * r.x + nrm.z * sy * r.y);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * ring + j, b = i * ring + ((j + 1) % ring), c = (i + 1) * ring + j, d = (i + 1) * ring + ((j + 1) % ring);
      idx.push(a, c, b, b, c, d);
    }
  }
  // 両端をふさぐ
  for (const [i0, flip] of [[0, true], [segs, false]]) {
    const p = curve.getPointAt(i0 / segs);
    const ci = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    for (let j = 0; j < ring; j++) {
      const a = i0 * ring + j, b = i0 * ring + ((j + 1) % ring);
      if (flip) idx.push(ci, a, b);
      else idx.push(ci, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 先が細くなる円柱（上端が原点、下へ len）
function limb(rTop, rBot, len, mat, rTopZ) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, 18, 4);
  g.translate(0, -len / 2, 0);
  if (rTopZ) g.scale(1, 1, rTopZ);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}
function ball(r, mat, sx = 1, sy = 1, sz = 1) {
  const g = new THREE.SphereGeometry(r, 20, 14);
  g.scale(sx, sy, sz);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

// 脚：関節ごとに入れ子の Group。angles は各関節の角度（z 軸まわり、前へ振ると +）
function buildLeg(front, mats, sock) {
  const root = new THREE.Group();
  const segs = front
    ? [[0.12, 0.1, 0.34, 1.0], [0.095, 0.05, 0.42, 1.0], [0.042, 0.038, 0.28, 1.0], [0.036, 0.034, 0.13, 1.0]]
    : [[0.14, 0.11, 0.42, 1.0], [0.095, 0.05, 0.48, 1.0], [0.045, 0.04, 0.36, 1.0], [0.036, 0.034, 0.13, 1.0]];
  const joints = [];
  let parent = root;
  segs.forEach(([a, b, len], i) => {
    const j = new THREE.Group();
    parent.add(j);
    const mat = sock && i >= 2 ? mats.sock : mats.coat;
    j.add(limb(a, b, len, mat, i === 0 ? 0.8 : i === 1 ? 1.1 : 1));
    if (i > 0) j.add(ball(a * 1.05, mat, 1, 1, i === 1 ? 1.1 : 1));
    const next = new THREE.Group();
    next.position.y = -len;
    j.add(next);
    joints.push(j);
    parent = next;
  });
  // 球節と蹄
  parent.add(ball(0.045, sock ? mats.sock : mats.coat, 1, 1, 1));
  const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.08, 16), mats.hoof);
  hoof.position.y = -0.04;
  hoof.castShadow = true;
  parent.add(hoof);
  joints.push(parent);
  return { root, joints };
}

const COAT_COLORS = { kurige: '#a5532a', kage: '#7a4524', kurokage: '#55301a', aokage: '#2a1c14', ashige: '#a39a92', tochi: '#8a4b22' };

export function makeHorse(opt = {}) {
  const coatCol = new THREE.Color(opt.coat || COAT_COLORS.kage);
  const maneCol = opt.mane ? new THREE.Color(opt.mane) : coatCol.clone().multiplyScalar(0.25);
  const mats = {
    coat: new THREE.MeshPhysicalMaterial({ color: coatCol, roughness: 0.42, metalness: 0, sheen: 0.6, sheenRoughness: 0.4, sheenColor: coatCol.clone().lerp(new THREE.Color('#ffffff'), 0.4), clearcoat: 0.15, clearcoatRoughness: 0.5 }),
    sock: new THREE.MeshStandardMaterial({ color: '#ecebe4', roughness: 0.7 }),
    hoof: new THREE.MeshStandardMaterial({ color: '#2b2621', roughness: 0.6 }),
    mane: new THREE.MeshStandardMaterial({ color: maneCol, roughness: 0.8, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.4 }),
    leather: new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.5 }),
    white: new THREE.MeshStandardMaterial({ color: '#f4f3ee', roughness: 0.8 }),
  };
  const horse = new THREE.Group();
  const body = new THREE.Group(); // 上下に揺れる部分
  horse.add(body);

  // 胴・首・頭（尾の付け根 → 口先）
  const P = (x, y) => new THREE.Vector3(x, y, 0);
  const pts = [P(-1.0, 1.47), P(-0.86, 1.46), P(-0.62, 1.44), P(-0.3, 1.4), P(0.02, 1.35), P(0.34, 1.36), P(0.58, 1.42), P(0.76, 1.56), P(0.9, 1.74), P(1.02, 1.9), P(1.12, 2.0), P(1.24, 1.98), P(1.42, 1.8), P(1.56, 1.62), P(1.62, 1.56)];
  // [横半径, 縦半径, 腹のふくらみ]
  const rad = [[0.14, 0.13], [0.3, 0.27, 0.1], [0.34, 0.33, 0.15], [0.31, 0.33, 0.15], [0.32, 0.37, 0.25], [0.3, 0.39, 0.25], [0.28, 0.38, 0.2], [0.25, 0.34, 0.1], [0.2, 0.28], [0.15, 0.22], [0.11, 0.15], [0.11, 0.14], [0.09, 0.115], [0.075, 0.09], [0.055, 0.065]];
  const torso = new THREE.Mesh(sweep(pts, rad), mats.coat);
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);
  // トモと肩の筋肉のふくらみ
  for (const z of [-1, 1]) {
    const hip = ball(0.27, mats.coat, 1.3, 1.15, 0.62);
    hip.position.set(-0.68, 1.35, z * 0.13);
    body.add(hip);
    const sh = ball(0.22, mats.coat, 1.3, 1.3, 0.55);
    sh.position.set(0.52, 1.3, z * 0.13);
    sh.rotation.z = -0.5;
    body.add(sh);
    // 耳
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.15, 10), mats.coat);
    ear.position.set(1.13, 2.13, z * 0.06);
    ear.rotation.set(z * 0.25, 0, -0.35);
    body.add(ear);
    // 目
    const eye = ball(0.022, mats.dark);
    eye.position.set(1.28, 1.95, z * 0.1);
    body.add(eye);
    // 鼻の穴
    const nos = ball(0.018, mats.dark, 1, 1.3, 1);
    nos.position.set(1.6, 1.58, z * 0.035);
    body.add(nos);
  }
  // たてがみ（首の上に薄い板を並べる）
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const x = 0.72 + t * 0.4, y = 1.7 + t * 0.4 + Math.sin(t * Math.PI) * 0.05;
    const lock = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.16 - t * 0.06), mats.mane);
    lock.position.set(x, y, 0.04);
    lock.rotation.set(0.5, 0, 0.6 - t * 0.5);
    lock.castShadow = true;
    body.add(lock);
  }
  // 頭絡
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 6, 24), mats.leather);
  strap.position.set(1.14, 1.98, 0);
  strap.rotation.y = Math.PI / 2;
  strap.rotation.x = 0.3;
  body.add(strap);
  const nb = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 6, 24), mats.white);
  nb.position.set(1.44, 1.74, 0);
  nb.rotation.set(0, Math.PI / 2, 0.6);
  body.add(nb);

  // 尾（付け根から垂れ、走ると後ろへなびく）
  const tail = new THREE.Group();
  tail.position.set(-1.0, 1.47, 0);
  body.add(tail);
  const tailParts = [];
  let tp = tail;
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Group();
    tp.add(seg);
    const r0 = 0.045 + i * 0.018, r1 = 0.05 + (i + 1) * 0.02;
    const m = limb(i === 5 ? r0 : r0, i === 5 ? 0.03 : r1, 0.13, mats.mane);
    seg.add(m);
    const nx = new THREE.Group();
    nx.position.y = -0.13;
    seg.add(nx);
    tailParts.push(seg);
    tp = nx;
  }

  // 鞍とゼッケン
  // ゼッケン（鞍の下の布。胴の横に少しだけ出る）
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.28, 0.66), mats.white);
  cloth.position.set(0.05, 1.5, 0);
  cloth.castShadow = true;
  body.add(cloth);
  const numTex = opt.num ? numberTexture(opt.num) : null;
  if (numTex) {
    for (const z of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.22), new THREE.MeshStandardMaterial({ map: numTex, roughness: 0.8 }));
      pl.position.set(0.05, 1.5, z * 0.333);
      if (z < 0) pl.rotation.y = Math.PI;
      body.add(pl);
    }
  }
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.5), mats.leather);
  saddle.position.set(0.08, 1.79, 0);
  body.add(saddle);

  // 脚
  const legs = {};
  const sock = opt.socks || 0;
  for (const [key, front, x, y, z, bit] of [['LF', true, 0.52, 1.28, -0.14, 4], ['RF', true, 0.52, 1.28, 0.14, 8], ['LH', false, -0.66, 1.32, -0.15, 1], ['RH', false, -0.66, 1.32, 0.15, 2]]) {
    const leg = buildLeg(front, mats, sock & bit);
    leg.root.position.set(x, y, z);
    body.add(leg.root);
    legs[key] = leg;
  }

  // 騎手
  const jockey = makeJockey(opt);
  jockey.position.set(0.12, 1.8, 0);
  body.add(jockey);

  horse.userData = { body, legs, tailParts, jockey };
  bakeGroups(horse);
  return horse;
}

// ---- 描画の回数を減らす：各 Group の直下の、模様のない部品を頂点の色つきで 1 つにまとめる ----
const SHARED = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, side: THREE.DoubleSide });
function bakeGroups(root) {
  const groups = [];
  root.traverse((o) => { if (!o.isMesh) groups.push(o); });
  for (const g of groups) {
    const parts = g.children.filter((c) => c.isMesh && !c.material.map);
    if (!parts.length) continue;
    const geos = [];
    for (const m of parts) {
      m.updateMatrix();
      let geo = m.geometry.clone();
      geo.applyMatrix4(m.matrix);
      if (geo.index) geo = geo.toNonIndexed();
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      const c = m.material.color;
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geos.push(geo);
      g.remove(m);
    }
    const merged = mergeGeos(geos);
    const mesh = new THREE.Mesh(merged, SHARED);
    mesh.castShadow = true;
    g.add(mesh);
  }
}
function mergeGeos(geos) {
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const arr = new Float32Array(n * 3);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[k].array, o); o += g.attributes[k].array.length; }
    out.setAttribute(k, new THREE.BufferAttribute(arr, 3));
  }
  out.computeBoundingSphere();
  return out;
}

function numberTexture(n) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f3ee';
  g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#111';
  g.font = 'bold 64px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 64, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function silkTexture(c1, c2, pattern) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = c1;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = c2;
  if (pattern === 1) for (let y = 8; y < 64; y += 20) g.fillRect(0, y, 64, 8);
  else if (pattern === 2) for (let x = 6; x < 64; x += 18) g.fillRect(x, 0, 7, 64);
  else if (pattern === 3) {
    g.beginPath();
    g.moveTo(0, 10); g.lineTo(10, 0); g.lineTo(64, 54); g.lineTo(54, 64); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeJockey(opt) {
  const silk = new THREE.MeshStandardMaterial({ map: silkTexture(opt.silk1 || '#c8102e', opt.silk2 || '#ffffff', opt.pattern ?? 1), roughness: 0.55, sheen: 0.5 });
  const sleeve = new THREE.MeshStandardMaterial({ color: opt.pattern === 1 || opt.pattern === 2 ? opt.silk2 || '#ffffff' : opt.silk1 || '#c8102e', roughness: 0.55 });
  const pants = new THREE.MeshStandardMaterial({ color: '#efeee8', roughness: 0.8 });
  const boot = new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.35 });
  const cap = new THREE.MeshStandardMaterial({ color: opt.cap || '#ffffff', roughness: 0.4 });
  const skin = new THREE.MeshStandardMaterial({ color: '#c99a78', roughness: 0.7 });
  const j = new THREE.Group();
  const torso = new THREE.Group();
  j.add(torso);
  // 前かがみの上体（ほぼ水平。お尻を浮かせ、背中を丸める）
  const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 6, 16), silk);
  back.rotation.z = Math.PI / 2 - 0.18;
  back.scale.set(1, 1, 1.25);
  back.position.set(0.12, 0.3, 0);
  torso.add(back);
  // 頭とヘルメット（顔は前、少し上げる）
  const head = new THREE.Group();
  head.position.set(0.44, 0.38, 0);
  torso.add(head);
  head.add(ball(0.1, skin));
  const helm = ball(0.118, cap, 1.08, 0.88, 1);
  helm.position.set(-0.01, 0.04, 0);
  head.add(helm);
  const gog = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.013, 6, 20, Math.PI), boot);
  gog.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  gog.position.set(0.0, 0.02, 0);
  head.add(gog);
  for (const z of [-1, 1]) {
    // 腕：肩から前下へ。手は首の上で手綱を持つ
    const sx = 0.34, sy = 0.32, hx = 0.62, hy = -0.02;
    const ex = 0.46, ey = 0.08;
    const seg = (x0, y0, x1, y1, r0, r1, mat, zz) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const m = limb(r0, r1, len, mat);
      m.position.set(x0, y0, zz);
      m.rotation.z = Math.atan2(x1 - x0, -(y1 - y0)) ;
      return m;
    };
    torso.add(seg(sx, sy, ex, ey, 0.055, 0.045, sleeve, z * 0.17));
    torso.add(seg(ex, ey, hx, hy, 0.045, 0.038, sleeve, z * 0.12));
    const hand = ball(0.045, pants);
    hand.position.set(hx, hy, z * 0.1);
    torso.add(hand);
    // 脚：お尻 → 膝（前・高い） → 足首（あぶみ）
    j.add(seg(-0.04, 0.22, 0.24, 0.12, 0.085, 0.065, pants, z * 0.2));
    j.add(seg(0.24, 0.12, 0.08, -0.24, 0.06, 0.045, boot, z * 0.28));
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.08), boot);
    st.position.set(0.1, -0.26, z * 0.28);
    j.add(st);
  }
  j.userData = { torso };
  return j;
}

// 襲歩（ギャロップ）の 1 周期 phase 0..1。各脚の関節の向き（真下が 0、前へ振ると +）を
// 着地 → 支え → 蹴り出し → 折りたたみ → 前へ伸ばす の 6 コマで決め、間はなめらかにつなぐ
const OFF = { LH: 0.0, RH: 0.1, LF: 0.4, RF: 0.5 };
const KEYS = {
  F: [[0, -0.2, 0.35, 0.35, 0.6], [0.15, -0.5, 0, 0, 0.9], [0.3, -0.9, -0.45, -0.5, -0.1], [0.45, -0.7, -0.2, -1.9, -2.0], [0.65, -0.1, 0.5, -0.8, -0.8], [0.85, 0.1, 0.75, 0.6, 0.5], [1, -0.2, 0.35, 0.35, 0.6]],
  H: [[0, 0.85, -0.1, 0.35, 0.6], [0.15, 0.5, -0.5, 0, 0.9], [0.3, 0.05, -1.0, -0.6, -0.2], [0.45, 0.15, -1.1, -0.2, -0.8], [0.65, 0.75, -0.9, 0.1, -0.4], [0.85, 1.0, -0.4, 0.4, 0.3], [1, 0.85, -0.1, 0.35, 0.6]],
};
const STAND = { F: [-0.45, 0, 0, 0.45], H: [0.45, -0.55, 0.05, 0.45] };
function sample(keys, ph) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] <= ph) i++;
  const a = keys[i], b = keys[i + 1];
  let t = (ph - a[0]) / (b[0] - a[0]);
  t = t * t * (3 - 2 * t);
  return [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * t);
}
export function poseHorse(horse, phase, speed = 1) {
  const { body, legs, tailParts, jockey } = horse.userData;
  const k = Math.min(1, speed);
  for (const key in legs) {
    const kind = key[1];
    const g = sample(KEYS[kind], (phase + OFF[key]) % 1);
    const st = STAND[kind];
    const abs = g.map((v, i) => st[i] + (v - st[i]) * k);
    const j = legs[key].joints;
    let prev = 0;
    for (let i = 0; i < 4; i++) {
      j[i].rotation.z = abs[i] - prev;
      prev = abs[i];
    }
  }
  const a = phase * Math.PI * 2;
  body.position.y = Math.sin(a * 1) * 0.05 * k;
  body.rotation.z = Math.sin(a + 0.8) * 0.04 * k;
  tailParts.forEach((p, i) => {
    p.rotation.z = (i === 0 ? -0.9 * k - 0.2 : -0.12 * k) + Math.sin(a * 2 + i * 0.6) * 0.05;
    p.rotation.x = Math.sin(a + i * 0.5) * 0.06;
  });
  jockey.userData.torso.position.y = -Math.sin(a) * 0.04 * k;
}

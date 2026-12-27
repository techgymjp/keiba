// 馬と騎手の 3D モデル（three.js の図形をコードで組み立てる。外部のモデルは使わない）
// 1 頭を「骨入りの形」（SkinnedMesh）にまとめる：関節がなめらかに曲がり、描く回数も少ない
// 向き：+x が前、+y が上、z が横（+z が右）。単位はメートル
import * as THREE from './lib/three.module.min.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- 形を集める入れ物：位置・色・骨の番号と重み・（あれば）uv ----
class Builder {
  constructor(uv = false) {
    this.pos = [];
    this.col = [];
    this.si = [];
    this.sw = [];
    this.uv = uv ? [] : null;
    this.idx = [];
  }
  get n() {
    return this.pos.length / 3;
  }
  // w: [[骨の番号, 重み], ...]（最大 4 つ）
  vert(p, c, w, uv) {
    this.pos.push(p.x, p.y, p.z);
    this.col.push(c.r, c.g, c.b);
    const ws = w.slice(0, 4);
    let sum = 0;
    for (const [, x] of ws) sum += x;
    for (let i = 0; i < 4; i++) {
      this.si.push(ws[i] ? ws[i][0] : 0);
      this.sw.push(ws[i] ? ws[i][1] / sum : 0);
    }
    if (this.uv) this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    return this.n - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

// 中心線に沿って、断面（だ円に近い形）をつなぐ管
// rings: [{ c: 中心, t: 進む向き, rx: 横半径, ry: 縦半径, belly: 下へのふくらみ, col(angle), w: 重み, v: uv の v }]
// e: 断面の角の丸さ（1 でだ円、小さいほど四角に近い）
function tube(B, rings, ring = 24, e = 0.85, cap = true, up = V(0, 1, 0)) {
  const start = B.n;
  for (const R of rings) {
    const tan = R.t.clone().normalize();
    let side = new THREE.Vector3().crossVectors(tan, up);
    if (side.lengthSq() < 1e-6) side = V(0, 0, 1);
    side.normalize();
    const nrm = new THREE.Vector3().crossVectors(side, tan).normalize();
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const yy = s < 0 ? s * (1 + (R.belly || 0)) : s * (1 + (R.top || 0));
      const cx = Math.sign(c) * Math.abs(c) ** e, sy = Math.sign(yy) * Math.abs(yy) ** e;
      const p = R.c.clone().addScaledVector(side, cx * R.rx).addScaledVector(nrm, sy * R.ry);
      if (R.off) p.add(R.off(a));
      B.vert(p, R.col(a, p), R.w, [j / ring, R.v || 0]);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < ring; j++) {
      const a = start + i * ring + j, b = start + i * ring + ((j + 1) % ring), c = start + (i + 1) * ring + j, d = start + (i + 1) * ring + ((j + 1) % ring);
      B.tri(a, c, b);
      B.tri(b, c, d);
    }
  }
  if (cap) {
    for (const [ri, flip] of [[0, true], [rings.length - 1, false]]) {
      const R = rings[ri];
      const ci = B.vert(R.c, R.col(0, R.c), R.w, [0.5, R.v || 0]);
      for (let j = 0; j < ring; j++) {
        const a = start + ri * ring + j, b = start + ri * ring + ((j + 1) % ring);
        if (flip) B.tri(ci, a, b);
        else B.tri(ci, b, a);
      }
    }
  }
}

// だ円体（中心 c、半径 r=[x,y,z]、回転 rz）
function blob(B, c, r, col, w, rz = 0, seg = 14) {
  const start = B.n;
  const q = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), rz);
  for (let i = 0; i <= seg; i++) {
    const th = (i / seg) * Math.PI;
    for (let j = 0; j <= seg * 2; j++) {
      const ph = (j / (seg * 2)) * Math.PI * 2;
      const p = V(Math.sin(th) * Math.cos(ph) * r[0], Math.cos(th) * r[1], Math.sin(th) * Math.sin(ph) * r[2]).applyQuaternion(q).add(c);
      B.vert(p, typeof col === 'function' ? col(p) : col, w);
    }
  }
  const W = seg * 2 + 1;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < seg * 2; j++) {
      const a = start + i * W + j, b = a + 1, c2 = a + W, d = c2 + 1;
      B.tri(a, c2, b);
      B.tri(b, c2, d);
    }
  }
}

// 細い管（2 点の間。手綱・ストラップなど）
function rod(B, p0, p1, r, col, w0, w1, n = 4, seg = 6) {
  const d = p1.clone().sub(p0);
  const rings = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    rings.push({ c: p0.clone().addScaledVector(d, t), t: d, rx: r, ry: r, col: () => col, w: t < 0.5 ? (w1 ? [[w0, 1 - t], [w1, t]] : [[w0, 1]]) : (w1 ? [[w0, 1 - t], [w1, t]] : [[w0, 1]]) });
  }
  tube(B, rings, seg, 1, true, Math.abs(d.clone().normalize().y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0));
}

// 毛の束（帯）：点の列に沿って、幅が細くなっていく板
function strand(B, pts, width, col, ws, normal) {
  const start = B.n;
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1);
    const dir = (i < pts.length - 1 ? pts[i + 1].clone().sub(pts[i]) : pts[i].clone().sub(pts[i - 1])).normalize();
    const side = new THREE.Vector3().crossVectors(dir, normal).normalize();
    const hw = (width * (1 - t * 0.75)) / 2;
    const c = col(t);
    B.vert(pts[i].clone().addScaledVector(side, -hw), c, ws[i]);
    B.vert(pts[i].clone().addScaledVector(side, hw), c, ws[i]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = start + i * 2;
    B.tri(a, a + 2, a + 1);
    B.tri(a + 1, a + 2, a + 3);
  }
}

// ---- 毛色 ----
// points: 脚先・たてがみ・尾が黒い（鹿毛系）
const COATS = {
  '#a5532a': { mane: '#8a3f1c', points: false, muzzle: '#6e4a3a' }, // 栗毛
  '#7a4524': { mane: '#16110d', points: true, muzzle: '#3b2a22' }, // 鹿毛
  '#55301a': { mane: '#120d0a', points: true, muzzle: '#2c1f18' }, // 黒鹿毛
  '#2a1c14': { mane: '#0e0a08', points: true, muzzle: '#20160f' }, // 青鹿毛
  '#9e8f84': { mane: '#cfc8bf', points: false, muzzle: '#4a4440', grey: true }, // 芦毛
  '#a39a92': { mane: '#d9d2c8', points: false, muzzle: '#4a4440', grey: true }, // 芦毛
  '#8a4b22': { mane: '#a86a3a', points: false, muzzle: '#5e3d2c' }, // 栃栗毛
};

// 共有の材質（すべての馬で同じ。色は頂点の色）
let COAT_MAT = null;
function coatMaterial() {
  if (COAT_MAT) return COAT_MAT;
  COAT_MAT = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.46,
    metalness: 0,
    sheen: 0.45,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color('#5a5048'),
    clearcoat: 0.12,
    clearcoatRoughness: 0.45,
    side: THREE.DoubleSide,
  });
  return COAT_MAT;
}

// ---- 骨 ----
// 番号は B.vert の重みに使う
function makeBones() {
  const list = [];
  const add = (name, parent, pos) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(pos);
    if (parent) parent.add(b);
    list.push(b);
    b.userData.i = list.length - 1;
    b.userData.world = parent ? parent.userData.world.clone().add(pos) : pos.clone();
    return b;
  };
  const root = add('root', null, V(0, 0, 0));
  const body = add('body', root, V(0, 0, 0));
  const neck = add('neck', body, V(0.55, 1.58, 0));
  const head = add('head', neck, V(1.12, 2.04, 0).sub(V(0.55, 1.58, 0)));
  const tail = [];
  let tp = add('tail0', body, V(-1.0, 1.46, 0));
  tail.push(tp);
  for (let i = 1; i < 7; i++) {
    tp = add('tail' + i, tp, V(0, -0.13, 0));
    tail.push(tp);
  }
  const legs = {};
  for (const [key, front, x, y, z] of LEG_ROOTS) {
    const lens = front ? FRONT_LENS : HIND_LENS;
    const j = [];
    let p = add(key + '0', body, V(x, y, z));
    j.push(p);
    for (let i = 0; i < 4; i++) {
      p = add(key + (i + 1), p, V(0, -lens[i], 0));
      j.push(p);
    }
    legs[key] = j;
  }
  const jRoot = add('jRoot', body, V(0.1, 1.8, 0));
  const pelvis = add('pelvis', jRoot, V(-0.04, 0.3, 0));
  const jTorso = add('jTorso', pelvis, V(0.02, 0.02, 0));
  return { list, root, body, neck, head, tail, legs, jRoot, pelvis, jTorso };
}
const LEG_ROOTS = [
  ['LF', true, 0.5, 1.3, -0.14],
  ['RF', true, 0.5, 1.3, 0.14],
  ['LH', false, -0.66, 1.34, -0.15],
  ['RH', false, -0.66, 1.34, 0.15],
];
const FRONT_LENS = [0.34, 0.42, 0.28, 0.13];
const HIND_LENS = [0.42, 0.48, 0.36, 0.13];
const SOCK_BIT = { LH: 1, RH: 2, LF: 4, RF: 8 };

// 前脚・後脚の太さ（上からの距離 d、前後の半径 rx、横の半径 rz、中心の前後のずれ dx）
const FRONT_PROFILE = [
  [-0.05, 0.11, 0.09], [0.02, 0.14, 0.11], [0.12, 0.135, 0.1], [0.26, 0.12, 0.09], [0.34, 0.11, 0.085, 0.01], [0.46, 0.1, 0.075],
  [0.6, 0.075, 0.06], [0.7, 0.058, 0.052], [0.76, 0.066, 0.06, 0.008], [0.81, 0.052, 0.046], [0.9, 0.044, 0.034, -0.004], [1.0, 0.045, 0.034, -0.006],
  [1.04, 0.056, 0.046, -0.01], [1.08, 0.046, 0.04], [1.13, 0.042, 0.038, 0.004], [1.165, 0.05, 0.047, 0.008], [1.17, 0.052, 0.049, 0.008], [1.25, 0.064, 0.058, 0.02],
];
const HIND_PROFILE = [
  [-0.06, 0.15, 0.11], [0.02, 0.18, 0.13], [0.16, 0.17, 0.12], [0.32, 0.14, 0.1], [0.42, 0.12, 0.085], [0.56, 0.11, 0.07, -0.01],
  [0.72, 0.075, 0.052, -0.01], [0.84, 0.062, 0.047], [0.9, 0.07, 0.05, -0.025], [0.96, 0.056, 0.043, -0.01], [1.06, 0.048, 0.036], [1.2, 0.047, 0.035, -0.004],
  [1.26, 0.057, 0.046, -0.01], [1.3, 0.046, 0.04], [1.35, 0.042, 0.038, 0.004], [1.385, 0.05, 0.047, 0.008], [1.39, 0.052, 0.049, 0.008], [1.47, 0.064, 0.058, 0.02],
];

function buildLeg(B, bones, key, front, look) {
  const lens = front ? FRONT_LENS : HIND_LENS;
  const prof = front ? FRONT_PROFILE : HIND_PROFILE;
  const j = bones.legs[key];
  const top = j[0].userData.world;
  const total = lens.reduce((a, b) => a + b, 0);
  const knee = lens[0] + lens[1]; // ひざ（前）・飛節（後）
  const fet = knee + lens[2]; // 球節
  const sock = look.socks & SOCK_BIT[key];
  const coat = look.coat, dark = look.leg, white = new THREE.Color('#ecebe5'), hoof = new THREE.Color('#2a2420'), hoofW = new THREE.Color('#8a7d6c');
  // 関節の境目で、上下の骨の重みをなめらかに混ぜる
  const bounds = [0, lens[0], lens[0] + lens[1], knee + lens[2], fet + lens[3]];
  const weight = (d) => {
    // 付け根より上は胴に、付け根の少し下から脚の骨に移す（上の端が胴から飛び出さない）
    if (d < 0.12) {
      const t = smooth(-0.06, 0.12, d);
      return [[j[0].userData.i, Math.max(t, 0.0001)], [bones.body.userData.i, Math.max(1 - t, 0.0001)]];
    }
    for (let k = 1; k < 4; k++) {
      const b = bounds[k];
      if (Math.abs(d - b) < 0.04) {
        const t = smooth(b - 0.04, b + 0.04, d);
        return [[j[k - 1].userData.i, 1 - t], [j[k].userData.i, t]];
      }
    }
    let k = 0;
    while (k < 3 && d > bounds[k + 1]) k++;
    return [[j[k].userData.i, 1]];
  };
  const rings = [];
  for (const [d, rx, rz, dx = 0] of prof) {
    const isHoof = d > total + 0.001;
    const c = (a) => {
      if (isHoof) return sock ? hoofW : hoof;
      if (sock && d > fet - 0.12) return white;
      if (look.points && d > knee - 0.08) return dark.clone().lerp(coat, smooth(knee + 0.02, knee - 0.12, d));
      // 脚の内側は少し明るく
      return coat.clone().multiplyScalar(0.94 + Math.cos(a) * 0.04);
    };
    rings.push({ c: V(top.x + dx, top.y - d, top.z), t: V(0, -1, 0), rx: rz, ry: rx, col: c, w: weight(d), up: true });
  }
  // 管の向きが真下なので、断面の「上」は前（+x）にする
  tube(B, rings, 16, 0.9, true, V(1, 0, 0));
}

// ---- 胴・首・頭 ----
function buildBody(B, bones, look) {
  const bi = bones.body.userData.i, ni = bones.neck.userData.i, hi = bones.head.userData.i;
  const wt = (x, y) => {
    const n = smooth(0.42, 0.78, x) * smooth(1.2, 1.5, y);
    const h = smooth(1.02, 1.16, x);
    return [[bi, 1 - n], [ni, n * (1 - h)], [hi, n * h]].filter((w) => w[1] > 0.001);
  };
  // 中心線（尾の付け根 → 口先）と断面 [横半径, 縦半径, 腹のふくらみ, 背のふくらみ]
  const C = [
    [-1.0, 1.47, 0.11, 0.11], [-0.92, 1.5, 0.24, 0.22, 0.05], [-0.78, 1.5, 0.32, 0.29, 0.1], [-0.6, 1.48, 0.34, 0.32, 0.15], [-0.4, 1.45, 0.32, 0.33, 0.2],
    [-0.18, 1.42, 0.32, 0.36, 0.28], [0.06, 1.41, 0.33, 0.39, 0.3], [0.28, 1.43, 0.31, 0.41, 0.28], [0.46, 1.48, 0.27, 0.4, 0.2, 0.06], [0.6, 1.56, 0.22, 0.34, 0.08, 0.04],
    [0.72, 1.67, 0.17, 0.27], [0.84, 1.8, 0.135, 0.22], [0.96, 1.92, 0.11, 0.18], [1.06, 2.0, 0.1, 0.14], [1.13, 2.04, 0.105, 0.13],
    [1.2, 2.03, 0.115, 0.15, 0.25], [1.28, 1.96, 0.1, 0.135, 0.15], [1.37, 1.86, 0.082, 0.112], [1.46, 1.76, 0.07, 0.096], [1.54, 1.67, 0.064, 0.086],
    [1.6, 1.6, 0.06, 0.077], [1.645, 1.555, 0.05, 0.06],
  ];
  const pts = C.map((c) => V(c[0], c[1]));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const N = 110;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    // 断面の値は、中心線の x で補間
    let k = 0;
    while (k < C.length - 2 && C[k + 1][0] < p.x) k++;
    const a = C[k], b = C[k + 1];
    const f = Math.min(1, Math.max(0, (p.x - a[0]) / (b[0] - a[0])));
    const L = (u, v) => (u || 0) + ((v || 0) - (u || 0)) * f;
    const rx = L(a[2], b[2]), ry = L(a[3], b[3]), belly = L(a[4], b[4]), top = L(a[5], b[5]);
    const col = (ang, q) => {
      let c = look.coat.clone();
      // 鼻先は色が濃い（白っぽい芦毛は黒っぽく）
      if (q.x > 1.48) c.lerp(look.muzzle, smooth(1.48, 1.6, q.x));
      // 背は少し濃く、腹は少し明るく
      c.multiplyScalar(0.96 + Math.sin(ang) * -0.04);
      return c;
    };
    rings.push({ c: p, t: tan, rx, ry, belly, top, col, w: wt(p.x, p.y) });
  }
  tube(B, rings, 26, 0.82, true);
  // 胴の表面の点（x と断面の角度 a、外へ off だけ浮かせる）。布や番号を胴に沿わせるのに使う
  const surf = (x, a, off = 0) => {
    let R = rings[0];
    for (const r of rings) if (Math.abs(r.c.x - x) < Math.abs(R.c.x - x) && r.c.x < 0.6) R = r;
    const c = Math.cos(a), sn = Math.sin(a);
    const yy = sn < 0 ? sn * (1 + (R.belly || 0)) : sn * (1 + (R.top || 0));
    const cx = Math.sign(c) * Math.abs(c) ** 0.82, sy = Math.sign(yy) * Math.abs(yy) ** 0.82;
    const p = V(x, R.c.y + sy * R.ry, cx * R.rx);
    const n = V(0, sy / R.ry, cx / R.rx).normalize();
    return p.addScaledVector(n, off);
  };

  // 筋肉のふくらみ（トモ・肩・胸・ほほ）
  const coatCol = look.coat;
  for (const z of [-1, 1]) {
    blob(B, V(-0.66, 1.38, z * 0.1), [0.36, 0.3, 0.2], coatCol, [[bi, 1]], -0.25);
    blob(B, V(-0.52, 1.2, z * 0.1), [0.22, 0.2, 0.16], coatCol, [[bi, 1]], 0.4);
    blob(B, V(0.46, 1.34, z * 0.1), [0.26, 0.16, 0.16], coatCol, [[bi, 1]], -1.05);
    // ほほ（あごの丸み）
    blob(B, V(1.2, 1.98, z * 0.065), [0.09, 0.075, 0.055], coatCol, [[hi, 1]], -0.6);
    // 耳（少し丸めた三角錐）
    const ear = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      ear.push({ c: V(1.11 - t * 0.04, 2.14 + t * 0.15, z * (0.06 + t * 0.03)), t: V(-0.25, 1, z * 0.2), rx: 0.034 * (1 - t * 0.9) + 0.002, ry: 0.022 * (1 - t * 0.9) + 0.002, col: () => (look.points ? look.leg : coatCol.clone().multiplyScalar(0.85)), w: [[hi, 1]] });
    }
    tube(B, ear, 10, 1, true);
    // 目（黒く光る）とまぶたのふくらみ
    blob(B, V(1.265, 1.985, z * 0.098), [0.026, 0.022, 0.018], new THREE.Color('#0b0908'), [[hi, 1]], 0.4, 8);
    blob(B, V(1.27, 2.0, z * 0.088), [0.034, 0.02, 0.022], coatCol, [[hi, 1]], 0.4, 8);
    // 鼻の穴
    blob(B, V(1.63, 1.59, z * 0.04), [0.022, 0.03, 0.012], new THREE.Color('#150f0c'), [[hi, 1]], -0.7, 8);
  }

  // 頭絡（革のベルトと白い鼻革）、ハミ
  const leather = new THREE.Color('#1e140e'), white = new THREE.Color('#ecebe5');
  const ring = (cx, cy, rr, ryy, tilt, col, r) => {
    // だ円の輪（頭のまわり）
    const rs = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const p = V(cx + Math.cos(a) * ryy * Math.sin(tilt), cy + Math.cos(a) * ryy * Math.cos(tilt), Math.sin(a) * rr);
      rs.push(p);
    }
    for (let i = 0; i < 24; i++) rod(B, rs[i], rs[i + 1], r, col, hi, null, 1, 4);
  };
  ring(1.14, 2.02, 0.118, 0.15, -0.5, leather, 0.011); // 項革とほお革
  ring(1.47, 1.74, 0.078, 0.095, 0.75, white, 0.01); // 鼻革
  for (const z of [-1, 1]) rod(B, V(1.47, 1.7, z * 0.075), V(1.18, 2.04, z * 0.1), 0.009, leather, hi, null, 2, 4);

  // たてがみ（首の上から右へ垂れる毛の束）と前髪
  const crest = [];
  for (let i = 0; i <= 40; i++) {
    const t = 0.52 + (i / 40) * 0.18;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const side = new THREE.Vector3().crossVectors(tan, V(0, 1, 0)).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, tan).normalize();
    let k = 0;
    while (k < C.length - 2 && C[k + 1][0] < p.x) k++;
    crest.push({ p: p.clone().addScaledVector(nrm, C[k][3] * 0.98), tan });
  }
  const rnd = mulberry(look.seed);
  for (let i = 0; i < 70; i++) {
    const c = crest[Math.floor(rnd() * crest.length)];
    const len = 0.14 + rnd() * 0.16;
    const dir = V(-0.35 - rnd() * 0.2, -0.7, 0.45 + rnd() * 0.25).normalize();
    const pts3 = [];
    const ws = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const p = c.p.clone().addScaledVector(dir, len * t);
      p.y -= t * t * 0.03;
      p.z += 0.01;
      pts3.push(p);
      ws.push(wt(c.p.x, c.p.y));
    }
    strand(B, pts3, 0.05, (t) => look.mane.clone().multiplyScalar(0.85 + rnd() * 0.3 - t * 0.1), ws, V(0.3, 0.2, 1).normalize());
  }
  for (let i = 0; i < 10; i++) {
    const p0 = V(1.13 + rnd() * 0.03, 2.15, (rnd() - 0.5) * 0.05);
    const pts3 = [p0, p0.clone().add(V(0.06, -0.06, 0)), p0.clone().add(V(0.1, -0.15, (rnd() - 0.5) * 0.04))];
    strand(B, pts3, 0.04, () => look.mane, [[[hi, 1]], [[hi, 1]], [[hi, 1]]], V(0.7, 0.7, 0).normalize());
  }

  // 鞍の下の布（白）、鞍、腹帯
  const saddleW = [[bi, 1]];
  blob(B, V(0.08, 1.8, 0), [0.24, 0.05, 0.22], new THREE.Color('#141414'), saddleW, 0, 10);
  // 鞍の下の白い布：胴の背から両わきへ、胴に沿って少し浮かせた面
  patch(B, surf, -0.22, 0.38, -0.2, Math.PI + 0.2, 0.012, () => new THREE.Color('#f2f1ec'), saddleW);
  const girth = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI * 0.15 + (i / 16) * Math.PI * 0.7;
    girth.push(V(0.3 - 0.04 * Math.sin(a), 1.44 - Math.sin(a) * 0.56, Math.cos(a) * 0.345));
  }
  for (let i = 0; i < 16; i++) rod(B, girth[i], girth[i + 1], 0.02, new THREE.Color('#d8d6cf'), bi, null, 1, 4);

  // 尾：付け根の短い管と、7 本の骨に沿って流れる毛の束
  const ti = bones.tail.map((b) => b.userData.i);
  const t0 = bones.tail[0].userData.world;
  tube(B, [0, 1, 2].map((k) => ({ c: V(t0.x - 0.01, t0.y - k * 0.08, 0), t: V(0, -1, 0), rx: 0.07 - k * 0.012, ry: 0.075 - k * 0.012, col: () => look.coat, w: [[ti[0], 1]] })), 10, 1, true, V(1, 0, 0));
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd());
    const pts3 = [];
    const ws = [];
    const len = 5 + Math.floor(rnd() * 2);
    for (let k = 0; k <= len; k++) {
      const spread = 0.03 + k * 0.022;
      pts3.push(V(t0.x + Math.cos(a) * rr * spread - k * 0.004, t0.y - 0.04 - k * 0.13, Math.sin(a) * rr * spread));
      ws.push(k < 6 ? [[ti[k], 1 - (k > 0 ? 0 : 0)]] : [[ti[6], 1]]);
    }
    strand(B, pts3, 0.06, (t) => look.mane.clone().multiplyScalar(0.8 + rnd() * 0.35 + t * 0.05), ws, V(Math.cos(a + 1.2), 0, Math.sin(a + 1.2)));
  }
  return { surf };
}

// 胴の表面に沿った面（x0..x1、角度 a0..a1）。uv をつける入れ物なら 0..1 の uv
function patch(B, surf, x0, x1, a0, a1, off, col, w, nx = 8, na = 16, flipU = false) {
  const s0 = B.n;
  for (let i = 0; i <= na; i++) {
    for (let k = 0; k <= nx; k++) {
      const p = surf(x0 + ((x1 - x0) * k) / nx, a0 + ((a1 - a0) * i) / na, off);
      B.vert(p, col(), w, [flipU ? 1 - k / nx : k / nx, i / na]);
    }
  }
  for (let i = 0; i < na; i++) {
    for (let k = 0; k < nx; k++) {
      const a = s0 + i * (nx + 1) + k, b = a + 1, c = a + nx + 1, d = c + 1;
      B.tri(a, b, c);
      B.tri(b, d, c);
    }
  }
}

function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 騎手 ----
function buildJockey(B, BS, bones, opt) {
  const ri = bones.jRoot.userData.i, pi = bones.pelvis.userData.i, ti = bones.jTorso.userData.i;
  const silk1 = new THREE.Color(opt.silk1 || '#c8102e'), silk2 = new THREE.Color(opt.silk2 || '#ffffff');
  const sleeveCol = opt.pattern === 1 || opt.pattern === 2 ? silk2 : silk1;
  const capCol = new THREE.Color(opt.cap || '#ffffff');
  const white = new THREE.Color('#efeee8'), boot = new THREE.Color('#121212'), skin = new THREE.Color('#c99a78'), glove = new THREE.Color('#f0efe9');
  // 上体（勝負服。uv で柄をつける）：お尻 → 肩。背中を丸めて、ほぼ水平
  const torsoPts = [V(-0.12, 2.1), V(0.02, 2.17), V(0.16, 2.22), V(0.3, 2.26), V(0.4, 2.27)];
  const tc = new THREE.CatmullRomCurve3(torsoPts);
  const rs = [[0.13, 0.11], [0.15, 0.13], [0.16, 0.14], [0.18, 0.13], [0.15, 0.1]];
  const rings = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const p = tc.getPointAt(t);
    const k = Math.min(3, Math.floor(t * 4)), f = t * 4 - k;
    const rx = rs[k][0] + (rs[k + 1][0] - rs[k][0]) * f, ry = rs[k][1] + (rs[k + 1][1] - rs[k][1]) * f;
    const w = t < 0.3 ? [[pi, 1 - smooth(0.1, 0.3, t)], [ti, smooth(0.1, 0.3, t)]] : [[ti, 1]];
    rings.push({ c: p, t: tc.getTangentAt(t), rx, ry, top: 0.12, col: () => white, w, v: t });
  }
  tube(BS, rings, 20, 0.85, true);
  // 頭・首・ヘルメット・ゴーグル
  rod(B, V(0.4, 2.29), V(0.47, 2.34), 0.05, skin, ti, null, 1, 8);
  blob(B, V(0.52, 2.34, 0), [0.085, 0.095, 0.08], skin, [[ti, 1]], 0, 10);
  blob(B, V(0.5, 2.39, 0), [0.115, 0.095, 0.105], capCol, [[ti, 1]], -0.2, 12);
  blob(B, V(0.6, 2.355, 0), [0.05, 0.012, 0.085], capCol, [[ti, 1]], -0.25, 8); // ひさし
  blob(B, V(0.585, 2.33, 0), [0.03, 0.03, 0.08], new THREE.Color('#1a1d22'), [[ti, 1]], 0, 8); // ゴーグル
  for (const z of [-1, 1]) {
    // 腕：肩 → ひじ → 手（き甲の上で手綱を持つ）
    const sh = V(0.36, 2.24, z * 0.16), el = V(0.5, 2.08, z * 0.2), hd = V(0.72, 1.98, z * 0.075);
    tube(B, [
      { c: sh, t: el.clone().sub(sh), rx: 0.058, ry: 0.058, col: () => sleeveCol, w: [[ti, 1]] },
      { c: el, t: hd.clone().sub(sh), rx: 0.05, ry: 0.052, col: () => sleeveCol, w: [[ti, 1]] },
      { c: hd.clone().lerp(el, 0.15), t: hd.clone().sub(el), rx: 0.042, ry: 0.042, col: () => sleeveCol, w: [[ti, 1]] },
    ], 10, 1, true);
    blob(B, hd, [0.045, 0.04, 0.035], glove, [[ti, 1]], 0, 8);
    // 脚：腰 → ひざ（前・高い） → 足首（あぶみ）。もも は腰の骨、すねは鞍の骨（あぶみに足を置いたまま）
    const hip = V(-0.06, 2.1, z * 0.13), kn = V(0.24, 2.0, z * 0.22), an = V(0.1, 1.62, z * 0.27);
    tube(B, [
      { c: hip, t: kn.clone().sub(hip), rx: 0.085, ry: 0.09, col: () => white, w: [[pi, 1]] },
      { c: hip.clone().lerp(kn, 0.6), t: kn.clone().sub(hip), rx: 0.075, ry: 0.08, col: () => white, w: [[pi, 1]] },
      { c: kn, t: an.clone().sub(hip), rx: 0.062, ry: 0.066, col: () => white, w: [[pi, 0.5], [ri, 0.5]] },
      { c: kn.clone().lerp(an, 0.25), t: an.clone().sub(kn), rx: 0.056, ry: 0.058, col: () => boot, w: [[ri, 1]] },
      { c: an, t: an.clone().sub(kn), rx: 0.045, ry: 0.05, col: () => boot, w: [[ri, 1]] },
    ], 10, 1, true);
    blob(B, an.clone().add(V(0.06, -0.04, 0)), [0.1, 0.04, 0.045], boot, [[ri, 1]], 0, 8); // 足
    rod(B, an.clone().add(V(0.02, -0.08, -0.04 * z)), an.clone().add(V(0.12, -0.08, -0.04 * z)), 0.008, new THREE.Color('#8f9296'), ri, null, 1, 4); // あぶみ
    rod(B, V(0.1, 1.82, z * 0.25), an.clone().add(V(0.05, -0.02, 0)), 0.01, new THREE.Color('#1e140e'), ri, null, 1, 4); // あぶみ革
  }
  // ムチ（右手から後ろ上へ）
  rod(B, V(0.72, 1.98, 0.09), V(0.3, 2.3, 0.2), 0.008, new THREE.Color('#1a1a1a'), ti, null, 2, 4);
}

// ---- 番号の布（両わき） ----
function numberTexture(n) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#f2f1ec';
  g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#111';
  g.font = 'bold 60px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 64, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function silkTexture(c1, c2, pattern) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = c1;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = c2;
  // u: 胴のまわり、v: お尻 → 肩
  if (pattern === 1) for (let y = 14; y < 128; y += 40) g.fillRect(0, y, 128, 16); // 横じま
  else if (pattern === 2) for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 12, 128); // 縦じま
  else if (pattern === 3) {
    // たすき
    g.beginPath();
    g.moveTo(0, 30); g.lineTo(0, 60); g.lineTo(128, 120); g.lineTo(128, 90);
    g.closePath();
    g.fill();
  }
  // 布のしわ（明暗の筋）
  for (let i = 0; i < 18; i++) {
    const y = Math.random() * 128;
    g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.05})`;
    g.fillRect(0, y, 128, 2 + Math.random() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function makeHorse(opt = {}) {
  const base = COATS[opt.coat] || COATS['#7a4524'];
  const coat = new THREE.Color(opt.coat || '#7a4524');
  const look = {
    coat,
    mane: new THREE.Color(opt.mane || base.mane),
    leg: new THREE.Color(base.grey ? '#5a5550' : base.mane),
    muzzle: new THREE.Color(base.muzzle),
    points: base.points || base.grey,
    socks: opt.socks || 0,
    seed: (opt.num || 1) * 977 + 13,
  };
  const bones = makeBones();
  const B = new Builder();
  const { surf } = buildBody(B, bones, look);
  for (const [key, front] of LEG_ROOTS) buildLeg(B, bones, key, front, look);
  // 騎手（脱いだり隠したりできるよう、別の形にする）
  const BJ = new Builder();
  const BS = new Builder(true);
  buildJockey(BJ, BS, bones, opt);
  // 手綱（ハミ → 騎手の手）
  const hi = bones.head.userData.i, ti = bones.jTorso.userData.i;
  for (const z of [-1, 1]) rod(BJ, V(1.5, 1.72, z * 0.075), V(0.72, 1.98, z * 0.075), 0.007, new THREE.Color('#1e140e'), hi, ti, 6, 4);

  const horse = new THREE.Group();
  const skel = new THREE.Skeleton(bones.list);
  const meshes = [];
  const mk = (geo, mat) => {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    meshes.push(m);
    horse.add(m);
    return m;
  };
  const bodyMesh = mk(B.geometry(), coatMaterial());
  bodyMesh.add(bones.root);
  const jockeyMesh = mk(BJ.geometry(), coatMaterial());
  const silkMesh = mk(BS.geometry(), new THREE.MeshPhysicalMaterial({ map: silkTexture(opt.silk1 || '#c8102e', opt.silk2 || '#ffffff', opt.pattern ?? 1), roughness: 0.36, sheen: 0.7, sheenRoughness: 0.3, sheenColor: new THREE.Color('#ffffff') }));
  // 番号の布（両わき）
  if (opt.num) {
    const BN = new Builder(true);
    const bi = bones.body.userData.i;
    const white = () => new THREE.Color('#ffffff');
    // 右（+z）：角度が増えると上へ。左（-z）：角度が増えると下へ
    patch(BN, surf, -0.1, 0.3, -0.12, 0.5, 0.022, white, [[bi, 1]], 4, 6, false);
    patch(BN, surf, -0.1, 0.3, Math.PI + 0.12, Math.PI - 0.5, 0.022, white, [[bi, 1]], 4, 6, true);
    mk(BN.geometry(), new THREE.MeshStandardMaterial({ map: numberTexture(opt.num), roughness: 0.8, side: THREE.DoubleSide }));
  }
  // 骨の向きを決めた状態（すべて回転なし）で結びつける
  horse.updateMatrixWorld(true);
  skel.calculateInverses();
  for (const m of meshes) m.bind(skel, new THREE.Matrix4());

  // ハミの位置（頭の骨の中）
  const bitL = new THREE.Object3D(), bitR = new THREE.Object3D();
  const hw = bones.head.userData.world;
  bitL.position.copy(V(1.5, 1.72, -0.075).sub(hw));
  bitR.position.copy(V(1.5, 1.72, 0.075).sub(hw));
  bones.head.add(bitL, bitR);

  horse.userData = {
    bones,
    body: bones.body,
    legs: Object.fromEntries(Object.entries(bones.legs).map(([k, j]) => [k, { joints: j }])),
    tailParts: bones.tail,
    bits: [bitL, bitR],
    setJockeyVisible(v) {
      jockeyMesh.visible = v;
      silkMesh.visible = v;
    },
  };
  return horse;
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
  const { bones, legs, tailParts } = horse.userData;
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
  const body = bones.body;
  body.position.y = Math.sin(a) * 0.05 * k;
  body.rotation.z = Math.sin(a + 0.8) * 0.04 * k;
  // 首と頭：走りに合わせてうなずく
  bones.neck.rotation.z = Math.sin(a + 2.2) * 0.07 * k - 0.04 * k;
  bones.head.rotation.z = -Math.sin(a + 2.2) * 0.05 * k + 0.05 * k;
  // 尾：走ると後ろへなびく
  tailParts.forEach((p, i) => {
    p.rotation.z = (i === 0 ? -1.0 * k - 0.15 : -0.1 * k) + Math.sin(a * 2 + i * 0.7) * 0.06 * (0.4 + k);
    p.rotation.x = Math.sin(a + i * 0.5) * 0.05;
  });
  // 騎手：馬の上下を腰で吸収し、腕で首の動きに合わせて押す
  bones.pelvis.position.y = 0.3 - Math.sin(a) * 0.04 * k;
  bones.jTorso.rotation.z = Math.sin(a + 2.2) * 0.04 * k;
}
